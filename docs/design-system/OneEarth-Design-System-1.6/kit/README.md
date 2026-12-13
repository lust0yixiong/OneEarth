# OneEarth 设计体系 1.6

本包供本地原型和后续组件开发使用。保留 kit 内的目录结构，直接打开 example.html。样式入口为 oneearth.css，依次引入 type.css、tokens.css 与 components.css，不重置页面已有的全局样式。

## 视觉规则

- 浅底使用 OneEarth.png 原图，高清和反白组合见 Brand 目录，保持比例和竖线原色。蓝绿渐变只用于使命句重点或品牌标题。正文与操作文字使用实色。
- 使用现有字体规范 1.1，中文为 Noto Sans SC 2.004，英文和数字为 Inter Variable 4.001。字体与许可均在 Fonts 下。纯英文大标题标明 lang="en"。混排按中文行高，数字列加 oe-nums，长 DOI 加 oe-id，保留完整可复制值。
- oe-display 用于使命句，oe-title 用于研究问题，oe-heading 用于内容分组，oe-body 用于答案，oe-input 用于输入，oe-action 用于操作，oe-meta 用于来源注释，oe-metric 用于读数。
- 数据球用 coverage-1 至 coverage-7。按七个基准色插值成 72 档。无定位数据留在列表，未覆盖网格保留底色。位置近似单独标注。覆盖权重只影响着色，不能替代数据份数或证据可信度。
- 地理轮廓在网格之上、研究线之下。金色节点与弧线标记同一项研究关联的位置。青绿高亮当前范围或共同时间段。数据对比中用深蓝区分新增，必须配文字。海纳数据枢纽只表达实体存储，来源、证据和位置另行显示。
- 用 4 px 间距步长组织内容。主次按钮组合中只放一个主操作。图标使用 currentColor，24 单位画布、1.7 线宽。独立图标按钮需有 aria-label，随文字的图标使用 aria-hidden="true"。本地文件可直接内联 icons 下的 SVG，服务环境可用 icons.svg 中的 oe-名称。
- 窄屏文字切换点为 780 px，工作台受双栏最小宽度限制，850 px 及以下改为上下排列。触屏常用按钮至少 44 px。点击网格与研究关联均在页面内展开，保留问题和选择。
- 开屏为自然地球、六边形网格、数据地球，合计 4470 ms。默认转速每秒 2.12 度。系统要求减少动态效果时直接显示静态数据球。色彩不承担唯一信息通道，保留键盘聚焦与可见状态文字。

## 使用

```html
<link rel="stylesheet" href="kit/oneearth.css">
<article class="oe-panel">
  <h2 class="oe-title">森林何时开始吸收碳？</h2>
  <p class="oe-body">将预测日期与通量观测对照。</p>
  <button type="button" class="oe-btn oe-primary">查看依据</button>
</article>
```

tokens.json 保存颜色、字体变体、尺寸与时间。icons.json 保存图标名称与路径。coverage.js 是首屏覆盖着色函数，可在本地以普通 script 引入后调用 OneEarthCoverage.color。参数为该格所含数据集的列表，每份提供 cells（覆盖网格数）和 regional（是否为行政或登记范围近似）。无覆盖时返回 null。

组件采用 oe- 前缀。oe-btn 搭配 oe-primary、oe-text、oe-danger、oe-square、oe-compact。原生 disabled 管理禁用，提交时配合 aria-busy="true" 与进度文字。oe-switch 的按钮使用 aria-pressed。oe-status 的 data-tone 可为 verified、pending、unlocated、error，需搭配图标和说明。oe-field 使用可见标签，错误状态设置 aria-invalid 并关联错误说明。

## V1.6 横排标志

以字标可见高度为 H，图形高 2H。最右数据点右缘到字母 O 左缘的水平间距为 0.28H。整组等比使用。以 Brand 中的 SVG 作为矢量母版，设计参数见 tokens.json 的 brand.lockup 和 brand.symbolPaint。
