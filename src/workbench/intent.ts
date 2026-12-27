export type DispatchMode = "auto" | "research" | "discover";
export type InputIntent = {
  text: string; adopted: boolean; references: number; researchActive: boolean;
  resultActive?: boolean; pending?: boolean; mode?: DispatchMode;
};

// A local, reversible choice of transport. No draft ever invokes a model.
export function isResearchPrompt(value: string) {
  const text = value.trim();
  if (/^(?:https?:\/\/\S+|(?:doi:\s*)?10\.\d{4,9}\/\S+)$/iu.test(text)) return false;
  return /[?？\n]|[。！!]$|为什么|怎样|怎么|哪些|能否|是否|如何|有什么|有没有|哪里|哪儿|多少|什么|为何|有何|能不能|可以吗|好不好|对吗|吗$|呢$|帮我|请你|^(?:请|我[想要需]|给我|说说|列出|查一下|找一下|讲讲|解读|绘制|研究一下|把|根据|用.{1,32}(?:做|查|看|算|绘|分析))|分析一下|比较一下|有何变化|差异有多|(?:请|来|再)?(?:分析|比较|对比|解释|验证|评估|总结|整理|计算|统计|推荐|介绍|生成|研究下|看看|查找|寻找|展示|画出|给出)(?=.{2})/u.test(text) ||
    /^(?:what|how|why|where|which|when|who|can|could|please|is|are|do|does|tell me|show me|compare|analyse|analyze|explain|calculate|summarize|find|list|plot|using|help me|estimate|give me)\b/i.test(text) ||
    /\b(?:vs\.?|versus|compared to)\s/i.test(text) || text.length > 64;
}

export function continuesResult(text: string) {
  return /第\s*(?:[零一二两三四五六七八九十]+|[0-9]+)\s*(?:个|份|项|条|篇|问|行)|这(?:几|个|些|里|张|份|两|批|组|篇|条)|上面|刚才|它们|该资料|该数据|前者|后者|^\s*(?:只看|只要|改成|换成|换到|缩小到|扩大到|限定在|再看|继续|前[一二两三四五六七八九十\d]|对照|筛掉|保留|去掉|还是|那就|换个|放到|show me the|only the|switch to|change to|the (?:first|second|third))/iu.test(text);
}

export function routeInput(i: InputIntent): "empty" | "discover" | "research" {
  if (!i.text.trim()) return "empty";
  if (i.pending || i.adopted || i.references > 0) return "research";
  if (i.mode && i.mode !== "auto") return i.mode;
  return i.researchActive || (i.resultActive && continuesResult(i.text)) || isResearchPrompt(i.text) ? "research" : "discover";
}
