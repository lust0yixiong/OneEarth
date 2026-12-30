import {readAccessPage} from "../domain/data-access-client";
import type {AccessRow} from "../domain/data-access";
import {desktopPlace} from "../shell/desktop-place";
import {ActionIcon} from "../shell/ActionIcon";
import {WorkbenchShelf,manualEntries,filterEntry,useWorkbenchPanel,type Entries} from "./WorkbenchShelf";
import {ComposerSources,ComposerControls,ComposerRack,HourlySelectionChip,useComposer} from "./Composer";
import {validComposerContext} from "../domain/composer-context";
import {plainEnter,referenceLabel,studyLabel,clearSubmitted,question as composerQuestion,snapshot as composerSnapshot,hourSelection} from "./composer-state";
import {Square} from "lucide-react";
import {currentRowScopes,viewCommand} from "../shell/view-command";
import {lazy as defer,Suspense as Pending} from "react";
import {validHourlySelection,methodLabel,requestedRank,place} from "../domain/hourly-selection";
const EvidenceView=defer(()=>import("../shell/EvidenceView").then(m=>({default:m.EvidenceView})));
const HourlyStats=defer(()=>import("../shell/Hourly").then(m=>({default:m.HourlyStats})));
const HourlyChart=defer(()=>import("../shell/Hourly").then(m=>({default:m.HourlyChart})));
import {StudyCard} from "../shell/StudyCard";
import {changeMethod} from "../domain/hourly-selection";
import {useSurface} from "../shell/Surface";
import {createPortal as intoShell} from "react-dom";
import {isImeKey} from "../domain/ime-key";
import {useResearchRegionView} from "./use-research-region-view";
import {discoveryWaitLabel,nativeAgUiStepLabels} from "../domain/native-agui-progress";
import {CatalogueResultCard} from "./CatalogueResultCard";
import {WorkspaceActionHistoryPanel} from "./WorkspaceActionHistoryPanel";
import {answerDeliveryLabel} from "../domain/research-delivery";
import {describeRemoteStops,type TaskLifecycle} from "../domain/task-lifecycle-client";
import { loadRemoteAssetIds } from "../domain/datasets";
import {QuestionScope} from "./QuestionScope";
import {ChatRunOperationsPanel,LiveDiscoverySlot} from "./ChatRunOperationsPanel";
import {WorkspaceDiscoveryMaterials} from "./WorkspaceDiscoveryMaterials";
import {readChatArchiveAccessKey} from "../domain/session-storage";
import {WorkspaceDiscoveryPanel} from "./WorkspaceDiscoveryPanel";
import type {WorkspaceDiscoveryReference,WorkspaceDiscoveryRunReference} from "../domain/workspace-discovery";
import {ObservationCatalogueContext,usePublishedObservationCatalogue} from "./observation-catalogue";
import {GridCoverageRecord} from "./GridCoverageRecord";
import type {CataloguePresentationState} from "../domain/catalogue-presentation";
import {isWorkspaceEffect,workspaceObservationLabel} from "../domain/workspace-effect";
import {scopeDetail,scopeKey,scopeLabel} from "../domain/question-scope";
import {selectionStatus} from "../shell/selection-status";
import {adoptCurrentSelectionQuestion,readResearchRangeScope} from "../domain/research-range";
import {useWebPreview} from "./use-web-preview";
import {CopyButton,RunDetails} from "./RunDetails";
import {QuestionCheck} from "./QuestionCheck";
import {ClarificationCard} from "./ClarificationCard";
import { AnswerBody } from "./AnswerBody";
import { SourceDrawer } from "./SourceDrawer";
import { sourcesFor,answerWebChannelReceipts,answerSourceRows } from "../domain/answer-sources";
import { literatureDisplay } from "../domain/literature-label";
import { useCatalogRevision } from "./use-catalog-revision";
import { sceneDocument } from "../domain/earth-search";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from "react";
import {
  ArrowUp,
  ArrowDown,
  ArrowUpRight,
  CalendarDays,
  MapPin,

  ChevronDown,
  Files,
  Check,
  ExternalLink,
  Plus,
  X,
  Quote,
  ListTree,
  GripHorizontal,
  History,
  MessageSquare,
} from "lucide-react";
import { useWorkspace } from "../domain/store";
import { caseById } from "../domain/catalog";
import { emptyFilters } from "../domain/spatial";
import type { SessionSummary } from "../domain/session-storage";
import {displayedChatMessages, isClarificationAttempt} from "../domain/runtime-client";
import type {ClarificationAnswer} from "../domain/clarification";
import type { Message } from "../domain/types";
import "../styles/research-chat.css";
import { assetById } from "../domain/datasets";
import { NeedList } from "./NeedList";
import { ChatResizeHandles, type ChatLayout } from "./ChatBoundary";
import {reloadChatHome,useChatHome} from "./use-chat-home";

function isAtChatBottom(viewport:HTMLDivElement) {
  return viewport.scrollHeight-viewport.clientHeight-viewport.scrollTop<=2;
}

function chatScrollPosition(viewport:HTMLDivElement) {
  return {top:viewport.scrollTop,height:viewport.scrollHeight,viewportHeight:viewport.clientHeight};
}

function chatReadingPosition(viewport:HTMLDivElement, conversation:HTMLDivElement|null) {
  const latest=conversation?.lastElementChild;
  if (!latest) return 0;
  const target=latest.querySelector(".oe-run") ?? latest.querySelector("[data-answer-start]") ?? latest.querySelector("[data-chat-progress-status]");
  const bottom=Math.max(0,viewport.scrollHeight-viewport.clientHeight);
  if(!target)return bottom;
  const top=target.getBoundingClientRect().top-viewport.getBoundingClientRect().top+
    viewport.scrollTop-viewport.clientTop-8;
  return Math.max(0,Math.min(bottom,top));
}

type ChatScrollMode="answer-start" | "bottom" | "manual";

function hasObservation(message:Message) {
  return message.caseObservation || message.caseObservationStatus || message.layerObservation || message.layerObservationStatus;
}

function hasCoverageRecord(message: Message, question?: Message) {
  return !message.failed && !message.questionCheck && !message.clarification &&
    !hasObservation(message) &&
    (message.gridCoverage !== undefined ||
      !!question?.attachedScope?.some(item=>item.kind==="grid" && item.conditionRevision===undefined) ||
      !!message.runTrace?.calls?.some(call=>call.id==="question-grid"));
}

const catalogueReceiptLabels:Record<CataloguePresentationState,string>={
  rendered:"已绘制",failed:"绘制未确认",superseded:"已被后续操作替代",
};

function AnswerAuthor({message}:{message?:Message}) {
  const intent=message?.researchIntent ?? message?.candidates?.researchRecord?.intent;
  const region=intent?.region?.trim() || message?.researchRegion?.label || "";
  const time=(intent?.time?.trim() || "")
    .replace(/^(\d{4})\s*年?\s*[—–\-~～至到]\s*(\d{4})\s*年?$/, "$1年-$2年");
  return <><img className="chat-author-mark" src="/brand/OneEarth-wordmark-navy-red.svg?v=1.6" alt="OneEarth" />
    {message && (region||time) && !hasObservation(message) &&
      <span className="chat-answer-scope" aria-label="本轮研究范围" title={[region,time].filter(Boolean).join(" / ")}>{region&&<span aria-label="空间位置">{region}</span>}{region&&time&&<span aria-hidden="true">/</span>}{time&&<span aria-label="时间范围">{time}</span>}</span>}
  </>;
}

