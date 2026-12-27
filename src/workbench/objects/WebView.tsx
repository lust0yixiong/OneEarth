import { Actions, Note, Sections, type BodyProps } from "./primitives";
import type { WebPayload, WebState } from "./types";

export function WebBody({ payload, mode, view, change, actions, invoke }: BodyProps & { payload: Readonly<WebPayload> }) {
  const state: WebState = view?.kind === "web" ? view : { kind: "web" };
  const preview = mode === "inline";
  const canvas = mode === "canvas";
  const sections = payload.sections ?? [];
  const selected = canvas && sections.find(section => section.id === state.sectionId);

  return <>
    {payload.site && <p className="oe-ro-source">{payload.site}</p>}
    {payload.summary && <p className="oe-ro-text">{payload.summary}</p>}
    {canvas && change && sections.length > 1 && <label>章节 <select value={selected ? selected.id : ""}
      onChange={event => change({ ...state, sectionId: event.currentTarget.value || undefined })}>
      <option value="">全部</option>{sections.map(section => <option key={section.id} value={section.id}>{section.title}</option>)}
    </select></label>}
    <Sections sections={selected ? [selected] : preview ? sections.slice(0, 1) : sections} />
    {payload.limitation && (canvas && change ? <>
      <button type="button" className="oe-ro-control" aria-expanded={!!state.showLimitation}
        onClick={() => change({ ...state, showLimitation: !state.showLimitation })}>阅读限制</button>
      {state.showLimitation && <p className="oe-ro-note">{payload.limitation}</p>}
    </> : <p className="oe-ro-note">{payload.limitation}</p>)}
    {!payload.summary && !sections.length && <Note>原记录没有可显示的网页摘录。</Note>}
    {!preview && <Actions actions={actions} invoke={invoke} kinds={canvas ? undefined : ["source", "open", "copy", "related"]}
      selection={selected ? { sectionId: selected.id } : undefined} />}
  </>;
}
