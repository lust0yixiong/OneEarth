import {useCallback,useReducer} from "react";
import {emptyHourlyTask,hourlyTask} from "../domain/hourly-task";
import {clock,place,dataset,type HourlySelection} from "../domain/hourly-selection";
import {useResultPlayback} from "./useResultPlayback";

export function useHourlyTask(activeSlot:string|null=""){
  const [state,dispatch]=useReducer(hourlyTask,emptyHourlyTask);
  const setHourly=useCallback((selection:HourlySelection|null)=>dispatch({type:"set",selection}),[]);
  const chooseLocation=useCallback((id:string)=>{
    if(/^(?:-1|0|[1-9]\d*)$/.test(id))dispatch({type:"choose",location:Number(id)});
  },[]);
  const hourly=state.selection;
  const resultControls=useResultPlayback(state,dispatch,{id:dataset,chooseLocation,title:"逐时降水",
    time:hourly?clock(hourly.hour):"",location:hourly?place(hourly.cell):""},activeSlot);
  return {hourly,setHourly,resultControls};
}
