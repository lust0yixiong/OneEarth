import type {Response} from "express";
import {setTimeout as delay} from "node:timers/promises";
import {currentArchiveReader} from "./account-ownership";
import {agUiObservationDelivery} from "./ag-ui-observation-delivery";
import type {PostgresChatMessages} from "./postgres-chat-messages";
import type {Payload} from "./task-store";

// The database owns the original event history. A delivery refusal closes
// only this reader. It cannot finish, cancel or rewrite the underlying run.
export async function streamAgUiEvents(chat:Pick<PostgresChatMessages,"agUiEvents">,id:string,
  res:Response,body:unknown,checkpoint?:Payload) {
  let cursor=0,closed=false,lastWrite=Date.now();
  const controller=new AbortController();
  const close=()=>{closed=true;controller.abort();};
  const writable=()=>!closed&&!res.destroyed&&!res.writableEnded;
  if(!writable())return;
  res.once("close",close);
  const canSend=async()=>{
    // One projected ending may generate several writes. Revalidate after
    // material checks and drain waits, immediately before each actual frame.
    if(!writable())return false;
    const readable=await currentArchiveReader();
    if(!writable())return false;
    if(!readable){
      close();
      res.end('data: {"type":"RUN_ERROR","code":"ACCESS_EXPIRED","message":"当前会话不可读。"}\n\n');
      return false;
    }
    return true;
  };
  const write=async(event:Payload)=>{
    if(!await canSend()||!writable())return;
    if(!res.write("data: "+JSON.stringify(event)+"\n\n")&&writable()){
      await new Promise<void>(resolve=>{
        const done=()=>{res.off("drain",done);res.off("close",done);res.off("finish",done);resolve();};
        res.once("drain",done);res.once("close",done);res.once("finish",done);
      });
    }
    lastWrite=Date.now();
  };
  try{
    const project=agUiObservationDelivery(id,body,checkpoint,write);
    res.status(200).set({"Content-Type":"text/event-stream; charset=utf-8","Cache-Control":"no-store","X-Accel-Buffering":"no"});
    res.flushHeaders();
    while(writable()){
      const events=await chat.agUiEvents(id,cursor);
      for(const {seq,event} of events){
        if(!writable())return;
        await project(event);
        if(!writable())return;
        cursor=seq;
        if(event.type==="RUN_FINISHED"||event.type==="RUN_ERROR"){res.end();return;}
      }
      if(writable()&&Date.now()-lastWrite>=10000){
        if(!await canSend()||!writable())return;
        res.write(": keep-alive\n\n");
        lastWrite=Date.now();
      }
      if(!events.length&&writable())await delay(40,undefined,{signal:controller.signal});
    }
  }catch{
    if(writable())res.destroy();
  }finally{
    res.off("close",close);
  }
}
