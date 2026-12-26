# OneEarth V2.1 设计规范与验收基线

2026 年 12 月 26 日冻结 · `2.1.0` · 桌面设计系统正式基线（`status: "frozen"`）

V2.1 取代 V2.0，作为设计、开发与验收的唯一现行依据。后续变更需另行定版。[冻结范围与已知问题](../FREEZE.md)

本设计系统是 OneEarth 桌面与窄屏工作台的**唯一现行规范与实现**（V2.0 退役，不再保留旧版 API 兼容代理或拆页入口）。保留 14 项通用组件、7+1 研究对象与 3 项核心变体（`GeoView · Callout`、`05A.3 ResourceList · by-question`、`05A.2 DataTable · comparison-geo`），完整集成活的数据地球（唯一全量 EarthNano 快照）、446 份海纳数据枢纽本地实体数据、32 个论文关联专题、78 个评测样例与 5 个研究任务。设计、开发与验收共同使用[设计手册](index.html)与[工作台](app.html)，发布版本唯一维护源为根目录 [version.json](../version.json)。

## 设计系统构成与无版本号路径约定

全部现行实现按职责存放于无版本号目录（`core/`、`dataearth/`、`kit/`），版本号仅在 `version.json` 中唯一维护并同步校验至清单与手册：

| 范围 | 依据 |
| --- | --- |
| 颜色、字号、间距与动效 | [角色变量](kit/role-tokens.json)、[样式](kit/role-tokens.css)及手册第 03 章。完整包含基础视觉令牌及 `--oe-gold-border`、`--oe-bar-fill`、`--oe-ramp-heat`、`--oe-radius-modal: 18px`、`--oe-blur-md: 16px`、`--oe-landing-hero-gap: 37px`。 |
| 图标与触控热区 | [图标库](kit/icons.json)（88 枚，线宽 `1.7`）及第 04 章。桌面紧凑行图标 `28×28`、桌面紧凑控件 `32×32`、常规/地图工具 `40×40`；`≤ 780 px` 窄屏所有独立交互控件满足 `≥ 44×44 CSS px`（对应 WCAG 2.5.5 增强标准；WCAG 2.5.8 最低基准为 `24×24` 且明确豁免正文行内文本链接，本规范对正文段落内行内引用文字显式保留正常行高例外）。 |
| 通用组件 | [design-system.json](design-system.json)、[components.json](kit/components.json) 与第 05 章。顶层目录固定为 **14 项通用组件**（基础 4 项、浮层 4 项、研究交互 5 项与 `C08 GeoView` 视图 1 项）；`kit/components.json` 按 CSS 选择器细分为 **18 条实现索引**（含 `GeoView` 拆分的 `.oe-legend`/`.oe-geo-tools` 与归入 05A 研究对象的 `.oe-chart-card`/`.oe-plot-frame`/`.oe-table`，详见 `catalogMapping`，并非 18 项顶层组件）。`C08 GeoView` 含 `GeoView · Callout`（首屏 `#goldCallout`）、全高舞台与 `48×208 px` 工具条契约；`Dialog` 统一为 `440 px / 18 px 圆角 / 24 px 内边距 / 0 px 顶部分割线`。 |
| 研究对象 | 第 05A 章、[research.json](kit/research.json)（与 [research/catalog.js](research/catalog.js) 同源无重复键）及 [research-shell.css](kit/research-shell.css)。保持 7+1 结构不变；`05A.2 DataTable` 含 `comparison-geo`（双端联动对照）变体，`05A.3 ResourceList` 含 `by-question`（按科研问题浏览）变体；全站共用唯一 05A 公共壳层、`#tools.oe-geo-tools` 工具条、Light DOM `#resources` 与 `#grid-card` 浮卡。 |
| 页面与输入 | 第 06、07 章与 [1414 展开态](app.html?task=1414&composer=expanded)。[纯输入](app.html?task=audit)底座 `520 × 50 px`，摘要行 `39 px`，展开上限 `640 px`与首屏标题到输入框真实可见留白 `37 px`；数据地球研究态复用输入框上方托盘承载时间（发布年）、空间与范围、框选与引用，单行占位文案 `≤ 14` 字。 |

## 核心交互决策与合规护栏

