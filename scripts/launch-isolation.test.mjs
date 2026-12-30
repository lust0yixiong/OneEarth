import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {cp, mkdir, mkdtemp, readdir, rm, symlink} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {buildRoleEnv, launchInputs, roleGrants} from "./credentials.mjs";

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

test("role policies protect both model profile directories and reject mismatched state roots", async t => {
  const {roleSandbox} = await import("./macos-role-profile.mjs");
  const {realpath, rename} = await import("node:fs/promises");
  const root = await realpath(await mkdtemp(join(tmpdir(), "oneearth-role-policy-")));
  t.after(() => rm(root, {recursive: true, force: true}));
  const real = join(root, "storage"), alias = join(root, "alias"), parent = join(root, "parent");
  await mkdir(real);
  await symlink(real, parent);
  await symlink(parent, alias);
  const state = join(alias, "future", "state"), expectedState = join(real, "future", "state");
  const options = {home: root, prototype: join(root, "prototype"), product: join(root, "product"),
    config: join(root, "config"), release: join(root, "release"), state, expectedState};
  const names = ["user-model-profiles", "workspace-model-profiles"];
  const inherited = '(version 1)\n(allow default)\n(deny file-write* (subpath ' + JSON.stringify(real) + '))';
  for (const existing of [false, true]) {
    if (existing) for (const name of names) await mkdir(join(expectedState, name), {recursive: true});
    for (const role of ["discovery", "spatial", "worker"]) {
      const inputs = {...options, role};
      const policy = roleSandbox(inherited, inputs);
      assert.ok(policy.startsWith(inherited + "\n"));
      assert.equal(roleSandbox(policy, inputs), policy);
      const generated = policy.slice(inherited.length).split("\n");
      const rule = prefix => generated.find(line => line.startsWith("(deny " + prefix + " "));
      for (const base of [state, expectedState]) for (const name of names) {
        const file = JSON.stringify(join(base, name));
        const target = "(subpath " + file + ")";
        assert.ok(rule("file-write* file-link")?.includes(target));
        assert.ok(rule("file-write-unlink (path-ancestors")?.includes(file));
        assert.ok(rule(role === "worker" ? "file-clone" : "file-read* file-clone file-link")?.includes(target));
        if (role === "worker") assert.ok(!generated.some(line => line.startsWith("(deny file-read") && line.includes(target)));
      }
      for (const path of [alias, parent, real, join(real, "future"), expectedState]) {
        const literal = "(literal " + JSON.stringify(path) + ")";
        assert.ok(generated.some(line => line.startsWith("(deny file-write-unlink (literal ") && line.includes(literal)));
        assert.ok(rule("file-write-create")?.includes(literal));
      }
      const next = join(root, "next");
      const moved = roleSandbox(policy, {...inputs, state: next, expectedState: next});
      for (const name of names) {
        assert.ok(moved.includes(JSON.stringify(join(next, name))));
        for (const old of [state, expectedState]) assert.ok(!moved.includes(JSON.stringify(join(old, name))));
      }
      assert.throws(() => roleSandbox(inherited, {...inputs, expectedState: next}), /状态根解析不一致/);
    }
    if (!existing) assert.deepEqual(await readdir(real), []);
  }
  for (const name of names) {
    const dir = join(expectedState, name);
    await rename(dir, dir + "-saved");
    for (const destination of [dir + "-saved", join(root, "outside")]) {
      await symlink(destination, dir);
      for (const role of ["worker", "discovery", "spatial"])
        assert.throws(() => roleSandbox(inherited, {...options, role}), /模型配置目录/);
      await rm(dir);
    }
    await rename(dir + "-saved", dir);
  }
  await rm(parent);
  await symlink(root, parent);
  assert.throws(() => roleSandbox(inherited, {...options, role: "worker"}), /状态根解析不一致/);
});


