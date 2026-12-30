import { arrivedCamera, earthCommand, type EarthView } from "./earth-view";
import { cellToLatLng } from "h3-js";
import { ResearchExplorer,type StudyGroup } from "./ResearchExplorer";
import { studyAnchors, useNetwork, useStudyPage } from "./study-directory";
import "./research-explorer.css";
import { useHomeComparisons } from "./use-home-comparisons";
import { cellCamera, questionCamera } from "./exploration-camera";
import { appendDictation, useDictation } from "./use-dictation";
import { Mic } from "lucide-react";
import { ResultContext } from "./ResultContext";
import { clarifyChoice, needsResult, resultChoices, type ResultHint } from "./result-intent";
import { type UsageSummary } from "./discovery-summary";
import { readCurrentPapers } from "../domain/current-paper-client";
import "./research-context.css";
import { ResearchHistory } from "./ResearchHistory";
import { preferredResearchProfile, readResearchExecutor, rememberResearchExecutor, runtimeExecutorLabel } from "../domain/runtime-executor-client";
import { useConversationSwitch, type NavigateStudy } from "./ConversationSwitch";
import { researchDisplayName } from "../domain/session-storage";
import { useStudyPosition } from "./use-study-position";
import { resumeId } from "./conversation-route";
import { ResearchSet } from "./research-set";
import { ServiceReceipts } from "./service-receipts";
import { productPage, useResultProductCoverage, type ProductPage } from "./geo-overlay/useResultProductCoverage";
import { captureScene } from "./turn-frame";
import type { CoverageBatch } from "../domain/coverage";
import { version as applicationVersion } from "../../package.json";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { productCoverageRamp } from "./geo-surface";
import { highlightCatalogueKey } from "./search-highlight";
import { isCompoundQuery } from "./parallel-variables";
import { readDiscoveryLocation, type DiscoveryLocation } from "./discovery-session";
import type { DispatchMode } from "./intent";
import type { AccessPage, AccessSection } from "../domain/data-access";
import "./research-entry.css";
import { Search, Database, FileText, MessageSquare, ArrowUp, BookOpen, ChevronDown, Clock3, Globe2, MapPin, X } from "lucide-react";
import { AccountButton } from "../components/AccountGate";
import { OneEarthLogo } from "../components/OneEarthLogo";
import { WorkbenchAbout } from "./WorkbenchAbout";
import { sameHomeCatalogue } from "./home-rotation";
import { useVisibleAdvance } from "./use-visible-advance";
import { recoveredAdvanceGuard } from "./advance-binding";
import type { AdvanceRecord } from "../domain/advance-draft";
import { accountSignal, hasAccount } from "../domain/account-runtime";
import type { CoverageSelection } from "../domain/coverage-attachment";
import { randomId } from "../domain/id";
import { type ResearchRecord } from "../domain/runtime-client";
import { emptyFilters } from "../domain/grid-input";
import type { PublishedHomeQuestion } from "../domain/chat-home";
import type { Filters } from "../domain/types";
import { scopeLabel } from "../domain/question-scope";
import { GeoView, homeCamera, type MapCamera, type MapEndpoints, type MapViewport } from "./GeoView";
import { archivedSelection, conflictingGrid, gridMarkers, gridRead, gridSourceAllowed, originalTurnRecord, restoreGridFilters, restoreGridLocation, storeGridLocation, type GridSide } from "./grid-workspace";
import { ComparisonReading } from "./ComparisonReading";
import type { ComparisonEntry, ComparisonOffer } from "./comparison";
import { useGridWorkspace } from "./use-grid-workspace";
import { useCoverage } from "./use-coverage";
import { useResearch, type Turn, type TurnReply } from "./use-research";
import { AnswerEvidence, GridPanel, PaperReading, SavedReferenceReading, SearchReading, TopicReading, TurnReading } from "./Reading";
import type { LayerPreview } from "./layers";
import { readEmbeddingOptions } from "./embedding";
import { LayersPanel } from "./LayersPanel";
import { useRainPreview } from "./use-rain-preview";
import type { RainViewport } from "./rain-preview";
import { useHomeQuestion, useHomeSuggestions } from "./use-home-question";
import { useLandingHighlight } from "./use-landing-highlight";
import { paperId } from "../domain/paper-record";
import { useIntensity } from "./use-intensity";
import { composerRoute, consumeDraft, editDraft, removeDraftAttachment, snapshotDraft,
  composerControls, restoreReceipt, storeDraft, storeReceipt, type SubmissionDraft } from "./composer";
import type { RequestTicket } from "./request-intent";
import { suggestionIndex, suggestionKeyAction } from "./suggestion-keys";
import { WorkbenchAddMenu, WorkbenchComposer, WorkbenchLayout } from "./workspace-ui";
import { rainFactors, rainGrid } from "../domain/rainfall";
import { followUpFromRecord } from "./follow-up-draft";
import { useCurrentPaperDraft } from "./use-current-paper-draft";
import type { CurrentPaper } from "../domain/current-paper-client";
import { useDraftFeedback, useWorkspaceDraft } from "./use-workspace-draft";
import { objectCanvasBack, useObjectCanvas } from "./workspace-ui/object-canvas";
import { chooseSplitKind } from "./workspace-ui/layout-rules";
import { WorkspaceToast } from "./workspace-ui/WorkspaceToast";
import { discoveryText } from "./discovery-query";

import { getSession, gridLink, readCamera, readDraft, receiptKey, setSession, writeStudyValue } from "./workspace-session";

type Panel = {kind:"study";id:string;camera:MapCamera;stamp:string;searchDraft?:string} | { kind: "grid" | "layers" } | { kind: "comparison"; entry: ComparisonEntry; camera: MapCamera } | { kind: "evidence"; id: string } | { kind: "search"; id: string; filters: Filters; receipt: SubmissionDraft; initialSection?: AccessSection; initialPage?: number } |
  { kind: "paper"; id: string; mapOnly?: boolean; gridRead?: { side: GridSide; sequence: number } } | { kind: "topic"; id: string; question: PublishedHomeQuestion; camera: MapCamera } |
  { kind: "saved-reference"; id: string; citation: number; sourceKey: string };

