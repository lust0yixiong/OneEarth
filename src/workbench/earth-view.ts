import type { RuntimeActionReceipt } from "../domain/runtime-action";

export type EarthView = "edge" | "split" | "wide";

// Only a standalone view command is local. A question containing a place,
// qualifier or other research intent must continue through the model.
export function earthCommand(text:string): EarthView | undefined {
  const command = text.trim().replace(/[。！!，,\s]+$/u, "").replace(/^请(?:帮我)?/u, "");
  if (/^(?:在(?:地图|地球)上(?:看|看一看|看看|查看|显示)(?:一下)?|(?:展开|打开|显示)(?:数据)?(?:地球|地图))$/u.test(command)) return "split";
  if (/^(?:收起(?:地球|地图)|返回对话|专注阅读)$/u.test(command)) return "edge";
  if (/^(?:全屏(?:显示)?(?:地图|地球)|放大到全屏)$/u.test(command)) return "wide";
}

export function arrivedCamera(receipts?: readonly RuntimeActionReceipt[]) {
  const last = receipts?.slice().reverse().find(item => item.capability === "navigate_map");
  if (last?.capability !== "navigate_map" || last.status !== "complete" || last.result?.status !== "arrived") return;
  const c = last.result.resolution?.camera;
  if (!c || !Array.isArray(c.center) || c.center.length !== 2 || !c.center.every(Number.isFinite) ||
    Math.abs(c.center[0])>180 || Math.abs(c.center[1])>90 || !Number.isFinite(c.zoom) || c.zoom<1 || c.zoom>2200) return;
  return {center:c.center,zoom:c.zoom,animate:true};
}
