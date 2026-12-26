# OneEarth V2.1 桌面设计系统正式基线

2026 年 12 月 26 日冻结 · `2.1.0` · `frozen`

V2.1 是唯一现行设计基线，适用于工作台、数据地球、研究对象、交互与视觉规范。V2.0 已废弃，原件保留供追溯。详见[冻结记录](FREEZE.md)及[版本索引](../README.md)。快照只用于内部设计与研究评审。

- [设计手册](preview/index.html)：覆盖 14 项通用组件、7+1 研究对象、3 项变体（`GeoView · Callout`、`05A.3 ResourceList · by-question`、`05A.2 DataTable · comparison-geo`）、78 个评测样例、32 个论文关联与 5 个研究任务。
- [工作台](preview/app.html)：默认进入「活的数据地球」首屏（37 px 可见留白、随图金色研究问题标签、同源输入实时预览），内置独立全量 EarthNano 快照（65,679 DOI / 21,726 关联 / 2,477 中心格逐格零误差）与 446 份海纳本地实体数据。
- [独立离线版](OneEarth-V2.1.html)：由目录内独立数据资产构建（无外部原型 HTML 依赖），双击无参数默认直接打开首屏数据地球；评测样例可通过界面切换或 `?task=1414` 等显式参数打开。
- [设计规范与验收标准](preview/BASELINE.md)、[唯一版本源](version.json)、[设计系统清单](preview/design-system.json)、[独立快照元数据](preview/dataearth/earthnano-snapshot.meta.json)。

[本轮修改、8 个来源示例与验证范围](本轮修改与验证.md)

## 试用当前设计

- [地图与数据](preview/index.html#08) 首个试用入口进入[台风山竹](preview/app.html?de=mangkhut)。窄屏选择「地球」查看研究区，旧版模拟地图仅供对照。
- [来源与科研输出](preview/index.html#09) 提供 8 种可点击示例。直接打开[关联资料](preview/app.html?task=rain&open=sources&mode=list)、[数据集](preview/app.html?task=rain&open=sources&mode=dataset)或[计算说明](preview/app.html?task=rain&open=sources&mode=method)。目录和单文件支持同样的查询参数。
- [组件接入说明](preview/组件接入说明.md) 区分现行接入方式与历史参考。以 version.json 为发布版本源，独立认证与生产验收范围见冻结记录。

## 离线构建

```sh
# 从本目录内置独立 EarthNano 全量快照构建单文件离线版（指定输出路径，保留冻结原件）
python3 standalone.py --out /tmp/OneEarth-V2.1-check.html

# 如需替换其他独立快照目录：
python3 standalone.py --snapshot-dir /path/to/dataearth --out /path/to/output.html
```

## 完整性与自动化门禁

```sh
# 校验和复核
shasum -a 256 -c BASELINE.sha256
(cd preview && shasum -a 256 -c SHA256SUMS)

# 本机需要 Node、jsdom、cheerio、Chrome，来源画布端到端测试还需要 playwright
node verify.cjs
node verify-manual.cjs
node verify-source-views.cjs
node verify-layout.cjs
node verify-icons.cjs && node verify-icons.cjs --single
node verify-composer.cjs && node verify-composer.cjs --single
node verify-consistency.cjs && node verify-consistency.cjs --single
node verify-dom.cjs && node verify-dom.cjs --single
node verify-research.cjs && node verify-research.cjs --single
node verify-dataearth.cjs && node verify-dataearth.cjs --single
node verify-design-system.cjs && node verify-design-system.cjs --single
```
