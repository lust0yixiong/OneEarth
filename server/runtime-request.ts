import {AsyncLocalStorage} from "node:async_hooks";
import {randomUUID} from "node:crypto";
import type {RequestHandler} from "express";

const requests=new AsyncLocalStorage<string>();
const header="X-OneEarth-Request-Id";
export function runtimeRequestHeaders(){
 return {[header]:requests.getStore()??randomUUID()};
}

// Never accept correlation, path parameters, bodies or principals from the
// caller as log fields. The identifier has no authority or replay semantics.
export function runtimeAudit(event:string,fields:Record<string,string|number|boolean|undefined>){
 if(process.env.ONEEARTH_RUNTIME_AUDIT==="1")
  console.info(JSON.stringify({role:process.env.ONEEARTH_ROLE==="worker"?"worker":"workbench",event,requestId:requests.getStore(),...fields}));
}

export const runtimeRequest:RequestHandler=(req,res,next)=>{
 const route=req.path.toLowerCase().replace(/\/$/u,"");
 if((!route.startsWith("/api/")&&!route.startsWith("/precip-data/"))||requests.getStore()){next();return;}
 const operation=route.match(/^\/api\/coverage\/(revision|scopes|cells)$/u)?.[1]??
  (route==="/api/data-access/search"?"search":route==="/api/ag-ui"?"ag-ui":route.startsWith("/api/tasks/")?"task":
    route.startsWith("/api/workspaces/")?"workspace":route.startsWith("/api/paper-records")?"paper":
    route==="/api/catalog"?"catalog":route==="/api/haina/catalog"?"haina":
    route.startsWith("/api/chat-home/")?"home":(route.startsWith("/api/spatial/")||route.startsWith("/precip-data/"))?"layer":"api");
 const requestId=randomUUID();
 requests.run(requestId,()=>{
  res.set(header,requestId);
  res.once("close",()=>runtimeAudit("business",{requestId,operation,account:!!res.locals.accountPrincipal,
   status:res.statusCode,finished:res.writableFinished}));
  next();
 });
};
