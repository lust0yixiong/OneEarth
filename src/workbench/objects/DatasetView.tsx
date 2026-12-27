import { Actions, Fields, Note, Sections, type BodyProps } from "./primitives";
import type { DatasetChapter, DatasetPayload, DatasetState } from "./types";

const chapters = { overview: "概览", structure: "结构", sample: "样本", research: "研究与证据" } satisfies Record<DatasetChapter, string>;
const chapterIds: readonly DatasetChapter[] = ["overview", "structure", "sample", "research"];

export function DatasetBody({ payload, mode, view, change, actions, invoke }: BodyProps & { payload: Readonly<DatasetPayload> }) {
  const state: DatasetState = view?.kind === "dataset" ? view : { kind: "dataset" };
  const preview = mode === "inline";
  const canvas = mode === "canvas";
  const available = chapterIds.filter(id => payload.chapters?.[id]?.length ||
    id === "overview" && (payload.summary || payload.metadata?.length || payload.access));
  const chosen = state.chapter && available.includes(state.chapter) ? state.chapter : available[0];
  const overview = !canvas || chosen === "overview";
  const chaptersToRead = canvas ? (chosen ? [chosen] : []) : ["overview", "structure"] as const;
  return <>
    {canvas && available.length > 1 && <div className="oe-ro-switches" role="group" aria-label="数据集章节">
      {available.map(chapter => <button key={chapter} type="button" className="oe-ro-control" aria-pressed={chosen === chapter}
        disabled={!change} onClick={() => change?.({ ...state, chapter })}>{chapters[chapter]}</button>)}
    </div>}
    {overview && !preview && <>
      {payload.access && <p className="oe-ro-note">{payload.access}</p>}
      <Actions actions={actions} invoke={invoke} kinds={["acquire"]} />
    </>}
    {overview && <>
      {payload.summary && <p className="oe-ro-text">{payload.summary}</p>}
      {payload.metadata && <Fields fields={preview ? payload.metadata.slice(0, 4) : payload.metadata} />}
    </>}
    {preview && !payload.summary && !payload.metadata?.length && chosen && <Sections sections={payload.chapters?.[chosen]?.slice(0, 1) ?? []} />}
    {!preview && chaptersToRead.map(chapter => <Sections key={chapter} sections={payload.chapters?.[chapter] ?? []} />)}
    {!available.length && <Note>原记录没有可显示的数据集详情。</Note>}
    {!preview && <Actions actions={actions} invoke={invoke} kinds={canvas ? ["related", "source", "copy", "download", "map", "open", "cite"]
      : ["related", "source", "copy", "download"]} />}
  </>;
}
