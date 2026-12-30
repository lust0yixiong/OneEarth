import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Bookmark, BookmarkCheck, ChevronRight, RotateCw, X } from "lucide-react";
import { accountKey, accountSignal } from "../domain/account-runtime";
import { readStudyValue, writeStudyValue } from "./study-storage";
import { accessSections, type AccessPage, type AccessSection } from "../domain/data-access";
import { readAccessPage } from "../domain/data-access-client";
import { paperId } from "../domain/paper-record";
import { sectionReady } from "./discovery-summary";

// Store only a route back to an item. Never persist titles, source URLs,
// permission grants, text snippets or the server's evidence payload.
export type SetReference = {
  id: string;
  query: string;
  section: "clues" | "entities";
  version: string | null;
};
type Candidate = { ref: SetReference; title: string };
type Lookup = { titles: Map<string, string>; failed: boolean };
const storagePrefix = "oneearth/v2.1/research-set/";
const batchSize = 60;

function permittedId(id: unknown, section: unknown): id is string {
  return typeof id === "string" && (section === "clues" ? paperId(id)
    : section === "entities" && /^haina:\d{1,32}$/.test(id));
}

export function parseSetReferences(raw: string | null): SetReference[] {
  if (!raw || raw.length > 5_000_000) return [];
  try {
    const rows: unknown = JSON.parse(raw);
    if (!Array.isArray(rows)) return [];
    const checked = new Map<string, SetReference>();
    for (const ref of rows) {
      if (!ref || !permittedId(ref.id, ref.section) ||
          typeof ref.query !== "string" || !ref.query.trim() || ref.query.length > 1000 ||
          !(ref.version === null || typeof ref.version === "string" && ref.version.length <= 500)) continue;
      checked.set(ref.id, { id: ref.id, section: ref.section, query: ref.query.trim(), version: ref.version });
    }
    return [...checked.values()];
  } catch { return []; }
}

function loadSet(key: string) {
  try { return parseSetReferences(readStudyValue(key)); }
  catch { return []; }
}

export function setCandidates(query: string | undefined, page: AccessPage | undefined, section: AccessSection): Candidate[] {
  if (!page || !query?.trim() || query.length > 1000 || section === "timely" || !sectionReady(page, section)) return [];
  return page.rows.flatMap(({ asset }) => permittedId(asset.id, section) && asset.title.trim()
    ? [{ ref: { id: asset.id, query: query.trim(), section, version: asset.version ?? null }, title: asset.title }]
    : []);
}

// Revisit through the existing account-bound catalogue. The saved ID does not
// authorize reading, exporting, or using anything as a model attachment.
export async function resolveSetReferences(items: SetReference[], signal: AbortSignal, read = readAccessPage): Promise<Lookup> {
  const titles = new Map<string, string>();
  let failed = false;
  for (const section of ["clues", "entities"] as const) {
    const entries = items.filter(item => item.section === section);
    for (let offset = 0; offset < entries.length; offset += batchSize) {
      signal.throwIfAborted();
      const batch = entries.slice(offset, offset + batchSize);
      const expected = new Map(batch.map(ref => [ref.id, ref]));
      try {
        const page = await read({ section, source: "", type: "", query: "", page: 0, limit: batchSize,
          savedIds: batch.map(ref => ref.id) }, signal);
        signal.throwIfAborted();
        if (!sectionReady(page, section)) { failed = true; continue; }
        for (const { asset } of page.rows) {
          const ref = expected.get(asset.id);
          if (ref && (asset.version ?? null) === ref.version && asset.title.trim()) titles.set(ref.id, asset.title);
        }
      } catch {
        signal.throwIfAborted();
        failed = true;
      }
    }
  }
  return { titles, failed };
}

export interface ResearchSetProps {
  conversation: string;
  query?: string;
  page?: AccessPage;
  section: AccessSection;
  onOpen: (id: string) => void;
  onReturn: (query: string, section: AccessSection) => void;
}

export function ResearchSet(props: ResearchSetProps) {
  return <SessionSet key={accountKey(props.conversation)} {...props} />;
}

