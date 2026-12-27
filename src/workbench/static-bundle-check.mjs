import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { build } from "vite";

// Run this before building a candidate that will be deployed. The load guard
// rejects the source path before Vite reads or compiles that file.
let blocked = false;
let bundle;
try {
  bundle = await build({ logLevel: "silent", build: { write: false, copyPublicDir: false }, plugins: [{
    name: "oneearth-workbench-static-input-check",
    enforce: "pre",
    load(id) {
      if (id.replaceAll("\\", "/").split("?")[0].endsWith("/src/data/evidence/haina.json")) {
        blocked = true;
        throw new Error("Blocked legacy static catalogue import");
      }
    },
  }] });
} catch {
  process.exitCode = 1;
  console.log(JSON.stringify({ status: blocked ? "blocked-static-import" : "build-error", ...(blocked ? { path: "src/data/evidence/haina.json" } : {}) }));
}
if (bundle) {
  const out = Array.isArray(bundle) ? bundle : [bundle];
  const chunks = out.flatMap(part => part.output ?? []).filter(part => part.type === "chunk");
  assert.ok(chunks.length);
  for (const chunk of chunks) assert.ok(!Object.keys(chunk.modules).some(id => id.includes("/src/data/evidence/haina.json")));
  console.log(JSON.stringify({ status: "checked", chunks: chunks.map(chunk => ({
    file: chunk.fileName, bytes: Buffer.byteLength(chunk.code), sha256: createHash("sha256").update(chunk.code).digest("hex"),
  })) }));
}
