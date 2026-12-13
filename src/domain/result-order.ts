export type TableView="table"|"chart"|"line";
// Only derive views from a returned matrix. Never infer a chart from a map request.
export function resultOrder(question:string,numeric:boolean,heading=""):TableView[]{
  if(!numeric)return ["table"];
  const requested:TableView[]=[];
  for(const part of question.toLowerCase().split(/[，,。；;！!？?\n]|(?:但是|但要|而是|\bbut\b)/)){
    if(/不要|不用|无需|不必|别画|不需要|不再|\b(?:no|without|don't|not)\b/.test(part))continue;
    const tokens=part.match(/折线图?|曲线图|条形图|柱状图|趋势图|绘图|作图|画图|画一张图|图表|数据表格?|表格|列表|制表|列成表|给(?:出)?表|\b(?:line chart|plot|chart|table)\b/g)??[];
    for(const token of tokens){
      const view=/折线|曲线|趋势|line/.test(token)?"line":/图|chart|plot/.test(token)?"chart":"table";
      if(view==="line"&&requested.includes("chart"))requested[requested.indexOf("chart")]="line";
      if(!requested.some(v=>(v==="table")===(view==="table")))requested.push(view);
    }
  }
  if(requested.length)return requested;
  // A model can suggest a local encoding through a human-readable Markdown heading.
  // It cannot open a canvas, bind data, displace pinned work or run a tool.
  if(!/不要|不用|无需|不必|别画|不需要|不再|\b(?:no|without|not)\b/i.test(question)){
    if(/^折线图(?:[ ·：:]|$)/.test(heading))return ["line"];
    if(/^柱状图(?:[ ·：:]|$)/.test(heading))return ["chart"];
  }
  return ["table"];
}

// Fold only recognizable text plots when the response also provides an interactive numeric series.
// Keep code, citations, caveats and explicitly requested text drawings in the main answer.
export function redundantPlot(text:string,question:string){
  if(/ascii|mermaid|字符画|字符图|纯文本图|文本图|代码|脚本|语法/i.test(question)||/〔\d+〕/.test(text))return false;
  if(/^\s*xychart(?:-beta)?\b/i.test(text))return true;
  if(/(?:plt\.(?:plot|bar)|plotly\.|echarts\.init|new Chart\()/i.test(text))return true;
  const lines=text.split("\n");
  const ticks=lines.filter(line=>/^\s*[-+]?\d+(?:\.\d+)?\s*[|│┤├┼┨┠┃┆┊╡╢╟╞]/u.test(line));
  return ticks.length>=3 && ticks.some(line=>/[●•◆*◉█▇▆▅▃]/u.test(line));
}
