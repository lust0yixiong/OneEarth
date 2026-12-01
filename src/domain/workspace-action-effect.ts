import {readWorkspaceCollectionTarget,workspaceCollectionRevision,type WorkspaceCollectionTarget} from "./workspace-collection-action";
import {validWorkspaceViewAction,validWorkspaceViewContext,type WorkspaceViewAction,type WorkspaceViewContext} from "./workspace-view-context";
import {boundCatalogueMapBatch,cataloguePresentationTarget,catalogueSourceOwner,readCataloguePresentationWrite,type CataloguePresentationTarget,type CataloguePresentationWrite} from "./catalogue-presentation";
import {validFlightMapReceipt,type FlightMapReceipt} from "./flight-catalogue";
import {validWorkspacePublishedLayerAction,workspaceObservationTarget} from "./workspace-published-layer";
import {samePublishedRaster,type PublishedRasterTarget} from "./published-raster-observation";
import type {Camera,DiscoveryResponse} from "./types";
import {workspaceIdPattern} from "./workspace-research-state";

export const workspacePageHeader="X-OneEarth-Workspace-Page";
export const workspacePageTokenPattern=/^[a-f0-9]{64}$/u;
export const workspaceEffectReceiptPath=(conversationId:string,actionId:string,effectId:string)=>
  "/api/workspaces/"+encodeURIComponent(conversationId)+"/actions/"+encodeURIComponent(actionId)+"/effects/"+encodeURIComponent(effectId)+"/receipt";
export type WorkspaceCatalogueApplicationWrite={state:"applied"|"not-applied";observedAt:number;targetRevision:string};
export type WorkspaceCatalogueApplication=WorkspaceCatalogueApplicationWrite&{operationId:string;stepId:string;sourceRunId:string;sourceTurnId:string;batchId:string;coverageRevision:string;items:{datasetId:string;version:string}[]};
export function readWorkspaceCatalogueApplicationWrite(value:unknown):WorkspaceCatalogueApplicationWrite|undefined{
  if(!object(value)||Object.keys(value).some(key=>!["state","observedAt","targetRevision"].includes(key))||
    value.state!=="applied"&&value.state!=="not-applied"||typeof value.observedAt!=="number"||!Number.isSafeInteger(value.observedAt)||value.observedAt<=0||
    typeof value.targetRevision!=="string"||!/^[a-f0-9]{64}$/.test(value.targetRevision))return;
  return {state:value.state,observedAt:value.observedAt,targetRevision:value.targetRevision};
}
export function readWorkspaceCatalogueApplication(value:unknown):WorkspaceCatalogueApplication|undefined{
  if(!object(value))return;
  const fact=readWorkspaceCatalogueApplicationWrite({state:value.state,observedAt:value.observedAt,targetRevision:value.targetRevision});
  if(!fact||![value.operationId,value.stepId,value.sourceRunId,value.sourceTurnId,value.batchId].every(id)||typeof value.coverageRevision!=="string"||!/^[a-f0-9]{64}$/.test(value.coverageRevision)||!Array.isArray(value.items)||!value.items.length||value.items.length>20)return;
  const seen=new Set<string>();
  for(const item of value.items){if(!object(item)||typeof item.datasetId!=="string"||!/^haina:[1-9][0-9]*$/.test(item.datasetId)||seen.has(item.datasetId)||typeof item.version!=="string"||!item.version.trim()||item.version.length>240)return;seen.add(item.datasetId);}
  return {...fact,operationId:value.operationId as string,stepId:value.stepId as string,sourceRunId:value.sourceRunId as string,sourceTurnId:value.sourceTurnId as string,batchId:value.batchId as string,coverageRevision:value.coverageRevision,items:value.items as WorkspaceCatalogueApplication["items"]};
}
export type CatalogueResultingView={version:1;targetRevision:string;observedAt:number;view:WorkspaceViewContext};
export function readCatalogueResultingView(value:unknown):CatalogueResultingView|undefined{
  if(!object(value)||Object.keys(value).some(key=>!["version","targetRevision","observedAt","view"].includes(key))||value.version!==1||
    typeof value.targetRevision!=="string"||!/^[a-f0-9]{64}$/.test(value.targetRevision)||typeof value.observedAt!=="number"||
    !Number.isSafeInteger(value.observedAt)||value.observedAt<=0||!validWorkspaceViewContext(value.view))return;
  return {version:1,targetRevision:value.targetRevision,observedAt:value.observedAt,view:value.view};
}
export type WorkspaceControlCommand={
  kind:"workspace-control";action:WorkspaceViewAction;expectedView:WorkspaceViewContext;targetRevision:string;
};
export type WorkspaceControlRendering=PublishedRasterTarget&{state:"rendered"|"load-failed"|"superseded"|"unconfirmed";observedAt:number};
export type WorkspaceControlApplication=WorkspaceCatalogueApplicationWrite&{kind:"workspace-control";operationId:string;stepId:string};
export type WorkspaceControlReceipt={
  kind:"workspace-control";state:"applied"|"not-applied";observedAt:number;targetRevision:string;rendering?:WorkspaceControlRendering;
};
export function readWorkspaceControlApplication(value:unknown):WorkspaceControlApplication|undefined{
  if(!object(value)||value.kind!=="workspace-control"||!id(value.operationId)||!id(value.stepId))return;
  const fact=readWorkspaceCatalogueApplicationWrite({state:value.state,observedAt:value.observedAt,targetRevision:value.targetRevision});
  if(fact)return {...fact,kind:value.kind,operationId:value.operationId,stepId:value.stepId};
}
export function workspaceControlReceiptMatches(command:WorkspaceControlCommand,receipt:WorkspaceControlReceipt){
  const raster=workspaceObservationTarget({workspaceAction:command.action});
  return receipt.targetRevision===command.targetRevision&&
    (receipt.state==="not-applied"?!receipt.rendering:raster?samePublishedRaster(receipt.rendering,raster):!receipt.rendering);
}
export type WorkspaceCollectionCommand={kind:"workspace-collection";target:WorkspaceCollectionTarget;expectedView:WorkspaceViewContext;targetRevision:string};
export type WorkspaceCollectionReceipt={kind:"workspace-collection";state:"applied"|"not-applied";observedAt:number;targetRevision:string;
 saved?:{listId:string;count:number;itemsRevision:string}};
