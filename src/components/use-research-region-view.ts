import {useCallback} from "react";
import type {ResearchRegion} from "../domain/research-region";
import {useWorkspace} from "../domain/store";

export function useResearchRegionView() {
  const {state:{chatOpen},flyToResearchRegion,patch}=useWorkspace();
  return useCallback((region:ResearchRegion,messageId:string)=>{
    flyToResearchRegion(region,messageId);
    if(chatOpen&&matchMedia("(max-width: 600px)").matches)patch({chatOpen:true});
  },[chatOpen,flyToResearchRegion,patch]);
}
