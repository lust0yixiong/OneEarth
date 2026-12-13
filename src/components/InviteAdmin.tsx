import { OneEarthLogo } from "./OneEarthLogo";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, Copy, KeyRound, LogOut, Plus, RefreshCw, ShieldCheck, Ticket, X } from "lucide-react";
import { inviteApi, inviteHours, inviteNumber, type InviteRow, type InviteState } from "../domain/invite-admin";
import "../styles/invite-admin.css";

const labels:Record<InviteState,string>={available:"可用",used:"已使用",expired:"已过期",revoked:"已撤销"};
const date=new Intl.DateTimeFormat("zh-CN",{year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false});
type Issued={id?:string;code:string;expiresAt:number};
type Modal={kind:"revoke";row:InviteRow}|{kind:"recovery"}|{kind:"issued";result:Issued};

async function request<T>(path="",body?:object):Promise<T>{
  const response=await fetch(inviteApi+path,{method:body?"POST":"GET",cache:"no-store",redirect:"error",
    signal:AbortSignal.timeout(12000),headers:body?{"Content-Type":"application/json"}:{},body:JSON.stringify(body)});
  if(response.status===204)return undefined as T;
  const value=await response.json();
  if(!response.ok)throw Error(value.error||"操作失败，请刷新后重试。");
  return value;
}

