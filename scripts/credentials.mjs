import { execFileSync } from "node:child_process";
import { closeSync, constants, existsSync, fstatSync, openSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";

const accessKey = /^(?:DEEPSEEK_API_KEY|ONEEARTH_DEEPSEEK_(?:SEARCH|FETCH)|ONEEARTH_EARTHNANO_URL|ONEEARTH_ASSERTION_PG_(?:HOST|PORT|DATABASE|USER|PASSWORD|SSL)|HAINA_(?:ACCESS_KEY_ID|SECRET_ACCESS_KEY|DATAHUB_AK|DATAHUB_SK)|ONEEARTH_HAINA_AREA_ID)$/;

export function readPrototypeAccess(root) {
  const original = {};
  const source=path.resolve(root,"../oneearth-app");
  for (const name of [".env",".env.haina"]) {
    const file=path.join(source,name);
    if(existsSync(file))Object.assign(original,parseEnv(readFileSync(file,"utf8")));
  }
  const plist=path.join(homedir(),"Library/LaunchAgents/org.oneearth.prototype.plist");
  if(process.platform==="darwin"&&existsSync(plist)){
    const program="import json, plistlib, sys; print(json.dumps(plistlib.load(open(sys.argv[1], 'rb')).get('EnvironmentVariables', {})))";
    Object.assign(original,JSON.parse(execFileSync("python3",["-c",program,plist],{env:{PATH:process.env.PATH},stdio:["ignore","pipe","ignore"]}).toString()));
  }
  return original;
}

export function selectAccess(values) {
  return Object.fromEntries(Object.entries(values).filter(([key,value])=>accessKey.test(key)&&typeof value==="string"));
}

export function readCredentials(file) {
  if(!path.isAbsolute(file))throw Error("ONEEARTH_CREDENTIALS_FILE 需要绝对路径。");
  const fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW);
  try{
    const stat=fstatSync(fd);
    if(!stat.isFile()||stat.uid!==process.getuid()||(stat.mode&0o077)!==0||stat.size>64*1024)
      throw Error("凭据文件须由当前用户独占读取。");
    const payload=JSON.parse(readFileSync(fd,"utf8"));
    if(!payload||typeof payload!=="object"||Array.isArray(payload))throw Error("凭据文件须为 JSON 对象。");
    const accepted=selectAccess(payload);
    if(Object.keys(accepted).length!==Object.keys(payload).length)
      throw Error("凭据文件包含未知配置名称或非字符串值。");
    return accepted;
  }finally{closeSync(fd);}
}

// Both the deployed launcher and isolated launcher fixtures use this two-module
// boundary. Static inputs are names, never prefixes matched against the parent.
const product = names => names.trim().split(/\s+/).map(name => "ONEEARTH_" + name);
const system = ["PATH","HOME","TMPDIR","LANG","LC_ALL","TZ","NODE_ENV","NODE_OPTIONS",
  "NODE_DISABLE_COMPILE_CACHE","TSX_DISABLE_CACHE"];
// productDatabase compares the assertion server even for non-runtime pools.
const databaseGuard = product("ASSERTION_PG_HOST ASSERTION_PG_PORT");
const layers = [...databaseGuard, ...product("SPATIAL_DATABASE_URL DATA_DIR OBJECT_ENDPOINT OBJECT_BUCKET OBJECT_PREFIX OBJECT_PATH_STYLE"),
  "AWS_REGION","AWS_ACCESS_KEY_ID","AWS_SECRET_ACCESS_KEY","AWS_SESSION_TOKEN","AWS_EC2_METADATA_DISABLED"];
