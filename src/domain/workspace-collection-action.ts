export const workspaceCollectionSnapshotsPath="/api/workspace-collection-snapshots";
export const workspaceCollectionSnapshotPath=(conversationId:string,runId:string)=>
 workspaceCollectionSnapshotsPath+"/"+encodeURIComponent(conversationId)+"/"+encodeURIComponent(runId);
export type WorkspaceCollectionReferenceHandle={revision:string};
export function readWorkspaceCollectionReferenceHandle(value:unknown):WorkspaceCollectionReferenceHandle|undefined{
 if(!object(value)||Object.keys(value).length!==1||!revision(value.revision))return;
 return {revision:value.revision};
}

import {workspaceCandidateOperationAllowed,type WorkspaceCandidateKind} from "./workspace-operations";

export const workspaceCollectionKinds=["open-candidate","compare-candidates","open-saved","open-research-lists","return-to-results","save-current","save-checked","save-batch"] as const;
export type WorkspaceCollectionKind=typeof workspaceCollectionKinds[number];
export type WorkspaceCollectionItem={id:string;version:string|null;identity:string;publicationVersion?:string|null};
export type WorkspaceCollectionReference={assetId:string;documentId:string;version:string|null;kind:string;page?:number;rows?:number[];lines?:[number,number]};
export type WorkspaceCollectionOffer={kind:WorkspaceCollectionKind;revision:string;items:WorkspaceCollectionItem[];reference?:WorkspaceCollectionReference};
export type WorkspaceCollectionSnapshot={version:1;revision:string;batch?:{revision:string;items:WorkspaceCollectionItem[];visibleIds:string[]};checkedIds:string[];targets:Array<{kind:WorkspaceCollectionKind;revision:string;ids:string[];items?:WorkspaceCollectionItem[];reference?:WorkspaceCollectionReference}>};
export type WorkspaceCollectionProposal={kind:Exclude<WorkspaceCollectionKind,WorkspaceCandidateKind>}|{kind:WorkspaceCandidateKind;ids:string[]};
export type WorkspaceCollectionTarget=WorkspaceCollectionOffer&{snapshotRevision:string};
export type WorkspaceCollectionSaveFact={listId:string;items:WorkspaceCollectionItem[];revision:string;observedAt:number};

const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const only=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).every(key=>keys.includes(key));
const text=(v:unknown,max=500):v is string=>typeof v==="string"&&!!v.length&&v.length<=max&&!/[\u0000-\u001f\u007f]/u.test(v);
const revision=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const version=(v:unknown):v is string|null=>v===null||text(v,500);
const ids=(v:unknown,max=Number.MAX_SAFE_INTEGER):v is string[]=>Array.isArray(v)&&v.length<=max&&v.every(id=>text(id))&&new Set(v).size===v.length;
const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):object(value)?Object.fromEntries(Object.keys(value).sort().filter(key=>value[key]!==undefined).map(key=>[key,canonical(value[key])])):value;
/** Portable SHA-256 keeps revisions opaque; neither titles nor legacy JSON keys
 * become model target handles. This is an identity digest, never permission. */
