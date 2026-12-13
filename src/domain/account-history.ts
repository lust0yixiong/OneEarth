export const accountHistoryPath = "/api/account/history";
export interface AccountHistory {
  records: {runId: string; updated: number}[];
}
export interface RunAccess {
  runId: string;
  accessKey: string;
  expiresAt: number;
}
