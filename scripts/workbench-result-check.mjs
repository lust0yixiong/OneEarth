// Exercise the same shelf and composer with a different result shape, entirely offline.
import {build} from "esbuild";
import {chromium} from "playwright-core";
import assert from "node:assert/strict";

const fixture=String.raw`
import {createRoot} from "react-dom/client";
import {useReducer,useRef} from "react";
import {Surface} from "./src/shell/context";
import {useResultPlayback} from "./src/shell/useResultPlayback";
import {resultReducer} from "./src/domain/result-task";
import {ResultTimeline,LocationDecision} from "./src/components/ResultControls";
import {WorkbenchShelf,useWorkbenchPanel} from "./src/components/WorkbenchShelf";
import {useComposer,ComposerControls} from "./src/components/Composer";

const values={北站:[5,3,2,1,-1],西站:[7,6,5,4,3]};
const reduce=resultReducer({
  advance:s=>({...s,index:(s.index+1)%values[s.site].length}),
  move:(s,site)=>({label:"换到"+site+"后，从哪一帧开始？",options:[
    {id:"keep",label:"保持时间",value:{...s,site}},
    {id:"reset",label:"从头查看",value:{site,index:0}}]})
});
function Fixture(){
  const [state,dispatch]=useReducer(reduce,{selection:{site:"北站",index:4},playing:false,table:false});
  const {site,index}=state.selection;
  const controls=useResultPlayback(state,dispatch,{id:"T",title:"气温",time:index*5+" 分钟",location:site,
    chooseLocation:location=>dispatch({type:"choose",location})});
  const input=useRef(null),control=useComposer("test");
  const entries={
    time:{title:controls.time,body:<ResultTimeline result={controls} count={values[site].length}
      index={index} unit="帧" seek={index=>dispatch({type:"set",selection:{site,index}})}/>},
    ...(controls.pending && {space:{title:site,body:<LocationDecision result={controls} close={()=>panel.change("close")}/>}})
  };
  const panel=useWorkbenchPanel({workspaceId:"one",sessionId:"test",objectId:"T"},entries,input,undefined,
    {active:true,pending:controls.pending,compact:false});
  return <Surface.Provider value={{resultControls:controls}}>
    <div data-playback-for="T">{site} {controls.time} {values[site][index]}°C</div>
    <button onClick={()=>controls.chooseLocation("西站")}>西站</button>
    <button onClick={()=>controls.showTable(true)}>切表</button>
    <WorkbenchShelf panel={panel}><ComposerControls control={control} input={input} host={document.body} panel={panel}/></WorkbenchShelf>
  </Surface.Provider>
}
createRoot(document.getElementById("oe-composer")).render(<Fixture/>);
`;
const bundle=await build({stdin:{contents:fixture,loader:"tsx",resolveDir:process.cwd()},write:false,outdir:"out",
  bundle:true,jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'}});
const browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:"chrome"});
try{
  const p=await browser.newPage({offline:true});
  p.setDefaultTimeout(4000);
  const errors=[];
  p.on("pageerror",error=>{errors.push(error.message);console.error(error.message);});
  await p.setContent('<div id="oe-composer"></div>');
  await p.addScriptTag({content:bundle.outputFiles.find(f=>f.path.endsWith(".js")).text});
  const button=name=>p.getByRole("button",{name,exact:true});
  const click=name=>button(name).click();
  const reading=()=>p.locator("[data-playback-for]").textContent();
  assert.equal(await p.getByRole("slider").getAttribute("max"),"4");
  await click("西站");
  await p.getByText("换到西站后，从哪一帧开始？",{exact:true}).waitFor();
  await click("取消");
  assert.equal(await reading(),"北站 20 分钟 -1°C");
  await click("西站");
  await click("保持时间");
  assert.equal(await reading(),"西站 20 分钟 3°C");
  await click("展开操作区");
  await click("播放气温");
  await click("收起操作区");
  await p.getByText("西站 0 分钟 7°C",{exact:true}).waitFor();
  await click("暂停播放");
  await click("展开操作区");
  await click("播放气温");
  await click("切表");
  assert.ok(await button("播放气温").isDisabled());
  assert.deepEqual(errors,[]);
  console.log("PASS alternate result: switch, cancel, cursor, collapsed playback, pause, table");
}finally{await browser.close();}
