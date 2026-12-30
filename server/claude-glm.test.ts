import test from "node:test";
import assert from "node:assert/strict";
import { projectClaudeRequest } from "./claude-glm";
import { ModelRequestNotSent } from "./model-request-delivery";

const input="本轮已授权的研究问题";
const message={role:"user",content:[{type:"text",text:"irrelevant-local-reminder"},{type:"text",text:input}]};
const turn={model:"glm-5.4",output_config:{effort:"xhigh"},stream:true,tools:[],messages:[message],
 metadata:{user_id:"local-cli-id"},system:[{type:"text",text:"irrelevant-system-hint"}]};

test("GLM sends exactly one approved Claude Code turn, no CLI metadata or extra history",()=>{
 const s=projectClaudeRequest(turn,input).toString();
 const v=JSON.parse(s);
 assert.equal(v.model,"glm-5.4");
 assert.equal(v.output_config.effort,"xhigh");
 assert.equal(v.thinking.type,"adaptive");
 assert.equal(v.max_tokens,32000);
 assert.deepEqual(v.messages,[{role:"user",content:[{type:"text",text:input}]}]);
 assert.doesNotMatch(s,/irrelevant|local-cli-id/);
 assert.equal(v.tools,undefined);
});
test("GLM transport rejects model, effort, tool and conversation mismatches before dispatch",()=>{
 for(const patch of [{model:"other"},{output_config:{effort:"high"}},{tools:[{}]},{messages:[message,message]},
  {messages:[{...message,role:"assistant"}]},{stream:false},{messages:[]}]){
  assert.throws(()=>projectClaudeRequest({...turn,...patch},input),ModelRequestNotSent);
 }
 assert.throws(()=>projectClaudeRequest(turn,"其他会话"),ModelRequestNotSent);
});
