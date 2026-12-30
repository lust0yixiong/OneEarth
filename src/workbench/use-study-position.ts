import { useLayoutEffect, useRef, type RefObject } from "react";
import { readStudyValue, writeStudyValue } from "./study-storage";

type ReadingPosition = { last: string; offset: number };
function readPosition(key:string): ReadingPosition | undefined {
  try {
    const item = JSON.parse(readStudyValue(key) ?? "null");
    if (typeof item?.last === "string" && Number.isFinite(item.offset) && item.offset >= 0) return item;
  } catch { /* An invalid local reading position does not invalidate a verified answer. */ }
}

type Cursor = { key:string; last?:string; sending:boolean; awaiting:boolean; manual:boolean; recheck?:ReadingPosition };

function readingOffset(node:HTMLDivElement) {
  return node.scrollHeight-node.scrollTop-node.clientHeight<6 ? Number.MAX_SAFE_INTEGER : Math.max(0,node.scrollTop);
}

// The preparation phase still shows the preceding run. Intent belongs to
// this submission, not to the run id that happened to be visible at the time.
export function nextStudyPosition(previous:Cursor|undefined,key:string,last:string|undefined,
  sending:boolean,ready:boolean,saved?:ReadingPosition) {
  const prior=previous?.key===key ? previous : undefined;
  const starting=sending && !prior?.sending;
  const manual=!starting && !!prior?.manual;
  const pending=starting || !!prior?.awaiting;
  const first=!prior?.last;
  const arrived=ready && !!last && prior?.last!==last;
  const cursor:Cursor={key,last:ready && last ? last : prior?.last,sending,manual,awaiting:sending && pending && !arrived};
  // A recheck empties the existing panel. Only the same verified tail can consume its position.
  const held=prior?.recheck;
  if (held && !manual && !sending && (!last || last===held.last)) {
    if (ready && last) return {cursor,target:held.offset};
    cursor.recheck=held;
  }
  const target=arrived && !manual && (first || pending)
    ? first && saved && saved.last===last ? saved.offset : "latest" : undefined;
  return {cursor,target};
}

export function readingKey(event:Pick<KeyboardEvent,"key"|"defaultPrevented"|"isComposing"|"altKey"|"ctrlKey"|"metaKey">,editing:boolean) {
  return !editing && !event.defaultPrevented && !event.isComposing && !event.altKey && !event.ctrlKey && !event.metaKey &&
    ["PageUp","PageDown","Home","End","ArrowUp","ArrowDown"," ","Spacebar"].includes(event.key);
}

// clientLeft includes a left-side native scrollbar in RTL. Ignore borders,
// content padding, horizontal tracks and non-overflowing panels.
export function verticalTrack(node:Pick<HTMLElement,"offsetWidth"|"clientLeft"|"clientTop"|"clientWidth"|"clientHeight"|"scrollHeight">,
  x:number,y:number,borderLeft:number,borderRight:number) {
  return node.scrollHeight>node.clientHeight && y>=node.clientTop && y<node.clientTop+node.clientHeight &&
    x>=borderLeft && x<node.offsetWidth-borderRight && (x<node.clientLeft || x>=node.clientLeft+node.clientWidth);
}

