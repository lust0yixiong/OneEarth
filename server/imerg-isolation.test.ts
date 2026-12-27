import assert from "node:assert/strict";
import test from "node:test";
import {spawnSync} from "node:child_process";
import {mkdtempSync,rmSync,cpSync,readdirSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {S3Client} from "@aws-sdk/client-s3";
import type {Pool} from "pg";
import {layerObjects,spatialStore} from "./spatial-store";
import {restrictedImerg,rejectLegacyImerg} from "./imerg-restriction.mjs";

const revision="a".repeat(64),seal="b".repeat(64);
const prefix="v21-159/imerg/"+revision+"/";
const unit={ONEEARTH_IMERG_DISPLAY_SHA256:revision,ONEEARTH_IMERG_SEAL_SHA256:seal,ONEEARTH_OBJECT_PREFIX:prefix,
 ONEEARTH_OBJECT_ENDPOINT:"http://127.0.0.1:1",ONEEARTH_OBJECT_BUCKET:"fixture",ONEEARTH_OBJECT_PATH_STYLE:"1",
 AWS_ACCESS_KEY_ID:"fixture",AWS_SECRET_ACCESS_KEY:"fixture",AWS_SESSION_TOKEN:"fixture",AWS_REGION:"unit"};
const variants:Record<string,string>[]=[{ONEEARTH_OBJECT_PREFIX:"v21-159/"},{ONEEARTH_IMERG_DISPLAY_SHA256:""},{ONEEARTH_IMERG_SEAL_SHA256:seal}];
const legacy=["seed-spatial.ts","product-backup.mjs","transfer-sample.ts","publish-haina-public-pilot.ts","publish-haina-xuannv-coverage.ts"];

test("restricted launcher forwards both display pins and object settings only to spatial and refuses seed before any launch",t=>{
 const dir=mkdtempSync(join(tmpdir(),"role-only-"));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 for(const file of ["scripts/credentials.mjs","scripts/launch.mjs","server/imerg-restriction.mjs"])cpSync(file,join(dir,file));
 const check=(roles:string[],expected:boolean,params:Record<string,string>)=>{
  const probe=`
   import cp from "node:child_process";
   import {syncBuiltinESMExports} from "node:module";
   import {EventEmitter} from "node:events";
   const seen=[],roles=${JSON.stringify(roles)},restricted=${JSON.stringify(expected)};
   const inspect=env=>{
    const keys=${JSON.stringify(Object.keys(unit))};
    seen.push(env.ONEEARTH_ROLE);
    if(env.ONEEARTH_ROLE==="spatial"&&restricted){
     if(!keys.every(k=>env[k]===process.env[k]))process.exit(31);
    }else if(keys.some(k=>k in env))process.exit(32);
    if(env.ONEEARTH_ROLE!=="spatial"&&restricted&&
       (env.AWS_EC2_METADATA_DISABLED!=="true"||Object.keys(env).some(k=>k.startsWith("AWS_")&&k!=="AWS_EC2_METADATA_DISABLED")))process.exit(35);
   };
   cp.spawn=(_file,_args,{env})=>{inspect(env);return new EventEmitter()};
   process.execve=(_file,_args,env)=>{inspect(env);process.exit(seen.join()===roles.join()?0:33)};
   syncBuiltinESMExports();
   process.argv=[process.execPath,"launch",...roles];
   try{await import("./scripts/launch.mjs");process.exit(seen.join()===roles.join()?0:34);}
   catch{process.exit(seen.length===0?41:42)}
  `;
  const result=spawnSync(process.execPath,["--input-type=module","-e",probe],{
   cwd:dir,env:{HOME:dir,TMPDIR:dir,PATH:process.env.PATH,...params},timeout:5000,stdio:"ignore"});
  assert.equal(result.signal,null);return result.status;
 };
 for(const scope of variants){
  assert.equal(check(["spatial"],false,scope),41);
  assert.equal(check(["worker"],false,scope),0);
  assert.equal(check(["worker","seed"],false,scope),41);
 }
 assert.equal(check(["seed"],true,unit),41);
 assert.equal(check(["discovery","spatial","worker","workbench","haina","baseline"],true,unit),0);
 assert.equal(check(["spatial"],true,unit),0);
 assert.equal(check(["workbench"],true,unit),0);
 for(const policy of ["true","false"]){
  assert.equal(check(["worker","workbench","discovery"],true,
    {...unit,AWS_EC2_METADATA_DISABLED:policy,AWS_PROFILE:"fixture",AWS_DEFAULT_REGION:"fixture"}),0);
 }
 assert.equal(check(["spatial"],true,{...unit,ONEEARTH_OBJECT_PREFIX:"elsewhere/"}),41);
 assert.equal(check(["seed"],false,{}),0);
});

test("all five direct legacy entry points stop at the restriction before database, SDK, source or transfer effects",t=>{
 const dir=mkdtempSync(join(tmpdir(),"deny-legacy-"));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 // Any product dependency evaluated ahead of the actual guard is a test failure.
 for(const file of legacy){
  const probe=`
   import {registerHooks} from "node:module";
   const target="./scripts/"+${JSON.stringify(file)};
   process.argv=[process.execPath,target,...${JSON.stringify(file==="seed-spatial.ts"?[]:["restore","unused"])}];
   registerHooks({load(url,context,next){
    if(url.startsWith("file:")&&!url.includes("/node_modules/")&&!url.endsWith(target.slice(1))&&
        !url.endsWith("/scripts/guard-layer-transfer.mjs")&&!url.endsWith("/server/imerg-restriction.mjs")){
     const result=next(url,context);
     if(typeof result.source==="string"||result.source instanceof Uint8Array)
       return {...result,source:"process.exit(32);\\n"+Buffer.from(result.source).toString()};
     process.exit(33);
    }
    return next(url,context);
   }});
   try{await import(target);process.exit(34)}
   catch(e){process.exit(e.message==="受限展示禁止旧发布、导入或转储。"?0:35)}
  `;
  const child=spawnSync(process.execPath,["--import","tsx","--input-type=module","-e",probe],
   {env:{HOME:dir,TMPDIR:dir,PATH:process.env.PATH,TSX_DISABLE_CACHE:"1",ONEEARTH_OBJECT_PREFIX:prefix},
     stdio:"ignore",timeout:10000});
  assert.equal(child.signal,null);assert.equal(child.status,0,file);
 }
 assert.deepEqual(readdirSync(dir).filter(n=>!n.startsWith("tsx-")),[]);
 for(const variant of variants)assert.throws(()=>rejectLegacyImerg(variant));
 assert.equal(restrictedImerg({ONEEARTH_OBJECT_PREFIX:"oneearth/"}),false);
});

test("restricted object and legacy index writes never reach the SDK, SQL or connection acquisition",async t=>{
 assert.ok(!Object.keys(process.env).some(name=>Object.hasOwn(unit,name)),"requires an isolated environment");
 t.after(()=>{for(const key of Object.keys(unit))delete process.env[key];});
 Object.assign(process.env,unit);
 let sends=0,sql=0;
 t.mock.method(S3Client.prototype,"send",()=>{sends++;throw Error("unexpected SDK operation");});
 const forbidden=()=>{sql++;throw Error("unexpected SQL");};
 const index=await spatialStore({query:forbidden,connect:forbidden} as unknown as Pool);
 const objects=layerObjects();
 await assert.rejects(objects.put(Buffer.alloc(1)),/受限展示/);
 await assert.rejects(index.publishLayerSet([]),/受限展示/);
 await assert.rejects(index.writeChunks([]),/受限展示/);
 await assert.rejects(index.writeLayer({id:"unit",entity_id:"unit",title:"unit",source:"unit",version:"unit"}),/受限展示/);
 delete process.env.ONEEARTH_IMERG_SEAL_SHA256;
 await assert.rejects(objects.read("0".repeat(64)),/受限展示/);
 for(const k of Object.keys(unit))delete process.env[k];
 await assert.rejects(objects.put(Buffer.alloc(1)),/受限展示/);
 assert.equal(sql,0);assert.equal(sends,0);
});