1. **D1 · 首屏随图研究问题标签、轻量共用弧线与实时输入反馈（`GeoView · Callout`）**：首屏底层绘制轻量青绿共用 DOI 背景弧线（悬停提示、点击进双端对照），前景叠绘金色多资料专题网络与 `#goldCallout`（约 7.5 秒/题自动轮换，无需移动鼠标），8 方向避让确保不遮挡 `#desk` 与顶栏且绝不抢夺焦点；首屏输入时 `#goldCallout` 让位并由同一全量引擎提供实时命中建议与网格高亮（与提交结果同源），清空输入后恢复；`prefers-reduced-motion: reduce` 下保持静态单题可见。
2. **D2 · 首屏 37 px 真实留白、全高地球与引擎无关边界**：桌面 `1440×900` 实测标题底缘到输入框顶缘可见留白 `37 px`；桌面与移动端（`≤ 780 px`）GeoView 舞台均全高延伸至底；底球 `core/home-engine.js` 对外提供纯地球渲染与引擎无关原语（`project / unproject / screenPoint / setHeatLayer / flyTo / setZoom / setDataEarthHooks`）。
3. **D3 · 唯一全量离线快照与数据就绪门控**：内置独立版本化 EarthNano 全量快照（[earthnano-snapshot.meta.json](dataearth/earthnano-snapshot.meta.json)：**65,679 DOI / 21,726 关联 / 2,477 个中心网格**，逐格 DOI 去重数与地图统计差异为 `0`），脱离外部原型 HTML 依赖。所有深链与交互统一经由数据就绪生命周期门控，明确区分 **加载中**、**加载失败** 与 **真实零命中** 三态，不依赖固定延时。
4. **D4 · 入口范围保护、多变量检索与工作台连续性**：双端联动（`comparison-geo`）默认保留入口范围，同格两点聚合为单点，支持显式扩展至全库并返回；外包框示意（琥珀虚线）与目录登记范围（青蓝点划线）显式区分；时间轴标注数据集 DOI 发布年（`2000–2026`）；并列变量组合检索（如“杭州 气温 降水”）按受控变量并列列出两份资料及各自登记年份（不自动算交集）；数据地球支持同标签刷新恢复实际研究任务、筛选、勾选、引用、画布返回路径与绑定草稿，并在精准命中已收录评测样例（如“跨境干旱”）时提供显式任务切换入口（仅正文提及数据名时降级为低优先级“使用该数据的研究示例”）；提交清空后同步禁用发送钮并拦截空回车，杜绝空提交。
5. **D5 · 05A 统一容器与纯净文案**：全站研究对象卡片、海纳数据枢纽（446 份本地实体存储）与 32 专题统一采用单 48 px 顶栏，正文不重复堆砌头部动作；界面严禁暴露原始 UUID、算法公式及内部评审术语。

## 桌面工作台基础规则

- 点击输入框进入编辑，点击上方摘要展开上下文。空间任务默认对话占 44%。视口宽度达到 1100 px 时，研究对话、含表格的对话、数据地球侧边画布的初始比例上限分别为 48%、49%、50%。手动调节优先，范围为 32% 至 62%。无空间任务正文居中（最宽 740 px）；宽度不超过 780 px 时切换为单视图。
- 工作台采用字号 / 行高（CSS px）。对话正文与原文引文 15/24，科研问题与资料标题 16/25，资料表格和变量 14/22，论文标题 20/28，引用出处与辅助信息 13/20。
- 预览定位单条资料；框选筛选点位；勾选确定操作对象，带入追问才添加引用；研究集按任务隔离保存。
- 独立离线单文件版与目录版 `app.html` 保持一致：无参数打开直接进入首屏「活的数据地球」，评测样例通过 `?task=1414` 等显式参数或界面入口打开。

### 工作台输入与操作区

上方只显示当前任务可用的操作。没有时间、空间、指标、引用、选中项或待确认内容等可操作项时，整条操作区隐藏，摘要、箭头、底板均不占位。去掉最后一项后恢复纯输入。

| 状态 | 桌面表现 | 试用 |
| --- | --- | --- |
| 纯输入 | 宽度上限 520 px，单行高 50 px，输入文字 15/23 px | [资料清点](app.html?task=audit)，勾选再取消最后一项 |
| 收起 | 有可用条件时，摘要行高 39 px，总高 89 px | [跨境干旱](app.html?task=1414&composer=compact) |
| 展开 | 一次一组，宽度上限 640 px，底边固定 | [时间与空间](app.html?de=mangkhut)，点击发布年 |
| 编辑 | 聚焦后文字向上增高，宽度随操作区状态确定 | 输入多行，按 Esc 退出，重新聚焦保留草稿 |

可用空间不足时按两侧状态控件之间的余量收窄。宽度不超过 780 px 时操作区收展同宽，输入文字 16/24 px。手机端正文 16/25 px，原文 14/22 px，论文标题 18/25 px。

桌面对话延伸至窗口底部，Composer 悬浮在内容上方。操作区收展不改变正文位置，末尾保留足够的滚动距离。两侧状态控件与输入框底边对齐，分别向上增高。

