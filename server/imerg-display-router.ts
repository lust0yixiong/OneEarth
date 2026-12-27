import {Router} from "express";
import {isDeepStrictEqual} from "node:util";
import {current,verifyImergObjects,verifyObject,type ImergInventory} from "./imerg-display";
import {pinned,verifiedScope,type DisplayPins} from "./imerg-display-seal";
import type {spatialStore,Bounds,DisplayBinding} from "./spatial-store";

type Store=Pick<Awaited<ReturnType<typeof spatialStore>>,"displayBinding"|"layers"|"chunks"|"exportChunks">;
type Objects={bucket:string;prefix:string;read(hash:string):Promise<Buffer>};
const origin="/api/spatial/layers";
const active=(b:DisplayBinding|null|undefined,pins:DisplayPins)=>!!b && current(b.expiresAt)&&pinned(b,pins);

function selection(q:Record<string,unknown>) {
  const {start,end,bbox,level}=q;
  const date=(s:unknown):s is string=>typeof s==="string" && /^\d{4}-\d\d-\d\d$/u.test(s) &&
    Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;
  if(Object.keys(q).length!==4 || !date(start) || !date(end) || start>end || typeof level!=="string" ||
    !/^[012]$/u.test(level) || typeof bbox!=="string")return;
  const values=bbox.split(",").map(v=>/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(v.trim())?Number(v):NaN);
  const [w,s,e,n]=values;
  if(values.length!==4 || !values.every(Number.isFinite) || Math.abs(w)>180 || Math.abs(e)>180 || w===e ||
    s< -90 || n>90 || s>=n)return;
  return {start,end,level:Number(level),bounds:values as Bounds};
}

/** A scoped database remains scoped even after withdrawal. No cache validators
 * can bypass the live binding, the original routes or the object readback. */
export function imergDisplayRouter(index:Store,objects:Objects,pins:DisplayPins) {
  const router=Router();
  let scope:ImergInventory|undefined,checked:Promise<void>|undefined;
  let failed=false;
  async function verify(input:ImergInventory) {
    let visits=0;
    await verifyImergObjects(input,async row=>{
      if(!current(input.displayScope.expiresAt) || (visits++%32===0 && !active(await index.displayBinding(),pins)))
        throw Error("Inactive IMERG scope");
      return objects.read(row.hash);
    });
  }
  router.get([origin,origin+"/:layer/chunks",/^\/precip-data\//],async(req,res,next)=>{
    const list=req.path.toLowerCase().replace(/\/$/,"")===origin;
    const raw=req.path.startsWith("/precip-data/");
    if(!list&&!raw&&req.params.layer!=="imerg")return next();
    res.set("Cache-Control","no-store");
    const binding=await index.displayBinding();
    if (binding===undefined && pins.inventory===undefined && pins.seal===undefined && !objects.prefix.startsWith("v21-159/"))return next();
    const layers=list?await index.layers():[];
    // Express send/json may convert a fresh response to 304 for If-None-Match: *.
    const json=(value:unknown)=>res.status(200).type("application/json").end(JSON.stringify(value));
    const refuse=(status:number)=>list?json(layers.filter(l=>l.id!=="imerg")):
      res.status(status).json({error:"当前范围的降水图层不可用。"});
    if(!binding || !current(binding.expiresAt))return refuse(binding===undefined?503:410);
    if(failed || !active(binding,pins))return refuse(503);
    try {
      scope??=verifiedScope(binding,pins,objects);
      if(raw && (!scope.chunks.has(req.path) || req.originalUrl!==req.path))return refuse(404);
      const q=!list&&!raw?selection(req.query):undefined;
      if(!list&&!raw&&!q)return refuse(400);
      if(q && (q.start<"2023-01-01"||q.end>"2023-02-28"))return refuse(404);
      await (checked??=verify(scope));
      if(res.destroyed)return;
      const displayScope=scope.displayScope;
      const headers={"X-OneEarth-Display-Revision":displayScope.revision,"X-OneEarth-Display-Expires-At":displayScope.expiresAt};
      const stillActive=async()=>{
        const live=await index.displayBinding();
        return !failed && active(live,pins) && live?.expiresAt===displayScope.expiresAt;
      };
      const published=list?layers:await index.layers();
      if(!isDeepStrictEqual(published.find(l=>l.id==="imerg"),scope.layer))throw Error("Layer changed");
      const records=await index.exportChunks("imerg");
      const registered=scope.chunks;
      if(records.length!==registered.size || records.some(row=>!isDeepStrictEqual(row,registered.get(row.route))))
        throw Error("Index changed");
      if(raw){
        const row=registered.get(req.path)!;
        const bytes=await objects.read(row.hash);
        verifyObject(row,bytes);
        if(res.destroyed)return;
        if(!await stillActive())return refuse(410);
        return res.status(200).set(headers).set({ETag:'"'+row.hash+'"',"Content-Type":row.media,
          "Content-Length":String(row.size)}).end(bytes);
      }
      if(list){
        if(!await stillActive())return refuse(410);
        res.set(headers);
        return json(published.map(l=>l.id==="imerg"?{...l,displayScope}:l));
      }
      if(!q)return refuse(400);
      const chunks=await index.chunks("imerg",q.start,q.end,q.level,q.bounds);
      const [w,s,e,n]=q.bounds;
      const wanted=new Set(records.filter(row=>{
        if(row.level!==q.level||!row.bounds||!row.starts||!row.ends||row.starts>q.end||row.ends<q.start)return false;
        const [left,bottom,right,top]=row.bounds;
        return bottom<=n && top>=s && (w<e ? left<=e && right>=w : left<=e || right>=w);
      }).map(row=>row.route));
      for(const chunk of chunks){
        const row=scope.chunks.get(chunk.route);
        if(!row || !wanted.delete(chunk.route) || row.hash!==chunk.hash || row.size!==chunk.size)
          throw Error("Unexpected chunk");
      }
      if(wanted.size)throw Error("Incomplete chunk selection");
      if(!await stillActive())return refuse(410);
      res.set(headers);
      return json({chunks,displayScope});
    } catch {
      failed=true;
      if(!res.destroyed)return refuse(raw?502:503);
    }
  });
  return router;
}
