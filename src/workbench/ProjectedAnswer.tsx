import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Element, ElementContent, Root } from "hast";
import { accountSignal } from "../domain/account-runtime";
import { ArchivedObject } from "./ArchivedObject";
import { Inline } from "./objects/ResearchObjectView";
import { researchObjectKey, type ObjectEvent } from "./objects/types";
import type { ProjectedCitation, projectedObjects } from "./projected-objects";

/** Replace only verified offsets in plain Markdown text nodes; never guess positions. */
export function rehypeProjectedCitations(body: string, citations: readonly ProjectedCitation[]) {
  return () => (tree: Root) => {
    function visit(parent: Element) {
      parent.children = parent.children.flatMap((child): ElementContent[] => {
        if (child.type === "element") {
          if (!["a", "code", "pre", "button", "script", "style"].includes(child.tagName)) visit(child);
          return [child];
        }
        const start = child.position?.start.offset, end = child.position?.end.offset;
        if (child.type !== "text" || start === undefined || end === undefined || body.slice(start, end) !== child.value) return [child];
        let cursor = start;
        const pieces: ElementContent[] = [];
        for (const [index, anchor] of citations.entries()) {
          if (anchor.start < cursor || anchor.end > end) continue;
          if (anchor.start > cursor) pieces.push({ type: "text", value: body.slice(cursor, anchor.start) });
          pieces.push({ type: "element", tagName: "span", properties: { dataAnswerAnchor: String(index) },
            children: [{ type: "text", value: body.slice(anchor.start, anchor.end) }] });
          cursor = anchor.end;
        }
        if (cursor === start) return [child];
        if (cursor < end) pieces.push({ type: "text", value: body.slice(cursor, end) });
        return pieces;
      });
    }
    for (const child of tree.children) if (child.type === "element") visit(child);
  };
}

function sameCitation(a: ProjectedCitation, b: ProjectedCitation) {
  return a.start === b.start && a.end === b.end && researchObjectKey(a.object) === researchObjectKey(b.object);
}

export function currentProjectedCitation(model: NonNullable<ReturnType<typeof projectedObjects>>, selected?: ProjectedCitation) {
  if (selected) return model.citations.find(item => sameCitation(item, selected));
}

const CitationContext = createContext<{
  model: NonNullable<ReturnType<typeof projectedObjects>>;
  preview?: ProjectedCitation;
  handle: (citation: ProjectedCitation, event: ObjectEvent) => void;
} | undefined>(undefined);

function AnswerSpan({ node, children }: { node?: Element; children?: ReactNode }) {
  const context = useContext(CitationContext);
  const index = node?.properties.dataAnswerAnchor;
  const citation = typeof index === "string" ? context?.model.citations[Number(index)] : undefined;
  if (!citation || !context) return <span>{children}</span>;
  return <Inline object={citation.object} label={context.model.body.slice(citation.start, citation.end)}
    open={!!context.preview && sameCitation(citation, context.preview)} onEvent={event => context.handle(citation, event)} />;
}

export function ProjectedAnswer({ model, url }: { model: NonNullable<ReturnType<typeof projectedObjects>>; url: string }) {
  const [preview, setPreview] = useState<ProjectedCitation>();
  const [canvas, setCanvas] = useState<{ citation: ProjectedCitation; trigger: HTMLElement }>();
  const annotate = useMemo(() => rehypeProjectedCitations(model.body, model.citations), [model]);
  const selected = currentProjectedCitation(model, canvas?.citation);
  const activePreview = currentProjectedCitation(model, preview);
  useEffect(() => {
    if (canvas && !selected) setCanvas(undefined);
    if (preview && !activePreview) setPreview(undefined);
  }, [canvas, selected, preview, activePreview]);

  function handle(citation: ProjectedCitation, event: ObjectEvent) {
    if (accountSignal.aborted || researchObjectKey(event) !== researchObjectKey(citation.object) ||
        !model.citations.some(item => sameCitation(item, citation))) return;
    if (event.type === "preview") setPreview(event.open ? citation : undefined);
    if (event.type === "open" && event.mode === "canvas") {
      setPreview(undefined);
      setCanvas({ citation, trigger: event.trigger });
    }
  }

  return <CitationContext.Provider value={{ model, preview: selected ? undefined : activePreview, handle }}>
    <article className="markdown-reading" data-source-kind="markdown">
      <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[annotate]} skipHtml
        urlTransform={raw => {
          try {
            const target = new URL(raw, url);
            return /^https?:$/.test(target.protocol) && !target.username && !target.password ? target.href : "";
          } catch { return ""; }
        }}
        components={{
          span: AnswerSpan,
          img: ({ src, alt }) => typeof src === "string" && src ? <a href={src} data-external target="_blank" rel="noreferrer">{alt || "查看图片"} ↗</a> : null,
          table: ({ children }) => <div className="markdown-table"><table>{children}</table></div>,
        }}>{model.body}</Markdown>
    </article>
    {model.charts.map(object => <ArchivedObject key={researchObjectKey(object)} object={object} />)}
    {canvas && selected && <ArchivedObject key={researchObjectKey(selected.object)} object={selected.object}
      directCanvas={canvas.trigger} onClose={() => setCanvas(undefined)} />}
  </CitationContext.Provider>;
}
