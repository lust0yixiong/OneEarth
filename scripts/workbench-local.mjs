// A loopback-only client for an existing, trusted OneEarth deployment.
// The browser never accesses a discovery service, internal route or service credential directly.
import {createServer,request} from "node:http";
import {request as secureRequest} from "node:https";
import {fileURLToPath} from "node:url";
import {createReadStream,existsSync,readFileSync,statSync,realpathSync} from "node:fs";
import {extname,resolve,sep} from "node:path";

process.chdir(fileURLToPath(new URL("../",import.meta.url)));
const dev=process.argv.includes("--dev");
const port=Number(process.env.WORKBENCH_PORT || (dev?5282:5296));
const host="127.0.0.1";
const setting=process.env.ONEEARTH_API_ORIGIN || (existsSync("runtime-origin.txt") && readFileSync("runtime-origin.txt","utf8").trim());
if(!setting) throw Error("请通过 ONEEARTH_API_ORIGIN 或 runtime-origin.txt 指定 OneEarth 运行时地址。");
const runtime=new URL(setting);
if(!["http:","https:"].includes(runtime.protocol) || runtime.username || runtime.password ||
    runtime.pathname!=="/" || runtime.search || runtime.hash) throw Error("Invalid runtime origin");
const requestUpstream=runtime.protocol==="https:"?secureRequest:request;
const names=new Set([host+":"+port,"localhost:"+port]);
// Only the two published visual layers are exposed by this client.
const layerObject=path=>/^\/visualizations\/haina\/(?:1846639\/(?:manifest\.json|(?:beijing|guangzhou|shanghai)\.webp)|1846764\/(?:manifest\.json|2023(?:0[1-9]|1[012])15\.webp))$/.test(path.split("?")[0]);
const apiPath=path=>path.startsWith("/api/") || path.startsWith("/precip-data/") || layerObject(path);
function handle(req,res,next) {
  const headers=req.headers;
  if(!names.has(headers.host) || (headers.origin && headers.origin!=="http://"+headers.host) ||
     headers["sec-fetch-site"]==="cross-site" && headers["sec-fetch-mode"]!=="navigate") {
    res.writeHead(403).end(); return;
  }
  res.setHeader("X-Content-Type-Options","nosniff");
  res.setHeader("X-Frame-Options","DENY");
  res.setHeader("Referrer-Policy","same-origin");
  if(!apiPath(req.url)) return next();
  const url=new URL(req.url,runtime);
  if ((layerObject(url.pathname) && !["GET","HEAD"].includes(req.method)) || url.origin!==runtime.origin || !apiPath(url.pathname) || !["GET","HEAD","POST","DELETE"].includes(req.method) ||
      (!["GET","HEAD"].includes(req.method) && !headers.origin)) { res.writeHead(403).end(); return; }
  const forwarded={...headers,host:runtime.host};
  for(const field of ["connection","upgrade","proxy-authorization","forwarded","x-forwarded-for","x-forwarded-host","referer","authorization","cookie"]) delete forwarded[field];
  const cookie=headers.cookie?.split(";").map(v=>v.trim()).find(v=>v.startsWith("oneearth_session="));
  if(cookie)forwarded.cookie=cookie;
  if(headers.origin)forwarded.origin=runtime.origin;
  const remote=requestUpstream(url,{headers:forwarded,method:req.method},reply=>{
    const output={...reply.headers};
    if(output["set-cookie"])output["set-cookie"]=output["set-cookie"].filter(c=>c.startsWith("oneearth_session="));
    res.writeHead(reply.statusCode,output);
    reply.on("error",()=>res.destroy());
    reply.pipe(res);
  });
  remote.setTimeout(120000,()=>remote.destroy(new Error("Upstream timeout")));
  res.on("close",()=>remote.destroy());
  remote.on("error",()=>{
    if(res.headersSent)return res.destroy();
    res.writeHead(502,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"});
    res.end(JSON.stringify({error:"无法连接 OneEarth 运行时，请检查内网连接。"}));
  });
  req.pipe(remote);
}

if(dev) {
  const {createServer:createVite}=await import("vite");
  const server=await createVite({plugins:[{name:"local-oneearth-runtime",configureServer(s){s.middlewares.use(handle);}}],
    server:{host,port,strictPort:true}});
  await server.listen();server.printUrls();
} else {
  const root=realpathSync("dist");
  const mime={".html":"text/html; charset=utf-8",".css":"text/css",".js":"text/javascript",".woff2":"font/woff2",".json":"application/json",
    ".mjs":"text/javascript",".png":"image/png",".svg":"image/svg+xml",".jpg":"image/jpeg",".ico":"image/x-icon",".wasm":"application/wasm"};
  function serve(req,res) {
    if(!["GET","HEAD"].includes(req.method))return res.writeHead(405).end();
    if(req.url==="/_oneearth042")return res.writeHead(200,{"Content-Type":"text/plain"}).end("OneEarth 0.4.2");
    try {
      const path=decodeURIComponent(new URL(req.url,"http://"+req.headers.host).pathname);
      const file=realpathSync(resolve(root,path==="/"? "index.html":"."+path));
      if(!file.startsWith(root+sep)||!statSync(file).isFile())throw Error();
      res.setHeader("Content-Type",mime[extname(file)] || "application/octet-stream");
      res.setHeader("Cache-Control",path.startsWith("/assets/")?"public,max-age=31536000,immutable":"no-cache");
      if(req.method==="HEAD") return res.end();
      createReadStream(file).on("error",()=>res.destroy()).pipe(res);
    }catch{res.writeHead(404).end();}
  }
  const server=createServer((req,res)=>handle(req,res,()=>serve(req,res)));
  server.listen(port,host,()=>console.log("OneEarth 0.4.2  http://"+host+":"+port+"/"));
}
