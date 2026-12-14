import {ActionIcon} from "./ActionIcon";
import { InlineObject } from "./InlineObject";
import { FocusView } from "./FocusView";
import type { ViewRef } from "../domain/research-surface";
import { useEffect, useLayoutEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Columns2,
  ArrowLeftRight,
  MoreHorizontal,
  type LucideIcon,
} from "lucide-react";
import { CopyButton } from "../components/RunDetails";
import { useSurface } from "./context";

export function exportFile(content: string, name: string, type = "text/plain;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export function Result({
  title,
  view,
  source,
  icon: Icon,
  children,
  tools,
  back,
  summary,
  download,
  downloadLabel = "下载",
  initial = true,
  origin,
  extra,
  stageActions = extra,
  cite,
  rowScope,
  preview,
  material,
  configure,
  bindSlot,
  retain = false,
}: {
  bindSlot?: (slot:string)=>void;
  retain?: boolean;
  preview?: { label: string; summary: string; content?: ReactNode; prefix?: string };
  material?: (index: number, datasets: boolean) => boolean;
  configure?: (action: import("./context").PlotCommand) => boolean;
  rowScope?: import("../domain/answer-selection").AnswerSelection | null;
  title: string;
  view: () => ViewRef;
  source: string;
  icon: LucideIcon;
  children: (full: boolean, move: () => void) => ReactNode;
  cite?: () => void;
  tools?: ReactNode;
  back?: () => void;
  summary?: string;
  download?: () => void;
  downloadLabel?: string;
  initial?: boolean;
  origin?: string;
  extra?: ReactNode;
  stageActions?: ReactNode;
}) {
  const shell = useSurface(),
    id = useId();
  useLayoutEffect(()=>{
    if(!bindSlot)return;
    bindSlot(id);
    return ()=>bindSlot("");
  },[bindSlot,id]);
  const [expanded, toggle] = useState(initial);
  const [toolsOpen, setToolsOpen] = useState(false);

  const position = shell?.slots.items.indexOf(id) ?? -1;
  const onStage = position >= 0;
  const pair = shell?.slots.items.length === 2;
  const fixed = shell?.slots.fixed.includes(id);
  const blocked = !onStage && shell?.slots.fixed.length === 2;
  const covered = pair && shell.single && shell.active !== id;
  useEffect(() => setToolsOpen(false), [onStage, covered]);
  const anchor = useRef<HTMLButtonElement>(null),
    body = useRef<HTMLDivElement>(null);
  const pos = useRef([0, 0]);
  // Keep one PDF worker or spatial list through host changes, including collapse.
  const retained = useRef<HTMLDivElement | null>(null);
  if (retain && (expanded || onStage) && !retained.current) {
    retained.current = document.createElement("div");
    retained.current.className = "oe-retained";
  }
  useLayoutEffect(() => {
    const node = retained.current;
    if (!retain) {
      retained.current = null;
      return;
    }
    if (!node || !body.current) return;
    body.current.append(node);
    return () => node.remove();
  }, [retain, expanded, position, shell?.layout, shell?.stage]);
  const full = !!(onStage && shell?.stage && shell.layout !== "chat");
  useLayoutEffect(() => {
    if (!shell) return;
    if (material && !covered && (full || expanded)) shell.materialControls.set(id, material);
    if (configure && !covered && (full || expanded))
      shell.chartControls.set(id, (command) => {
        const node = body.current;
        if (!node?.getClientRects().length || node.closest("[hidden],[inert]")) return false;
        return configure(command);
      });
    shell.readings.set(id, () => ({
      ...view(),
      ...(origin ? { answerId: origin } : {}),
      form: full ? "canvas" : expanded ? "expanded" : "compact",
      placement: full ? (covered ? "background" : "canvas") : expanded ? "inline" : "background",
    }));
    return () => {
      shell.readings.delete(id);
      shell.chartControls.delete(id);
      shell.materialControls.delete(id);
    };
  }, [id, shell, expanded, full, onStage, view, origin, material, configure, covered]);
  useLayoutEffect(() => {
    if (!shell || rowScope === undefined || covered || (!expanded && !full)) return;
    shell.rowScopes.set(id, () => {
      const node = body.current;
      if (!node || !node.getClientRects().length || node.closest("[hidden],[inert]")) return;
      const rect = node.getBoundingClientRect();
      const viewport = node.closest(".chat-scroll, #oe-stage")?.getBoundingClientRect();
      const top = Math.max(rect.top, viewport?.top ?? 0),
        bottom = Math.min(rect.bottom, viewport?.bottom ?? innerHeight);
      if (
        bottom <= top ||
        !node.contains(document.elementFromPoint(rect.x + rect.width / 2, (top + bottom) / 2))
      )
        return;
      return rowScope;
    });
    return () => {
      shell.rowScopes.delete(id);
    };
  }, [shell, id, expanded, full, covered, rowScope]);
  const returnLayout = useRef<"chat" | "both">("both");
  // Only explicit transfers move focus. A late result must not interrupt typing.
  function focusCanvas(target: string) {
    const previous = document.activeElement;
    requestAnimationFrame(() => {
      if (document.activeElement !== previous && document.activeElement !== document.body) return;
      const frame = Array.from(shell.stage?.children ?? []).find(el => el.getAttribute("data-slot") === target);
      frame?.querySelector<HTMLElement>(":scope > header")?.focus({ preventScroll: true });
    });
  }
  const open = () => {
    if (blocked) return;
    returnLayout.current = shell.layout === "chat" ? "chat" : "both";
    shell.show(id);
    focusCanvas(id);
    shell.layoutTo(innerWidth < 901 ? "canvas" : "both");
  };
  const close = () => {
    shell.place({ type: "close", id });
    if (!pair && shell.layout !== returnLayout.current) shell.layoutTo(returnLayout.current);
    if (pair && shell.layout === "canvas") return;
    const previous = document.activeElement;
    requestAnimationFrame(() => {
      // Do not steal focus if the user has already moved to the composer.
      if (
        document.activeElement === document.body ||
        (document.activeElement === previous && !previous?.closest("#oe-composer"))
      )
        anchor.current?.focus({ preventScroll: true });
    });
  };
  useEffect(() => {
    if (!full || shell.previewOpen || shell.active !== id || toolsOpen) return;

    const esc = (e: KeyboardEvent) => {
      if (
        !shell.stage?.hidden &&
        (shell.layout !== "canvas" || (!pair && innerWidth <= 900)) &&
        e.key === "Escape" &&
        !e.defaultPrevented &&
        !e.isComposing &&
        !document.querySelector('dialog[open], [role="dialog"]:not([hidden]), .session-history, .app-nav[data-compact-open="true"]')
      ) {
        e.preventDefault();
        close();
      }
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [full, shell?.layout, shell?.active, shell?.previewOpen, pair, toolsOpen]);
  useEffect(() => {
    if (body.current) {
      body.current.scrollTop = pos.current[0];
      body.current.scrollLeft = pos.current[1];
    }
  }, [full, expanded]);
  function render(stage: boolean) {
    const move = stage || full ? close : open;
    const show = stage || (!full && expanded);
    return (
      <section
        className={"oe-card result-frame" + (stage ? " in-stage" : "")}
        aria-label={title}
        data-object={view().kind}
        data-object-id={id}
        data-form={stage ? "canvas" : show ? "expanded" : "compact"}
        data-result-origin={origin}
        data-slot={stage ? id : undefined}
        data-focused={stage && pair && !shell.previewOpen && shell.active === id || undefined}
        data-covered={(stage && covered) || undefined}
        style={stage ? { order: position } : undefined}
        onFocusCapture={stage && !covered ? () => shell.place({ type: "focus", id }) : undefined}
        onPointerDown={stage && !covered ? () => shell.place({ type: "focus", id }) : undefined}
      >
        <header
          tabIndex={stage ? -1 : undefined}
          aria-label={stage ? "画布 · " + title : undefined}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setToolsOpen(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && !e.nativeEvent.isComposing && toolsOpen) {
              e.preventDefault();
              e.stopPropagation();
              setToolsOpen(false);
              e.currentTarget.querySelector<HTMLButtonElement>(".oe-tools-toggle")?.focus();
            }
          }}
        >
          {back && (show || !full) ? (
            <button title="返回" aria-label="返回" onClick={back}>
              <ArrowLeft />
            </button>
          ) : (
            <Icon />
          )}
          <b title={title} {...(shell && (!full || stage) ? shell.drag({ open: move, cite }) : {})}>
            {title}
          </b>
          {stage && tools}
          {!stage && full && <span className="canvas-status">画布中</span>}
          {!stage && !full && <Check aria-label="内容已加载" className="result-ready" />}
          {stage && (extra || download || summary) && (
            <button
              className="oe-tools-toggle"
              aria-label="结果操作"
              title="结果操作"
              aria-expanded={toolsOpen}
              onClick={() => setToolsOpen(!toolsOpen)}
            >
              <MoreHorizontal />
            </button>
          )}
          {stage && (
            <div className="result-actions" data-open={toolsOpen}>
              {stage && actions()}
              {stageActions}
            </div>
          )}
          {stage && (!pair || position === 0 || shell.single) && <FocusView label="结果" />}
          {stage && pair && shell.single && (
            <button
              title="切换对照结果"
              aria-label="切换对照结果"
              onClick={() => {
                const next = shell.slots.items[1 - position];
                shell.place({ type: "focus", id: next });
                focusCanvas(next);
              }}
            >
              <ArrowLeftRight />
            </button>
          )}
          {stage && (
            <button
              title={fixed ? "取消固定" : "固定此结果"}
              aria-label={fixed ? "取消固定" : "固定此结果"}
              aria-pressed={fixed}
              onClick={() => shell.place({ type: "pin", id })}
            >
              <ActionIcon name={fixed ? "unpin-result" : "pin-result"} />
            </button>
          )}
          {!stage && !full && shell?.active && !blocked && !shell.slots.fixed.length && (
            <button
              title="与画布结果对照"
              aria-label="与画布结果对照"
              onClick={() => {
                shell.place({ type: "pair", id });
                focusCanvas(id);
                shell.layoutTo("canvas");
              }}
            >
              <Columns2 />
            </button>
          )}
          {!stage && !full && (
            <button
              title={expanded ? "收起" : "展开"}
              aria-label={expanded ? "收起" : "展开"}
              aria-expanded={expanded}
              onClick={() => toggle(!expanded)}
            >
              {expanded ? <ChevronDown /> : <ChevronRight />}
            </button>
          )}
          {shell && (
            <button
              ref={stage ? undefined : anchor}
              aria-controls={stage ? undefined : "oe-stage"}
              disabled={!!blocked}
              title={
                blocked
                  ? "两个结果均已固定，请先取消一个固定"
                  : stage
                    ? "返回对话"
                    : full
                      ? "收回画布内容"
                      : "在画布中打开"
              }
              aria-label={stage ? "返回对话" : full ? "收回画布内容" : "在画布中打开"}
              onClick={move}
            >
              <ActionIcon name={stage || full ? "return-to-chat" : "open-canvas"} />
            </button>
          )}
        </header>
        {show && (
          <div
            className="oe-card-content"
            ref={body}
            onScroll={(e) => {
              pos.current = [e.currentTarget.scrollTop, e.currentTarget.scrollLeft];
            }}
          >
            {!retain && children(stage, move)}
          </div>
        )}
        {!stage && show && (
          <footer>
            <small title={source}>{source}</small>
            {extra && <div className="result-actions">{extra}</div>}
            {actions()}
          </footer>
        )}
      </section>
    );
  }
  function actions() {
    return (
      <>
        {summary && <CopyButton label="复制内容" text={summary} />}
        {download && (
          <button title={downloadLabel} aria-label={downloadLabel} onClick={download}>
            <Download />
          </button>
        )}
      </>
    );
  }
  return (
    <>
      {preview && (
        <div className="oe-origin">
          {preview.prefix}
          <InlineObject
            kind={view().kind}
            label={preview.label}
            summary={preview.summary}
            disabled={blocked}
            open={open}
          >
            {preview.content}
          </InlineObject>
        </div>
      )}
      {retain &&
        retained.current &&
        createPortal(children(full, full ? close : open), retained.current)}
      {render(false)}
      {full && createPortal(render(true), shell.stage!)}
    </>
  );
}
