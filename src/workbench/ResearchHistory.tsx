import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Archive, ArchiveRestore, Ellipsis, Pencil, Search, X } from "lucide-react";
import { accountSignal, hasAccount } from "../domain/account-runtime";
import { archiveResearch, listResearchHistory, renameResearch, type ResearchHistoryItem } from "../domain/research-history";

interface ResearchHistoryProps {
  conversation: string;
  home: boolean;
  busy: boolean;
  onNew: () => void;
  onRename?: (title: string) => void;
  onOpen: (id: string) => void;
}

// V2.1 kit/icons.json · new-chat and history.
function HistoryGlyph({ create = false }: { create?: boolean }) {
  return <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" stroke="currentColor"
    fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d={create ? "M4 6h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-5 3V6ZM12 7.5v6M9 10.5h6"
      : "M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2"} />
  </svg>;
}

export function ResearchHistory(props: ResearchHistoryProps) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return <>
    <div className="oe-history-tools" aria-hidden={open || undefined}>
      {!props.home && <button type="button" className="oe-history-create" title="新建研究" aria-label="新建研究"
        onClick={props.onNew} disabled={props.busy}><HistoryGlyph create /><span>新建研究</span></button>}
      <button type="button" ref={trigger} title="历史研究" aria-label="历史研究" aria-haspopup="dialog"
        aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(true)}>
        <HistoryGlyph /><span>历史研究</span>
      </button>
    </div>
    {open && <HistoryPanel {...props} id={id} close={() => {
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    }} />}
  </>;
}

function normalize(value: string) { return value.normalize("NFKC").toLowerCase(); }

export function filterResearchHistory(items: ResearchHistoryItem[], archived: boolean, query: string) {
  const words = normalize(query).trim().split(/\s+/);
  return items.filter(item => {
    if (item.archived !== archived) return false;
    if (!words[0]) return true;
    const text = normalize(item.title + "\n" + item.searchText);
    return words.every(word => text.includes(word));
  });
}

function timeLabel(timestamp: number) {
  const date = new Date(timestamp);
  const now = new Date();
  const day = date.toDateString() === now.toDateString() ? "今天"
    : date.toLocaleDateString("zh-CN", { year: date.getFullYear() === now.getFullYear() ? undefined : "numeric", month: "numeric", day: "numeric" });
  return day + " " + date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
}

