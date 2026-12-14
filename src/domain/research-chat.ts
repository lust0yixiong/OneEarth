import { interpretations } from "./interpretation";
import { cases, caseById, resources } from "./catalog";
import { assets } from "./datasets";
import { candidates, spatialRelation } from "./results";
import { needVisible } from "./spatial";
import type {
  CaseStudy,
  DiscoveryContext,
  DiscoveryResponse,
  ResearchAnswer,
} from "./types";

// A paraphrase must identify both the study object and its relation or scope.
const studies: [string, RegExp, RegExp, ...RegExp[]][] = [
  ["Q01", /酒庄|农业旅游|葡萄园|葡萄酒|农旅|wine.?tourism/i, /气候|变暖|降雨|水分平衡/],
  ["Q02", /冰川|glacier/i, /(?:质量|物质|收支)平衡|逐时气象|mass balance/i],
  ["Q03", /小型哺乳|小兽|啮齿/, /草原|savanna/i],
  ["Q04", /臭氧|ozone|\bO3\b/i, /东亚|季风/, /垂直|探空|廓线|季风/],
  ["Q05", /珊瑚|coral/i, /幼体|recruit/i, /加勒比|太平洋/],
  ["Q06", /粒雪|firn|融水/i, /格陵兰/],
  ["Q07", /积雪|雪深|雪盖|snow/i, /青藏|高原西部|西藏|tibetan/i],
  ["Q08", /海冰/, /\bPDO\b|太平洋年代际/i],
  ["Q09", /叶面积|\bLAI\b/i, /通量|涡度协方差|FLUXNET/i],
  ["Q10", /对流尺度|对流分辨|对流许可|近全球/, /季节|WPS|WRF/i],
  ["Q11", /幸福感|生活满意度|主观福祉/, /绿地|绿色空间/],
  ["Q12", /沙尘|起沙/, /东亚|WRF.?Chem/i],
  ["Q13", /融池|融水塘|融水池|melt.?pond/i, /微波|亮温|反演/],
  ["Q14", /自然度/, /土耳其|巴[尔特]滕|Bart[iı]n/i],
  ["Q15", /搬迁|迁居|搬家|迁址/, /暴露|噪声|噪音|污染/],
  ["Q16", /流域|水文/, /非洲|马拉维|赞比西/],
  ["Q17", /粮食安全|食物保障|食物安全/, /南非|贝叶斯信念网络|\bBBN\b/i],
  ["Q18", /返青|green.?up|物候|生长季/i, /内蒙古/],
  ["Q19", /79\s*(north|n|度)|Nioghalvfjerd/i, /冰川|格陵兰|温盐|冰舌/],
  ["Q20", /湖终止|lake.?terminating|入湖|崩解/i, /冰川|glacier/i, /阿拉斯加|加拿大/],
  ["dongting", /洞庭湖|城陵矶/, /水位|丰枯/],
  ["manaus", /马瑙斯|内格罗/, /水位/],
  ["glacier", /冰川/, /融化|消融/],
];

export function explicitCaseId(query: string) {
  const q = query.trim().replace(/[。！!]+$/, "");
  const exact = cases.find((c) => c.question === q || c.title === q);
  if (exact) return exact.id;
  const numbered = q.match(/^(?:(?:请|帮我|打开|查看|只看|选择|研究|改看|切换到|进入|案例|题号|第)\s*)*(?:Q\s*(\d{1,2})(?![\da-z])|(\d{1,2})\s*题)/i);
  if (!numbered || /\bQ\s*\d/i.test(q.slice(numbered[0].length))) return;
  const number = numbered[1] || numbered[2];
  // An unpadded quarter followed by free text is not a task selection.
  if (numbered[1] && /^[1-4]$/.test(number) && q.slice(numbered[0].length).trim()) return;
  const id = "Q" + number.padStart(2, "0");
  if (caseById(id)) return id;
}

