import { OneEarthLogo } from "./OneEarthLogo";
import { createContext, lazy, Suspense, useContext, useEffect, useRef, useState } from "react";
import { randomId } from "../domain/id";
import { CircleUserRound } from "lucide-react";
import type { AccountHistory } from "../domain/account-history";
import type { AccountSession, DeviceCode } from "../domain/account-session";
import { accountClient, accountPrefix, activateAccount, stopAccount } from "../domain/account-runtime";

import { invitePage } from "../domain/invite-admin";
const InviteAdmin = lazy(() => import("./InviteAdmin"));
const App = lazy(() => import("../App"));
const client = accountClient(window.fetch.bind(window));
const AccountMenuContext = createContext<(() => void) | null>(null);
const changeKey = "oneearth.account-change.v1";
const message = (error: unknown) => error instanceof Error && error.name === "Error" ? error.message : "暂时无法确认账号，请重试。";

export function AccountButton({ compact = false }: { compact?: boolean }) {
  const open = useContext(AccountMenuContext);
  return open && <button type="button" aria-label="账号" title="账号" onClick={open}>
    <CircleUserRound size={19}/>{!compact && <span>账号</span>}
  </button>;
}

function CompletedResearch() {
  const [records,setRecords] = useState<AccountHistory["records"]>();
  const [error,setError] = useState(false);
  const [attempt,retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]);
    setError(false);
    void import("../domain/runtime-client").then(({completedResearch}) => completedResearch(signal))
      .then(rows => { if (!controller.signal.aborted) setRecords(rows); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  },[attempt]);
  if (error) return <button onClick={() => retry(n => n+1)}>读取失败，重试</button>;
  if (!records?.length) return <p role="status">{records ? "暂无已完成的研究。" : "正在读取…"}</p>;
  return <ul>{records.map(({runId,updated}) => <li key={runId}>
    <a href={"?research="+runId}>
      <time dateTime={new Date(updated).toISOString()}>{new Date(updated).toLocaleString()}</time>
      <span>{runId.slice(0,8)}</span>
    </a>
  </li>)}</ul>;
}