test("the launcher constructs role environments from named inputs only, including seed", () => {
  const roles=["spatial","discovery","workbench","worker","seed"];
  const access={
    ONEEARTH_SPATIAL_DATABASE_URL:["spatial","seed"],
    ONEEARTH_DISCOVERY_DATABASE_URL:["discovery"],
    ONEEARTH_RUNTIME_DATABASE_URL:["workbench","worker"],
    AWS_ACCESS_KEY_ID:["spatial","seed"], AWS_SECRET_ACCESS_KEY:["spatial","seed"],
    ONEEARTH_SPATIAL_MAP_TOKEN:["spatial","workbench"],
    ONEEARTH_DISCOVERY_PROJECTION_TOKEN:["spatial","discovery"],
    ONEEARTH_DISCOVERY_COMPARISON_TOKEN:["workbench","discovery"],
    ONEEARTH_DISCOVERY_RECOVERY_TOKEN:["worker","discovery"],
    ONEEARTH_SKILL_SERVICE_TOKEN:["workbench","worker","discovery"],
    ONEEARTH_INVITE_ADMIN_ACCOUNT_ID:["workbench"], ONEEARTH_DIST_DIR:["workbench"],
    ONEEARTH_RUNTIME_STEP_CONCURRENCY:["worker"], ONEEARTH_IMERG_YEARS:["seed"],
    ONEEARTH_ADMIN_BOUNDARY_DIR:["spatial","workbench","worker"], ONEEARTH_ADMIN_BOUNDARIES_URL:["spatial"],
    ONEEARTH_SEED_SERVICE_ACCESS_FILE:[],
    ONEEARTH_NATIVE_BROKER_KEY:["worker","workbench"],
    ONEEARTH_SERVICE_ACCESS_FILE:[], ONEEARTH_CREDENTIALS_FILE:[], ONEEARTH_FUTURE_SECRET:[],
    AWS_PROFILE:[], PRIVATE_TOKEN:[], ONEEARTH_ASSERTION_PG_PASSWORD:[],
  };
  const source=Object.fromEntries(Object.keys(access).map(key=>[key,key]));
  source.ONEEARTH_WORKER_SERVICE_ACCESS_FILE="own";
  const settings=launchInputs({PATH:"local"},{...source,PATH:"parent"});
  for (const role of roles) {
    const env=buildRoleEnv(role,settings);
    assert.equal(Object.getPrototypeOf(env),null);
    assert.equal(env.ONEEARTH_ROLE,role);
    assert.equal(env.PATH,"parent");
    assert(!("ONEEARTH_WORKER_SERVICE_ACCESS_FILE" in env));
    for (const [key,allowed] of Object.entries(access))
      assert.equal(env[key],key==="ONEEARTH_SERVICE_ACCESS_FILE"&&role==="worker"?"own":
        allowed.includes(role)?key:undefined,role+" "+key);
  }
});

test("catalog and recovery references need explicit role-scoped grants before lookup", () => {
  const env={ONEEARTH_MODEL_CATALOG_FILE:"/synthetic/catalog"};
  const catalog={version:1,services:[{credentialEnv:"CUSTOM_MODEL_TOKEN"}]};
  const roles=["workbench","worker"];
  const grants=roleGrants([["workbench",["CUSTOM_MODEL_TOKEN","UNUSED_TOKEN"]]],roles);
  const seen=[];
  const lookup=key=>{seen.push(key);return "fixture";};
  assert.throws(()=>buildRoleEnv("workbench",env,{catalog,lookup}),/workbench.*模型凭据/);
  assert.throws(()=>buildRoleEnv("worker",env,{catalog,grants,lookup}),/worker.*模型凭据/);
  assert.deepEqual(seen,[]);
  const child=buildRoleEnv("workbench",env,{grants,catalog,lookup});
  assert.equal(child.CUSTOM_MODEL_TOKEN,"fixture");
  assert.deepEqual(seen,["CUSTOM_MODEL_TOKEN"]);
  assert(!("UNUSED_TOKEN" in child));
  for (const role of ["spatial","discovery","seed"])
    assert(!("CUSTOM_MODEL_TOKEN" in buildRoleEnv(role,env,{grants,catalog,lookup})));
  for (const [role,key] of [["spatial","CUSTOM_MODEL_TOKEN"],["worker","AWS_SECRET_ACCESS_KEY"],
    ["workbench","ONEEARTH_DISCOVERY_A_RECOVERY_TOKEN"],["worker","ONEEARTH_SPATIAL_MAP_TOKEN"]])
    assert.throws(()=>roleGrants([[role,[key]]],[role]));
  const name="ONEEARTH_DISCOVERY_A_RECOVERY_TOKEN";
  const route={ONEEARTH_DISCOVERY_ROUTES:JSON.stringify({routes:[{recoveryTokenEnv:name}]})};
  assert.throws(()=>buildRoleEnv("worker",route,{lookup}),/查停凭据/);
  const worker=buildRoleEnv("worker",route,{lookup,grants:roleGrants([["worker",[name]]],roles)});
  assert.equal(worker[name],"fixture");
});

