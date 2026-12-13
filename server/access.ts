import type { Request,RequestHandler } from "express";
import {BlockList, isIPv4} from "node:net";
import {networkInterfaces} from "node:os";

const localHosts = ["localhost", "127.0.0.1", "[::1]"];
const privateNetworks = new BlockList();
privateNetworks.addSubnet("10.0.0.0",8);
privateNetworks.addSubnet("172.16.0.0",12);
privateNetworks.addSubnet("192.168.0.0",16);

export interface WorkbenchLan {
  address:string;
  peers:BlockList;
}

export const ipv4LoopbackOnly: RequestHandler = (req, res, next) => {
  if (req.socket.localAddress === "127.0.0.1" && req.socket.remoteAddress === "127.0.0.1" &&
      !req.get("origin") && !req.get("sec-fetch-site")) {
    next();
    return;
  }
  res.status(404).json({error:"未找到对应接口。"});
};

export function allowsPersonalModelRequest(req:Pick<Request,"secure"|"socket">){
  return req.secure || ["127.0.0.1","::1","::ffff:127.0.0.1"].includes(req.socket.remoteAddress??"");
}

/** Shared deployment settings are managed from the server's own browser. */
export function isLocalAdministration(req:Request){
 const loopback=["127.0.0.1","::1","::ffff:127.0.0.1"];
 const forwarded=["forwarded","x-forwarded-for","x-forwarded-host","x-forwarded-proto"].some(name=>req.get(name)!==undefined);
 return !forwarded&&loopback.includes(req.socket.localAddress??"")&&loopback.includes(req.socket.remoteAddress??"");
}
export const localAdministrationOnly:RequestHandler=(req,res,next)=>{
 if(isLocalAdministration(req)){next();return;}
 res.status(403).json({error:"请在服务器本机管理共享设置。"});
};

/** Resolve only the explicitly selected interface, with one private IPv4 address. */
export function workbenchLan(name:string|undefined, interfaces=networkInterfaces()):WorkbenchLan|undefined {
  if(!name)return;
  const entries=(interfaces[name]||[]).filter(info=>info.family==="IPv4"&&!info.internal&&privateNetworks.check(info.address));
  if(entries.length!==1)return;
  const {address,cidr}=entries[0];
  const prefix=Number(cidr?.split("/")[1]);
  if(!Number.isInteger(prefix)||prefix<8||prefix>30)return;
  const peers=new BlockList();
  peers.addSubnet(address,prefix);
  return {address,peers};
}

/** Preserve named Host and Origin checks, with a direct subnet check on the LAN socket. */
export function accessGuard(configuredHosts = "",lan?:WorkbenchLan): RequestHandler {
  const hosts = new Set(localHosts);
  for (const entry of configuredHosts.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)) {
    if (!/^(?:[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?|\[[0-9a-f:]+\])$/.test(entry)) {
      throw Error("ONEEARTH_ALLOWED_HOSTS 仅接受逗号分隔的主机名或 IP，不包含协议、端口或通配符。");
    }
    hosts.add(entry);
  }
  return (req, res, next) => {
    if(!["GET","HEAD","OPTIONS"].includes(req.method)&&req.get("sec-fetch-site")==="cross-site"){
      res.status(403).json({error:"请通过 OneEarth 页面提交请求。"});return;
    }
    const host = req.get("host") || "";
    let approved = false;
    try {
      const target = new URL(`${req.protocol}://${host}`);
      let allowedHost=hosts.has(target.hostname.toLowerCase());
      if(lan&&req.socket.localAddress===lan.address){
        const source=req.socket.remoteAddress?.replace(/^::ffff:/i,"")||"";
        allowedHost=target.hostname===lan.address&&isIPv4(source)&&privateNetworks.check(source)&&lan.peers.check(source);
      }
      approved = !!host && target.host.toLowerCase() === host.toLowerCase() && allowedHost;
      const origin = req.get("origin");
      if (origin && origin.toLowerCase() !== `${req.protocol}://${host}`.toLowerCase()) approved = false;
    } catch { /* Reject malformed or missing Host headers. */ }
    if (!approved) {
      res.status(403).json({ error: "请通过已配置的 OneEarth 地址访问。" });
      return;
    }
    next();
  };
}
