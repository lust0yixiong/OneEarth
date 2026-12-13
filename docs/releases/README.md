# 版本与验证

[文档导航](../README.md) · [所有发布](https://github.com/lust0yixiong/OneEarth/releases) · [所有标签](https://github.com/lust0yixiong/OneEarth/tags)

## v0.4.1

[正式发布](https://github.com/lust0yixiong/OneEarth/releases/tag/v0.4.1) · [固定源码](https://github.com/lust0yixiong/OneEarth/tree/v0.4.1) · [发布 PR #32 与验收](https://github.com/lust0yixiong/OneEarth/pull/32) · [该 PR 的 Core CI](https://github.com/lust0yixiong/OneEarth/actions/runs/49108696897) · [相对 v0.4.0 的差异](https://github.com/lust0yixiong/OneEarth/compare/v0.4.0...v0.4.1)

2026-12-13 发布。首页与空白对话共用推荐问题，读取失败可重试。提问时可引用时空范围、停止回答并继续发送。可选的账号功能增加一次性邀请、私有工作区、换设备登录和备用码。

[包版本](../../package.json)和[锁文件](../../package-lock.json)均为 `0.4.1`。以下两行依次是标签对应的提交和源码树。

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
