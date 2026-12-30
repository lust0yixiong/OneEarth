import { OneEarthLogo } from "../components/OneEarthLogo";
import {AccountButton} from "../components/AccountGate";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUp, ArrowUpRight, Earth, History, X } from "lucide-react";
import {useChatHome,reloadChatHome} from "../components/use-chat-home";
import { isImeKey } from "../domain/ime-key";
import type { Coordinate } from "../domain/types";
import { AtlasMembers, type HoverGrid } from "./AtlasMembers";
import { HomeGrid, type GridPreview } from "./HomeGrid";
import { mountAtlas } from "./atlas.js";

export type EntryMaterial = {
  title: string;
  doi?: string;
  haina?: number;
  point?: Coordinate;
  area?: string;
  period?: string;
};
export type Study = {
  kind: "study";
  center: Coordinate;
  title: string;
  resources: EntryMaterial[];
  paper?: string;
  question?: string;
  date: string;
};
export type AtlasIndex = { revision: string; count: number };
export type Entry =
  | Study
  | { kind: "hourly"; center: Coordinate }
  | { kind: "ask"; q: string; center?: Coordinate }
  | { kind: "grid"; cell: string; index?: AtlasIndex; center: Coordinate }
  | { kind: "resume" | "earth" | "history" };
const examples = [
  ["青藏高原冰川", "青藏高原有哪些冰川质量平衡观测数据？请列出来源和观测时段。", [88, 32]],
  ["北海波浪观测", "北海长周期波浪观测用到了哪些数据？请给出论文依据。", [3, 56]],
] as const;
export function Start({
  visible,
  publication,
  enter,
  resume,
  busy,
  error,
}: {
  visible: boolean;
  publication?: string | null;
  enter: (entry: Entry) => void;
  resume: boolean;
  busy: boolean;
  error?: string | null;
}) {
  const root = useRef<HTMLDivElement>(null),
    atlas = useRef<ReturnType<typeof mountAtlas> | null>(null);
  const route = useRef(enter);
  route.current = enter;
  const home=useChatHome();
  const [more,expand]=useState(false);
  function draft(question:string) {
    const box=root.current?.querySelector<HTMLTextAreaElement>("#ask textarea");
    if(!box)return;
    box.value=question;
    box.dispatchEvent(new Event("input",{bubbles:true}));
    box.focus();
    box.setSelectionRange(question.length,question.length);
    expand(false);
  }
  const [grid, inspect] = useState<GridPreview | null>(null);
  const [hover, report] = useState<HoverGrid | null>(null);
  const [failed, fail] = useState(false),
    [attempt, retry] = useState(0);
  const ready = useRef(false);
  const [opened, initialize] = useState(visible);
  useEffect(() => {
    if (visible) initialize(true);
  }, [visible]);
  useEffect(() => {
    if (!opened) return;
    const ctrl = new AbortController();
    const read = async (file: string) => {
      const response = await fetch("/atlas/" + file + ".json", { signal: ctrl.signal });
      if (!response.ok) throw new Error(file);
      return response.json();
    };
    const curated = import.meta.env.VITE_ATLAS_STORIES === "1";
    Promise.all([curated ? read("catalog") : null, read("land"), curated ? read("questions") : []])
      .then(([snapshot, land, stories]) => {
        if (ctrl.signal.aborted || !root.current) return;
        atlas.current = mountAtlas(
          root.current,
          { snapshot, land, stories },
          (e: Entry) => route.current(e),
          report,
          inspect,
        );
        atlas.current.active(!root.current.hidden);
        ready.current = true;
      })
      .catch(() => {
        if (!ctrl.signal.aborted) fail(true);
      });
    return () => {
      ctrl.abort();
      atlas.current?.dispose();
      atlas.current = null;
      ready.current = false;
    };
  }, [attempt, opened]);
  useEffect(() => atlas.current?.active(visible), [visible]);
  useEffect(() => atlas.current?.verify(), [publication]);
  return (
    <div ref={root} className="oe-start" hidden={!visible} inert={busy} aria-busy={busy}>
      <header>
        <button id="replay" aria-label="重播地球开屏动画">
          <OneEarthLogo />
        </button>
        <nav>
          <AccountButton compact />
          {resume && (
            <button onClick={() => enter({ kind: "resume" })}>
              继续研究 <ArrowRight />
            </button>
          )}
          <button aria-label="历史会话" title="历史会话" onClick={() => enter({ kind: "history" })}>
            <History />
          </button>
          <button aria-label="数据地球" title="数据地球" onClick={() => enter({ kind: "earth" })}>
            <Earth />
          </button>
        </nav>
      </header>
      <main>
        {visible && grid && atlas.current && <HomeGrid key={grid.entry.cell} preview={grid}
          atlas={atlas.current} enter={enter} error={error}
          back={()=>{
            atlas.current?.closeGrid();
            root.current?.querySelector<HTMLCanvasElement>("#atlas")?.focus({preventScroll:true});
          }}/>}
        <section className="oe-welcome" hidden={!!grid}>
          <h1>
            让地球成为一个整体，<span>可被理解，可被计算。</span>
          </h1>
          <form
            id="ask"
            onSubmit={(e) => {
              e.preventDefault();
              const q = String(new FormData(e.currentTarget).get("question") || "").trim();
              if (!q || busy) return;
              if (ready.current) atlas.current?.submit();
              else enter({ kind: "ask", q });
            }}
          >
            <textarea
              name="question"
              rows={1}
              maxLength={1000}
              required
              aria-label="研究问题"
              placeholder="在Nano上开展地学数据工作"
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !isImeKey(e.nativeEvent)) {
                  if (e.nativeEvent.defaultPrevented) return;
                  e.preventDefault();
                  if (!e.currentTarget.form?.querySelector("#suggestions:not([hidden]) .selected"))
                    e.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <button id="scope" type="button" hidden />
            <button id="erase" type="button" hidden aria-label="清空问题">
              <X size={17} />
            </button>
            <button className="start-send" aria-label="发送研究问题">
              <ArrowUp size={23} />
            </button>
            <button id="evidence" type="button" hidden />
            <div id="suggestions" hidden />
          </form>
          <div className="oe-examples">
            <button onClick={() => enter({ kind: "hourly", center: [120.25, 31.5] })}>
              长三角逐时降水
              <ArrowUpRight />
            </button>
            {examples.map(([title, q, center]) => (
              <button key={title} onClick={() => enter({ kind: "ask", q, center: [...center] })}>
                {title}
                <ArrowUpRight />
              </button>
            ))}
          </div>
          <div className="oe-more">
            <button aria-expanded={more} aria-controls="oe-home-questions" onClick={()=>expand(!more)}>
              {more?"收起推荐问题":"更多研究问题"}<span aria-hidden="true">{more?"−":"+"}</span>
            </button>
            <div id="oe-home-questions" hidden={!more}>
              {home.config?.questions.map(q=><button key={q} onClick={()=>draft(q)}>{q}</button>)}
              {!home.config && (home.error?<button onClick={()=>void reloadChatHome()}>暂时无法读取，重试</button>:<span>正在读取推荐问题…</span>)}
              {home.config?.questions.length===0 && <span>暂无推荐问题</span>}
            </div>
          </div>
          {error && <p role="alert">{error}</p>}
        </section>
        <section className="globe-stage" id="stage" aria-label="数据地球">
          <div className="globe-backdrop" />
          <canvas
            id="atlas"
            tabIndex={0}
            aria-label="旋转数据地球。方向键旋转，空格暂停，回车查看中心网格，L 查看连线，I 打开当前研究。"
          />
          <button id="match" type="button" hidden />
          {visible && hover && <AtlasMembers target={hover} />}
          <section id="grid-card" className="grid-card" aria-hidden="true" />
          {failed && (
            <button
              className="start-retry"
              onClick={() => {
                fail(false);
                retry((n) => n + 1);
              }}
            >
              地球未加载，重新尝试
            </button>
          )}
        </section>
      </main>
    </div>
  );
}
