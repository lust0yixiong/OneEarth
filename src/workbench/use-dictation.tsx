import { useEffect, useRef, useState } from "react";
import { Mic, Square, X } from "lucide-react";

type VoiceEngine = {
  lang:string; continuous:boolean; interimResults:boolean;
  start:()=>void; stop:()=>void; abort:()=>void;
  onresult:(ev:{resultIndex:number;results:ArrayLike<{isFinal:boolean;0:{transcript:string}}>})=>void;
  onend:()=>void; onerror:(ev:{error:string})=>void;
};
type VoiceAPI = {SpeechRecognition?:new()=>VoiceEngine;webkitSpeechRecognition?:new()=>VoiceEngine};
export function appendDictation(text:string, addition:string) {
  const spoken=addition.trim();
  if(!spoken) return text;
  const gap=/[a-z0-9]$/i.test(text) && /^[a-z0-9]/i.test(spoken) ? " " : "";
  const result=text+gap+spoken;
  return result.length<=4000 ? result : undefined;
}

// Browser dictation is opt-in, never auto-sends, and never replaces an edited draft.
export function useDictation(conversation:string, insert:(words:string)=>void) {
  const browser=typeof window!=="undefined" && window.isSecureContext ? window as VoiceAPI : {};
  const Engine=browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  const session=useRef<VoiceEngine | null>(null);
  const writer=useRef(insert);
  writer.current=insert;
  const [state,setState]=useState<"off"|"confirm"|"listening"|"finishing"|"error">("off");
  const [note,setNote]=useState("");
  function cancel() {
    const old=session.current;
    session.current=null;
    old?.abort();
    setState("off");setNote("");
  }
  useEffect(()=>{
    const hide=()=>{if(document.hidden && session.current) cancel();};
    document.addEventListener("visibilitychange",hide);
    return ()=>{
      document.removeEventListener("visibilitychange",hide);
      const old=session.current;session.current=null;old?.abort();
    };
  },[conversation]);
  function fail(message:string) {
    session.current=null;setState("error");setNote(message);
  }
  function start() {
    if(!Engine || session.current) return;
    try {
      const engine=new Engine();
      session.current=engine;
      engine.lang="zh-CN";engine.continuous=false;engine.interimResults=true;
      let final="";
      engine.onresult=ev=>{
        if(session.current!==engine)return;
        let preview=""; final="";
        for(const result of Array.from(ev.results)) {
          if(result.isFinal)final+=result[0].transcript;
          else preview+=result[0].transcript;
        }
        setNote(final+preview);
      };
      engine.onerror=ev=>{
        if(session.current!==engine)return;
        fail(ev.error==="not-allowed" || ev.error==="service-not-allowed" ? "无法使用麦克风，请检查浏览器权限或用系统听写。" :
          ev.error==="no-speech" ? "没有听清，请重试。" : "语音识别不可用，可改用系统听写。");
      };
      engine.onend=()=>{
        if(session.current!==engine)return;
        session.current=null;
        if(!final.trim()){fail("没有听清，请重试。");return;}
        setState("off");setNote("");writer.current(final);
      };
      setNote("");setState("listening");engine.start();
    } catch {fail("无法启动语音输入，请检查浏览器权限。");}
  }
  const busy=state==="listening"||state==="finishing";
  const ask=()=>{if(!busy)setState("confirm");};
  const close=<button type="button" aria-label="取消语音输入" onClick={cancel}><X size={16}/></button>;
  const notice=state!=="off" && <div className="oe-voice-confirm" role="group" aria-label="语音输入">
    <span role="status">{state==="confirm"?"浏览器可能联网识别语音。文字仅加入草稿，确认后再发送。":
      state==="finishing"?"正在转写…":note||"正在听，请说话…"}</span>
    {busy?<button type="button" disabled={state==="finishing"} onClick={()=>{
      setState("finishing");session.current?.stop();
    }}><Square size={13}/>结束</button>:
      <button type="button" onClick={start}>{state==="confirm"?"开始听写":"重试"}</button>}{close}
  </div>;
  return {supported:!!Engine,ask,busy,cancel,notice,control:Engine && <button type="button" className="oe-mic" title="语音输入" aria-label="语音输入" aria-expanded={state!=="off"} onClick={state==="off"?ask:cancel}><Mic size={18}/></button>};
}
