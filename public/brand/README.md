# OneEarth 品牌素材

当前主线使用 [OneEarth 品牌与产品设计体系 V1.6 公开版 R2](../../docs/design-system/OneEarth-Design-System-1.6/)。横排组合采用 A 精修图形与 T0 原字标，图形高度为字标可见高度的两倍。颜色、间距与留白见[母版说明](../../docs/design-system/OneEarth-Design-System-1.6/02-Brand-Assets/README.txt)。已发布的 [v0.4.1 标签](https://github.com/lust0yixiong/OneEarth/tree/v0.4.1/public/brand)保留原版素材。

| 使用场景 | 主线资源 | R2 中的来源 |
| --- | --- | --- |
| 首页、工作台、关于、设置、登录和邀请管理 | [浅底透明 SVG](OneEarth-lockup-light-transparent.svg) | `02-Lockups/SVG` |
| 仓库首页和兼容位图 | [浅底](OneEarth-lockup-light-transparent@1x.png)、[深底](OneEarth-lockup-dark-transparent@1x.png)、[旧路径 2×](../atlas/OneEarth.png) | `02-Lockups/PNG` |
| 对话署名字标 | [深蓝红笔](OneEarth-wordmark-navy-red.svg)、[旧路径](OneEarth-wordmark-black-red.svg) | `03-Wordmarks/SVG` |
| 站点与触屏图标 | [原件](OneEarth.ico)、[站点 ICO](../favicon.ico)、[16 px](OneEarth-favicon-16.png)、[32 px](OneEarth-favicon-32.png)、[256 px](../apple-touch-icon.png) | `04-App-Icons/OneEarth.ico`，PNG 直接取对应帧 |
| 无封面的数据卡片和辅助线稿 | [黑线稿](OneEarth-A02-line-refine-v15-black-512.png)、[横排线稿](OneEarth-v15-horizontal-light.svg) | `06-Line-Art-v15`，v15 为独立方案编号 |

在仓库根目录执行 `shasum -a 256 -c public/brand/SHA256SUMS` 核对[文件摘要](SHA256SUMS)，执行 `node --test scripts/brand.test.mjs` 比对母版和图标帧。历史动效原件保留。
