// Use these as translation hints, not substitutions. Several short symbols
// are ambiguous outside their discipline. Keep source identifiers auditable.
const seeds = {
  GNSS: "全球导航卫星系统", GPS: "全球定位系统", InSAR: "合成孔径雷达干涉测量",
  SAR: "合成孔径雷达", DEM: "数字高程模型", LiDAR: "激光雷达", GPR: "探地雷达",
  MODIS: "中分辨率成像光谱仪", GRACE: "重力恢复与气候实验", "GRACE-FO": "重力恢复与气候实验后续任务",
  ERA5: "欧洲中期天气预报中心第五代再分析资料", WRF: "天气研究与预报模式",
  SST: "海表温度", SSS: "海表盐度", SSH: "海面高度", SLA: "海平面异常",
  AMOC: "大西洋经向翻转环流", EKE: "涡动动能", ITF: "印度尼西亚贯穿流",
  ENSO: "厄尔尼诺与南方涛动", NAO: "北大西洋涛动", PDO: "太平洋年代际振荡",
  LIA: "小冰期", ABL: "大气边界层", PBL: "行星边界层", CCN: "云凝结核",
  AOD: "气溶胶光学厚度", DSSR: "地表下行短波辐射", GPM: "全球降水测量计划",
  TWS: "陆地水储量", SWE: "雪水当量", SMB: "表面物质平衡",
  LAI: "叶面积指数", NDVI: "归一化植被指数", EVI: "增强植被指数", AGB: "地上生物量",
  GPP: "总初级生产力", NPP: "净初级生产力", LST: "地表温度",
  DOC: "溶解有机碳", DIC: "溶解无机碳", DOM: "溶解有机物", TOC: "总有机碳",
  CO2: "二氧化碳", CH4: "甲烷", NH4: "铵离子", NO3: "硝酸根", SO4: "硫酸根",
  O3: "臭氧", O2: "氧气", Mw: "矩震级", Moho: "莫霍面", DAS: "分布式声学传感",
  CNN: "卷积神经网络", RMSE: "均方根误差", EOF: "经验正交函数",
};
export const terminology: ReadonlyArray<{source: string; zh: string}> =
  Object.entries(seeds).map(([source, zh]) => ({source, zh}));

const equivalents = new Map(terminology.map(({source, zh}) => [source, [zh]]));
for (const [term, translations] of Object.entries({
  SST: ["海表水温", "海面温度", "海温"], SSS: ["海面盐度"], SSH: ["海表高度"],
  ENSO: ["南方涛动", "南方振荡"], PDO: ["太平洋年代际涛动"], ABL: ["边界层"],
  GNSS: ["全球卫星导航系统"], CH4: ["甲烷"], NH4: ["铵态氮", "铵根"], O2: ["氧"],
  SPM: ["悬浮颗粒物", "悬浮物"], MCS: ["中尺度对流系统", "中尺度对流复合体"],
  CTRL: ["对照", "控制"], BASELINE: ["基准", "基线"], UK: ["英国"], USA: ["美国"],
  SO42: ["硫酸根", "硫酸盐"], NO3: ["硝酸盐"], O3: ["臭氧"], ITF: ["印尼贯穿流"], DOC: ["溶解性有机碳"], DIC: ["溶解性无机碳"], DOM: ["溶解性有机质", "溶解有机质"],
})) equivalents.set(term, [...(equivalents.get(term) ?? []), ...translations]);

// Only check names with known Chinese equivalents. Do not reject a legitimate
// transliteration just because an arbitrary English capitalized word is absent.
const named: [RegExp, RegExp, string][] = [
  [/\bHimalaya(?:n|s)?\b/i, /喜马拉雅/, "Himalaya"],
  [/\bTibet(?:an)?\b/i, /青藏|西藏/, "Tibet"],
  [/\bAlp(?:s|ine)\b/, /阿尔卑斯|高山/, "Alps"],
  [/\bRidgecrest\b/i, /里奇克雷斯特|里奇克瑞斯特|里奇克雷斯|里奇克里斯特/, "Ridgecrest"],
  [/\bAmundsen\b/i, /阿蒙森/, "Amundsen"],
  [/\bGreenland\b/i, /格陵兰/, "Greenland"],
  [/\bAntarctic(?:a)?\b/i, /南极/, "Antarctica"],
  [/\bArctic\b/i, /北极/, "Arctic"],
  [/\bPacific\b/i, /太平洋/, "Pacific"],
  [/\bAtlantic\b/i, /大西洋/, "Atlantic"],
  [/\bKuroshio\b/i, /黑潮|日本暖流/, "Kuroshio"],
  [/\bCalifornia\b/i, /加州|加利福尼亚/, "California"],
  [/\bYangtze\b/i, /长江|扬子/, "Yangtze"],
  [/\bYellow River\b/i, /黄河/, "Yellow River"],
  [/\bMoho\b/i, /莫霍|莫氏|莫霍洛维奇/, "Moho"],
  [/\bLandsat\b/i, /陆地卫星/, "Landsat"],
  [/\bSentinel\b/i, /哨兵/, "Sentinel"],
];

