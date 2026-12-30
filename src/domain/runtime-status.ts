/** Public lifecycle facts, never execution/lease authority. */
export type RuntimePhase={phase:"queued"|"executing"|"preparing-model"|"finalizing-answer"|"waiting-discovery"|"waiting-workspace"|"waiting-executor"|"resuming"|"cancel-pending"|"complete"|"failed"|"cancelled";operation?:"discover"|"read";acceptance?:"unconfirmed"};
export type RemoteStop={discoveryTaskId:string;state:"pending"|"confirmed"|"unconfirmed";remoteState?:string};
