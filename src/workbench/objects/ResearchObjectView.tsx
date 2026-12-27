import { useId } from "react";
import { ArrowLeft, ArrowUpRight, Check, ChevronDown, ChevronUp, Maximize2, Minimize2 } from "lucide-react";
import { ChartBody } from "./Chart";
import { TableBody } from "./DataTable";
import { ResourceBody } from "./ResourceList";
import { DatasetBody } from "./DatasetView";
import { EvidenceBody } from "./EvidenceView";
import { DocumentBody } from "./DocumentView";
import { WebBody } from "./WebView";
import { InlineShell } from "./Inline";
import { Note, type BodyProps } from "./primitives";
import { isObjectKind, researchObjectKey, type InlineProps, type ObjectIntent, type ResearchObject, type ResearchObjectProps } from "./types";

const kindTitles = { chart: "图表", table: "数据表", resources: "研究材料列表", dataset: "数据集",
  evidence: "研究依据", document: "文档阅读", web: "网页来源" } as const;
const notes = { missing: "原记录没有可显示的内容。", denied: "当前无权查看此对象。", unknown: "当前无法核实此对象的内容。" } as const;

function ObjectBody({ object, ...props }: BodyProps & { object: ResearchObject }) {
  if (object.content.status !== "ready") return <Note>{notes[object.content.status]}</Note>;
  if (isObjectKind(object, "chart") && object.content.status === "ready") return <ChartBody {...props} payload={object.content.payload} />;
  if (isObjectKind(object, "table") && object.content.status === "ready") return <TableBody {...props} payload={object.content.payload} />;
  if (isObjectKind(object, "resources") && object.content.status === "ready") return <ResourceBody {...props} payload={object.content.payload} />;
  if (isObjectKind(object, "dataset") && object.content.status === "ready") return <DatasetBody {...props} payload={object.content.payload} />;
  if (isObjectKind(object, "evidence") && object.content.status === "ready") return <EvidenceBody {...props} payload={object.content.payload} />;
  if (isObjectKind(object, "document") && object.content.status === "ready") return <DocumentBody {...props} payload={object.content.payload} />;
  if (isObjectKind(object, "web") && object.content.status === "ready") return <WebBody {...props} payload={object.content.payload} />;
  return null;
}

export function ResearchObjectView({ object, mode, view, fullscreen = false, inline, onEvent }: ResearchObjectProps) {
  const id = useId();
  const key = researchObjectKey(object);
  const { ref, origin, content } = object;
  const available = content.status === "ready";
  const format = isObjectKind(object, "document") && object.content.status === "ready"
    ? (object.content.payload.format === "pdf" ? "PDF" : "Markdown") : undefined;
  const redacted = content.status === "denied" || content.status === "unknown";
  const title = redacted ? kindTitles[ref.kind] : object.title || kindTitles[ref.kind];
  const source = available ? object.source : undefined;
  const emit = onEvent && ((event: ObjectIntent) => onEvent({ ...event, ref, origin }));
  const canvas = mode === "canvas";
  const expanded = mode === "expanded";
  const actions = available ? object.actions ?? [] : [];

  if (mode === "inline") return <InlineShell key={key} title={title} label={redacted ? title : inline?.label ?? title}
    open={inline?.open ?? false} available={available} emit={emit}>
    {source && <p className="oe-ro-source">{source}</p>}
    <ObjectBody object={object} mode="inline" view={view} actions={[]} />
  </InlineShell>;

  const Fullscreen = fullscreen ? Minimize2 : Maximize2;
  return <section className="oe-ro oe-ro-card" data-mode={mode} aria-labelledby={id}
    onKeyDown={event => {
      if (event.defaultPrevented || event.key !== "Escape" || !emit) return;
      const target = event.target;
      const menu = target instanceof Element ? target.closest("details[open]") : null;
      if (menu instanceof HTMLDetailsElement) {
        event.preventDefault(); event.stopPropagation();
        menu.open = false; menu.querySelector("summary")?.focus();
        return;
      }
      if (target instanceof Element && target.closest("input,select,textarea")) return;
      if (!canvas && !expanded) return;
      event.preventDefault(); event.stopPropagation();
      if (canvas && fullscreen) emit({ type: "fullscreen", active: false });
      else emit({ type: "return", from: mode });
    }}>
    <header className="oe-ro-header">
      {canvas && emit && <button type="button" className="oe-ro-icon" aria-label="返回" title="返回" onClick={() => emit({ type: "return", from: "canvas" })}>
        <ArrowLeft aria-hidden="true" /></button>}
      <h3 id={id} title={title}>{title}</h3>
      {format && <span className="oe-ro-status">{format}</span>}
      {available && !canvas && <Check className="oe-ro-ready" role="img" aria-label="可查看" />}
      {!available && mode === "compact" && <span className="oe-ro-status" role="status">{notes[content.status]}</span>}
      {available && emit && !canvas && <>
        <button type="button" className="oe-ro-icon" aria-expanded={expanded} aria-controls={expanded ? `${id}-content` : undefined}
          aria-label={expanded ? "收起" : "展开"} title={expanded ? "收起" : "展开"} onClick={event => expanded
            ? emit({ type: "return", from: "expanded" }) : emit({ type: "open", from: mode, mode: "expanded", trigger: event.currentTarget })}>
          {expanded ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}</button>
        <button type="button" className="oe-ro-icon" aria-label="打开画布" title="打开画布"
          onClick={event => emit({ type: "open", from: mode, mode: "canvas", trigger: event.currentTarget })}><ArrowUpRight aria-hidden="true" /></button>
      </>}
      {(available || fullscreen) && emit && canvas && <button type="button" className="oe-ro-icon" aria-pressed={fullscreen}
        aria-label={fullscreen ? "退出全屏" : "全屏"} title={fullscreen ? "退出全屏" : "全屏"}
        onClick={() => emit({ type: "fullscreen", active: !fullscreen })}><Fullscreen aria-hidden="true" /></button>}
    </header>
    {mode !== "compact" && <div className="oe-ro-body" id={`${id}-content`} key={key}>
      <ObjectBody object={object} mode={mode} view={view} actions={actions}
        change={available && emit ? next => emit({ type: "view-change", view: next }) : undefined}
        invoke={available && emit ? (action, selection) => emit({ type: "action", actionId: action.id, target: action.target, selection }) : undefined} />
      {source && <p className="oe-ro-source">{source}</p>}
    </div>}
  </section>;
}

export function Inline({ object, label, open, view, onEvent }: InlineProps) {
  return <ResearchObjectView object={object} mode="inline" inline={{ label, open }} view={view} onEvent={onEvent} />;
}

export function Chart(props: ResearchObjectProps<"chart">) { return <ResearchObjectView {...props} />; }
export function DataTable(props: ResearchObjectProps<"table">) { return <ResearchObjectView {...props} />; }
export function ResourceList(props: ResearchObjectProps<"resources">) { return <ResearchObjectView {...props} />; }
export function DatasetView(props: ResearchObjectProps<"dataset">) { return <ResearchObjectView {...props} />; }
export function EvidenceView(props: ResearchObjectProps<"evidence">) { return <ResearchObjectView {...props} />; }
export function DocumentView(props: ResearchObjectProps<"document">) { return <ResearchObjectView {...props} />; }
export function WebView(props: ResearchObjectProps<"web">) { return <ResearchObjectView {...props} />; }
