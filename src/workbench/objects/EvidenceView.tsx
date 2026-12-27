import { Actions, Note, Sections, type BodyProps } from "./primitives";
import type { EvidencePayload, EvidenceTab, EvidenceState } from "./types";

const tabs = { check: "核对", method: "方法", sources: "来源" } satisfies Record<EvidenceTab, string>;
const tabIds: readonly EvidenceTab[] = ["check", "method", "sources"];

export function EvidenceBody({ payload, mode, view, change, actions, invoke }: BodyProps & { payload: Readonly<EvidencePayload> }) {
  const state: EvidenceState = view?.kind === "evidence" ? view : { kind: "evidence" };
  const preview = mode === "inline";
  const canvas = mode === "canvas";
  const available = tabIds.filter(tab => payload.tabs?.[tab]?.length || tab === "sources" && payload.sources?.length);
  const selected = state.tab && available.includes(state.tab) ? state.tab : available[0];
  const sections = canvas ? (selected ? payload.tabs?.[selected] : undefined) : payload.tabs?.check;
  const sources = payload.sources?.filter(source => !state.sourceKind || source.kind === state.sourceKind) ?? [];
  const listed = !canvas && !sections?.length ? payload.sources?.slice(0, preview ? 1 : 4) ?? [] : [];

  return <>
    {payload.summary && <p className="oe-ro-text">{payload.summary}</p>}
    {canvas && available.length > 1 && <div className="oe-ro-switches" role="group" aria-label="依据视图">
      {available.map(tab => <button key={tab} type="button" className="oe-ro-control" aria-pressed={selected === tab}
        disabled={!change} onClick={() => change?.({ ...state, tab })}>{tabs[tab]}</button>)}
    </div>}
    {sections && <Sections sections={preview ? sections.slice(0, 1) : sections} />}
    {listed.length > 0 && <ul className="oe-ro-list">{listed.map(source => <li key={source.id}><div>
      <strong>{source.citationNumber === undefined ? "" : `[${source.citationNumber}] `}{source.title}</strong>
      {source.excerpt && <blockquote className="oe-ro-text">{source.excerpt}</blockquote>}
    </div>{!preview && <Actions actions={actions} invoke={invoke} target={source.id} />}</li>)}</ul>}
    {canvas && selected === "sources" && !!payload.sources?.length && <>
      {change && <label>来源类型 <select value={state.sourceKind ?? ""} onChange={event => {
        const kind = event.currentTarget.value;
        change({ ...state, sourceKind: kind === "paper" || kind === "web" ? kind : undefined });
      }}><option value="">全部</option><option value="paper">文献</option><option value="web">网页</option></select></label>}
      {sources.length ? <ul className="oe-ro-list">{sources.map(source => <li key={source.id}><div>
        <strong>{source.citationNumber === undefined ? "" : `[${source.citationNumber}] `}{source.title}</strong>
        {source.excerpt && <blockquote className="oe-ro-text">{source.excerpt}</blockquote>}
        <Actions actions={actions} invoke={invoke} target={source.id} />
      </div></li>)}</ul> : <Note>此原轮没有可显示的该类来源。</Note>}
    </>}
    {payload.limitation && <p className="oe-ro-note">{payload.limitation}</p>}
    {!payload.summary && !sections?.length && !listed.length && !(canvas && selected === "sources") && !payload.limitation &&
      <Note>原记录没有可显示的依据内容。</Note>}
    {!preview && <Actions actions={actions} invoke={invoke} kinds={canvas ? undefined : ["source", "related", "copy", "download"]} />}
  </>;
}
