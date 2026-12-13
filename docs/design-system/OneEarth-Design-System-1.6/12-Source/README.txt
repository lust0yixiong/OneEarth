OneEarth V1.6 母版与检查

02-Brand-Assets/02-Lockups/SVG 内的 light-transparent 和 dark-transparent 为 A 精修图形与 T0 字标的标准横排组合。与 kit/Brand 下对应文件逐字节一致。独立图形和字标分别在 01-Symbols 与 03-Wordmarks。geometry.svg 标出比例、安全留白和间距。

kit/tokens.json 的 brand.lockup 按字标可见高度 H 记录尺寸。brand.symbolPaint 保存五段弧线各自的渐变方向、色标以及五个数据点的颜色。brand.gradient 是界面展示的代表色。coverage 色阶独立用于数据可视化。
brand-colors.mjs 提供 symbolPaint 与 lockupMetrics。使用 node 12-Source/check-brand.mjs 检查横排组合、网页内嵌标志、竖笔色和变量副本。shasum -a 256 -c SHA256SUMS.txt 可检查完整目录。

应用图标按实心图形等比导出。上下排列的启动动画单独排版，横排动画沿用主标志比例。10-Motion 的 source 目录包含脚本、粒子坐标和图形。v15 为保留的辅助线稿编号。A02 文件名沿用上一版资源路径。