export default function InviteAdmin({logout}:{logout:()=>void}){
  const [rows,setRows]=useState<InviteRow[]>();
  const [note,setNote]=useState(""),[hours,setHours]=useState(24);
  const [filter,setFilter]=useState("all"),[busy,setBusy]=useState(false);
  const [modal,show]=useState<Modal>(),[error,setError]=useState(""),[copied,setCopied]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const sequence=useRef(0);
  async function refresh(){
    const id=++sequence.current;
    try{
      const {invites}=await request<{invites:InviteRow[]}>();
      if(id===sequence.current)setRows(invites);
    }catch{
      if(id===sequence.current){setRows(undefined);setError("列表暂时不可用，请刷新重试。");}
    }
  }
  useEffect(()=>{
    document.title="邀请码管理 · OneEarth";
    void refresh();
    const focus=()=>void refresh();
    window.addEventListener("focus",focus);
    return ()=>window.removeEventListener("focus",focus);
  },[]);
  useEffect(()=>{
    const times=rows?.filter(r=>r.state==="available").map(r=>r.expiresAt);
    if(!times?.length)return;
    const timer=setTimeout(()=>void refresh(),Math.max(1000,Math.min(2147483647,Math.min(...times)-Date.now()+100)));
    return ()=>clearTimeout(timer);
  },[rows]);
  useEffect(()=>{
    if(modal)dialog.current?.showModal();
    else dialog.current?.close();
  },[modal]);
  function close(){show(undefined);setCopied(false);setError("");}
  async function change(path:string,body:object){
    setBusy(true);setError("");
    try{
      const result=await request<Issued|undefined>(path,body);
      if(result){
        if(result.id){setNote("");setFilter("all");}
        setCopied(false);show({kind:"issued",result});
      }else close();
    }catch(e){
      if(modal?.kind==="revoke")show(undefined);
      setError(e instanceof Error && e.name==="Error"?e.message:"未能确认操作结果，请刷新列表。");
    }finally{await refresh();setBusy(false);}
  }
  const visible=rows?.filter(row=>filter==="all"||row.state===filter);
  const alert=error&&<p role="alert">{error}</p>;
  return <main className="invite-admin">
    <header><div className="ia-frame ia-bar">
      <a href="/"><OneEarthLogo /></a>
      <span><ShieldCheck size={16}/>本机管理员</span>
      <button onClick={logout}><LogOut size={16}/>退出</button>
    </div></header>
    <div className="ia-frame ia-content">
      <a className="ia-back" href="/"><ArrowLeft size={15}/>返回工作台</a>
      <div className="ia-line">
        <h1>邀请码管理</h1>
        <button onClick={()=>show({kind:"recovery"})}><KeyRound size={16}/>账号恢复</button>
      </div>
      <p>每个邀请码仅可使用一次。领取后，用户将获得独立的私有工作区。</p>
      <form className="ia-panel ia-form" onSubmit={event=>{event.preventDefault();void change("",{hours,note});}}>
        <label>备注 <small>选填</small>
          <input value={note} onChange={e=>setNote(e.target.value)} maxLength={60} placeholder="例如，地理研究组 · 第一批" autoComplete="off"/>
        </label>
        <label>有效期
          <select value={hours} onChange={e=>setHours(Number(e.target.value))}>
            {inviteHours.map(n=><option key={n} value={n}>{n<24?n+" 小时":n===24?"24 小时":n/24+" 天"}</option>)}
          </select>
        </label>
        <button className="ia-primary" disabled={busy||!rows}><Plus size={18}/>生成邀请码</button>
      </form>
      {!modal&&alert}
      <section className="ia-panel">
        <div className="ia-line ia-tools">
          <h2>发放记录 <small>{visible?.length??"–"}</small></h2>
          <select aria-label="筛选状态" value={filter} onChange={e=>setFilter(e.target.value)}>
            <option value="all">全部状态</option>
            {Object.entries(labels).map(([id,label])=><option key={id} value={id}>{label}</option>)}
          </select>
          <button disabled={busy} onClick={()=>{setError("");void refresh();}}><RefreshCw size={15}/>刷新</button>
        </div>
        <div className="ia-scroll"><table>
          <thead><tr>{["编号","备注","生成时间","过期时间","状态","操作"].map(title=><th key={title}>{title}</th>)}</tr></thead>
          <tbody>{visible?.map(row=><tr key={row.id}>
            <td>{inviteNumber(row.id)}</td><td>{row.note||"—"}</td>
            <td>{row.issuedAt?date.format(row.issuedAt):"—"}</td><td>{date.format(row.expiresAt)}</td>
            <td><span className={"ia-state "+row.state}>{labels[row.state]}</span></td>
            <td>{row.state==="available"?<button disabled={busy} onClick={()=>show({kind:"revoke",row})}>撤销</button>:"—"}</td>
          </tr>)}</tbody>
        </table></div>
        {!visible?.length&&<div className="ia-empty"><Ticket size={26}/>{rows?"暂无符合条件的邀请码":error?"请重新加载记录":"正在读取记录…"}</div>}
      </section>
    </div>
    <dialog ref={dialog} aria-labelledby="ia-title" onCancel={e=>{e.preventDefault();if(!busy)close();}}>
      <button className="ia-close" aria-label="关闭" disabled={busy} onClick={close}><X size={18}/></button>
      {modal?.kind==="issued"&&<>
        <h2 id="ia-title">{modal.result.id?"邀请码已生成":"恢复码已生成"}</h2>
        <p>仅显示这一次，请通过已核实的私密渠道交付。有效至 {date.format(modal.result.expiresAt)}。</p>
        <code>{modal.result.code}</code>
        <footer><button onClick={close}>完成</button><button className="ia-primary" onClick={async()=>{
          try{await navigator.clipboard.writeText(modal.result.code);setCopied(true);}
          catch{setError("复制失败，请选中代码手动复制。");}
        }}>{copied?<><Check size={16}/>已复制</>:<><Copy size={16}/>复制{modal.result.id?"邀请码":"恢复码"}</>}</button></footer>
      </>}
      {modal?.kind==="revoke"&&<>
        <h2 id="ia-title">确认撤销 {inviteNumber(modal.row.id)}？</h2>
        <p>撤销后此码立即失效，此操作无法撤回。</p>
        <footer><button onClick={close} disabled={busy}>取消</button><button className="ia-danger" disabled={busy}
          onClick={()=>void change("/"+modal.row.id+"/revoke",{confirm:true})}>确认撤销</button></footer>
      </>}
      {modal?.kind==="recovery"&&<form onSubmit={e=>{
        e.preventDefault();const accountId=new FormData(e.currentTarget).get("accountId");
        void change("/recovery",{accountId,verified:true});
      }}>
        <h2 id="ia-title">账号恢复</h2>
        <p>生成恢复码将立即注销该账号的所有设备，并作废旧备用码和换设备码。恢复码有效期为 15 分钟。</p>
        <label>目标账号 ID<input name="accountId" autoComplete="off" required/></label>
        <label className="ia-verify"><input type="checkbox" required/>已通过登记渠道核实本人身份</label>
        <footer><button type="button" disabled={busy} onClick={close}>取消</button><button className="ia-danger" disabled={busy}>生成恢复码</button></footer>
      </form>}
      {modal&&alert}
    </dialog>
  </main>;
}
