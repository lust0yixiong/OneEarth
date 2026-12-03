const labels:Record<string,string>={
 receiptSummaries:"回执摘要",requestedReceipts:"原始回执",researchEvidence:"证据记录",
 decisionSummary:"先前操作摘要",materialContexts:"材料来源记录",catalogueFacts:"已核目录",
 previousWorkPlan:"先前的工作计划",researchCheck:"核对结果",record_research_audit:"核查记录",
 review_research_answer:"候选草稿",reviewed_answer:"复核答复",audited_method:"已核方法",
};

/** Product-owned camelCase tokens are unambiguous; phase and capabilities also
 * have standard scientific meaning and are translated only in schema context. */
export function publicResearchLanguage(text:string){
 return text.replace(/\s*[（(]已记录的单因素核对[：:][^（）()\r\n]*[）)]/gu,"")
  .replace(/。{2,}/gu,"。")
  .split(/([。；;\r\n]+)/u).map(publicResearchClause).join("");
}
function publicResearchClause(text:string){
 const auditList=/\breceiptSummaries\b|\bresearchEvidence\b|\bmaterialContexts\b|\brequestedReceipts\b/u.test(text);
 const rendered=text
  .replace(/(?:依据|根据|取自|来自)\s*phase\s*\d+\s*(?:的)?(?:输入|回执|记录)/gu,"依据已核记录")
  .replace(/(?:仅为\s*)?(?:`plan_only`|\bplan_only\b)/gu,"只形成方案，尚未实测")
  .replace(/\bmaterials\s*\/\s*materialContexts\b/gu,"原材料及来源记录")
  .replace(/\b(?:receiptSummaries|requestedReceipts|researchEvidence|decisionSummary|materialContexts|catalogueFacts|previousWorkPlan|researchCheck|record_research_audit|review_research_answer|reviewed_answer|audited_method)\b/gu,key=>labels[key])
  .replace(/\bONEEARTH_(?:FACTOR_AUDIT|MECHANISM_AUDIT|METHOD_AUDIT|LIMITED_AUDIT|AUDIT)\b/gu,"核查记录");
 return auditList?rendered.replace(/\b(phase|capabilities)(?=\.[A-Za-z_$]|\[[0-9]|\s*=)|([、，,]\s*)(?:`capabilities`|capabilities\b)/gu,
  (_token,key,list)=>list?list+"获准工具":key==="phase"?"当前环节":"获准工具"):rendered;
}
