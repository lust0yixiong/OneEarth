# OneEarth

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/brand/OneEarth-lockup-dark-transparent@1x.png">
  <img alt="OneEarth" width="224" src="public/brand/OneEarth-lockup-light-transparent@1x.png">
</picture>

让地球成为一个整体，可被理解，可被计算。

OneEarth 用于提出研究问题、核对数据和文献依据，以及在球体上查看数据的空间范围与时相。

## 当前工作台

本源码版本为 **0.4.0**，Mac mini 使用 5474 提供本机及获准局域网访问。可在工作台的「关于」和「设置」核对运行版本。[正式发布记录](https://github.com/lust0yixiong/OneEarth/releases/latest)

在设置中先选执行器，再选该执行器支持的模型。模型下拉框显示服务名称和可用状态，运行时自动匹配适配器。本源码的新轮默认由 OneEarth 内置执行器通过 V12 适配器调用 DeepSeek Flash。运行时按来源和条目 ID 核算目录批次与去重数。模型可选择已核条目，运行时将条目自身的名称、入口和目录版本填入答复。科研交接可单独给出第一步、所需来源、交付物和继续条件，由应用核对并就近展示来源。模型可随答复记下研究目标、约束、已有判断与待核问题，供同一分支追问或总结时参考。正文支持含公式和分段的 Markdown。等待期间，对话中显示已受理、等待模型或整理答复等已发生的阶段。已受理的轮次沿原适配器续接。Codex 与 Claude Code 由部署配置启用。用户可在 Chat 中发起资料发现，并回看已有查找记录。[0.3.0 执行器设置验收](evidence/product/ACCEPTANCE.md#v030-执行器与模型设置) · [运行时接口](docs/运行时与执行器-接口.md)

[![OneEarth 主架构图，点击查看大图](docs/diagrams/oneearth-public-architecture.png)](docs/diagrams/oneearth-public-architecture.png)

主图的实线展示正式 5474 的统一执行器链路，虚线标出预留接入。运行时 API 登记 Chat 原轮，执行器提案与界面明确动作进入同一操作受理。Worker 按租约推进已受理操作，实际回执随原操作持久化，Worker 可从检查点经原适配层续接原执行器。正式在运版本和验收见发布记录。[主图连线说明](docs/架构与接口现状.md#主图连线说明) · [规划图及其他版本](docs/diagrams/README.md)

0.3.2 收紧原生执行与模型出站权限，修复未知请求的有界恢复及入口资源限制。科研复检当前暂停，本版安全与运行验证不代表科研回答质量通过。[0.3.2 发布说明](docs/releases/v0.3.2.md)

## 从这里开始

| 读者需要 | 入口 |
| --- | --- |
| 本机部署与恢复 | [部署与恢复手册](docs/部署与恢复.md) |
| 当前服务职责、接口和未实现的约束 | [架构与接口现状](docs/架构与接口现状.md) |
| 首屏、对话、地球与操作画布 | [七类组件与四态](docs/组件四态与工作台.md) · [工作台联调与兼容](docs/工作台研究界面-联调.md) |
| 工作台提交、SSE 事件、断流与错误示例 | [工作台 AG-UI 契约](docs/工作台-AG-UI.md) |
| 覆盖修订、网格查询及图层分块 | [时空数据服务契约](docs/时空数据服务-接口.md) |
| 前台、研究 worker 与执行器的内部交接 | [运行时与执行器契约](docs/运行时与执行器-接口.md) |
| 运行时、发现与工具调用的请求和回执 | [发现服务 A2A 契约](docs/发现服务-A2A.md) |
| 开始开发、送审文档或准备发布 | [开发协作规范](CONTRIBUTING.md) |
| 查验版本、对照实测或了解测试边界 | [产品验收记录](evidence/product/ACCEPTANCE.md) |

## Mac mini 部署

开发和复跑使用独立目录、独立数据库与对象存储，以及空闲端口。完整的输入清单、构建、种子导入和启动命令见[首次隔离部署](docs/部署与恢复.md#首次隔离部署)。

### Mac mini 常驻入口

常驻应用和存储由 `launchd` 管理。发布目录、启动与切换边界见[常驻运行与发布](docs/部署与恢复.md#常驻运行与发布)。

## 服务与数据

同源入口在工作台后端直接处理运行时业务路由。发现服务规划找取资料，运行时经适配层执行获准的公开 Search、Fetch，时空服务负责覆盖范围和已发布图层。[现行接口索引](docs/架构与接口现状.md#现行接口索引)

## 工程基线

[目标与架构](docs/spec/01-目标与架构.md)、[两阶段工程交付](docs/spec/02-工程交付.md)和[验收口径](docs/spec/03-验收与证据.md)保存重构目标与验收基线。[品牌素材说明](public/brand/README.md)
