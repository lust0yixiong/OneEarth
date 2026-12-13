import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {cp, mkdir, mkdtemp, readdir, rm, symlink} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";

test("the launcher rejects prototype paths and conflicting listener ports before starting services", async t => {
  const root = await mkdtemp(join(tmpdir(), "oneearth-launch-isolation-"));
  t.after(() => rm(root, {recursive: true, force: true}));
  const app = join(root, "oneearth");
  const prototype = join(root, "oneearth-app");
  await mkdir(join(app, "scripts"), {recursive: true});
  await mkdir(prototype);
  for (const name of ["launch.mjs", "credentials.mjs"]) {
    await cp(new URL(name, import.meta.url), join(app, "scripts", name));
  }
  await symlink(prototype, join(app, "alias"));

  for (const [env, reason] of [
    [{ONEEARTH_PORT: "5174"}, /与原型冲突/],
    [{ONEEARTH_DISCOVERY_PORT: "5274"}, /端口重复/],
    [{ONEEARTH_STATE_DIR: "../oneearth-app/new-state"}, /文件路径指向原型/],
    [{ONEEARTH_RESULT_DB: "alias/results.sqlite"}, /文件路径指向原型/],
  ]) {
    const run = spawnSync(process.execPath, ["scripts/launch.mjs"], {
      cwd: app, env: {HOME: root, ...env}, encoding: "utf8", timeout: 5000,
    });
    assert.ifError(run.error);
    assert.equal(run.status, 1);
    assert.match(run.stderr, reason);
  }
  assert.deepEqual(await readdir(app), ["alias", "scripts"]);
  assert.deepEqual(await readdir(prototype), []);
});
