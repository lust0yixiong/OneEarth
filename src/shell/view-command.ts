import type { SurfaceState } from "./context";

type Focus = Pick<SurfaceState,"layout"|"active"|"previewOpen">;
export function focusedSlot(shell: Focus) {
  // Empty string permits inline results. A preview suspends all implicit targets.
  if (shell.previewOpen) return null;
  return shell.layout === "chat" ? "" : shell.active;
}

export function currentRowScopes(shell: Focus & Pick<SurfaceState,"rowScopes">) {
  const id = focusedSlot(shell);
  if (id === null) return [];
  const readers = id ? [shell.rowScopes.get(id)] : shell.rowScopes.values();
  return Array.from(readers, read => read?.()).filter(value => value !== undefined);
}

// Restrict local commands to reversible changes in a single displayed result.
// Research requests, explicit scopes, quotes and edits keep the normal runtime path.
export function viewCommand(shell: SurfaceState, text: string): "pass" | "changed" | "missing" | "ambiguous" {
  const q = text.replace(/\s/g, "").replace(/[。！!]+$/, "");
  const style =
    /^(?:请|帮我)?(?:将|把)?(?:这张图|此图|图表|它)?(?:切换到|切换为|切成|改为|改成|换回|换成)(柱状图|折线图)$/.exec(
      q,
    );
  const table = /^(?:请)?(?:打开|查看|切到)(?:这张图的)?(?:数据表|逐时表)$/.test(q);
  const plot = /^(?:请)?(?:用选中的?行绘图|查看图表|绘制图表)$/.test(q);
  const material =
    /^(?:请)?(?:打开|查看|看)第([1-9]\d{0,2}|[一二三四五六七八九十])(?:份|项|个)(材料|资料|数据集)?$/.exec(q);
  const back = /^(?:请)?(?:返回|回到)(?:材料|资料|数据集)?列表$/.test(q);
  if (!style && !table && !plot && !material && !back) return "pass";
  if (shell.previewOpen || document.querySelector(".workbench-preview:not([hidden])")) return "pass";
  const controls = material || back ? shell.materialControls : shell.chartControls;
  const focused = focusedSlot(shell);
  const targets = [...controls.keys()].filter((id) => {
    const v = shell.readings.get(id)?.();
    if (!v || v.placement === "background") return false;
    if ((material && v.kind !== "ResourceList") || (back && v.kind === "ResourceList")) return false;
    if (!material && !back && v.kind !== (plot ? "DataTable" : "Chart")) return false;
    if (v.placement === "canvas") return focused === id;
    return !focused && shell.layout !== "canvas";
  });
  if (!targets.length) return "pass";
  if (targets.length !== 1) return "ambiguous";
  const id = targets[0];
  if (material || back) {
    const index = material ? Number(material[1]) || " 一二三四五六七八九十".indexOf(material[1]) : 0;
    return shell.materialControls.get(id)?.(index, material?.[2] === "数据集") ? "changed" : "missing";
  }
  const action = table
    ? "table"
    : plot
      ? q.includes("选中")
        ? "selected"
        : "chart"
      : style?.[1] === "折线图"
        ? "line"
        : "bar";
  return shell.chartControls.get(id)?.(action) ? "changed" : "missing";
}
