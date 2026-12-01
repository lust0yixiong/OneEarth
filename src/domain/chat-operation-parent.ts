import {readChatArchiveAccessKey,readChatOperationRun,confirmChatOperationRunAccess,type ChatOperationRun} from "./session-storage";
import {loadChatOperationInventory} from "./workspace-discovery-client";
import {validWorkspaceDiscoveryKey,type WorkspaceDiscoveryRunReference,type WorkspaceDiscoveryRunInventory} from "./workspace-discovery";

type Readers={
  readRun:(id:string)=>Promise<ChatOperationRun|undefined>;
  readKey:(id:string)=>Promise<string|undefined>;
  verify:(conversationId:string,id:string,key:string,signal:AbortSignal)=>Promise<WorkspaceDiscoveryRunInventory|undefined>;
  confirm:(id:string)=>Promise<void>;
};
const readers:Readers={readRun:readChatOperationRun,readKey:readChatArchiveAccessKey,verify:loadChatOperationInventory,confirm:confirmChatOperationRunAccess};

/** Ordinary follow-ups may reuse only the latest real same-session parent handle.
 * A legacy delivery key alone is not proof that the server bound that key. */
export async function verifiedChatParentReference(conversationId:string,parentId:string|undefined,latestAnswerId:string|undefined,
  signal:AbortSignal,source:Readers=readers):Promise<WorkspaceDiscoveryRunReference|undefined>{
  if(!parentId||parentId!==latestAnswerId)return;
  const [parent,key]=await Promise.all([source.readRun(parentId),source.readKey(parentId)]);
  if(!parent||parent.runId!==parentId||parent.conversationId!==conversationId)return;
  if(!validWorkspaceDiscoveryKey(key)){
    if(parent.accessVerified)throw Error("本浏览器缺少上一轮资料的访问凭据，请从原记录重新打开。");
    return;
  }
  if(!parent.accessVerified){
    const inventory=await source.verify(conversationId,parentId,key,signal);
    if(!inventory)return;
    if(inventory.runId!==parentId||inventory.conversationId!==conversationId)throw Error("上一轮资料记录与当前会话不符。");
    await source.confirm(parentId).catch(()=>{});
  }
  return {runId:parentId,accessKey:key};
}
