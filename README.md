# OneEarth

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/brand/OneEarth-lockup-dark-transparent@1x.png">
  <img alt="OneEarth" width="224" src="public/brand/OneEarth-lockup-light-transparent@1x.png">
</picture>

OneEarth 是地球科学研究工作台。你可以围绕一个地点和时段提问，查找数据与文献，在三维地球上查看已发布的图层，再带着来源继续追问。

**[v0.4.1 已发布](https://github.com/lust0yixiong/OneEarth/releases/tag/v0.4.1)** · **[设计体系 V1.6](docs/design-system/OneEarth-Design-System-1.6/)** · [文档导航](docs/README.md) · [版本与验证](docs/releases/README.md) · [参与开发](CONTRIBUTING.md)

浏览设计规范和交互示例时，请下载并解压仓库，在设计体系目录中打开 `index.html`。GitHub 文件页只展示源码，离线示例使用合成数据。

## 第一次提问

已有访问权限时，打开部署方提供的工作台，在「关于」或「设置」核对版本。

1. 在首页打开「更多研究问题」，选一题填入输入框，或直接输入「这个区域有哪些月降水数据？请列出覆盖年份和来源。」
2. 在输入框选择时间和位置，把范围加入引用。浏览其他时段或位置时，已添加的引用保持不变。核对后发送。
3. 从答复打开来源，核对数据集、时间和空间覆盖。若部署提供相应图层，可在地球上查看。也可以停止回答、调整问题后再发送。

可用模型、资料和图层取决于部署授权。目录中有记录时，原始数据仍可能需要单独申请。研究判断请回到原文或原始数据核实。

## 访问与试用

账号和邀请功能默认关闭，沿用部署方已有的访问方式。**本次发布不开放注册，也不发放邀请码。** 获准启用账号的实例支持私有工作区、切换账号和换设备登录。[试用验证范围](docs/releases/README.md#试用边界)

## 从源码开始

只检查源码和构建时，使用 [Node.js 26.0.0](.node-version) 和 npm，在独立副本的根目录运行以下命令。

```sh
npm ci
npm run check
npm run build
```

构建产物在 `dist/`。要运行完整工作台，还需三个独立的 PostgreSQL 库、PostGIS、S3 兼容对象存储、基础地理数据和获准的模型服务。仓库不附带授权数据或凭据。

- [首次隔离部署](docs/部署与恢复.md#首次隔离部署)涵盖输入准备、建库、图层导入和启动。
- [架构与接口](docs/架构与接口现状.md)说明从提问到资料查找、图层显示和任务恢复的调用关系。[模块边界与服务调用规范 v0.2](docs/模块边界与服务调用规范.md)区分现有接口和四项服务的接入目标。
- [贡献与测试](CONTRIBUTING.md)说明如何报告问题、运行回归和交接修改。
