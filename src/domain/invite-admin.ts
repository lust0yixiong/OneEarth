export const invitePage = "/admin/invites";
export const inviteApi = "/api/admin/invites";
export const inviteHours = [1, 24, 72, 168, 720] as const;
export type InviteState = "available" | "used" | "expired" | "revoked";
export interface InviteRow {
  id: string;
  note: string;
  issuedAt: number | null;
  expiresAt: number;
  state: InviteState;
}
export const inviteNumber = (id: string) => "INV-" + id.padStart(6, "0");