export function useStudyPosition(element:RefObject<HTMLDivElement|null>, id:string, last:string|undefined,
  visible:boolean, restoring:boolean, sending:boolean) {
  const key = "v21/reading-position/" + id;
  const previous = useRef<Cursor|undefined>(undefined);
  const lastNode = useRef<HTMLDivElement|null>(null);
  useLayoutEffect(()=>{
    const node=element.current;
    // The same hook can survive the hidden panel being replaced.
    if (node && visible) {
      if (lastNode.current && node !== lastNode.current && previous.current?.last===last)
        previous.current=undefined;
      lastNode.current=node;
    }
    const ready=!!node && visible && !restoring && !!last;
    const saved=ready && (previous.current?.key!==key || !previous.current?.last) ? readPosition(key) : undefined;
    const {cursor,target}=nextStudyPosition(previous.current,key,last,sending,ready,saved);
    previous.current=cursor;
    if (!node || !visible) return;

    // Bind before a new run exists, including during restore. Do not let a
    // queued frame undo a native scrollbar drag that emitted no pointer event.
    let expected=node.scrollTop;
    const takeControl=()=>{cursor.manual=true;};
    const observe=()=>{
      if (!node.clientHeight || node.scrollTop===expected) return;
      // Content removal clamps scrollTop before layout cleanup, without a reader gesture.
      if (cursor.recheck && node.scrollTop<expected && node.scrollTop>=node.scrollHeight-node.clientHeight-1) return;
      takeControl();
    };
    const move=()=>{
      observe();
      if (!node.clientHeight || cursor.manual || cursor.recheck || target===undefined || previous.current!==cursor) return;
      if (typeof target==="number") node.scrollTop=target;
      else {
        const latest=node.querySelector<HTMLElement>(".v21-turn:last-of-type");
        if (!latest) return;
        const start=node.scrollTop + latest.getBoundingClientRect().top - node.getBoundingClientRect().top;
        node.scrollTop=Math.max(0,start-16);
      }
      expected=node.scrollTop;
    };
    const onWheel=(e:WheelEvent)=>{if(!e.ctrlKey && e.deltaY!==0)takeControl();};
    const onTouch=(e:TouchEvent)=>{if(e.touches.length===1)takeControl();};
    const onKey=(e:KeyboardEvent)=>{
      const source=e.target;
      const editing=source instanceof Element && ((source instanceof HTMLElement && source.isContentEditable) ||
        !!source.closest('input,textarea,select,button,summary,[role="textbox"],[role="combobox"],[role="spinbutton"],[role="slider"],[role="button"],[role="listbox"]'));
      if(readingKey(e,editing))takeControl();
    };
    const onDown=(e:MouseEvent)=>{
      if(e.button!==0 || e.target!==node)return;
      const bounds=node.getBoundingClientRect(),style=getComputedStyle(node);
      if(bounds.width && bounds.height && verticalTrack(node,(e.clientX-bounds.left)*node.offsetWidth/bounds.width,
        (e.clientY-bounds.top)*node.offsetHeight/bounds.height,parseFloat(style.borderLeftWidth),parseFloat(style.borderRightWidth)))takeControl();
    };
    let timer=0;
    const save=()=>{
      if (!ready || !last || !node.clientHeight || cursor.recheck || previous.current!==cursor) return;
      const offset=readingOffset(node);
      writeStudyValue(key, JSON.stringify({last,offset}));
    };
    const scroll=()=>{
      observe();
      clearTimeout(timer);
      if(ready)timer=window.setTimeout(save,180);
    };
    const keyboard=node.closest<HTMLElement>(".oe-workspace-conversation")??node;
    node.addEventListener("wheel",onWheel,{passive:true});
    node.addEventListener("touchmove",onTouch,{passive:true});
    node.addEventListener("pointerdown",onDown);
    node.addEventListener("mousedown",onDown);
    keyboard.addEventListener("keydown",onKey);
    node.addEventListener("scroll",scroll);
    window.addEventListener("pagehide",save);
    move();
    const frame=target===undefined ? undefined : requestAnimationFrame(move);
    return ()=>{
      if(frame!==undefined)cancelAnimationFrame(frame);
      clearTimeout(timer);
      observe();
      save();
      node.removeEventListener("wheel",onWheel);
      node.removeEventListener("touchmove",onTouch);
      node.removeEventListener("pointerdown",onDown);
      node.removeEventListener("mousedown",onDown);
      keyboard.removeEventListener("keydown",onKey);
      node.removeEventListener("scroll",scroll);
      window.removeEventListener("pagehide",save);
    };
  },[element,key,last,visible,restoring,sending]);

  return function rememberReading(){
    const node=element.current,cursor=previous.current;
    if (!node?.clientHeight || !visible || !last || restoring || sending || cursor?.key!==key || cursor.last!==last) return;
    cursor.manual=false;
    cursor.recheck={last,offset:readingOffset(node)};
    writeStudyValue(key,JSON.stringify(cursor.recheck));
  };
}
