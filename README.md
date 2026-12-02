# OneEarth

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/brand/OneEarth-lockup-dark-transparent@1x.png">
  <img alt="OneEarth" width="224" src="public/brand/OneEarth-lockup-light-transparent@1x.png">
</picture>

让地球成为一个整体，可被理解，可被计算。

OneEarth 用于提出研究问题、核对数据和文献依据，以及在球体上查看数据的空间范围与时相。

## 当前工作台

Mac mini 常驻 5474 运行 **v0.2.0-rc.15**（部署提交 `2665993`），设置页显示实际运行版本。工作台支持本机与获准的局域网访问。案例页提供四张使用统一球体缩略图尺寸的可视化卡片，科学问题案例区保持空白。[架构与访问范围](docs/架构与接口现状.md) · [rc.14 正式验收](evidence/product/ACCEPTANCE.md#mac-mini-统一执行器正式发布) · [GitHub 预发行 rc.15](https://github.com/lust0yixiong/OneEarth/releases/tag/v0.2.0-rc.15)

工作台与运行时 API 共用同源入口。Chat 以 AG-UI 1.0 提交运行并接收 SSE，断流后按原运行编号读取状态和归档。普通新轮由运行时受理，默认通过 Flash v4 适配器使用 DeepSeek Flash。运行时冻结原授权和范围，worker 按租约推进，原操作回执回到原执行器后继续。设置中可选的执行组合及推理摘要能力由当前部署登记。研究 worker 支持多实例，从同一队列按租约领取。用户可在 Chat 中发起资料发现，已有查找记录仍可回看。[浏览器接口](docs/工作台-AG-UI.md) · [现行进程拓扑](docs/架构与接口现状.md#现行进程拓扑)

[![OneEarth 主架构图，点击查看大图](docs/diagrams/oneearth-public-architecture.png)](docs/diagrams/oneearth-public-architecture.png)

主图的实线展示正式 5474 的统一执行器链路，虚线标出预留接入。运行时 API 登记 Chat 原轮，执行器提案与界面明确动作进入同一操作受理。Worker 按租约推进已受理操作，实际回执随原操作持久化，Worker 可从检查点经原适配层续接原执行器。正式在运版本和验收见发布记录。[主图连线说明](docs/架构与接口现状.md#主图连线说明) · [规划图及其他版本](docs/diagrams/README.md)

## 从这里开始

| 读者需要 | 入口 |
| --- | --- |
| 本机部署、独立复跑、备份或恢复 | [部署与恢复手册](docs/部署与恢复.md) |
| 当前服务职责、接口和未实现的约束 | [架构与接口现状](docs/架构与接口现状.md) |
| 工作台提交、SSE 事件、断流与错误示例 | [工作台 AG-UI 契约](docs/工作台-AG-UI.md) |
| 覆盖修订、网格查询及图层分块 | [时空数据服务契约](docs/时空数据服务-接口.md) |
| 前台、研究 worker 与执行器的内部交接 | [运行时与执行器契约](docs/运行时与执行器-接口.md) |
| 运行时、发现与工具调用的请求、回执和兼容规则 | [发现服务 A2A 契约](docs/发现服务-A2A.md) |
| 开始开发、送审文档或准备发布 | [开发协作规范](CONTRIBUTING.md) |
| 查验版本、对照实测或了解测试边界 | [产品验收记录](evidence/product/ACCEPTANCE.md) |

## Mac mini 部署

开发和复跑使用独立目录、独立数据库与对象存储，以及空闲端口。完整的输入清单、构建、种子导入和启动命令见[首次隔离部署](docs/部署与恢复.md#首次隔离部署)。

### Mac mini 常驻入口

常驻应用和存储由 `launchd` 管理。发布目录、启动与切换边界见[常驻运行与发布](docs/部署与恢复.md#常驻运行与发布)。

## 服务与数据

同源入口在工作台后端直接处理运行时业务路由。发现服务规划找取资料，运行时经适配层执行获准的公开 Search、Fetch，时空服务负责覆盖范围和已发布图层。[现行接口索引](docs/架构与接口现状.md#现行接口索引)

## 备份和恢复

产品备份保存三个产品库与图层对象。应用状态和获准原件另行保存。复跑使用独立存储及 5574–5576 三个应用端口。[备份、恢复与兼容迁移](docs/部署与恢复.md#备份和恢复)

## 目标与历史

[目标与架构](docs/spec/01-目标与架构.md)、[两阶段工程交付](docs/spec/02-工程交付.md)和[验收口径](docs/spec/03-验收与证据.md)保存重构目标与验收基线。历史开发版本为 `v0.1.0`，存储与恢复基线为 `v0.2.0-dev.1`。[历史验收记录](evidence/ACCEPTANCE.md) · [品牌素材说明](public/brand/README.md)
