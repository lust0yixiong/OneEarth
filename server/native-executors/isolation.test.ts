import test,{type TestContext} from "node:test";
import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {createHash,randomUUID} from "node:crypto";
import fs,{existsSync,mkdtempSync,mkdirSync,readFileSync,realpathSync,renameSync,rmSync,symlinkSync,utimesSync,writeFileSync} from "node:fs";
import {syncBuiltinESMExports} from "node:module";
import {createServer} from "node:net";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {promisify} from "node:util";
import {fileURLToPath} from "node:url";
import {nativeBinaryDigest,nativePins} from "./binary.mjs";
import {nativeRunPaths,nativeSandboxProfile} from "./isolation.mjs";
import {roleSandbox} from "../../scripts/macos-role-profile.mjs";

const exec=promisify(execFile),mac=process.platform==="darwin",cliTests=process.env.ONEEARTH_TEST_NATIVE_CLIS==="1";
function temporary(t:TestContext){
 const root=mkdtempSync(join(mac?"/private/tmp":tmpdir(),"oe-isolation-"));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 return root;
}
function phasePaths(root:string){
 const run=join(root,randomUUID()),phase=join(run,"phase-0");mkdirSync(phase,{recursive:true,mode:0o700});
 return nativeRunPaths(root,phase);
}
async function listener(t:TestContext) {
 const server=createServer(socket=>socket.end("fixture"));
 await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
 t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())));
 return (server.address() as {port:number}).port;
}

test("digest checks the opened regular file across replacement and same-size rewrites",t=>{
 const root=temporary(t),path=join(root,"binary"),other=join(root,"replacement"),date=new Date(1700000000000);
 const digest=(v:string)=>createHash("sha256").update(v).digest("hex");
 writeFileSync(path,"one");utimesSync(path,date,date);assert.equal(nativeBinaryDigest(path),digest("one"));
 writeFileSync(other,"two");utimesSync(other,date,date);renameSync(other,path);
 assert.equal(nativeBinaryDigest(path),digest("two"));
 writeFileSync(path,"six");utimesSync(path,date,date);assert.equal(nativeBinaryDigest(path),digest("six"));
 assert.throws(()=>nativeBinaryDigest(root),/regular file/);
});

test("native digest rereads the opened file when metadata is unchanged",t=>{
 const path=join(temporary(t),"binary");
 writeFileSync(path,"two");
 const prior=nativeBinaryDigest(path);
 // Observe real reads without altering the bytes or the filesystem clock.
 const read=t.mock.method(fs,"readSync");
 try{
  syncBuiltinESMExports();
  assert.equal(nativeBinaryDigest(path),prior);
  assert.ok(read.mock.calls.some(call=>call.result===3),"Matching file metadata does not prove byte identity");
  writeFileSync(path,"six");
  assert.equal(nativeBinaryDigest(path),nativeBinaryDigest(path,false));
 }finally{read.mock.restore();syncBuiltinESMExports();}
});

test("native policy confines the spawned process to its phase, persistent state and assigned listener",{skip:!mac},async t=>{
 const root=temporary(t),paths=phasePaths(root),sibling=phasePaths(root),outside=join(root,"external");
 const providerJournal=join(paths.directory,"provider.ndjson"),link=join(paths.directory,"link");
 mkdirSync(paths.shared[2],{mode:0o700});writeFileSync(outside,"external");writeFileSync(providerJournal,"owner");
 writeFileSync(join(sibling.directory,"item"),"sibling");symlinkSync(outside,link);
 symlinkSync(sibling.directory,paths.shared[0]);assert.throws(()=>nativeRunPaths(root,paths.directory),/canonical/);rmSync(paths.shared[0]);
 const allowed=await listener(t),other=await listener(t),node=realpathSync(process.execPath);
 const profile=nativeSandboxProfile(paths,node,allowed,"claude"),args=[paths.shared[2],outside,link,join(sibling.directory,"item"),providerJournal,allowed,other];
 const js=`
 const fs=require("node:fs"),net=require("node:net"),assert=require("node:assert/strict");
 const [work,outside,link,sibling,journal,a,b]=JSON.parse(process.argv[1]);
 const denied=action=>assert.throws(action,e=>["EPERM","EACCES"].includes(e.code));
 const connect=p=>new Promise((resolve,reject)=>{const s=net.connect(p,"127.0.0.1");s.on("error",reject);s.on("data",v=>resolve(String(v)));});
 (async()=>{
  fs.writeFileSync(work+"/mine","ok");assert.equal(fs.readFileSync(work+"/mine","utf8"),"ok");
  for(const path of [outside,link,sibling]){denied(()=>fs.readFileSync(path));denied(()=>fs.writeFileSync(path,"changed"));}
  denied(()=>fs.writeFileSync(journal,"changed"));denied(()=>fs.unlinkSync(journal));
  assert.equal(await connect(a),"fixture");await assert.rejects(connect(b),e=>["EPERM","EACCES"].includes(e.code));
 })().catch(e=>{console.error(e);process.exitCode=1;});`;
 await exec("/usr/bin/sandbox-exec",["-p",profile,node,"-e",js,JSON.stringify(args)],{cwd:paths.directory,timeout:6000,env:{OPENSSL_CONF:"/dev/null"}});
 assert.equal(readFileSync(outside,"utf8"),"external");assert.equal(readFileSync(providerJournal,"utf8"),"owner");
});

