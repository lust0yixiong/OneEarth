import type {RunAccess} from "./account-history";
import type {ChatRun} from "./native-chat-client";
import type {ResearchRecord} from "./runtime-client";
import {readOneEarthAgUiInterruptRecord,type OneEarthAgUiInterruptRecord} from "./native-ag-ui";
import {validClarificationPrompt,type ClarificationPrompt} from "./clarification";
import {validWorkspaceDiscoveryKey} from "./workspace-discovery";
import {workspaceIdPattern} from "./workspace-research-state";

function samePrompt(a:ClarificationPrompt,b:unknown) {
  return validClarificationPrompt(b) && a.kind===b.kind && a.question===b.question &&
    a.options?.length===b.options?.length &&
    (a.options??[]).every((o,i)=>o.id===b.options?.[i].id && o.label===b.options[i].label);
}
function plain(record:ResearchRecord,card:OneEarthAgUiInterruptRecord) {
  const r=record.result;
  return card.kind!=="question-check" && !card.operation && card.prompt.kind==="chat" &&
    r.clarification===true && samePrompt(card.prompt,r.clarificationPrompt) &&
    !r.questionCheck && !r.discoveryClarification && !r.workspacePending && !r.workspaceEffect && !r.workspaceAction &&
    !r.workspaceOperation && !r.workspaceLayerOpen && !r.observationView &&
    !record.workspaceEffect && !record.workspaceTool && !record.workspaceReceipt &&
    (record.workspaceEffects===undefined || (Array.isArray(record.workspaceEffects) && !record.workspaceEffects.length)) &&
    (!record.taskLifecycle?.runtimePhase || record.taskLifecycle.runtimePhase.phase==="complete");
}

// One closure per explicitly opened card. Neither the grant nor this closure is part of State or ChatDelivery.
export function historyReply(record:ResearchRecord, grant:RunAccess) {
  const card=readOneEarthAgUiInterruptRecord(record.interrupt,record.id);
  if(!card || card.status!=="pending" || card.kind==="question-check" || !plain(record,card) ||
    ![record.id,record.conversationId,record.turnId].every(id=>workspaceIdPattern.test(id)) ||
    grant.runId!==record.id || !validWorkspaceDiscoveryKey(grant.accessKey) ||
    !Number.isSafeInteger(grant.expiresAt) || grant.expiresAt<=Date.now())return;
  const {id,conversationId,turnId}=record;
  const prompt=structuredClone(card.prompt);
  const source=card.runtimeAction;
  function matches(claim:OneEarthAgUiInterruptRecord) {
    return claim.id===id && claim.kind!=="question-check" && !claim.operation && claim.runtimeAction===source &&
      samePrompt(prompt,claim.prompt);
  }
  const {expiresAt}=grant;
  let verified=false;
  let key:string|undefined=grant.accessKey;
  let used=false;
  function check(run:ChatRun) {
    if(!key || Date.now()>=expiresAt || run.runId!==id || run.threadId!==conversationId || run.turnId!==turnId)
      throw Error("请从账号历史重新打开原追问。");
    return key;
  }
  return {
    id, conversationId, expiresAt,
    close(){key=undefined;},
    begin(run:ChatRun){verified=false;return check(run);},
    check,
    matches,
    validate(run:ChatRun,latest:ResearchRecord,claim:OneEarthAgUiInterruptRecord) {
      verified=false;
      check(run);
      if(latest.id!==id || latest.conversationId!==conversationId || latest.turnId!==turnId ||
        !matches(claim) ||
        !plain(latest,claim) || (used && claim.status==="pending"))throw Error("原追问状态无法确认。");
      verified=claim.status==="pending";
      if(!verified)key=undefined;
    },
    reference(run:ChatRun,claim:OneEarthAgUiInterruptRecord) {
      const accessKey=check(run);
      if(!verified || used || claim.status!=="pending" || !matches(claim))throw Error("此追问不可重复提交。");
      used=true;
      return {runId:id,accessKey};
    },
  };
}
export type HistoryReply=NonNullable<ReturnType<typeof historyReply>>;
