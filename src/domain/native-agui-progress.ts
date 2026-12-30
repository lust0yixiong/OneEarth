import type {RuntimePhase} from "./runtime-status";

/** Stable names in the public AG-UI progress projection. */
export const nativeAgUiStepLabels = {
  foreground: "已受理，正在准备",
  "preparing-model": "正在准备或等待模型答复",
  "finalizing-answer": "正在整理答复",
  "research-queued": "研究任务已排队",
  "research-executing": "正在执行研究",
  "discovery-wait": "正在等待发现服务",
  "source-read-wait": "正在等待读取来源",
  "discovery-unconfirmed": "资料检索受理待核实，已保留原任务，不会自动重发",
  "source-read-unconfirmed": "来源读取受理待核实，已保留原任务，不会自动重发",
  "executor-wait": "模型原结果待核实，可取消本轮",
  "workspace-wait": "正在等待原页面确认",
  "research-resuming": "正在继续原研究任务",
} as const;

/** Live events and a restored task must describe the same admission state. */
export function discoveryWaitLabel(phase?:RuntimePhase) {
  if (phase?.phase!=="waiting-discovery") return;
  const pending=phase.acceptance==="unconfirmed";
  if (phase.operation==="read") return nativeAgUiStepLabels[pending?"source-read-unconfirmed":"source-read-wait"];
  if (phase.operation==="discover"||phase.operation===undefined)
    return nativeAgUiStepLabels[pending && phase.operation==="discover"?"discovery-unconfirmed":"discovery-wait"];
}

export type NativeAgUiStep = keyof typeof nativeAgUiStepLabels;

export function nativeAgUiStepLabel(step: string): string | undefined {
  return Object.hasOwn(nativeAgUiStepLabels, step)
    ? nativeAgUiStepLabels[step as NativeAgUiStep]
    : undefined;
}