export function workspaceCollectionReceiptMatches(command:WorkspaceCollectionCommand,receipt:WorkspaceCollectionReceipt,operationId:string){
 if(receipt.targetRevision!==command.targetRevision)return false;
 if(receipt.state!=="applied"||!command.target.kind.startsWith("save-"))return !receipt.saved;
 return receipt.saved?.listId===operationId&&receipt.saved.count===command.target.items.length&&receipt.saved.itemsRevision===workspaceCollectionRevision(command.target.items);
}
export type WorkspaceEffectCommand=WorkspaceCollectionCommand|WorkspaceControlCommand|{kind:"flight";camera:Camera;placeLabel:string;expectedView?:WorkspaceViewContext;targetRevision?:string}|
  {kind:"catalogue-presentation";target:CataloguePresentationTarget;result:DiscoveryResponse;targetRevision?:string;expectedView?:WorkspaceViewContext};
export type WorkspaceEffectReceipt=WorkspaceCollectionReceipt|WorkspaceControlReceipt|{kind:"flight";flight:FlightMapReceipt;resultingView?:CatalogueResultingView}|
  {kind:"catalogue-presentation";presentation:CataloguePresentationWrite;application?:{state:"applied"|"not-applied"};resultingView?:CatalogueResultingView};
export type WorkspaceActionEffect={
  version:1;conversationId:string;runId:string;turnId:string;actionId:string;effectId:string;runtimeAction?:true;
  operationId?:string;stepId?:string;stepOrder?:number;
  kind:WorkspaceEffectCommand["kind"];controlApplication?:WorkspaceControlApplication;status:"waiting"|"received"|"expired"|"cancelled";expiresAt:number;
  command?:WorkspaceEffectCommand;receipt?:WorkspaceEffectReceipt;receiptLate?:boolean;application?:WorkspaceCatalogueApplication;
};

