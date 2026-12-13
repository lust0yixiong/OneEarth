export interface AccountPrincipal {
  accountId: string;
  workspaceId: string;
}

export interface AccountSession {
  enabled: boolean;
  principal: AccountPrincipal | null;
  backupCodes?: string[];
  canManageInvites?: boolean;
}

export interface AccountCodeRequest {
  code: string;
}

export interface DeviceCode {
  code: string;
  expiresAt: number;
}

export const workspaceHeader = "X-OneEarth-Workspace";
export const accountRoutes = {
  session: "/api/auth/session",
  redeem: "/api/auth/redeem",
  logout: "/api/auth/logout",
  deviceCode: "/api/auth/device-code",
} as const;