function HistoryPanel({ conversation, busy, onNew, onOpen, onRename, id, close }: ResearchHistoryProps & {id: string; close: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const edit = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const [items, setItems] = useState<ResearchHistoryItem[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [archived, setArchived] = useState(false);
  const [query, setQuery] = useState("");
  const [actions, setActions] = useState<string>();
  const [name, setName] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useLayoutEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    const target = matchMedia("(pointer: coarse)").matches ? closeButton : search;
    target.current?.focus({ preventScroll: true });
    return () => modal.close();
  }, []);

  useEffect(() => {
    let active = true;
    setFailed(false);
    listResearchHistory().then(rows => {
      if (active && !accountSignal.aborted) setItems(rows);
    }).catch(() => { if (active && !accountSignal.aborted) setFailed(true); });
    return () => { active = false; };
  }, [attempt]);

  const editing = name !== undefined;
  const visible = filterResearchHistory(items ?? [], archived, query);
  useLayoutEffect(() => {
    if (editing) edit.current?.select();
    else if (actions) list.current?.querySelector(".oe-history-options")?.scrollIntoView({ block: "nearest" });
  }, [actions, editing]);
  useLayoutEffect(() => { if (list.current) list.current.scrollTop = 0; }, [query, archived]);

  function resetRow() {
    setActions(undefined);
    setName(undefined);
    setError("");
    setNotice("");
  }
  function collapse() {
    resetRow();
    requestAnimationFrame(() => { if (dialog.current?.open) opener.current?.focus({ preventScroll: true }); });
  }
  function leave() {
    dialog.current?.close();
    close();
  }
  function keydown(event: KeyboardEvent<HTMLDialogElement>) {
    event.stopPropagation();
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (saving) return;
      if (actions) collapse();
      else if (query) { setQuery(""); search.current?.focus(); }
      else leave();
    } else if (event.key === "Tab") {
      const targets = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("input:enabled,button:enabled"));
      const index = targets.indexOf(document.activeElement as HTMLElement);
      if (index < 0 || (event.shiftKey ? index === 0 : index === targets.length - 1)) {
        event.preventDefault();
        targets.at(event.shiftKey ? -1 : 0)?.focus();
      }
    }
  }
  async function change(item: ResearchHistoryItem) {
    if (saving || accountSignal.aborted) return;
    const next = name?.trim();
    if (next === "") return;
    setSaving(true);
    setError("");
    try {
      if (next !== undefined) { await renameResearch(item.id, next); if (conversation===item.id) onRename?.(next); }
      else await archiveResearch(item.id, !archived);
      // Always reread the redacted title and search text from the index.
      const updated = await listResearchHistory();
      if (!dialog.current?.open || accountSignal.aborted) return;
      setItems(updated);
      resetRow();
      setNotice(next !== undefined ? "研究已重命名" : archived ? "已移回最近研究" :
        item.id === conversation ? "已归档，当前研究仍可继续。" : "已移入已归档");
      requestAnimationFrame(() => {
        if (!dialog.current?.open) return;
        const destination = opener.current?.isConnected ? opener.current : dialog.current.querySelector<HTMLButtonElement>("[aria-pressed=true]");
        destination?.focus({ preventScroll: true });
      });
    } catch (reason) {
      if (!accountSignal.aborted) setError(reason instanceof Error && reason.message === "研究名称不能包含访问凭据。"
        ? "研究名称不能包含访问凭据。" : "未能确认更改，请重试。");
    } finally { setSaving(false); }
  }
  const disableOpen = busy || saving || editing;
  return <dialog ref={dialog} id={id} className="oe-set-dialog oe-history" aria-labelledby={id+"-title"}
    onKeyDown={keydown} onCancel={event => { event.preventDefault(); if (!saving) actions ? collapse() : leave(); }}
    onClick={event => {
      if (event.target !== event.currentTarget || saving) return;
      const box = event.currentTarget.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom)
        actions ? collapse() : leave();
    }}>
    <header>
      <h2 id={id+"-title"}>历史研究</h2>
      <button type="button" className="oe-history-new" disabled={disableOpen}
        onClick={() => { leave(); onNew(); }}><HistoryGlyph create />新建研究</button>
      <button type="button" ref={closeButton} disabled={saving} aria-label="关闭历史研究"
        onClick={leave}><X size={17} aria-hidden /></button>
    </header>
    <div className="oe-history-tools-row">
      <label className="oe-history-search">
        <Search aria-hidden size={17} />
        <input type="search" ref={search} placeholder="搜索标题或问题" aria-label="搜索研究记录" autoComplete="off"
          disabled={saving || editing} value={query} onChange={event => { resetRow(); setQuery(event.target.value); }} />
      </label>
      <div className="oe-set-tools" role="group" aria-label="研究分类">
        {["最近", "已归档"].map((label, index) => <button type="button" key={label}
          disabled={saving || editing} onClick={() => { resetRow(); setArchived(index === 1); }}
          aria-pressed={archived === (index === 1)}>{label}</button>)}
      </div>
    </div>
    {busy && <p role="status">当前操作完成后即可切换研究。</p>}
    {failed ? <p role="alert">暂时无法读取历史研究。<button className="v21-link" type="button" onClick={() => retry(v => v + 1)}>重试</button></p>
      : !items ? <p role="status">正在读取历史研究…</p>
      : !visible.length ? <p role="status">{query.trim() ? "没有匹配的研究。" : archived ? "暂无已归档研究。" : "暂无最近的研究。"}</p>
      : <ul className="oe-history-list" aria-label="研究记录" ref={list}>
        {visible.map(item => {
          const current = item.id === conversation;
          const expanded = actions === item.id;
          return <li key={item.id}>
            <div className="oe-history-row">
              <button className="oe-history-open" type="button" aria-label={item.title} aria-current={current || undefined}
                title={item.title} disabled={disableOpen} onClick={() => { leave(); onOpen(item.id); }}>
                <strong>{item.title}</strong>
                <span>{current && <b>当前研究</b>}{item.turns} 轮对话 · {timeLabel(item.updatedAt)}</span>
              </button>
              <button type="button" className="oe-workspace-icon-button" title="更多操作" aria-label={"更多操作 · "+item.title}
                disabled={saving || editing} aria-expanded={expanded} onClick={event => {
                  resetRow();
                  opener.current = event.currentTarget;
                  if (!expanded) setActions(item.id);
                }}><Ellipsis aria-hidden size={17} /></button>
            </div>
            {expanded && <div className="oe-history-options">
              {name !== undefined ? <form onSubmit={e => { e.preventDefault(); void change(item); }}>
                <input value={name} maxLength={80} aria-label="研究名称" ref={edit} disabled={saving}
                  autoComplete="off" onChange={e => { setName(e.target.value); setError(""); }} />
                <button type="button" disabled={saving} onClick={collapse}>取消</button>
                <button type="submit" className="v21-primary" disabled={saving || !name.trim() || name.length > 80}>保存</button>
              </form> : <>
                <button type="button" disabled={saving} onClick={() => setName(item.title)}><Pencil aria-hidden size={16} />重命名</button>
                <button type="button" disabled={saving} onClick={() => void change(item)}>
                  {archived ? <ArchiveRestore aria-hidden size={16} /> : <Archive aria-hidden size={16} />}
                  {archived ? "取消归档" : "归档"}
                </button>
              </>}
              {error && <span role="alert">{error}</span>}
            </div>}
          </li>;
        })}
      </ul>}
    <footer role="status">{notice || (hasAccount() ? "仅显示当前账号在此浏览器保存的研究。" : "研究和草稿保存在此浏览器中。")}</footer>
  </dialog>;
}
