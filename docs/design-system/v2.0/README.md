# OneEarth V2.0 桌面设计正式基线

2026 年 12 月 22 日冻结 · 2.0.0 · 源自 V2.0 RC-7

- [设计手册](preview/index.html) 包含 78 个评测案例、32 个论文关联案例及典型图表任务。第 06 章核对页面与视图，第 07 章核对输入区。
- [工作台](preview/app.html) 从地球首页开始。输入“跨境干旱”进入离线案例。首页及加号菜单均无题库入口。
- [独立离线版](OneEarth-V2.0.html) 可以单独拷贝，默认从案例 1414 开始，点品牌标识可回首页。
- [设计规范与验收范围](preview/BASELINE.md)、[版本信息](version.json)、[设计系统清单](preview/V20.json)、[与 RC-7 的预览文件差异](desktop-delta.json)。

可直接在本地浏览器打开。外部文献和数据门户需联网。离线演示不发起真实模型推理、语音采集或数据检索。研究快照仅供内部使用。后续迭代另开版本。

## 完整性复核

在本目录依次执行以下命令。第一条检查根目录文件和预览校验表，第二条检查预览内容。

```sh
shasum -a 256 -c BASELINE.sha256
(cd preview && shasum -a 256 -c SHA256SUMS.v2.0)
```

如需重建，请在副本中执行 `python3 standalone.py`。安装 jsdom 和 cheerio 后，用 Node 执行 verify.cjs、verify-manual.cjs、verify-layout.cjs、verify-icons.cjs、verify-composer.cjs、verify-consistency.cjs、verify-dom.cjs 和 verify-v20.cjs。后五项支持 `--single`。附加留出测试使用外部样本，由 OE_HOLDOUT 指定路径。