export function Workspace({ conversation, record, onNavigate }: { conversation: string; record?: ResearchRecord; onNavigate: NavigateStudy }) {
  const storedDraft = useMemo(() => readDraft(conversation), [conversation]);
  const [time, setTime] = useState(storedDraft.time);
  const drafts = useWorkspaceDraft(storedDraft.state);
  const { draft } = drafts.editor;
  const setDraft = drafts.updateDraft;
  const liveEditor = useRef<ReturnType<typeof useVisibleAdvance>["editor"] | undefined>(undefined);
  const acceptRecovered = useCallback((runId: string, binding?: AdvanceRecord) => {
    const key = receiptKey(conversation, runId);
    let receipt: SubmissionDraft | undefined;
    try { receipt = restoreReceipt(conversation, runId, JSON.parse(getSession(key) ?? "null")); }
    catch { return; }
    if (!receipt) return;
    const readEditor = liveEditor.current;
    const editor = readEditor?.();
    if (binding && (!editor || binding.runId !== runId)) return;
    const guard = binding && editor ? recoveredAdvanceGuard(binding,
      {runId,threadId:conversation,turnId:binding.turnId},editor,readEditor) : undefined;
    setDraft(previous => (guard && !guard(previous)) ||
      (receipt.draftRevision && receipt.draftRevision !== previous.revision) ? previous : consumeDraft(previous, receipt, runId));
  }, [conversation]);
  const research = useResearch(conversation, record, acceptRecovered);
  const readableSources = useMemo(() => new Map(research.turns.flatMap(turn => {
    const verified = originalTurnRecord(turn.record, turn, conversation);
    return verified ? [[verified.id, verified] as const] : [];
  })), [conversation, research.turns]);
  const deepLink = useMemo(gridLink, []);
  const storedGrid = useMemo(() => {
    // Ignore orphaned preview records left by earlier builds on the landing page.
    if (getSession("v21/pick-view/" + conversation) !== "grid" &&
        getSession("v21/view/" + conversation) !== "chat") return;
    try { return restoreGridLocation(JSON.parse(getSession("v21/pick/" + conversation) ?? "null")); }
    catch { return undefined; }
  }, [conversation]);
  const initialCamera = useMemo(() => deepLink ? { center: deepLink.point, zoom: [1, 2.6, 6.9, 18.3, 48.5, 128.5][deepLink.grid.n - 2] } : (() => {
    const saved=readCamera(conversation);
    // The landing overview must not inherit a previous map's deep zoom.
    if(record || storedGrid || getSession("v21/view/" + conversation)==="chat" ||
       readDiscoveryLocation(getSession("v21/search/" + conversation)) || new URLSearchParams(location.search).has("q"))return saved;
    return saved.zoom>1 ? homeCamera : saved;
  })(), [conversation,deepLink,record,storedGrid]);
  const [view, setView] = useState<MapViewport>();
  const camera = useRef(initialCamera);
  const [focusCamera, setFocusCamera] = useState<MapCamera>();
  const [filters, setFilters] = useState<Filters>(() => {
    try { return restoreGridFilters(JSON.parse(getSession("v21/filters/" + conversation) ?? "null")) ?? storedGrid?.filters ?? emptyFilters(); }
    catch { return storedGrid?.filters ?? emptyFilters(); }
  });
  const [candidates, setCandidates] = useState<CoverageBatch | null>(storedGrid?.batch ?? null);
  const coverage = useCoverage(conversation, filters, view, candidates);
  const [slot, setSlot] = useState({ year: 2026, singleYear: false });
  const [showIntensity, setShowIntensity] = useState(false);
  const intensity = useIntensity(coverage.access, coverage.snapshot.head, candidates ? undefined : view, filters, slot);
  const grids = useGridWorkspace(coverage.access, coverage.snapshot.head, coverage.snapshot.denied);
  const { focus: gridSide, slots: gridSlots } = grids.state;
  const picked = gridSlots[gridSide]?.request;
  const gridOpened = useRef(false);
  const searchKey = "v21/search/" + conversation;
  const [resume] = useState(() => {
    if (deepLink || record) return;
    const query = new URLSearchParams(location.search).get("q")?.trim();
    if (query && query.length <= 1000 && history.state?.openedSearch !== query)
      return { query, filters } as Partial<DiscoveryLocation> & Pick<DiscoveryLocation,"query"|"filters">;
    return readDiscoveryLocation(getSession(searchKey));
  });
  const [panels, setPanels] = useState<Panel[]>(() => resume ? [
    {kind:"search",id:resume.query,filters:resume.filters,initialSection:resume.section,initialPage:resume.page,
      receipt:snapshotDraft(draft,randomId(),false,[])},
    ...(resume.paper ? [{kind:"paper" as const,id:resume.paper}] : []),
  ] : []);
  const modeKey="v21/mode/"+conversation;
  const [dispatchMode,setDispatchMode] = useState<DispatchMode>(()=>{
    if (!draft.text.trim()) return "auto";
    const saved=getSession(modeKey);
    return saved==="research"||saved==="discover"?saved:"auto";
  });
  useLayoutEffect(()=>{setSession(modeKey,draft.text.trim()?dispatchMode:"auto");},[modeKey,dispatchMode,draft.text]);
  const [resultSection,setResultSection] = useState<AccessSection>(resume?.section ?? "clues");
  const [searchPage,setSearchPage] = useState(resume?.page ?? 0);
  const [resultHead,setResultHead] = useState<{operation:string;revision:number;catalogueKey:string;section:AccessSection; page:AccessPage; products?:ProductPage}>();
  const [summary,setSummary] = useState<UsageSummary>();
  const [choiceBusy,setChoiceBusy] = useState(false);
  const [topicOnly,setTopicOnly] = useState<{page: AccessPage; revision: string}>();
  const pendingScroll = useRef(resume?.scroll ?? 0);
  const searchScroll = useRef(resume?.scroll ?? 0);
  const priorKey = "v21/return-search/" + conversation;
  const [priorDiscovery,setPriorDiscovery] = useState<DiscoveryLocation | undefined>(() => readDiscoveryLocation(getSession(priorKey)));
  const [includeQuery, setIncludeQuery] = useState(true);
  const panel = panels.at(-1);
  const searchRoot = panels[0]?.kind === "search" ? panels[0] : undefined;
  const resultOperation = searchRoot?.receipt.operation;
  const clearResult = useCallback(()=>setResultHead(undefined),[]);
  const acceptResult = useCallback((page: AccessPage) => {
    if (!resultOperation) return;
    const catalogueKey = highlightCatalogueKey(page);
    const products=productPage(page,resultSection);
    setResultHead(old => old?.operation === resultOperation && old.revision === page.revision &&
      old.page === page && old.catalogueKey === catalogueKey && old.products?.key === products?.key && old.section === resultSection ? old :
      {operation:resultOperation,revision:page.revision,catalogueKey,section:resultSection,products,page});
    setSearchPage(page.page);
  },[resultOperation,resultSection]);
  const [comparisonMarkers, setComparisonMarkers] = useState<CoverageSelection[]>([]);
  const [comparisonEndpoints, setComparisonEndpoints] = useState<MapEndpoints>();
  const [mapMaximized, setMapMaximized] = useState(false);
  const [earthChoice, setEarthChoice] = useState<"split" | "edge" | undefined>(() => {
    const saved = getSession("v21/earth/" + conversation);
    return saved === "split" || saved === "edge" ? saved : undefined;
  });
  const [manualSplit, setManualSplit] = useState<number>();
  const [expandedTables, setExpandedTables] = useState<ReadonlySet<string>>(() => new Set());
  const onTableExpanded = useCallback((runId: string, expanded: boolean) => {
    setExpandedTables(previous => {
      if (previous.has(runId) === expanded) return previous;
      const next = new Set(previous);
      if (expanded) next.add(runId);
      else next.delete(runId);
      return next;
    });
  }, []);
  const [menuOpen, setMenuOpen] = useState(false);
  const readingRoot = useRef<HTMLDivElement>(null);
  const readingPositions = useRef(new WeakMap<Panel, number>());
  const rememberReader = () => {
    const scroll = readingRoot.current?.parentElement;
    if (panel && scroll) readingPositions.current.set(panel, scroll.scrollTop);
  };
  const [invalidComparisons, setInvalidComparisons] = useState<ReadonlySet<ComparisonOffer>>(() => new Set());
  const invalidateComparison = useCallback((offer: ComparisonOffer) => {
    setInvalidComparisons(previous => new Set(previous).add(offer));
  }, []);
  const origins = useRef<(HTMLElement | null)[]>([]);
  const returnFocus = useRef<HTMLElement | null>(null);
  const cameraBeforeArchive = useRef<MapCamera | undefined>(undefined);
  const backButton = useRef<HTMLButtonElement>(null);
  const answerPanel = useRef<HTMLDivElement>(null);
  const rememberEarthLine = useRef<(() => void) | null>(null);
  const [showChat, setShowChat] = useState(() => !!record || getSession("v21/view/" + conversation) === "chat");
  const [mobile, setMobile] = useState<"globe" | "chat" | "reading">(resume ? "reading" : showChat ? "chat" : "globe");
  const objectCanvas = useObjectCanvas(panel, mobile);
  const [tray, setTray] = useState<"time" | "scope" | "results" | undefined>();
  const [layer, setLayer] = useState<LayerPreview>();
  const [rainViewport, setRainViewport] = useState<RainViewport>();
  const [layerNotice, setLayerNotice] = useState("");
  const previewCamera=useRef<MapCamera | undefined>(undefined);
  const embedding=layer?.embedding;
  const selectLayerPreview = useCallback((value: LayerPreview | undefined) => {
    setLayerNotice(""); setLayer(value);
    if (value?.embedding) {
      previewCamera.current ??= camera.current;
      setFocusCamera({center:value.embedding.center,zoom:value.embedding.zoom});
      setHistorical(undefined);setMapMaximized(true);
    } else if (previewCamera.current) {
      setFocusCamera({...previewCamera.current});previewCamera.current=undefined;setMapMaximized(false);
    }
    if (value) { setPanels([]); setMobile("globe"); }
  }, []);
  const invalidateLayer = useCallback(() => {
    setLayer(undefined);
    setLayerNotice("图层范围或瓦片暂无法核对，请重新预览。");
  }, []);
  useEffect(()=>{
    if(!embedding || !layer) return;
    const control=new AbortController();
    const revoke=()=>{if(!control.signal.aborted) {
      selectLayerPreview(undefined);
      setLayerNotice("图层已更新或暂不可读取，请重新选择。");
    }};
    const review=()=>{
      if(document.hidden)return;
      void readEmbeddingOptions(layer.layer,control.signal).then(options=>{
        if(!options.some(x=>x.key===embedding.key&&x.route===embedding.route&&x.revision===embedding.revision)) revoke();
      }).catch(revoke);
    };
    const check=setInterval(review,30000);
    document.addEventListener("visibilitychange",review);window.addEventListener("offline",revoke);
    return ()=>{control.abort();clearInterval(check);window.removeEventListener("offline",revoke);
      document.removeEventListener("visibilitychange",review);embedding.image.close();};
  },[embedding,layer,selectLayerPreview]);
  const rainfall = useRainPreview(layer, rainViewport, invalidateLayer);
  const [historical, setHistorical] = useState<CoverageSelection>();
  const [executor, setExecutor] = useState(() => readResearchExecutor(conversation));
  const [localNotice, setLocalNotice] = useState("");
  const voice=useDictation(conversation, words=>{
    const text=appendDictation(draft.text,words);
    if(text===undefined){setLocalNotice("听写内容超过 4000 字，请缩短草稿后重试。");return;}
    setDraft(prev=>editDraft(prev,appendDictation(prev.text,words) ?? prev.text));
    setLocalNotice("");
    setDispatchMode("research");focusDraft();
  });
  const [about, setAbout] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const [inputFocused, setInputFocused] = useState(false);
  const [dismissedSuggestion, setDismissedSuggestion] = useState<string>();
  const [activeSuggestion, setActiveSuggestion] = useState<{ key: RequestTicket; index: number }>();
  const adopted = research.state?.range?.scope;
  const adoptedFit = useMemo(()=>{
    if(!adopted)return;
    const {id,grid,point}=adopted.selection;
    const utcWindow=adopted.coverageScope.summary.filters.utcWindow;
    return {selection:{id,grid,point},coverageRevision:adopted.coverageScope.revision,...(utcWindow?{utcWindow}:{})};
  },[adopted]);
  const preferredExecutor = useMemo(() => preferredResearchProfile(research.profiles, executor), [research.profiles, executor]);
  const selectedExecutor = preferredExecutor?.availability.state === "available" ? preferredExecutor : undefined;
  const executorLabel = selectedExecutor && runtimeExecutorLabel(selectedExecutor);
  const availableExecutors = research.profiles.filter(item => item.availability.state === "available");
  function chooseExecutor(id: string) {
    const choice = availableExecutors.find(profile => profile.id === id);
    if (!choice) return;
    setExecutor(choice.selection);
    setLocalNotice(rememberResearchExecutor(conversation, choice.selection) ? "" : "当前选择仅在此页面生效。");
  }
  const currentTurn = research.turns.at(-1);
  const arrival = useMemo(() => arrivedCamera(currentTurn?.answer?.runtimeActionReceipts), [currentTurn?.answer]);
  const seenArrival = useRef("");
  useEffect(() => {
    if (!arrival || !currentTurn || !showChat || panel || historical || layer || record || currentTurn.runId === seenArrival.current) return;
    seenArrival.current = currentTurn.runId;
    setFocusCamera(arrival);
  }, [arrival, currentTurn, showChat, panel, historical, layer, record]);
  const lastAnswer = [...research.turns].reverse().find(turn => !!turn.answer && turn.threadId === conversation);
  const catalogue = currentTurn && originalTurnRecord(currentTurn.record, currentTurn, conversation)?.result.resultBatch;
  const availableBatch = catalogue?.kind === "catalogue" && catalogue.status === "complete" &&
    catalogue.taskId === currentTurn?.runId && catalogue.turnId === currentTurn.turnId && catalogue.conversationId === conversation &&
    Array.isArray(catalogue.itemIds) && catalogue.itemIds.length <= 10000 &&
    catalogue.itemIds.every(id => typeof id === "string" && id.length > 0 && id.length <= 500) ? catalogue.itemIds : undefined;
  const pendingConfirmation = !!research.pendingCard;
  const isHome = !showChat && !panel && !embedding;
  const hasHistory = !!record || research.turns.length > 0;
  const [customTitle,setCustomTitle] = useState<string>();
  useEffect(()=>{
    if (!hasHistory) return;
    let active=true;
    void researchDisplayName(conversation).then(value=>{if(active && value)setCustomTitle(value);}).catch(()=>{});
    return ()=>{active=false;};
  },[conversation,hasHistory]);
  const studyTitle = customTitle || research.turns[0]?.question.replace(/[a-f0-9]{64}/giu,"〔已隐藏〕").slice(0,80);
  const resumeConversation = isHome && !hasHistory ? resumeId(conversation) : undefined;
  const switchBusy = voice.busy || research.sending || research.rangeBusy || choiceBusy;
  const switching = useConversationSwitch({
    conversation, navigate:onNavigate, current:()=>changeView("chat"), busy:switchBusy, hasHistory,
    unsent:!!draft.text.trim() || !!draft.attachments.length, pending:!!pendingConfirmation,
    scoped:!!(adopted || picked || filters.period || filters.place || time.year || time.from || time.until),
    notice:setLocalNotice
  });
  // An existing thread from an earlier build may have been parked on the landing page.
  // Never let a blank-looking Composer append to it.
  useLayoutEffect(()=>{
    if (isHome && hasHistory) { setShowChat(true);setMobile("chat"); }
  },[isHome,hasHistory]);
  const [questionPool, setQuestionPool] = useState<readonly PublishedHomeQuestion[]>([]);
  const homeIdle = isHome && !about && !draft.text.trim() && !candidates && !layer && !adopted && !picked &&
    !tray && !menuOpen && !mapMaximized && !historical && !voice.busy && !draft.attachments.length;
  const browseEligible=!candidates && !layer && !adopted && !historical && !time.from && !time.until && !time.year && !time.source &&
    !slot.singleYear && slot.year===2026 && !filters.source && !filters.type && !filters.period && !filters.place;
  const homeQuestion = useHomeQuestion(coverage.snapshot.head, homeIdle && !browseEligible, camera, setQuestionPool);
  const submitRoute = composerRoute({ text: draft.text, adopted: !!adopted, references: draft.attachments.length,
    mode:dispatchMode, pending: pendingConfirmation,
    resultActive: !!panel, researchActive: showChat && (research.turns.length > 0 || !!record) });
  const ordinaryResearch = submitRoute === "research" && !pendingConfirmation;
  const settled = [...research.turns].reverse().find(turn => !turn.reading && !turn.unverified)?.runId;
  const advance = useVisibleAdvance(conversation, draft, lastAnswer?.runId ?? null, research.state?.revision,
    ordinaryResearch && !research.restoring && !research.rangeBusy && !research.sending, ordinaryResearch, settled);
  useLayoutEffect(()=>{liveEditor.current=advance.editor;return ()=>{liveEditor.current=undefined;};},[advance.editor]);
  const productCoverage = !intensity.reading.frame && !intensity.reading.pending && !layer &&
    slot.year === 2026 && !slot.singleYear && !!coverage.snapshot.head?.current &&
    coverage.snapshot.products.size > 0 && !coverage.snapshot.denied;
  const activeQuery = panel?.kind === "search" ? panel.id : "";
  const useQueryHint = !!activeQuery && includeQuery && submitRoute === "research" && !pendingConfirmation &&
    !draft.attachments.length && !adopted && !draft.text.includes(activeQuery);
  const queryHint = useQueryHint ? "检索主题「" + activeQuery + "」" : "";
  const searchPreview = isHome && submitRoute === "discover";
  const homeHead = coverage.snapshot.head;
  const suggestionAuthority = JSON.stringify([conversation, coverage.snapshot.denied, homeHead?.current, homeHead?.revision, homeHead?.doiHead]);
  const homeSuggestions = useHomeSuggestions(draft.text, filters, searchPreview && !about && !coverage.snapshot.denied, draft.revision, suggestionAuthority);
  const materialTicket = homeSuggestions.ticket;
  const counts = homeSuggestions.counts;
  const queryText=draft.text.trim();
  const relatedQuestions=useStudyPage(browseEligible&&!coverage.snapshot.denied?homeHead:undefined,"match",
    isHome&&inputFocused&&!about&&!draft.attachments.length&&dispatchMode!=="research"&&queryText.length>=2&&queryText.length<=250&&!/[\r\n]/.test(queryText)?queryText:undefined);
  const questionOptions=relatedQuestions.groups.slice(0,2).map(study=>({title:study.title,subtitle:"科研问题",study,icon:MessageSquare}));
  const suggestionKey=useMemo<RequestTicket|undefined>(()=>relatedQuestions.groups.length?
    {key:JSON.stringify([materialTicket?.key,draft.revision,relatedQuestions.groups.map(g=>g.key)])}:materialTicket,
    [materialTicket,draft.revision,relatedQuestions.groups,counts]);
  const libraryOptions=counts ? [
    {title:"查找“"+queryText+"”",subtitle:homeSuggestions.catalogues?.paper.state==="ready"?
      counts.clues+" 条资料线索":"目录待核",section:undefined,icon:Search},
    ...(counts.entities ? [{title:"海纳与实体数据",subtitle:homeSuggestions.catalogues?.haina.state==="ready" ? counts.entities+" 份":"目录待核",section:"entities" as const,icon:Database}] : []),
    ...(counts.timely ? [{title:"及时数据",subtitle:counts.timely+" 份",section:"timely" as const,icon:Globe2}] : []),
  ]:[];
  const suggestions = inputFocused && !about && dismissedSuggestion !== draft.revision ? [
    ...(!counts?.clues?[...questionOptions,...libraryOptions]:[...libraryOptions,...questionOptions]),
    ...homeSuggestions.rows.slice(0,questionOptions.length?1:2).map(({asset},assetIndex)=>({title:asset.title,subtitle:asset.source,assetIndex,icon:FileText})),
  ] : [];
  const activeIndex = suggestionIndex(activeSuggestion, suggestionKey, suggestions.length);
  const highlightResult = activeQuery && resultHead?.operation === resultOperation && resultHead?.section === resultSection ? resultHead : undefined;
  const contextPage=highlightResult?.page;
  const choices=useMemo(()=>resultChoices(contextPage,resultSection,summary),[contextPage,resultSection,summary]);
  const considerChoices=!!activeQuery && !pendingConfirmation && !draft.attachments.length && !adopted &&
    submitRoute==="research" && includeQuery && needsResult(draft.text) &&
    !(topicOnly?.page===contextPage && topicOnly?.revision===draft.revision);
  const showContext=!!activeQuery && choices.length>0 && !pendingConfirmation;
  const contextRequest=useRef<AbortController | null>(null);
  useLayoutEffect(()=>{
    return ()=>{contextRequest.current?.abort();contextRequest.current=null;};
  },[contextPage,draft.revision,conversation,adopted]);
  useLayoutEffect(()=>{setChoiceBusy(false);},[contextPage,draft.revision,conversation,adopted]);
  const resultTicket = useMemo(()=>highlightResult && ({key:JSON.stringify([highlightResult.operation,
    highlightResult.section,highlightResult.page.page,highlightResult.revision,highlightResult.catalogueKey])}),[highlightResult]);
  const queryForMap = searchPreview ? draft.text : activeQuery;
  const {highlight:landingHighlight,unavailable:highlightUnavailable} = useLandingHighlight(!!(searchPreview || highlightResult) && !candidates && !isCompoundQuery(queryForMap),
    queryForMap, activeQuery && searchRoot ? searchRoot.filters : filters,
    highlightResult?.revision ?? homeSuggestions.revision, highlightResult?.catalogueKey ?? homeSuggestions.catalogueKey,
    coverage.snapshot.head, view, resultTicket ?? materialTicket,
    () => { coverage.refreshCoverage(); homeSuggestions.refresh(); }, highlightResult?.section);
  const verifiedHead = coverage.snapshot.denied ? undefined : coverage.snapshot.head;
  const resultProducts = useResultProductCoverage(!candidates && !layer && !landingHighlight && panel?.kind === "search" ?
    highlightResult?.products : undefined, searchRoot?.filters ?? filters, verifiedHead, view);
  const gridReading = gridRead(gridSlots[gridSide], verifiedHead);
  const markers = useMemo(() => gridMarkers(grids.state), [grids.state]);
  const details = gridReading.state === "ready" ? gridReading.data : undefined;
  const canAdopt = !research.restoring && !!(details?.products && !conflictingGrid(details) && research.state && !research.rangeBusy && !research.sending);
  const alreadyAdopted = !!(adopted && details && adopted.coverageScope.revision === details.coverage.revision &&
    adopted.coverageScope.id === details.coverage.id);
  const viewportValues = useMemo(() => ({ products: coverage.snapshot.products, dois: coverage.snapshot.dois }),
    [coverage.snapshot.products, coverage.snapshot.dois]);

  const draftSaved = useRef(true);
  useLayoutEffect(() => {
    const value = JSON.stringify({ ...storeDraft(draft), time });
    const saved = writeStudyValue("v21/draft/" + conversation, value, hasHistory && !record);
    if (!saved && draftSaved.current && (draft.text || draft.attachments.length))
      setLocalNotice("浏览器无法保存草稿，请在切换前复制需要保留的文字。");
    draftSaved.current = saved;
  }, [conversation, draft, time, hasHistory, record]);
  const draftPapers = useCurrentPaperDraft(draft, setDraft, adopted ? 9 : 10, setLocalNotice);
  useEffect(() => { setSession("v21/view/" + conversation, showChat ? "chat" : "globe"); }, [conversation, showChat]);
  useLayoutEffect(() => {
    const scroll = readingRoot.current?.parentElement;
    if (panel && mobile === "reading" && scroll) scroll.scrollTop = readingPositions.current.get(panel) ?? 0;
    const target = returnFocus.current;
    returnFocus.current = null;
    if (target?.isConnected && !target.closest("[hidden], [inert]")) target.focus({ preventScroll: true });
    else if (panel && panel.kind !== "search" && mobile === "reading") backButton.current?.focus({ preventScroll: true });
    else if (target?.matches("[data-geo-callout]")) input.current?.focus({ preventScroll: true });
  }, [panel, mobile]);
  useLayoutEffect(() => {
    if (activeIndex >= 0) document.getElementById(`v21-suggestion-${activeIndex}`)?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);
  const rememberReading=useStudyPosition(answerPanel,conversation,currentTurn?.runId,showChat && mobile==="chat",research.restoring,research.sending);
  useLayoutEffect(() => {
    if (gridOpened.current || accountSignal.aborted) return;
    gridOpened.current = true;
    if (resume) {
      if (new URLSearchParams(location.search).get("q")?.trim() === resume.query)
        history.replaceState({ ...history.state, openedSearch:resume.query },"",location.href);
      return;
    }
    if (showChat && record) return;
    if (deepLink && (!showChat || history.state?.v21Cell !== deepLink.id)) {
      history.replaceState({ ...history.state, v21Cell: deepLink.id }, "", location.href);
      grids.open({ selection: deepLink, filters, camera: initialCamera, batch: candidates });
      setPanels([{ kind: "grid" }]); setMobile("reading");
    } else if (storedGrid) {
      grids.open(storedGrid);
      if (!showChat && getSession("v21/pick-view/" + conversation) === "grid") {
        setPanels([{ kind: "grid" }]); setMobile("reading");
      }
    }
  }, [conversation, deepLink, filters, grids.open, initialCamera, record, showChat, storedGrid]);

  useEffect(() => {
    setSession("v21/pick/" + conversation, picked ? JSON.stringify(storeGridLocation(picked)) : "");
    setSession("v21/pick-view/" + conversation, mobile === "reading" && panel?.kind === "grid" ? "grid" : "");
  }, [conversation, mobile, panel, picked]);

  useEffect(() => { setSession("v21/filters/" + conversation, JSON.stringify(filters)); }, [conversation, filters]);

  const onCamera = useCallback((next: MapCamera, transient = false) => {
    camera.current = next;
    if (!transient && !cameraBeforeArchive.current && !previewCamera.current) setSession("v21/camera/" + conversation, JSON.stringify(next));
  }, [conversation]);

  const discoveryLocation = useMemo<DiscoveryLocation | undefined>(() => searchRoot ? ({
    query:searchRoot.id, filters:searchRoot.filters, section:resultSection, page:searchPage,
    paper:panel?.kind === "paper" && !panel.gridRead && !panel.mapOnly ? panel.id : undefined,
  }) : undefined,[searchRoot,resultSection,searchPage,panel]);
  useLayoutEffect(()=>{
    if (!discoveryLocation) { setSession(searchKey,""); return; }
    const container = readingRoot.current?.parentElement;
    const save = () => {
      if (panel?.kind === "search" && container && !pendingScroll.current) searchScroll.current=container.scrollTop;
      setSession(searchKey,JSON.stringify({...discoveryLocation,scroll:searchScroll.current}));
    };
    save();
    window.addEventListener("pagehide",save);
    return () => window.removeEventListener("pagehide",save);
  },[discoveryLocation,searchKey,panel]);
  useLayoutEffect(()=>{
    const el=readingRoot.current?.parentElement;
    if (panel?.kind !== "search" || !el || !pendingScroll.current || resultHead?.operation !== resultOperation) return;
    const target=pendingScroll.current;
    const frame=requestAnimationFrame(()=>{ el.scrollTop=target; pendingScroll.current=0; });
    return ()=>cancelAnimationFrame(frame);
  },[panel,resultHead,resultOperation]);
  function open(next: Panel, stack = true) {
    if (panel?.kind === "search") searchScroll.current=readingRoot.current?.parentElement?.scrollTop ?? 0;
    if (next.kind === "search") {
      if (!stack && (panel?.kind === "topic" || panel?.kind === "study") && picked) leaveExploration();
      setResultSection(next.initialSection ?? "clues"); setSearchPage(next.initialPage ?? 0);
      setResultHead(undefined); setIncludeQuery(true); setDispatchMode("auto");
      pendingScroll.current=0; searchScroll.current=0;
    }
    if(embedding && next.kind!=="layers")selectLayerPreview(undefined);
    rememberReader();
    objectCanvas.restore();
    setMapMaximized(false);
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (stack) origins.current = [...origins.current.slice(0, panels.length), trigger];
    else origins.current = [panel ? origins.current[0] ?? trigger : trigger];
    setPanels(previous => stack ? [...previous, next] : [next]);
    setMobile("reading");
  }
  function openSearch(text:string, section?:AccessSection) {
    const term = discoveryText(text);
    if (term.state !== "ready") { setLocalNotice("请选择长度不超过 1000 个字符的检索词。"); return; }
    open({kind:"search",id:term.text,filters,initialSection:section,receipt:snapshotDraft(draft,randomId(),false,[])},false);
  }
  function focusDraft() {
    requestAnimationFrame(()=>{input.current?.focus({preventScroll:true});});
  }
  function prepareResearch(question:string) {
    if (pendingConfirmation || research.sending || choiceBusy) return;
    const existing=draft.text.trim();
    const next=existing && existing!==question ? existing : question;
    if (!next) return;
    if (next.length>4000) {setLocalNotice("问题过长，请缩短后重试。");return;}
    if (!existing) setDraft(previous=>editDraft(previous,next));
    setLocalNotice(existing && existing!==question ? "已保留你的草稿。确认内容后发送。" : "");
    setDispatchMode("research");setIncludeQuery(true);setTray(undefined);focusDraft();
  }
  function useTopicOnly() {
    if (!contextPage) return;
    setTopicOnly({page:contextPage,revision:draft.revision});
    setLocalNotice("");setTray(undefined);focusDraft();
  }
  async function chooseContext(choice:ResultHint) {
    if (!contextPage || !choices.includes(choice) || contextRequest.current || research.sending || pendingConfirmation) return;
    const controller=new AbortController();
    contextRequest.current=controller;
    const active=()=>contextRequest.current===controller && !controller.signal.aborted && !accountSignal.aborted;
    const text=considerChoices || !draft.text.trim() || choice.kind!=="paper" ? clarifyChoice(choice,draft.text) : draft.text;
    if (text.length>4000) {contextRequest.current=null;setLocalNotice("请先缩短草稿，再带入资料。");return;}
    setChoiceBusy(true);setLocalNotice("");
    try {
      if (choice.kind==="paper") {
        if (draft.attachments.length>=(adopted ? 9 : 10)) throw Error("本轮最多带入 10 项，请先移除其他引用。");
        const expected=verifiedHead?.current ? verifiedHead.doiHead : undefined;
        const page=await readCurrentPapers([choice.id],controller.signal,expected);
        if (!active()) return;
        if (page.head.revision!==contextPage.catalogues?.paper.revision || page.records[0]?.id!==choice.id)
          throw Error("资料版本已变更，请重新检索后选择。");
        const ok=await draftPapers.add({id:choice.id,dsKey:page.records[0].dsKey,head:page.head},active);
        if (!ok || !active()) return;
      }
      setDraft(previous=>previous.revision===draft.revision ? editDraft(previous,text) : previous);
      if (choice.kind!=="paper") setIncludeQuery(false);
      setDispatchMode("research");setTray(undefined);focusDraft();
    } catch(error) {
      if (active()) setLocalNotice(error instanceof Error ? error.message : "当前资料无法核实，请重新选择。");
    } finally {
      if (contextRequest.current===controller) {contextRequest.current=null;setChoiceBusy(false);}
    }
  }
  function useLayerName() {
    if(!embedding || !layer || pendingConfirmation || research.sending)return;
    const name="《"+layer.layer.title+"》 · "+(embedding.date ? "大兴安岭 "+embedding.date : embedding.label);
    const ask=draft.text.trim() || "请查找这份资料，核对覆盖范围、嵌入颜色的含义和使用限制。";
    const text=ask.includes(name)?ask:name+"\n"+ask;
    if(text.length>4000){setLocalNotice("请先缩短草稿，再带入图层名称。");return;}
    setDraft(previous=>editDraft(previous,text));setDispatchMode("research");setIncludeQuery(false);
    setLocalNotice("已带入图层名称和预览条件。未发送图像或更改研究范围。");focusDraft();
  }
  function prepareTitle(title:string) {
    const topic = title.trim();
    if (!topic || pendingConfirmation || research.sending) return;
    const prompt = draft.text.includes("《"+topic+"》") ? draft.text : draft.text.trim() ? "关于《"+topic+"》："+draft.text :
      "请核对《"+topic+"》的适用范围、时间和获取条件。";
    if (prompt.length > 4000) { setLocalNotice("请先缩短草稿，再带入资料标题。"); return; }
    setDraft(previous => editDraft(previous,prompt));
    setIncludeQuery(false); setDispatchMode("research"); setLocalNotice("");
    requestAnimationFrame(()=>input.current?.focus());
  }
  function chooseSuggestion(index: number, expected = suggestionKey) {
    const suggestion = suggestions[index];
    if (!suggestion || expected !== suggestionKey || !expected) return;
    if ("study" in suggestion) {
      if(!relatedQuestions.groups.includes(suggestion.study))return;
      setActiveSuggestion(undefined);
      openStudy(suggestion.study,draft.revision);return;
    }
    if ("section" in suggestion) {
      setActiveSuggestion(undefined);
      open({kind:"search", id:draft.text.trim(), filters, initialSection:suggestion.section,
        receipt:snapshotDraft(draft,randomId(),true,[])},false);
      return;
    }
    if(!materialTicket)return;
    const asset = homeSuggestions.pick(materialTicket, suggestion.assetIndex);
    if (!asset) return;
    setActiveSuggestion(undefined);
    if (paperId(asset.id)) open({ kind: "paper", id: asset.id }, false);
    else open({ kind: "search", id: asset.title, filters, receipt: snapshotDraft(draft, randomId(), false, []) }, false);
  }
  function openQuestion(question: PublishedHomeQuestion) {
    if (hasAccount() || !verifiedHead?.current || !verifiedHead.doiHead || !sameHomeCatalogue(question,verifiedHead.doiHead)) return;
    open({kind:"topic",id:question.questionKey,question,camera:camera.current});
    const next = questionCamera(question,camera.current);
    if (next) setFocusCamera(next);
  }
  function leaveExploration() {
    if (picked) {
      grids.clear();
      setCandidates(null);
      if (tray === "scope") setTray(undefined);
      if (deepLink && new URLSearchParams(location.search).get("cell") === deepLink.id) {
        const url = new URL(location.href);
        url.searchParams.delete("cell");
        history.replaceState(history.state, "", url);
      }
    }
    const source = panels[0];
    const previous = picked?.camera ?? ((source?.kind === "topic" || source?.kind === "study") ? source.camera : undefined);
    if (previous) setFocusCamera({ ...previous, animate:true });
  }
  function back() {
    rememberReader();
    const intent = objectCanvasBack(objectCanvas.mode, panels.length);
    if (intent === "restore-side") { objectCanvas.restore(); return; }
    if (panel?.kind === "comparison") setFocusCamera({ ...panel.camera });
    returnFocus.current = origins.current.pop() ?? null;
    if (intent === "pop") {
      if ((panel?.kind === "topic" || panel?.kind === "study")) setFocusCamera({ ...panel.camera, animate:true });
      if (panel?.kind === "grid") leaveExploration();
      setPanels(previous => previous.slice(0, -1)); return;
    }
    if (!showChat || (panel?.kind === "topic" || panel?.kind === "study")) {
      if (showChat && (panel?.kind === "topic" || panel?.kind === "study")) setFocusCamera({ ...panel.camera, animate:true });
      else leaveExploration();
    }
    setPanels([]); setMobile(showChat ? "chat" : "globe");
  }
  function home() {
    if(embedding)selectLayerPreview(undefined);
    rememberReader(); setMapMaximized(false);
    if (panel?.kind === "comparison") setFocusCamera({ ...panel.camera });
    if (cameraBeforeArchive.current) setFocusCamera({ ...cameraBeforeArchive.current });
    cameraBeforeArchive.current = undefined;
    leaveExploration();
    if (!adopted) setFocusCamera({ ...homeCamera, animate:true });
    setTray(undefined); setMenuOpen(false);
    setDispatchMode("auto"); setShowChat(false); setPanels([]); setMobile("globe"); setHistorical(undefined);
  }
  const onSelect = (selection: CoverageSelection) => {
    cameraBeforeArchive.current = undefined;
    previewCamera.current=undefined;
    const root = panels[0];
    const entryCamera = picked?.camera ?? ((root?.kind === "topic" || root?.kind === "study") ? root.camera : camera.current);
    const location = { selection, filters, camera: entryCamera, batch: candidates };
    setFocusCamera(cellCamera(selection,camera.current));
    if (gridSlots.B) grids.replace(gridSide, location, coverage.snapshot.head);
    else grids.open(location, coverage.snapshot.head);
    setLayer(undefined); setHistorical(undefined); setLocalNotice("");
    open({ kind: "grid" }, panel?.kind === "search");
  };
  function limitGrid(batch: CoverageBatch | null) {
    if (!picked) return;
    coverage.refreshCoverage();
    setCandidates(batch); setLayer(undefined); setShowIntensity(false); setLocalNotice("");
    grids.open({ selection: picked.selection, filters, camera: picked.camera, batch });
    setHistorical(undefined);
    setTray(undefined);
    open({ kind: "grid" }, false);
  }
  function recheckCell() {
    if (!picked) return;
    grids.replace(gridSide, picked);
    coverage.refreshCoverage();
  }
  function gridPaperAllowed(entry: { side: GridSide; sequence: number }, id: string, mapOnly: boolean, attaching = false) {
    const slot = gridSlots[entry.side];
    if (slot?.request.sequence !== entry.sequence) return false;
    const read = gridRead(slot, verifiedHead);
    return read.state === "ready" && gridSourceAllowed(read.data, id, mapOnly) && (!attaching || !conflictingGrid(read.data));
  }
  function add(parent: CurrentPaper, stillActive: () => boolean) {
    void draftPapers.add(parent, stillActive, "follow-up").then(confirmed => {
      if (confirmed && stillActive()) { setTray("scope"); input.current?.focus(); }
    });
  }
  function changeTime(event: FormEvent) {
    event.preventDefault();
    const { from, until, source, year } = time;
    if (!!from !== !!until || (from && until && from > until)) { setLocalNotice("请选择有效的观测起止日期。"); return; }
    const start = from ? Date.parse(from + "T00:00:00Z") : undefined;
    const end = until ? Date.parse(until + "T00:00:00Z") + 86400000 : undefined;
    if ((from && !Number.isFinite(start)) || (until && !Number.isFinite(end))) { setLocalNotice("请选择有效的观测日期。"); return; }
    const next: Filters = { ...emptyFilters(), source,
      ...(start !== undefined && end !== undefined ? { period: [new Date(start).getUTCFullYear(), new Date(end - 1).getUTCFullYear()], utcWindow: [start, end] } : {}),
    };
    setLocalNotice(year ? "目录发布年份未知，已保留在草稿中，未用于筛选。" : "");
    if (picked) grids.replace(gridSide, { ...picked, filters: next });
    setFilters(next); selectLayerPreview(undefined); setTray(undefined);
    if (panel?.kind === "search") {
      open({kind:"search",id:panel.id,filters:next,initialSection:resultSection,receipt:snapshotDraft(draft,randomId(),false,[])},false);
    }
    if (panel?.kind === "grid") open({ kind: "grid" }, false);
  }
  function revealEarth(next: EarthView) {
    const choice = next === "edge" ? "edge" : "split";
    setEarthChoice(choice);
    setSession("v21/earth/" + conversation, choice);
    setMapMaximized(next === "wide");
    setMobile(next === "wide" || (next === "split" && matchMedia("(max-width:780px)").matches) ? "globe" : "chat");
  }
  function changeView(tab: typeof mobile) {
    rememberReader();
    if (tab !== "globe") setMapMaximized(false);
    if (tab !== "globe" && cameraBeforeArchive.current) {
      setFocusCamera({ ...cameraBeforeArchive.current });
      cameraBeforeArchive.current = undefined;
      setHistorical(undefined);
    }
    setMobile(tab);
    if (tab === "chat") {
      if(embedding)selectLayerPreview(undefined);
      if (panel && !research.turns.length && !showChat) {
        if (searchRoot) { setPanels([searchRoot]); setMobile("reading"); }
        else { home(); requestAnimationFrame(()=>input.current?.focus()); }
        return;
      }
      setPanels([]); setShowChat(true);
    }
  }
  function send(question: string, parent?: Turn, reply?: TurnReply, consumeText = true) {
    if (!question.trim() || research.sending || voice.busy) return;
    if (research.restoring || (isHome && hasHistory)) {
      setLocalNotice("原会话尚未核对完成，请稍后再试或新建研究。");return;
    }
    if (question.length > 4000) { setLocalNotice("问题和检索主题合计超过 4000 个字符，请缩短后再发送。"); return; }
    if (!selectedExecutor && !reply) { setLocalNotice("当前没有可用的研究执行器。"); return; }
    const attachments = reply ? [] : draft.attachments;
    const receipt = snapshotDraft(draft, randomId(), consumeText, attachments);
    setLocalNotice("");
    void research.send({ advance: reply ? undefined : advance.prepare, onAdvanceConflict: advance.invalidate,
      validateAttachments: signal => draftPapers.verifyForSend(draft, signal),
      question, frame:reply ? undefined : captureScene(panel?.kind, parent), executor: selectedExecutor, readHead: coverage.access.head, parent, reply,
      onSubmitting: () => {
        setSession(receiptKey(conversation, receipt.operation), JSON.stringify(storeReceipt(receipt)));
        if (discoveryLocation) {
          setPriorDiscovery(discoveryLocation);
          setSession(priorKey,JSON.stringify(discoveryLocation));
        }
        if(embedding)selectLayerPreview(undefined);
        setDispatchMode("auto"); setShowChat(true); setMapMaximized(false); setMobile("chat"); setPanels([]);
      },
      onNotSubmitted: setLocalNotice, runId: receipt.operation,
      onAccepted: (operation, guard) => setDraft(previous =>
        guard && !guard(previous) ? previous : consumeDraft(previous, receipt, operation)),
    });
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const question = draft.text.trim();
    if (voice.busy || submitRoute === "empty" || choiceBusy || contextRequest.current) return;
    const command = showChat && !panel && !pendingConfirmation && !draft.attachments.length && !embedding && earthCommand(question);
    if (command) {
      // Typed view commands bypass the layout's button and pointer handlers.
      rememberEarthLine.current?.();
      revealEarth(command);
      setDraft(previous=>editDraft(previous,"")); setLocalNotice(""); setTray(undefined);
      return;
    }
    if (considerChoices) {
      if (showContext) {setTray("results");setLocalNotice("");}
      else setLocalNotice("当前页没有可核对的候选。请明确资料名称，或在主题中取消带入检索。");
      return;
    }
    if (submitRoute === "discover") {
      const query = discoveryText(draft.text);
      if (query.state === "too-long") setLocalNotice("查找词不能超过 1000 个字符。");
      if (query.state !== "ready") return;
      setLocalNotice(""); open({ kind: "search", id: query.text, filters, receipt: snapshotDraft(draft, randomId(), true, []) }, false); return;
    }
    if(voice.notice) voice.cancel();
    const parent = research.pendingCard ?? lastAnswer;
    if (parent?.interrupt?.status === "pending" && parent.interrupt.kind === "question-check")
      send(question, parent, { choice: "edited", dataQuestion: question });
    else if (parent?.interrupt?.status === "pending" && parent.interrupt.kind !== "question-check")
      send(question, parent, { text: question });
    else send(queryHint ? queryHint + "\n" + question : question, parent);
  }
  function viewArchivedRange(turn: Turn) {
    const selection = archivedSelection(originalTurnRecord(turn.record, turn, conversation));
    if (!selection) return;
    cameraBeforeArchive.current ??= camera.current;
    setHistorical(selection); setMobile("globe");
    setFocusCamera({ center: selection.point, zoom: [1, 2.6, 6.9, 18.3, 48.5, 128.5][selection.grid.n - 2] ?? 1 });
  }

  const embedded = typeof document !== "undefined" && !!document.getElementById("root")?.closest('[data-embedded="true"]');
  const { landing, menu: showMenu, shelf: showShelf } = composerControls({
    homeGlobe: isHome && mobile !== "chat", embedded, hasScope: !!(picked || adopted || draft.attachments.length || activeQuery),
    hasTime: !!(time.from || time.until || time.year || time.source || filters.period || filters.source), trayOpen: !!tray,
  });
  useLayoutEffect(() => {
    if (!showMenu) setMenuOpen(false);
    if (!showShelf || (tray==="results" && !showContext)) setTray(undefined);
  }, [showMenu, showShelf, showContext, tray]);
  const scopeStatus = activeQuery && !adopted && !picked && !draft.attachments.length ? (includeQuery ? "主题 · " + activeQuery.slice(0,18) : "范围") : adopted ? adopted.selection.grid.label + " 已采用" : picked ? picked.selection.grid.label + " 待采用" : "空间条件";

  const followUp = currentTurn && !research.sending && !currentTurn.reading && !currentTurn.problem && currentTurn.interrupt?.status !== "pending"
    ? followUpFromRecord(originalTurnRecord(currentTurn.record, currentTurn, conversation)) : undefined;
  const draftFeedback = useDraftFeedback(drafts.editor, followUp, drafts.clear, input);

  const conversationContent = !showChat ? <div className="v21-hero"><h1>让地球成为一个整体，<span>可被理解，可被计算。</span></h1></div> :
          <div className="v21-conversation">
            {research.turns.map(turn => <Fragment key={turn.runId}>
              <TurnReading turn={turn} original={originalTurnRecord(turn.record, turn, conversation)} evidence={() => open({ kind: "evidence", id: turn.runId })}
                followUp={followUp?.runId === turn.runId ? followUp : undefined}
                onFollowUp={requested => drafts.apply(requested, followUp)}
                sending={research.sending || research.savingHistory || !!turn.historySave} confirmationError={research.chatError || turn.problem} onTableExpanded={onTableExpanded}
                onRestoreQuestion={prepareResearch}
                canRestore={!draft.text.trim() && !pendingConfirmation && !draft.attachments.length && !voice.busy && !choiceBusy}
                stop={() => { void research.stop(turn); }} lookup={() => { void research.lookup(turn); }}
                reply={(reply, label) => send(label, turn, reply, false)} />
              {turn.historySave && <p role="alert">
                {turn.historySave==="unconfirmed" ? "本轮已受理，暂时无法重新核对原任务。请保留草稿，避免重复发送。" :
                  "本轮已受理，本地历史尚未保存。请勿重复发送。"}
                <button type="button" disabled={research.savingHistory || turn.reading || research.sending || research.rangeBusy}
                  onClick={()=>{ void research.retryHistorySave(turn); }}>
                  {turn.historySave==="saving" ? "正在核对…" : "核对并保存原任务"}
                </button>
              </p>}
            </Fragment>)}
            {research.turns.filter(turn=>!turn.historySave && turn.canDefer && turn.unverified && !turn.reading).map(turn=>
              <p key={"pending-"+turn.runId}>尚无法确认原任务是否受理。暂放后仍保留原编号，核对进度后可另提新问题。
                <button type="button" disabled={research.sending || research.rangeBusy}
                  onClick={()=>{research.defer(turn); advance.refresh();}}>暂放待核，保留原问题</button>
              </p>)}
            {research.chatError && <p role="alert">{research.chatError}</p>}
          </div>;

  const topicQuestion = panel?.kind === "topic" && !hasAccount() && verifiedHead?.current && verifiedHead.doiHead &&
    sameHomeCatalogue(panel.question,verifiedHead.doiHead) ? panel.question : undefined;
  const visibleQuestion = candidates ? undefined : topicQuestion ?? homeQuestion;
  const studyHead=browseEligible && !hasAccount() && verifiedHead?.current ? verifiedHead : undefined;
  const stamp=JSON.stringify([studyHead?.revision,studyHead?.doiHead?.generation,studyHead?.doiHead?.revision]);
  const studyPanel=panels.find(p=>p.kind==="study");
  const cell=panels.some(p=>p.kind==="grid") && picked?.selection.grid.n===2 ? picked.selection.id : undefined;
  const overview=useStudyPage(studyHead,"home",isHome||cell||studyPanel?"":undefined);
  const byCell=useStudyPage(studyHead,"grid",cell);
  const byQuestion=useStudyPage(studyHead,"question",studyPanel?.stamp===stamp?studyPanel.id:undefined);
  const network=useNetwork(overview.groups,homeIdle,camera);
  const selectedStudy=panel?.kind==="study"?byQuestion.groups[0]:network;
  const anchors=useMemo(()=>selectedStudy?studyAnchors(selectedStudy):[],[selectedStudy]);
  function openStudy(g:StudyGroup,searchDraft?:string){
    if(!studyHead||accountSignal.aborted)return;
    open({kind:"study",id:g.key,camera:camera.current,stamp,searchDraft});
    const target=questionCamera({anchors:studyAnchors(g)},camera.current);
    if(target)setFocusCamera(target);
  }
  const explorerProps={
    onSelect:openStudy,onPaper:(id:string)=>open({kind:"paper",id}),busy:research.sending||research.rangeBusy||choiceBusy||!!pendingConfirmation,
    onFocus:(id:string)=>{const [lat,lon]=cellToLatLng(id);setFocusCamera({center:[lon,lat],zoom:2.35,animate:true});setMobile("globe");},
    onAsk:(text:string)=>{
      const study=byQuestion.groups[0];
      if(!study||studyPanel?.stamp!==stamp||!studyHead)return;
      if(studyPanel.searchDraft===draft.revision&&!pendingConfirmation&&!research.sending&&!choiceBusy){
        setDraft(previous=>previous.revision===draft.revision?editDraft(previous,text):previous);
        setDispatchMode("research");setTray(undefined);focusDraft();return;
      }
      prepareResearch(text);
    },
  };
  const shared = useHomeComparisons(conversation,homeIdle && !time.from && !time.until && !time.year && !time.source &&
    !slot.singleYear && slot.year === 2026,verifiedHead,filters);
  const homeArcs = shared.map(({entry,cells})=>({
    id:entry.relation.relationId,cells,
    open:()=>{ if (!invalidComparisons.has(entry.offer) && Date.parse(entry.offer.expiresAt)>Date.now())
      open({kind:"comparison",entry,camera:camera.current}); },
  }));
  const readingEarth = showChat && !panel && !embedding;
  const earthEdge = readingEarth && !mapMaximized && mobile === "chat" &&
    (earthChoice === "edge" || (!earthChoice && !adopted && !historical && !picked && !layer && !arrival));
  const map = <GeoView landingDisc={(isHome && !mapMaximized && !layer) || earthEdge} researchCells={studyHead && (homeIdle||cell)?overview.locations:undefined} homeArcs={homeArcs} gridPreview={panel?.kind === "grid" || (panel?.kind === "paper" && panel.gridRead) ? picked?.selection.id : undefined} homeIdle={homeIdle} homeOverlay={isHome && (about || !!tray || menuOpen) && !draft.text.trim() && !candidates && !layer} embedding={embedding} searchActive={!!activeQuery} productCoverage={productCoverage} initialCamera={initialCamera} focus={focusCamera} selections={historical ? [] : panel?.kind === "comparison" ? comparisonMarkers : markers} adopted={historical ?? adopted?.selection}
          comparison={panel?.kind === "comparison" ? comparisonEndpoints : undefined}
          maximized={mapMaximized} onMaximize={() => { if(embedding) {selectLayerPreview(undefined);return;} if(readingEarth){revealEarth(mapMaximized ? "split" : "wide");return;} setMapMaximized(value => !value); setMobile("globe"); }}
          rain={rainfall.frame} trackRain={!!layer?.layer.displayScope} onRainViewport={setRainViewport}
          coverage={viewportValues} outlines={layer?.features} onViewport={setView} onCamera={onCamera} onSelect={onSelect} onShowLayers={() => open({ kind: "layers" })}
          intensity={intensity.reading.frame} landingHighlight={about || candidates ? undefined : landingHighlight ?? resultProducts}
          callout={selectedStudy && anchors[0] ? {id:selectedStudy.key,point:anchors[0].point,anchors,title:selectedStudy.title,original:selectedStudy.original,
            open:()=>panel?.kind==="study"?setMobile("reading"):openStudy(selectedStudy)} : visibleQuestion?.anchors?.[0] ? { id: visibleQuestion.questionKey, point: visibleQuestion.anchors[0].point, anchors: visibleQuestion.anchors, title: visibleQuestion.title,
            open: () => topicQuestion ? setMobile("reading") : openQuestion(visibleQuestion) } : undefined} />;

  const reading = panel ? <div ref={readingRoot} data-discovery-view={panel.kind === "search" ? "true" : undefined} data-map-occluder>{panels.map((panel, index) => {
          const active = index === panels.length - 1;
          const canvas = { entry: panel, onReady: objectCanvas.onReady };
          const focusedTurn = panel.kind === "evidence" || panel.kind === "saved-reference" ? research.turns.find(turn => turn.runId === panel.id) : undefined;
          const focusedRecord = focusedTurn && originalTurnRecord(focusedTurn.record, focusedTurn, conversation);
          const key = [index, panel.kind, "id" in panel ? panel.id : "", panel.kind === "saved-reference" ? panel.citation : ""].join("/");
          return <div key={key} hidden={!active}>
            {panel.kind === "grid" && picked && <GridPanel key={picked.sequence} selected={picked.selection} reading={gridReading}
              explorer={cell&&browseEligible?<ResearchExplorer {...explorerProps} {...byCell} cell={cell}
                onLead={name=>{const [lat,lon]=cellToLatLng(cell);prepareResearch("请在海纳目录核查《"+name+"》的版本和获取条件，确认它是否覆盖研究区网格中心附近（经度 "+lon.toFixed(2)+"°，纬度 "+lat.toFixed(2)+"°）。");}} />:undefined}
              head={verifiedHead} questionPool={questionPool} onQuestion={openQuestion}
              onResearch={adopted && !alreadyAdopted ? undefined : prepareResearch} researchBusy={research.sending || pendingConfirmation || research.rangeBusy || choiceBusy}
              canAdopt={canAdopt} adopted={alreadyAdopted} adopting={research.rangeBusy}
              onAdopt={() => { if (canAdopt && details) void research.changeRange(details); }}
              onTime={() => setTray("time")} onRetry={recheckCell}
              open={(id, mapOnly) => open({ kind: "paper", id, mapOnly, gridRead: { side: gridSide, sequence: picked.sequence } })} />}
            {panel.kind === "comparison" && <ComparisonReading canvas={canvas}
              onResearch={!adopted && !pendingConfirmation && !research.sending && !research.rangeBusy && !draft.text.trim() ? prepareResearch : undefined} entry={panel.entry} head={verifiedHead} access={coverage.access}
              active={index === panels.length - 1} denied={coverage.snapshot.denied} onMap={setComparisonMarkers} onEndpoints={setComparisonEndpoints} onFocus={setFocusCamera}
              onInvalid={invalidateComparison} />}
            {panel.kind === "search" && <SearchReading fit={adoptedFit} onSummary={setSummary} onAskAbout={prepareTitle} canvas={canvas} key={panel.receipt.operation} query={panel.id} filters={panel.filters}
              initialSection={panel.initialSection} initialPage={panel.initialPage}
              onPartitionChange={setResultSection} onResult={acceptResult} onResultPending={clearResult}
              researchBusy={research.sending || pendingConfirmation || research.rangeBusy}
              onResearch={prepareResearch}
              conversation={conversation} head={verifiedHead} invalidComparisons={invalidComparisons}
              onCompare={entry => {
                if(candidates) {setLocalNotice("地图限定在本轮目录内。取消候选限定后可打开跨地对照。"); setTray("scope");return;}
                open({kind:"comparison",entry,camera:camera.current});
              }}
              onAccepted={() => setDraft(previous => consumeDraft(previous, panel.receipt, panel.receipt.operation))} open={id => open({ kind: "paper", id })} />}
            {panel.kind === "paper" && (!panel.gridRead || gridPaperAllowed(panel.gridRead, panel.id, !!panel.mapOnly)
              ? <PaperReading onAskAbout={prepareTitle} canvas={canvas} key={panel.id} id={panel.id} active={active} mapOnly={panel.mapOnly} canAttach={!panel.mapOnly && (!panel.gridRead || gridPaperAllowed(panel.gridRead, panel.id, false, true))}
                add={add} beginReading={draftPapers.beginReading} onUnavailable={draftPapers.onUnavailable} withdrawal={draftPapers.withdrawals.get(panel.id)} />
              : <p className="v21-muted" role="status">原格覆盖暂不可用。返回网格概览重新核对。</p>)}
            {panel.kind==="study" && (panel.stamp===stamp && studyHead ?
              <ResearchExplorer {...explorerProps} {...byQuestion} onTranslate={byQuestion.groups[0]?.canTranslate?byQuestion.translate:undefined}/> : <p role="status">正在核对研究问题的发布版本，请返回后重新选择。</p>)}
            {panel.kind === "topic" && <TopicReading onSearch={openSearch} onResearch={prepareResearch} researchBusy={research.sending || pendingConfirmation || research.rangeBusy} canvas={canvas} head={verifiedHead} key={panel.id} question={panel.question} />}
            {panel.kind === "evidence" && focusedRecord && <ServiceReceipts record={focusedRecord} origins={readableSources}
              open={source=>open({kind:"saved-reference",id:focusedRecord.id,citation:source.citation,sourceKey:source.key})}
              onCurrentPaper={id=>open({kind:"paper",id})}/>}
            {panel.kind === "evidence" && focusedTurn && <AnswerEvidence onCurrentPaper={id=>open({kind:"paper",id})} canvas={canvas} origins={readableSources} turn={focusedTurn} record={focusedRecord} onMap={() => viewArchivedRange(focusedTurn)}
              open={source => open({ kind: "saved-reference", id: focusedTurn.runId, citation: source.citation, sourceKey: source.key })} />}
            {panel.kind === "saved-reference" && <SavedReferenceReading onCurrentPaper={id=>open({kind:"paper",id})} canvas={canvas} origins={readableSources} record={focusedRecord} citation={panel.citation} openedKey={panel.sourceKey} />}
            {panel.kind === "layers" && <LayersPanel selected={picked?.selection} preview={layer} setPreview={selectLayerPreview} />}
          </div>
        })}</div> : undefined;

  const mapStatus = <div className="v21-map-status" data-map-occluder aria-label="地图状态">
      {candidates && <span>仅本轮目录 · {new Set(candidates.ids).size} 项</span>}
      {resultProducts && <span>金色轮廓 · 视野内本页产品 {resultProducts.hits.size} 格</span>}
      {landingHighlight && <span>{landingHighlight.partial?"部分资料可定位 · 当前视野":"当前视野 · 检索命中"} {landingHighlight.hits.size} 格</span>}
      {highlightUnavailable && !resultProducts && (activeQuery ? !!highlightResult?.page.total : searchPreview && !!counts?.clues) &&
        <span>研究位置未完整核实 · 仅显示背景</span>}
      {layerNotice && <span role="status">{layerNotice}</span>}
      {historical && <span>原轮范围 · 历史</span>}
      {embedding && <div className="oe-embedding-key"><strong>{embedding.kind==="city" ? "C40 · "+embedding.label : "大兴安岭森林 · "+embedding.date}</strong>
        <span>{embedding.kind==="city"?"地块中心":"森林网格"} · 嵌入特征相对色彩</span>
        <button type="button" disabled={pendingConfirmation||research.sending} onClick={useLayerName}>带入提问</button>
        <button type="button" onClick={()=>open({kind:"layers"},false)}>切换图层</button>
        <button type="button" onClick={()=>selectLayerPreview(undefined)}>关闭预览</button>
      </div>}
      {layer && !embedding && <span>{layer.layer.displayScope?.attribution ?? layer.layer.title} · {layer.layer.version} · {layer.reading?.period ?? layer.day} · 仅预览
        {layer.reading ? <><br/>{layer.reading.point.map(value => value.toFixed(2)).join(", ")} · {layer.reading.value?.toFixed(2) ?? "缺测"} {layer.reading.unit}</> :
          <><br/>{layer.chunks ? "已登记分块，当前格点数值未知" : "该时段未返回分块"}</>}
        {layer.layer.displayScope && <><br/>DOI {layer.layer.displayScope.doi}</>}
        {rainfall.frame && <><br/>瓦片 {rainFactors[rainfall.frame.level] * rainGrid.step}° · mm/day</>}
        {rainfall.pending && <><br/>正在读取当前视野瓦片…</>}
        <button type="button" onClick={() => setLayer(undefined)}>关闭</button></span>}
      {view && !embedding && (!isHome || showIntensity) && <span>{view.grid.label} · {coverage.snapshot.doiUnknown ? "DOI 覆盖待核" : "公开地图 DOI"}</span>}
      {view && !layer && !historical && !isHome && !candidates && <div className="v21-intensity-status">
        <button type="button" aria-expanded={showIntensity} onClick={() => setShowIntensity(value => !value)}>
          {productCoverage ? (activeQuery || searchPreview ? "产品背景" : "格内产品数") : "研究区中心聚集度"}<ChevronDown size={14}/></button>
        {intensity.reading.complete ? <div className="v21-intensity-ramp" aria-label="研究覆盖热度由低至高" /> :
          productCoverage ? <div className="oe-products-key">1<div className="v21-intensity-ramp" style={{background:productCoverageRamp}}/>32+</div> :
          <span>{intensity.reading.pending ? "正在读取…" : "暂不可用"}</span>}
        {showIntensity && productCoverage && <div className="oe-coverage-note">颜色表示当前目录的格内产品数量。研究区聚集度暂不可用。</div>}
        {showIntensity && <div className="v21-intensity-controls">
          <label>数据集发布年 {slot.year} <input type="range" min={2000} max={2026} step={1} value={slot.year}
            onChange={event => setSlot(previous => ({ ...previous, year: Number(event.target.value) }))} /></label>
          <label><input type="checkbox" checked={slot.singleYear} onChange={event => setSlot(previous => ({ ...previous, singleYear: event.target.checked }))} />仅当年</label>
          {intensity.reading.complete && <span className="oe-coverage-note">按已核准论文研究区的中心格计算。同一数据集分布的网格越多，每格权重越低。年份指数据集发布年。</span>}
          {intensity.reading.error && <span role="status">{intensity.reading.error} <button type="button" onClick={intensity.retry}>重读</button></span>}
          {!intensity.permitted && <span>当前条件下没有同版热度发布头。</span>}
        </div>}
      </div>}
      {!embedding && coverage.snapshot.loading && <span>正在读取覆盖…</span>}
      {coverage.snapshot.head?.notice && <span>{coverage.snapshot.head.notice}</span>}
      {coverage.snapshot.error && <span role="status">{coverage.snapshot.error} <button type="button" onClick={coverage.refreshCoverage}>重读</button></span>}
    </div>;

  const noSuggestions = inputFocused && homeSuggestions.error && searchPreview;
  const executorChoice = <label>执行器<select aria-label="执行器" value={selectedExecutor?.id ?? ""}
    disabled={research.sending || pendingConfirmation} onChange={event => chooseExecutor(event.target.value)}>
    {!selectedExecutor && <option value="" disabled>选择执行器</option>}
    {availableExecutors.map(item => <option key={item.id} value={item.id}>{runtimeExecutorLabel(item)}</option>)}
  </select></label>;
  const needExecutor = !pendingConfirmation && submitRoute === "research" && !selectedExecutor && availableExecutors.length > 0;
  const executorNotice = !pendingConfirmation && submitRoute === "research" && (research.executorError ||
    (needExecutor && (preferredExecutor ? runtimeExecutorLabel(preferredExecutor) + " 暂不可用。" : "已选执行器当前不可用。")));
  const progressNote = ordinaryResearch && hasAccount() && !research.sending && !research.restoring &&
    (advance.problem || (advance.ready ? "当前研究 · 版本 " + advance.version : "正在核对研究进度…"));
  const composerNotice = (localNotice || research.rangeError || executorNotice || noSuggestions || progressNote) &&
        <div className="v21-composer-notice" role="status">{localNotice || research.rangeError || executorNotice || (noSuggestions && "暂时无法获取建议，仍可提交查找。")}
          {progressNote && progressNote !== localNotice && <span> {progressNote}</span>}
          {progressNote && advance.problem && <button type="button" onClick={() => {
            setLocalNotice(""); advance.refresh(); research.reloadHistory(rememberReading);
          }}>重新核对</button>}
          {research.rangeError && <button type="button" onClick={() => { void research.reloadRange(); }}>重读范围</button>}
          {executorNotice && <button type="button" onClick={research.retryExecutor}>重读执行器</button>}
          {needExecutor && tray !== "scope" && <div className="v21-scope">{executorChoice}</div>}
        </div>;

  const menuActions = [
    ...(voice.supported ? [{id:"voice",label:"语音输入",icon:<Mic/>,disabled:voice.busy}] : []),
    ...(embedding ? [{id:"close-layer",label:"关闭图层预览",icon:<X/>}] : []),
    { id: "time", label: "时空条件", icon: <Clock3 /> },
    { id: "global", label: "返回全球", icon: <Globe2 /> },
    ...(currentTurn?.answer ? [{ id: "evidence", label: "本轮来源与依据", icon: <BookOpen /> }] : []),
  ];
  function handleMenu(id: string) {
    setMenuOpen(false);
    if (id === "close-layer") selectLayerPreview(undefined);
    else if (id === "voice") voice.ask();
    else if (id === "time") setTray("time");
    else if (id === "global") { changeView("globe"); setFocusCamera({ ...homeCamera }); }
    else if (id === "evidence" && currentTurn?.answer) open({ kind: "evidence", id: currentTurn.runId });
  }
  const trayActions = showShelf ? [
    { id: "time", label: filters.period?.join("–") || "时空条件", icon: <Clock3 />, panel: <form className="v21-time-fields" onSubmit={changeTime}>
          <label>观测开始（UTC）<input type="date" value={time.from} onChange={event => setTime({ ...time, from: event.target.value })}/></label>
          <label>观测结束（含当天）<input type="date" value={time.until} onChange={event => setTime({ ...time, until: event.target.value })}/></label>
          <label>目录发布年<input type="number" min="1000" max="9999" value={time.year} onChange={event => setTime({ ...time, year: event.target.value })}/></label>
          <label>来源<select value={time.source} onChange={event => setTime({ ...time, source: event.target.value })}><option value="">全部来源</option><option value="paper">文献资料</option></select></label>
          <button type="submit">预览条件</button>
        </form> },
    ...(showContext ? [{id:"results",label:"本页资料",icon:<BookOpen/>,panel:
        <ResultContext text={draft.text} items={choices} needChoice={considerChoices} busy={choiceBusy}
          attached={new Set(draft.attachments.flatMap(a=>a.locator.kind==="dataset" && a.item?[a.locator.id]:[]))}
          onSelect={c=>void chooseContext(c)} onTopic={useTopicOnly}/>}] : []),
    { id: "scope", label: scopeStatus + (draft.attachments.length ? " · 引用 " + draft.attachments.length : ""), icon: <MapPin />, panel: <div className="v21-scope">
          {activeQuery && <label><input type="checkbox" checked={includeQuery} onChange={e=>setIncludeQuery(e.target.checked)} />提问时带入检索主题「{activeQuery}」</label>}
          {adopted && <div className="v21-summary-row"><span>{adopted.selection.grid.label} · {adopted.coverageScope.summary.filters.period?.join("–") || "全部时段"}</span>
            <button type="button" disabled={research.rangeBusy || research.sending || research.restoring} onClick={() => { void research.changeRange(); }}>清除已采用范围</button></div>}
          {adopted && draft.text.trim() && !pendingConfirmation && !draft.attachments.length &&
            <button type="button" className="v21-link" disabled={research.sending || research.rangeBusy || voice.busy}
              onClick={() => {setTray(undefined);openSearch(draft.text);}}>查找资料并核对已采用范围</button>}
          {picked && availableBatch && <button type="button" className="v21-link"
            onClick={() => limitGrid({ ids: availableBatch, caseId: null, layer: "all", selection: null })}>
            仅查看本轮目录（{new Set(availableBatch).size} 项）</button>}
          {picked && candidates && <>
            <span>地图候选范围 {new Set(candidates.ids).size} 项</span>
            {!!candidates.ids.length && <button type="button" className="v21-link"
              onClick={() => limitGrid({ ...candidates, ids: [], lookups: [] })}>清空候选</button>}
            <button type="button" className="v21-link" onClick={() => limitGrid(null)}>取消候选限定</button>
          </>}
          {picked && !adopted && <button type="button" className="v21-link" onClick={() => open({ kind: "grid" }, false)}>查看待选网格</button>}
          {draft.attachments.some(row => row.locator.kind === "dataset" && !row.item) &&
            <button type="button" className="v21-link" onClick={draftPapers.retry}>重新核对待用资料</button>}
          {draft.attachments.map(({ item, instance }) => {
            const title = item ? scopeLabel(item) : "待核对的引用";
            return <button key={instance} className="v21-scope-chip" type="button" aria-label={"移除 " + title}
              onClick={() => setDraft(previous => removeDraftAttachment(previous, instance))}>{title} <X size={14}/></button>;
          })}
          {!pendingConfirmation && (availableExecutors.length > 1 || needExecutor ? executorChoice :
            executorLabel && <span className="v21-muted">执行器 · {executorLabel}</span>)}
        </div> },
  ] : [];
  const canChoose = !pendingConfirmation && !draft.attachments.length && !adopted;
  const modeControl = canChoose && draft.text.trim() ? <button type="button" data-workspace-input-control="mode"
    title={submitRoute === "research" ? (executorLabel ?? "当前发送给研究模型") + "，点击改为查找资料" : "当前查找资料，点击改为向模型提问"}
    aria-label={submitRoute === "research" ? "研究，切换为查找" : "查找，切换为研究"}
    onClick={()=>{setDispatchMode(submitRoute === "research" ? "discover" : "research"); setLocalNotice("");input.current?.focus();}}>
    {submitRoute === "research" ? <><MessageSquare size={14}/>研究</> : <><Search size={14}/>查找</>}</button> : undefined;
  const composer = <WorkbenchComposer modeControl={modeControl ?? (!draft.text && !research.sending ? voice.control : undefined)} autoSize editing={inputFocused} onEditingChange={setInputFocused} draftPreview={draft.text}
    actions={trayActions} activeAction={tray} onActiveActionChange={id => {
      setMenuOpen(false); setTray(id === "time" || id === "scope" || id === "results" ? id : undefined);
    }} notice={voice.notice || composerNotice || (considerChoices && showContext && tray!=="results" &&
      <div className="oe-context-hint"><span>这句话指的是本页的哪一项？</span><button type="button" onClick={()=>setTray("results")}>选择资料或问题</button></div>)} suggestions={!voice.notice && suggestions.length > 0 && <ul className="v21-suggestions" id="v21-suggestions" role="listbox" aria-label="资料建议">
        {suggestions.map(({title,subtitle,icon:Icon}, index) => <li key={index} role="presentation"><button type="button" role="option" tabIndex={-1}
          className="oe-intent-row" data-main={index===0 ? "true" : undefined}
          id={`v21-suggestion-${index}`} aria-selected={activeIndex === index} onPointerDown={event => event.preventDefault()}
          onClick={() => chooseSuggestion(index, suggestionKey)}><Icon size={16}/><span>{title}</span><small>{subtitle}</small></button></li>)}
      </ul>} input={<div data-map-occluder>
    <form data-workspace-input-row onSubmit={submit} onClick={event => {
      if (landing && event.target === event.currentTarget) input.current?.focus();
    }}>
        {showMenu && <WorkbenchAddMenu open={menuOpen} actions={menuActions} onOpenChange={opened => {
          setMenuOpen(opened); if (opened) setTray(undefined);
        }} onSelect={handleMenu} />}
        <textarea data-workspace-editor ref={input} aria-label="研究问题" aria-controls={suggestions.length > 0 ? "v21-suggestions" : undefined}
          aria-activedescendant={activeIndex >= 0 ? `v21-suggestion-${activeIndex}` : undefined}
          aria-autocomplete="list" aria-describedby="v21-search-keys" rows={1} value={draft.text} maxLength={4000}
          placeholder={currentTurn && showChat ? "继续提问…" : activeQuery ? "查找资料，或继续提问…" : "在Nano上开展地学数据工作"}
          onFocus={() => setInputFocused(true)}
          onBlur={() => { setInputFocused(false); setActiveSuggestion(undefined); }}
          onChange={event => {
            if (voice.notice && !voice.busy) voice.cancel();
            const text = event.currentTarget.value;
            if (!text.trim()) setDispatchMode("auto");
            setDraft(previous => editDraft(previous, text));
            if (localNotice) setLocalNotice("");
          }}
          onKeyDown={event => {
            const composing = event.nativeEvent.isComposing || event.keyCode === 229;
            const action = suggestionKeyAction(event.key, suggestions.length, activeIndex, composing, event.shiftKey);
            if (action) {
              event.preventDefault();
              if (action.kind === "move" && suggestionKey) setActiveSuggestion({ key: suggestionKey, index: action.index });
              else if (action.kind === "choose") chooseSuggestion(action.index);
              else { setDismissedSuggestion(draft.revision); setActiveSuggestion(undefined); }
            } else if (event.key === "Enter" && !event.shiftKey && !composing) {
              event.preventDefault(); event.currentTarget.form?.requestSubmit();
            }
          }} />
        <button type="submit" data-workspace-input-control="send" aria-label="发送或查找"
          title={submitRoute === "research" && !pendingConfirmation ? executorLabel : undefined}
          disabled={voice.busy || choiceBusy || submitRoute === "empty" || submitRoute === "research" && (research.restoring || research.sending || (!pendingConfirmation && (research.rangeBusy || !selectedExecutor || !advance.ready)))}>
          <ArrowUp />
        </button>
      </form>
    <span id="v21-search-keys" className="v21-sr-only">有建议时用上下方向键选择，回车采用。未选择时回车提交，Shift 加回车换行，Esc 收起建议。</span>
  </div>} />;

  const titles = { study:"科研问题与资料", grid: "网格概览", paper: "资料详情", comparison: "双端对照", evidence: "本轮来源与依据",
    "saved-reference": "依据详情", topic: "论文关联", layers: "专业图层" };
  const readingTitle = panel && (panel.kind === "search" ? "研究与数据检索" : titles[panel.kind]);
  const mode = isHome && !mapMaximized ? "home" : mapMaximized || earthEdge ? "non-spatial" : "spatial";
  // Keep the map width stable while the paper or question is being checked.
  // Otherwise the first ready paint changes the viewport, discards the current
  // coverage head, and unmounts the same reader that requested that check.
  const mappedReader = (panel?.kind === "topic" || panel?.kind === "study") || (panel?.kind === "paper" && !!panel.gridRead);
  const canvasLayout = objectCanvas.mode ?? (mappedReader && mobile === "reading" ? "side" : undefined);
  return <>{switching.dialog}<WorkbenchLayout earthView={readingEarth ? mapMaximized ? "wide" : earthEdge ? "edge" : "split" : undefined}
    rememberEarthLine={rememberEarthLine} onEarthView={revealEarth} earthLocated={!!arrival || !!adopted} mapReading={panel?.kind==="comparison" || (!!panel && !showChat)} discovery={panel?.kind === "search"} layout={mode} view={mobile} onViewChange={changeView}
    objectCanvas={canvasLayout} onToggleCanvas={objectCanvas.toggle}
    splitKind={panel?.kind==="comparison" || panel?.kind==="search" ? "canvas" : chooseSplitKind(mobile, canvasLayout, showChat, expandedTables.size > 0)} splitPercent={manualSplit} onSplitChange={setManualSplit}
    headerStart={<><button className="v21-brand" type="button" onClick={()=>hasHistory || adopted || research.restoring ? switching.request({home:true}) : home()} aria-label="返回数据地球"><OneEarthLogo /></button>
      {showChat && studyTitle && <span className="v21-study-title" title={studyTitle}>{studyTitle}</span>}</>}
    headerEnd={<div className="v21-header-end" data-map-occluder>
      {resumeConversation && <button type="button" disabled={switchBusy} onClick={()=>switching.request({id:resumeConversation})}>继续研究</button>}
      {hasHistory && !showChat && !isHome && <button type="button" onClick={() => changeView("chat")}>继续研究</button>}
      <ResearchHistory conversation={conversation} home={isHome && !hasHistory} busy={switchBusy}
        onRename={setCustomTitle} onNew={()=>switching.request({})} onOpen={id=>switching.request({id})}/>
      {showChat && !panel && priorDiscovery && <button className="oe-return-results" type="button" onClick={()=>open({
        kind:"search", id:priorDiscovery.query, filters:priorDiscovery.filters, initialSection:priorDiscovery.section,
        initialPage:priorDiscovery.page, receipt:snapshotDraft(draft,randomId(),false,[])},false)}>
        <Search size={15}/><span>{priorDiscovery.query}</span></button>}
      <AccountButton compact /><WorkbenchAbout active={isHome} open={about} onOpenChange={setAbout} applicationVersion={applicationVersion} />
    </div>}
    map={map} conversation={conversationContent} reading={reading} readingTitle={readingTitle}
    onBack={panel ? back : undefined} readingBackRef={backButton} conversationScrollRef={answerPanel}
    leftStatus={!isHome && <>
      <ResearchSet conversation={conversation} query={activeQuery || undefined} page={highlightResult?.page}
        section={resultSection} onOpen={id=>open({kind:"paper",id})} onReturn={openSearch}/>
      {showChat && currentTurn?.answer && <button className="v21-answer-status" type="button"
      onClick={() => open({ kind: "evidence", id: currentTurn.runId })}><BookOpen />本轮来源与依据</button>}</>}
    rightStatus={mapStatus} composer={composer} announcement={<WorkspaceToast feedback={draftFeedback} />} /></>;
}