export function identifyCase(query: string) {
  const id = explicitCaseId(query);
  if (id) return id;
  // Topic labels alone are catalog search terms. Binding also requires a research goal.
  if (!/研究|估算|评估|分析|模拟|复现|验证|关系|联系|影响|实验|变化|配对|配起来|需要|如何|怎样|怎么|想看|想用|哪些|什么|限定/.test(query)) return;
  if (/不要|不是|排除|除了|不含|不研究|别再|新开|另一个|换个问题|\b(?:not|exclude)\b/i.test(query)) return;
  const matches = studies.filter(([id, ...concepts]) =>
    concepts.every(pattern => pattern.test(query)) && withinStudy(caseById(id)!, query));

  return matches.length === 1 ? matches[0][0] : undefined;
}

const synonyms = [
  ["降水", "降雨", "雨量"],
  ["地表温度", "地温", "LST"],
  ["水分平衡", "水量平衡"],
  ["植被指数", "NDVI"],
  ["质量掩膜", "QA", "质量控制", "云掩膜"],
  ["土地利用", "土地覆盖", "地类"],
  ["逐时气象", "小时气象", "逐小时"],
  ["DEM", "数字高程", "海拔"],
  ["冰川边界", "冰川轮廓"],
  ["温盐", "CTD", "盐度"],
  ["雪深", "积雪深度"],
  ["通量塔", "涡度协方差"],
  ["探空", "高空气球"],
  ["海冰范围", "海冰面积"],
  ["PDO", "年代际指数"],
  ["静态地理场", "WPS", "地形场"],
  ["初始和侧边界", "初边值", "侧边界"],
  ["队列地址", "住址", "居住史", "地址", "住宅历史"],
  ["污染物", "空气污染", "PM2.5"],
  ["噪声", "噪音"],
  ["静态地理", "下垫面"],
  ["径流", "流量"],
  ["幸福感", "生活满意度"],
  ["协变量", "混杂因素"],
  ["冰流速", "冰川流速"],
  ["湖水深", "湖深", "测深"],
  ["冰前缘", "前缘线"],
];
const normal = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s/·、（）()\-]+/g, "");
const segmenter = new Intl.Segmenter("zh", { granularity: "word" });
const common = new Set([
  "数据",
  "需要",
  "相关",
  "研究",
  "空间",
  "资料",
  "变化",
  "覆盖",
  "范围",
  "当前",
  "时段",
  "这项",
  "获取",
  "查看",
]);
export function matchRoles(c: CaseStudy, query: string): number[] {
  const q = normal(query);
  return c.needs.flatMap((n, i) => {
    const name = normal(n.name);
    const terms = Array.from(segmenter.segment(n.name), (p) =>
      normal(p.segment),
    ).filter((s) => s.length >= 2 && !common.has(s));
    const aliases = synonyms
      .filter((group) => group.some((v) => name.includes(normal(v))))
      .flat();
    const products = assets
      .filter((a) => a.caseId === c.id && a.needIndex === i)
      .flatMap((a) => [
        a.title,
        ...(a.title.normalize("NFKC").match(/[a-z][a-z0-9-]{2,}/gi) || []),
      ]);
    return [name, ...terms, ...aliases, ...products].some((t) =>
      q.includes(normal(t)),
    )
      ? [i]
      : [];
  });
}