function AccountMenu({ id, canManage, close, logout, device }: {
  canManage?: boolean;
  id: string; close: () => void; logout: () => void; device: () => Promise<DeviceCode>;
}) {
  const [historyOpen,setHistoryOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [code,setCode] = useState<DeviceCode>();
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  useEffect(() => {
    if (!code) return;
    const timer = setTimeout(() => { setCode(undefined); setError("换设备码已过期。"); }, code.expiresAt - Date.now());
    return () => clearTimeout(timer);
  }, [code]);
  return <dialog ref={dialog} className="account-card" onCancel={close} aria-label="账号管理">
    <h2>我的账号</h2><p>{id}</p>
    {canManage && <p><a href={invitePage}>邀请码管理</a></p>}
    <details onToggle={event => setHistoryOpen(event.currentTarget.open)}>
      <summary>已完成的研究</summary>
      {historyOpen && <CompletedResearch />}
    </details>
    {code ? <>
      <p>在新设备上输入此码即可登录，限用一次。请勿转发。</p>
      <code>{code.code}</code><p>有效至 {new Date(code.expiresAt).toLocaleString()}</p>
    </> : <button disabled={busy} onClick={async () => {
      setBusy(true); setError("");
      try { setCode(await device()); } catch (e) { setError(message(e)); } finally { setBusy(false); }
    }}>生成换设备码</button>}
    {error && <p role="alert">{error}</p>}
    <button disabled={busy} onClick={logout}>退出并切换账号</button>
    <p>此浏览器的其他标签页也会退出。</p>
    <button onClick={close}>关闭</button>
  </dialog>;
}

export function AccountGate() {
  const [session,setSession] = useState<AccountSession>();
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const [show,setShow] = useState(false);
  const current = useRef<AccountSession | undefined>(undefined);
  const channel = useRef<BroadcastChannel | null>(null);
  const active = useRef(new AbortController());
  const changing = useRef(false);
  const ended = useRef(false);

  function signal() { return AbortSignal.any([active.current.signal, AbortSignal.timeout(15000)]); }
  function notify() {
    channel.current?.postMessage("changed");
    try { localStorage.setItem(changeKey, randomId()); } catch { /* BroadcastChannel still works. */ }
  }
  function retire() {
    ended.current = true;
    active.current.abort();
    stopAccount();
    setShow(false);
    setSession(undefined);
    current.current = undefined;
  }
  function restart() {
    document.documentElement.dataset.accountLocked = "";
    retire();
    history.replaceState(null, "", location.pathname);
    location.reload();
  }
  function accept(next: AccountSession) {
    if (next.principal) {
      const key = accountPrefix(next.principal);
      if (history.state?.oneearthSession && history.state.oneearthOwner !== key)
        history.replaceState(null, "", location.pathname);
      activateAccount(next.principal, verify, () => verifying.current);
    }
    current.current = next;
    setSession(next);
  }
  const verifying = useRef<Promise<void> | undefined>(undefined);
  function verify() {
    if (changing.current || verifying.current || ended.current) return;
    verifying.current = checkSession().finally(() => { verifying.current = undefined; });
  }
  async function checkSession() {
    const before = current.current;
    try {
      const next = await client.session(signal());
      if (ended.current || changing.current || before !== current.current) return;
      if (!before) accept(next);
      else if (before.enabled !== next.enabled || before.canManageInvites !== next.canManageInvites ||
        accountPrefix(before.principal ?? undefined) !== accountPrefix(next.principal ?? undefined)) restart();
    } catch (e) {
      if (ended.current || changing.current || before !== current.current) return;
      if (before?.principal) {
        retire();
        delete document.documentElement.dataset.accountLocked;
      }
      setError(message(e));
    } finally {
      if (document.visibilityState === "visible" && !ended.current) delete document.documentElement.dataset.accountLocked;
    }
  }
  useEffect(() => {
    const changed = () => { if (!ended.current && current.current?.enabled !== false) restart(); };
    const storage = (event: StorageEvent) => { if (event.key === changeKey) changed(); };
    const hide = () => { if (current.current?.principal) document.documentElement.dataset.accountLocked = ""; };
    const visible = () => { if (document.hidden) hide(); else if (current.current?.enabled) void verify(); };
    const focus = () => { if (current.current?.enabled) void verify(); };
    const restore = (event: PageTransitionEvent) => { if (event.persisted) restart(); };
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel.current = new BroadcastChannel(changeKey);
        channel.current.onmessage = changed;
      } catch { /* Storage notifications and focus checks remain available. */ }
    }
    window.addEventListener("storage", storage);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restore);
    window.addEventListener("focus", focus, true);
    document.addEventListener("visibilitychange", visible, true);
    void verify();
    return () => {
      channel.current?.close();
      window.removeEventListener("storage", storage);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("focus", focus, true);
      document.removeEventListener("visibilitychange", visible, true);
    };
  }, []);
  async function redeem(code: string) {
    if (changing.current || !code) return;
    changing.current = true;
    setBusy(true); setError("");
    try {
      const next = await client.redeem(code, signal());
      if (ended.current) return;
      notify();
      accept(next);
    } catch (e) { setError(message(e)); }
    finally { changing.current = false; setBusy(false); }
  }
  async function logout() {
    if (changing.current) return;
    changing.current = true;
    retire();
    setBusy(true);
    try {
      await client.logout(AbortSignal.timeout(15000));
      notify();
      restart();
    } catch (e) {
      setError("退出未确认，请重新载入核对。"+message(e));
      delete document.documentElement.dataset.accountLocked;
    }
  }

  if (session && (!session.enabled || (session.principal && !session.backupCodes?.length))) {
    if (location.pathname.replace(/\/$/,"") === invitePage) {
      if (!session.canManageInvites || !session.principal) return <main className="account-entry">
        <section className="account-card"><h1>无管理权限</h1><p>仅限在服务器本机登录的指定管理员访问。</p><a href="/">返回工作台</a></section>
      </main>;
      return <Suspense fallback={<main className="loading-surface">正在打开邀请码管理…</main>}>
        <InviteAdmin logout={logout}/>
      </Suspense>;
    }
    return <AccountMenuContext.Provider value={session.enabled ? () => setShow(true) : null}>
      <Suspense fallback={<main className="loading-surface">正在打开工作区…</main>}><App /></Suspense>
      {show && session.principal && <AccountMenu id={session.principal.accountId} canManage={session.canManageInvites} close={() => setShow(false)}
        logout={logout} device={async () => {
          await verifying.current;
          try { return await client.deviceCode(signal()); }
          catch (e) { verify(); throw e; }
        }}/>}
    </AccountMenuContext.Provider>;
  }
  return <main className="account-entry"><section className="account-card">
    <OneEarthLogo width="128" />
    {session?.backupCodes?.length ? <>
      <h1>保存备用码</h1>
      <p>仅显示这一次。请离线妥善保存，每枚可登录一次。</p>
      <code>{session.backupCodes.join("\n")}</code>
      <button onClick={() => acceptSaved(session)}>已保存，进入工作区</button>
    </> : session ? <form onSubmit={event => {
      event.preventDefault();
      const input = event.currentTarget.elements.namedItem("code") as HTMLInputElement;
      const code = input.value.trim();
      input.value = "";
      void redeem(code);
    }}>
      <h1>输入代码</h1><p>使用邀请码、换设备码、备用码或恢复码登录。</p>
      <input name="code" aria-label="输入代码" autoComplete="off" autoCapitalize="none" spellCheck={false}
        required pattern=".*\S.*" disabled={busy} placeholder="输入代码" />
      <button disabled={busy}>{busy ? "正在核对…" : "登录"}</button>
    </form> : error ? <button onClick={() => location.reload()}>重新载入</button> :
      <p role="status">{busy ? "正在退出…" : "正在确认会话…"}</p>}
    {error && <p role="alert">{error}</p>}
  </section></main>;

  function acceptSaved({enabled,principal,canManageInvites}: AccountSession) {
    current.current = {enabled,principal,canManageInvites};
    setSession(current.current);
  }
}
