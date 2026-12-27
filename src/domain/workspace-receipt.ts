import {validFlightMapReceipt} from "./flight-catalogue";
import type {BrowserWorkspaceReceipt,WorkspaceObservation} from "./turn-context";

export function effectIdentity(value: Record<string,unknown>) {
  return typeof value.effectId==="string" && value.effectId.startsWith("workspace:") &&
    uuid(value.effectId.slice("workspace:".length)) && uuid(value.conversationId) && uuid(value.turnId);
}

export function validBrowserWorkspaceReceipt(value: unknown): value is BrowserWorkspaceReceipt {
  if(!object(value)||!keys(value,["effectId","conversationId","turnId","state","reason","observation","flight"])||!effectIdentity(value))return false;
  const {state,reason,observation,flight}=value;
  if(flight!==undefined&&(!validFlightMapReceipt(flight)||observation!==undefined||
    flight.state==="arrived"&&state!=="applied"||
    flight.state==="superseded"&&state!=="stale"||
    (flight.state==="cancelled"||flight.state==="ground-unavailable"||flight.state==="coverage-unavailable")&&state!=="failed"))return false;
  if(state==="applied")return reason===undefined&&(observation===undefined||validWorkspaceObservation(observation));
  if(observation!==undefined)return false;
  if(state==="declined")return reason===undefined;
  if(state==="stale")return reason===undefined||reason==="workspace-changed";
  return state==="failed"&&(reason===undefined||reason==="publication-unverified"||reason==="unsupported-action"||reason==="local-storage-unavailable");
}

export const uuid = (value: unknown): value is string => typeof value==="string" &&
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
export const described = (value: unknown,max: number): value is string =>
  typeof value==="string" && value.length>0 && value.length<=max && !/[\u0000-\u001f\u007f]/.test(value);
export const identity = (value: unknown): value is string => typeof value==="string" &&
  /^[a-z0-9][a-z0-9:_.-]{0,159}$/i.test(value);
export const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value==="object" && !Array.isArray(value);
export const keys = (value: Record<string, unknown>, expected: string[]) =>
  Object.keys(value).every(key=>expected.includes(key));

export const timestamp=(value:unknown):value is number=>typeof value==="number"&&Number.isSafeInteger(value)&&value>0;
export const revision=(value:unknown)=>typeof value==="string"&&/^[a-f0-9]{64}$/.test(value);
export const presentationState=(value:unknown)=>value==="loading"||value==="rendered"||value==="load-failed";

export function validPresentation(value:unknown) {
  return object(value)&&keys(value,["valueId","publicationRevision","state","observedAt"])&&identity(value.valueId)&&
    revision(value.publicationRevision)&&presentationState(value.state)&&timestamp(value.observedAt);
}

export function validWorkspaceObservation(value:unknown): value is WorkspaceObservation {
  return object(value)&&keys(value,["datasetId","valueId","publicationRevision","state","observedAt"])&&
    identity(value.datasetId)&&identity(value.valueId)&&revision(value.publicationRevision)&&
    (presentationState(value.state)||value.state==="superseded")&&timestamp(value.observedAt);
}
