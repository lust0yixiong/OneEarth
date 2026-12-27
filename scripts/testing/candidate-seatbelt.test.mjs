import assert from "node:assert/strict";
import {execFile, spawnSync} from "node:child_process";
import {once} from "node:events";
import {mkdtempSync, readFileSync, rmSync} from "node:fs";
import {createServer} from "node:net";
import {join} from "node:path";
import test from "node:test";
import {promisify} from "node:util";
import {policyFor, reserveSpatialPorts, sandbox, spatialNames, verifiedPolicy} from "./candidate-seatbelt.mjs";

const run = promisify(execFile);
const root = t => {
  const path = mkdtempSync("/tmp/oneearth-candidate-");
  t.after(() => rmSync(path, {recursive:true, force:true}));
  return path;
};
const json = file => JSON.parse(readFileSync(file,"utf8"));

test("profiles contain only exact fixture endpoints and cannot grant protected targets", () => {
  for (const value of [0,11906,5174,5433,5474,5475,5476,65536,"localhost:*","*", "203.0.113.1:443"])
    assert.throws(() => policyFor([value]), /Unsafe fixture port/);
  assert.throws(() => policyFor([], {socketRoot:"/tmp"}));
  const policy = policyFor([11904,11905,11907]);
  assert.match(policy, /\(deny network-outbound\)/);
  assert.doesNotMatch(policy, /localhost:\*/);
  assert.equal(policy.match(/remote tcp/g).length,3);
  assert.match(policy, /deny network-bind/);
});

test("offline build and every staged TCP profile require real reception and kernel refusal", async t => {
  const dir = root(t);
  const reservation = await reserveSpatialPorts();
  try {
    const {plan} = reservation;
    assert.deepEqual(Object.keys(plan), spatialNames);
    const profiles = [
      ["build",[],{}],
      ["controller",[56578,11904,11905],{bindPorts:[11904,11905]}],
      ["browser",[11904,11905,11907],{browser:true,bindPorts:[11907]}],
      ["spatial",Object.values(plan),{socketRoot:dir,bindPorts:Object.values(plan)}],
      ["spatialBrowser",[plan.workbench],{browser:true}],
    ];
    for (const [name, ports, options] of profiles) {
      const profile = await verifiedPolicy(dir,name,ports,options);
      const proof = json(join(dir,name+"-isolation.json"));
      assert.equal(proof.accepted,1);
      assert.equal(proof.deniedConnections,0);
      assert.ok(["EPERM","EACCES"].includes(proof.actualDenied));
      assert.equal(profile,readFileSync(join(dir,name+".sb"),"utf8"));
      assert.ok(!profile.includes("localhost:"+proof.positivePort+'"'));
    }
    await reservation.release("workbench");
    const {stdout} = await run(sandbox,["-p",policyFor([], {bindPorts:[plan.workbench]}),process.execPath,"-e",`
      const net = require("node:net");
      for (const port of [Number(process.argv[1]),0]) {
        const s=net.createServer().on("error", e=>console.log(e.code));
        s.listen(port,"127.0.0.1",()=>{ console.log(s.address().port); s.close(); });
      }
    `,String(plan.workbench)],{timeout:5000,env:{PATH:process.env.PATH}});
    assert.deepEqual(stdout.trim().split("\n").sort(),[String(plan.workbench),"EPERM"].sort());
  } finally { await reservation.release(); }
  // Both a process and its child inherit this same profile. No second installation.
  const counts = [0,0];
  const peers = counts.map((_,i)=>createServer(c=>{counts[i]++; c.end("ok");}));
  try {
    for (const listener of peers) await once(listener.listen(0,"127.0.0.1"),"listening");
    const [yes,no] = peers.map(s=>s.address().port);
    const program = 'const net=require("node:net");for(const p of ['+yes+','+no+']){const c=net.connect(p,"127.0.0.1");c.on("data",d=>console.log(d.toString()));c.on("error",e=>console.log(e.code));}';
    const child = 'require("node:child_process").execFileSync(process.execPath,["-e",process.argv[1]],{stdio:"inherit"})';
    const {stdout} = await run(sandbox,["-p",policyFor([yes]),process.execPath,"-e",child,program],
      {env:{PATH:process.env.PATH},timeout:6000});
    assert.match(stdout,/^ok$/m);
    assert.match(stdout,/^(EPERM|EACCES)$/m);
    assert.deepEqual(counts,[1,0]);
  } finally { for (const listener of peers) listener.close(); }
});

test("a database profile can only open sockets in the fixture directory", async t => {
  const dir = root(t), other = root(t);
  const servers = [];
  const counts = [0,0];
  try {
    for (const [i,base] of [dir,other].entries()) {
      const server = createServer(c=>{counts[i]++;c.end("ok");});
      servers.push(server);
      await once(server.listen(join(base,"owned.sock")),"listening");
    }
    const policy = await verifiedPolicy(dir,"database",[],{socketRoot:dir,bindPorts:[56578]});
    for (const [i,base] of [dir,other].entries()) {
      const {stdout} = await run(sandbox, ["-p",policy,process.execPath,"-e",
        'require("node:net").connect(process.argv[1]).on("data",d=>console.log(d.toString())).on("error",e=>console.log(e.code))',
        join(base,"owned.sock")],{timeout:5000,env:{PATH:process.env.PATH}});
      assert.match(stdout.trim(),i ? /^(EPERM|EACCES)$/ : /^ok$/);
    }
    assert.deepEqual(counts,[1,0]);
  } finally { for (const server of servers) server.close(); }
});

test("nested Seatbelt fails closed before creating a controller, database or browser", t => {
  const output = join(root(t),"nested");
  const result = spawnSync(sandbox,["-p","(version 1) (allow default) (deny network-outbound)",process.execPath,"scripts/test-v12-seatbelt.mjs","--test-nested-denial","--output",output],
    {env:{PATH:process.env.PATH},timeout:10000,encoding:"utf8"});
  assert.equal(result.status,1);
  const report = json(join(output,"report.json"));
  assert.equal(report.passed,false);
  assert.equal(report.cleanup,true);
  assert.equal(report.owned,undefined);
  assert.deepEqual(report.commands,[]);
  assert.match(report.errors.join(" "),/sandbox_apply: Operation not permitted/);
  assert.equal(report.testOnly,"nested-denial");
  assert.equal(report.headFailure?.status,71);
  assert.equal(report.headFailure.signal,null);
  assert.match(report.headFailure.stderr,/^sandbox-exec: sandbox_apply: Operation not permitted$/u);
  assert.equal(report.identity,undefined);
  assert.deepEqual(report.stages,[]);
  assert.deepEqual(report.cleanupErrors,[]);
});
