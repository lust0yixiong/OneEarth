import {ChatResponseError} from "./chat-response";
import {nativeAgUiMaxBodyBytes} from "./native-ag-ui";
import type {WorkspaceCollectionSnapshot} from "./workspace-collection-action";

type SizedRequest={body:string;largeCollection?:WorkspaceCollectionSnapshot};
export function fitNativeChatWorkspaceContext(raw:string):SizedRequest{
  const size=(value:string)=>new TextEncoder().encode(value).byteLength;
  if(size(raw)<=nativeAgUiMaxBodyBytes)return {body:raw};
  const envelope=JSON.parse(raw);
  const context=envelope.forwardedProps?.oneearth?.submission?.context as Record<string,unknown>|undefined;
  if(!context)return {body:raw};
  const largeCollection=context.workspaceCollection as WorkspaceCollectionSnapshot|undefined;
  delete context.workspaceCollection;
  if(largeCollection)context.workspaceCollectionReference={revision:largeCollection.revision};
  let body=JSON.stringify(envelope);
  if(size(body)<=nativeAgUiMaxBodyBytes)return {body,largeCollection};
  // Passive candidate hints need not duplicate a separately frozen workbench
  // snapshot. Explicit attachments, scope, authorizations and identity remain.
  if(Array.isArray(context.candidateIds)&&context.candidateIds.length){
    context.candidateIds=[];delete context.candidateVersions;context.inCandidateScope=false;
    body=JSON.stringify(envelope);
  }
  if(size(body)>nativeAgUiMaxBodyBytes&&largeCollection)
    throw new ChatResponseError("本轮输入超过工作台提交上限，原资料集合尚未执行。","workspace_collection_transport_limit");
  return {body,largeCollection};
}
