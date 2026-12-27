import assert from "node:assert/strict";
import {once} from "node:events";
import {createServer, request} from "node:http";

function relayHeaders(headers) {
  const copy = {...headers};
  for (const name of ["connection", "keep-alive", "transfer-encoding", "upgrade",
    ...String(copy.connection ?? "").toLowerCase().split(/\s*,\s*/u)]) {
    delete copy[name];
  }
  return copy;
}

export async function startDisconnectRelay(target) {
  assert.equal(target.origin, "http://127.0.0.1:11904");
  let stream;
  let submissions = 0;
  let cut;
  const server = createServer((incoming, downstream) => {
    if (!incoming.url.startsWith("/") || incoming.url.startsWith("//")) {
      downstream.writeHead(400).end();
      return;
    }
    const chat = incoming.method === "POST" && incoming.url === "/api/ag-ui";
    const firstSubmit = chat && ++submissions === 1;
    const headers = relayHeaders(incoming.headers);
    // Keep the browser's matching Host/Origin pair for the product access guard.
    const upstream = request({
      hostname: target.hostname, port: target.port, path: incoming.url,
      method: incoming.method, headers, agent: false,
    }, response => {
      downstream.writeHead(response.statusCode, relayHeaders(response.headers));
      if (firstSubmit && response.statusCode === 200 &&
          response.headers["content-type"]?.split(";")[0] === "text/event-stream") {
        stream = {response, downstream};
      }
      response.on("error", () => downstream.destroy());
      response.pipe(downstream);
    });
    downstream.on("close", () => {
      if (!downstream.writableFinished) upstream.destroy();
    });
    upstream.on("error", () => {
      if (downstream.destroyed) return;
      if (downstream.headersSent) downstream.destroy();
      else downstream.writeHead(502).end();
    });
    incoming.pipe(upstream);
  });
  server.listen(11907, "127.0.0.1"); // Covered by the V12 fixed-port lock and browser allow-list.
  await once(server, "listening");
  return {
    origin: "http://127.0.0.1:" + server.address().port,
    submissions: () => submissions,
    async cutOnce() {
      assert.equal(cut, undefined, "The relay must cut exactly one response");
      assert.ok(stream, "The first product POST must be streaming SSE");
      const {response, downstream} = stream;
      const socket = downstream.socket;
      assert.ok(socket && !socket.destroyed && !response.complete && !downstream.writableEnded,
        "Cut the live TCP socket before the product ends SSE");
      const closed = once(socket, "close");
      cut = {at: Date.now(), upstreamComplete: response.complete, downstreamFinished: downstream.writableFinished};
      socket.destroy();
      await closed;
      return {...cut, socketClosed: socket.destroyed};
    },
    async close() {
      const closed = once(server, "close");
      server.close();
      server.closeAllConnections();
      await closed;
    },
  };
}