test("Mach lookup grants are individually scoped to the runtime's managed policy lookup",{skip:!mac},async t=>{
 const root=temporary(t),paths=phasePaths(root),probe=join(root,"policy-check"),source=join(root,"policy-check.c");
 // Query this process's active policy without sending any message to the named services.
 writeFileSync(source,`#include <stdio.h>
#include <unistd.h>
extern int sandbox_check(pid_t, const char *, int, ...);
int main(void) {
 const char *names[]={"com.apple.cfprefsd.agent","com.apple.securityd","com.apple.coreservices.launchservicesd","com.oneearth.fixture"};
 for(unsigned i=0;i<4;i++) printf("%d ",sandbox_check(getpid(),"mach-lookup",2,names[i])==0);
 return 0;
}`);
 await exec("/usr/bin/cc",[source,"-o",probe,"-lsandbox"],{cwd:root});
 for(const kind of ["codex","claude"]){
  const profile=nativeSandboxProfile(paths,probe,59083,kind);
  const {stdout}=await exec("/usr/bin/sandbox-exec",["-p",profile,probe],{cwd:paths.directory,env:{}});
  assert.equal(stdout.trim(),kind==="codex"?"1 0 0 0":"0 0 0 0");
 }
});

test("reinstalled application roles retain data writes while protecting control files, deployments and parent directories",{skip:!mac},async t=>{
 const root=temporary(t),home=join(root,"home"),product=join(home,"managed-product"),storage=join(product,"storage-primary");
 const release=join(product,"releases","v1"),rollback=join(product,"application-rollbacks","before","job.plist");
 const prototype=join(root,"new checkout"),old=join(root,"old checkout");
 const config=join(storage,"deployment.env"),state=join(storage,"app-state"),nativeState=join(state,"native");
 const obs=join(storage,"custom","observation.sqlite"),coverage=join(storage,"custom","coverage.sqlite"),admin=join(storage,"custom","boundaries");
 const packageParent=join(root,"tool installations"),node=join(packageParent,"node","bin","node");
 const garage=join(packageParent,"garage","garage"),pg=join(packageParent,"Postgres.app","Contents","Versions","18","bin","postgres");
 const pgLibrary=join(packageParent,"Postgres.app","Contents","Versions","18","lib","extension");
 const modules=join(root,"module-install","modules"),externalModule=join(modules,"tsx","loader");
 const dirty=[join(old,"item"),join(prototype,"item"),join(release,"item"),config,rollback,join(storage,"garage.toml"),
  join(storage,"postgres","table"),join(storage,"garage-data","object"),join(storage,"future-config"),node,garage,pg,pgLibrary,externalModule];
 for(const file of dirty){mkdirSync(join(file,".."),{recursive:true,mode:0o700});writeFileSync(file,"unchanged");}
 mkdirSync(nativeState,{recursive:true,mode:0o700});mkdirSync(admin,{recursive:true,mode:0o700});
 symlinkSync(modules,join(release,"node_modules"));
 const credentials=join(product,"access.json");
 writeFileSync(credentials,JSON.stringify({ONEEARTH_DEEPSEEK_FETCH:"false"}),{mode:0o600});
 const credentialsModule=fileURLToPath(new URL("../../scripts/credentials.mjs",import.meta.url));
 const profilesModule=fileURLToPath(new URL("../user-model-profiles.ts",import.meta.url));
 const pgSocket=join(root,"pg-socket");mkdirSync(pgSocket,{mode:0o700});
 const socketPath=join(pgSocket,"postgres.sock"),local=createServer(socket=>socket.end("fixture"));
 await new Promise<void>(resolve=>local.listen(socketPath,resolve));
 t.after(()=>new Promise<void>(resolve=>local.close(()=>resolve())));
 const previous='(version 1) (allow default) (deny file-read* (subpath '+JSON.stringify(old)+')) (allow file-write*)';
 const script=`
 const fs=require("node:fs"),net=require("node:net"),assert=require("node:assert/strict");
 const p=JSON.parse(process.argv[1]),denied=op=>assert.throws(op,e=>["EPERM","EACCES"].includes(e.code));
 for(const file of p.dirty)denied(()=>fs.writeFileSync(file,"changed"));
 for(const file of p.dirty.slice(0,2))denied(()=>fs.readFileSync(file));
 for(const dir of p.parents)denied(()=>fs.renameSync(dir,dir+"-moved"));
 assert.equal(fs.readFileSync(p.config,"utf8"),"unchanged");
 assert.deepEqual(require(p.credentialsModule).readCredentials(p.credentials),{ONEEARTH_DEEPSEEK_FETCH:"false"});
 denied(()=>fs.writeFileSync(p.credentials,"bad"));denied(()=>fs.linkSync(p.config,p.state+"/config-alias"));
 for(const name of ["observations.sqlite","source-preview","admin-boundaries","tmp"])fs.writeFileSync(p.state+"/"+name,"ok");
 const profiles=require(p.profilesModule).userModelProfiles(p.state),profileDir=p.state+"/user-model-profiles";
 const reference=p.state+"/fixture-profile-id",model="fixture-model",fixtureToken="local-test-only";
 const save=()=>profiles.save({baseUrl:"https://example.invalid",modelId:model,protocol:"responses",label:"fixture",apiKey:fixtureToken},"owner",false);
 if(p.role==="workbench"){
  const saved=save();fs.writeFileSync(reference,saved.id);assert.equal(profiles.get(saved.id,model).token,fixtureToken);
 }else{
  const id=fs.readFileSync(reference,"utf8");
  if(p.role==="worker")assert.equal(profiles.get(id,model).token,fixtureToken);
  else {denied(()=>profiles.get(id,model));denied(()=>fs.readFileSync(profileDir+"/key"));}
  denied(save);denied(()=>fs.writeFileSync(profileDir+"/key","changed"));
  denied(()=>fs.renameSync(p.state,p.state+"-moved"));denied(()=>fs.renameSync(profileDir,profileDir+"-moved"));
 }
 const write=file=>fs.writeFileSync(file,"ok");
 if(p.runtime){write(p.nativeState+"/request");write(p.obs+"-wal");write(p.admin+"/cache");}else{
  denied(()=>write(p.nativeState+"/request"));denied(()=>write(p.obs+"-wal"));denied(()=>write(p.admin+"/cache"));
 }
 if(p.spatial)write(p.coverage+"-shm");else denied(()=>write(p.coverage+"-shm"));
 denied(()=>write(p.obs+".unrelated"));
 const socket=net.connect(p.socketPath);
 socket.on("error",e=>assert.ok(["EPERM","EACCES"].includes(e.code)));
 socket.on("connect",()=>{throw Error("Role reached the administrative Unix socket");});`;
 const options={prototype,home,release,product,config,credentials,programs:[node,garage,pg],modulePaths:[modules],
  state,nativeState,pgSocket,adminBoundaryDir:admin,observationDb:obs,coverageDb:coverage};
 let other=previous;
 for(const role of ["workbench","worker","discovery","spatial","workbench"]){
  const rules={...options,role,previousProfiles:[other]},profile=roleSandbox(previous,rules);
  assert.equal(roleSandbox(profile,rules),profile);
  assert.equal(roleSandbox(other,rules),profile,"An inherited role profile must apply the new role permissions.");
  const args={dirty,config,credentials,credentialsModule,profilesModule,role,parents:[packageParent,join(root,"module-install"),product],state,nativeState,socketPath,obs,coverage,admin,
   runtime:["workbench","worker"].includes(role),spatial:role==="spatial"};
  await exec("/usr/bin/sandbox-exec",["-p",profile,process.execPath,"--import",import.meta.resolve("tsx"),"-e",script,JSON.stringify(args)],{cwd:root,timeout:8000,env:{OPENSSL_CONF:"/dev/null",TMPDIR:root}});
  other=profile;
 }
 assert.throws(()=>roleSandbox(previous,{...options,role:"worker",state:storage}),/重叠/);
 assert.throws(()=>roleSandbox(previous,{...options,role:"spatial",state:join(storage,"postgres")}),/重叠/);
 for(const file of dirty)assert.equal(readFileSync(file,"utf8"),"unchanged");
});

