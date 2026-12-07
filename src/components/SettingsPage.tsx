import { useMemo, useState } from "react";
import { ArrowLeft, Database, Globe } from "lucide-react";
import { useWorkspace } from "../domain/store";
import { useWindTheme } from "../domain/wind-theme";
import { assets } from "../domain/datasets";
import { products } from "../domain/product-distribution";
import { useCatalogRevision } from "./use-catalog-revision";
import {DeepSeekToolsSettings} from "./DeepSeekToolsSettings";
import {RuntimeExecutorSettings} from "./RuntimeExecutorSettings";
import {ChatHomeSettings} from "./ChatHomeSettings";
import {useDataAccessNavigation} from "./use-data-access-navigation";
import {version} from "../../package.json";

export function SettingsPage({onBack,resetLayout}:{onBack:()=>void;resetLayout:()=>void}) {
  const { state,patch } = useWorkspace();
  const [dataAccessNavigation,setDataAccessNavigation] = useDataAccessNavigation();
  const revision=useCatalogRevision();
  const productCount=useMemo(()=>products(assets).size,[revision]);
  const paperFeed=state.paperFeed;
  const [windTheme,setWindTheme] = useWindTheme();
  const [notice,setNotice] = useState("");
  return <main className="settings-page" aria-labelledby="settings-heading">
    <header><img src="/brand/OneEarth-lockup-light-transparent@1x.png" alt="OneEarth"/>
      <button onClick={onBack}><ArrowLeft size={16}/>返回工作区</button></header>
    <div className="settings-content">
      <h1 id="settings-heading">设置</h1>
      <p className="settings-version">OneEarth v{version}</p>
      <ChatHomeSettings/>
      <RuntimeExecutorSettings/>
      <DeepSeekToolsSettings/>
      <section><h2><Globe size={19}/>地球与工作区</h2>
        <label>在主导航显示「数据触达」<input type="checkbox" checked={dataAccessNavigation}
          aria-describedby="data-access-navigation-help" onChange={e=>setDataAccessNavigation(e.target.checked)}/></label>
        <small id="data-access-navigation-help">此设置仅控制当前浏览器中的主导航入口。已打开的数据触达页面和直接链接仍可使用。</small>
        <label>当前网格体系<select value={state.gridSystem} onChange={e=>patch({gridSystem:e.target.value as "h3"|"s2",selection:null})}>
          <option value="h3">H3</option><option value="s2">S2</option></select></label>
        <label>显示网格线<input type="checkbox" checked={state.mesh} onChange={e=>patch({mesh:e.target.checked})}/></label>
        <label>全球风场底图<select value={windTheme} onChange={e=>setWindTheme(e.target.value==="dark"?"dark":"light")}><option value="light">浅色</option><option value="dark">深色</option></select></label>
        <div className="settings-row"><span>对话窗口布局</span><button onClick={()=>{resetLayout();setNotice("已恢复对话窗口的默认大小和位置。");}}>恢复默认布局</button></div>
      </section>
      <section aria-labelledby="catalog-settings-heading"><h2 id="catalog-settings-heading"><Database size={19}/>数据目录与分布</h2>
        <dl className="settings-catalog-stats">
          <div><dt>浏览器已载入产品</dt><dd>{productCount.toLocaleString()}<span>种</span></dd></div>
          <div><dt>文献资料已发布</dt><dd>{paperFeed && (!paperFeed.error || paperFeed.revision || paperFeed.updatedAt)
            ? <>{paperFeed.total.toLocaleString()}<span>个数据集</span></> : "—"}</dd></div>
        </dl>
        <small>文献资料总数来自发布目录，打开线索或资料时按需读取。</small>
        {paperFeed?.revision && <small title={paperFeed.revision}>目录版本 {paperFeed.revision.slice(0,12)}</small>}
        {paperFeed?.updatedAt && <small>最近发布 {new Date(paperFeed.updatedAt).toLocaleString()}</small>}
        {paperFeed?.error && <small role="status">{paperFeed.error}{paperFeed.revision?" · 已保留上次读取的版本":""}</small>}
        {state.hainaFeed && <small>海纳地学专区接口：{state.hainaFeed.total.toLocaleString()} 条；最近同步 {state.hainaFeed.synced?new Date(state.hainaFeed.synced).toLocaleString():"尚未完成"}。</small>}
        {state.hainaFeed?.warning && <small role="status">{state.hainaFeed.warning}</small>}
        <p className="settings-distribution-note">网格分布以绿色深浅表示格内可定位数据集数；热力图和等值线使用同一份网格计数。全球覆盖与目录外包框等元数据范围另行关联，不计入格内精确数量。</p>
        <small>三体星座的蓝色轮廓表示已上报观测的实际足迹。</small>
      </section>
      <p role="status" className="settings-status">{notice}</p>
    </div>
  </main>;
}