function ResearchRows({ message }: { message: Message }) {
  const { inspectAsset, inspectCandidates } = useWorkspace();
  const result = message.research!;
  const filters = message.candidates?.filters || emptyFilters();
  const selection = message.candidates?.selection || null;
  const ordinal = new Map(message.candidates?.ids.map((id, i) => [id, i + 1]));
  const displayed = new Set(message.answerNotes?.sources.filter(source=>assetById.has(source.id)).map(source=>source.id));
  const rows = result.rows.flatMap(row=>{
    const ids = row.ids.filter(id=>!displayed.has(id));
    return ids.length || !row.ids.length || row.references?.length ? [{...row,ids}] : [];
  });
  const compareSeptember = result.caseId === "Q08" && message.candidates?.ids.includes("Q08-0") && message.candidates.ids.includes("Q08-1");
  if (!rows.length && !compareSeptember) return null;
  const content = (
    <div className="chat-research-results">
      {rows.map((row) => (
        <details
          className="chat-role"
          key={row.index}
          open={
            result.rows.length === 1 ||
            result.intent === "coverage" ||
            result.intent === "access" ||
            result.intent === "gap" ||
            undefined
          }
        >
          <summary>
            <span className="chat-role-label">
              {row.name}
              {row.ids.length > 0 && (
                <em>{assetById.get(row.ids[0])?.title}</em>
              )}
            </span>
            <small>
              {row.ids.length
                ? row.ids.length + " 份资料"
                : row.references?.length
                  ? "时段待核"
                  : "待补资料"}
            </small>
            <ChevronDown size={12} />
          </summary>
          <div className="chat-role-body">
            <div>{row.detail}</div>
            {row.references?.map((id) => {
              const asset = assetById.get(id);
              return (
                asset?.url && (
                  <div className="chat-role-item" key={id}>
                    <small>待核研究期的来源</small>
                    <a href={asset.url} target="_blank" rel="noreferrer">
                      {asset.title} <ExternalLink size={11} />
                    </a>
                  </div>
                )
              );
            })}
            {row.ids.map((id) => {
              const asset = assetById.get(id);
              if (!asset) return null;
              return (
                <div className="chat-role-item" key={id}>
                  <button
                    onClick={() =>
                      inspectAsset(id, filters, selection, message.candidates)
                    }
                  >
                    <span>{ordinal.get(id)}.</span> {asset.title}{" "}
                    <ArrowUpRight size={12} />
                  </button>
                  <small>
                    {asset.status} · {asset.source}
                  </small>
                  {asset.url && (
                    <a href={asset.url} target="_blank" rel="noreferrer">
                      发布方入口 <ExternalLink size={11} />
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        </details>
      ))}
      {compareSeptember && (
        <button className="chat-compare" onClick={() => inspectCandidates(message.candidates!)}>
          对照 9 月时间序列 <ArrowUpRight size={12} />
        </button>
      )}
    </div>
  );
  return message.answerNotes ? <details className="chat-role"><summary>查看研究需求与候选资料 <ChevronDown size={12}/></summary>{content}</details> : content;
}
const runtimePhaseLabels={
  queued:"等待执行",executing:"正在执行","preparing-model":nativeAgUiStepLabels["preparing-model"],
  "finalizing-answer":nativeAgUiStepLabels["finalizing-answer"],"waiting-discovery":"等待资料发现","waiting-workspace":"等待原页面确认","waiting-executor":"模型原结果待核实，可取消本轮",resuming:"接续执行",
  "cancel-pending":"正在取消本地任务",complete:"本轮已完成",failed:"本轮执行未完成",cancelled:"本地任务已取消",
} as const;
function runtimePhaseLabel(phase:NonNullable<TaskLifecycle["runtimePhase"]>){
  const label=phase.acceptance==="unconfirmed" ? discoveryWaitLabel(phase) : undefined;
  if(label)return label;
  return phase.phase==="waiting-discovery" && phase.operation==="read" ? "等待读取资料" : runtimePhaseLabels[phase.phase];
}

function ChatTaskStatus({lifecycle,remoteOnly=false,delivery}:{lifecycle?:TaskLifecycle;remoteOnly?:boolean;delivery?:Message["answerDelivery"]}){
  const phase=lifecycle?.runtimePhase;
  const stops=lifecycle?.remoteStops??[];
  const remote=describeRemoteStops(stops);
  const label=remoteOnly ? undefined : delivery ? answerDeliveryLabel(delivery)
    : phase && phase.phase==="failed" ? runtimePhaseLabel(phase) : undefined;
  if(!remote && !label)return null;
  return <div className="answer-reply-context" role="status" data-answer-delivery={delivery?.status}>
    {label && <span>{label}</span>}
    {remote && <span data-remote-stop={remote.state}>{remote.label}{stops.length>1&&
      "（"+remote.confirmed+" / "+stops.length+" 项已确认）"}</span>}
  </div>;
}

export function ChatPanel({historyRequest,layout,stacked,previewOpen,onTogglePreview,maximized,onToggleMaximized,desktopLanding,onDesktopSubmit,onDesktopPreview,desktopDiscovery}:{
  historyRequest:number;layout:ChatLayout;stacked:boolean;previewOpen:boolean;onTogglePreview:()=>void;
  maximized:boolean;onToggleMaximized:()=>void;desktopLanding?:boolean;onDesktopSubmit?:(query:string, browse:boolean, suggestedKey?:string)=>boolean;
  onDesktopPreview?:(query:string)=>void;desktopDiscovery?:React.ReactNode;
}) {
  const home=useChatHome();
  const shell=useSurface();
  const {
    state: s,branch,selectVersion,
    historyIds,
    patch,
    send,
    confirmQuestion,
    answerClarification,
    abandonClarification,
    cancelChat,
    attachScope,
    adoptCurrentResearchRange,clearResearchRange,adoptLegacyResearchRange,adoptArchivedResearchRange,
    retry,
    recoverableClarifications,
    verifiedInterrupts,
    claimedReplyTerminals,
    switchSession,
    retrySessionSave,
    sessionSummaries,
    inspectAsset,presentCatalogue,
  } = useWorkspace();
  const flyToResearchRegion=useResearchRegionView();
  const observationCatalogue=usePublishedObservationCatalogue(s.chatOpen);
  const sourceHits=useMemo(()=>new Map(s.messages.map(m=>[m.id,m.answerNotes?.webSources])),[s.messages]);
  const previewWeb=useWebPreview(s.messages.flatMap(m=>historyIds.has(m.id)?[]:m.answerNotes?.webSources || []),undefined,[],
    link=>sourceHits.get(link.closest<HTMLElement>(".message[data-message-id]")?.dataset.messageId || ""));
  const revision=useCatalogRevision();
  const [readyAnswers,setReadyAnswers]=useState<ReadonlySet<string>>(()=>new Set());
  const answerReady=useCallback((id:string)=>setReadyAnswers(ids=>ids.has(id)?ids:new Set(ids).add(id)),[]);
  const [liveDiscoverySlots,setLiveDiscoverySlots]=useState<ReadonlyMap<string,HTMLDivElement>>(()=>new Map());
  const updateLiveDiscoverySlot=useCallback((runId:string,target:HTMLDivElement|null)=>setLiveDiscoverySlots(slots=>{
    if((slots.get(runId)??null)===target)return slots;
    const next=new Map(slots);
    if(target)next.set(runId,target);
    else next.delete(runId);
    return next;
  }),[]);
  const chatMessages=useMemo(()=>displayedChatMessages(branch.messages,recoverableClarifications),[branch.messages,recoverableClarifications]);
  const latest=chatMessages.at(-1);
  const latestAnswer=latest?.role==="assistant"&&!latest.failed?latest:chatMessages.slice().reverse().find(message=>message.role==="assistant"&&!message.failed);
  const conversationIntent=latestAnswer?.researchIntent ?? latestAnswer?.candidates?.researchRecord?.intent;
  const conversationRegion=s.researchRange?undefined:
    conversationIntent?.region?.trim() || latestAnswer?.researchRegion?.label;
  const period=s.filters.period;
  const conversationPeriod=conversationIntent?.time?.trim() || (period?.length?period.join("—"):undefined);
  const latestReady=latest?.role==="assistant" && !latest.failed && !latest.clarification && !latest.questionCheck
    && (historyIds.has(latest.id) || readyAnswers.has(latest.id));
  const latestSources=useMemo(()=>latestReady?answerSourceRows(latest!,sourcesFor(latest!).refs):[],[latest,latestReady,revision]);
  const hasComposerSources=latestReady && (latestSources.length>0 || answerWebChannelReceipts(latest).length>0);
  const [composerSources,setComposerSources]=useState<Message|null>(null);
  const [sourcesOpenKey,setSourcesOpenKey]=useState(0);
  useEffect(()=>setComposerSources(null),[s.sessionId]);
  const questions=branch.index.owners;
  const composer=useComposer(s.sessionId);
  const {draft,setText}=composer;
  const {text}=draft;
  const liveSelection=useRef(shell.selection);
  liveSelection.current=shell.selection;
  const liveHourly=useRef(shell.hourly);
  liveHourly.current=shell.resultControls?.background?null:shell.hourly;
  const liveSession=useRef(s.sessionId);
  liveSession.current=s.sessionId;
  const composing=useRef(false);
  const [desktopInputFocused,focusDesktopInput]=useState(false);
  const [entrySuggestions,setEntrySuggestions]=useState<{query:string;rows:AccessRow[]}>();
  const liveDesktopPreview=useRef(onDesktopPreview);
  liveDesktopPreview.current=onDesktopPreview;
  const previewQuery=desktopLanding && desktopInputFocused && desktopPlace(text,true) ? text.trim() : "";
  useEffect(()=>{
    if(!previewQuery)return;
    const abort=new AbortController();
    const timer=setTimeout(()=>{
      liveDesktopPreview.current?.(previewQuery);
      const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(4500)]);
      void readAccessPage({section:"entities",query:previewQuery,type:"",source:"",page:0,limit:3},signal)
        .then(result=>{if(!signal.aborted)setEntrySuggestions({query:previewQuery,rows:result.rows});})
        .catch(()=>{});
    },170);
    return ()=>{clearTimeout(timer);abort.abort();};
  },[previewQuery,s.sessionId]);
  const shownEntrySuggestions=!draft.files.length && !s.draftScope?.length && !s.citation && previewQuery && entrySuggestions?.query===previewQuery ? entrySuggestions.rows : [];

  const [editing,edit]=useState<string>();
  function switchQuestion(id:string){
    if(s.activeChats.length)return;
    selectVersion(id);
    edit(undefined);
    setSelectedDiscovery(undefined);setSelectedRun(undefined);setComposerSources(null);
    closeClarification();
    shell.show("");shell.citeRows(null);
    const target=branch.index.users.get(branch.index.end(id)!);
    if(target&&validHourlySelection(target.browserTurnFrame?.hourly))restoreSlice(target);
    else {shell.setHourly(null);patch({inspector:null,evidence:null});}
    requestAnimationFrame(()=>locateQuestion(id));
  }
  function versionNavigation(message:Message){
    const family=branch.index.families.get(branch.index.roots.get(message.id)??message.id);
    if(!family||family.length<2)return null;
    const index=family.findIndex(item=>item.id===message.id);
    return <span className="oe-versions">
      <button title="上一版问题" disabled={!index||!!s.activeChats.length||!!editing} onClick={()=>switchQuestion(family[index-1].id)}>‹</button>
      {index+1} / {family.length}
      <button title="下一版问题" disabled={index===family.length-1||!!s.activeChats.length||!!editing} onClick={()=>switchQuestion(family[index+1].id)}>›</button>
    </span>
  }
  function restoreSlice(question:Message){
    const slice=question.browserTurnFrame?.hourly;
    if(!validHourlySelection(slice))return;
    shell.show("");shell.citeRows(null);shell.setHourly(slice);shell.layoutTo("both");
    patch({view:"earth",inspector:null,evidence:null});
  }
  const [selectedDiscovery,setSelectedDiscovery]=useState<{sessionId:string;reference:WorkspaceDiscoveryReference;query:string}>();
  const discoveryReference=selectedDiscovery?.sessionId===s.sessionId ? selectedDiscovery : undefined;
  const [selectedRun,setSelectedRun]=useState<{sessionId:string;reference:WorkspaceDiscoveryRunReference;query:string}>();
  const runReference=selectedRun?.sessionId===s.sessionId?selectedRun:undefined;
  const scrollViewport = useRef<HTMLDivElement>(null);
  const scrollContent = useRef<HTMLDivElement>(null);
  const conversation = useRef<HTMLDivElement>(null);
  const scrollMode = useRef<ChatScrollMode>("answer-start");
  const [following,setFollowing]=useState(true);
  const lastScroll = useRef<ReturnType<typeof chatScrollPosition> | undefined>(undefined);
  const changeScrollMode=useCallback((next:ChatScrollMode)=>{
    scrollMode.current=next;
    const follows=next!=="manual";
    if(scrollViewport.current)scrollViewport.current.dataset.following=String(follows);
    setFollowing(follows);
  },[]);
  const updateScroll=useCallback(()=>{
    const viewport=scrollViewport.current;
    if(!viewport?.clientHeight)return;
    if(scrollMode.current==="bottom")viewport.scrollTop=viewport.scrollHeight;
    else if(scrollMode.current==="answer-start")viewport.scrollTop=chatReadingPosition(viewport,conversation.current);
    lastScroll.current=chatScrollPosition(viewport);
  },[]);
  const locateQuestion=useCallback((id:string)=>{
    const question=document.getElementById("message-"+id);
    if(!question || !conversation.current?.contains(question))return;
    changeScrollMode("manual");
    question.scrollIntoView({block:"center",behavior:"instant"});
    question.focus({preventScroll:true});
  },[changeScrollMode]);
  const returnToLatest=useCallback(()=>{
    changeScrollMode("bottom");
    updateScroll();
    scrollViewport.current?.focus({preventScroll:true});
  },[changeScrollMode,updateScroll]);
  const input = useRef<HTMLTextAreaElement>(null);
  const replyTargets=useMemo(()=>new Map(s.messages.flatMap(message=>{
    const interrupt=message.nativeInterrupt;
    return interrupt?.status==="pending" && interrupt.kind!=="question-check" && verifiedInterrupts.has(s.sessionId+"/"+message.id)
      ? [[message.id,{message,prompt:interrupt.prompt}] as const] : [];
  })),[s.messages,s.sessionId,verifiedInterrupts]);
  const clarificationCardId="chat-clarification-card";
  const [clarification,setClarification]=useState<{sessionId:string;parentTaskId:string;seed?:ClarificationAnswer;focusOnOpen:boolean}|null>(null);
  const handledClarifications=useRef(new Set<string>());
  const clarificationTrigger=useRef<HTMLButtonElement|null>(null);
  const openClarification=useCallback((parentTaskId:string,seed?:ClarificationAnswer,trigger?:HTMLButtonElement)=>{
    handledClarifications.current.add(s.sessionId+"/"+parentTaskId);
    clarificationTrigger.current=trigger ?? null;
    setClarification({sessionId:s.sessionId,parentTaskId,seed,focusOnOpen:!!trigger || document.activeElement===input.current});
  },[s.sessionId]);
  const closeClarification=useCallback((submitted=false)=>{
    const trigger=clarificationTrigger.current;
    clarificationTrigger.current=null;
    setClarification(null);
    requestAnimationFrame(()=>{
      (submitted || !trigger?.isConnected ? input.current : trigger)?.focus({preventScroll:true});
    });
  },[]);
  const activeClarification=clarification?.sessionId===s.sessionId
    ? replyTargets.get(clarification.parentTaskId) : undefined;
  const [historyOpen, setHistoryOpen] = useState(false);
  const historyCloseButton=useRef<HTMLButtonElement>(null);
  useEffect(()=>{if(historyOpen)historyCloseButton.current?.focus();},[historyOpen]);
  const [historyRows, setHistoryRows] = useState<SessionSummary[]>([]);
  const [historyStatus, setHistoryStatus] = useState("");
  const historyButton = useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    if (clarification && (!activeClarification || !s.chatOpen)) setClarification(null);
  },[activeClarification,clarification,s.chatOpen]);
  useEffect(()=>{
    if (!s.chatOpen || clarification || historyOpen || composerSources || !!text.trim() || !latest
      || historyIds.has(latest.id) || !latest.nativeInterrupt
      || !replyTargets.has(latest.id) || handledClarifications.current.has(s.sessionId+"/"+latest.id)
      || document.querySelector("dialog:modal")) return;
    const newestQuestion=s.messages.slice().reverse().find(message=>message.role==="user");
    if (newestQuestion && latest.replyTo===newestQuestion.id) openClarification(latest.id);
  },[clarification,composerSources,historyIds,historyOpen,latest,openClarification,replyTargets,s.chatOpen,s.messages,s.sessionId,text]);
  useEffect(() => {
    if (!historyOpen) return;
    let active = true;
    setHistoryStatus("正在读取会话…");
    void sessionSummaries().then(rows => {
      if (active) { setHistoryRows(rows); setHistoryStatus(""); }
    }).catch(() => { if (active) setHistoryStatus("浏览器暂时无法读取历史会话。"); });
    return () => { active = false; };
  }, [historyOpen, sessionSummaries]);

  useEffect(()=>{
    if(historyRequest)setHistoryOpen(true)
  },[historyRequest]);
  useEffect(()=>{
    shell.listen(value=>{setText(prev=>prev.trim()&&prev!==value?prev+"\n"+value:value);requestAnimationFrame(()=>input.current?.focus())});
  },[shell]);
  useEffect(()=>{
    edit(undefined);
    composing.current=false;
    const last=branch.tip&&branch.index.users.get(branch.tip);
    if(draft.active && !shell.hourly){
      if(draft.hourlySelection){shell.setHourly(draft.hourlySelection);return;}
      if(draft.rain.cell!==undefined&&draft.rain.day)
        shell.setHourly(hourSelection(draft.rain.cell,draft.hour,draft.duration));
      return;
    }
    if(!shell.hourly && last && historyIds.has(last.id) && validHourlySelection(last.browserTurnFrame?.hourly) &&
      !s.inspector && !s.evidence && !s.researchRange && !s.caseId && !s.selection)
      shell.setHourly(last.browserTurnFrame.hourly);
  },[s.sessionId]);

  async function chooseSession(id?: string) {
    if (!await switchSession(id)) return;
    shell.citeRows(null);shell.setHourly(null);shell.closeStudy();shell.show("");shell.layoutTo("both");
    setSelectedDiscovery(undefined);
    setHistoryOpen(false);
    input.current?.focus({preventScroll:true});
  }
  useEffect(()=>{if(s.draftScope?.length && s.chatOpen)input.current?.focus({preventScroll:true});},[s.draftScope,s.chatOpen]);
  const c = caseById(s.caseId);
  useLayoutEffect(() => {
    const viewport=scrollViewport.current,content=scrollContent.current;
    if(!viewport || !content)return;
    changeScrollMode("answer-start");
    const observer=new ResizeObserver(updateScroll);
    observer.observe(viewport);
    observer.observe(content);
    return ()=>observer.disconnect();
  },[changeScrollMode,s.chatOpen,s.sessionId,updateScroll]);
  // A stream draft and its settled answer can have the same total height.
  // Lay out the new anchor even when ResizeObserver has no resize to report.
  useLayoutEffect(updateScroll);
  const regionsByQuestion=useMemo(()=>{
    const regions=new Map(s.messages.flatMap(m=>m.replyTo && m.researchRegion?[[m.replyTo,m.researchRegion] as const]:[]));
    if(s.researchRegion)regions.set(s.researchRegion.messageId,s.researchRegion.region);
    return regions;
  },[s.messages,s.researchRegion]);
  const liveProcessOpen=useRef(new Map<string,boolean>());
  useEffect(()=>{
    const preferences=liveProcessOpen.current;
    return ()=>preferences.clear();
  },[s.sessionId]);
  const entries:Entries={};
  const status=selectionStatus(s,shell.selectedRevision);
  const candidate=status==="pending" || status==="unverified";
  if(clarification && activeClarification)entries.clarify={title:"待确认",
    summary:({chat:"追问",confirmation:"操作",research:"研究条件"})[activeClarification.prompt.kind],body:(
    <ClarificationCard
          key={clarification.sessionId+"/"+clarification.parentTaskId}
          id={clarificationCardId} sessionId={clarification.sessionId} parentTaskId={clarification.parentTaskId}
          prompt={activeClarification.prompt} seed={clarification.seed} focusOnOpen={clarification.focusOnOpen}
          openOrigin={activeClarification.message.replyTo && questions.has(activeClarification.message.id)
            ? ()=>locateQuestion(activeClarification.message.replyTo!) : undefined}
          submit={async answer=>{
            if(!await answerClarification(answer))return false;
            closeClarification(true);
            return true;
          }} abandon={async ()=>{
            if(!await abandonClarification(clarification.parentTaskId))return false;
            closeClarification(true);
            return true;
          }} close={()=>closeClarification()}/>
  )};
  if(candidate || s.researchRange || (s.researchRangeActionId===null && s.legacyResearchRange))
    entries.range={title:"范围",
      summary:status==="unverified"?"已选网格，条件待核对":candidate?"已选网格，待采用":s.researchRange?"已应用 · "+scopeLabel(s.researchRange.scope):"旧浏览器范围，待采用",
      short:status==="unverified"?"待核对":candidate?"待采用":s.researchRange?"已应用":"旧范围",body:(
      <div className="research-range-row">
          {candidate && <span>已选网格 · {s.selection?.id}</span>}
          {status!=="none" && <button type="button" className="activity-link" disabled={s.attachingMapScope}
            onClick={()=>patch({selection:null})}>取消选格</button>}
          {s.researchRange && <span data-research-range="" role="status"
            data-cell-id={s.researchRange.scope.selection.id}
            data-condition-revision={s.researchRange.scope.conditionRevision}
            data-coverage-revision={s.researchRange.scope.coverageScope.revision}
            title={scopeDetail(s.researchRange.scope)}>当前研究范围 · {scopeLabel(s.researchRange.scope)}</span>}
          {s.researchRange && <button type="button" className="activity-link" disabled={s.attachingMapScope}
            onClick={()=>void clearResearchRange(s.researchRangeRevision)}>清除当前研究范围</button>}
          {s.researchRangeActionId===null && s.legacyResearchRange && <>
            <span title={scopeDetail(s.legacyResearchRange.scope)}>旧浏览器范围 · {scopeLabel(s.legacyResearchRange.scope)}</span>
            <button type="button" className="activity-link" disabled={s.attachingMapScope}
              onClick={()=>void adoptLegacyResearchRange()}>采用旧浏览器范围</button>
          </>}
          {candidate && <button type="button" className="activity-link"
            disabled={s.attachingMapScope} onClick={()=>void adoptCurrentResearchRange()}>{adoptCurrentSelectionQuestion}</button>}
        </div>
    )};
  if(shell.tableFilter)entries.filter=filterEntry(shell.tableFilter,()=>panel.select("stats"));
  if(editing)entries.edit={title:"编辑问题",body:(
    <div className="oe-selection-ref">编辑问题 · 保留原记录
          <button type="button" aria-label="退出编辑" onClick={()=>{edit(undefined);input.current?.focus({preventScroll:true});}}><X size={14}/></button></div>
  )};
  if(shell.selection)entries.rows={title:"选区",summary:shell.selection.rows.length+" 行",short:String(shell.selection.rows.length),body:(
    <div className="oe-selection-ref">
          <button title="定位原回答" onClick={()=>{
            const id=shell.selection!.taskId;
            if(shell.layout==="canvas")shell.layoutTo("both");
            panel.change("close");
            requestAnimationFrame(()=>locateQuestion(id));
          }}>
            <Quote size={13}/>回答中的{shell.selection.column?"图表":"数据表"} · 第 {shell.selection.rows.map(i=>i+1).join("、")} 行
          </button>
          <button aria-label="移除回答选区" onClick={()=>shell.citeRows(null)}><X size={14}/></button>
        </div>
  )};
  const referenceCount=(s.draftScope?.length??0)+Number(!!s.citation)+Number(!!runReference)+Number(!!discoveryReference)
    +draft.items.filter(i=>i.ref.placement==="rack").length;
  if(referenceCount)entries.references={title:"引用",summary:referenceCount+" 项",short:String(referenceCount),body:<>
    {(s.citation || !!s.draftScope?.length || discoveryReference || runReference) && <div className="composer-references">
        {runReference&&<div className="citation-attachment">
          <Quote size={13} aria-hidden="true"/><span title={runReference.query}>本轮资料 · {runReference.query}</span>
          <button type="button" aria-label="移除本轮资料引用" onClick={()=>{setSelectedRun(undefined);input.current?.focus({preventScroll:true});}}><X size={13}/></button>
        </div>}
        {discoveryReference && <div className="citation-attachment">
          <Quote size={13} aria-hidden="true"/><span title={discoveryReference.query}>资料查找 · {discoveryReference.query}</span>
          <button type="button" aria-label="移除资料引用" onClick={()=>{
            setSelectedDiscovery(undefined);
            input.current?.focus({preventScroll:true});
          }}><X size={13}/></button>
        </div>}
        <QuestionScope items={s.draftScope || []} remove={key=>patch({draftScope:(s.draftScope || []).filter(i=>scopeKey(i)!==key)})}/>
        {s.citation && (
          <div className="citation-attachment" role="group" aria-label="本次提问引用的材料">
            <Quote size={13} />
            <span title={s.citation.title}>{s.citation.title}</span>
            <button
              aria-label="移除引用"
              onClick={() => { patch({ citation: null }); input.current?.focus(); }}
            >
              <X size={13} />
            </button>
          </div>
        )}
        </div>}
    <ComposerRack control={composer}/>
  </>};
  if(draft.files.length)entries.files={title:"附件",summary:draft.files[0].name,short:String(draft.files.length),body:<ComposerRack control={composer} files/>};
  const controls=shell.resultControls;
  if(controls){
    entries.time={title:"时间轴",summary:controls.time+(controls.playing?" 播放中":""),short:controls.time,body:null};
    entries.space={title:"位置",summary:controls.pending?"待确认地点":controls.location,body:null};
  }else Object.assign(entries,manualEntries(draft));
  if(shell.hourly)entries.stats={title:"统计",body:<><HourlySelectionChip control={composer}/><Pending fallback={null}><HourlyStats/></Pending></>};
  const panel=useWorkbenchPanel({workspaceId:composer.key,sessionId:s.sessionId,
    objectId:JSON.stringify([s.caseId,controls?.id,shell.selection?.taskId,shell.selection?.table,s.selection?.id])},
    entries,input,activeClarification?clarification?.parentTaskId:undefined,
    {active:!!controls,background:controls?.background,pending:controls?.pending,compact:shell.layout!=="both"||!!shell.active});
  const panelOpen=panel.open;
  const toggleCard=()=>panel.select("clarify");
  const renderedMessages=useMemo(()=>chatMessages.map((m) => {
    const initiallyOpenProcess=!m.researchProgress && m.runTrace?.providerReasoning?.length ? liveProcessOpen.current.get(m.id) : undefined;
    const parent=m.replyTo && questions.get(m.id);
    const selectionAtSubmission=questions.get(m.id)?.browserTurnFrame?.hourly;
    const resumedBy=m.nativeInterrupt?.resumedBy;
    const replyTerminal=resumedBy ? claimedReplyTerminals.get(resumedBy) : undefined;
    const nativeCheck=m.nativeInterrupt?.kind==="question-check" ? m.nativeInterrupt : undefined;
    const decision=m.questionCheck && s.messages.find(next=>next.questionDecision?.checkMessageId===m.id &&
      (!resumedBy || s.messages.some(answer=>answer.id===resumedBy && answer.replyTo===next.id) ||
        s.activeChats.some(chat=>chat.id===resumedBy && chat.userMessageId===next.id)))?.questionDecision;
    const checkClosed=nativeCheck?.status==="pending" ? undefined :
      nativeCheck?.status==="resolved" ? decision ?? "resolved" : nativeCheck?.status ?? decision ?? "readonly";
    const clarificationFailure=m.failed && (isClarificationAttempt(m.retry) ||
      !!(parent && (parent.clarificationAnswer || parent.clarificationReply)));
    const retryAttempt=m.retry && (!clarificationFailure || recoverableClarifications.has(m.id)) ? m.retry : undefined;
    return (
            <article
              key={m.id}
              id={"message-"+m.id}
              data-message-id={m.id}
              data-runtime-phase={m.taskLifecycle?.runtimePhase?.phase}
              data-reply-to={m.replyTo}
              data-interrupt-status={m.nativeInterrupt?.status}
              tabIndex={-1}
              className={"message " + m.role + (m.failed ? " failed" : "")}
            >
              <small className={m.role==="assistant"?"answer-author":undefined}>
                {m.role === "user" ? "你" : <AnswerAuthor message={m}/>}
                {m.role==="user" && regionsByQuestion.has(m.id)?<> · <button className="question-region-link"
                  disabled={regionsByQuestion.get(m.id)!.status!=="located"}
                  title={regionsByQuestion.get(m.id)!.note}
                  aria-label={"定位研究区域："+regionsByQuestion.get(m.id)!.label}
                  onClick={()=>flyToResearchRegion(regionsByQuestion.get(m.id)!,m.id)}>
                  <MapPin size={11}/><span>{regionsByQuestion.get(m.id)!.label}</span>
                  {regionsByQuestion.get(m.id)!.status!=="located"?" · 待定位":regionsByQuestion.get(m.id)!.precision==="approximate"?" · 示意范围":""}
                </button></>:m.role==="user" && m.context && " · " + m.context}
              </small>
              {m.role==="assistant" && !m.nativeInterrupt && <ChatTaskStatus lifecycle={m.taskLifecycle} delivery={m.answerDelivery}/>}
              {m.role==="assistant" && (m.historicalReply || m.context?.startsWith("原问题 · ")) && <div className="answer-reply-context">
                <span>保持当前地图</span><span aria-hidden="true">·</span>
                <button disabled={!questions.has(m.id)} aria-controls={questions.has(m.id)?"message-"+questions.get(m.id)!.id:undefined}
                  title={questions.has(m.id)?"定位到这条回答对应的提问":"这条历史记录未保存对应提问"}
                  onClick={()=>{const question=questions.get(m.id);if(question)locateQuestion(question.id);}}>查看对应提问</button>
              </div>}
              {m.citation && (
                <div className="message-citation">
                  <Quote size={12} />
                  {m.citation.excerpt ? (
                    <button
                      onClick={() =>
                        patch({
                          evidence: m.citation!.excerpt!,
                          previewKind: null,
                        })
                      }
                    >
                      {m.citation.title}
                    </button>
                  ) : (
                    m.citation.title
                  )}
                </div>
              )}
              {m.role==="user" && validComposerContext(m.browserTurnFrame?.composer) &&
                <div className="cp-history">
                  {m.browserTurnFrame.composer.study&&<small>研究范围 · {studyLabel(m.browserTurnFrame.composer.study)}</small>}
                  {m.browserTurnFrame.composer.references.map((ref,i)=><small key={i}>引用 · {referenceLabel(ref)}</small>)}
                </div>}
              {m.role==="user" && validHourlySelection(m.browserTurnFrame?.hourly)&&
                <button className="hourly-restore" title="恢复此轮的范围和方法" onClick={()=>restoreSlice(m)}>{place(m.browserTurnFrame.hourly.cell)} · {methodLabel(m.browserTurnFrame.hourly)} ↗</button>}
              {m.role==="user" && <>{m.browserTurnFrame?.answerSelection&&<small>引用回答 · 表 {m.browserTurnFrame.answerSelection.table+1} · 第 {m.browserTurnFrame.answerSelection.rows.map(i=>i+1).join("、")} 行</small>}<p>{m.text}</p><QuestionScope items={m.attachedScope || []}/>
                <footer className="question-meta" aria-label="提问时间与复制">
                  <time dateTime={new Date(m.time).toISOString()} title={new Date(m.time).toLocaleString("zh-CN")}>{new Date(m.time).toLocaleTimeString("zh-CN",{hour:"numeric",minute:"2-digit",hour12:false})}</time>
                  <CopyButton text={m.text} label="复制问题"/>
                  {versionNavigation(m)}
                  <button type="button" disabled={!!s.activeChats.length} title="编辑后在当前会话提问，保留原记录" onClick={()=>{
                    if(input.current?.value.trim()){input.current.focus();patch({error:"请先处理正在编辑的草稿。"});return}
                    shell.citeRows(m.browserTurnFrame?.answerSelection??null);
                    shell.setHourly(null);restoreSlice(m);edit(m.id);shell.draft(m.text)
                  }}>编辑后提问</button>
                </footer>
              </>}
              {m.id === s.unansweredQuestionId && m === s.messages.at(-1) && !s.activeChats.some(chat=>chat.userMessageId===m.id) && (
                m.clarificationAnswer || m.clarificationReply
                  ? replyTargets.has((m.clarificationAnswer || m.clarificationReply)!.parentTaskId) &&
                    <button className="activity-link" onClick={event=>{
                      const seed=m.clarificationAnswer || {parentTaskId:m.clarificationReply!.parentTaskId,text:m.text};
                      openClarification(seed.parentTaskId,seed,event.currentTarget);
                    }}>这条回复未送达，重新提交</button>
                  : <button className="activity-link" onClick={()=>{
                    setText(m.text);patch({draftScope:m.attachedScope || null,citation:m.citation || null,clarificationReply:null});
                    input.current?.focus();
                  }}>这条问题未收到回答，重新提问</button>
              )}
              {m.role==="assistant" && m.questionCheck && <>
                {(m.runTrace || m.researchProgress) && <RunDetails initiallyOpen={initiallyOpenProcess} trace={m.runTrace} researchProgress={m.researchProgress}
                  openFinding={async id=>{
                    if(!assetById.has(id))await loadRemoteAssetIds([id]).catch(()=>undefined);
                    if(!assetById.has(id)){patch({error:"暂时无法打开这条线索。"});return;}
                    if(matchMedia("(max-width: 600px)").matches)patch({chatOpen:false});
                    inspectAsset(id,m.candidates?.filters,m.candidates?.selection,m.candidates);
                  }}/>}
                <QuestionCheck check={nativeCheck?.questionCheck ?? m.questionCheck}
                  pending={!verifiedInterrupts.has(s.sessionId+"/"+m.id)}
                  closed={checkClosed} terminal={nativeCheck?.status==="resolved" ? replyTerminal : undefined}
                  onChoose={(choice,edited)=>confirmQuestion(m.id,choice,edited)}/>
              </>}
              {m.role==="assistant" && !m.questionCheck && <AnswerBody message={m} archived={historyIds.has(m.id)} animate={!historyIds.has(m.id) && Date.now()-m.time<3000} onReady={answerReady}
                initiallyOpenProcess={initiallyOpenProcess} clarificationAction={m.nativeInterrupt && m.nativeInterrupt.status!=="pending" ?
                  <p className="answer-reply-context" role="status">
                    {m.nativeInterrupt.status==="resolved" ? "此追问已回答" : m.nativeInterrupt.status==="cancelled" ? "此追问已取消" : "此追问已不可回答"}
                    {m.nativeInterrupt.status==="resolved" && replyTerminal && (
                      replyTerminal==="failed" ? " · 续答失败" : " · 续答已取消"
                    )}
                  </p> : m.nativeInterrupt && !replyTargets.has(m.id) ?
                    <p className="answer-reply-context" role="status">尚未确认此追问可以回复，当前只读。</p>
                  : replyTargets.has(m.id) && <button type="button" className="activity-link"
                  aria-expanded={activeClarification?.message.id===m.id && panelOpen==="clarify"}
                  aria-controls={activeClarification?.message.id===m.id && panelOpen==="clarify" ? clarificationCardId : undefined}
                  onClick={event=>activeClarification?.message.id===m.id ? toggleCard() :
                    openClarification(m.id,undefined,event.currentTarget)}>回复此问题</button>}
                showLiveMembership={!hasCoverageRecord(m,questions.get(m.id))}
                question={questions.get(m.id)?.text || "OneEarth 研究记录"} onQuote={(reference,number)=>{
                  const item={kind:"reference" as const,reference,number,messageId:m.id};
                  attachScope(item);
                  input.current?.focus({preventScroll:true});
                }}>
              {hasCoverageRecord(m,questions.get(m.id)) && <GridCoverageRecord coverage={m.gridCoverage}/>}
              {!!m.workspaceDiscoveries?.length&&<section className="workspace-discovery" aria-label="本条回答的资料批次">
                {m.workspaceDiscoveries.map((batch,index)=><details key={batch.operationId} className="workspace-discovery-record" data-operation-id={batch.operationId} data-batch-id={batch.batchId}>
                  <summary>资料批次 {index+1} · {batch.query}</summary>
                  <WorkspaceDiscoveryMaterials result={batch}/>
                </details>)}
                <button type="button" className="activity-link" onClick={async()=>{
                  const accessKey=await readChatArchiveAccessKey(m.id);
                  if(!accessKey){patch({error:"本浏览器未保存这条资料的访问凭据，请从原记录重新打开。"});return;}
                  setSelectedDiscovery(undefined);setSelectedRun({sessionId:s.sessionId,reference:{runId:m.id,accessKey},query:questions.get(m.id)?.text??"已选资料"});
                  input.current?.focus({preventScroll:true});
                }}>用本轮资料继续</button>
              </section>}
              {!!m.catalogueResults?.length&&<section className="workspace-discovery" aria-label="本条回答的原目录批次">
                {m.catalogueResults.map(({source,result:catalogue},index)=><CatalogueResultCard key={source.operationId}
                  source={source} result={catalogue} index={index} onPresent={(runId,batchId,accessRunId)=>void presentCatalogue(runId,batchId,accessRunId)}/>)}
              </section>}
              {m.workspaceEffects?.length ? <details className="answer-location-note" data-workspace-effects={m.id}>
                <summary>工作台操作回执 · {m.workspaceEffects.length} 步</summary>
                <ul>{m.workspaceEffects.map(effect=><li key={(effect.operationId??effect.actionId)+":"+(effect.stepId??effect.effectId)}
                  data-operation-id={effect.operationId} data-step-id={effect.stepId} data-state={effect.status}>
                  {effect.kind==="flight"?"飞行到达":"原目录条目呈现"} · {effect.status==="waiting"?"等待原页面":effect.status==="expired"?"已过期":effect.status==="cancelled"?"已取消":"已保存回执"}
                  {effect.receipt?.kind==="catalogue-presentation" ? " · "+effect.receipt.presentation.items.filter(item=>item.state==="rendered").length+" 项已呈现" : ""}
                </li>)}</ul>
              </details> : null}
              {m.cataloguePresentation && <details className="answer-location-note" data-catalogue-presentation={m.cataloguePresentation.batchId}>
                <summary>目录绘制回执 · {m.cataloguePresentation.items.filter(item=>item.state==="rendered").length} 项已绘制</summary>
                <ul>
                  {m.cataloguePresentation.items.map(item=><li key={item.datasetId} data-dataset-id={item.datasetId} data-state={item.state}>
                    {assetById.get(item.datasetId)?.title??item.datasetId} · 版本 {item.version} · {catalogueReceiptLabels[item.state]}
                  </li>)}
                </ul>
              </details>}
              {m.gridCoverage?.status==="ready" && questions.get(m.id)?.attachedScope?.some(readResearchRangeScope) &&
                <button type="button" className="activity-link" disabled={s.attachingMapScope}
                  onClick={()=>void adoptArchivedResearchRange(m.id)}>用旧条件继续</button>}
              {isWorkspaceEffect(m.activity) && <div className="answer-reply-context">
                <span>{m.activity?.scope}</span>
                {m.workspaceReceipt?.observation && <span role="status" data-workspace-observation={m.workspaceReceipt.observation.state}>
                  {workspaceObservationLabel(m.workspaceReceipt.observation.state,historyIds.has(m.id)||!!m.historicalReply)}
                </span>}
                <CopyButton text={new URL("?research="+m.id,location.href).href} label="复制操作记录链接"/>
              </div>}
              {m.workspaceReceipt && "recovery" in m.workspaceReceipt && m.workspaceReceipt.recovery &&
                <p className="answer-reply-context" role="status">
                  {m.workspaceReceipt.recovery.message ||
                    (m.workspaceReceipt.recovery.state==="running" ? "正在核对可行的下一步。" : "本轮未取得新的操作建议。")}
                </p>}
              {(m.gridCoverage || (m.answerNotes && m.runTrace && !m.failed)) &&
                <CopyButton text={new URL("?research="+m.id,location.href).href} label="复制研究记录链接"/>}
              {m.catalogMatch && !m.answerNotes && m.candidates?.ids.map(id => (
                <button className="candidate-link" key={id} onClick={() =>
                  inspectAsset(id, m.candidates!.filters, null, m.candidates)}>
                  {assetById.get(id)?.title} · 数据速览 <ArrowUpRight size={12} />
                </button>
              ))}
              {m.catalogMatch?.lookups?.filter(l => l.items.length).map(l => (
                <button key={l.url} className="activity-link" onClick={() => patch({evidence: sceneDocument(l), previewKind: "table"})}>
                  查看 {l.assetId.replace("earth-search:", "")} 影像条目（{l.items.length}）<ArrowUpRight size={12} />
                </button>
              ))}
              {m.catalogMatch?.rejected.map(r => (
                <a key={r.url} className="activity-link" href={r.url} target="_blank" rel="noreferrer">
                  {r.title} · 核对发布方记录 <ExternalLink size={12} />
                </a>
              ))}
              {!m.answerNotes && m.dataSupport?.candidates.map((c) => (
                <button
                  className="candidate-link"
                  key={c.assetId}
                  onClick={() =>
                    inspectAsset(c.assetId, emptyFilters(), null, {
                      title: m.text.split("\n")[0],
                      ids: m.dataSupport!.candidates.map((r) => r.assetId),
                      caseId: null,
                      originKind: "chat",
                      filters: emptyFilters(),
                      selection: null,
                      layer: "all",
                      camera: s.camera,
                      gridSystem: s.gridSystem,
                    })
                  }
                >
                  {c.input} · {c.title} <ArrowUpRight size={12} />
                </button>
              ))}
              {m.research && <ResearchRows message={m}/>}
              </AnswerBody>}
              {m.role==="assistant" && !m.failed && !m.nativeInterrupt && !m.questionCheck && !m.clarification &&
                validHourlySelection(selectionAtSubmission) && <Pending fallback={null}>
                  <EvidenceView selection={selectionAtSubmission} origin={m.id} restore={()=>restoreSlice(questions.get(m.id)!)}/>
                </Pending>}
              {m.role==="assistant"&&!m.failed&&!m.nativeInterrupt&&!m.questionCheck&&!m.clarification&&<div className="oe-turn-actions">
                <CopyButton text={m.text} label="复制回答正文"/>
                {questions.has(m.id)&&<button disabled={!!s.activeChats.length||!!editing}
                  title={selectionAtSubmission?"用原始 ERA5 切片、点位和方法重新计算并回答":"保留原回答并重新提问"}
                  onClick={()=>{
                    const question=questions.get(m.id)!;
                    if(m.workspaceReceipt||m.caseObservation||m.layerObservation||m.workspaceDiscoveries?.length){
                      patch({error:"这轮涉及工作台操作或实时资料，请编辑问题，核对当前对象后提交。"});return;
                    }
                    const frame=question.browserTurnFrame;
                    void send(question.text,()=>{
                      shell.show("");shell.setHourly(null);
                      if(frame?.hourly)restoreSlice(question);
                    },undefined,undefined,frame?.answerSelection,frame?.hourly,question.id,true)
                  }}>重新回答</button>}
                <button title="研究记录和导出" onClick={e=>{
                  const d=e.currentTarget.closest(".message")?.querySelector("details.answer-record");
                  if(d instanceof HTMLDetailsElement){d.open=!d.open;d.scrollIntoView({block:"nearest"})}
                }}>更多</button>
              </div>}
              {m.failed && (retryAttempt ? (
                <button disabled={s.activeChats.some(chat=>chat.userMessageId===retryAttempt.userMessageId)}
                  onClick={() => void retry(retryAttempt,m.id)}>{clarificationFailure?"重新连接":"重试"}</button>
              ) : <small>{clarificationFailure?"可发送一条新问题继续。":"旧记录没有保存完整请求，可重新提问。"}</small>)}
            </article>
          );}),[panelOpen,panel.select,branch,editing,selectVersion,send,chatMessages,s.messages,recoverableClarifications,claimedReplyTerminals,verifiedInterrupts,s.sessionId,s.unansweredQuestionId,s.activeChats,s.camera,s.gridSystem,shell.layout,historyIds,questions,patch,confirmQuestion,attachScope,retry,inspectAsset,answerReady,regionsByQuestion,flyToResearchRegion,locateQuestion,replyTargets,openClarification,activeClarification,closeClarification]);
  if (!s.chatOpen && !shell.composer) return null;
  const running=s.activeChats.filter(chat=>chat.phase==="foreground").at(-1);
  const topLevel:ReactElement[]=[];
  // A live reply and its archived result share a key and a position below their original question.
  const replies=new Map<string,ReactElement[]>(chatMessages.filter(m=>m.role==="user").map(m=>[m.id,[]]));
  const append=(row:ReactElement,replyTo?:string)=>(replies.get(replyTo ?? "") ?? topLevel).push(row);
  const activeIds=new Set(s.activeChats.map(chat=>chat.id));
  for(const [i,message] of chatMessages.entries()){
    if(message.failed && activeIds.has(message.id))continue;
    append(renderedMessages[i],message.role==="assistant"?message.replyTo:undefined);
  }
  const settledIds=new Set(s.messages.filter(message=>!message.failed).map(message=>message.id));
  for(const chat of s.activeChats){
    if(settledIds.has(chat.id)||branch.index.users.has(chat.userMessageId)&&!replies.has(chat.userMessageId))continue;
    const question=s.messages.find(message=>message.id===chat.userMessageId);
    const phase=chat.taskLifecycle?.runtimePhase;
    const cancelling=chat.cancelling || phase?.phase==="cancel-pending";
    const processStatus=cancelling ? "正在取消本轮"
      : chat.accepted && (!phase || phase.phase==="executing" && chat.phase==="foreground") ? nativeAgUiStepLabels.foreground
      : phase ? runtimePhaseLabel(phase) : "正在确认本轮状态";
    append(<article className="message chat-reply-pending" id={"message-"+chat.id} key={chat.id}
      data-chat-id={chat.id} data-chat-phase={chat.phase} data-runtime-phase={chat.taskLifecycle?.runtimePhase?.phase} data-reply-to={chat.userMessageId}>
      <small className="answer-author"><AnswerAuthor/></small>
      <div className="live-search pending">
        <RunDetails working trace={chat.trace} researchProgress={chat.researchProgress} processStatus={processStatus}
          cancelling={cancelling} notices={<ChatTaskStatus lifecycle={chat.taskLifecycle} remoteOnly/>}
          onOpenChange={open=>liveProcessOpen.current.set(chat.id,open)} stage={chat.stage} runs={chat.searches}
          openFinding={async id=>{
            await loadRemoteAssetIds([id]).catch(()=>undefined);
            if(!assetById.has(id)){patch({error:"暂时无法打开这条线索。"});return;}
            if(matchMedia("(max-width: 600px)").matches)patch({chatOpen:false});
            inspectAsset(id,chat.scope.filters,chat.scope.selection);
          }}/>
        {(question || chat.accepted) && <div className="live-process-actions">
          {question && <button type="button" onClick={()=>locateQuestion(question.id)}
            aria-controls={"message-"+question.id}>查看原问题</button>}
          {chat.accepted && <button type="button" disabled={cancelling} onClick={()=>void cancelChat(chat.id)}>取消本轮</button>}
        </div>}
        {chat.waitingForOriginalPage && <p role="status">地图操作在等待原页面确认。此页面可查看原任务或取消本轮。</p>}
        {chat.cancelError && <p role="alert">{chat.cancelError}</p>}
        {chat.accepted&&!cancelling&&<LiveDiscoverySlot runId={chat.id} onTarget={updateLiveDiscoverySlot}/>}
      </div>
      {chat.draftText && <div className="chat-stream-draft" data-answer-start="" data-stream-message-id={chat.id} aria-live="off">
        {chat.draftText.split(/(\n{2,})/).map((part,index)=>index%2 ? part : part && <p key={index}>{part}</p>)}
      </div>}
    </article>,chat.userMessageId);
  }
  const transcript=topLevel.flatMap(row=>[row,...(replies.get(String(row.key)) ?? [])]);
  const examples =
    c?.id === "wind"
      ? ["切换到 250 hPa 高空风", "查看风场原网格内容"]
      : c?.id === "Q19"
        ? ["只看 0–200 米的温盐剖面", "共同使用还缺什么？"]
        : c?.id === "Q02"
          ? ["DEM 和冰川边界是否同地？", "限定 DEM 为 10 米以内"]
          : ["这批资料有哪些可核对的内容？", "怎么获取这些资料？", "查看覆盖范围"];
  return <ObservationCatalogueContext.Provider value={observationCatalogue}>
    <aside
      id="oneearth-chat-panel"
      className="chat-panel"
      aria-label="数据探索对话"

      onKeyDown={event=>{
        if(event.key!=="Escape" || event.defaultPrevented || isImeKey(event.nativeEvent) ||
          (event.target instanceof Element && event.target.closest("dialog:modal")))return;
        if(historyOpen){
          event.preventDefault();
          setHistoryOpen(false);
          historyButton.current?.focus();
          return;
        }
        if(!maximized)return;
        event.preventDefault();
        onToggleMaximized();
      }}
    >
      <header className="workbench-chat-heading">
        <div className="icon-actions">
          {Boolean(s.inspector || s.evidence) && !maximized && <button type="button" aria-label="资料预览"
            title={previewOpen?"隐藏预览区":"显示预览区"} aria-pressed={previewOpen}
            aria-controls={previewOpen?"workbench-preview":undefined} onClick={onTogglePreview}>
            <Files size={17} aria-hidden="true"/>
          </button>}
        </div>
        <div className="chat-tools" role="toolbar" aria-label="对话操作">
        <div className="icon-actions">
          <button ref={historyButton} className="session-history-toggle" aria-expanded={historyOpen}
            onClick={() => setHistoryOpen(!historyOpen)} aria-label="历史会话" title="历史会话">
            <History size={17} />
          </button>
          <button
            title="开始新对话"
            aria-label="开始新对话"
            onClick={() => void chooseSession()}
          >
            <Plus size={17} />
          </button>
          {!following && <button className="workbench-latest" type="button" title="回到最新位置" aria-label="回到最新位置"
            onClick={returnToLatest}><ArrowDown size={16} aria-hidden="true"/></button>}
          <button type="button" className="chat-maximize-toggle" aria-pressed={maximized}
            aria-label={maximized?"恢复研究视图":"放大对话视图"} title={maximized?"恢复研究视图":"放大对话视图"}
            onClick={onToggleMaximized}>
            <ActionIcon name={maximized?"minimize":"maximize"} size={17}/>
          </button>
        </div>
        </div>
      </header>
      {historyOpen && (
        <section className="session-history" aria-label="历史会话列表">
          <div className="session-history-head"><strong>历史会话</strong>
            <button ref={historyCloseButton} aria-label="关闭历史会话" onClick={() => { setHistoryOpen(false); historyButton.current?.focus(); }}><X size={15} /></button>
          </div>
          {historyStatus && <p role="status">{historyStatus}</p>}
          {historyRows.map(row => (
            <button key={row.id} className="session-history-item" data-session-id={row.id} aria-current={row.id === s.sessionId || undefined}
              onClick={() => void chooseSession(row.id)}>
              <span>{row.title}</span>
              <small>{!row.firstQuestion && "未提问 · "}{row.id === s.sessionId && "当前 · "}{new Date(row.updatedAt).toLocaleString("zh-CN", { month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit" })}</small>
            </button>
          ))}
        </section>
      )}
      {desktopDiscovery}
      <div id="oe-grid" ref={shell.setGridHost}/>
      <div className="chat-scroll" ref={scrollViewport} tabIndex={0} role="region" aria-label="对话记录" onClick={previewWeb} onWheel={event=>{
        const viewport=event.currentTarget;
        if(scrollMode.current==="manual" || event.deltaY===0 || event.ctrlKey ||
          (event.deltaY<0 ? viewport.scrollTop<=0 : isAtChatBottom(viewport)))return;
        // A nested progress log consumes its own scroll first.
        let target=event.target instanceof Element ? event.target : null;
        while(target && target!==viewport){
          if(/^(auto|scroll)$/.test(getComputedStyle(target).overflowY) &&
            (event.deltaY<0 ? target.scrollTop>0 : target.scrollHeight-target.clientHeight-target.scrollTop>2))return;
          target=target.parentElement;
        }
        changeScrollMode("manual");
      }} onScroll={event=>{
        const viewport=event.currentTarget;
        const previous=lastScroll.current;
        const next=chatScrollPosition(viewport);
        // Draft replacement and the sources row can resize the scroller in
        // separate commits. Clamping during those commits is not user input.
        if(previous && previous.height===next.height && previous.viewportHeight===next.viewportHeight &&
          Math.abs(next.top-previous.top)>1)
          changeScrollMode(isAtChatBottom(viewport)?"bottom":"manual");
        lastScroll.current=next;
      }}>
        <div className="chat-scroll-content" ref={scrollContent}>
          <StudyCard key={s.sessionId}/>
          {shell.hourly&&<Pending fallback={<p>正在读取 ERA5 逐时切片…</p>}><HourlyChart/></Pending>}
          {!s.messages.length && !s.selection && !shell.study && !shell.hourly && <div className="chat-greeting">
            <h2>{c ? c.title : "你想研究什么问题？"}</h2>
            <p>
              {c
                ? "讨论本题的数据、方法与依据，也可继续限定区域和时段。"
                : "可以讨论数据的含义、差异与关系，也可以查找资料或在地球上查看。"}
            </p>
          </div>}
          {s.messages.length === 0 && !c && !s.selection && !shell.study && !shell.hourly && (
            <div className="suggested-queries">
              {(home.config?.questions || []).map(question=><button key={question} onClick={() => shell.draft(question)}>
                <span>{question}</span>
                <ArrowUpRight size={14} aria-hidden="true" />
              </button>)}
              {!home.config && <p className="suggested-queries-status" role={home.error?"alert":"status"}>
                {home.error?"首页问题暂时无法读取。":"正在读取首页问题…"}
                {home.error && <button type="button" onClick={()=>void reloadChatHome()}>重试</button>}
              </p>}
            </div>
          )}
          <div
            ref={conversation}
            className="messages"
            role="log"
            aria-live="polite"
          >
            {transcript}
          </div>
          <NeedList />
          {c && (
            <div className="followup-suggestions">
              {examples.map((q) => (
                <button key={q} disabled={s.attachingMapScope} onClick={() => shell.draft(q)}>
                  {q}
                  <ArrowUpRight size={12} />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      {!following && <div className="chat-return-latest">
        <button type="button" onClick={returnToLatest}><ArrowDown size={14} aria-hidden="true"/>回到最新位置</button>
      </div>}
      {shell.recordsHost && intoShell(
        <ChatRunOperationsPanel key={"runs-"+s.sessionId} conversationId={s.sessionId}
          runIds={s.messages.filter(message=>message.role==="assistant").map(message=>message.id)}
          activeRunIds={s.activeChats.map(chat=>chat.id)} liveDiscoverySlots={liveDiscoverySlots}/>,shell.recordsHost)}
      {shell.composer && intoShell(<div className="chat-compose">
        {s.sessionError && <p className="session-storage-error" role="alert">{s.sessionError} <button onClick={() => void retrySessionSave()}>重试保存会话</button></p>}
        <div className="workbench-chat-actions">
        <WorkspaceActionHistoryPanel key={"actions-"+s.sessionId} conversationId={s.sessionId}/>
        <WorkspaceDiscoveryPanel key={s.sessionId} conversationId={s.sessionId} onReference={(reference,query)=>{
            setSelectedRun(undefined);setSelectedDiscovery({sessionId:s.sessionId,reference,query});
            input.current?.focus({preventScroll:true});
          }}/>
        </div>
        <div className="chat-composer-frame">
        {(conversationRegion || conversationPeriod) && <div className="composer-context-bar">
          <div className="workbench-composer-scope" role="group" aria-label="对话研究条件">
            {conversationRegion ? <MapPin size={14} aria-hidden="true"/> : <CalendarDays size={14} aria-hidden="true"/>}
            {conversationRegion&&<strong title={conversationRegion}>{conversationRegion}</strong>}
            {conversationRegion&&conversationPeriod&&<span aria-hidden="true">·</span>}
            {conversationPeriod&&<span title={conversationPeriod}>{conversationPeriod}</span>}
          </div>
        </div>}
        <WorkbenchShelf panel={panel}>
          <ComposerControls key={composer.key} control={composer} panel={panel} input={input} host={shell.composer}
          hourly={shell.hourly} setHourly={shell.setHourly}/>
        </WorkbenchShelf>
        <div className={"chat-composer-input"+(s.citation || s.draftScope?.length || discoveryReference || runReference ? " composer-with-reference" : "")}
          onFocusCapture={()=>focusDesktopInput(true)} onBlurCapture={event=>{
            if(!event.currentTarget.contains(event.relatedTarget))focusDesktopInput(false);
          }}
          onKeyDown={event=>{if(event.key==="Escape")focusDesktopInput(false);}}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (composing.current || running || !text.trim() || s.attachingMapScope || (editing && s.activeChats.length)) return;
            if(controls?.pending){
              if(panel.open!=="space")panel.select("space");
              return;
            }
            const submitted=composerQuestion(draft);
            if(submitted.length>4000){patch({error:"问题与附件合计不能超过 4000 字符。"});return;}
            const context=composerSnapshot(draft,controls?.background);
            const browse = !editing && !context?.references.length && !draft.files.length &&
              !s.draftScope?.length && !shell.selection && !s.citation && !discoveryReference && !runReference;
            if(onDesktopSubmit?.(submitted,browse)){
              composer.update(current=>clearSubmitted(current,draft));
              panel.change("close");
              return;
            }
            if(!editing&&!context?.references.length&&!draft.files.length&&!s.draftScope?.length&&!shell.selection&&!s.citation){
              const action=viewCommand(shell,submitted);
              if(action==="changed"){setText("");patch({error:undefined});return}
              if(action!=="pass"){
                patch({error:action==="ambiguous"?"请先在画布中打开要操作的结果。":"当前结果中没有对应的项目或可用选区，请检查筛选条件。"});
                return;
              }
            }
            let hours: number[]|undefined;
            let rows=shell.selection;
            if(!rows && !draft.files.length && !s.citation && !s.draftScope?.length && /(?:选中|勾选)(?:的|了)?(?:这)?[一二两三四五六七八九十几0-9]*行|这[一二两三四五六七八九十几0-9]+行|筛选后(?:的)?(?:结果|数据|记录)/.test(submitted)) {
              const candidates=currentRowScopes(shell);
              const temporal=controls?.background?null:shell.analysisHours;
              const hourlyView=document.querySelector(".result-frame .oe-hour-chart");
              if(temporal && temporal.cell===shell.hourly?.cell && hourlyView && !hourlyView.closest("[hidden],[inert]")){
                const box=hourlyView.getBoundingClientRect();
                const viewport=hourlyView.closest(".chat-scroll,#oe-stage")?.getBoundingClientRect();
                const top=Math.max(box.top,viewport?.top??0),bottom=Math.min(box.bottom,viewport?.bottom??innerHeight);
                if(bottom>top && hourlyView.contains(document.elementFromPoint(box.x+box.width/2,(top+bottom)/2)))hours=temporal.hours;
              }
              if(hours&&(candidates.length || !hours.length)){
                patch({error:hours.length?"多个表格都有选区，请先明确要分析的表格。":"逐时表没有选中的可见记录，请调整筛选。"});return;
              }
              if(candidates.length>1 || candidates[0]===null){
                patch({error:candidates.length>1?"多个表格都有选区，请在目标表格里点引用后再发送。":"当前选区为空或内容过多，请调整范围后再发送。"});
                return;
              }
              rows=candidates[0]??null;
            }
            const requested=!controls?.background && !rows && shell.hourly && (!context || context.browse.axis==="calendar" && context.focus) ? hours?
              {...changeMethod(shell.hourly,"manual"),hours}:requestedRank(shell.hourly,submitted) : undefined;
            void send(submitted,()=>{
              composer.update(current=>clearSubmitted(current,draft));
              panel.change("close");
              if(liveSession.current!==s.sessionId)return;
              if(!hours && requested && requested!==shell.hourly && liveHourly.current===shell.hourly)shell.setHourly(requested);
              edit(undefined);if(shell.selection && liveSelection.current===shell.selection)shell.citeRows(null);
              setSelectedDiscovery(current=>current===discoveryReference ? undefined : current);
              setSelectedRun(current=>current===runReference?undefined:current);
            },discoveryReference?.reference,runReference?.reference,rows??undefined,requested,editing,false,context);
          }}
        >
          {shell.layout==="canvas" && <button type="button" className="oe-return-chat"
            aria-label="显示对话" title="显示对话" onClick={()=>{
              shell.layoutTo("both");
              requestAnimationFrame(()=>{returnToLatest();input.current?.focus({preventScroll:true})});
            }}><MessageSquare size={17}/><span aria-live="polite">{s.activeChats.length?"回答中":latest?.role==="assistant"?"查看回答":"对话"}</span></button>}
          <button className="cp-icon cp-plus" type="button" aria-label="添加引用或附件" aria-expanded={panel.open==="add"} onClick={()=>panel.select("add")}><Plus size={20}/></button>
          <textarea
            id="chat-question-input"
            onFocus={panel.focusInput} onPointerDown={panel.focusInput}
            aria-controls={shownEntrySuggestions.length?"desktop-material-suggestions":undefined}
            onCompositionStart={()=>{composing.current=true;}}
            onCompositionEnd={()=>{composing.current=false;}}
            ref={input}
            aria-label="向 OneEarth 提问"
            rows={1}
            placeholder={desktopLanding?"在Nano上开展地学数据工作":chatMessages.length?"继续提问…":"你想研究什么？"}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (plainEnter(e.nativeEvent,matchMedia("(pointer: coarse)").matches,composing.current)) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <div className="compose-bottom">
            {running?<button type="button" key="stop" aria-label="停止回答"
              disabled={!running.accepted || running.cancelling || running.taskLifecycle?.runtimePhase?.phase==="cancel-pending"}
              onClick={()=>void cancelChat(running.id)}><Square size={14} fill="currentColor"/></button>:
              <button key="send" disabled={!text.trim() || s.attachingMapScope} type="submit" aria-label="发送消息"><ArrowUp size={18}/></button>}
          </div>
        </form>
        {!!shownEntrySuggestions.length && <ul className="desktop-material-suggestions" id="desktop-material-suggestions">
          {shownEntrySuggestions.map(row=><li key={row.key}>
            <button type="button" onPointerDown={event=>event.preventDefault()}
              onClick={()=>{
                if(!onDesktopSubmit?.(previewQuery,true,row.key))return;
                composer.update(current=>clearSubmitted(current,draft));
                panel.change("close");
                input.current?.focus({preventScroll:true});
              }}>
              <strong>{row.asset.title}</strong><small>{row.asset.source}{row.asset.version&&" · "+row.asset.version}</small>
            </button>
          </li>)}
        </ul>}
        </div>
        <ComposerSources source={hasComposerSources ? {
          question:questions.get(latest.id)?.text,count:latestSources.length,
          open:()=>{setComposerSources(latest);setSourcesOpenKey(key=>key+1);}
        } : undefined}/>
        </div>
      </div>,shell.composer)}
      {composerSources && <SourceDrawer key={sourcesOpenKey} rows={literatureDisplay(answerSourceRows(composerSources,sourcesFor(composerSources).refs))} message={composerSources} archived={historyIds.has(composerSources.id)}
        title="本条回答的来源与依据" question={questions.get(composerSources.id)?.text} close={()=>setComposerSources(null)}/>}
    </aside>
  </ObservationCatalogueContext.Provider>;
}
