import {day,validComposerContext,type ComposerContext,type ComposerStudy} from "../src/domain/composer-context";
import {coordinates,dataset,initialSelection,place} from "../src/domain/hourly-selection";
import {hourlyResult} from "../src/domain/hourly-rain";
import reconstruction from "../src/domain/slices/reconstruction.json" with {type:"json"};

function location(site:string) {
  const [,lon,lat]=reconstruction.sites.find(([name])=>name===site)!;
  return {presentDaySite:site,presentLonLat:[lon,lat],source:reconstruction.source,model:reconstruction.model,
    dataset:reconstruction.version,crs:"WGS84",units:"degrees"};
}
function paleo(site:string,ageMa:number) {
  const index=reconstruction.sites.findIndex(([name])=>name===site);
  const point=reconstruction.frames.find(f=>f.age===ageMa)?.points[index];
  return {...location(site),ageMa,reconstructedLonLat:point??null};
}
function grid(cell:number) {
  return {dataset,gridId:cell===-1?"yangtze-99":coordinates(cell),place:place(cell),
    boundsOrCenter:coordinates(cell),spacingDeg:0.25,method:cell===-1?"cosine-latitude weighted mean":"single cell",
    source:"ARCO-ERA5 total_precipitation",day,zone:"Asia/Shanghai"};
}
function rain(cell:number,hour:number,duration:number) {
  const hours=Array.from({length:duration},(_,i)=>hour+i);
  const reading=hourlyResult({...initialSelection,cell,hour,method:"manual",hours});
  return {...grid(cell),startHour:hour,endHourExclusive:hour+duration,totalMm:Number(reading.sum)};
}
function scope(s:ComposerStudy) {
  return {...(s.date?{requestedDate:s.date}:{}),...(s.location?{requestedLocation:s.location}:{}),...(s.cell!==undefined?grid(s.cell):{}),...(s.day?{day:s.day}:{}),
    ...(s.site?location(s.site):{}),...(s.period?{period:s.period,rangeMa:s.rangeMa}:{})};
}

// Resolve every reference against its own source, independently of the live cursor.
export function describeComposerContext(input:ComposerContext) {
  if(!validComposerContext(input))throw Error("无法核对提问中的时空引用。");
  const {browse,study,focus,references}=structuredClone(input);
  const reading=focus && study && ("ageMa" in focus
    ? study.site && paleo(study.site,focus.ageMa)
    : study.cell!==undefined && rain(study.cell,focus.hour,focus.duration));
  return {version:"1.0",browse,study:study?scope(study):null,focus:reading||null,
    references:references.map(ref=>({
      type:ref.type,placement:ref.placement,
      value:ref.type==="paleo"?paleo(ref.site,ref.age):ref.type==="hour"?rain(ref.cell,ref.hour,ref.duration):scope(ref.study),
    }))};
}
