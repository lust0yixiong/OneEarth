// Node's TAP reporter closes each nested group with its own plan. Only the
// outer summary counts *all* results, including the nested ones.
import {createHash} from "node:crypto";
import {optionalPgTestCases,pgTestCases} from "./pg-test-cases.mjs";

export function parseNodeTap(text) {
  const rows=[], errors=new Set(), totals=new Map(), stack=[{count:0}];
  const counts={tests:0,pass:0,fail:0,cancelled:0,skipped:0,todo:0};
  let header=false,ended=false;
  for(const line of text.split(/\r?\n/u)){
    if(!line)continue;
    if(line.startsWith("TAP version")){
      if(header||line!=="TAP version 13"||rows.length||stack[0].closed)errors.add("header");
      header=true;
      continue;
    }
    if(/^ *Bail out!/iu.test(line))errors.add("bailout");
    const subtest=/^( *)# Subtest: (.+)$/u.exec(line);
    const result=/^( *)(not )?ok ([1-9]\d*) - (.+)$/u.exec(line);
    const plan=/^( *)1\.\.([1-9]\d*)$/u.exec(line);
    if(result||plan||subtest){
      const level=(result??plan??subtest)[1].length/4;
      if(!Number.isInteger(level)||level>stack.length&&!result){errors.add("nesting");continue;}
      // Results arrive inside out. Open unfinished ancestors without counting
      // them. Every child plan still needs its immediate parent's result.
      if(level>=stack.length&&(plan||stack.at(-1).closed)){errors.add("plan order");continue;}
      while(level>=stack.length)stack.push({count:0});
      const closesChild=level===stack.length-2&&stack.at(-1).closed&&result;
      if(closesChild)stack.pop();
      const group=stack.at(-1);
      if(level!==stack.length-1||group.closed)errors.add("plan order");
      if(subtest){
        if(group.pending!==undefined)errors.add("missing result");
        group.pending=subtest[2];
        continue;
      }
      if(plan){
        if(group.pending!==undefined)errors.add("missing result");
        if(group.count!==Number(plan[2]))errors.add("plan count");
        group.closed=true;
        continue;
      }
      if(++group.count!==Number(result[3]))errors.add("ordinal");
      const body=result[4], split=body.indexOf(" #");
      const label=split<0?body:body.slice(0,split);
      if(group.pending!==undefined&&group.pending!==label)errors.add("subtest name");
      group.pending=undefined;
      const name=label.replace(/\\([\\#])/gu,"$1");
      const directive=split<0?null:body.slice(split);
      if(closesChild&&directive!==null)errors.add("parent directive");
      const skip=directive===" # SKIP"?true:directive?.startsWith(" # SKIP ")?directive.slice(8):null;
      const failed=Boolean(result[2])||directive!==null&&skip===null;
      if(failed)errors.add("failed test or unsupported directive");
      counts.tests++;
      counts[failed?"fail":skip===null?"pass":"skipped"]++;
      rows.push({name,failed,skip});
      continue;
    }
    if(/^\s*(?:(?:not )?ok\b|1\.\.)/u.test(line))errors.add("malformed result");
    const stat=/^# (tests|suites|pass|fail|cancelled|skipped|todo|duration_ms)\b(.*)$/u.exec(line);
    if(stat){
      const [,key,raw]=stat;
      if(!stack[0].closed||ended||totals.has(key))errors.add("summary order");
      if(key==="duration_ms")ended=true;
      if(!(ended?/^ \d+(?:\.\d+)?$/u:/^ (?:0|[1-9]\d*)$/u).test(raw))errors.add("summary number");
      totals.set(key,Number(raw));
    }
  }
  if(stack.length!==1||!stack[0].closed||!rows.length)errors.add("missing plan");
  for(const [key,value] of Object.entries({...counts,suites:0})){
    if(totals.get(key)!==value)errors.add("summary "+key);
  }
  return {rows,counts,errors:[...errors]};
}

// Only use rows selected from the trusted plan. An absent rule never
// authorizes a skip. A true rule requires a directive without a reason.
export function approvedSkip(item,skip,{defaultSkips,outside,env}) {
  if(item.occurrence!==1 || skip===null)return null;
  if(item.suite==="pg" && item.condition==="v10-replay"){
    const expected=optionalPgTestCases[item.file]?.[item.name];
    return expected && skip===expected && !env.ONEEARTH_WORK_PLAN_REPLAY_FILE ? item.condition : null;
  }
  if(item.suite!=="default")return null;
  if(outside.has(item.id))return skip===true?"mac-native":null;
  if(item.condition==="pg" && pgTestCases[item.file]?.every(key=>!env[key]) &&
    skip===defaultSkips[item.file]?.[item.name])return "pg";
  return null;
}

export function rejectedReason(reason) {
  if(reason===true)return {kind:"unexpected-bare"};
  return {kind:"unrecognized",bytes:Buffer.byteLength(reason),sha256:createHash("sha256").update(reason).digest("hex")};
}

// PG is already enabled. Only the original V10 replay has another gate.
export function pgSkips(file,rows) {
  const skips=[],unexpectedSkips=[];
  for(const {name,skip} of rows){
    if(skip===null)continue;
    const accepted=typeof skip==="string" && optionalPgTestCases[file]?.[name]===skip;
    const record={test:name,reason:accepted?skip:"Unexpected skip",...(!accepted&&{rejected:rejectedReason(skip)})};
    skips.push(record);
    if(!accepted)unexpectedSkips.push(record);
  }
  return {skips,unexpectedSkips};
}