const haina = ["HAINA_ACCESS_KEY_ID","HAINA_SECRET_ACCESS_KEY"];
const services = product("STATE_DIR");
const glmKeys = ["ZHIPU_API_KEY", ...product("CLAUDE_GLM_DEFAULT CLAUDE_BINARY")];
const language = product("DEEPSEEK_SEARCH DEEPSEEK_FETCH SKILL_SERVICE_TOKEN SPATIAL_URL");
const runtime = [...databaseGuard, ...services, ...language, ...product(`RUNTIME_DATABASE_URL RUNTIME_AUDIT DISCOVERY_URL
  ACCOUNTS_ENABLED EXECUTOR_LOOP_ENABLED ACTION_ADMISSION_ENABLED RUNTIME_FRESH_ADMISSION_ENABLED
  MODEL_CATALOG_FILE MODEL_ALLOW_OFFICIAL_HTTPS MODEL_LAN_BASE_URLS MODEL_LAN_CA_FILE
  RUNTIME_MODEL_CONCURRENCY RUNTIME_FOREGROUND_RESERVED
  NATIVE_BROKER_REQUIRED NATIVE_BROKER_SOCKET NATIVE_BROKER_KEY NATIVE_STATE_DIR
  NATIVE_CODEX_BINARY NATIVE_CLAUDE_BINARY ADMIN_BOUNDARY_DIR OBSERVATION_DB PUSH_SOURCES
  SKILL_REGISTRY SKILL_RECEIPT_GATE_DIR
  R2_UNIFIED_DELIVERY_ENABLED R2_REVIEW_ENABLED R2_BLIND_AUDIT_ENABLED R2_COMPACT_HANDOFF_ENABLED
  R2_AUDITED_METHOD_ENABLED R2_FACTOR_CHECK_ENABLED R2_EVIDENCE_BOUNDS_ENABLED R2_FACTOR_ROUTE_ENABLED
  R2_FACTOR_RESULT_ENABLED R2_GROUNDED_FACTOR_ENABLED R2_DOCUMENT_EVIDENCE_ENABLED
  R2_INTEGRATED_EVIDENCE_ENABLED R2_RECOVERED_EVIDENCE_ENABLED R2_CANDIDATE_MATERIAL_ENABLED
  R2_DISCOVERY_SOURCE_AUTHORITY_ENABLED R2_SCIENTIFIC_METHOD_ENABLED R2_INDEPENDENT_MECHANISM_ENABLED`)];