test("a service receives only the model selected for its own execution path", () => {
  const glm=JSON.stringify({executor:"claude",model:"glm-5.4",provider:"native",modelServiceId:"zhipu"});
  const flash=JSON.stringify({executor:"codex",model:"deepseek-flash",provider:"deepseek"});
  const source={ONEEARTH_CLAUDE_GLM_DEFAULT:"true",ONEEARTH_CLAUDE_BINARY:"fixture",
    DEEPSEEK_API_KEY:"fixture", ZHIPU_API_KEY:"fixture", ONEEARTH_MODEL_CATALOG_FILE:"/synthetic/catalog"};
  for (const role of ["spatial","discovery"]) {
    const flag="ONEEARTH_"+role.toUpperCase()+"_CHAT_MODEL";
    for (const name of Object.keys(source)) assert(!Object.hasOwn(buildRoleEnv(role,source),name));
    const selected=buildRoleEnv(role,launchInputs({}, {...source,[flag]:glm}));
    assert.equal(selected[flag],glm);
    assert.equal(selected.ZHIPU_API_KEY,"fixture");
    assert(!("DEEPSEEK_API_KEY" in selected || "ONEEARTH_MODEL_CATALOG_FILE" in selected));
  }
  for (const invalid of [flash,"bad",glm.replace("glm-5.4","other"),glm.replace("{",'{"extra":true,')]) {
    const env=buildRoleEnv("spatial",{...source,ONEEARTH_SPATIAL_CHAT_MODEL:invalid});
    assert(!("ZHIPU_API_KEY" in env || "ONEEARTH_SPATIAL_CHAT_MODEL" in env || "ONEEARTH_CLAUDE_BINARY" in env));
  }
  const discovery=buildRoleEnv("discovery",{...source,ONEEARTH_CLAUDE_GLM_DEFAULT:"false",ONEEARTH_DISCOVERY_CHAT_MODEL:flash});
  assert.equal(discovery.DEEPSEEK_API_KEY,"fixture");
  assert(!("ZHIPU_API_KEY" in discovery));
  assert.throws(()=>buildRoleEnv("discovery",{...source,ONEEARTH_DISCOVERY_CHAT_MODEL:flash}),/模型选择/);
  for (const role of ["workbench","worker"]) {
    const legacy={ONEEARTH_NATIVE_CODEX_TOKEN:"fixture",ONEEARTH_CLAUDE_BINARY:"fixture",ZHIPU_API_KEY:"fixture"};
    const env=buildRoleEnv(role,legacy);
    assert(!("ONEEARTH_NATIVE_CODEX_TOKEN" in env || "ONEEARTH_CLAUDE_BINARY" in env || "ZHIPU_API_KEY" in env));
    const active=buildRoleEnv(role,{...legacy,ONEEARTH_NATIVE_CODEX_ENDPOINT:"http://127.0.0.1:1/v1"});
    assert.equal(active.ONEEARTH_NATIVE_CODEX_TOKEN,"fixture");
    const builtin=buildRoleEnv(role,source,{catalog:{version:1,services:[]}});
    assert.equal(builtin.ZHIPU_API_KEY,"fixture");
    assert.equal(builtin.DEEPSEEK_API_KEY,"fixture");
  }
});

