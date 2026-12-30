import {doiIdentifier} from "../src/domain/paper-record";
import {createHash,createHmac,randomBytes,timingSafeEqual} from "node:crypto";
import {setImmediate} from "node:timers/promises";
import type {RequestHandler} from "express";
import type {MapHead} from "./coverage-map-access";
import {publicMapStatus} from "./coverage-map-access";
import type {coveragePublication} from "./coverage-publication";
import type {GrantFailure} from "./spatial-grant-index";
import {grantCurrent} from "./spatial-grant-sync";
import {entryKey,entryTuple,opaque,validEntry,type ComparisonIndex,type EntryItem} from "./spatial-comparison-index";
import type {SpatialComparisonRow} from "./paper-projection-contract";

export type ComparisonPublication=ReturnType<typeof coveragePublication> & {
  comparisonGeo?():ComparisonIndex | GrantFailure;
};
type Base={
  operation:"comparison-geo"; head:MapHead; coverageRevision:string;
  entryScopeId:string; entryDigest:string; entryItems:EntryItem[];
};
type Pair=Base & {
  action:"open"|"expand"|"return"|"read"; relationId:string; relationVersion:string;
  mode:"entry"|"expanded"; withUses?:true;
} & ({memberIds:[string,string];cursor?:never}|{cursor:string;memberIds?:never});
type Query=(Base & {action:"list";cursor?:string})|(Base & {action:"home";cursor?:never})|Pair;
const common=["operation","action","head","coverageRevision","entryScopeId","entryDigest","entryItems"];
const hash=(s:unknown)=>typeof s==="string"&&/^[a-f0-9]{64}$/u.test(s);
const headText=(s:unknown)=>typeof s==="string"&&!!s&&s.length<=1200&&!/[\s\x00-\x1f\x7f]/u.test(s);
function validQuery(value:unknown):value is Query {
  if (!value || typeof value!=="object" || Array.isArray(value)) return false;
  const q=value as Query;
  if (q.operation!=="comparison-geo" || !q.head || Object.keys(q.head).length!==2 ||
      !headText(q.head.generation) || !headText(q.head.revision) || !hash(q.coverageRevision) ||
      !opaque(q.entryScopeId) || !hash(q.entryDigest) || !Array.isArray(q.entryItems) ||
      (q.cursor!==undefined && !opaque(q.cursor))) return false;
  if (q.action==="home") return Object.keys(q).every(k=>common.includes(k));
  if (q.action==="list") return Object.keys(q).every(k=>common.includes(k)||k==="cursor");
  if (!Object.keys(q).every(k=>common.includes(k)||["relationId","relationVersion","mode","memberIds","cursor","withUses"].includes(k)) ||
      (q.withUses!==undefined && (q.withUses!==true || q.mode!=="entry")) ||
      !opaque(q.relationId) || !opaque(q.relationVersion) || !["entry","expanded"].includes(q.mode) ||
      !["open","expand","return","read"].includes(q.action) ||
      (q.action!=="read" && q.mode!==(q.action==="expand"?"expanded":"entry"))) return false;
  if (q.cursor!==undefined) return q.action==="read" && q.memberIds===undefined;
  return Array.isArray(q.memberIds) && q.memberIds.length===2 && q.memberIds.every(opaque) && q.memberIds[0]!==q.memberIds[1];
}

function compare(a:EntryItem,b:EntryItem) {
  const left=entryTuple(a),right=entryTuple(b);
  for (let i=0;i<left.length;i++) {
    const order=Buffer.compare(Buffer.from(left[i]),Buffer.from(right[i]));
    if (order) return order;
  }
  return 0;
}

// No cursor conveys permission. Re-derive the authorized subset and validate
// the current grant on every request, including cursor reads and returns.
function cursorFor(key:Buffer,q:Query,index:ComparisonIndex) {
  const binding=JSON.stringify([q.operation,q.head.generation,q.head.revision,q.coverageRevision,
    q.entryScopeId,q.entryDigest,index.proof,q.action==="home"?"home":q.action==="list"?null:[q.relationId,q.relationVersion,q.mode]]);
  const sign=(position:string)=>createHmac("sha256",key).update(binding).update(position).digest("base64url");
  const encode=(i:number,j:number)=>{const pos=i+"."+j;return pos+"."+sign(pos);};
  function decode(cursor:string) {
    const parts=cursor.split(".");
    if (parts.length!==3) return null;
    const [i,j]=parts.map(Number);
    if (![i,j].every(n=>Number.isSafeInteger(n)&&n>=0)) return null;
    const expected=Buffer.from(encode(i,j)),actual=Buffer.from(cursor);
    return expected.length===actual.length&&timingSafeEqual(expected,actual)?[i,j] as const:null;
  }
  return {encode,decode};
}

function endpoint(side:"A"|"B",m:SpatialComparisonRow) {
  return {side,memberId:m.memberId,assetId:m.assetId,datasetId:m.dsKey,sourceRef:m.sourceRef,
    version:m.assetId,cell:m.cell,...(m.publicationYear!==undefined&&{publicationYear:m.publicationYear})};
}

