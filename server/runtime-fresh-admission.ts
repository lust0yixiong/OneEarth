export class RuntimeFreshAdmissionPaused extends Error {
  readonly status = 503;
  readonly code = "RUNTIME_FRESH_ADMISSION_PAUSED";

  constructor() {
    super("运行时暂停接收新的轮次和工作台动作。可继续查看、续答或取消已受理的任务。");
  }
}

export function runtimeFreshAdmissionOpen() {
  return process.env.ONEEARTH_RUNTIME_FRESH_ADMISSION_ENABLED !== "false";
}

export function assertRuntimeFreshAdmissionOpen() {
  if (!runtimeFreshAdmissionOpen()) throw new RuntimeFreshAdmissionPaused();
}
