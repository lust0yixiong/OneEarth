import {lstatSync,realpathSync} from "node:fs";
import {dirname,join,relative,sep} from "node:path";
import {fileURLToPath} from "node:url";

export const runner=realpathSync(fileURLToPath(new URL("./runner.mjs",import.meta.url)));
const mcp=realpathSync(fileURLToPath(new URL("./mcp.mjs",import.meta.url)));
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
export function nativeRunPaths(root,directory){
 const realRoot=realpathSync(root),segments=relative(realRoot,directory).split(sep);
 if(directory!==realpathSync(directory)||segments.length!==2||!uuid.test(segments[0])||!/^phase-\d+$/u.test(segments[1]))
  throw Error("Invalid native phase directory.");
 const runDirectory=dirname(directory);
 const shared=["home","tmp","workspace","config"].map(name=>join(runDirectory,name));
 for(const path of [realRoot,runDirectory,directory,...shared]){
  let stat;
  try{stat=lstatSync(path);}catch(error){if(shared.includes(path)&&error.code==="ENOENT")continue;throw error;}
  if(realpathSync(path)!==path||!stat.isDirectory()||stat.uid!==process.getuid()||(stat.mode&0o077)!==0)
   throw Error("Native state requires a private canonical directory.");
 }
 return {directory,runDirectory,shared};
}
const literal=path=>"(literal "+JSON.stringify(path)+")";
const subpath=path=>"(subpath "+JSON.stringify(path)+")";
export function nativeSandboxProfile({directory,runDirectory,shared},binary,port,kind){
 if(!Number.isInteger(port)||port<1024||port>65535||port===5174)throw Error("Invalid native loopback port.");
 const node=realpathSync(process.execPath);
 // Homebrew Node links libraries from several separate kegs. Grant the exact
 // loaded images; granting the entire Homebrew prefix also exposes user data.
 const images=process.report.getReport().sharedObjects.filter(path=>path.startsWith("/opt/homebrew/")||path.startsWith("/usr/local/")).map(path=>realpathSync(path));
 const readImages=[...new Set([node,binary,...images])].map(literal);
 const system=["/System/Library","/usr/lib","/usr/share/icu","/private/var/db/timezone"].map(subpath);
 const readOnly=[runner,mcp,"/dev/null","/dev/urandom","/dev/random","/dev/zero","/private/etc/localtime","/private/etc/codex/requirements.toml","/private/etc/codex/config.toml","/private/etc/codex/managed_config.toml"].map(literal);
 const writable=[directory,...shared].map(subpath);
 // Codex uses CFPreferences to check its managed policy at startup. Claude
 // needs neither these Mach services nor their generation counters.
 const preferences=kind==="codex"?[
  '(allow mach-lookup (global-name "com.apple.cfprefsd.daemon") (global-name "com.apple.cfprefsd.agent"))',
  "(allow ipc-posix-shm-read* (ipc-posix-name "+JSON.stringify("apple.cfprefs."+process.getuid()+"v1")+") (ipc-posix-name \"apple.cfprefs.daemonv1\"))",
  '(allow user-preference-read (preference-domain "com.openai.codex"))',
 ]:[];
 return [
  '(version 1)','(deny default)','(import "dyld-support.sb")',
  "(allow process-fork)","(allow process-exec "+[node,binary].map(literal).join(" ")+")",
  "(allow signal (target same-sandbox))","(allow process-info* (target self))","(allow sysctl-read)",
  "(allow file-read* file-map-executable "+[...readImages,...system].join(" ")+")",
  "(allow file-read* "+[...readOnly,...writable].join(" ")+")",
  '(allow file-read-metadata file-test-existence (literal "/etc") (path-ancestors "/private/etc/codex/requirements.toml") '+literal(runDirectory)+" (path-ancestors "+[runDirectory,runner,node,binary,...images].map(path=>JSON.stringify(path)).join(" ")+"))",
  "(allow file-read-metadata file-test-existence "+[...new Set(images.map(dirname))].map(subpath).join(" ")+" (subpath \"/opt/homebrew/opt\") (subpath \"/usr/local/opt\"))",
  "(allow file-write* "+writable.join(" ")+")",
  "(deny file-write* "+literal(directory)+" "+literal(join(directory,"provider.ndjson"))+")",
  ...preferences,
  "(allow file-write-data "+literal("/dev/null")+")",
  "(allow network-outbound (remote tcp "+JSON.stringify("localhost:"+port)+"))",
 ].join("\n");
}
