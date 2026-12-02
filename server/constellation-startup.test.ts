import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("workbench and workers can concurrently open a fresh observations index", {timeout:20_000}, async () => {
  const directory = await mkdtemp(join(tmpdir(), "oneearth-observation-startup-"));
  const filename = join(directory, "observations.sqlite");
  const entry = new URL("./constellations.ts", import.meta.url).href;
  const script = `
    import { constellationService } from ${JSON.stringify(entry)};
    process.once("message", file => {
      const service = constellationService(file, {});
      if (service.latest().records.length !== 0) process.exitCode = 1;
      service.close();
      process.disconnect();
    });
    process.send("ready");
  `;
  const children = Array.from({length:4}, () => spawn(process.execPath,
    ["--import", "tsx", "--input-type=module", "-e", script], {stdio:["ignore","ignore","inherit","ipc"]}));
  try {
    const exits = children.map(child => once(child, "exit"));
    await Promise.all(children.map((child,i) => Promise.race([
      once(child, "message"),
      exits[i].then(() => { throw Error("Observation process exited before startup"); }),
    ])));
    for (const child of children) child.send(filename);
    for (const [code] of await Promise.all(exits)) assert.equal(code, 0);
  } finally {
    for (const child of children) if (child.connected) child.kill();
    await rm(directory, {recursive:true, force:true});
  }
});
