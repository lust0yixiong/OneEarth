// Preserve historical planner scenarios with their local synthetic CLI only.
// The real factory's default remains fail-closed and is separately tested.
import {accessSync,constants,lstatSync,readFileSync,realpathSync} from "node:fs";
import {tmpdir} from "node:os";
import {delimiter,dirname,join,sep} from "node:path";
import {createModelExecutor} from "../../server/executor.ts";
import {configureService} from "../../server/model-service.ts";
import https from "node:https";
export * from "../../server/executor.ts";
const within=(root,path)=>path.startsWith(root+sep);
const fixtureKey=value=>typeof value==="string"&&/^(?:CONTROLLED_[A-Z_]+|FIXTURE_ONLY|fixture[-a-z]*)$/u.test(value);
function fixtureConfiguration(config,args,env){
 if(!args.length){
  configureService(config,args,env);
  if(!fixtureKey(env.ONEEARTH_EXECUTOR_KEY??env.ANTHROPIC_API_KEY))throw Error("Synthetic API tests require a fixture credential.");
  return;
 }
 let executable;
 for(const directory of (env.PATH??"").split(delimiter).filter(Boolean)){
  const candidate=join(directory,config.executor);
  try{accessSync(candidate,constants.X_OK);executable=candidate;break;}catch{}
 }
 if(!executable)throw Error("Synthetic test executor is missing.");
 const real=realpathSync(executable),stat=lstatSync(real);
 const roots=[realpathSync(tmpdir()),realpathSync("/tmp")];
 if(!roots.some(root=>within(root,real))||!stat.isFile()||stat.uid!==process.getuid?.()||stat.size>1024*1024)
  throw Error("Tests may execute only their own temporary synthetic CLI.");
 const text=readFileSync(real,"utf8");
 if(!text.startsWith("#!")||text.includes("\0"))throw Error("Test CLI must be a synthetic text fixture.");
 env.HOME=dirname(real);env.TMPDIR=dirname(real);
 for(const name of Object.keys(env))if(/^(?:CODEX_HOME|CLAUDE_CONFIG_DIR|XDG_|OPENAI_API_KEY|ANTHROPIC_)/u.test(name))delete env[name];
 configureService(config,args,env);
 for(const name of ["ONEEARTH_EXECUTOR_KEY","ANTHROPIC_API_KEY"])if(env[name]&&!fixtureKey(env[name]))env[name]="oneearth-synthetic-fixture-only";
}
const originalHttpsRequest=https.request;
const explicitTestTransport=(options,callback)=>{
 if(https.request===originalHttpsRequest)throw Error("Synthetic model tests require an explicit local API transport.");
 return https.request(options,callback);
};
export const runExecutor=createModelExecutor(fixtureConfiguration,explicitTestTransport);