test("runtime and both spatial consumers share a single boundary base, seed has no service grant", async () => {
  const {adminBoundaryDirectory}=await import("../server/admin-boundary-directory.ts");
  const state=join(tmpdir(),"synthetic-state"), explicit=join(tmpdir(),"synthetic-boundaries");
  assert.equal(adminBoundaryDirectory(state,""),join(state,"admin-boundaries"));
  assert.equal(adminBoundaryDirectory(state,explicit),explicit);
  for (const role of ["spatial","discovery","workbench","worker","seed"]) {
    const source={ONEEARTH_ADMIN_BOUNDARY_DIR:explicit,ONEEARTH_SEED_SERVICE_ACCESS_FILE:"never",
      ONEEARTH_SERVICE_ACCESS_FILE:"unscoped",ONEEARTH_SPATIAL_SERVICE_ACCESS_FILE:"spatial-only"};
    const env=buildRoleEnv(role,launchInputs({},source));
    const consumer=["spatial","workbench","worker"].includes(role);
    assert.equal(env.ONEEARTH_ADMIN_BOUNDARY_DIR,consumer?explicit:undefined);
    if (consumer) assert.equal(adminBoundaryDirectory(state,env.ONEEARTH_ADMIN_BOUNDARY_DIR),explicit);
    assert.equal(env.ONEEARTH_SERVICE_ACCESS_FILE,role==="spatial"?"spatial-only":undefined);
    assert(!("ONEEARTH_SEED_SERVICE_ACCESS_FILE" in env));
  }
});

