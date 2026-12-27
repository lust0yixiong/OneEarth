import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {isAbsolute, resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {parseArgs} from "node:util";
import * as platform from "./testing/platform-acceptance.mjs";
import {linuxPlan, runLinux, stages} from "./testing/linux-runner.mjs";

const root = fileURLToPath(new URL("../",import.meta.url));
const {values} = parseArgs({options:{plan:{type:"boolean"}, sha:{type:"string"}, tree:{type:"string"},
  executor:{type:"string"},output:{type:"string"},stage:{type:"string"}}});
const plan = linuxPlan(await platform.platformPlan("linux"));
if (values.plan) {
  assert.equal(Object.keys(values).length,1);
  console.log(JSON.stringify(plan));
} else {
  const {sha,tree,executor,output,stage} = values;
  assert.ok(sha && tree && output && executor && isAbsolute(executor), "Supply --sha --tree --executor ABSOLUTE_PATH --output NEW_DIRECTORY");
  assert.ok(stage===undefined || stages.includes(stage), "Unknown stage");
  const destination = resolve(output);
  assert.ok(!destination.startsWith(root), "Keep evidence outside the checkout");
  const git = (...args) => execFileSync("git",["--no-replace-objects","--no-optional-locks",...args],{cwd:root,encoding:"utf8"}).trim();
  const verify = () => {
    assert.match(sha,/^[a-f0-9]{40}$/);
    assert.match(tree,/^[a-f0-9]{40}$/);
    assert.equal(typeof platform.executionErrors,"function","Missing execution checks");
    assert.equal(platform.verifyPlatformSources(root),plan.manifestSha256,"Manifest changed");
    const [head, actualTree] = git("rev-parse","HEAD","HEAD^{tree}").split("\n");
    assert.ok(!git("status","--porcelain=v1","--untracked-files=all"),"Use a clean checkout");
    return {sha:head,tree:actualTree};
  };
  const report = runLinux({root, executor, output:destination, identity:{sha,tree}, plan, stage, verify, validate:platform.validatePlatformReport});
  console.log(JSON.stringify({output:destination,passed:report.passed,directedPassed:report.directedPassed,failures:report.failures.length}));
  process.exitCode = Number(!(report.passed || report.directedPassed));
}
