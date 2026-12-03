import {assertModelContextSafe} from "./model-context-safety";

export type ResearchSummary={
  goal:string;
  constraints:string[];
  findings:string[];
  openQuestions:string[];
};

export type ResearchMemory={
  sourceRunId:string;
  sourceTurnId:string;
  summary:ResearchSummary;
};

const fields=["goal","constraints","findings","openQuestions"];
const maximumTextBytes=500;
const maximumItems=6;
const maximumSummaryBytes=3600;

function readNote(value:unknown){
  if(typeof value!=="string"||Buffer.byteLength(value,"utf8")>maximumTextBytes||
     /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value))return;
  const note=value.trim();
  if(note)return note;
}

function readNotes(value:unknown){
  if(!Array.isArray(value)||value.length>maximumItems)return;
  const notes=Array.from(value,readNote);
  return notes.every((note):note is string=>note!==undefined)?notes:undefined;
}

export function readResearchSummary(value:unknown):ResearchSummary|undefined{
  if(!value||typeof value!=="object"||Array.isArray(value))return;
  const keys=Object.keys(value);
  if(keys.length!==fields.length||keys.some(key=>!fields.includes(key)))return;
  const raw=value as Record<string,unknown>;
  const goal=readNote(raw.goal),constraints=readNotes(raw.constraints),findings=readNotes(raw.findings),openQuestions=readNotes(raw.openQuestions);
  if(!goal||!constraints||!findings||!openQuestions)return;
  const summary={goal,constraints,findings,openQuestions};
  const serialized=JSON.stringify(summary);
  if(Buffer.byteLength(serialized,"utf8")>maximumSummaryBytes)return;
  try{assertModelContextSafe(serialized);}
  catch{return;}
  return summary;
}
