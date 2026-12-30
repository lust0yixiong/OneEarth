import { accountRoutes, workspaceHeader, type AccountPrincipal, type AccountSession, type DeviceCode } from "./account-session";

// A document has one immutable owner. A change of owner always replaces the document.
let owner: AccountPrincipal | undefined;
const lifetime = new AbortController();
export function accountPrefix(principal?: AccountPrincipal) {
  return principal ? "oneearth.account." + encodeURIComponent(JSON.stringify([principal.accountId, principal.workspaceId])) + ":" : "";
}
export function currentAccount(){ return owner?{...owner}:undefined; }
export function hasAccount() { return owner !== undefined; }
export function canShowSource(url: string) {
  if (!owner) return true;
  try { return !new URL(url, location.href).pathname.startsWith("/api/constellations/"); }
  catch { return false; }
}
export function accountKey(key: string) { return accountPrefix(owner) + key; }
export function workspaceHeaders(): Record<string,string> {
  return owner ? { [workspaceHeader]: owner.workspaceId } : {};
}

export function scopedStorage(storage: Storage, prefix: string): Storage {
  if (!prefix) return storage;
  function keys() {
    const result: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(prefix)) result.push(key.slice(prefix.length));
    }
    return result;
  }
  return {
    get length() { return keys().length; },
    key: i => keys()[i] ?? null,
    getItem: key => storage.getItem(prefix + key),
    setItem: (key, value) => storage.setItem(prefix + key, value),
    removeItem: key => storage.removeItem(prefix + key),
    clear: () => keys().forEach(key => storage.removeItem(prefix + key)),
  };
}
export const accountLocal = () => scopedStorage(localStorage, accountPrefix(owner));
export const accountTab = () => scopedStorage(sessionStorage, accountPrefix(owner));

// Admit only at the actual API boundary, after any focus-triggered account check.
const preflight = new WeakMap<RequestInit, () => void>();
export function guardedChatFetch(url: RequestInfo | URL, init: RequestInit, commit: () => void) {
  if (hasAccount()) preflight.set(init, commit);
  else commit();
  return fetch(url, init);
}

export function boundFetch(send: typeof fetch, origin: string, workspace: string, lifetime: AbortSignal,
  recheck: () => void, checking?: () => Promise<void> | undefined): typeof fetch {
  return async (input, init) => {
    const request = input instanceof Request ? input : null;
    const url = new URL(request?.url ?? String(input), origin);
    if (url.origin !== origin || !url.pathname.startsWith("/api/")) return send(input, init);
    // Focus and visibility listeners can issue requests during the same event as revalidation.
    const pending = checking?.();
    if (pending) await pending;
    lifetime.throwIfAborted();
    const headers = new Headers(init?.headers ?? request?.headers);
    headers.set(workspaceHeader, workspace);
    const original = init?.signal ?? request?.signal;
    const signal = original ? AbortSignal.any([original, lifetime]) : lifetime;
    if (init) {
      const commit = preflight.get(init);
      preflight.delete(init);
      commit?.();
    }
    const response = await send(input, { ...init, headers, signal, mode: "same-origin", credentials: "same-origin",
      cache: "no-store", redirect: "error" });
    const validation = checking?.();
    if (validation) await validation;
    signal.throwIfAborted();
    if ([401,403,409].includes(response.status)) recheck();
    return response;
  };
}
export function activateAccount(principal: AccountPrincipal, recheck: () => void, checking: () => Promise<void> | undefined) {
  if (owner || lifetime.signal.aborted) throw Error("请重新加载工作区。");
  owner = { ...principal };
  window.fetch = boundFetch(window.fetch.bind(window), location.origin, owner.workspaceId, lifetime.signal, recheck, checking);
}
export function stopAccount() { lifetime.abort(); }
export const accountSignal = lifetime.signal;

const nonempty = (value: unknown): value is string => typeof value === "string" && !!value.trim();
export function parseSession(value: unknown): AccountSession {
  const data = value as AccountSession | null;
  const principal = data?.principal;
  if (!data || typeof data.enabled !== "boolean" ||
      (principal !== null && (!data.enabled || !nonempty(principal?.accountId) ||
        !nonempty(principal.workspaceId) || !/^[!-~]+$/.test(principal.workspaceId))) ||
      (data.backupCodes !== undefined && (!principal || !Array.isArray(data.backupCodes) || !data.backupCodes.every(nonempty))))
    throw Error("无法确认当前账号，请重试。");
  return data;
}

export function accountClient(send: typeof fetch) {
  async function request(action: keyof typeof accountRoutes, signal: AbortSignal, code?: string) {
    const response = await send(accountRoutes[action], {
      method: action === "session" ? "GET" : "POST",
      mode: "same-origin", credentials: "same-origin", cache: "no-store", redirect: "error", signal,
      headers: { ...(code === undefined ? {} : { "Content-Type": "application/json" }),
        ...(action === "logout" || action === "deviceCode" ? workspaceHeaders() : {}) },
      body: code === undefined ? undefined : JSON.stringify({ code }),
    });
    const data = await response.json().catch(() => null);
    signal.throwIfAborted();
    if (!response.ok) throw Error(nonempty(data?.error) ? data.error : "请求失败，请重试。");
    return data;
  }
  return {
    session: async (signal: AbortSignal) => parseSession(await request("session", signal)),
    redeem: async (code: string, signal: AbortSignal) => {
      const session = parseSession(await request("redeem", signal, code));
      if (!session.principal) throw Error("未能登录，请重新核对代码。");
      return session;
    },
    logout: async (signal: AbortSignal) => {
      if (parseSession(await request("logout", signal)).principal) throw Error("退出未完成，请重试。");
    },
    deviceCode: async (signal: AbortSignal): Promise<DeviceCode> => {
      const data = await request("deviceCode", signal);
      if (!nonempty(data?.code) || !Number.isSafeInteger(data.expiresAt) || data.expiresAt <= Date.now())
        throw Error("换设备码不可用，请重新生成。");
      return { code: data.code, expiresAt: data.expiresAt };
    },
  };
}
