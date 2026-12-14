import reconstruction from "./slices/reconstruction.json" with {type:"json"};

export const day="2024-09-16";
export const periods:Record<string,[number,number]>={
  "地球全史":[4567,0],"显生宙":[538.8,0],"中生代":[251.902,66],"侏罗纪":[201.4,143.1],
  "白垩纪":[143.1,66],"早白垩世":[143.1,100.5],"晚白垩世":[100.5,66],"新生代":[66,0],
};

export type ComposerStudy = {
  location?:string;
  date?:string;
  site?:string;
  period?:string;
  rangeMa?:[number,number];
  cell?:number;
  day?:string;
};
export type ComposerReference = (
  | {type:"paleo";site:string;age:number}
  | {type:"hour";cell:number;hour:number;duration:number}
  | {type:"study";study:ComposerStudy}
) & {placement:"rack"|"inline"};

export type ComposerContext = {
  browse:{axis:"geo"|"calendar";policy:"auto"|"geo"|"calendar";window:string;cursor:number|string};
  study?:ComposerStudy;
  focus?:{ageMa:number}|{hour:number;duration:number};
  references:ComposerReference[];
};

const fields=(v:unknown,...allowed:string[]):v is Record<string,unknown> =>
  typeof v==="object" && v!==null && !Array.isArray(v) && Object.keys(v).every(k=>allowed.includes(k));
const site=(v:unknown)=>reconstruction.sites.some(([name])=>name===v);
const cell=(v:unknown)=>typeof v==="number" && Number.isInteger(v) && v>=-1 && v<49*45;
const age=(v:unknown)=>typeof v==="number" && v>=0 && v<=4567;
const date=(v:unknown)=>typeof v==="string" && /^\d{4}-\d\d-\d\d$/.test(v) &&
  Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v;
function interval({hour,duration}:Record<string,unknown>) {
  return typeof hour==="number" && Number.isInteger(hour) && hour>=0 &&
    typeof duration==="number" && Number.isInteger(duration) && duration>=1 && hour+duration<=24;
}
export function validLocation(value:unknown):value is string {
  if(typeof value!=="string" || !value || value.length>100 || value!==value.trim() || /[\u0000-\u001f]/.test(value))return false;
  const point=value.match(/^(-?\d+(?:\.\d+)?)\s*[,， ]\s*(-?\d+(?:\.\d+)?)$/);
  return point ? Math.abs(+point[1])<=180 && Math.abs(+point[2])<=90 : /\p{L}/u.test(value);
}
function validStudy(v:unknown,axis?:unknown):v is ComposerStudy {
  if(!fields(v,"site","period","rangeMa","cell","day","date","location"))return false;
  if(v.location!==undefined || v.date!==undefined)
    return axis!=="geo" && fields(v,"date","location") && (v.location===undefined || validLocation(v.location)) &&
      (v.date===undefined || date(v.date));
  if(v.cell!==undefined || v.day!==undefined)
    return axis!=="geo" && fields(v,"cell","day") && (v.cell===undefined || cell(v.cell)) &&
      (v.day===undefined || v.day===day);
  if(axis==="calendar" || (v.site!==undefined && !site(v.site)))return false;
  if(v.period===undefined)return v.site!==undefined && v.rangeMa===undefined;
  if(typeof v.period!=="string" || !Object.hasOwn(periods,v.period))return false;
  const [start,end]=periods[v.period];
  return Array.isArray(v.rangeMa) && v.rangeMa.length===2 && v.rangeMa[0]===start && v.rangeMa[1]===end;
}
function validReference(v:unknown) {
  if(!fields(v,"type","placement","site","age","cell","hour","duration","study") ||
     (v.placement!=="inline" && v.placement!=="rack"))return false;
  switch(v.type){
    case "study":return fields(v,"type","placement","study") && validStudy(v.study);
    case "paleo":return fields(v,"type","placement","site","age") && site(v.site) &&
      reconstruction.frames.some(f=>f.age===v.age);
    case "hour":return fields(v,"type","placement","cell","hour","duration") && cell(v.cell) && interval(v);
    default:return false;
  }
}

export function validComposerContext(v:unknown):v is ComposerContext {
  if(!fields(v,"browse","study","focus","references") || !Array.isArray(v.references) ||
    v.references.length>24 || !v.references.every(validReference))return false;
  const {browse,study,focus}=v;
  if(!fields(browse,"axis","policy","window","cursor"))return false;
  const {axis,policy,window,cursor}=browse;
  if(policy!=="auto" && policy!==axis || study!==undefined && !validStudy(study,axis))return false;
  if(axis==="geo")return typeof window==="string" && Object.hasOwn(periods,window) && age(cursor) &&
    (focus===undefined || fields(focus,"ageMa") && focus.ageMa===cursor);
  if(axis==="calendar" && study && (study.location!==undefined || study.date!==undefined))
    return focus===undefined && cursor===window && (date(cursor) || cursor==="" && !study.date);
  return axis==="calendar" && cursor===window && (date(cursor) || cursor==="" && !study && v.references.some(r=>r.type==="study" && r.study.location)) &&
    (focus===undefined || cursor===day && fields(focus,"hour","duration") && interval(focus));
}