test("managed launch reads live role policy, sends only used names over fd 3 and blocks revocation before spawn", async t => {
  const {chmod,link,readFile,realpath,rename,unlink,writeFile}=await import("node:fs/promises");
  const {managedRoleArgs,managedPlan,installRolePolicy}=await import("./macos-role-launch.mjs");
  const {roleSandbox}=await import("./macos-role-profile.mjs");
  const home=await realpath(await mkdtemp(join(tmpdir(),"managed-grants-")));
  t.after(()=>rm(home,{recursive:true,force:true}));
  const product=join(home,"product"),source=join(home,"external.json"),credentials=join(product,"shared.json");
  const state=join(product,"storage-primary","app-state"), native=join(state,"native"),mac=process.platform==="darwin";
  const release=join(product,"releases","test"), storage=join(product,"storage-primary");
  const authority=join(product,"launch-authority"), config=join(storage,"deployment.env");
  const catalog=join(storage,"catalog.json"), marker=join(product,"started");
  const policy=role=>join(authority,role+".json");
  const put=(file,data)=>writeFile(file,data,{mode:0o600});
  for(const dir of [storage,authority,join(release,"server"),join(release,"scripts"),join(release,"node_modules/tsx")])
    await mkdir(dir,{recursive:true,mode:0o700});
  await mkdir(join(release,"server/native-executors"));
  await mkdir(native,{recursive:true,mode:0o700});
  await mkdir(join(state,"admin-boundaries"),{mode:0o700});
  for(const file of ["scripts/credentials.mjs","scripts/launch.mjs","scripts/macos-role-launch.mjs","scripts/macos-role-profile.mjs",
    "scripts/macos-native-supervisor.mjs","server/imerg-restriction.mjs",
    ...["spawn-runner","isolation","binary","runner","mcp"].map(name=>"server/native-executors/"+name+".mjs")])
    await cp(new URL("../"+file,import.meta.url),join(release,file));
  await put(join(release,"node_modules/tsx/package.json"),'{"name":"tsx","type":"module","main":"index.js"}');
  await put(join(release,"node_modules/tsx/index.js"),"");
  await put(join(release,"package.json"),'{"type":"module"}');
  await put(credentials,JSON.stringify({HAINA_ACCESS_KEY_ID:"synthetic"}));
  const serviceFiles=Object.fromEntries(["spatial","discovery","worker","workbench"].map(role=>[role,join(storage,role+".access")]));
  for(const [role,file] of Object.entries(serviceFiles))await put(file,role);
  const witness=`
    import {readFileSync,writeFileSync} from "node:fs";
    import assert from "node:assert/strict";
    const e=process.env,role=e.ONEEARTH_ROLE;
    const files=${JSON.stringify(serviceFiles)};
    assert.equal(e.ONEEARTH_SERVICE_ACCESS_FILE,files[role]);
    assert.equal(readFileSync(files[role],"utf8"),role);
    if(process.platform==="darwin"){
      assert.equal(e.ONEEARTH_STATE_DIR,${JSON.stringify(state)});
      const cache=()=>writeFileSync(e.ONEEARTH_STATE_DIR+"/admin-boundaries/probe","ok");
      if(role==="spatial")cache();
      else assert.throws(cache,err=>err.code==="EPERM"||err.code==="EACCES");
      for(const file of Object.values(files))if(file!==files[role])
        assert.throws(()=>readFileSync(file),err=>err.code==="EPERM"||err.code==="EACCES");
      for(const p of ${JSON.stringify([config,credentials,policy("workbench"),policy("worker")])}){
        assert.throws(()=>readFileSync(p),err=>err.code==="EPERM"||err.code==="EACCES");
      }
    }
    assert.equal(e.AWS_SECRET_ACCESS_KEY,role==="spatial"?"synthetic":undefined);
    assert.equal(e.HAINA_ACCESS_KEY_ID,role==="discovery"?"synthetic":undefined);
    assert.equal(e.ONEEARTH_CREDENTIALS_FILE,undefined);
    writeFileSync(${JSON.stringify(marker)},JSON.stringify({role,selected:e.SYNTH_MODEL_TOKEN==="synthetic",
      recovery:!!e.ONEEARTH_DISCOVERY_TEST_RECOVERY_TOKEN,broker:e.ONEEARTH_NATIVE_BROKER_REQUIRED==="true",
      leaked:["UNUSED_TOKEN","ONEEARTH_LAUNCH_GRANTS_FD","UNKNOWN"].some(k=>k in e)}),{flag:"wx"});
  `;
  for(const file of ["index","runtime-worker","discovery-service","spatial-service"])await put(join(release,"server",file+".ts"),witness);
  await put(catalog,JSON.stringify({version:1,services:[{credentialEnv:"SYNTH_MODEL_TOKEN",id:"fixture",label:"mock",
    protocol:"responses",models:[{id:"fake",capabilities:["structured-text"]}]}]}));
  const deployment=[
    "ONEEARTH_STATE_DIR="+JSON.stringify(state),
    "ONEEARTH_CREDENTIALS_FILE="+JSON.stringify(credentials),
    ...Object.entries(serviceFiles).map(([role,file])=>"ONEEARTH_"+role.toUpperCase()+"_SERVICE_ACCESS_FILE="+JSON.stringify(file)),
    "ONEEARTH_MODEL_CATALOG_FILE="+JSON.stringify(catalog),
    "ONEEARTH_DISCOVERY_ROUTES='"+JSON.stringify({routes:[{recoveryTokenEnv:"ONEEARTH_DISCOVERY_TEST_RECOVERY_TOKEN"}]})+"'",
    "ONEEARTH_DISCOVERY_TEST_RECOVERY_TOKEN="+"x".repeat(36),"SYNTH_MODEL_TOKEN=synthetic",
    "UNUSED_TOKEN=unused","AWS_SECRET_ACCESS_KEY=synthetic","UNKNOWN=synthetic",
  ].join("\n");
  await put(config,deployment);
  const rule=(role,patch={})=>JSON.stringify({role,version:1,mode:"dynamic-env",revision:"synthetic",
    verified:true,revoked:false,expiresAt:Date.now()+60000,keys:["SYNTH_MODEL_TOKEN","UNUSED_TOKEN",
    ...(role==="worker"?["ONEEARTH_DISCOVERY_TEST_RECOVERY_TOKEN"]:[])],...patch});
  const run=async(role,expected,extra={},supervised=false)=>{
    const profile=roleSandbox("(version 1) (allow default) (deny network*)",{
      role,release,product,state,config,credentials,home,nativeState:supervised?native:undefined,prototype:join(home,"prototype")});
    const [node,...args]=managedRoleArgs(process.execPath,release,product,role,profile,supervised?native:undefined);
    if(!mac){
      // Exercise the same plan and fd 3 on Linux without a product sandbox bypass.
      const fixture=`
        import {spawn} from "node:child_process";
        import {managedPlan} from "./scripts/macos-role-launch.mjs";
        try {
          const [product,role]=process.argv.slice(1);
          const {env,wire}=managedPlan(product,role,process.env);
          const child=spawn(process.execPath,["scripts/launch.mjs","--managed",role],{env,stdio:["inherit","inherit","inherit","pipe"]});
          child.stdio[3].end(wire);
          child.on("close",code=>process.exitCode=code??1);
        }catch(e){console.error(e.message);process.exitCode=1;}`;
      args.splice(0,args.length,"--input-type=module","-e",fixture,product,role);
    }
    const result=spawnSync(node,args,{cwd:release,env:{HOME:product,TMPDIR:product,UNKNOWN:"untrusted",...extra},
      encoding:"utf8",timeout:7000});
    assert.ifError(result.error);
    assert.equal(result.signal,null);
    assert.equal(result.status,expected?0:1,result.stderr);
    if(expected){
      assert.deepEqual(JSON.parse(await readFile(marker,"utf8")),
        {role,selected:["workbench","worker"].includes(role),recovery:role==="worker",broker:supervised,leaked:false});
      await unlink(marker);
      if(mac)t.diagnostic(role+" "+(supervised?"supervised":"direct")+" Seatbelt: deployment, credentials, both policies and three peer files denied; own file readable");
    }else{
      assert.equal(result.stderr.trim(),"OneEarth 托管角色配置或动态授权不可用，已拒绝启动。");
      await assert.rejects(readFile(marker),{code:"ENOENT"});
    }
  };
  const grant=policy("workbench");
  await put(join(storage,"workbench.json"),rule("workbench"));
  await run("workbench",false,{ONEEARTH_LAUNCH_GRANTS_FD:"3",SYNTH_MODEL_TOKEN:"inherited"});
  await run("workbench",false);
  const register=async(role,patch={})=>{
    await put(source,rule(role,patch));
    installRolePolicy(product,role,source);
  };
  await register("workbench");
  const plan=managedPlan(product,"workbench",{SYNTH_MODEL_TOKEN:"untrusted"});
  assert.deepEqual(JSON.parse(plan.wire),[["workbench",["SYNTH_MODEL_TOKEN"]]]);
  await run("worker",false);
  await register("worker");
  await run("workbench",true);
  await run("worker",true);
  await run("discovery",true);
  await run("spatial",true);
  if(mac){
    assert.equal(await readFile(join(state,"admin-boundaries","probe"),"utf8"),"ok");
    t.diagnostic("Default app-state/admin-boundaries: spatial write allowed, three other roles denied");
    await put(config,deployment+"\nONEEARTH_NATIVE_STATE_DIR="+JSON.stringify(native));
    for(const role of ["workbench","worker"])await run(role,true,{},true);
    await put(config,deployment);
  }
  await register("workbench",{revoked:true,revision:"revoked"});
  await run("workbench",false);
  if(mac){
    const {startManagedRole}=await import(join(release,"scripts/macos-role-launch.mjs"));
    const profile=roleSandbox(undefined,{role:"workbench",release,product,state,config,credentials,home,prototype:join(home,"prototype")});
    assert.throws(()=>startManagedRole(product,"workbench",{},profile),/已拒绝启动/);
  }
  await register("workbench",{revision:"renewed"});
  await run("workbench",true);
  for(const patch of [{revoked:true},{verified:false},{role:"worker"},{mode:"other"},{expiresAt:0},
    {keys:[]},{keys:["UNUSED_TOKEN"]},{keys:["AWS_SECRET_ACCESS_KEY"]},{extra:"not allowed"}]){
    await put(grant,rule("workbench",patch));
    await run("workbench",false);
  }
  await put(grant,rule("workbench"));
  await chmod(grant,0o644);
  await run("workbench",false);
  await chmod(grant,0o600);
  const saved=join(authority,"saved");
  await link(grant,saved);
  await run("workbench",false);
  await unlink(grant);
  await symlink(saved,grant);
  await run("workbench",false);
  await unlink(grant);
  await rename(saved,grant);
  await chmod(authority,0o755);
  await run("workbench",false);
  await chmod(authority,0o700);
  await run("workbench",true);
  await unlink(grant);
  await run("workbench",false);
});

