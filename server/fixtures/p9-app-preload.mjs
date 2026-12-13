import assert from 'node:assert/strict';
import https from 'node:https';
import http from 'node:http';
import dns from 'node:dns/promises';
import { appendFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
assert.equal(process.env.ONEEARTH_P9_APP_FIXTURE, 'fixed-loopback');
const upstreamPort = Number(process.env.ONEEARTH_P9_UPSTREAM_PORT);
assert.ok(Number.isInteger(upstreamPort) && upstreamPort > 1024 && upstreamPort <= 65535);
const realFetch = globalThis.fetch, realHttp = http.request;
const dropped = new Set();
const report = value => { const row = { p9: true, role: process.env.ONEEARTH_ROLE, ...value }; appendFileSync(process.env.ONEEARTH_P9_WIRE_LOG, JSON.stringify(row) + '\n', { mode: 0o600 }); };
const actualLookup = dns.lookup;
dns.lookup = async (host, options) => {
    if (host === 'p9-fixed.example.test')
        return options?.all ? [{ address: '93.184.216.34', family: 4 }] : { address: '93.184.216.34', family: 4 };
    assert.ok(['127.0.0.1', 'localhost'].includes(host), 'P9 DNS denied ' + host);
    return actualLookup(host, options);
};
https.request = (first, second, third) => {
    if (first instanceof URL) {
        assert.equal(first.hostname, 'p9-fixed.example.test');
        const options = second, callback = third;
        return realHttp({ ...options, protocol: 'http:', hostname: '127.0.0.1', port: upstreamPort, path: '/source' + first.pathname, agent: undefined, lookup: undefined, headers: options.headers }, callback);
    }
    assert.equal(first.hostname, 'api.deepseek.com');
    assert.equal(first.path, '/responses');
    assert.equal(first.headers.authorization, 'Bearer P9_APP_FIXED_ONLY');
    return realHttp({ ...first, protocol: 'http:', hostname: '127.0.0.1', port: upstreamPort, path: '/model', headers: { ...first.headers, 'x-p9-role': process.env.ONEEARTH_ROLE } }, second);
};
http.request = (...args) => {
    const first = args[0], host = first instanceof URL ? first.hostname : first.hostname ?? first.host;
    assert.ok(['127.0.0.1', 'localhost'].includes(host), 'P9 HTTP denied ' + host);
    return realHttp(...args);
};
globalThis.fetch = async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname === 'haina-datahub.zero2x.org') {
        report({ type: 'fixed-haina-refresh' });
        return new Response(JSON.stringify({ code: 200, success: true, data: { list: [], total: 0 } }), { headers: { 'content-type': 'application/json' } });
    }
    assert.ok(['http://127.0.0.1:' + process.env.PORT, 'http://127.0.0.1:' + process.env.ONEEARTH_DISCOVERY_PORT].includes(url.origin), 'P9 fetch denied ' + url.origin);
    const body = options?.body ? JSON.parse(String(options.body)) : undefined;
    const response = await realFetch(input, options);
    if (url.pathname === '/message:send' && body?.message?.parts?.[0]?.data?.kind === 'oneearth.source.read.v1') {
        report({ type: 'a2a', body, status: response.status });
        const key = 'a2a:' + body.message.messageId;
        if (!dropped.has(key) && response.status === 200) {
            dropped.add(key);
            await response.body?.cancel();
            report({ type: 'dropped-acceptance', messageId: body.message.messageId });
            throw new TypeError('fixed acknowledgement loss');
        }
    }
    if (url.pathname.startsWith('/internal/discovery-delegations/'))
        report({ type: 'lookup', messageId: url.pathname.split('/').at(-1), status: response.status });
    if (url.pathname === '/internal/discovery-web-tool/v1') {
        report({ type: 'callback', body, status: response.status });
        const key = 'callback:' + body.callId;
        if (!dropped.has(key) && response.status === 202) {
            dropped.add(key);
            await response.body?.cancel();
            report({ type: 'dropped-callback', callId: body.callId });
            throw new TypeError('fixed queued acknowledgement loss');
        }
    }
    return response;
};
syncBuiltinESMExports();
