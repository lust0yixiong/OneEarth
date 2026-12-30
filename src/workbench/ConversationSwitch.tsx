import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { randomId } from "../domain/id";
import { WorkbenchConfirm } from "./workspace-ui";
import { rememberConversation, routeEntry } from "./conversation-route";
import { setSession } from "./study-storage";

export type NavigateStudy = (id: string, pop?: boolean) => void;
type Switch = { id?: string; delta?: number; home?: boolean };
type Guard = {
  conversation: string; navigate: NavigateStudy; current: () => void; hasHistory: boolean; busy: boolean;
  unsent: boolean; scoped: boolean; pending: boolean; notice: (message: string) => void;
};

export function useConversationSwitch(props: Guard) {
  const { conversation, busy, hasHistory, unsent, scoped, pending } = props;
  const [change,setChange] = useState<Switch>();
  const index = useRef(0);
  const rewind = useRef(false);
  const confirmed = useRef<string | undefined>(undefined);
  const moving = useRef(false);
  useEffect(() => { index.current = routeEntry(history.state)?.index ?? 0; }, []);
  function apply(next: Switch) {
    if (moving.current || busy) return;
    if (hasHistory) rememberConversation(conversation);
    if (next.delta) {
      confirmed.current = next.id;
      history.go(next.delta);
      return;
    }
    const target = next.id ?? randomId();
    if (next.id) {
      // An explicit history selection always opens the dialogue, not a stale catalogue panel.
      setSession("v21/view/" + target, "chat");
      setSession("v21/search/" + target, "");
    }
    moving.current = true;
    props.navigate(target);
  }
  function request(next: Switch) {
    if (busy) { props.notice("当前操作尚未完成，请先停止或等待完成再切换研究。");return; }
    if (next.id === conversation) { props.current();return; }
    if (unsent || pending || scoped || (!next.id && hasHistory && !next.home)) setChange(next);
    else apply(next);
  }
  useLayoutEffect(() => {
    function pop(event: PopStateEvent) {
      const entry = routeEntry(event.state);
      if (!entry) return;
      if (rewind.current && entry.index === index.current) { rewind.current = false;return; }
      if (entry.id === conversation) { index.current = entry.index; return; }
      const delta = entry.index - index.current;
      if (!delta) return;
      if (busy || ((unsent || pending || scoped) && confirmed.current !== entry.id)) {
        rewind.current = true;
        history.go(-delta);
        if (busy) props.notice("请先停止或等待当前操作完成。");
        else setChange({id:entry.id,delta});
        return;
      }
      if (hasHistory) rememberConversation(conversation);
      props.navigate(entry.id,true);
    }
    window.addEventListener("popstate",pop);
    return () => window.removeEventListener("popstate",pop);
  });
  const notices = [
    unsent && (hasHistory ? "未发送的草稿保留在原研究中。" : "当前草稿尚未形成研究记录。切换后可用浏览器返回找回。"),
    pending && "待确认的问题留在原研究中。",
    scoped && "范围、选区和引用不会带到另一项研究。",
  ].filter(Boolean);
  const title = change?.home ? "返回数据地球" : change?.id ? "切换研究" : "新建研究";
  return { request, dialog: <WorkbenchConfirm open={!!change} title={title}
    actions={[{id:"switch",label:change?.home ? "返回首页" : change?.id ? "切换" : "新建",primary:true,disabled:busy}]}
    onConfirm={()=>{if(change && !busy){setChange(undefined);apply(change);}}} onCancel={()=>setChange(undefined)}>
    {notices.join("") || "当前对话会保留在历史研究中。新研究将从空白开始。"}
  </WorkbenchConfirm> };
}