const months = "January February March April May June July August September October November December".split(" ");
const cnDigits = "零一二三四五六七八九";
function normalize(value: string) {
  return value.normalize("NFKC")
    .replace(/\b((?:18|19|20)\d0)s\b/g,"$1")
    .replace(/[‐‑‒–—−]/g, "-").replace(/[μµ]/g, "u")
    .replace(/(?<=\d),(?=\d{3}(?:\D|$))/g, "")
    .replace(/十二(?=月)/g,"12").replace(/十一(?=月)/g,"11").replace(/十(?=月)/g,"10")
    .replace(/([一二三四五六七八九])(?=[维年月日时层个种次天])/g, d => String(cnDigits.indexOf(d)))
    .replace(/\b(one|two|three)[ -]dimensional\b/gi, (_, n: string) => String(["","one","two","three"].indexOf(n.toLowerCase())) + "维")
    .replace(/\b([123])[- ]?D\b/g, "$1维")
    .replace(/零下\s*(?=\d)/g,"-")
    .replace(/摄氏\s*(-?\d+(?:\.\d+)?)\s*度/g, "$1°C")
    .replace(/(?<=\d|°[NSEW])\s*-\s*(?=\d)/g, "至")
    .replace(/(?<=\d)\s*C(?=[^a-zA-Z]|$)/g,"°C")
    .replace(/(\d)\s*度(?=[^a-zA-Z]|$)/g, "$1°")
    .replace(/(\d)\s*[- ]?(?:degrees? Celsius|摄氏度|°\s*C)/gi, "$1°C")
    .replace(/(?<=\d)\s*[- ]?(?:kilomet(?:er|re)s?|千米|公里)/gi,"km")
    .replace(/(?<=\d)\s*[- ]?(?:met(?:er|re)s?|米)/gi,"m")
    .replace(/(?<=\d)\s*[- ]?(?:millimet(?:er|re)s?|毫米)/gi,"mm")
    .replace(/(?<=\d)\s*[- ]?(?:centimet(?:er|re)s?|厘米)/gi,"cm")
    .replace(/(?<=\d)\s*(?:微米|um)/gi,"um")
    .replace(/(?<=\d)\s*赫兹/g, "Hz")
    .replace(/(?<=\d)\s*平方(?:千米|公里)/g, "km2")
    .replace(/(?<=\d)\s*平方米/g, "m2")
    .replace(/(?<=\d)\s*立方米/g, "m3")
    .replace(/(?<=\d)\s*小时/g,"h").replace(/(?<=\d)\s*分钟/g,"min")
    .replace(/(?<=\d)\s*秒/g,"s").replace(/(?<=\d)\s*毫秒/g,"ms")
    .replace(/(km|cm|mm|m|kg|W|mW|g)\s*[·.]?\s*(yr|m|s|a)\^?-(\d)/g,
      (_, a: string, b: string, exponent: string) => a + "/" + b + (exponent === "1" ? "" : exponent))
    .replace(/(?<=[a-zA-Z])-(?=\d)/g," ")
    .replace(/(?<=\d)\s*毫瓦/g,"mW").replace(/(?<=\d)\s*瓦/g,"W")
    .replace(/\/(秒|年|平方米|立方米)/g, (_, u:string) => ({秒:"/s",年:"/yr",平方米:"/m2",立方米:"/m3"}[u]!))
    .replace(/\s+/g," ").trim();
}

// Ignore formula and identifier digits here. They are checked as whole tokens.
// Numeric ranges, including years, may be reordered in a Chinese sentence.
function numbers(value: string) {
  const plain = value.replace(/\b(?:Mw|ML|Ms)\s*(?=\d)/g," ")
    .replace(/\b[a-zA-Z]+\d+(?:\.\d+)?[a-zA-Z0-9]*/g," ");
  return new Set(Array.from(plain.matchAll(/-?\d+(?:\.\d+)?/g), m => String(Number(m[0]))));
}

const unit = /(-?\d+(?:\.\d+)?)\s*-?\s*(°C|°|%|‰|mW\/m2|W\/m2|kg\/m[23]|(?:mm|cm|km|m)\/(?:s|yr|a|Ma|day)|km[23]?|mm|cm|um|nm|m[23]?|hPa|kPa|MPa|Pa|Hz|kHz|MHz|min|hrs?|hours?|h|ms|s|K|ppm|ppb|Ma|kyr)\b|(-?\d+(?:\.\d+)?)\s*([°%‰])/gu;
function quantities(value: string) {
  return new Set(Array.from(value.matchAll(unit), m => String(Number(m[1] ?? m[3])) +
    (m[2] ?? m[4]).replace(/^hr?s?$|^hours?$/, "h").replace(/\/a$/, "/yr")));
}

