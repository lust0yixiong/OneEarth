import {lstatSync,realpathSync} from "node:fs";
import path from "node:path";

const begin=";; Begin OneEarth generated role restrictions",end=";; End OneEarth generated role restrictions";
function canonicalPaths(value){
 if(!path.isAbsolute(value))throw Error("隔离规则需要绝对路径。");
 const original=path.resolve(value);
 let parent=original;
 while(!lstatSync(parent,{throwIfNoEntry:false}))parent=path.dirname(parent);
 const real=path.resolve(realpathSync(parent),path.relative(parent,original));
 return [original,real];
}
const locations=paths=>[...new Set(paths.filter(Boolean).flatMap(canonicalPaths))].sort();
const selector=(value,filter="subpath")=>"("+filter+" "+JSON.stringify(value)+")";
const within=(root,value)=>value===root||value.startsWith(root+path.sep);

// Protect the launch path and its resolved installation. Homebrew kegs load
// dylibs from other kegs under the same prefix. Postgres.app loads its modules
// from the application's versioned distribution.
function installedCode(programs){
 const files=locations(programs);
 const roots=new Set(files);
 for(const file of files){
  const prefix=["/opt/homebrew","/usr/local"].find(root=>within(root,file));
  const bundle=file.match(/^(.+?\.app)\/Contents\//u)?.[1];
  if(prefix)roots.add(prefix);
  if(bundle)roots.add(bundle);
  if(!prefix&&!bundle&&["bin","sbin"].includes(path.basename(path.dirname(file)))){
   const bin=path.dirname(file);
   roots.add(bin);
   for(const name of ["lib","libexec","share"])roots.add(path.join(path.dirname(bin),name));
  }
 }
 return [...roots];
}

/**
 * @param {string|undefined} previous
 * @param {{prototype:string, home:string, release:string, product:string, config:string,
 * credentials?:string, previousProfiles?:(string|undefined)[], programs?:string[], modulePaths?:string[],
 * pgSocket?:string, role:string, state:string, nativeState?:string, adminBoundaryDir?:string,
 * observationDb?:string, coverageDb?:string}} options
 */
export function roleSandbox(previous,{prototype,home,release,product,config,credentials,previousProfiles=[],
 programs=[],modulePaths=[],pgSocket,role,state,nativeState,adminBoundaryDir,observationDb,coverageDb}){
 const inherited=(previous??"(version 1)\n(allow default)").replace(/\n;; Begin OneEarth generated role restrictions\n[\s\S]*?\n;; End OneEarth generated role restrictions/gu,"");
 const protectedPaths=[prototype,path.join(home,"Applications/OneEarth"),path.join(home,"Library/LaunchAgents/org.oneearth.prototype.plist")];
 // Previous versions embedded the actual checkout path in a list of literal
 // read denials. Preserve these even when the new installer runs from a release.
 for(const profile of [previous,...previousProfiles]){
  for(const clause of (profile??"").matchAll(/\(deny\s+file-read\*(?:\s+file-write\*)?\s+((?:\((?:subpath|literal)\s+"(?:\\.|[^"\\])*"\)\s*)+)\)/gu)){
   const paths=[...clause[1].matchAll(/\((?:subpath|literal)\s+("(?:\\.|[^"\\])*")\)/gu)].map(filter=>JSON.parse(filter[1]));
   if(profile===previous||paths.includes(path.join(home,"Applications/OneEarth")))protectedPaths.push(...paths);
  }
 }
 const storage=path.join(product,"storage-primary"),runtime=role==="worker"||role==="workbench";
 const modelProfiles=path.resolve(release,state,"user-model-profiles");
 const storageControl=["installation.json","deployment.env","postgres","garage.toml","garage-data","garage-meta","garage.pid"].map(name=>path.join(storage,name));
 const readOnly=locations([release,path.join(product,"releases"),path.join(release,"node_modules"),path.join(home,"Library/LaunchAgents"),
  path.join(product,"application-rollbacks"),config,path.join(product,"access.json"),credentials,pgSocket,...storageControl,
  ...installedCode(programs),...modulePaths,!runtime&&nativeState,role!=="workbench"&&modelProfiles]);
 const privatePaths=locations(protectedPaths);
 const database=runtime?observationDb:role==="spatial"?coverageDb:undefined;
 const files=database?["","-wal","-shm","-journal"].map(suffix=>database+suffix):[];
 const dirs=[state,runtime&&nativeState,runtime&&adminBoundaryDir];
 const finalPath=value=>canonicalPaths(path.resolve(release,value)).at(-1);
 const storageRoots=locations([storage]),realStorage=finalPath(storage);
 const exceptions=[];
 for(const [values,filter] of [[dirs,"subpath"],[files,"literal"]]){
  for(const value of values.filter(Boolean)){
   const local=finalPath(value);
   if(within(local,realStorage)||[...readOnly,...privatePaths].some(target=>within(target,local)))throw Error("应用可写状态与受保护的控制目录重叠。");
   if(within(realStorage,local))exceptions.push("(require-not "+selector(local,filter)+")");
  }
 }
 // Exclude the role's data from the storage denial. A denial inherited from a
 // stricter installation still applies. Sibling files and the enclosing storage
 // directory stay immutable, including future storage configuration.
 const storageRules=storageRoots.map(root=>exceptions.length?"(require-all "+selector(root)+" "+exceptions.join(" ")+")":selector(root));
 const guards=locations([...readOnly,...privatePaths,...storageRoots,modelProfiles]).map(value=>JSON.stringify(value)).join(" ");
 return [inherited,begin,'(deny network-outbound (remote tcp "*:5174"))',
  ...(pgSocket?["(deny network-outbound "+locations([pgSocket]).map(value=>selector(value)).join(" ")+")"]:[]),
  '(deny file-write* (prefix "/private/tmp/oneearth-native-"))',
  // Only runtime consumers may read the encrypted profiles and their key.
  ...(!runtime?["(deny file-read* file-clone file-link "+locations([modelProfiles]).map(value=>selector(value)).join(" ")+")"]:[]),
  "(deny file-read* file-write* "+privatePaths.map(value=>selector(value)).join(" ")+")",
  "(deny file-write* file-link "+[...readOnly.map(value=>selector(value)),...storageRules].join(" ")+")",
  "(deny file-link "+privatePaths.map(value=>selector(value)).join(" ")+")",
  "(deny file-write-unlink (path-ancestors "+guards+"))",end,
 ].join("\n");
}
