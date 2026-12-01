import {createHash} from "node:crypto";
import {TaskConflict} from "./task-store";
/** Persisted capability hashes let later receipts and human replies be checked
 * without storing the raw bearer capability in the executor session. */
export function assertRuntimeActionPrivateInput(value:unknown,hashes:Iterable<string>,rawKeys:Iterable<string>=[]){
 const text=JSON.stringify(value),known=new Set(hashes);
 for(const key of rawKeys)if(key&&text.includes(key))throw new TaskConflict("请移除问题或补答中的原操作凭据信息。");
 for(const match of text.matchAll(/[a-fA-F0-9]{64,}/gu)){
  const run=match[0];
  for(let i=0;i+64<=run.length;i++)if(known.has(createHash("sha256").update(run.slice(i,i+64)).digest("hex")))throw new TaskConflict("请移除问题、资料或回执中的原操作凭据信息。");
 }
}
