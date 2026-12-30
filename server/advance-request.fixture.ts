import type express from "express";
import {IncomingMessage, ServerResponse} from "node:http";
import type {Socket} from "node:net";
import {Duplex} from "node:stream";

type ResponseSnapshot = {status:number; body:string; headers:Record<string,string>};

// Native ServerResponse may chunk an SSE stream. Decode framing as bytes,
// so a split UTF-8 code point never becomes part of the chunk length.
function snapshot(status:number, wire:Buffer):ResponseSnapshot {
  const boundary=wire.indexOf("\r\n\r\n");
  if(boundary<0)throw Error("Missing in-memory response headers");
  const headers:Record<string,string>={};
  for(const line of wire.toString("latin1",0,boundary).split("\r\n").slice(1)){
    const colon=line.indexOf(":");
    if(colon<1)throw Error("Invalid in-memory response header");
    const key=line.slice(0,colon).toLowerCase(),value=line.slice(colon+1).trim();
    headers[key]=Object.hasOwn(headers,key)?headers[key]+", "+value:value;
  }
  let bytes=wire.subarray(boundary+4);
  if(headers["transfer-encoding"]?.toLowerCase()==="chunked"){
    const parts:Buffer[]=[];
    for(let pos=0;;){
      const end=bytes.indexOf("\r\n",pos);
      if(end<0)throw Error("Missing chunk size");
      const hex=bytes.toString("ascii",pos,end);
      if(!/^[\da-f]+$/i.test(hex))throw Error("Invalid chunk size");
      const size=Number.parseInt(hex,16);
      pos=end+2;
      if(!Number.isSafeInteger(size)||pos+size+2>bytes.length||bytes[pos+size]!==13||bytes[pos+size+1]!==10)
        throw Error("Incomplete in-memory response chunk");
      if(!size)break;
      parts.push(bytes.subarray(pos,pos+size));
      pos+=size+2;
    }
    bytes=Buffer.concat(parts);
  }
  if(headers["content-length"]!==undefined&&Number(headers["content-length"])!==bytes.length)
    throw Error("Incomplete in-memory response");
  return {status,headers,body:bytes.toString("utf8")};
}

/** Dispatch synthetic inputs through Express without opening a network socket.
 * The caller owns the response and must keep its raw contents out of logs. */
export async function request(app:express.Express,method:"GET"|"POST",path:string,body?:unknown,
  headers:Record<string,string>={}):Promise<ResponseSnapshot>{
  if(!path.startsWith("/")||path.startsWith("//"))throw Error("Expected an origin-relative path");
  const bytes=body===undefined?Buffer.alloc(0):Buffer.from(typeof body==="string"?body:JSON.stringify(body));
  const fields:Record<string,string>={host:"127.0.0.1","sec-fetch-site":"same-origin",
    accept:path.split("?")[0]==="/api/ag-ui"?"text/event-stream":"application/json"};
  if(body!==undefined)fields["content-type"]="application/json";
  for(const [key,value] of Object.entries(headers))fields[key.toLowerCase()]=value;
  fields.origin??="http://"+fields.host;
  fields["content-length"]=String(bytes.length);

  return new Promise<ResponseSnapshot>((resolve,reject)=>{
    const chunks:Buffer[]=[];
    const socket=new Duplex({
      read(){},
      write(chunk,_encoding,done){chunks.push(Buffer.from(chunk));done();},
    }) as Socket;
    Object.defineProperties(socket,{remoteAddress:{value:"127.0.0.1"},localAddress:{value:"127.0.0.1"}});
    const req=new IncomingMessage(socket);
    req.method=method;req.url=path;req.httpVersion="1.1";req.httpVersionMajor=1;req.httpVersionMinor=1;
    req.rawHeaders=Object.entries(fields).flat();
    req.headers=fields;
    const res=new ServerResponse(req);
    res.assignSocket(socket);
    let settled=false;
    const fail=()=>{
      if(settled)return;
      settled=true;clearTimeout(timeout);
      res.destroy();socket.destroy();
      reject(Error("In-memory response terminated before finish"));
    };
    const timeout=setTimeout(fail,30_000);
    req.once("error",fail);socket.once("error",fail);
    res.once("error",fail);res.once("close",fail);
    socket.on("drain",()=>{if(!settled&&!res.writableEnded)res.emit("drain");});
    res.once("finish",()=>{
      if(settled)return;
      settled=true;clearTimeout(timeout);
      try{resolve(snapshot(res.statusCode,Buffer.concat(chunks)));}
      catch(error){reject(error);}
      finally{socket.destroy();}
    });
    try{
      if(bytes.length)req.push(bytes);
      req.complete=true;req.push(null);
      app(req,res);
    }catch{fail();}
  });
}
