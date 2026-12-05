import test from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {mkdtempSync,writeFileSync,readdirSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {createInterface} from "node:readline";
import {fileURLToPath} from "node:url";
import {setTimeout as delay} from "node:timers/promises";
import {nativeTools,nativeProposalDecision} from "./protocol";
import type {ExecutorBinding,RuntimeActionContext} from "../runtime-action-domain";

const binding={capabilities:["find_materials","query_catalogue","adopt_research_range","clear_research_range","present_catalogue"]} as ExecutorBinding;
const context={catalogueQueryTargets:{scope1:{}},rangeTargets:{range1:{capability:"adopt_research_range"}},catalogueTargets:{batch1:{}}} as unknown as RuntimeActionContext;
const tools=nativeTools(binding,context,true,[1]);
test("native tools advertise only granted typed targets and the correct domain effect",()=>{
 assert.deepEqual(tools.filter(t=>["query_catalogue","adopt_research_range","present_catalogue"].includes(t.name)).map(t=>[t.name,(t.inputSchema.properties as any).targetRef.enum]),[["query_catalogue",["scope1"]],["adopt_research_range",["range1"]],["present_catalogue",["batch1"]]]);
 assert.equal(tools.some(t=>t.name==="clear_research_range"),false);
 assert.equal(tools.find(t=>t.name==="adopt_research_range")?.annotations.readOnlyHint,false);
 assert.equal(tools.find(t=>t.name==="find_materials")?.annotations.openWorldHint,true);
});
test("native proposals cannot widen target, authority or independent write semantics",()=>{
 for(const proposal of [{toolName:"adopt_research_range",arguments:{targetRef:"foreign"}},{toolName:"adopt_research_range",arguments:{targetRef:"range1",confirmed:true}},{toolName:"adopt_research_range",arguments:{targetRef:"range1",completion:"independent"}},{toolName:"shell",arguments:{command:"true"}},{toolName:"find_materials",arguments:{query:"q",cancelScope:"independent"}}])assert.throws(()=>nativeProposalDecision(proposal,tools));
 assert.deepEqual(nativeProposalDecision({toolName:"find_materials",arguments:{query:"q",completion:"independent",cancelScope:"independent"}},tools),{kind:"operations",operations:[{action:{capability:"find_materials",query:"q"},completion:"independent",cancelScope:"independent"}]});
});
test("clarify accepts only its advertised question and options",()=>{
 const args={message:"采用哪个时段？",options:["2020","2021"]};
 const decide=(value:unknown)=>nativeProposalDecision({toolName:"clarify",arguments:value},tools);
 assert.equal(decide(args).kind,"clarify");
 for(const extra of [{kind:"answer"},{kind:"operations"},{targetRef:"scope1"}])assert.throws(()=>decide({...args,...extra}));
 for(const options of [undefined,[],["one"],["one",2],Array(9).fill("x")])assert.throws(()=>decide({...args,options}));
});
test("MCP refuses post-receipt actions until actual receipt read and cannot ACK admission",async()=>{
 const directory=mkdtempSync(join(tmpdir(),"native-mcp-protocol-"));
 writeFileSync(join(directory,"manifest.json"),JSON.stringify({tools,input:{receipts:[{operationId:"original",stepId:"step",source:{version:"v1"}}]},originalReceipts:[{phase:1,receipts:[{operationId:"original",stepId:"step"}]}],requireReadback:true,timeoutMs:2000}));
 const child=spawn(process.execPath,[fileURLToPath(new URL("./mcp.mjs",import.meta.url)),directory],{stdio:["pipe","pipe","pipe"]}),output:any[]=[];
 const lines=createInterface({input:child.stdout});lines.on("line",line=>output.push(JSON.parse(line)));
 const send=(id:number,name:string,args:unknown={})=>child.stdin.write(JSON.stringify({jsonrpc:"2.0",id,method:"tools/call",params:{name,arguments:args,_meta:{"claudecode/toolUseId":"actual-tool-"+id}}})+"\n");
 async function wait(read:()=>unknown){const deadline=Date.now()+2000;while(Date.now()<deadline){const value=read();if(value)return value;await delay(10);}throw Error("MCP protocol test timed out.");}
 try{
  send(1,"find_materials",{query:"q"});await wait(()=>output.find(p=>p.id===1));assert.ok(output.find(p=>p.id===1).error);assert.equal(readdirSync(directory).some(n=>n.startsWith("request-")),false);
  send(2,"read_runtime_receipts");await wait(()=>output.find(p=>p.id===2));assert.equal(output.find(p=>p.id===2).result.structuredContent.receipts[0].operationId,"original");
  send(3,"find_materials",{query:"q"});await wait(()=>readdirSync(directory).includes("request-000001.json"));await delay(30);assert.equal(output.some(p=>p.id===3),false,"No tool acknowledgement precedes persistence");
  writeFileSync(join(directory,"response-000001.json"),JSON.stringify({value:{status:"proposal-recorded",admitted:false,nativeCallId:"actual-tool-3"}}));await wait(()=>output.find(p=>p.id===3));assert.equal(output.find(p=>p.id===3).result.structuredContent.admitted,false);
  send(4,"read_original_receipts",{phase:1,operationIds:["foreign"]});await wait(()=>output.find(p=>p.id===4));assert.ok(output.find(p=>p.id===4).error);
  send(5,"read_original_receipts",{phase:1,operationIds:["original"]});await wait(()=>output.find(p=>p.id===5));assert.equal(output.find(p=>p.id===5).result.structuredContent.receipts[0].stepId,"step");
 }finally{child.kill("SIGKILL");lines.close();await new Promise<void>(resolve=>child.once("close",()=>resolve()));rmSync(directory,{recursive:true,force:true});}
});
