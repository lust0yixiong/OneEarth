import type {ResearchReceiptChannel,ResearchReceiptDiagnostic} from "../domain/research-receipt";

const stages={planning:"检索规划",scope:"范围核验",authorization:"工具授权",delegation:"服务委托",
 catalogue:"目录查询",search:"公开检索","source-read":"原文读取",projection:"回执整理"};
const reasons={
 "awaiting-input":"等待补充或确认","source-excluded":"超出本轮限定来源","fallback-not-confirmed":"前置渠道未确认成功零命中",
 "preferred-source-matched":"优先渠道已返回候选","planning-incomplete":"检索规划未完成","scope-unverified":"原范围无法核实",
 "tool-unavailable":"工具不可用","grant-unavailable":"工具授权不可用","binding-mismatch":"原委托身份未通过核验",
 "separate-web-action":"待独立网页检索","prior-web-zero":"同轮网页回执已确认零命中",
 "outcome-unknown":"结果仍待核实","egress-denied":"执行环境的出站策略拦截","timeout":"请求超时","access-denied":"服务拒绝访问",
 "rate-limited":"服务限流","upstream-unavailable":"上游服务不可用","request-failed":"请求失败","not-read":"未取得原文",
 "locations-incomplete":"指定位置未完整取得","receipt-limit":"超过回执保存上限",
};
const channelStates={done:"已完成",partial:"部分返回",failed:"失败",not_requested:"未查询"};

export function researchDiagnosticText(diagnostic:ResearchReceiptDiagnostic){
 const stage=stages[diagnostic.stage],reason=reasons[diagnostic.reason];
 return stage&&reason?stage+" · "+reason+(diagnostic.httpStatus?"（HTTP "+diagnostic.httpStatus+"）":""):"执行细节待核实";
}

export function ResearchReceiptFacts({channels,diagnostic,truncated,webRead=false}:{
 channels?:ResearchReceiptChannel[];diagnostic?:ResearchReceiptDiagnostic;truncated?:boolean;webRead?:boolean;
}){
 return <>
  {diagnostic&&<p data-receipt-stage={diagnostic.stage}>{researchDiagnosticText(diagnostic)}</p>}
  {channels?.length?<ul aria-label="渠道回执">{channels.map(channel=>
   <li key={channel.source} data-channel-status={channel.status}>
    {channel.source} · {channel.status==="done"&&channel.count===0?"成功，零命中":channelStates[channel.status]}
    {channel.status==="done"&&channel.count>0||channel.status==="partial"?" · "+channel.count+(webRead?" 项已读":" 项候选"):""}
    {channel.projectedCount!==undefined?" · 回执保留 "+channel.projectedCount+" 项":""}
    {channel.truncated?" · 已裁剪":""}
    {channel.diagnostic&&<small>{researchDiagnosticText(channel.diagnostic)}</small>}
   </li>,
  )}</ul>:<p>逐渠道执行状态未知。</p>}
  {truncated&&<p>此回执中的材料或摘录已裁剪。</p>}
 </>;
}
