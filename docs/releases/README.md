# 版本与验证

[文档导航](../README.md) · [所有发布](https://github.com/lust0yixiong/OneEarth/releases) · [所有标签](https://github.com/lust0yixiong/OneEarth/tags)

## v0.4.1-rc.2 预发布

这是 OneEarth 0.4.1 的第二个预发布版。试用时请选择 `v0.4.1-rc.2`。RC1 仍可单独获取，GitHub 的 Latest 仍指向正式版 `v0.4.1`。

- 从通用目录选择资料时，评估和保存清单以实际选中的资料为准。指定研究任务后才按任务要求核对缺项。
- 自由提问时，季度、相近主题和旧摘要不再单独决定研究任务。明确选题和同题续问仍可使用案例资料。遇到范围不明的改写，可直接选择案例或输入题号。
- 查询多地或排除长江口时，不再用单地点的 Landsat 库存回答。星座观测续筛保留原批次范围，并标明无法执行的条件。
- 首页的相对年份按查询时钟计算，资料年份用于核对覆盖。通用日期和位置只表达检索条件，逐时降水读数由对应结果提供。

本次没有扩大数据覆盖。验证包括离线浏览器和受控的合成输入检查，未实调产品模型，真机体验仍待验证。

## v0.4.1-rc.1 预发布

这是 OneEarth 工作台的预发布版。按版本号排序，`0.4.1-rc.1` 低于已发布的正式版 `0.4.1`。如需试用，请明确选择标签 `v0.4.1-rc.1`。GitHub 的 Latest 仍指向正式版 `v0.4.1`。

- 桌面地图延伸至窗口底部，输入框居中。逐时降水图例显示当前时段，范围操作并入统计。
- 手机进入工作台时默认收起时间等操作区，待确认问题仍会展开。单栏画布保留一个返回入口，横屏可以查看图表、滚动表格和勾选行。
- 在页头查看会话资料，在回答下方核对该条回答的来源与依据。打开画布后再返回，可继续查看已选时刻和数据行。
- 格内资料可按空间关联范围和科学主题筛选。单格关联记录不能证明数据集的完整跨格覆盖。
- 区分打开画布、返回对话、放大、恢复、固定和定位图标。键盘操作时间轴时，焦点环跟随滑块圆点。

浏览器验证覆盖 Chromium 和 WebKit 的桌面与短屏模拟视口。真机触控及系统辅助功能仍待验证。

## v0.4.1

[正式发布](https://github.com/lust0yixiong/OneEarth/releases/tag/v0.4.1) · [固定源码](https://github.com/lust0yixiong/OneEarth/tree/v0.4.1) · [发布 PR #32 与验收](https://github.com/lust0yixiong/OneEarth/pull/32) · [该 PR 的 Core CI](https://github.com/lust0yixiong/OneEarth/actions/runs/49108696897) · [相对 v0.4.0 的差异](https://github.com/lust0yixiong/OneEarth/compare/v0.4.0...v0.4.1)

2026-12-13 发布。首页与空白对话共用推荐问题，读取失败可重试。提问时可引用时空范围、停止回答并继续发送。可选的账号功能增加一次性邀请、私有工作区、换设备登录和备用码。

正式标签下的[包版本](https://github.com/lust0yixiong/OneEarth/blob/v0.4.1/package.json)和[锁文件](https://github.com/lust0yixiong/OneEarth/blob/v0.4.1/package-lock.json)均为 `0.4.1`。以下两行依次是标签对应的提交和源码树。

```text
76efa31286c2a48fae8aa56d3c0cbacc0476ed99
91689854f00950104b6d21d2f4b4aa1c2b37434f
```

核对固定版本可运行 `git rev-parse 'v0.4.1^{commit}' 'v0.4.1^{tree}'`。`main` 用于集成，发布分支的末次提交可能早于合并提交。运行中的实例请另核对工作台版本、构建和部署记录。

## 试用边界

账号与邀请默认关闭。本次发布不开放注册或发码。启用后的邀请流程使用隔离环境和合成账号验证。历史入口显示最近 50 条完成记录，验证覆盖同一账号换设备后继续回答普通待答问题。

任意在途任务迁移、绘制授权继承、生产用量配额和真实并发容量均未验证。发布回归也不能替代对具体研究结论的复核。维护者另见[账号与工作区](../部署与恢复.md#账号与工作区)。

## 旧版本

| 版本 | 变更或记录 |
| --- | --- |
| [v0.4.0](https://github.com/lust0yixiong/OneEarth/releases/tag/v0.4.0) | 研究工作台、球体交互、论文目录与本地投影同步状态。[发布 PR #31](https://github.com/lust0yixiong/OneEarth/pull/31) |
| [v0.3.7](https://github.com/lust0yixiong/OneEarth/releases/tag/v0.3.7) · [v0.3.6](https://github.com/lust0yixiong/OneEarth/releases/tag/v0.3.6) · [v0.3.5](https://github.com/lust0yixiong/OneEarth/releases/tag/v0.3.5) · [v0.3.4](https://github.com/lust0yixiong/OneEarth/releases/tag/v0.3.4) | 网格与缩放性能、刷新和资料预览 |
| [v0.3.3](v0.3.3.md) · [v0.3.2](v0.3.2.md) | 历史发布说明与[切换记录](../../evidence/README.md)。[v0.3.2 正式发布](https://github.com/lust0yixiong/OneEarth/releases/tag/v0.3.2)后有三次工作台更新，见 [1](https://github.com/lust0yixiong/OneEarth/releases/tag/v0.3.2+workbench.1)、[2](https://github.com/lust0yixiong/OneEarth/releases/tag/v0.3.2+workbench.2)、[3](https://github.com/lust0yixiong/OneEarth/releases/tag/v0.3.2+workbench.3) |
| [v0.3.1](https://github.com/lust0yixiong/OneEarth/releases/tag/v0.3.1) · [v0.3.0](https://github.com/lust0yixiong/OneEarth/releases/tag/v0.3.0) | [当时的隔离验收与模型设置](../../evidence/product/ACCEPTANCE.md#v031-候选的隔离验收) |
| v0.2.0 候选及更早 | [候选与历史验收](../../evidence/product/ACCEPTANCE.md#按功能查看历史验收) · [v0.1.0 基线](../../evidence/ACCEPTANCE.md) |
