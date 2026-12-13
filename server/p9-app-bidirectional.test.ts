import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { once } from 'node:events';
import { startPgCluster, stopOwnedPgClusters } from '../scripts/testing/pg-test-cluster.mjs';
import { availablePort } from '../scripts/testing/spatial-fixture-runtime.mjs';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import express from 'express';
import { Pool } from 'pg';
import { emptyFilters } from '../src/domain/spatial';
const bin = process.env.ONEEARTH_A2A_TEST_PG_BIN;
async function free(port: number) { const s = createServer(); s.listen(port, '127.0.0.1'); await once(s, 'listening'); await new Promise<void>(r => s.close(() => r())); }
async function until<T>(read: () => Promise<T> | T, label: string): Promise<NonNullable<T>> { const end = Date.now() + 35000; while (Date.now() < end) {
    const v = await read();
    if (v)
        return v as NonNullable<T>;
    await delay(40);
} throw Error(label); }
function stream(res: express.Response, text: string) { const frame = (type: string, sequence_number: number, extra: object) => 'data: ' + JSON.stringify({ type, sequence_number, item_id: 'p9', output_index: 0, content_index: 0, ...extra }) + '\n\n'; res.type('text/event-stream').end(frame('response.output_text.delta', 0, { delta: text }) + frame('response.output_text.done', 1, { text }) + frame('response.completed', 2, { response: { status: 'completed' } })); }
test('P9 complete applications use real AG-UI, runtime worker, discovery and callback with fixed upstream', { skip: !bin && 'set dedicated ONEEARTH_A2A_TEST_PG_BIN', timeout: 120000 }, async (t) => {
    assert.ok(bin);
    const scratch = mkdtempSync(join(tmpdir(), 'p9_27_app_')), source = process.cwd();
    const roles: {
        role: string;
        child: ChildProcess;
        log: string;
        exited: Promise<unknown>;
    }[] = [], wire: any[] = [], models: any[] = [], reads = new Map<string, number>(), release = new Set<string>(), errors: string[] = [];
    const ports: number[] = [];
    const pools: Pool[] = [];
    const wireFile = join(scratch, 'wire.ndjson');
    const syncWire = () => { if (existsSync(wireFile))
        wire.splice(0, wire.length, ...readFileSync(wireFile, 'utf8').trim().split('\n').filter(Boolean).map(x => JSON.parse(x))); };
    const app = express();
    app.use(express.json({ limit: '2mb' }));
    app.post('/model', (req, res) => {
        try {
            assert.equal(req.headers.authorization, 'Bearer P9_APP_FIXED_ONLY');
            const prompt = req.body.input[1].content[0].text, marker = 'ONEEARTH_EXECUTOR_INPUT\n';
            if (!prompt.includes(marker)) {
                const payload = JSON.parse(prompt.slice(prompt.lastIndexOf('\n') + 1));
                models.push({ role: req.headers['x-p9-role'], legacy: true, query: payload.question, planning: prompt.includes('输出唯一decide分支') });
                if (prompt.includes('输出唯一decide分支')) {
                    const targets = payload.availableTargets.filter((v: any) => v.key.startsWith('web:https://p9-fixed.example.test/')).map((v: any) => v.key);
                    assert.equal(targets.length, 1);
                    stream(res, JSON.stringify({ decide: { kind: 'read', targets } }));
                    return;
                }
                if (prompt.includes('action/gap/targets/clarification')) {
                    stream(res, JSON.stringify({ action: 'answer', gap: null, targets: [], clarification: null }));
                    return;
                }
                stream(res, JSON.stringify({ message: '固定原站记录了风速为 3 m/s。[S1]', sections: [], limitation: '', followUp: '', researchNotes: [], calculationRequests: [] }));
                return;
            }
            const input = JSON.parse(prompt.split(marker).at(-1));
            models.push({ role: req.headers['x-p9-role'], phase: input.phase, runId: input.session.originRunId });
            let decision: object;
            if (input.phase === 0) {
                const url = input.session.query.match(/https:\/\/p9-fixed\.example\.test\/[-a-z]+/u)?.[0];
                assert.ok(url);
                decision = { kind: 'operations', operations: [{ action: { capability: 'research_web', proposal: { mode: 'read', sources: [{ url }] } }, completion: 'await-result', cancelScope: 'run' }] };
            }
            else {
                assert.ok(input.receipts.length);
                decision = { kind: 'answer', message: '固定原站记录了风速为 3 m/s。' };
            }
            stream(res, JSON.stringify(decision));
        }
        catch (e) {
            errors.push(String(e));
            res.status(500).json({ error: 'fixed model rejected input' });
        }
    });
    app.get('/source/:mode', async (req, res) => { const mode = String(req.params.mode); reads.set(mode, (reads.get(mode) ?? 0) + 1); await until(() => release.has(mode) || res.destroyed, 'source fixture release').catch(error => { errors.push(String(error)); }); if (!res.destroyed)
        res.type('html').send('<html><head><title>P9 fixed source</title><meta name="document-version" content="1"></head><body><main><p>Fixed station wind speed was 3 m/s during the controlled observation.</p></main></body></html>'); });
    const upstream = app.listen(0, '127.0.0.1');
    await once(upstream, 'listening');
    t.after(async () => {
        for (const mode of ['complete-retry', 'cancel-late'])
            release.add(mode);
        for (const r of roles) {
            if (r.child.exitCode === null && r.child.signalCode === null)
                r.child.kill('SIGTERM');
        }
        for (const r of roles) {
            await Promise.race([r.exited, delay(8000, undefined, {ref:false})]);
            if (r.child.exitCode === null && r.child.signalCode === null) {
                r.child.kill('SIGKILL');
                await r.exited;
            }
        }
        upstream.closeAllConnections();
        await new Promise<void>(r => upstream.close(() => r()));
        await Promise.all(pools.map(p => p.end()));
        stopOwnedPgClusters(bin, process.env, scratch);
        rmSync(scratch, { recursive: true, force: true });
        for (const port of ports)
            await free(port);
        t.diagnostic(JSON.stringify({ cleanup: true, roles: roles.map(r => ({ role: r.role, pid: r.child.pid, exit: r.child.exitCode, signal: r.child.signalCode })), ports }));
    });
    const address = upstream.address();
    assert.ok(address && typeof address !== 'string');
    const upstreamPort = address.port;
    const cluster = await startPgCluster(bin, scratch, process.env);
    assert.ok(cluster);
    const runtimePort = await availablePort(), discoveryPort = await availablePort();
    assert.notEqual(runtimePort, discoveryPort);
    ports.push(address.port, runtimePort, discoveryPort, cluster.port);
    const runtimeOrigin = 'http://127.0.0.1:' + runtimePort;
    const discoveryOrigin = 'http://127.0.0.1:' + discoveryPort;
    const runtimeUrl = cluster.database().url, discoveryUrl = cluster.database().url;
    const runtime = new Pool({ connectionString: runtimeUrl }), discovery = new Pool({ connectionString: discoveryUrl });
    pools.push(runtime, discovery);
    function start(role: string, entry: string) {
        const state = join(scratch, role);
        mkdirSync(state);
        const env = { PATH: process.env.PATH!, HOME: scratch, TMPDIR: scratch, LANG: 'C', NODE_ENV: 'production', ONEEARTH_ROLE: role,
            ONEEARTH_P9_UPSTREAM_PORT: String(upstreamPort), ONEEARTH_P9_APP_FIXTURE: 'fixed-loopback', ONEEARTH_P9_WIRE_LOG: wireFile, ONEEARTH_STATE_DIR: state, ONEEARTH_DATA_DIR: join(state, 'data'), PORT: String(runtimePort), ONEEARTH_DISCOVERY_PORT: String(discoveryPort),
            ONEEARTH_RUNTIME_DATABASE_URL: runtimeUrl, ONEEARTH_DISCOVERY_DATABASE_URL: discoveryUrl, ONEEARTH_DISCOVERY_URL: discoveryOrigin, ONEEARTH_DISCOVERY_TOOL_CALLBACK_URL: runtimeOrigin,
            ONEEARTH_SPATIAL_URL: discoveryOrigin, ONEEARTH_DISCOVERY_RECOVERY_TOKEN: 'p9-app-fixed-recovery-only-32-characters', ONEEARTH_EXECUTOR_LOOP_ENABLED: 'false', DEEPSEEK_API_KEY: 'P9_APP_FIXED_ONLY',
            ONEEARTH_DISCOVERY_CHAT_MODEL: JSON.stringify({ executor: 'codex', provider: 'deepseek', model: 'deepseek-flash' }) };
        const child = spawn(process.execPath, ['--import', resolve('server/fixtures/p9-app-preload.mjs'), '--import', 'tsx', entry], { cwd: source, env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
        const item = { role, child, log: '', exited: new Promise(r => child.once('exit', (code, signal) => r({ code, signal }))) };
        roles.push(item);
        child.on('message', (v: any) => { if (v?.p9)
            wire.push(v); });
        child.stdout!.on('data', x => item.log += x);
        child.stderr!.on('data', x => item.log += x);
        return item;
    }
    start('discovery', 'server/discovery-service.ts');
    start('index', 'server/index.ts');
    start('worker', 'server/runtime-worker.ts');
    await until(async () => {
        for (const r of roles)
            assert.ok(r.child.exitCode === null, r.role + ': ' + r.log);
        try {
            return (await fetch(runtimeOrigin + '/api/health', { signal: AbortSignal.timeout(1000) })).ok && (await fetch(discoveryOrigin + '/api/health', { signal: AbortSignal.timeout(1000) })).ok;
        }
        catch {
            return false;
        }
    }, 'complete application readiness');
    for (const mode of ['complete-retry', 'cancel-late'])
        await t.test(mode, async () => {
            const id = randomUUID(), key = randomBytes(32).toString('hex'), url = 'https://p9-fixed.example.test/' + mode;
            const config = { executor: 'codex', provider: 'deepseek', model: 'deepseek-flash' }, context = { filters: emptyFilters(), caseId: null, selection: null, citation: null, gridSystem: 'h3', layer: 'all', camera: { center: [0, 0], zoom: 1, reason: 'fixed' }, workspaceView: { version: 1, surface: 'earth' } };
            const submission = { protocolVersion: '1.0', runId: id, threadId: randomUUID(), messages: [{ id: randomUUID(), role: 'user', content: '读取这个原站并核对风速 ' + url }], tools: [], context: [], state: {}, forwardedProps: { oneearth: { version: 1, submission: { context, config, workspacePage: { token: randomBytes(32).toString('hex') } } } } };
            const response = await fetch(runtimeOrigin + '/api/ag-ui', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'text/event-stream', 'X-OneEarth-Operation-Key': key }, body: JSON.stringify(submission) });
            if (response.status !== 200)
                assert.fail(await response.text());
            const streamRead = response.text();
            const accepted = await until(() => { syncWire(); return wire.find(v => v.type === 'a2a' && JSON.stringify(v.body).includes(url)); }, 'A2A not reached; ' + roles.map(r => r.log).join('\n'));
            await until(() => reads.get(mode) === 1, 'source callback not reached');
            const input = accepted.body.message.parts[0].data.input, grant = input.runtimeWebToolGrant, messageId = accepted.body.message.messageId;
            const binding = await until(async () => (await discovery.query('SELECT * FROM discovery_a2a_delegations WHERE message_id=$1', [messageId])).rows[0], 'stored discovery binding');
            const call = await until(() => { syncWire(); return wire.find(v => v.type === 'callback' && v.body.messageId === messageId && v.status === 202); }, 'callback not queued');
            assert.equal(call.body.taskId, binding.task_id);
            const post = (body: unknown, token = grant) => fetch(runtimeOrigin + '/internal/discovery-web-tool/v1', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: JSON.stringify(body) });
            assert.equal((await post(call.body)).status, 202);
            assert.equal((await post({ ...call.body, taskId: randomUUID() })).status, 403);
            assert.equal((await post({ ...call.body, messageId: randomUUID() })).status, 403);
            assert.equal((await post(call.body, 'x'.repeat(43))).status, 403);
            assert.equal((await post({ ...call.body, operation: { ...call.body.operation, url: 'https://p9-fixed.example.test/not-authorized' } })).status, 403);
            const browser = await fetch(runtimeOrigin + '/internal/discovery-web-tool/v1', { method: 'POST', headers: { 'content-type': 'application/json', origin: runtimeOrigin }, body: '{}' });
            assert.equal(browser.status, 404);
            if (mode === 'complete-retry')
                release.add(mode);
            else {
                const cancelled = await fetch(runtimeOrigin + '/api/tasks/' + id, { method: 'DELETE', headers: { 'X-OneEarth-Operation-Key': key } });
                assert.equal(cancelled.status, 204);
                release.add(mode);
            }
            await until(async () => (await runtime.query('SELECT status FROM runtime_tasks WHERE id=$1', [id])).rows[0]?.status === (mode === 'complete-retry' ? 'complete' : 'cancelled'), 'parent not terminal');
            const text = await streamRead;
            assert.ok(text.includes('RUN_'));
            if (mode === 'complete-retry')
                await until(async () => (await runtime.query('SELECT revoked FROM runtime_web_tool_grants WHERE digest=$1', [createHash('sha256').update(grant).digest('hex')])).rows[0]?.revoked, 'completion grant not revoked');
            assert.equal((await post(call.body)).status, 403);
            assert.equal(reads.get(mode), 1);
            const callRow = await until(async () => {
                const row = (await runtime.query('SELECT state,receipt FROM runtime_web_tool_calls WHERE call_id=$1', [call.body.callId])).rows[0];
                return row?.state === (mode === 'complete-retry' ? 'complete' : 'failed') ? row : undefined;
            }, 'persistent callback receipt');
            if (mode === 'complete-retry') {
                assert.match(callRow.receipt.value.hits[0].pageExcerpt, /wind speed was 3 m\/s/u);
                assert.equal(callRow.receipt.value.hits[0].sourceRevision.version, '1');
                assert.ok(text.includes('3 m/s'));
            }
            else {
                assert.equal(callRow.receipt.value, undefined);
                await until(async () => (await runtime.query('SELECT state,remote_state FROM runtime_remote_stops WHERE task_id=$1 AND discovery_id=$2', [id, binding.task_id])).rows.find(r => r.state === 'confirmed' && r.remote_state === 'TASK_STATE_CANCELED'), 'original remote stop confirmation');
            }
            const status = mode === 'complete-retry' ? 'complete' : 'cancelled';
            await until(async () => (await discovery.query('SELECT status FROM discovery_tasks WHERE id=$1', [binding.job_id])).rows[0]?.status === status, 'original discovery terminal');
            assert.equal((await discovery.query('SELECT count(*)::int n FROM discovery_a2a_delegations WHERE message_id=$1', [messageId])).rows[0].n, 1);
            const savedGrant = (await runtime.query('SELECT research_id,discovery_id,revoked FROM runtime_web_tool_grants WHERE digest=$1', [createHash('sha256').update(grant).digest('hex')])).rows[0];
            assert.equal(savedGrant.discovery_id, binding.task_id);
            assert.equal(savedGrant.research_id, id);
            const callbackRows = (await runtime.query('SELECT count(*)::int n FROM runtime_web_tool_calls WHERE grant_digest=$1', [createHash('sha256').update(grant).digest('hex')])).rows[0].n;
            assert.equal(callbackRows, 1);
            const saved = (await runtime.query('SELECT checkpoint FROM runtime_steps WHERE id=$1', [id])).rows[0].checkpoint;
            const delegation = saved.delegations.find((d: any) => d.messageId === messageId);
            assert.ok(delegation);
            assert.equal(delegation.binding.discoveryId, binding.task_id);
            assert.equal(delegation.envelope, JSON.stringify(accepted.body));
            const resultWrites = (await discovery.query("SELECT count(*)::int n FROM discovery_events WHERE id=$1 AND payload ? 'sourceReadResult'", [binding.job_id])).rows[0].n;
            assert.equal(resultWrites, mode === 'complete-retry' ? 1 : 0);
            const replay = await fetch(discoveryOrigin + '/message:send', { method: 'POST', headers: { 'A2A-Version': '1.0', 'content-type': 'application/a2a+json' }, body: JSON.stringify(accepted.body) });
            assert.equal(replay.status, 200);
            assert.equal((await replay.json()).task.id, binding.task_id);
            const changed = structuredClone(accepted.body);
            changed.message.parts[0].data.input.question = 'different fixed question';
            assert.equal((await fetch(discoveryOrigin + '/message:send', { method: 'POST', headers: { 'A2A-Version': '1.0', 'content-type': 'application/a2a+json' }, body: JSON.stringify(changed) })).status, 409);
            syncWire();
            const callbackAttempts = wire.filter(v => v.type === 'callback' && v.body.callId === call.body.callId);
            assert.ok(callbackAttempts.length >= 2);
            assert.ok(callbackAttempts.every(v => JSON.stringify(v.body) === JSON.stringify(call.body)));
            const acceptancePosts = wire.filter(v => v.type === 'a2a' && v.body.message.messageId === messageId).length;
            assert.equal(acceptancePosts, 1);
            assert.ok(wire.some(v => v.type === 'lookup' && v.messageId === messageId && v.status === 200));
            assert.ok(wire.some(v => v.type === 'dropped-callback' && v.callId === call.body.callId));
            assert.ok(!text.includes(grant));
            const parentTerminals = (await runtime.query("SELECT count(*)::int n FROM runtime_events WHERE id=$1 AND (payload ? 'result' OR payload->>'code'='cancelled')", [id])).rows[0].n;
            assert.equal(parentTerminals, 1);
            const remoteTerminals = (await discovery.query("SELECT count(*)::int n FROM discovery_events WHERE id=$1 AND (payload ? 'sourceReadResult' OR payload->>'code'='cancelled')", [binding.job_id])).rows[0].n;
            assert.equal(remoteTerminals, 1);
            assert.equal(reads.get(mode), 1);
            t.diagnostic(JSON.stringify({ mode, id, messageId, taskId: binding.task_id, jobId: binding.job_id, sourceReads: reads.get(mode), acceptancePosts, callbackRows, callbackReceipt: callRow.state, resultWrites, explicitGrantRevoked: savedGrant.revoked, parentTerminal: status, parentTerminals, remoteTerminals, models: models.filter(x => x.runId === id || x.query?.includes(url)), callbackStatuses: wire.filter(v => v.type === 'callback' && v.body.callId === call.body.callId).map(v => v.status), streamChars: text.length }));
        });
    assert.deepEqual(errors, []);
});