const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
const id=(value:unknown):value is string=>typeof value==="string"&&workspaceIdPattern.test(value);
export function readWorkspaceEffectReceipt(value:unknown):WorkspaceEffectReceipt|undefined{
  if(!object(value))return;
  if(value.kind==="workspace-collection"){
    if(Object.keys(value).some(key=>!["kind","state","observedAt","targetRevision","saved"].includes(key)))return;
    const base=readWorkspaceCatalogueApplicationWrite({state:value.state,observedAt:value.observedAt,targetRevision:value.targetRevision});
    if(!base)return;
    const saved=value.saved;
    if(saved!==undefined&&(!object(saved)||Object.keys(saved).length!==3||!id(saved.listId)||typeof saved.count!=="number"||
      !Number.isSafeInteger(saved.count)||saved.count<1||typeof saved.itemsRevision!=="string"||!/^[a-f0-9]{64}$/.test(saved.itemsRevision)))return;
    return {kind:value.kind,...base,...(saved?{saved:saved as WorkspaceCollectionReceipt["saved"]}:{})};
  }
  if(value.kind==="workspace-control"){
    if(Object.keys(value).some(key=>!["kind","state","observedAt","targetRevision","rendering"].includes(key)))return;
    const base=readWorkspaceCatalogueApplicationWrite({state:value.state,observedAt:value.observedAt,targetRevision:value.targetRevision});
    if(!base)return;
    const rendering=value.rendering;
    if(rendering!==undefined&&(!object(rendering)||Object.keys(rendering).some(key=>!["datasetId","valueId","publicationRevision","state","observedAt"].includes(key))||
      !validWorkspacePublishedLayerAction({kind:"open-published-layer",datasetId:rendering.datasetId,valueId:rendering.valueId,publicationRevision:rendering.publicationRevision})||
      (rendering.state!=="rendered"&&rendering.state!=="load-failed"&&rendering.state!=="superseded"&&rendering.state!=="unconfirmed")||
      typeof rendering.observedAt!=="number"||!Number.isSafeInteger(rendering.observedAt)||rendering.observedAt<=0))return;
    return {kind:value.kind,...base,...(rendering?{rendering:rendering as WorkspaceControlRendering}:{})};
  }
  if(Object.keys(value).some(key=>!["kind","flight","presentation","application","resultingView"].includes(key)))return;
  if(value.kind==="flight"&&value.presentation===undefined&&value.application===undefined&&validFlightMapReceipt(value.flight)){
    const resultingView=readCatalogueResultingView(value.resultingView);
    if(value.resultingView!==undefined&&!resultingView)return;
    return {kind:value.kind,flight:value.flight,...(resultingView?{resultingView}:{})};
  }
  if(value.kind==="catalogue-presentation"&&value.flight===undefined){
    const presentation=readCataloguePresentationWrite(value.presentation);
    const application=value.application;
    if(application!==undefined&&(!object(application)||Object.keys(application).length!==1||
      application.state!=="applied"&&application.state!=="not-applied"))return;
    const resultingView=readCatalogueResultingView(value.resultingView);
    if(value.resultingView!==undefined&&!resultingView)return;
    if(presentation)return {kind:value.kind,presentation,...(application?{application:application as {state:"applied"|"not-applied"}}:{}),...(resultingView?{resultingView}:{})};
  }
}
export function readWorkspaceActionEffect(value:unknown,runId:string):WorkspaceActionEffect|undefined{
  if(!object(value)||!id(runId)||value.version!==1||value.runId!==runId||
    !id(value.conversationId)||!id(value.turnId)||!id(value.effectId)||typeof value.expiresAt!=="number"||
    !Number.isSafeInteger(value.expiresAt)||value.expiresAt<=0||
    value.status!=="waiting"&&value.status!=="received"&&value.status!=="expired"&&value.status!=="cancelled"||
    value.kind!=="flight"&&value.kind!=="catalogue-presentation"&&value.kind!=="workspace-control"&&value.kind!=="workspace-collection")return;
  const {conversationId,turnId,actionId,effectId,kind,status,expiresAt}=value;
  const {operationId,stepId,stepOrder}=value;
  const operation=operationId!==undefined||stepId!==undefined||stepOrder!==undefined;
  if(operation
    ? !id(operationId)||operationId!==actionId||!id(stepId)||stepId!==effectId||
      typeof stepOrder!=="number"||!Number.isSafeInteger(stepOrder)||stepOrder<1
    : actionId!==runId) return;
  if(value.receiptLate!==undefined&&typeof value.receiptLate!=="boolean")return;
  if(!id(actionId)||value.runtimeAction!==undefined&&value.runtimeAction!==true)return;
  const receipt=readWorkspaceEffectReceipt(value.receipt);
  if(value.receipt!==undefined&&receipt?.kind!==kind||receipt?.kind==="catalogue-presentation"&&
    (receipt.presentation.conversationId!==conversationId||receipt.presentation.turnId!==turnId))return;
  let command:WorkspaceEffectCommand|undefined;
  if(value.command!==undefined){
    if(status!=="waiting"||!object(value.command)||value.command.kind!==kind)return;
    if(kind==="workspace-collection"){
      const target=readWorkspaceCollectionTarget(value.command.target);
      const {expectedView,targetRevision}=value.command;
      if(!target||!validWorkspaceViewContext(expectedView)||typeof targetRevision!=="string"||!/^[a-f0-9]{64}$/.test(targetRevision))return;
      command={kind,target,expectedView,targetRevision};
    }else if(kind==="workspace-control"){
      const {action,expectedView,targetRevision}=value.command;
      if(!validWorkspaceViewAction(action)||!validWorkspaceViewContext(expectedView)||typeof targetRevision!=="string"||!/^[a-f0-9]{64}$/.test(targetRevision))return;
      command={kind,action,expectedView,targetRevision};
    }else if(kind==="flight"){
      const {camera,placeLabel}=value.command;
      if(!object(camera)||!Array.isArray(camera.center)||camera.center.length!==2||!camera.center.every(Number.isFinite)||
        Math.abs(camera.center[0])>180||Math.abs(camera.center[1])>90||typeof camera.zoom!=="number"||
        !Number.isFinite(camera.zoom)||typeof camera.reason!=="string"||typeof placeLabel!=="string"||!placeLabel.trim())return;
      const expectedView=value.command.expectedView;
      if(expectedView!==undefined&&!validWorkspaceViewContext(expectedView))return;
      const targetRevision=value.command.targetRevision;
      if(targetRevision!==undefined&&(typeof targetRevision!=="string"||!/^[a-f0-9]{64}$/.test(targetRevision)))return;
      command={kind,camera:camera as unknown as Camera,placeLabel,...(expectedView?{expectedView:expectedView as WorkspaceViewContext}:{}),...(targetRevision?{targetRevision:targetRevision as string}:{})};
    }else{
      const {result,target}=value.command;
      if(!object(result)||typeof result.message!=="string"||!object(target))return;
      const parsed=result as unknown as DiscoveryResponse,owner={runId,conversationId,turnId};
      const source={runId:typeof target.sourceRunId==="string"?target.sourceRunId:runId,conversationId,turnId:typeof target.sourceTurnId==="string"?target.sourceTurnId:turnId};
      if(!id(source.runId)||!id(source.turnId))return;
      const canonical=cataloguePresentationTarget(parsed,owner,source);
      if(!canonical||!boundCatalogueMapBatch(parsed,catalogueSourceOwner(canonical))||target.runId!==runId||target.conversationId!==conversationId||
        target.turnId!==turnId||target.batchId!==canonical.batchId||target.coverageRevision!==canonical.coverageRevision||
        !Array.isArray(target.items)||target.items.length!==canonical.items.length||target.items.some((item,i)=>
          !object(item)||item.datasetId!==canonical.items[i].datasetId||item.version!==canonical.items[i].version))return;
      const targetRevision=value.command.targetRevision;
      if(targetRevision!==undefined&&(typeof targetRevision!=="string"||!/^[a-f0-9]{64}$/.test(targetRevision)))return;
      const expectedView=value.command.expectedView;
      if(expectedView!==undefined&&!validWorkspaceViewContext(expectedView))return;
      command={kind,target:canonical,result:parsed,...(targetRevision?{targetRevision:targetRevision as string}:{}),...(expectedView?{expectedView:expectedView as WorkspaceViewContext}:{})};
    }
  }
  const application=readWorkspaceCatalogueApplication(value.application);
  if(value.application!==undefined&&(!application||application.operationId!==operationId||application.stepId!==stepId))return;
  const controlApplication=readWorkspaceControlApplication(value.controlApplication);
  if(value.controlApplication!==undefined&&(!controlApplication||kind!=="workspace-control"||controlApplication.operationId!==operationId||controlApplication.stepId!==stepId))return;
  return {version:1,conversationId,runId,turnId,actionId,effectId,kind,status,expiresAt,...(value.runtimeAction===true?{runtimeAction:true as const}:{}),
    ...(application?{application:application as WorkspaceCatalogueApplication}:{}),...(controlApplication?{controlApplication}:{}),
    ...(operation?{operationId:operationId as string,stepId:stepId as string,stepOrder:stepOrder as number}:{}),
    ...(command?{command}:{}),...(receipt?{receipt,...(value.receiptLate!==undefined?{receiptLate:value.receiptLate as boolean}:{})}:{})};
}

