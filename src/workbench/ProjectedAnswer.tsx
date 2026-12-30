import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Element, ElementContent, Root } from "hast";
import { accountSignal, canShowSource } from "../domain/account-runtime";
import { doiResolverUrl } from "../domain/paper-record";
import { ArchivedObject } from "./ArchivedObject";
import { Inline } from "./objects/ResearchObjectView";
import { researchObjectKey, type ObjectEvent, type ResearchObject } from "./objects/types";
import type { ProjectedCitation } from "./projected-objects";

type AnswerModel = {
  body: string;
  citations: readonly ProjectedCitation[];
  charts: readonly ResearchObject<"chart">[];
};
type AnswerInsert = { after: number; content: ReactNode };
const ignored = new Set(["a", "code", "pre", "button", "script", "style", "textarea"]);

function boundary(text: string, i: number) {
  return Number.isSafeInteger(i) && i >= 0 && i <= text.length &&
    !(i > 0 && /[\uD800-\uDBFF]/.test(text[i - 1]) && /[\uDC00-\uDFFF]/.test(text[i]));
}

/** Preserve the original citation whenever two verified ranges overlap. */
export function mergeProjectedCitations(body: string, archived: readonly ProjectedCitation[], added: readonly ProjectedCitation[] = []) {
  const result: ProjectedCitation[] = [];
  for (const citation of [...archived, ...added]) {
    const { start, end } = citation;
    if (!boundary(body, start) || !boundary(body, end) || start >= end || !body.slice(start, end).trim() ||
        result.some(other => other.start < end && start < other.end)) continue;
    result.push(citation);
  }
  return result.sort((a, b) => a.start - b.start);
}

/** Replace only verified offsets in plain Markdown text nodes; never guess positions. */
export function rehypeProjectedCitations(body: string, citations: readonly ProjectedCitation[], after?: number) {
  return () => (tree: Root) => {
    let slot = tree.children.length;
    // A closing marker may wrap another emphasis node. Never look through links or code.
    function hasEmphasisText(node: ElementContent): boolean {
      if (node.type === "element")
        return (node.tagName === "em" || node.tagName === "strong") && node.children.some(hasEmphasisText);
      const start = node.position?.start.offset, end = node.position?.end.offset;
      return node.type === "text" && !!node.value.trim() && start !== undefined && end !== undefined &&
        body.slice(start, end) === node.value;
    }
    function visit(parent: Element, rootIndex: number) {
      if (ignored.has(parent.tagName)) return;
      if (rootIndex >= 0 && after !== undefined && after === parent.position?.end.offset &&
          (parent.tagName === "strong" || parent.tagName === "em") && boundary(body, after) &&
          parent.children.some(hasEmphasisText)) {
        slot = rootIndex + 1;
      }
      parent.children = parent.children.flatMap((child): ElementContent[] => {
        if (child.type === "element") {
          visit(child, rootIndex);
          return [child];
        }
        const start = child.position?.start.offset, end = child.position?.end.offset;
        if (child.type !== "text" || start === undefined || end === undefined || body.slice(start, end) !== child.value) return [child];
        if (after !== undefined && start < after && after <= end && boundary(body, after) &&
            body.slice(start, after).trim() && rootIndex >= 0) slot = rootIndex + 1;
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
    for (const [index, child] of tree.children.entries()) {
      if (child.type !== "element") continue;
      if (after === 0 && slot === tree.children.length) slot = index + 1;
      visit(child, ["p", "ul", "ol"].includes(child.tagName) ? index : -1);
    }
    // Insert once at the root without splitting a paragraph, list, or Markdown document.
    if (after !== undefined) tree.children.splice(slot, 0, {
      type: "element", tagName: "div", properties: { dataAnswerInsert: "true" }, children: [],
    });
  };
}

function sameCitation(a: ProjectedCitation, b: ProjectedCitation) {
  return a.start === b.start && a.end === b.end && researchObjectKey(a.object) === researchObjectKey(b.object);
}

export function currentProjectedCitation(model: AnswerModel, selected?: ProjectedCitation) {
  if (selected) return model.citations.find(item => item.object.content.status === "ready" && sameCitation(item, selected));
}

const CitationContext = createContext<{
  model: AnswerModel;
  preview?: ProjectedCitation;
  insert?: AnswerInsert;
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

function AnswerBlock({ node, children }: { node?: Element; children?: ReactNode }) {
  const context = useContext(CitationContext);
  return node?.properties.dataAnswerInsert === "true" ? <>{context?.insert?.content}</> : <div>{children}</div>;
}

/** Only an authorized dataset source action can open the matching DOI resolver. */
export function projectedDatasetLink(object: ResearchObject) {
  if (object.ref.kind !== "dataset" || object.content.status !== "ready") return;
  const links = object.actions?.filter(action => action.kind === "source");
  if (links?.length !== 1) return;
  const { id, label, target } = links[0];
  if (!target?.startsWith("https://doi.org/") || /[\s\\?#]/u.test(target)) return;
  const href = doiResolverUrl(target);
  if (!href || !canShowSource(href)) return;
  // A normalized dot segment could redirect an otherwise valid-looking DOI
  // to another record. The producer supplies a canonical resolver URL.
  if (new URL(target).href !== target) return;
  // Dataset controls are object-level, not row actions. Keep the URL here.
  return { href, action: { id, label, kind: "source" as const } };
}

export function ProjectedAnswer({ model: original, url, citations, insert }: {
  model: AnswerModel; url: string; citations?: readonly ProjectedCitation[]; insert?: AnswerInsert;
}) {
  const model = useMemo(() => ({ ...original, citations: mergeProjectedCitations(original.body, original.citations, citations) }),
    [original, citations]);
  const [preview, setPreview] = useState<ProjectedCitation>();
  const [canvas, setCanvas] = useState<{ citation: ProjectedCitation; trigger: HTMLElement }>();
  const annotate = useMemo(() => rehypeProjectedCitations(model.body, model.citations, insert?.after), [model, insert?.after]);
  const selected = currentProjectedCitation(model, canvas?.citation);
  const activePreview = currentProjectedCitation(model, preview);
  const link = selected && projectedDatasetLink(selected.object);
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

  return <CitationContext.Provider value={{ model, insert, preview: selected ? undefined : activePreview, handle }}>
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
          div: AnswerBlock,
          img: ({ src, alt }) => typeof src === "string" && src ? <a href={src} data-external target="_blank" rel="noreferrer">{alt || "查看图片"} ↗</a> : null,
          table: ({ children }) => <div className="markdown-table"><table>{children}</table></div>,
        }}>{model.body}</Markdown>
    </article>
    {model.charts.map(object => <ArchivedObject key={researchObjectKey(object)} object={object} />)}
    {canvas && selected && <ArchivedObject key={researchObjectKey(selected.object)}
      object={{ ...selected.object, actions: link ? [link.action] : [] }}
      directCanvas={canvas.trigger} onClose={() => setCanvas(undefined)}
      onAction={action => link && action === link.action && !accountSignal.aborted ? () => {
        setCanvas(undefined);
        window.open(link.href, "_blank", "noopener,noreferrer");
      } : undefined} />}
  </CitationContext.Provider>;
}
