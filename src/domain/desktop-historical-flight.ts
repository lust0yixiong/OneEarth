/** A small, attributed reading of the 2026-12-12 prototype coverage facts. */
export const historyDate="2026-12-12";
export const coverageMeaning="H3 覆盖格中心，非测站坐标";
export type HistoryId="envidat"|"soil"|"ellice"|"arctic"|"acclip-rq1"|"acclip-rq3"|"tccon-rq2"|"ameriflux-rq3"|"fluxnet-rq2";
export type HistoryRouteKind="shared"|"related"|"topic";
export const historyCells={
  laret:{cell:"821f8ffffffffff",label:"瑞士 Laret 关联覆盖格"},
  sodankyla:{cell:"8208cffffffffff",label:"芬兰 Sodankylä 关联覆盖格"},
  anmyeon:{cell:"8230e7fffffffff",label:"安眠岛关联覆盖格"},
  pohang:{cell:"8230effffffffff",label:"浦项关联覆盖格"},
  pengjia:{cell:"824ba7fffffffff",label:"彭佳屿关联覆盖格"},
  tsukuba:{cell:"822f5ffffffffff",label:"日本筑波关联覆盖格"},
  saga:{cell:"8230dffffffffff",label:"日本佐贺关联覆盖格"},
  soilEast:{cell:"8204c7fffffffff",label:"东北西伯利亚覆盖格"},
  soilCentre:{cell:"820a4ffffffffff",label:"泰梅尔方向覆盖格"},
  soilWest:{cell:"820b57fffffffff",label:"西西伯利亚方向覆盖格"},
  elliceWest:{cell:"827f2ffffffffff",label:"埃利斯海盆西侧覆盖格"},
  elliceEast:{cell:"829acffffffffff",label:"埃利斯海盆东侧覆盖格"},
  arcticWest:{cell:"820397fffffffff",label:"楚科奇边缘地带西侧覆盖格"},
  arcticEast:{cell:"820467fffffffff",label:"楚科奇边缘地带另一覆盖格"},
  santarem:{cell:"828a9ffffffffff",label:"Santarem 关联覆盖格"},
  brooks:{cell:"82262ffffffffff",label:"Brooks Field 关联覆盖格"},
  fermi:{cell:"822667fffffffff",label:"Fermi 关联覆盖格"},
  olentangy:{cell:"822a97fffffffff",label:"Olentangy River 关联覆盖格"},
  morgan:{cell:"82266ffffffffff",label:"Morgan Monroe 关联覆盖格"},
  ohio:{cell:"822a97fffffffff",label:"Oak Openings 关联覆盖格"},
  michigan:{cell:"82276ffffffffff",label:"Michigan Biological Station 关联覆盖格"},
  willow:{cell:"822757fffffffff",label:"Willow Creek 关联覆盖格"},
} as const;
type Node=keyof typeof historyCells;
export interface HistoryRoute {kind:HistoryRouteKind;from:Node;to:Node;caseId:HistoryId}
type Entry={title:string;doi:string;usage?:string};
const sondes:readonly Entry[]=[
  {title:"ACCLIP 安眠岛臭氧探空，2.0 版",doi:"10.26023/39y4-9rab-5a0k",usage:"D6A"},
  {title:"ACCLIP 浦项臭氧探空，1.0 版",doi:"10.26023/12py-na9v-z903",usage:"D6B"},
  {title:"ACCLIP 彭佳屿臭氧探空，1.0 版",doi:"10.26023/gh72-h4h2-rn13",usage:"D6C"},
];
interface HistoryCase {
  key:string; paper:string;
  title:string;description:string;total:number;located:number;nodes:readonly Node[];
  entries:readonly Entry[];source:{label:string;href:string};
}
const acclipSource={label:"ACCLIP 论文 · 10.1029/2024JD042771",href:"https://doi.org/10.1029/2024JD042771"};
const acclipNodes=["anmyeon","pohang","pengjia"] as const;
export const historicalCases:Record<HistoryId,HistoryCase>={
  envidat:{
    key:"doi:10.16904/envidat.220",paper:"10.16904/envidat.220",
    title:"一份冠层结构资料，覆盖瑞士和芬兰两地",
    description:"两格关联同一份冠层结构观测资料，可用于辐射与积雪建模。",
    total:1,located:1,nodes:["laret","sodankyla"],
    entries:[{title:"瑞士与芬兰的森林冠层结构观测",doi:"10.16904/envidat.220"}],
    source:{label:"EnviDat · 10.16904/envidat.220",href:"https://www.envidat.ch/metadata/chm-hp-4rtm"},
  },
  soil:{
    key:"doi:10.26022/ieda/112204",paper:"10.26022/ieda/112204",
    title:"一份冻土土壤资料，跨西伯利亚多个覆盖格",
    description:"该快照把同一木质素和碳水化合物资料关联到三个不同覆盖格。",
    total:1,located:1,nodes:["soilWest","soilCentre","soilEast"],
    entries:[{title:"冻土土壤的木质素与碳水化合物含量",doi:"10.26022/ieda/112204"}],
    source:{label:"IEDA · 10.26022/ieda/112204",href:"https://doi.org/10.26022/ieda/112204"},
  },
  ellice:{
    key:"doi:10.26022/ieda/112902",paper:"10.26022/ieda/112902",
    title:"一份岩石化学资料，跨埃利斯海盆覆盖格",
    description:"两端为同一 DOI 在历史快照中的覆盖格，从该资料的多个格中选取。",
    total:1,located:1,nodes:["elliceWest","elliceEast"],
    entries:[{title:"埃利斯海盆岩石主量和微量元素数据",doi:"10.26022/ieda/112902"}],
    source:{label:"IEDA · 10.26022/ieda/112902",href:"https://doi.org/10.26022/ieda/112902"},
  },
  arctic:{
    key:"doi:10.1594/ieda/100555",paper:"10.1594/ieda/100555",
    title:"同一北冰洋火山岩资料在两格的记录",
    description:"快照把同一火山岩地球化学和定年数据关联到多个覆盖格，这里展示其中两格。",
    total:1,located:1,nodes:["arcticWest","arcticEast"],
    entries:[{title:"北冰洋板内熔岩的地球化学和定年数据",doi:"10.1594/ieda/100555"}],
    source:{label:"IEDA · 10.1594/ieda/100555",href:"https://doi.org/10.1594/ieda/100555"},
  },
  "acclip-rq1":{
    key:"6e87e949-a801-4bc6-af3b-6667e9728a71|RQ1",paper:"6e87e949-a801-4bc6-af3b-6667e9728a71",
    title:"东亚上空的臭氧和一氧化碳如何分布？",
    description:"ACCLIP RQ1 · 2022 年观测背景。快照把三份探空资料各关联至一个覆盖格，下面只列这三份可定位资料。",
    total:9,located:3,nodes:acclipNodes,entries:sondes,source:acclipSource,
  },
  "acclip-rq3":{
    key:"6e87e949-a801-4bc6-af3b-6667e9728a71|RQ3",paper:"6e87e949-a801-4bc6-af3b-6667e9728a71",
    title:"2022 年 7 月 31 日与 8 月 6 日，东亚低层臭氧和一氧化碳有何不同？",
    description:"ACCLIP RQ3 · 两天的区域比较。快照将三份独立探空资料分别关联至下列覆盖格。",
    total:6,located:3,nodes:acclipNodes,entries:sondes,source:acclipSource,
  },
  "tccon-rq2":{
    key:"25153_10.5194_amt-17-3949-2024.pdf|RQ2",paper:"25153_10.5194_amt-17-3949-2024.pdf",
    title:"东亚柱平均二氧化碳的卫星反演与地面观测是否一致？",
    description:"历史论文 RQ2 以 2017–2020 年卫星结果和 TCCON 数据检验反演。这里展示两份已核实的地面资料所关联的覆盖格。",
    total:10,located:2,nodes:["tsukuba","saga"],
    entries:[
      {title:"TCCON 筑波数据，GGG2020.R0",doi:"10.14291/tccon.ggg2020.tsukuba02.r0",usage:"D5"},
      {title:"TCCON 佐贺数据，GGG2020.R0",doi:"10.14291/tccon.ggg2020.saga01.r0",usage:"D6"},
    ],
    source:{label:"Atmospheric Measurement Techniques · 10.5194/amt-17-3949-2024",href:"https://doi.org/10.5194/amt-17-3949-2024"},
  },
  "ameriflux-rq3":{
    key:"2c136b1d-c467-4cb4-a565-e5639e101e86|RQ3",paper:"2c136b1d-c467-4cb4-a565-e5639e101e86",
    title:"模型能否重现不同生态系统二氧化碳通量的日变化？",
    description:"历史论文 RQ3 比较多地通量。下列四组是此示例采用的独立资料和已核覆盖。",
    total:6,located:4,nodes:["santarem","brooks","fermi","olentangy"],
    entries:[
      {title:"AmeriFlux Santarem 原生林资料",doi:"10.17190/amf/1245994",usage:"D1"},
      {title:"AmeriFlux Brooks Field 农田资料",doi:"10.17190/amf/1246039",usage:"D4"},
      {title:"AmeriFlux Fermi 地点资料",doi:"10.17190/amf/1246066",usage:"D5"},
      {title:"AmeriFlux Olentangy River 湿地资料",doi:"10.17190/amf/1246135",usage:"D6"},
    ],
    source:{label:"通量模型论文 · 10.1029/2021jd034605",href:"https://doi.org/10.1029/2021jd034605"},
  },
  "fluxnet-rq2":{
    key:"11edb8b5-879d-4edd-b326-5b4994f47520|RQ2",paper:"11edb8b5-879d-4edd-b326-5b4994f47520",
    title:"考虑垂直水分胁迫后，模型能否更好估计森林通量？",
    description:"历史森林模型 RQ2。快照关联条目中，以下四份有一致的论文用法和独立 DOI，可在两个以上格间比较。",
    total:6,located:4,nodes:["morgan","ohio","michigan","willow"],
    entries:[
      {title:"FLUXNET2015 Morgan Monroe 森林资料",doi:"10.18140/flx/1440083",usage:"D2"},
      {title:"FLUXNET2015 Oak Openings 资料",doi:"10.18140/flx/1440088",usage:"D3"},
      {title:"FLUXNET2015 Michigan Biological Station 资料",doi:"10.18140/flx/1440093",usage:"D4"},
      {title:"FLUXNET2015 Willow Creek 森林资料",doi:"10.18140/flx/1440095",usage:"D5"},
    ],
    source:{label:"森林模型论文 · 10.1029/2020jg005658",href:"https://doi.org/10.1029/2020jg005658"},
  },
};
export const historySequence:readonly HistoryId[]=["acclip-rq1","tccon-rq2","ameriflux-rq3","fluxnet-rq2"];
export const sharedHistorySequence:readonly HistoryId[]=["envidat","soil","ellice","arctic"];
export interface HistorySelection {id:HistoryId;route?:HistoryRoute}

/** Each included topic node corresponds to a distinct entry in the same order. */
export function historyEntry(id:HistoryId,node:Node) {
  const study=historicalCases[id];
  return sharedHistorySequence.includes(id)?study.entries[0]:study.entries[study.nodes.indexOf(node)];
}