## 复核路径

| 场景 | 入口 | 判定标准 |
| --- | --- | --- |
| 首屏数据地球 | [app.html](app.html) | 桌面可见留白 37 px；无人操作显示 `#goldCallout` 并自动轮换；输入 `ERA5` 显示同源 707 命中实时建议与地图高亮，清空恢复。 |
| 论文关联与样例冷启 | [app.html?view=questions](app.html?view=questions) | 首次打开即显示 `论文关联 · 32` 与 32 项列表；`?view=cases` 首次打开显示 78 项且左签同步标 `论文关联 · 32`。 |
| 全量格点与深链就绪 | [app.html?cell=823cd7fffffffff](app.html?cell=823cd7fffffffff) / [app.html?de=era5](app.html?de=era5) | 区分加载中/失败/零命中；`823cd7fffffffff` 显示 24 个 DOI（24 条关联）；`?de=era5` 首开即含 223 篇与双端对照（935、911）。 |
| 台风“山竹”多资料组合 | [app.html?de=mangkhut](app.html?de=mangkhut) | 5 条检索 → 金色专题（2 份）→ 整格（32 条）保留返回检索；卡片画布 22 条，左下依据 32 条；刷新恢复草稿。 |
| ERA5 Alaska 入口范围保护 | [app.html?de=alaska](app.html?de=alaska) | 检索命中 16 条关联（13 篇论文、10 个可定位 DOI），其中 ERA5 单层逐小时数据由 7 篇论文跨 5 格共用；进入双端对照严格限定在该 7 篇入口子集内（不越界 935），支持一键扩展至全库 223 篇并返回。 |
| 冰岛同格共用 DOI | [app.html?de=iceland](app.html?de=iceland) | 网格 `820777fffffffff` 进入共用 DOI 对照仅呈现同格 2 条（单点聚合），可扩展至全库 38 条并返回。 |
| Florence 按科研问题归组 | [app.html?de=florence](app.html?de=florence) | `64` 与 `19193` 在默认/按年份/按领域均同组聚合，仅 `flat_date` 展开；跨页显示“续”标记（`.rl-cont`）。 |
| 中文核对与组合检索 | [app.html?de=rikubetsu](app.html?de=rikubetsu) | `陆别站` 等 5 词均命中 `4205`；`北海道` 与 `8553` 解耦；`ERA5 火星` 诚实返回 0 条；`杭州 气温 降水` 列出两份海纳资料及登记年份。 |
| 海纳数据枢纽与 32 专题 | [app.html?q=%E6%B5%B7%E7%BA%B3%E6%95%B0%E6%8D%AE%E6%9E%A2%E7%BA%BD](app.html?q=%E6%B5%B7%E7%BA%B3%E6%95%B0%E6%8D%AE%E6%9E%A2%E7%BA%BD) | 呈现 446 份海纳本地实体存储；32 个 `?study=` 专题在 Light DOM `#resources` 渲染并支持原位多轮追问。 |
| 78 评测样例 | [app.html?task=1414](app.html?task=1414) | 与数据地球互切零状态泄漏；DataEarth 内输“跨境干旱”给出切换入口；`390×844` 独立控件全量 `≥ 44×44 px`。 |

## 手册入口与历史样例

- 当前地图交互见[数据地球](app.html?de=mangkhut)。使用输入框上方托盘控制研究条件，在「＋」菜单框选，右侧五个视图按钮调整地图。旧版 map.html 和 kit/map-options.json 仅记录模拟地图选项，不参与现行交互验收。
- [第 05A 章](index.html#05A)与[第 09 章](index.html#09)通过 [来源组合清单](kit/evidence-canvas.json) 进入同一工作台。降水示例使用 task=rain 与 open=sources，mode 选择 list、dataset、detail 或 method，tab 选择 paper 或 web，receipt=zero 展示网页零命中。只在首次打开该示例时应用指定状态。
- 窄屏显示来源时「依据」必须选中。资料列表、核对、文献和回执内容与桌面一致，关闭返回对话。短横屏优先保留可滚动内容，输入草稿仍在原位置保存。

## 版本、存储与校验

正式版独立保存研究集与会话，首次打开从初始状态开始。V2.0 与候选版的浏览器记录未清除，也不自动导入。正式版使用存储前缀 `oneearth/v2.1/`，同标签刷新恢复使用 `oneearth:v2.1:resume:`。全部文件以根目录 [version.json](../version.json)、[design-system.json](design-system.json) 与 [SHA256SUMS](SHA256SUMS) 核对。
