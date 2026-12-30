import {validWindow,type UtcWindow} from "./time-window";
import type {CoverageSelection} from "./coverage-attachment";
import type {AccessAsset} from "./data-access";
import {validSelection} from "./grid-validation";

export type FitRequest={selection:CoverageSelection; coverageRevision:string; utcWindow?:UtcWindow};
export type SpaceFit={
  status:"intersects"|"outside"|"unknown"|"expired"|"unavailable";
  basis:"geometry"|"bounding-box"|"point"|"world"|"approximate"|"unknown";
};
export type TimeFit={
  status:"inside"|"partial"|"outside"|"unknown"|"unspecified";
  basis:"reported-utc"|"reported-years"|"published-years"|"unknown";
  windows:UtcWindow[];
  intersection:UtcWindow[];
  gaps:UtcWindow[];
};
export type AccessFit={cellId:string; coverageRevision:string; space:SpaceFit; time:TimeFit};

/** The item must be the already authorized main entry of the page. A
 * related DOI or a public description cannot unlock a restricted holding. */
export function fitEligible(asset:AccessAsset){
  return asset.profile?.role==="data" && asset.profile.spatial!=="restricted" &&
    Array.isArray(asset.origins) && (
      (asset.origins.includes("paper") && (!asset.holding || asset.holding.access==="public")) ||
      (asset.origins.includes("haina") && asset.holding?.access==="public"));
}

type YearPair=readonly [number,number|null];
type TimeSource={
  reportedYears?:YearPair;
  reportedUtcWindow?:UtcWindow;
  years?:YearPair;
  utcWindow?:UtcWindow;
  publishedYears?:{ranges:readonly (readonly [number,number])[];source:string};
  // Catalogue years include DOI publication dates, never input to this assessment.
  catalogueYears?:YearPair;
  catalogYears?:YearPair;
};

function yearly(range:YearPair):UtcWindow|undefined {
  if(!Array.isArray(range)||range.length!==2)return;
  const [a,b]=range;
  if(!Number.isSafeInteger(a)||b===null||!Number.isSafeInteger(b)||a<1000||b>9999||b<a)return;
  return [Date.UTC(a,0,1),Date.UTC(b+1,0,1)];
}

function declared(source?:TimeSource):Pick<TimeFit,"windows"|"basis">{
  if(!source)return {windows:[],basis:"unknown"};
  const precise=source.reportedUtcWindow??source.utcWindow;
  if(precise!==undefined)return validWindow(precise)
    ? {windows:[[...precise]],basis:"reported-utc"} : {windows:[],basis:"unknown"};
  const published=source.publishedYears;
  if(published && typeof published.source==="string" && published.source.trim() &&
     Array.isArray(published.ranges) && published.ranges.length && published.ranges.length<=1024){
    const values=published.ranges.map(yearly);
    if(!values.every((v):v is UtcWindow=>!!v))return {windows:[],basis:"unknown"};
    const windows:UtcWindow[]=[];
    for(const window of values.sort((a,b)=>a[0]-b[0])){
      const last=windows.at(-1);
      if(last && window[0]<=last[1])last[1]=Math.max(last[1],window[1]);
      else windows.push(window);
    }
    return {windows,basis:"published-years"};
  }
  const pair=source.reportedYears??source.years;
  const bounds=pair && yearly(pair);
  return bounds?{windows:[bounds],basis:"reported-years"}:{windows:[],basis:"unknown"};
}

/** A gap in the declared windows does not establish missing observations.
 * Null end dates, catalogue years and missing metadata do not imply a match. */