export function comparisonHandler(pub:ComparisonPublication):RequestHandler {
  const key=randomBytes(32);
  return async (req,res)=>{
    const reject=(status:number)=>res.status(status).json({error:"双端对照不可用。"});
    const q:unknown=req.body;
    if (!validQuery(q)) return reject(400);
    if (q.entryItems.length>10000) return reject(413);
    const {head,coverageRevision,entryScopeId,entryDigest,entryItems}=q;
    const state=()=>{
      const revision=pub.revision();
      if (!revision) return 503;
      if (revision!==coverageRevision) return 409;
      const status=publicMapStatus(head,revision,pub.watermark());
      if (status!=="current") return status==="expired"?409:503;
      const index=pub.comparisonGeo?.();
      if (index==="denied") return 403;
      if (index==="expired") return 409;
      if (!index || !grantCurrent(index.proof.expiresAt)) return 503;
      if (index.head.generation!==head.generation || index.head.revision!==head.revision ||
          index.coverageRevision!==coverageRevision) return 409;
      return index;
    };
    const index=state();
    if (typeof index==="number") return reject(index);
    const cancelled=()=>req.aborted||res.destroyed;
    const digest=createHash("sha256"),entry=new Map<string,number>();
    for (const [i,item] of entryItems.entries()) {
      if (i%256===0) await setImmediate();
      if (cancelled()) return;
      if (!validEntry(item) || Object.keys(item).length!==4 || (i>0&&compare(entryItems[i-1],item)>=0)) return reject(400);
      if (!pub.isPublishedPaper(item.assetId,item.dsKey)) return reject(409);
      const usage=entryKey(item);
      digest.update(usage+"\n");
      entry.set(usage,i);
    }
    if (digest.digest("hex")!==entryDigest) return reject(409);
    const cursor=cursorFor(key,q,index);
    const pos=q.cursor?cursor.decode(q.cursor):undefined;
    if (pos===null) return reject(410);
    const reply=async (body:object)=>{
      await setImmediate();
      if (cancelled()) return;
      const latest=state();
      if (typeof latest==="number") return reject(latest);
      if (latest!==index) return reject(409);
      return res.json({head,coverageRevision,entryScopeId,entryDigest,proof:index.proof,...body});
    };
    if (q.action==="home") {
      // Group membership, usage identity, and two distinct authorised cells are
      // all required. Do not infer a relationship by joining nearby locations.
      const relations=[],arcs=[];
      let visited=0;
      for(const [relationId,group] of index.groups){
        const first=new Map<string,typeof group.members[number]>();
        for(const m of group.members){
          if(++visited%256===0)await setImmediate();
          if(cancelled())return;
          if(!entry.has(m.usageKey)||!doiIdentifier(m.dsKey))continue;
          const a=first.get(m.dsKey);
          if(!a){first.set(m.dsKey,m);continue;}
          if(a.cell===m.cell||a.assetId!==m.assetId)continue;
          relations.push({relationId,relationVersion:group.version,memberIds:[a.memberId,m.memberId]});
          arcs.push({relationId,cells:[a.cell,m.cell],uses:[entry.get(a.usageKey),entry.get(m.usageKey)]});
          break;
        }
        if(relations.length===50)break;
      }
      return reply({relations,arcs});
    }
    if (q.action==="list") {
      const relations=[];
      const offset=pos?.[0]??0;
      let eligible=0,visited=0;
      for (const [relationId,group] of index.groups) {
        const memberIds:string[]=[];
        for (const member of group.members) {
          if (++visited%1024===0) await setImmediate();
          if (cancelled()) return;
          if (entry.has(member.usageKey)) memberIds.push(member.memberId);
          if (memberIds.length===2) break;
        }
        if (memberIds.length!==2 || eligible++<offset) continue;
        if (relations.length===50) return reply({relations,nextCursor:cursor.encode(offset+50,0)});
        relations.push({relationId,relationVersion:group.version,memberIds});
      }
      return reply({relations});
    }
    const {relationId,relationVersion,mode}=q;
    const group=index.groups.get(relationId);
    if (!group) return reject(404);
    const original=group.members.filter(m=>entry.has(m.usageKey));
    if (original.length<2) return reject(404);
    if (relationVersion!==group.version) return reject(409);
    const canExpand=group.expandable&&original.length<group.members.length;
    if (mode==="expanded"&&!canExpand) return reject(403);
    // The authenticated runtime owns the signed mode. Explicit expansion
    // starts with the original pair; only a subsequent read can leave it.
    const members=mode==="entry"?original:original.concat(group.members.filter(m=>!entry.has(m.usageKey)));
    const [i,j]=pos??q.memberIds!.map(id=>members.findIndex(m=>m.memberId===id));
    if (i<0||j<0||i>=members.length||j>=members.length||i===j) return reject(404);
    if (q.action==="expand" && (i>=original.length||j>=original.length)) return reject(403);
    const left=endpoint("A",members[i]),right=endpoint("B",members[j]);
    const groups=[{cell:left.cell,members:[left.memberId]}];
    if (left.cell===right.cell) groups[0].members.push(right.memberId);
    else groups.push({cell:right.cell,members:[right.memberId]});
    // Enumerate pairs lazily in publication order, never materialize O(n²) rows.
    const lo=Math.min(i,j),hi=Math.max(i,j);
    const nextCursor=hi+1<members.length?cursor.encode(lo,hi+1):
      lo+2<members.length?cursor.encode(lo+1,lo+2):undefined;
    const actions=mode==="expanded"?["read","return"]:canExpand?["read","expand"]:["read"];
    const uses=q.withUses?[entry.get(members[i].usageKey),entry.get(members[j].usageKey)]:undefined;
    return reply({mode,relationId,relationVersion,endpoints:[left,right],groups,actions,nextCursor,...(uses&&{uses})});
  };
}
