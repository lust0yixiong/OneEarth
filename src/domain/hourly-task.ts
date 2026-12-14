import {day} from "./composer-context";
import {changeMethod,validHourlySelection,coordinates,shanghai,type HourlySelection} from "./hourly-selection";
import {frames} from "./hourly-rain";
import {resultReducer,emptyResult,type ResultTask} from "./result-task";

export const hourlyAxis={
  title:"逐时降水 · 北京时间",unit:"小时",count:frames.length,
  dayLabel:Number(day.slice(5,7))+" 月 "+Number(day.slice(8))+" 日",
  spatialHint:"匹配 0.25° 格点或长三角 99 格点加权均值",
  describe:(date:string,hour:number,duration:number)=>"ERA5 · "+(date===day?
    hour+":00–"+(hour+duration)+":00 · 地表降水，仅覆盖切片区域":"该日期暂无数据")
};
export const hourlyPlaces=new Map([["长三角框选区",-1],["上海",shanghai]]);
export const emptyHourlyTask:ResultTask<HourlySelection>=emptyResult;
export const hourlyTask=resultReducer<HourlySelection,number>({
  advance:s=>({...s,hour:(s.hour+1)%frames.length}),
  move(s,cell){
    if(!validHourlySelection({...s,cell}))return;
    if(cell===s.cell || s.method!=="manual" || !s.hours.length)return {value:{...s,cell}};
    const count=s.hours.length;
    const target=cell===-1?"框选区":cell===shanghai?"上海附近":coordinates(cell);
    return {label:"换到"+target+"后，怎么算？",options:[
      {id:"keep",label:"沿用这 "+count+" 个时段",value:{...s,cell}},
      {id:"rank",label:"重新取前 "+count,value:{...changeMethod(s,"top"),cell,count}}
    ]};
  }
});
