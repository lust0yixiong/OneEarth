import {isDeepStrictEqual} from "node:util";
import {changesTopic} from "./plan-adaptation";
import {modelSafeText} from "./model-context-safety";
import type {RuntimeActionContext} from "./runtime-action-domain";
import type {actionSessionForRun} from "./runtime-action-session";
import type {ExecutorAuthorizedContext} from "./executor-run-authority";

// Private session context, never a browser input, grant, adopted area or fact.
// Store only original user statements that passed the existing history boundary.
export type ResearchThread={turns:string[];reset?:true;beforeReset?:string[]};
const correction=/(?:纠正|更正|改为|改成|我指的?是|我说的?是|我的意思是|不是.{1,60}而是|不要.{0,14}混|分开|区分|不同概念|个概念|correction|i meant|rather than|distinguish)/iu;
const acquisition=/(?:下载|获取条件|开放获取|申请权限|免注册|许可协议|无需登录|download|open access|licen[cs]e)/iu;
const goal=/(?:研究|目标|课题|用途|分析|调查|评估|research|study|investigate|analyse|analyze)/iu;
const reset=(q:string):boolean=>changesTopic(q)||/(?:开始新课题|另一个研究项目|不再沿用上[轮次]|start a new study)/iu.test(q);
const usable=(s:string)=>!!s.trim()&&Buffer.byteLength(s)<=2400&&s===modelSafeText(s)&&!/[a-f0-9]{64,}/iu.test(s);

export function researchThread(current:string,authorized:Pick<ExecutorAuthorizedContext,"history"|"researchContext"|"materialContexts">,
 conversationId:string,parentId?:string,parent?:Awaited<ReturnType<typeof actionSessionForRun>>):ResearchThread{
 if(reset(current)){
  const beforeReset=authorized.materialContexts?.map(m=>m.operationId);
  return {turns:[],reset:true,...(beforeReset?.length?{beforeReset}:{})};
 }
 const users=authorized.history?.filter(t=>t.role==="user").map(t=>t.text)??[];
 const start=authorized.researchContext?.branchOpeningQuestion?.text;
 const prior=parent?.context;
 const priorQuery=prior?.body?.query;
 // Only extend an authenticated, contiguous parent. A short/broken history,
 // a protected parent, a branch switch or a changed binding cannot bridge a gap.
 const linked=parentId&&parent&&parent.active_run_id===parentId&&parent.binding.originRunId===parentId&&
  parent.binding.conversationId===conversationId&&parent.binding.adapter.revision==="flash-structured.v12"&&
  prior?.conversationId===conversationId&&prior.body?.conversationId===conversationId&&
  prior.body.turnId===parent.active_turn_id&&priorQuery&&users.at(-1)===priorQuery&&
  isDeepStrictEqual(prior.executorBinding,parent.binding);
 const carry=linked?prior?.researchThread:undefined;
 let turns=users;
 let restarted=!!carry?.reset;
 if(carry&&users.length>=7&&isDeepStrictEqual(carry.turns.slice(-6),users.slice(-7,-1))){
  turns=[...carry.turns,users.at(-1)!];
 }else if(start&&!restarted&&!users.includes(start))turns=[start,...users];
 const lastIndex=(test:(s:string)=>boolean)=>{
  for(let i=turns.length-1;i>=0;i--)if(test(turns[i]))return i;
  return -1;
 };
 const boundary=lastIndex(reset);
 if(boundary>=0){turns=turns.slice(boundary);restarted=true;}
 // Keep complete utterances. Prefer the opening, last correction, acquisition
 // constraints and the nearest referents when a long session exceeds budget.
 const keep=new Set<number>();
 let bytes=0;
 function take(i:number){
  if(i<0||keep.has(i)||keep.size>=24||!usable(turns[i]))return;
  const n=Buffer.byteLength(turns[i]);
  if(bytes+n>9600)return;
  keep.add(i);bytes+=n;
 }
 take(turns.length-1);
 take(lastIndex(t=>correction.test(t)));
 take(lastIndex(t=>acquisition.test(t)));
 take(lastIndex(t=>goal.test(t)));
 if(turns.length)take(0);
 for(let i=turns.length-2;i>=0;i--)take(i);
 const beforeReset=carry?.beforeReset?.filter(id=>authorized.materialContexts?.some(m=>m.operationId===id));
 return {turns:turns.filter((_,i)=>keep.has(i)),...(restarted?{reset:true as const}:{}),
  ...(beforeReset?.length?{beforeReset}:{})};
}

export function threadFocus(input:ResearchThread,current:string){
 const turns=[...input.turns,current];
 const latest=(rule:RegExp)=>turns.slice().reverse().find(t=>rule.test(t));
 const corrections=turns.filter(t=>correction.test(t)).slice(-4);
 const distinctions=corrections.flatMap(text=>text.replace(/\s+/gu,"").split(/[，,。；;？！\n]/u).flatMap(clause=>{
  const pair=/^(?:请|不要把|要把|把|注意|请区分)?[「“"]?([\p{L}\d_-]{1,24})[」”"]?(?:和|与|跟|、)[「“"]?([\p{L}\d_-]{1,24}?)[」”"]?(?:是(?:两|2)个|是不同|不同|不是同|不能混|要分开|应分开|分开|不等同)/u.exec(clause.trim());
  return pair?[[pair[1],pair[2]]]:[];
 }));
 return {
  opening:turns[0],previous:input.turns.at(-1),goalRequest:turns.find(t=>goal.test(t)),
  corrections,distinctions,acquisitionRequest:latest(acquisition),
  returnToGoal:/(?:回到|回归|重回|原问题|最初的|back to|original question)/iu.test(current),
  priorUserTurns:input.turns,...(input.reset?{newTopic:true}:{})
 };
}
