import {closeSync,constants,fstatSync,openSync,readFileSync,realpathSync} from "node:fs";
import {timingSafeEqual} from "node:crypto";
import type {Request, Response} from "express";

// No token is inferred from an endpoint, A2A version, browser or loopback peer.
// Each process reads only its own operator-provisioned copy on every decision.
export const serviceContract="oneearth.internal/1";
const operations={
  "question-index":["discovery","/message:send","index",["workbench"]],
  "catalogue-head":["discovery","/message:send","head-only",["workbench"]],
  "projection-head":["discovery","/message:send","sync",["spatial"]],
  "projection-page":["discovery","/message:send","sync",["spatial"]],
  normalize:["spatial","/internal/paper/normalize","normalize",["discovery"]],
  "question-anchors":["spatial","/internal/paper/question-anchors","anchors",["workbench"]],
  mappability:["spatial","/internal/spatial/mappability","mappability",["workbench"]],
  "observation-matches":["spatial","/internal/spatial/observation-matches","observation",["workbench","worker"]],
  place:["spatial","/internal/spatial/research","place",["workbench","worker"]],
  coordinates:["spatial","/internal/spatial/research","coordinates",["workbench","worker"]],
  navigation:["spatial","/internal/spatial/research","navigation",["worker"]],
  region:["spatial","/internal/spatial/research","region",["worker"]],
  samples:["spatial","/internal/spatial/research","samples",["workbench","worker"]]
} as const;
export type RestrictedOperation=keyof typeof operations;
export type ServiceGrant={
  caller:string; target:string; origin:string; purpose:string;
  contract:string; callerVersion:string; providerVersion:string; verified:boolean;
  revision:string; expiresAt:number; token:string; revoked?:boolean;
  // Material IDs may be narrowed further. Business visibility is always checked separately.
  resources:"all-authorized"|string[];
};
export class ServiceDenied extends Error {
  constructor(readonly status:403|503){super(status===403?"服务调用未获授权。":"服务兼容版本或授权配置不可核。");}
}
function refuse(status:403|503):never{throw new ServiceDenied(status);}
function load():ServiceGrant[]{
  try{
    const path=process.env.ONEEARTH_SERVICE_ACCESS_FILE;
    if(!path||!path.startsWith("/")||realpathSync(path)!==path)return refuse(503);
    const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    try{
      const st=fstatSync(fd);
      if(!st.isFile()||st.nlink!==1||st.size>1048576||(st.mode&0o077)||![0,process.getuid?.()].includes(st.uid))return refuse(503);
      const grants=JSON.parse(readFileSync(fd,"utf8"));
      if(!Array.isArray(grants)||!grants.length)return refuse(503);
      const tokens=new Set<string>();
      const reserved=[process.env.ONEEARTH_SPATIAL_MAP_TOKEN,process.env.ONEEARTH_DISCOVERY_PROJECTION_TOKEN,
        process.env.ONEEARTH_DISCOVERY_COMPARISON_TOKEN,process.env.ONEEARTH_DISCOVERY_RECOVERY_TOKEN,process.env.ONEEARTH_SKILL_SERVICE_TOKEN];
      for(const g of grants){
        if(!g||typeof g.token!=="string"||!/^[-A-Za-z0-9._~+/]{32,512}={0,2}$/.test(g.token)||
           tokens.has(g.token)||reserved.includes(g.token)||!Number.isSafeInteger(g.expiresAt)||
           typeof g.revision!=="string"||!g.revision.trim()||g.revoked!==undefined&&typeof g.revoked!=="boolean"||
           !(g.resources==="all-authorized"||Array.isArray(g.resources)&&g.resources.length&&g.resources.every((x:unknown)=>typeof x==="string"&&!!x)))return refuse(503);
        tokens.add(g.token);
      }
      return grants;
    }finally{closeSync(fd);}
  }catch{return refuse(503);}
}
function same(a:string,b:string){
  const x=Buffer.from(a),y=Buffer.from(b);
  return x.length===y.length&&timingSafeEqual(x,y);
}
function match(grant:ServiceGrant,op:RestrictedOperation,origin:string,resources:readonly string[]){
  const [target,,purpose,roles]=operations[op];
  if(grant.revoked||grant.expiresAt<=Date.now()||grant.target!==target||grant.origin!==origin||grant.purpose!==purpose||
    !(roles as readonly string[]).includes(grant.caller))return refuse(403);
  if(grant.verified!==true||grant.contract!==serviceContract||grant.callerVersion!=="0.4.3-rc.3"||grant.providerVersion!=="0.4.3-rc.3")return refuse(503);
  const allowed=grant.resources;
  if(allowed!=="all-authorized"&&(!resources.length||resources.some(x=>!allowed.includes(x))))return refuse(403);
}
function targetOrigin(address:string){
  try{
    const u=new URL(address);
    if(u.protocol!=="http:"||!["127.0.0.1","localhost","[::1]"].includes(u.hostname)||!u.port||u.username||u.password||u.search||u.hash||u.pathname!=="/")return refuse(403);
    return u.origin;
  }catch{return refuse(403);}
}
export function serviceCall(op:RestrictedOperation,address:string,resources:readonly string[]=[]){
  const origin=targetOrigin(address);
  const [target,,purpose]=operations[op];
  const select=()=>{
    const options=load().filter(g=>g.caller===process.env.ONEEARTH_ROLE&&g.target===target&&g.origin===origin&&g.purpose===purpose&&!g.revoked&&g.expiresAt>Date.now());
    if(options.length!==1)return refuse(options.length?503:403);
    match(options[0],op,origin,resources);
    return options[0];
  };
  const g=select();
  return {authorization:"Bearer "+g.token,revision:g.revision,check(){
    const current=select();
    if(current.revision!==g.revision||!same(g.token,current.token))refuse(403);
  }};
}
export function servicePermit(req:Request,op:RestrictedOperation,resources:readonly string[]=[]){
  const [target,path]=operations[op];
  const headers=req.headersDistinct;
  if(req.method!=="POST"||req.originalUrl!==path||headers.authorization?.length!==1||
    headers["x-oneearth-map-purpose"]||headers.host?.length!==1)return refuse(403);
  const origin=targetOrigin("http://"+headers.host[0]);
  if(new URL(origin).port!==String(req.socket.localPort))return refuse(403);
  const inspect=()=>{
    if(process.env.ONEEARTH_ROLE!==target)return refuse(503);
    const g=load().find(g=>same(headers.authorization![0],"Bearer "+g.token));
    if(!g)return refuse(403);
    match(g,op,origin,resources);
    return g;
  };
  const g=inspect();
  return {caller:g.caller,revision:g.revision,check(){
    if(req.aborted||inspect().revision!==g.revision)refuse(403);
  }};
}
export function guardService(req:Request,res:Response,op:RestrictedOperation,resources?:readonly string[]){
  try{return servicePermit(req,op,resources);}
  catch(error){denyService(res,error);return undefined;}
}
export function denyService(res:Response,error:unknown){
  const status=error instanceof ServiceDenied?error.status:503;
  if(!res.headersSent)res.status(status).set("Cache-Control","no-store").json({error:{
    code:status===403?"forbidden":"service_unavailable",message:status===403?"未获本次操作许可。":"服务版本或权限无法核实。"
  }});
}