export function researchAnswer(
  c: CaseStudy,
  context: DiscoveryContext,
  intent: ResearchAnswer["intent"],
  roles?: number[],
): DiscoveryResponse {
  const { filters, selection, layer } = context;
  const wanted =
    roles ||
    c.needs.map((_, i) => i).filter((i) => needVisible(c.id, i, filters));
  const roleFilter = roles?.length === 1 ? roles[0] : roles ? -1 : filters.need;
  const scope =
    roleFilter === filters.need ? filters : { ...filters, need: roleFilter };
  const rows = wanted.map((index) => {
    const need = c.needs[index];
    const resource = resources.find(
      (r) => r.caseId === c.id && r.needIndex === index,
    )!;
    const matches = candidates(
      c.id,
      { ...scope, need: index },
      layer,
      selection,
    );
    const references =
      !matches.length && scope.period
        ? candidates(
            c.id,
            { ...scope, need: index, period: null },
            layer,
            selection,
          )
        : [];
    const first = matches[0];
    const detail =
      intent === "coverage"
        ? first
          ? [
              first.profile?.coverage,
              spatialRelation(first, scope, selection, layer),
            ]
              .filter(Boolean)
              .join(" · ")
          : "当前条件下未匹配到候选，覆盖待核。"
        : intent === "access"
          ? first?.profile?.access ||
            (first?.url
              ? "从" + first.source + "的来源入口核对获取方式。"
              : "当前目录未列出可核对的获取入口。")
          : resource.profile?.limitation || resource.why;
    return {
      index,
      name: need.name,
      detail,
      ids: matches.map((a) => a.id),
      ...(references.length ? { references: references.map((a) => a.id) } : {}),
    };
  });
  const ids = [...new Set(rows.flatMap((r) => r.ids))];
  const result = {
    overview:
      "已按 " +
      rows.length +
      " 项研究需求整理出 " +
      ids.length +
      " 份候选资料。" +
      (scope.period && rows.some((r) => r.references)
        ? "另列出了研究期仍待核对的来源。"
        : ""),
    access: "按需求列出了发布方和获取途径。",
    coverage: "以下为当前研究范围内的目录覆盖说明和空间依据。",
    gap: c.gap,
    fit: c.gap,
    role:
      "已找到与“" +
      rows.map((r) => r.name).join("、") +
      "”相关的 " +
      ids.length +
      " 份候选资料。",
  };
  return {
    message: result[intent],
    ...(scope !== filters ? { filters: scope } : {}),
    research: {
      caseId: c.id,
      intent,
      rows,
      steps: [
        { title: "匹配研究问题", detail: c.id + " · " + c.title },
        {
          title: "读取数据需求",
          detail: rows.map((r) => r.name).join("、") || "当前筛选没有可见需求",
        },
        {
          title: "检索当前目录",
          detail:
            ids.length + " 份候选。已按当前来源、区域、时间及网格选区筛选。",
        },
      ],
    },
  };
}

// A suitability question asks what an observation can support. It does not
// authorize a change to the user's time window, map, or active role.
export function asksAboutFit(q: string) {
  if (/(?:如何|怎么|哪里|从哪).*(?:申请|获取|下载|访问)/.test(q)) return false;
  return (
    /(?:能否|能不能|是否|可以|能直接|就能|足以|充当|代表|当作|当成|替代|代替|等于|证明|复现|意味着|无需|不用|不需要|适合|适用|局限|限制|能自动|能当|可直接|满足.{0,20}吗|可靠吗|对吗)/.test(
      q,
    ) &&
    !/(?:能否|是否可以|可以|能不能).{0,4}(?:帮我|请你|打开|预览|切换|查看|显示|播放)/.test(
      q,
    )
  );
}

const contentWords = (input: string) =>
  new Set(
    Array.from(segmenter.segment(input.toLowerCase()), (s) => s.segment).filter(
      (s) =>
        s.trim().length > 1 &&
        !common.has(s) &&
        !/^(?:可以|直接|需要|是否|已经|不能|当前|研究|输入)$/.test(s),
    ),
  );

