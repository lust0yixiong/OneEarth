import type {Request,Response} from "express";

type BudgetOptions={concurrency:number;perMinute:number;perClientPerMinute:number;timeoutMs:number};
type Window={started:number;count:number};

/** Keep expensive public operations bounded through response loss and cancellation. */
export function httpRequestBudget(options:BudgetOptions){
 let active=0,global:Window={started:0,count:0};
 const clients=new Map<string,Window>();
 return async function run(req:Request,res:Response,work:(signal:AbortSignal)=>Promise<void>){
  const now=Date.now(),client=req.socket.remoteAddress??"unknown";
  if(now-global.started>=60_000){global={started:now,count:0};clients.clear();}
  const window=clients.get(client)??{started:now,count:0};
  if(global.count>=options.perMinute||window.count>=options.perClientPerMinute){
   res.set("Retry-After",String(Math.max(1,Math.ceil((60_000-now+global.started)/1000))));
   res.status(429).json({error:"本次操作请求较频繁，请稍后重试。"});return;
  }
  if(active>=options.concurrency||!clients.has(client)&&clients.size>=1024){
   res.set("Retry-After","2").status(503).json({error:"本次操作正在处理其他请求，请稍后重试。"});return;
  }
  active++;global.count++;window.count++;clients.set(client,window);
  const controller=new AbortController();
  const disconnected=()=>{if(!res.writableEnded)controller.abort();};
  const timer=setTimeout(()=>{
   controller.abort();
   if(!res.headersSent&&!res.destroyed)res.status(504).json({error:"本次操作超时，请稍后重试。"});
  },options.timeoutMs).unref();
  res.once("close",disconnected);
  try{await work(controller.signal);}
  finally{clearTimeout(timer);res.removeListener("close",disconnected);active--;}
 };
}