function SessionSet({ conversation, query, page, section, onOpen, onReturn }: ResearchSetProps) {
  const storageKey = storagePrefix + conversation;
  const [saved, setSaved] = useState(() => loadSet(storageKey));
  const [alert, setAlert] = useState("");
  const [panel, setPanel] = useState<"current" | "saved">();
  const [retry, setRetry] = useState(0);
  const [lookup, setLookup] = useState<Lookup>();
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const candidates = useMemo(() => setCandidates(query, page, section), [query, page, section]);
  const selected = useMemo(() => new Set(saved.map(row => row.id)), [saved]);
  const viewing = panel === "saved" || !candidates.length;

  const visible = panel !== undefined;
  useEffect(() => {
    const modal = dialog.current;
    if (!visible || !modal) return;
    if (!modal.open) modal.showModal();
    return () => { if (modal.open) modal.close(); };
  }, [visible]);

  useEffect(() => {
    if (!panel || !viewing || !saved.length) return;
    const token = new AbortController();
    const signal = AbortSignal.any([accountSignal, token.signal]);
    setLookup(undefined);
    const timeout = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
    void resolveSetReferences(saved, timeout).then(result => {
      if (!signal.aborted) setLookup(result);
    }).catch(() => {
      if (!signal.aborted) setLookup({ titles: new Map(), failed: true });
    });
    return () => token.abort();
  }, [panel, viewing, saved, retry]);

  function toggle(ref: SetReference) {
    if (accountSignal.aborted) return;
    const next = selected.has(ref.id) ? saved.filter(row => row.id !== ref.id) : [ref, ...saved];
    setSaved(next);
    try { if (!writeStudyValue(storageKey, JSON.stringify(next))) throw new Error(); setAlert(""); }
    catch { setAlert("本页修改未能保存，刷新后请重新核对。"); }
  }
  function close() {
    dialog.current?.close();
    setPanel(undefined);
    setLookup(undefined);
  }

  return <div className="oe-study-set">
    <button type="button" className="oe-set-toggle" ref={trigger} aria-haspopup="dialog" aria-controls={id} data-saved={saved.length > 0}
      aria-label={`研究集，已收藏 ${saved.length} 项`} title="研究集"
      onClick={() => setPanel(!saved.length && candidates.length ? "current" : "saved")}>
      <Bookmark size={17} aria-hidden="true" /><span>研究集</span><b>{saved.length}</b><ChevronRight size={15} aria-hidden="true" />
    </button>
    <dialog className="oe-set-dialog" id={id} ref={dialog} aria-labelledby={id+"-title"}
      onCancel={event => { event.preventDefault(); close(); trigger.current?.focus(); }}
      onClick={event => {
        if (event.target === event.currentTarget) {
          const { left, top, right, bottom } = event.currentTarget.getBoundingClientRect();
          if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) close();
        }
      }}>
      <header>
        <Bookmark size={18} aria-hidden="true" /><h2 id={id+"-title"}>研究集</h2>
        <button type="button" aria-label="关闭研究集" onClick={close}><X size={18} /></button>
      </header>
      <div className="oe-set-tools">
        <button type="button" aria-pressed={viewing} onClick={() => { setLookup(undefined); setPanel("saved"); setRetry(n => n + 1); }}>已收藏 {saved.length}</button>
        {!!candidates.length && <button type="button" aria-pressed={!viewing} onClick={() => setPanel("current")}>从本页添加</button>}
      </div>
      {alert && <p role="alert">{alert}</p>}
      {panel && <div className="oe-set-items" key={viewing ? "saved" : "current"}>
        {!viewing ? <ul>{candidates.map(({ ref, title }) =>
          <li key={ref.id}><button type="button" className="oe-set-choice" aria-pressed={selected.has(ref.id)}
            onClick={() => toggle(ref)}><span>{title}</span>{selected.has(ref.id) ? <BookmarkCheck size={18} /> : <Bookmark size={18} />}</button></li>)}</ul>
        : !saved.length ? <p>在检索结果里打开研究集，选择要收藏的资料。</p>
        : <>
          {!lookup && <p role="status">正在核对资料…</p>}
          {lookup && (lookup.failed || lookup.titles.size < saved.length) && <p role="status">
            部分资料暂时无法核实。<button type="button" className="v21-link" onClick={() => setRetry(n => n + 1)}><RotateCw size={14} />重试</button>
          </p>}
          <ul>{saved.map(ref => {
            const title = lookup?.titles.get(ref.id);
            return <li key={ref.id}><div className="oe-set-record">
              {title && ref.section === "clues" ?
                <button type="button" onClick={() => { close(); onOpen(ref.id); }}>{title}</button> :
                <strong>{title || accessSections[ref.section]}</strong>}
              <button type="button" className="oe-set-origin" onClick={() => { close(); onReturn(ref.query, ref.section); }}>
                <span>返回检索 · {ref.query}</span><ChevronRight size={14} /></button>
              </div>
              <button type="button" className="oe-set-remove" title="移出研究集" aria-label={`移出研究集 · ${title || ref.query}`}
                onClick={() => toggle(ref)}><X size={16} /></button></li>;
          })}</ul>
        </>}
      </div>}
      <footer>仅保存在当前标签页的研究会话中。收藏不会自动引用。</footer>
    </dialog>
  </div>;
}