test("offline managed policy provisioning requires explicit private inputs and replaces or revokes one role atomically", async t=>{
  const {chmod,link,lstat,readFile,realpath,unlink,writeFile}=await import("node:fs/promises");
  const {fileURLToPath}=await import("node:url");
  const {installRolePolicy,managedPlan,managedRoleArgs}=await import("./macos-role-launch.mjs");
  const home=await realpath(await mkdtemp(join(tmpdir(),"offline-policy-")));
  t.after(()=>rm(home,{recursive:true,force:true}));
  const root=join(home,"Library/Application Support/OneEarth Next"),storage=join(root,"storage-primary");
  const dir=join(root,"launch-authority"),file=join(dir,"workbench.json"),source=join(home,"external.json");
  const old=join(home,"Library/LaunchAgents/org.oneearth.next.plist");
  const put=(f,body)=>writeFile(f,body,{mode:0o600});
  await mkdir(storage,{recursive:true,mode:0o700});
  await mkdir(join(home,"Library/LaunchAgents"),{recursive:true,mode:0o700});
  await put(old,"legacy-job");
  const doc={version:1,mode:"dynamic-env",role:"workbench",verified:true,revoked:false,revision:"initial",expiresAt:Date.now()+60000,keys:[]};
  const register=(role="workbench",input=source)=>installRolePolicy(root,role,input);
  const cli=(role,expected,envHome=home)=>{
    if(process.platform!=="darwin"){
      if(expected)register(role);else assert.throws(()=>register(role));
      return;
    }
    const script=fileURLToPath(new URL("./macos-product-storage.mjs",import.meta.url));
    // Only the child sees this synthetic OS account. Even on regression it
    // cannot write outside the fixture, or anywhere on a mismatched HOME.
    const preload=`
      import os from "node:os";
      import {syncBuiltinESMExports} from "node:module";
      os.userInfo=()=>({homedir:${JSON.stringify(home)}});
      syncBuiltinESMExports();
    `;
    const result=spawnSync(process.execPath,["--no-warnings","--permission","--allow-fs-read=*",
      ...(envHome===home?["--allow-fs-write="+home]:[]),
      "--import","data:text/javascript,"+encodeURIComponent(preload),script,"policy",role,source],{
      cwd:home,env:{HOME:envHome,TMPDIR:home},timeout:5000,encoding:"utf8"});
    if(envHome!==home)assert.equal(result.stderr.trim(),"HOME 与系统账号主目录不一致，启动策略未登记。");
    assert.ifError(result.error);
    assert.equal(result.status,expected?0:1);
    assert.equal(result.stdout,"");
  };
  const other=await realpath(await mkdtemp(join(tmpdir(),"other-policy-home-")));
  t.after(()=>rm(other,{recursive:true,force:true}));
  const rejectOtherHome=async()=>{
    if(process.platform!=="darwin")return;
    const snapshot=async()=>Promise.all([home,other].map(async base=>
      (await readdir(base,{recursive:true})).sort()));
    const before=await snapshot();
    cli("workbench",false,other);
    assert.deepEqual(await snapshot(),before);
    assert.deepEqual(await readdir(other),[]);
  };
  await put(source,JSON.stringify(doc));
  await rejectOtherHome();
  cli("worker",false);
  await assert.rejects(lstat(dir),{code:"ENOENT"});
  cli("workbench",true);
  assert.equal((await lstat(dir)).mode&0o777,0o700);
  const initial=await lstat(file);
  assert.ok(initial.isFile()&&initial.nlink===1&&(initial.mode&0o777)===0o600);
  assert.deepEqual(JSON.parse(await readFile(file,"utf8")),doc);
  // Pre-provisioning does not require a deployment file or touch old jobs.
  assert.deepEqual(await readdir(storage),[]);
  assert.equal(await readFile(old,"utf8"),"legacy-job");
  assert.throws(()=>managedRoleArgs(process.execPath,root,root,"workbench"));
  assert.throws(()=>managedRoleArgs(process.execPath,root,root,"workbench","(version 1)(allow default)"));
  for(const patch of [{version:2},{mode:"other"},{role:"worker"},{verified:false},{revoked:"false"},{revision:" "},
    {expiresAt:0},{expiresAt:1.5},{keys:undefined},{keys:"invalid"},{keys:["OTHER_TOKEN","OTHER_TOKEN"]},
    {keys:["ONEEARTH_RUNTIME_DATABASE_URL"]},{keys:["AWS_ACCESS_KEY_ID"]},{extra:true}]){
    await put(source,JSON.stringify({...doc,...patch}));
    assert.throws(()=>register());
  }
  await put(source,JSON.stringify(doc).replace("{",'{"role":"workbench",'));
  assert.throws(()=>register());
  await put(source,JSON.stringify(doc));
  await chmod(source,0o644);assert.throws(()=>register());await chmod(source,0o600);
  const alias=join(home,"alias");
  await symlink(source,alias);assert.throws(()=>register("workbench",alias));await unlink(alias);
  await link(source,alias);assert.throws(()=>register());await unlink(alias);
  await chmod(dir,0o755);assert.throws(()=>register());await chmod(dir,0o700);
  await chmod(file,0o644);assert.throws(()=>register());await chmod(file,0o400);
  await link(file,alias);assert.throws(()=>register());await unlink(alias);
  for(const n of ["model-catalog.json","deployment.env"]){
    const local=join(storage,n);
    await put(local,JSON.stringify(doc));
    assert.throws(()=>register("workbench",local));
  }
  assert.equal((await lstat(file)).ino,initial.ino);
  await put(join(storage,"deployment.env"),"NODE_ENV=production\n");
  assert.equal(managedPlan(root,"workbench",{}).wire,"[]");
  const update={...doc,revision:"renewed",keys:["OTHER_TOKEN"]};
  await put(source,JSON.stringify(update));
  await rejectOtherHome();
  assert.equal((await lstat(file)).ino,initial.ino);
  assert.deepEqual(JSON.parse(await readFile(file,"utf8")),doc);
  cli("workbench",true);
  assert.notEqual((await lstat(file)).ino,initial.ino);
  assert.deepEqual(JSON.parse(await readFile(file,"utf8")),update);
  const revoked={...doc,revision:"revoked",revoked:true};
  await put(source,JSON.stringify(revoked));
  await rejectOtherHome();
  assert.deepEqual(JSON.parse(await readFile(file,"utf8")),update);
  cli("workbench",true);
  assert.deepEqual(JSON.parse(await readFile(file,"utf8")),revoked);
  if(process.platform==="darwin")t.diagnostic("Synthetic OS home: register, update and revoke accepted; mismatched HOME rejected before writes on both sides");
  assert.throws(()=>managedPlan(root,"workbench",{}));
  assert.deepEqual(await readdir(dir),["workbench.json"]);
  assert.equal(await readFile(old,"utf8"),"legacy-job");
  await unlink(file);await symlink(source,file);assert.throws(()=>register());
  await unlink(file);await rm(dir,{recursive:true});await symlink(storage,dir);assert.throws(()=>register());
});
