import marine from "../src/data/evidence/marine-areas.json";
export const windows:[string[],[number,number,number,number]][]=[
  [["川西","四川西部","western Sichuan","west Sichuan"],[97.3,27,104.5,34.4]],
  [["大兴安岭","大兴安岭山脉","Greater Khingan","Greater Khingan Range","Daxing'anling"],[119,43,127,53.6]],
  [["西北太平洋","Northwest Pacific","Northwestern Pacific"],[120,0,180,60]],
  [["长白山","Changbai Mountain","Changbai Mountains","Changbaishan"],[127,41,129.5,43.5]],
  [["青藏高原东北缘","东北青藏高原","northeastern Tibetan Plateau","northeast Tibetan Plateau"],[96,33,106,39.5]],
];
export function mentionedResearchArea(question:string):string|undefined {
  const normalized=question.normalize("NFKC").toLowerCase();
  const exact=(alias:string)=>{
    const text=alias.toLowerCase();
    const start=normalized.indexOf(text);
    if(start===-1)return false;
    return !/^[a-z]/.test(text)||!/[a-z]/.test(normalized[start-1]??"")&&!/[a-z]/.test(normalized[start+text.length]??"");
  };
  const aliasesByArea=[
    ...windows.map(([aliases])=>aliases),
    ["全球","全世界","global","worldwide"],
    ...marine.map(area=>[area.name]),
  ];
  const found=aliasesByArea.flatMap(aliases=>aliases.filter(exact).sort((a,b)=>b.length-a.length).slice(0,1));
  const distinct=found.filter(name=>!found.some(other=>other!==name&&other.toLowerCase().includes(name.toLowerCase())));
  return distinct.length===1?distinct[0]:undefined;
}

export function researchAreaInQuestion(question:string,proposed:string|undefined):string|undefined{
  const mentioned=mentionedResearchArea(question);
  const match=proposed?question.toLowerCase().indexOf(proposed.toLowerCase()):-1;
  if(!proposed||match<0||mentioned&&!proposed.includes(mentioned))return mentioned;
  const remainder=question.slice(match+proposed.length);
  if(/^[a-z]/i.test(proposed)&&(/[a-z]/i.test(question[match-1]??"")||/^[a-z]/i.test(remainder)))return mentioned;
  const suffix=remainder.match(/^(?:特别行政区|自治区|地区|流域|海峡|海湾|沿岸|[东南西北中]{1,2}部|省|市|城|县|州|岛|\s+(?:City|County|State|Province|District|Basin|Bay|Strait)\b)/iu)?.[0];
  return question.slice(match,match+proposed.length)+(suffix??"");
}
