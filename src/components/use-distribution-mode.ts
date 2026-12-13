import { accountLocal } from "../domain/account-runtime";
import {useSyncExternalStore} from "react";
import {defaultDistributionMode,distributionPreferenceKey,parseDistributionMode,type DistributionMode} from "../domain/distribution-modes";
let memory:DistributionMode|undefined;
function read() {
  try{const raw=accountLocal().getItem(distributionPreferenceKey);return raw===null?undefined:parseDistributionMode(raw);}
  catch{return memory;}
}
function subscribe(update:()=>void) {
  window.addEventListener("storage",update);
  window.addEventListener(distributionPreferenceKey,update);
  return ()=>{window.removeEventListener("storage",update);window.removeEventListener(distributionPreferenceKey,update);};
}
function set(mode:DistributionMode) {
  memory=mode;
  try{accountLocal().setItem(distributionPreferenceKey,mode);}catch{/* Retain the preference for this session. */}
  window.dispatchEvent(new Event(distributionPreferenceKey));
}
export function useDistributionMode(fallback:DistributionMode=defaultDistributionMode) {
  return [useSyncExternalStore(subscribe,read)??fallback,set] as const;
}