const legacyModels = product("NATIVE_CODEX_MODEL NATIVE_CODEX_ENDPOINT NATIVE_CODEX_TOKEN NATIVE_CLAUDE_MODEL NATIVE_CLAUDE_ENDPOINT NATIVE_CLAUDE_TOKEN");
const policy = {
  spatial: [...services, ...layers, ...product(`SPATIAL_PORT SPATIAL_MAP_TOKEN GEOCODER GEOCODER_URL
    DISCOVERY_PROJECTION_TOKEN DISCOVERY_URL IMERG_DISPLAY_SHA256 IMERG_SEAL_SHA256
    COVERAGE_DB ADMIN_BOUNDARY_DIR ADMIN_BOUNDARIES_URL CHINA_BOUNDARY CHINA_BOUNDARY_URL
    VIIRS_MANIFEST VIIRS_SOURCE VIIRS_PYTHON VIIRS_PYTHONPATH`)],
  discovery: [...databaseGuard, ...services, ...language, ...haina, ...product(`DISCOVERY_DATABASE_URL DISCOVERY_PORT
    DISCOVERY_TOOL_CALLBACK_URL DISCOVERY_PUBLISHED_ONLY DISCOVERY_PROJECTION_TOKEN
    DISCOVERY_COMPARISON_TOKEN DISCOVERY_RECOVERY_TOKEN HAINA_AREA_ID EARTHNANO_URL TEST_FAIL_CHANNEL`)],
  workbench: [...runtime, "PORT","CHROME_PATH", ...product(`HOST LAN_INTERFACE ALLOWED_HOSTS DIST_DIR DATA_DIR
    SPATIAL_MAP_TOKEN DISCOVERY_COMPARISON_TOKEN INVITE_ADMIN_ACCOUNT_ID EARTHNANO_URL
    CHAT_HOME_OWNER_ACCOUNT_ID CHAT_HOME_OWNER_EXPIRES_AT CHAT_HOME_OWNER_WORKSPACE_ID
    CHAT_HOME_PUBLIC_QUESTIONS PUBLIC_QUESTION_GRANTS QUESTION_MEMBERSHIP_CURATED_CATALOG RQ1_PUBLIC_LEDGER_DIGEST`)],
  worker: [...runtime, ...product(`RUNTIME_STEP_CONCURRENCY DISCOVERY_ROUTES DISCOVERY_PROTOCOL
    DISCOVERY_RECOVERY_TOKEN OBSERVATION_COORDINATOR SKILL_MODE SKILL_CAPACITY SKILL_CHILD_CAPACITY ANSWER_EVIDENCE_AUDIT`)],
  seed: [...layers, ...product("IMERG_YEARS SPATIAL_FIXTURE_REPORT")],
  haina: [...haina, "ONEEARTH_STATE_DIR"],
  baseline: ["PORT", ...product("STATE_DIR DATA_DIR DIST_DIR HOST RESULT_DB COVERAGE_DB OBSERVATION_DB")],
};
const accessRoles = ["spatial","discovery","workbench","worker"];
const accessFile = role => "ONEEARTH_" + role.toUpperCase() + "_SERVICE_ACCESS_FILE";
const inputs = new Set([...system, ...Object.values(policy).flat(), ...legacyModels,
  ...accessRoles.map(accessFile), ...glmKeys, "DEEPSEEK_API_KEY","HAINA_DATAHUB_AK","HAINA_DATAHUB_SK",
  ...product("SPATIAL_CHAT_MODEL DISCOVERY_CHAT_MODEL NATIVE_ENABLE_OFFICIAL_HTTPS PORT CREDENTIALS_FILE USE_EXISTING_ACCESS OBJECT_DIR POSTGIS_DIR")]);

function copy(target, source, names) {
  for (const name of names) {
    if (!Object.hasOwn(source,name)) continue;
    const value=source[name];
    if (typeof value==="string") target[name]=value;
  }
}

export function launchInputs(local, inherited) {
  const settings=Object.create(null);
  copy(settings,local,inputs);
  copy(settings,inherited,inputs);
  return settings;
}

// A reference requests a name; only a separate caller-supplied grant authorizes it.
// Catalog rows can never select transport, infrastructure or administration keys.
function modelKey(name) {
  if (name==="DEEPSEEK_API_KEY" || name==="ZHIPU_API_KEY") return true;
  return !inputs.has(name) && !/^(?:ONEEARTH_(?!MODEL_)|AWS_|PG|HAINA_|SSH_|S3_|NODE_|NPM_|GIT_|DYLD_|LD_|TSX_|ANTHROPIC_|CLAUDE_|CODEX_)/.test(name)
    && !/(?:^|_)(?:ADMIN|MANAGEMENT|MANAGER|DATABASE|DB|BROKER|STORAGE|GARAGE|SERVICE|INVITE|RECOVERY|PROXY|FILE|PATH)(?:_|$)/.test(name)
    && /_(?:TOKEN|KEY|AUTH|SECRET|CREDENTIAL)$/.test(name);
}
const recoveryKey = name => /^ONEEARTH_DISCOVERY_(?:[A-Z0-9_]+_)?RECOVERY_TOKEN$/.test(name);
const validName = name => typeof name==="string" && /^[A-Z][A-Z0-9_]{1,99}$/.test(name);
const runtimeRole = role => role==="workbench" || role==="worker";
function deny(role, category) {
  throw Error("OneEarth " + role + " " + category + "配置或授权无效。");
}

