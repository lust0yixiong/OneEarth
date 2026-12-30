import {lstatSync,readlinkSync,realpathSync} from "node:fs";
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

// Resolve existing components individually so intermediate aliases also
// receive unlink guards. This local snapshot cannot bind an installer to
// a later launch or attest the account mode.
function statePath(value){
 const pending=value.split(path.sep),guards=[],identity=[];
 let current=path.parse(value).root,links=0;
 while(pending.length){
  const part=pending.shift();
  if(!part||part===".")continue;
  if(part===".."){current=path.dirname(current);continue;}
  current=path.join(current,part);
  guards.push(current);
  const stat=lstatSync(current,{throwIfNoEntry:false,bigint:true});
  identity.push(stat?[String(stat.dev),String(stat.ino)]:null);
  if(stat?.isSymbolicLink()){
   if(++links>40)throw Error("状态根链接层数过多。");
   const target=readlinkSync(current);
   current=path.isAbsolute(target)?path.parse(target).root:path.dirname(current);
   pending.unshift(...target.split(path.sep));
  }else if(stat&&!stat.isDirectory())throw Error("状态根不是目录。");
 }
 if(canonicalPaths(value)[1]!==current)throw Error("状态根解析不一致。");
 return {real:current,guards,identity};
}

function profilePaths(release,state,expectedState){
 if(!state||expectedState!==undefined&&!path.isAbsolute(expectedState))throw Error("状态根无效。");
 const original=path.resolve(release,state);
 const roots=[...new Set([original,...(expectedState===undefined?[]:[path.resolve(expectedState)])])];
 const snapshots=roots.map(statePath),real=snapshots[0].real;
 if(snapshots.some(item=>item.real!==real))throw Error("状态根解析不一致。");
 const names=["user-model-profiles","workspace-model-profiles"];
 const profiles=[];
 for(const root of new Set([...roots,real])){
  for(const name of names){
   const file=path.join(root,name);
   const stat=lstatSync(file,{throwIfNoEntry:false});
   if(stat&&!stat.isDirectory()||canonicalPaths(file)[1]!==path.join(real,name))
    throw Error("模型配置目录必须在状态根内且不能为链接。");
   profiles.push(file);
  }
 }
 const guards=[...new Set(snapshots.flatMap(item=>item.guards))];
 return {profiles,guards,verify(){
  if(JSON.stringify(roots.map(statePath))!==JSON.stringify(snapshots))
   throw Error("生成隔离规则期间状态根发生变化。");
  for(const file of profiles){
   const stat=lstatSync(file,{throwIfNoEntry:false});
   if(stat&&!stat.isDirectory())throw Error("模型配置目录已被替换。");
  }
 }};
}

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

// The role never needs the source files, even for its own grant.
// Resolve aliases again when the parent reads a changed deployment.
export function privateInputRule(product,config,credentials,peers=[]) {
 const inputs=locations([path.join(product,"launch-authority"),config,path.join(product,"access.json"),
   path.join(product,"storage-primary","garage.toml"),path.join(product,"application-rollbacks"),credentials,...peers]);
 return "(deny file-read* file-link file-clone file-write* "+inputs.map(p=>selector(p)).join(" ")+")";
}

/**
 * @param {string|undefined} previous
 * @param {{prototype:string, home:string, release:string, product:string, config:string,
 * credentials?:string, previousProfiles?:(string|undefined)[], programs?:string[], modulePaths?:string[],
 * pgSocket?:string, role:string, state:string, expectedState?:string, nativeState?:string, adminBoundaryDir?:string,
 * observationDb?:string, coverageDb?:string}} options
 */
export function roleSandbox(previous,{prototype,home,release,product,config,credentials,previousProfiles=[],
 programs=[],modulePaths=[],pgSocket,role,state,expectedState,nativeState,adminBoundaryDir,observationDb,coverageDb}){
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
 const {profiles,guards:parents,verify}=profilePaths(release,state,expectedState);
 const authority=path.join(product,"launch-authority");
 const cache=path.resolve(release,adminBoundaryDir || path.join(state,"admin-boundaries"));
 const cachePaths=locations([cache]);
 const cacheReal=canonicalPaths(cache)[1];
 const stateReal=canonicalPaths(path.resolve(release,state))[1];
 if (within(cacheReal,stateReal) || within(cacheReal,canonicalPaths(product)[1]) ||
     locations([...profiles,authority,config,credentials,nativeState]).some(p=>within(cacheReal,p)||within(p,cacheReal)))
   throw Error("行政边界目录与状态根或受保护目录重叠。");
 const storageControl=["installation.json","deployment.env","postgres","garage.toml","garage-data","garage-meta","garage.pid"].map(name=>path.join(storage,name));
 const readOnly=locations([authority,...(role==="spatial"?[]:cachePaths),release,path.join(product,"releases"),path.join(release,"node_modules"),path.join(home,"Library/LaunchAgents"),
  path.join(product,"application-rollbacks"),config,path.join(product,"access.json"),credentials,pgSocket,...storageControl,
  ...installedCode(programs),...modulePaths,!runtime&&nativeState,...(role==="workbench"?[]:profiles)]);
 const privatePaths=locations(protectedPaths);
 const database=runtime?observationDb:role==="spatial"?coverageDb:undefined;
 const files=database?["","-wal","-shm","-journal"].map(suffix=>database+suffix):[];
 const dirs=[state,runtime&&nativeState,role==="spatial"&&cache];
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
 const guards=locations([...readOnly,...privatePaths,...storageRoots,...profiles]).map(value=>JSON.stringify(value)).join(" ");
 const targets=profiles.map(value=>selector(value)).join(" ");
 const anchors=parents.map(value=>selector(value,"literal")).join(" ");
 verify();
 return [inherited,begin,'(deny network-outbound (remote tcp "*:5174"))',
  ...(pgSocket?["(deny network-outbound "+locations([pgSocket]).map(value=>selector(value)).join(" ")+")"]:[]),
  '(deny file-write* (prefix "/private/tmp/oneearth-native-"))',
  ";; Managed role v2 "+role,
  privateInputRule(product,config,credentials),
  // The managed plists can carry per-role overrides, including recovery tokens.
  "(deny file-read-data file-clone "+selector(path.join(home,"Library/LaunchAgents/org.oneearth.next"),"prefix")+")",
  // Only runtime consumers may read the encrypted profiles and their key.
  ...(!runtime?["(deny file-read* file-clone file-link "+targets+")"]:[]),
  ...(role==="worker"?["(deny file-clone "+targets+")"]:[]),
  ...(role!=="workbench"&&anchors?[
   "(deny file-write-unlink "+anchors+")",
   "(deny file-write-create (require-all (vnode-type SYMLINK) (require-any "+anchors+")))",
  ]:[]),
  "(deny file-read* file-write* "+privatePaths.map(value=>selector(value)).join(" ")+")",
  "(deny file-write* file-link "+[...readOnly.map(value=>selector(value)),...storageRules].join(" ")+")",
  "(deny file-link "+privatePaths.map(value=>selector(value)).join(" ")+")",
  "(deny file-write-unlink (path-ancestors "+guards+"))",end,
 ].join("\n");
}