export function mergeWorkspaceActionEffects(previous:WorkspaceActionEffect[]|undefined,incoming:WorkspaceActionEffect[]|undefined){
  if(!incoming?.length)return previous;
  const saved=new Map((previous??[]).map(effect=>[(effect.operationId??effect.actionId)+":"+(effect.stepId??effect.effectId),effect]));
  let changed=false;
  for(const effect of incoming){
    const key=(effect.operationId??effect.actionId)+":"+(effect.stepId??effect.effectId),prior=saved.get(key);
    if(prior&&(prior.conversationId!==effect.conversationId||prior.runId!==effect.runId||prior.turnId!==effect.turnId||
      prior.kind!==effect.kind||prior.status!=="waiting"&&prior.status!==effect.status))continue;
    if(prior?.receipt&&JSON.stringify(prior.receipt)!==JSON.stringify(effect.receipt))continue;
    const {command:_command,...current}=effect;
    const fact={...current,...(!current.application&&prior?.application?{application:prior.application}:{}),
      ...(!current.controlApplication&&prior?.controlApplication?{controlApplication:prior.controlApplication}:{})};
    if(!prior||JSON.stringify(prior)!==JSON.stringify(fact)){saved.set(key,fact);changed=true;}
  }
  return changed?[...saved.values()]:previous;
}