// Wire format is a list of [role, names] pairs; duplicate roles are invalid.
export function roleGrants(rows, roles) {
  const grants=Object.create(null);
  if (!Array.isArray(rows) || rows.length>2) deny("launch","动态");
  for (const row of rows) {
    if (!Array.isArray(row) || row.length!==2) deny("launch","动态");
    const [role,names]=row;
    if (!runtimeRole(role) || !roles.includes(role) || Object.hasOwn(grants,role)) deny("launch","角色");
    if (!Array.isArray(names) || !names.length || names.length>128 || new Set(names).size!==names.length ||
        !names.every(name=>validName(name) && (modelKey(name) || role==="worker" && recoveryKey(name))))
      deny(role,"动态键");
    grants[role]=new Set(names);
  }
  return grants;
}

// Mirror spatialModelProfile and discoveryConfiguration. A global default alone
// is not a request for either optional service's credentials.
function serviceModel(role, env, child) {
  const field=role==="spatial"?"ONEEARTH_SPATIAL_CHAT_MODEL":"ONEEARTH_DISCOVERY_CHAT_MODEL";
  const raw=env[field];
  if (raw===undefined) return;
  let model;
  try { model=JSON.parse(raw); } catch { /* never forward invalid selection text */ }
  const glm=env.ONEEARTH_CLAUDE_GLM_DEFAULT==="true";
  if (glm && model?.executor==="claude" && model.model==="glm-5.4" && model.provider==="native" &&
      model.modelServiceId==="zhipu" && Object.keys(model).length===4) {
    copy(child,env,[field,...glmKeys]);
  } else if (role==="discovery") {
    if (glm || !["codex","claude"].includes(model?.executor) || model.provider!=="deepseek" ||
        model.model!=="deepseek-flash" || Object.keys(model).length!==3) deny(role,"模型选择");
    copy(child,env,[field,"DEEPSEEK_API_KEY"]);
  }
}

// Legacy credentials are consumed only without a catalog and with the
// corresponding service endpoint and supported model (runtime-model-catalog).
function legacyModel(env, child, name, model, officialHost, pathname) {
  const prefix="ONEEARTH_NATIVE_"+name+"_";
  if (!env[prefix+"ENDPOINT"] || (env[prefix+"MODEL"]??model)!==model) return;
  const url=URL.parse(env[prefix+"ENDPOINT"]);
  if (!url || url.username || url.password || url.hash || url.search || url.pathname.replace(/\/$/,"")!==pathname) return;
  const local=url.protocol==="http:" && url.hostname==="127.0.0.1" && url.port;
  const official=env.ONEEARTH_NATIVE_ENABLE_OFFICIAL_HTTPS==="true" &&
    url.protocol==="https:" && !url.port && url.hostname===officialHost;
  if (local || official) copy(child,env,[prefix+"ENDPOINT",prefix+"MODEL",prefix+"TOKEN"]);
  if (official) child.ONEEARTH_NATIVE_ENABLE_OFFICIAL_HTTPS="true";
}

