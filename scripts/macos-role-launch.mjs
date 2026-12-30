// The managed parent resolves inputs before the role enters its sandbox.
// No policy or credential material is embedded in ProgramArguments.
import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync} from "node:fs";
import {privateInputRule} from "./macos-role-profile.mjs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {parseEnv} from "node:util";
import {buildRoleEnv, checkServiceTokens, launchInputs, readCatalog, readCredentials, roleGrants} from "./credentials.mjs";
import {restrictedImerg} from "../server/imerg-restriction.mjs";

const roles=["spatial","discovery","workbench","worker"];
const runtime=role=>role==="workbench" || role==="worker";
const release=path.resolve(fileURLToPath(new URL("../",import.meta.url)));
const trusted=stat=>[0,process.getuid()].includes(stat.uid);
function requireValid(ok) {
  if (!ok) throw Error("托管启动策略不可用。");
}

export function managedRoleArgs(node, directory, product, role, sandbox, nativeState) {
  requireValid(roles.includes(role) && path.isAbsolute(node) && path.isAbsolute(directory) && path.isAbsolute(product));
  requireValid(typeof sandbox==="string" && sandbox.endsWith(";; End OneEarth generated role restrictions") &&
    sandbox.includes("\n;; Managed role v2 "+role+"\n"));
  requireValid(nativeState===undefined || runtime(role) && path.isAbsolute(nativeState));
  return [node,path.join(directory,"scripts/macos-role-launch.mjs"),product,role,sandbox,...(nativeState?[nativeState]:[])];
}

function privateDirectory(dir) {
  const st=lstatSync(dir);
  requireValid(st.isDirectory() && realpathSync(dir)===dir && trusted(st) && (st.mode&0o7777)===0o700);
}

function privateText(file) {
  requireValid(realpathSync(file)===file);
  const fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try {
    const st=fstatSync(fd);
    requireValid(st.isFile() && st.nlink===1 && trusted(st) && [0o400,0o600].includes(st.mode&0o7777)
      && st.size>0 && st.size<=1048576);
    return readFileSync(fd,"utf8");
  } finally { closeSync(fd); }
}

