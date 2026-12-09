import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join } from "node:path";
import type { ObservationEvidence } from "../observation-check-contract";
import { modelObservationEvidence, type ObservationResearchRequest } from "../observation-research-contract";

const modelKey = "oneearth-observation-fixture-only";
const readQuestion = "这个文件用哪个变量记录水温，单位和有值的首末？";
const ambiguousQuestion = "这个文件的温度变量是哪个？";
const readVariables = ["temperature_qc", "time", "temperature"];
const ambiguousVariables = ["temperature_air", "temperature_water"];
const blank = { action: "general", artifactId: null, version: null, variable: null, purpose: null,
  unit: null, start: null, end: null, missing: null };

function writeSse(response: ServerResponse, text: string) {
  const item = { item_id: "observation-plan", output_index: 0, content_index: 0 };
  const frame = (type: string, sequence_number: number, data: object) =>
    "data: " + JSON.stringify({ type, sequence_number, ...data }) + "\n\n";
  response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
  response.write(frame("response.output_text.delta", 0, { ...item, delta: text }));
  response.end(frame("response.output_text.done", 1, { ...item, text }) +
    frame("response.completed", 2, { response: { status: "completed" } }));
}

export async function observationResponsesFixture(directory: string, evidence: ObservationEvidence, skillToken: () => string) {
  const transportLog = join(directory, "responses-transport.ndjson");
  const { artifactId, version, variable } = evidence;
  const archived = modelObservationEvidence(evidence);
  const target = { artifactId, version, variable, purpose: "describe" };
  const attempts: { case: string; requestSha256: string; http: number; archiveCount: number }[] = [];
  const errors: unknown[] = [];

  async function respond(request: IncomingMessage, response: ServerResponse) {
    assert.equal(request.socket.remoteAddress, "127.0.0.1");
    assert.equal(request.method, "POST");
    assert.equal(request.url, "/responses");
    assert.equal(request.headers.authorization, "Bearer " + modelKey);
    assert.equal(request.headers["content-type"], "application/json");
    assert.equal(request.headers.accept, "text/event-stream");
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      assert.ok(size <= 32_768);
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    assert.equal(Number(request.headers["content-length"]), bytes.length);
    const raw = bytes.toString("utf8");
    assert.ok(!raw.includes(skillToken()) && !raw.includes(modelKey));
    assert.doesNotMatch(raw, /expectedSha256|sha256|artifactSource|"researchTaskId"/u);
    assert.ok(!raw.includes(evidence.sha256));
    const { model, stream, store, tools, tool_choice, input, ...other } = JSON.parse(raw);
    assert.deepEqual({ model, stream, store, tools, tool_choice, other },
      { model: "deepseek-flash", stream: true, store: false, tools: [], tool_choice: "none", other: {} });
    assert.equal(input.length, 2);
    assert.equal(input[0].type, "message");
    assert.equal(input[0].role, "developer");
    const user = input[1];
    assert.equal(user.type, "message");
    assert.equal(user.role, "user");
    assert.equal(user.content.length, 1);
    const [{ type, text }] = user.content;
    assert.equal(type, "input_text");
    const lines: string[] = text.split("\n");
    assert.match(lines[0], /JSON null for every inapplicable field/u);
    const schemaPrefix = "Output JSON Schema: ";
    assert.ok(lines[1].startsWith(schemaPrefix));
    const schema = JSON.parse(lines[1].slice(schemaPrefix.length));
    assert.deepEqual(schema.required, Object.keys(blank));
    assert.equal(schema.additionalProperties, false);
    const prompt: Omit<ObservationResearchRequest, "researchTaskId"> = JSON.parse(lines.at(-1)!);
    const { question, materials, evidence: modelEvidence, ...extra } = prompt;
    assert.deepEqual(extra, {});
    assert.deepEqual(materials, [{ artifactId, version, title: "Small observation file",
      variables: question === ambiguousQuestion ? ambiguousVariables : readVariables }]);

    let plan: object;
    let name: string;
    let http = 200;
    if (question === readQuestion) {
      assert.match(text, /primary direct measurement of that quantity/u);
      plan = { ...blank, ...target, action: "read" };
      name = "read";
    } else if (question === "刚才有多少条？") {
      assert.equal(modelEvidence.length, 1);
      assert.deepEqual(modelEvidence, modelEvidence[0].count === 0
        ? [{ ...archived, count: 0, first: null, last: null }] : [archived]);
      plan = { ...blank, ...target, action: "reuse" };
      name = modelEvidence[0].count === 0 ? "reuse-empty" : "reuse";
    } else if (question === "归档记录是否符合摄氏度要求？") {
      assert.deepEqual(modelEvidence, [archived]);
      plan = { ...blank, ...target, action: "reuse", purpose: "check", unit: "C", start: evidence.first, end: evidence.last };
      name = "reuse-comparison";
    } else if (question === "这个文件的数据怎么样？" || question === ambiguousQuestion) {
      plan = { ...blank, action: "clarify", missing: "variable" };
      name = question === ambiguousQuestion ? "clarify-ambiguous" : "clarify";
    } else if (question === "海水为什么是咸的？") {
      plan = blank;
      name = "general";
    } else if (question === "Fixture returns an unregistered variable") {
      plan = { ...blank, ...target, action: "read", variable: "unregistered" };
      name = "unregistered-variable";
    } else if (question === "Fixture returns another version") {
      plan = { ...blank, ...target, action: "read", version: "v2" };
      name = "unauthorized-version";
    } else if (question === "Fixture returns a malformed response") {
      plan = blank;
      name = "invalid-plan";
    } else {
      assert.equal(question, "Fixture returns a provider failure");
      plan = blank;
      name = "provider-authentication-failure";
      http = 401;
    }
    if (!name.startsWith("reuse")) assert.deepEqual(modelEvidence, []);
    attempts.push({ case: name, requestSha256: createHash("sha256").update(bytes).digest("hex"), http, archiveCount: modelEvidence.length });
    if (http === 401) {
      response.writeHead(401, { "Content-Type": "text/plain" });
      response.end("Unauthorized fixture-private-text");
      return;
    }
    writeSse(response, name === "invalid-plan" ? "not JSON" : JSON.stringify(plan));
  }

  const server = createServer((request, response) => {
    void respond(request, response).catch(error => {
      errors.push(error);
      response.writeHead(500);
      response.end();
    });
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return {
    env: { DEEPSEEK_API_KEY: modelKey, ONEEARTH_OBSERVATION_FIXTURE_PORT: String(address.port),
      ONEEARTH_OBSERVATION_FIXTURE_TRANSPORT: transportLog },
    transportLog, attempts, errors,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    },
  };
}