export function buildRoleEnv(role, env, {grants, catalog, lookup, used}={}) {
  if (!Object.hasOwn(policy,role)) throw Error("未知 OneEarth 服务。");
  const child=Object.create(null);
  copy(child,env,system);
  // Do not let a preload or env-file option repopulate an isolated child.
  if (child.NODE_OPTIONS?.trim() && !child.NODE_OPTIONS.trim().split(/\s+/).every(option=>
    /^--(?:max[-_]old[-_]space[-_]size=\d+|max[-_]semi[-_]space[-_]size=\d+|enable-source-maps|no-warnings|trace-warnings|no-deprecation|disable-warning=[\w-]+)$/.test(option)))
    deny(role,"Node 启动参数");
  copy(child,env,policy[role]);
  child.ONEEARTH_ROLE=role;
  if (accessRoles.includes(role) && Object.hasOwn(env,accessFile(role)) && env[accessFile(role)])
    child.ONEEARTH_SERVICE_ACCESS_FILE=env[accessFile(role)];
  if (role==="spatial" || role==="discovery") serviceModel(role,env,child);
  if (!runtimeRole(role)) return child;

  // Both runtime entry points build the model catalog, including its optional GLM default.
  if (env.ONEEARTH_CLAUDE_GLM_DEFAULT==="true") copy(child,env,glmKeys);
  function requireKey(name, allowed, category) {
    if (!validName(name) || !allowed(name) || !grants?.[role]?.has(name)) deny(role,category);
    const value=Object.hasOwn(env,name) ? env[name] : lookup?.(name);
    if (typeof value!=="string" || !value.trim() || value.includes("\0")) deny(role,category);
    child[name]=value;
    used?.add(name);
  }
  if (child.ONEEARTH_MODEL_CATALOG_FILE) {
    if (catalog?.version!==1 || !Array.isArray(catalog.services) || catalog.services.length>24)
      deny(role,"模型目录");
    for (const service of catalog.services) requireKey(service?.credentialEnv,modelKey,"模型凭据");
  } else {
    legacyModel(env,child,"CODEX","gpt-5.4","api.openai.com","/v1");
    legacyModel(env,child,"CLAUDE","claude-sonnet-4-6","api.anthropic.com","");
  }
  if (!catalog?.services?.some(service=>service.id==="deepseek") ||
      child.ONEEARTH_DEEPSEEK_SEARCH==="true" || child.ONEEARTH_DEEPSEEK_FETCH==="true")
    copy(child,env,["DEEPSEEK_API_KEY"]);
  if (role==="worker" && child.ONEEARTH_DISCOVERY_ROUTES) {
    let routes;
    try { routes=JSON.parse(child.ONEEARTH_DISCOVERY_ROUTES)?.routes; }
    catch { deny(role,"发现路由"); }
    if (!Array.isArray(routes)) deny(role,"发现路由");
    for (const route of routes) {
      if (!route || typeof route!=="object" || Array.isArray(route)) deny(role,"发现路由");
      if (Object.hasOwn(route,"recoveryTokenEnv")) requireKey(route.recoveryTokenEnv,recoveryKey,"查停凭据");
    }
  }
  return child;
}

export function checkServiceTokens(env) {
  // These direct service hops have different callers and data boundaries.
  // Reject accidental role reuse before forking or logging any child.
  if (env.ONEEARTH_DISCOVERY_PROJECTION_TOKEN &&
      (!/^[-A-Za-z0-9._~+/]{32,512}={0,2}$/u.test(env.ONEEARTH_DISCOVERY_PROJECTION_TOKEN) ||
       [env.ONEEARTH_SPATIAL_MAP_TOKEN,env.ONEEARTH_DISCOVERY_RECOVERY_TOKEN,env.ONEEARTH_SKILL_SERVICE_TOKEN].includes(env.ONEEARTH_DISCOVERY_PROJECTION_TOKEN)))
    throw Error("投影服务凭据无效或与其他用途重复。");

  if (env.ONEEARTH_DISCOVERY_COMPARISON_TOKEN &&
      (!/^[-A-Za-z0-9._~+/]{32,512}={0,2}$/u.test(env.ONEEARTH_DISCOVERY_COMPARISON_TOKEN) ||
       [env.ONEEARTH_DISCOVERY_PROJECTION_TOKEN,env.ONEEARTH_SPATIAL_MAP_TOKEN,env.ONEEARTH_DISCOVERY_RECOVERY_TOKEN,
        env.ONEEARTH_SKILL_SERVICE_TOKEN].includes(env.ONEEARTH_DISCOVERY_COMPARISON_TOKEN)))
    throw Error("用法查询服务凭据无效或与其他用途重复。");
}

export function readCatalog(file,role) {
  try {
    if (!path.isAbsolute(file) || realpathSync(file)!==file) throw Error();
    const fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    try {
      const st=fstatSync(fd);
      if (!st.isFile() || st.size>1048576) throw Error();
      return JSON.parse(readFileSync(fd,"utf8"));
    } finally { closeSync(fd); }
  } catch { throw Error("OneEarth "+role+" 模型目录无效。"); }
}