// Unresolved qualifiers can change the location, object or measurement. They
// must not silently acquire the selected study's evidence or interpretation.
export function withinStudy(c: CaseStudy, query: string) {
  const vocabulary = [
    c.title, c.question, ...c.needs.map(n => n.name),
    ...(interpretations[c.id] ?? []).map(note => note.answer),
  ].join(" ").toLowerCase();
  const [, ...concepts] = studies.find(([id]) => id === c.id) ?? [c.id];
  for (const concept of concepts) query = query.replace(concept, " ");
  const remainder = query
    .replace(/(?:请问|请帮我|麻烦|能不能|能否|可以|可否|请|帮我|我想|想要|想知道|一下|吗|呢|吧|谢谢)/g," ")
    .replace(/(?:同样|原来|之前|上次|这个|当前|本次|这次|还是)(?:的)?(?:研究|问题|任务|条件|范围)?/g," ")
    .replace(/(?:只|仅|再|改|换|继续|重新)?(?:查看|看|查找|查询|查|筛选|限定|保留|切换|改为|改成|换成|调到|改到)/g," ")
    .replace(/(?:\d+(?:\.\d+)?\s*(?:年|米|m|%|月|日)?)/gi," ")
    .replace(/(?:从哪里|什么时候|只把|这项|这份|如何|怎样|怎么|哪些|什么|有没有|直接|替代|代替|作为|代表|分析|估计|估算|复现|评估|输入|变量|条件|关系|决定|校验|验证|联立|积雪|配起来|查看|只看|时间|年份|时段|以内|覆盖范围|获取|下载|申请|还缺|配对|开始|起来|以后|想用|想看看|一次|该资料|有用|开放|哪来)/g," ");
  const domain = /^(?:高程|比例|结构|面积|历史|观测|实验|过程|退缩|强迫|许可|滞留|公园|生态|系统|家庭|农户|草地|生长)$/;
  const terms = Array.from(segmenter.segment(remainder.toLowerCase()))
    .filter(part => part.isWordLike).map(part => part.segment);
  return terms.every(term =>
    common.has(term) || /^[我只看把将可再在来为有用能吗的与和或到至想请跟该从找问按都及比是需其去年月内要于了中上下某第项这么做地才随会层度率]$/.test(term) ||
    vocabulary.includes(term) || domain.test(term) || concepts.some(pattern => pattern.test(term)) ||
    interpretations[c.id]?.some(note => note.topic.test(term)) ||
    synonyms.some(group => group.some(x => x.toLowerCase() === term) &&
      group.some(x => vocabulary.includes(x.toLowerCase()))));
}

export function assessFit(
  c: CaseStudy,
  context: DiscoveryContext,
  q: string,
): DiscoveryResponse {
  const note = interpretations[c.id]?.find((item) => item.topic.test(q));
  if (note) {
    const selected = c.needs.flatMap((n, i) =>
      note.roles.includes(n.name) ? [i] : [],
    );
    const answer = researchAnswer(c, context, "fit", selected);
    delete answer.filters;
    return { ...answer, message: note.answer };
  }
  const roles = matchRoles(c, q);
  const terms = contentWords(q);
  const overlap = (s: string) =>
    [...contentWords(s)].filter((term) => terms.has(term)).length;
  const relevant = c.needs
    .map((need, i) => {
      const relation = resources.find(
        (r) => r.caseId === c.id && r.needIndex === i,
      )!;
      const detail = need.profile?.limitation || relation.why;
      const parts = [need.detail];
      if (!need.detail.includes(detail)) parts.push(detail);
      if (need.profile && /单位|百分比|平方|阈值|分辨率|尺度/.test(q))
        parts.push(need.profile.coverage);
      if (need.profile && /下载|申请|授权|公开/.test(q))
        parts.push(need.profile.access);
      return {
        index: i,
        statement: parts.filter(Boolean).join(""),
        score:
          Math.max(
            overlap(need.detail),
            overlap(need.profile?.coverage || ""),
          ) + (roles.includes(i) ? 2 : 0),
      };
    })
    .sort((a, b) => b.score - a.score);
  const chosen = relevant.filter((r) => r.score > 0).slice(0, 2);
  const selected = chosen.length ? chosen.map((r) => r.index) : undefined;
  const answer = researchAnswer(c, context, "fit", selected);
  delete answer.filters;
  answer.message = [
    c.gap,
    ...chosen.map((r) => c.needs[r.index].name + " · " + r.statement),
  ].join("\n");
  return answer;
}
