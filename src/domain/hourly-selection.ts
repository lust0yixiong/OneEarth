export const dataset = "era5-tp-20240916-cst-v1";
export type HourlySelection = {
  dataset: typeof dataset;
  cell: number;
  hour: number;
  method: "top" | "threshold" | "day" | "manual";
  count?: number;
  hours: number[];
};
export const initialSelection: HourlySelection = { dataset, cell: -1, hour: 14, method: "top", hours: [] };
export const shanghai = 19 * 49 + 30;
export const hours = Array.from({ length: 24 }, (_, h) => h);
export const clock = (h: number) => String(h).padStart(2, "0") + ":00";
export function validHourlySelection(v: unknown): v is HourlySelection {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const s = v as HourlySelection;
  return (
    Object.keys(s).every((k) => ["cell", "hour", "hours", "method", "dataset", "count"].includes(k)) &&
    s.dataset === dataset &&
    Number.isInteger(s.cell) &&
    s.cell >= -1 &&
    s.cell < 49 * 45 &&
    hours.includes(s.hour) &&
    ["top", "threshold", "day", "manual"].includes(s.method) &&
    (!("count" in s) || (s.method === "top" && Number.isInteger(s.count) && s.count! >= 1 && s.count! <= 24)) &&
    Array.isArray(s.hours) &&
    s.hours.length <= 24 &&
    s.hours.every((h) => hours.includes(h)) &&
    s.hours.length === new Set(s.hours).size &&
    (s.method === "manual" || !s.hours.length)
  );
}
export const coordinates = (i: number) =>
  i < 0
    ? "119.00–121.50°E，30.50–32.50°N"
    : (114 + (i % 49) / 4).toFixed(2) + "°E，" + (36 - Math.floor(i / 49) / 4).toFixed(2) + "°N";
export const place = (i: number) =>
  i < 0 ? "长三角 · 99 格点" : i === shanghai ? "上海附近 · 单格点" : "所选格点";
export const methods = {
  top: "雨量最大的 3 小时",
  threshold: "小时雨量 ≥ 5 mm",
  manual: "手选时段",
  day: "全天累计",
};

export function methodLabel(s: HourlySelection) {
  return s.method === "top" ? "雨量最大的 " + (s.count ?? 3) + " 小时" : methods[s.method];
}
export function changeMethod(s:HourlySelection,method:HourlySelection["method"]):HourlySelection {
  const {dataset,cell,hour}=s;
  return {dataset,cell,hour,method,hours:[]};
}
// Only unambiguous changes of the current rank limit are local actions.
// Comparisons, contiguous windows, and changes of place remain research questions.
export function requestedRank(s:HourlySelection,question:string):HourlySelection {
  const q=question.replace(/\s/g,"");
  const match=/^(?:请|帮我)?(?:(?:把|将)?(?:三个?小时|3个?小时|三个|3个)?(?:改为|改成|换成|取|计算|算一下|重新取|改取|只取)|(?:请)?(?:算|求))?((?:降水量|降雨量|雨量|雨)最大(?:的)?|(?:降水量|降雨量|雨量)前)?([1-9]\d?|[一二两三四五六七八九十])个?小时(?:的)?(?:累计降水量?|累计雨量|合计|总量)?[？?。！!]*$/.exec(q);
  if(!match || (!match[1] && (s.method!=="top" || !/改为|改成|换成|改取/.test(q))))return s;
  const n=Number(match[2]) || "零一二三四五六七八九十".indexOf(match[2].replace("两","二"));
  if(n<1 || n>24)return s;
  return {...changeMethod(s,"top"),count:n};
}