export function assessTimeFit(source?:TimeSource|null, requested?:UtcWindow|null):TimeFit{
  const {windows,basis}=declared(source??undefined);
  const intersection:UtcWindow[]=[], gaps:UtcWindow[]=[];
  const value={windows,basis,intersection,gaps};
  if(!requested)return {...value,status:"unspecified"};
  if(!validWindow(requested)||!windows.length)return {...value,status:"unknown"};
  let next=requested[0];
  for(const [start,end] of windows){
    const a=Math.max(start,requested[0]), b=Math.min(end,requested[1]);
    if(a>=b)continue;
    if(next<a)gaps.push([next,a]);
    intersection.push([a,b]);
    next=b;
  }
  if(next<requested[1])gaps.push([next,requested[1]]);
  return {...value,status:!intersection.length?"outside":gaps.length?"partial":"inside"};
}

export function formatTimeFit(fit:TimeFit):string {
  if(!fit.windows.length || fit.status==="unknown")return "观测时段未核验";
  const label=fit.basis==="published-years"?"发布方文件年份":fit.basis==="reported-years"?"报告年份":"登记时段";
  const span=([a,b]:UtcWindow)=>{
    const first=new Date(a).toISOString(), last=new Date(b-1).toISOString();
    const annual=first.endsWith("-01-01T00:00:00.000Z")&&last.endsWith("-12-31T23:59:59.999Z");
    const dayAligned=first.endsWith("T00:00:00.000Z")&&last.endsWith("T23:59:59.999Z");
    if(!dayAligned){
      const moment=(iso:string)=>iso.replace("T"," ").replace(/\.000Z$/,"Z");
      return moment(first)+(a===b-1?"":" 至 "+moment(last));
    }
    const size=annual?4:10;
    return first.slice(0,size)+(first.slice(0,size)===last.slice(0,size)?"":" 至 "+last.slice(0,size));
  };
  const summary=(windows:UtcWindow[])=>windows.slice(0,3).map(span).join("、")+(windows.length>3?" 等":"");
  if(fit.status==="outside")return label+"与要求时段不相交";
  if(fit.status==="partial")return label+"部分重合，未涵盖 "+summary(fit.gaps);
  if(fit.status==="inside")return label+"涵盖要求时段，连续性待核";
  return label+" "+summary(fit.windows)+"，观测待核";
}

export function formatSpaceFit(fit:SpaceFit):string {
  if(fit.status==="expired")return "覆盖版本已变更，需重新核对";
  if(fit.status==="unavailable")return "空间范围暂无法核对";
  if(fit.basis==="world")return "全球登记，选区有效数据待核";
  if(fit.status==="unknown"||fit.basis==="unknown")return "选区覆盖未核验";
  if(fit.basis==="point")return fit.status==="intersects"?"选格含登记点":"选格未命中登记点";
  const label={"bounding-box":"登记外包框",geometry:"登记几何",approximate:"近似范围"}[fit.basis];
  return label+(fit.status==="intersects"?"与选格相交":"与选格不相交");
}

function fields(value:unknown,keys:string[]):value is Record<string,unknown>{
  return !!value&&typeof value==="object"&&!Array.isArray(value)&&Object.keys(value).every(key=>keys.includes(key));
}

export function validFitRequest(v:unknown):v is FitRequest{
  if(!fields(v,["selection","coverageRevision","utcWindow"])||typeof v.coverageRevision!=="string"||
    !/^[0-9a-f]{64}$/.test(v.coverageRevision)||v.utcWindow!==undefined&&!validWindow(v.utcWindow))return false;
  const s=v.selection;
  return fields(s,["id","grid","point"])&&fields(s.grid,["system","n","key","label"])&&
    typeof s.grid.label==="string"&&s.grid.label.length<=64 && validSelection(s)&&
    s.grid.key===(s.grid.system==="h3"?"h":"s")+String(s.grid.n);
}

export function validSpaceFit(v:unknown):v is SpaceFit{
  if(!fields(v,["basis","status"]) || typeof v.status!=="string" || typeof v.basis!=="string")return false;
  if(v.status==="unknown")return v.basis==="unknown"||v.basis==="world";
  if(v.status==="expired"||v.status==="unavailable")return v.basis==="unknown";
  return (v.status==="intersects"||v.status==="outside")&&
    ["geometry","bounding-box","point","approximate"].includes(v.basis);
}