function sha256(value:string):string{
 const bytes=new TextEncoder().encode(value),length=bytes.length;
 const padded=new Uint8Array(Math.ceil((length+9)/64)*64);padded.set(bytes);padded[length]=0x80;
 const view=new DataView(padded.buffer);view.setUint32(padded.length-4,(length*8)>>>0);view.setUint32(padded.length-8,Math.floor(length/0x20000000));
 const k=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
 const h=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19],w=new Uint32Array(64),ror=(n:number,b:number)=>(n>>>b)|(n<<(32-b));
 for(let offset=0;offset<padded.length;offset+=64){
  for(let i=0;i<16;i++)w[i]=view.getUint32(offset+i*4);
  for(let i=16;i<64;i++){const x=w[i-15],y=w[i-2];w[i]=(w[i-16]+(ror(x,7)^ror(x,18)^(x>>>3))+w[i-7]+(ror(y,17)^ror(y,19)^(y>>>10)))>>>0;}
  let [a,b,c,d,e,f,g,j]=h;
  for(let i=0;i<64;i++){const t1=(j+(ror(e,6)^ror(e,11)^ror(e,25))+((e&f)^(~e&g))+k[i]+w[i])>>>0,t2=((ror(a,2)^ror(a,13)^ror(a,22))+((a&b)^(a&c)^(b&c)))>>>0;j=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;}
  [a,b,c,d,e,f,g,j].forEach((v,i)=>{h[i]=(h[i]+v)>>>0;});
 }
 return h.map(v=>v.toString(16).padStart(8,"0")).join("");
}
export const workspaceCollectionRevision=(value:unknown)=>sha256(JSON.stringify(canonical(value)));
/** Wire-only identity. Existing portable ResearchList.identity stays unchanged. */
export const workspaceCollectionIdentity=(legacyIdentity:string)=>sha256(legacyIdentity);
function items(value:unknown):value is WorkspaceCollectionItem[]{
 return Array.isArray(value)&&new Set(value.map(item=>item?.id)).size===value.length&&value.every(item=>object(item)&&only(item,["id","version","identity","publicationVersion"])&&text(item.id)&&version(item.version)&&revision(item.identity)&&(item.publicationVersion===undefined||version(item.publicationVersion)));
}
function readReference(value:unknown):value is WorkspaceCollectionReference{
 if(!object(value)||!only(value,["assetId","documentId","version","kind","page","rows","lines"])||!text(value.assetId)||!text(value.documentId)||!version(value.version)||!["table","pdf","text","code","trace"].includes(String(value.kind)))return false;
 const positions=(v:unknown,max:number):v is number[]=>Array.isArray(v)&&v.length>0&&v.length<=max&&v.every(n=>Number.isSafeInteger(n)&&n>0);
 return (value.page===undefined||Number.isSafeInteger(value.page)&&Number(value.page)>0)&&(value.rows===undefined||positions(value.rows,1000))&&(value.lines===undefined||positions(value.lines,2)&&value.lines.length===2);
}
export function readWorkspaceCollectionProposal(value:unknown):WorkspaceCollectionProposal|undefined{
 if(!object(value)||!workspaceCollectionKinds.includes(value.kind as WorkspaceCollectionKind))return;
 if(value.kind==="open-candidate"||value.kind==="compare-candidates"){
  if(!only(value,["kind","ids"])||!ids(value.ids,6)||!workspaceCandidateOperationAllowed(value.ids.map(id=>({id,label:""})),value.kind,value.ids))return;
  return {kind:value.kind,ids:[...value.ids]};
 }
 if(!only(value,["kind"]))return;
 return {kind:value.kind as Exclude<WorkspaceCollectionKind,WorkspaceCandidateKind>};
}
export function readWorkspaceCollectionSnapshot(value:unknown):WorkspaceCollectionSnapshot|undefined{
 if(!object(value)||!only(value,["version","revision","batch","checkedIds","targets"])||value.version!==1||!revision(value.revision)||!ids(value.checkedIds)||!Array.isArray(value.targets)||value.targets.length>8)return;
 let batch:WorkspaceCollectionSnapshot["batch"];
 let batchIds=new Set<string>();
 if(value.batch!==undefined){
  const raw=value.batch;
  if(!object(raw)||!only(raw,["revision","items","visibleIds"])||!revision(raw.revision)||!items(raw.items)||!ids(raw.visibleIds,16))return;
  const rows=raw.items;batchIds=new Set(rows.map(item=>item.id));
  if(raw.visibleIds.some(id=>!batchIds.has(id)))return;
  batch={revision:raw.revision,items:rows,visibleIds:raw.visibleIds};
 }
 const checked=value.checkedIds;
 if(checked.some(id=>!batchIds.has(id)))return;
 const seen=new Set<string>();
 for(const target of value.targets){
  if(!object(target)||!only(target,["kind","revision","ids","items","reference"])||!workspaceCollectionKinds.includes(target.kind as WorkspaceCollectionKind)||seen.has(String(target.kind))||!revision(target.revision)||!ids(target.ids)||target.items!==undefined&&!items(target.items)||target.reference!==undefined&&!readReference(target.reference))return;
  seen.add(String(target.kind));
  if(["open-saved","open-research-lists","return-to-results"].includes(String(target.kind))&&(target.ids.length||target.items||target.reference))return;
  if(target.kind==="save-current"){
   if(!items(target.items)||target.items.length!==1||target.ids.length!==1||target.items[0].id!==target.ids[0]||target.reference&&target.reference.assetId!==target.ids[0])return;
  }else if(target.reference||target.items)return;
  const expected=target.kind==="save-batch"?batch?.items.map(item=>item.id):target.kind==="save-checked"?checked:
   target.kind==="open-candidate"||target.kind==="compare-candidates"?batch?.visibleIds:undefined;
  if(expected&&JSON.stringify(target.ids)!==JSON.stringify(expected)||["save-current","save-checked","save-batch","open-candidate","compare-candidates"].includes(String(target.kind))&&!target.ids.length)return;
  if(target.kind==="compare-candidates"&&target.ids.length<2)return;
  if(["save-batch","save-checked","open-candidate","compare-candidates"].includes(String(target.kind))&&!expected)return;
 }
 const result=JSON.parse(JSON.stringify(value)) as WorkspaceCollectionSnapshot;
 const {revision:claimed,...contents}=result;if(workspaceCollectionRevision(contents)!==claimed)return;
 return result;
}
export function readWorkspaceCollectionTarget(value:unknown):WorkspaceCollectionTarget|undefined{
 if(!object(value)||!only(value,["kind","revision","snapshotRevision","items","reference"])||!workspaceCollectionKinds.includes(value.kind as WorkspaceCollectionKind)||!revision(value.revision)||!revision(value.snapshotRevision)||!items(value.items)||value.reference!==undefined&&!readReference(value.reference))return;
 const kind=value.kind as WorkspaceCollectionKind;
 if(["open-saved","open-research-lists","return-to-results"].includes(kind)&&(value.items.length||value.reference))return;
 if((kind==="save-current"||kind==="open-candidate")&&value.items.length!==1)return;
 if(kind==="compare-candidates"&&(value.items.length<2||value.items.length>6))return;
 if((kind==="save-checked"||kind==="save-batch")&&!value.items.length)return;
 if(value.reference&&(kind!=="save-current"||value.reference.assetId!==value.items[0]?.id))return;
 return JSON.parse(JSON.stringify(value)) as WorkspaceCollectionTarget;
}
export function resolveWorkspaceCollectionTarget(snapshot:WorkspaceCollectionSnapshot,proposal:WorkspaceCollectionProposal):WorkspaceCollectionTarget|undefined{
 const valid=readWorkspaceCollectionSnapshot(snapshot),spec=readWorkspaceCollectionProposal(proposal);if(!valid||!spec)return;
 const offer=valid.targets.find(target=>target.kind===spec.kind);if(!offer)return;
 const originalItems=new Map((offer.kind==="save-current"?offer.items!:valid.batch?.items??[]).map(item=>[item.id,item]));
 const orderedItems=offer.ids.map(id=>originalItems.get(id)!);
 if("ids" in spec){
  if(!workspaceCandidateOperationAllowed(offer.ids.map(id=>({id,label:""})),spec.kind,spec.ids))return;
  const selected=orderedItems.filter(item=>spec.ids.includes(item.id));
  return {kind:offer.kind,items:selected,revision:workspaceCollectionRevision({kind:spec.kind,sourceRevision:offer.revision,items:selected}),snapshotRevision:valid.revision};
 }
 return {kind:offer.kind,revision:offer.revision,items:orderedItems,...(offer.reference?{reference:offer.reference}:{}),snapshotRevision:valid.revision};
}