// Same owner, private file, version, expiry and revocation discipline as service-access.
// Service bearer grants themselves never confer permission to read environment keys.
function checkedPolicy(role,raw) {
  requireValid(runtime(role));
  // The schema is flat. Reject duplicate JSON members rather than accepting the last value.
  requireValid((raw.match(/"(?:[^"\\]|\\.)*"\s*:/g)??[]).length===8);
  const doc=JSON.parse(raw);
  requireValid(doc && Object.keys(doc).sort().join(",")==="expiresAt,keys,mode,revision,revoked,role,verified,version" &&
    doc.version===1 && doc.mode==="dynamic-env" && doc.role===role && doc.verified===true && typeof doc.revoked==="boolean" &&
    typeof doc.revision==="string" && !!doc.revision.trim() && Number.isSafeInteger(doc.expiresAt) &&
    doc.expiresAt>Date.now() && doc.expiresAt<=8640000000000000 && Array.isArray(doc.keys));
  const grants=roleGrants(doc.keys.length ? [[role,doc.keys]] : [],[role]);
  return {doc,grants};
}

// No inferred grants. Registration, replacement and revocation all require
// an explicit complete document from outside the managed product tree.
export function installRolePolicy(product,role,source) {
  requireValid(path.isAbsolute(product)&&path.isAbsolute(source)&&!source.startsWith(product+path.sep));
  const {doc}=checkedPolicy(role,privateText(source));
  mkdirSync(product,{recursive:true,mode:0o700});
  privateDirectory(product);
  const dir=path.join(product,"launch-authority");
  if(!lstatSync(dir,{throwIfNoEntry:false}))mkdirSync(dir,{mode:0o700});
  privateDirectory(dir);
  const target=path.join(dir,role+".json");
  if(lstatSync(target,{throwIfNoEntry:false}))privateText(target);
  const temporary=path.join(dir,"."+randomUUID());
  const fd=openSync(temporary,"wx",0o600);
  try {
    try { writeFileSync(fd,JSON.stringify(doc)+"\n"); } finally { closeSync(fd); }
    privateText(temporary);
    renameSync(temporary,target);
  } catch(error) {
    unlinkSync(temporary);
    throw error;
  }
}

function currentGrants(product,role) {
  if (!runtime(role)) return roleGrants([], [role]);
  const dir=path.join(product,"launch-authority");
  privateDirectory(dir);
  const {doc,grants}=checkedPolicy(role,privateText(path.join(dir,role+".json")));
  requireValid(!doc.revoked);
  return grants;
}

export function managedPlan(product,role,overrides) {
  try {
    requireValid(roles.includes(role));
    privateDirectory(product);
    const grants=currentGrants(product,role);
    const dir=path.join(product,"storage-primary");
    privateDirectory(dir);
    const config=parseEnv(privateText(path.join(dir,"deployment.env")));
    // launchd supplies fixed operational overrides. Credential references and
    // custom values must come from the deployment, never the ambient environment.
    const inherited=Object.create(null);
    const names=["HOME","PATH","LANG","LC_ALL","TZ","ONEEARTH_HOST","ONEEARTH_DATA_DIR","ONEEARTH_DIST_DIR",
      "ONEEARTH_PORT","ONEEARTH_SPATIAL_PORT","ONEEARTH_DISCOVERY_PORT","ONEEARTH_DISCOVERY_RECOVERY_TOKEN",
      "ONEEARTH_OBSERVATION_COORDINATOR","ONEEARTH_NATIVE_BROKER_REQUIRED","ONEEARTH_NATIVE_BROKER_SOCKET",
      "ONEEARTH_NATIVE_BROKER_KEY","ONEEARTH_NATIVE_CLAUDE_BINARY","ONEEARTH_NATIVE_CODEX_BINARY"];
    for (const key of names) if (Object.hasOwn(overrides,key)) inherited[key]=overrides[key];
    for (const key of ["ONEEARTH_LAUNCH_GRANTS_FD","ONEEARTH_MODEL_CATALOG_FILE","ONEEARTH_DISCOVERY_ROUTES"])
      requireValid(!Object.hasOwn(overrides,key));
    requireValid(!Object.hasOwn(config,"ONEEARTH_LAUNCH_GRANTS_FD"));
    const env=launchInputs(config,inherited);
    requireValid(env.ONEEARTH_USE_EXISTING_ACCESS!=="1");
    if (env.ONEEARTH_CREDENTIALS_FILE) {
      requireValid(lstatSync(env.ONEEARTH_CREDENTIALS_FILE).nlink===1);
      for (const [name,value] of Object.entries(readCredentials(env.ONEEARTH_CREDENTIALS_FILE))) env[name]??=value;
    }
    env.HAINA_ACCESS_KEY_ID ||= env.HAINA_DATAHUB_AK;
    env.HAINA_SECRET_ACCESS_KEY ||= env.HAINA_DATAHUB_SK;
    checkServiceTokens(env);
    const catalog=runtime(role) && env.ONEEARTH_MODEL_CATALOG_FILE ? readCatalog(env.ONEEARTH_MODEL_CATALOG_FILE,role) : undefined;
    const used=new Set();
    const child=buildRoleEnv(role,env,{grants,catalog,used,lookup:name=>Object.hasOwn(config,name)?config[name]:undefined});
    // launch.mjs computes peer URLs and remaps only this role's service-access file.
    for (const key of ["ONEEARTH_PORT","ONEEARTH_SPATIAL_PORT","ONEEARTH_DISCOVERY_PORT","ONEEARTH_RUNTIME_AUDIT",
      "ONEEARTH_"+role.toUpperCase()+"_SERVICE_ACCESS_FILE"])
      if (env[key]!==undefined) child[key]=env[key];
    if (role!=="spatial" && restrictedImerg(env)) child.AWS_EC2_METADATA_DISABLED="true";
    child.ONEEARTH_LAUNCH_GRANTS_FD="3";
    const wire=JSON.stringify(used.size ? [[role,[...used]]] : []);
    const peers=roles.filter(other=>other!==role).map(other=>env["ONEEARTH_"+other.toUpperCase()+"_SERVICE_ACCESS_FILE"]).filter(Boolean);
    const deny=privateInputRule(product,path.join(dir,"deployment.env"),env.ONEEARTH_CREDENTIALS_FILE,peers);
    return Object.defineProperties({}, {wire:{value:wire}, env:{value:child}, deny:{value:deny}});
  } catch { throw Error("托管角色配置或动态授权不可用，已拒绝启动。"); }
}

export function startManagedRole(product,role,overrides,sandbox,nativeState) {
  managedRoleArgs(process.execPath,release,product,role,sandbox,nativeState);
  const {wire,env,deny}=managedPlan(product,role,overrides);
  requireValid((env.ONEEARTH_NATIVE_STATE_DIR||undefined)===nativeState);
  const profile=sandbox+"\n"+deny;
  const application=[process.execPath,path.join(release,"scripts/launch.mjs"),"--managed",role];
  const [program,...args]=nativeState
    ? [process.execPath,path.join(release,"scripts/macos-native-supervisor.mjs"),nativeState,profile,...application]
    : ["/usr/bin/sandbox-exec","-p",profile,...application];
  const child=spawn(program,args,{
    cwd:release, env, stdio:["inherit","inherit","inherit","pipe"],
  });
  child.stdio[3].on("error",()=>child.kill("SIGTERM"));
  child.stdio[3].end(wire);
  return child;
}

if (process.argv[1]===fileURLToPath(import.meta.url)) {
  try {
    const [product,role,sandbox,nativeState]=process.argv.slice(2);
    requireValid(process.platform==="darwin" && [5,6].includes(process.argv.length) &&
      release.startsWith(product+path.sep) && process.cwd()===release);
    const child=startManagedRole(product,role,process.env,sandbox,nativeState);
    child.once("error",()=>{process.exitCode=1;});
    child.once("close",code=>{process.exitCode=code??1;});
    for (const signal of ["SIGTERM","SIGINT"]) process.once(signal,()=>child.kill(signal));
  } catch {
    console.error("OneEarth 托管角色配置或动态授权不可用，已拒绝启动。");
    process.exitCode=1;
  }
}