for(const kind of ["codex","claude"] as const){
 test(kind+" pinned CLI retains the original session and receipts through the supervised runner",{skip:!mac||!cliTests,timeout:90000},async t=>{
  assert.ok(existsSync(nativePins[kind].binary),"Install the release-pinned native CLI to run this proof.");
  const root=temporary(t),supervisor=fileURLToPath(new URL("../../scripts/macos-native-supervisor.mjs",import.meta.url));
  const proof=fileURLToPath(new URL("../../scripts/isolated-executor-loop/supervised-native.proof.mjs",import.meta.url));
  const product=join(root,"product"),storage=join(product,"storage-primary"),state=join(storage,"app-state"),nativeState=join(state,"native");
  mkdirSync(nativeState,{recursive:true,mode:0o700});
  const release=fileURLToPath(new URL("../../",import.meta.url));
  const role=roleSandbox(undefined,{home:root,product,prototype:join(root,"prototype"),release,config:join(storage,"deployment.env"),credentials:undefined,
   role:"worker",programs:[process.execPath],modulePaths:[],pgSocket:undefined,state,nativeState,adminBoundaryDir:undefined,observationDb:undefined,coverageDb:undefined});
  const {stdout}=await exec(process.execPath,[supervisor,nativeState,role,process.execPath,"--import","tsx",proof,kind],{
   timeout:80000,env:{HOME:root,TMPDIR:root,OPENSSL_CONF:"/dev/null",PATH:"/usr/bin:/bin",ONEEARTH_NATIVE_STATE_DIR:nativeState},
  });
  assert.deepEqual(JSON.parse(stdout),{kind,phases:2,requests:kind==="codex"?2:3,receipt:true,substitutionRejected:true,lease:kind==="claude"?"expired":"live"});
 });
}