const opposing: [RegExp, RegExp, RegExp, RegExp, string][] = [
  [/\bpositive\b/i, /\bnegative\b/i, /正|阳性/, /负|阴性/, "正负"],
  [/\b(?:increase[ds]?|increasing|rise[sn]?|rising)\b/i, /\b(?:decrease[ds]?|decreasing|decline[ds]?|declining)\b/i, /增|升|变高|变大/, /减|降|变低|变小/, "增减"],
  [/\b(?:larger|greater|more) than\b|>\s*\d/i, /\b(?:smaller|less) than\b|<\s*\d/i, />|大于|高于|多于|超过/, /<|小于|低于|少于|不足/, "大小"],
  [/\bresistivity\b/i, /\bconductivity\b/i, /电阻率/, /电导率/, "电阻率与电导率"],
  [/\bice shelf\b/i, /\bcontinental shelf\b/i, /冰架/, /陆架/, "冰架与陆架"],
];

export function translationIssues(original: string, shortZh: string, fullZh: string): string[] {
  const issues = new Set<string>();
  const source = normalize(original);
  const full = normalize(fullZh);
  if (!/\p{Script=Han}/u.test(shortZh)) issues.add("短题缺少中文");
  if (Array.from(shortZh.trim()).length > 60) issues.add("短题超过60字");
  if (!/\p{Script=Han}/u.test(full)) return [...issues, "完整译文缺少中文"];
  if (!source) return [...issues, "原文为空"];
  if (/\?$/.test(source) && !/[?？]|是否|能否|如何|怎样|多少|为何|哪些|什么|何时|何处|多大|哪种|吗/.test(full)) issues.add("完整译文丢失提问语气");
  if (source.length >= 120 && Array.from(full).length < source.length * .12)
    issues.add("完整译文疑似截断");
  const values = numbers(full);
  for (const n of numbers(source)) if (!values.has(n)) issues.add("核对数字 " + n);
  const units = quantities(full);
  for (const q of quantities(source)) if (!units.has(q)) issues.add("核对数值与单位 " + q);
  for (const [direction, expected] of [["N","北纬"],["S","南纬"],["E","东经"],["W","西经"]] as const) {
    const mark = new RegExp("°\\s*" + direction + "\\b", "i");
    if (mark.test(source) && !mark.test(full) && !full.includes(expected)) issues.add("核对经纬方向 " + expected);
  }
  for (const [i, month] of months.entries()) {
    if (!new RegExp("\\b" + month + "\\b").test(source) || (month === "May" && source.startsWith("May "))) continue;
    const m = i + 1;
    if (!full.includes(month) && !new RegExp("(?<!\\d)0?" + m + "\\s*(?:月|(?:至|到|~)\\s*\\d{1,2}\\s*月)|[./-]0?" + m + "[./-]").test(full)) issues.add("核对月份 " + m + "月");
  }
  const identifiers = source.match(/\b(?:Mw(?=\s*\d)|(?:GRACE-FO|(?:PM|RCP|SSP|COARE)\d+(?:\.\d+)?|[A-Z][A-Z0-9]{2,}s?|O2|O3|InSAR|LiDAR|pH|UK)\b)/g) ?? [];
  for (const raw of new Set(identifiers)) {
    const id = raw.replace(/s$/, "");
    if (new RegExp("(?<![a-zA-Z0-9])" + id.replaceAll(".", "\\.") + (id === "Mw" ? "(?![A-Za-z])" : "s?(?![A-Za-z0-9])"), "i").test(full)) continue;
    if (!equivalents.get(id)?.some(zh => full.includes(zh))) issues.add("核对术语 " + id);
  }
  for (const [en, zh, label] of named) if (en.test(source) && !en.test(full) && !zh.test(full)) issues.add("核对专名 " + label);
  if (/\b(?:not|never|without|cannot)\b/i.test(source) &&
      !/不|没|无|未|否则|否认|难以|缺少|排除|除外|避免|免于|并非|而非|以外|之外|\b(?:not|never|without|cannot)\b/i.test(full)) issues.add("核对否定语义");
  for (const [a,b,x,y,name] of opposing) {
    if (a.test(source) !== b.test(source) && x.test(full) !== y.test(full) && a.test(source) !== x.test(full))
      issues.add("核对" + name + "方向");
  }
  return [...issues];
}
