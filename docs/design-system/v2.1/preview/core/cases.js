window.OE20Cases = {
  "1414": {
    "id": "1414",
    "label": "跨境干旱",
    "title": "降水与蒸散发",
    "scope": "澜沧江—湄公河",
    "period": "2010—2023 · 月",
    "q": "我想比较 2010 至 2023 年中国境内澜沧江和境外湄公河流域的干旱变化，有没有能覆盖整个跨境流域的月尺度降水和蒸散发数据？能帮我核对两类数据的共同覆盖时段和空间分辨率吗？",
    "time": "127.42s",
    "answer": "**CHIRPS v2.0** 与 **GLEAM4** 的标称时段覆盖 2010—2023 年，共 168 个月。降水网格为 0.05°，蒸散发网格为 0.1°。",
    "note": "还需逐月核查缺测和流域内有效像元。地图只显示检索外框。",
    "steps": [
      "明确流域和月尺度",
      "比较降水与蒸散发产品",
      "核对标称时段和网格",
      "列出逐月核查项"
    ],
    "ask": "如何核查这 168 个月？",
    "reply": "先建立 2010-01 至 2023-12 的月份清单，再按产品对齐文件。分别统计境内、境外流域掩膜内的有效像元比例，单列缺文件、空值与低覆盖月份。当前样例没有逐月文件。",
    "geo": {
      "lon": 101,
      "lat": 22,
      "zoom": 3.7,
      "bbox": [
        93.5,
        8,
        108.5,
        35.5
      ],
      "caption": "检索外框 · 非流域边界",
      "labels": [
        [
          "上游",
          97,
          31
        ],
        [
          "下游",
          105,
          12
        ]
      ]
    },
    "rows": [
      {
        "name": "CHIRPS v2.0",
        "role": "月降水",
        "kind": "推荐",
        "spec": "0.05° · 1981 年起",
        "status": "标称覆盖",
        "access": "入口待核",
        "detail": "按月聚合后检查单位，向 0.1° 网格对齐前先确认像元边界。",
        "source": "主方案对比",
        "line": 21,
        "quote": "推荐主组合：降水用 CHIRPS v2.0（0.05°，1981 年起，月产品），蒸散用 GLEAM4（0.1°，1980–2023，月产品）。二者在 2010–2023 窗口内完全重叠（168 个月），流域全覆盖；唯一需要处理的是 0.05° 与 0.1° 的分辨率差，建议统一到 0.1°。",
        "url": "",
        "point": null,
        "anchor": "h1",
        "identity": "1414/21/CHIRPS v2.0",
        "inText": true
      },
      {
        "name": "GLEAM4",
        "role": "月蒸散发",
        "kind": "推荐",
        "spec": "0.1° · 1980–2023",
        "status": "标称覆盖",
        "access": "入口待核",
        "detail": "水量平衡关注实际蒸散 E。若计算 SPEI，还需核对潜在蒸发 Ep 的定义。",
        "source": "主方案对比",
        "line": 31,
        "quote": "变量  ·  precipitation（降水）  ·  实际蒸散 E，另含潜在蒸发 Ep、土壤水分  ·  可用于 SPI / SPEI",
        "url": "",
        "point": null,
        "anchor": "h2",
        "identity": "1414/31/GLEAM4",
        "inText": true
      },
      {
        "name": "GPM IMERG V07",
        "role": "月降水",
        "kind": "备选",
        "spec": "0.1° · 2000 年起",
        "status": "网格待核",
        "access": "站内目录",
        "detail": "与 GLEAM4 的分辨率相同。还需检查网格原点、经纬度顺序及有效范围。",
        "source": "同分辨率备选",
        "line": 50,
        "quote": "同网格方案  ·  GPM IMERG 月产品 V07（0.1°，2000 起）  ·  GLEAM4（0.1°）  ·  完全同网格，无需重采样  ·  追求处理简单、口径一致",
        "url": "",
        "point": null,
        "anchor": "r8",
        "identity": "1414/50/GPM IMERG V07"
      },
      {
        "name": "GLDAS Noah",
        "role": "降水与蒸散发",
        "kind": "备选",
        "spec": "0.25° · 2000 年起",
        "status": "尺度较粗",
        "access": "站内目录 5846",
        "detail": "可用于单一来源的敏感性检验。",
        "source": "单一来源备选",
        "line": 52,
        "quote": "一站双变量  ·  —  ·  GLDAS Noah 0.25° 月产品（2000 起，含降水与 ET）  ·  同文件同网格  ·  快速一致性检查，但 0.25° 偏粗",
        "url": "",
        "point": null,
        "anchor": "r10",
        "identity": "1414/52/GLDAS Noah",
        "inText": true
      },
      {
        "name": "HKH 流域边界",
        "role": "分区裁剪",
        "kind": "辅助",
        "spec": "SRTM 衍生 · 矢量",
        "status": "边界待核",
        "access": "站内目录 18554",
        "detail": "流域边界与国界相交后才能分区统计，画面只显示检索外框。",
        "source": "流域边界",
        "line": 82,
        "quote": "- 流域边界：可用 HKH 主要流域边界（含澜沧江-湄公河） 裁剪；境内/境外再与国界求交。该边界基于 90 m SRTM，做行政口径统计时注意与国界数据的一致性。",
        "url": "",
        "point": null,
        "anchor": "pHKH",
        "identity": "1414/82/HKH 流域边界",
        "inText": true
      }
    ],
    "initial": "推荐",
    "family": "expert",
    "body": "\n<h2 id=\"part-1\">二、两类数据的覆盖时段与分辨率核对</h2>\n<h3 id=\"part-2\">2.1 主方案对比</h3>\n<button aria-label=\"在画布展开表格 1\" class=\"rc-link r6-expand\" data-r=\"raw:0\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>核对项</th>\n<th class=\"r5-record\" data-i=\"0\" id=\"ref-0\">降水：<button aria-label=\"预览 CHIRPS v2.0\" class=\"rc-inline r6-title\" data-i=\"0\" data-r=\"inline:0\" type=\"button\">CHIRPS v2.0</button>@@ROW0@@</th>\n<th class=\"r5-record\" data-i=\"1\" id=\"ref-1\">蒸散：<button aria-label=\"预览 GLEAM4\" class=\"rc-inline r6-title\" data-i=\"1\" data-r=\"inline:1\" type=\"button\">GLEAM4</button>@@ROW1@@</th>\n<th>核对结果</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>变量</td>\n<td>precipitation（降水）</td>\n<td>实际蒸散 E，另含潜在蒸发 Ep、土壤水分</td>\n<td>可用于 SPI / SPEI</td>\n</tr>\n<tr>\n<td>时间分辨率</td>\n<td>月（由日/5 日聚合）</td>\n<td>月（由日聚合）</td>\n<td><strong>一致</strong></td>\n</tr>\n<tr>\n<td>覆盖起始</td>\n<td>1981</td>\n<td>1980</td>\n<td>均早于研究起点</td>\n</tr>\n<tr>\n<td>覆盖结束</td>\n<td>业务化持续更新</td>\n<td>2023</td>\n<td>研究窗口内均覆盖</td>\n</tr>\n<tr>\n<td>研究窗口重叠</td>\n<td>2010-01 – 2023-12</td>\n<td>2010-01 – 2023-12</td>\n<td><strong>168 个月，100% 重叠</strong></td>\n</tr>\n<tr>\n<td>原生空间分辨率</td>\n<td><strong>0.05°（约 5.5 km）</strong></td>\n<td><strong>0.1°（约 11 km）</strong></td>\n<td><strong>差 2 倍，需重采样统一</strong></td>\n</tr>\n<tr>\n<td>空间覆盖</td>\n<td>全球陆地 50°S–50°N</td>\n<td>全球陆地</td>\n<td>流域（约 8–35°N）均在范围内</td>\n</tr>\n<tr>\n<td>跨境连续性</td>\n<td>全球产品，无国界接缝</td>\n<td>全球产品，无国界接缝</td>\n<td>适合境内/境外对比</td>\n</tr>\n</tbody>\n</table></div>\n<p><strong>关键核对结论</strong>：时段没有问题（2010–2023 是二者的共同子集），<strong>真正的差异在空间分辨率</strong>。CHIRPS 的 0.05° 比 GLEAM4 细一倍，若直接叠加会产生“降水看起来更精细”的假象。建议：</p>\n<ul>\n<li>把 CHIRPS 用<strong>面积加权平均聚合到 0.1°</strong>，与 GLEAM4 同网格；</li>\n<li>不建议把 GLEAM4 升尺度到 0.05°（会人为制造细节）；</li>\n<li>两者网格原点不同，重采样时用面积守恒（conservative）而非最近邻。</li>\n</ul>\n<h3 id=\"part-3\">2.2 可替代/交叉验证产品</h3>\n<button aria-label=\"在画布展开表格 2\" class=\"rc-link r6-expand\" data-r=\"raw:1\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-1\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>方案</th>\n<th>降水</th>\n<th>蒸散</th>\n<th>分辨率匹配</th>\n<th>适用场景</th>\n</tr>\n</thead>\n<tbody>\n<tr class=\"r5-record\" data-i=\"2\" id=\"ref-2\">\n<td>同网格方案@@ROW2@@</td>\n<td>GPM IMERG 月产品 V07（0.1°，2000 起）</td>\n<td>GLEAM4（0.1°）</td>\n<td><strong>完全同网格，无需重采样</strong></td>\n<td>追求处理简单、口径一致</td>\n</tr>\n<tr>\n<td>单一再分析</td>\n<td>ERA5 / ERA5-Land（0.25°/0.1°，1950 起）</td>\n<td>同源 ERA5-Land</td>\n<td>内部自洽</td>\n<td>稳健性检验，但降水在季风区/高原偏差较大</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"3\" id=\"ref-3\">\n<td>一站双变量@@ROW3@@</td>\n<td>—</td>\n<td><button aria-label=\"预览 GLDAS Noah\" class=\"rc-inline r6-title\" data-i=\"3\" data-r=\"inline:3\" type=\"button\">GLDAS Noah</button> 0.25° 月产品（2000 起，含降水与 ET）</td>\n<td>同文件同网格</td>\n<td>快速一致性检查，但 0.25° 偏粗</td>\n</tr>\n<tr>\n<td>粗分辨率补充</td>\n<td>GPCP（2.5°，1979 起）</td>\n<td>—</td>\n<td>—</td>\n<td>长序列背景，不适合流域内部分异</td>\n</tr>\n</tbody>\n</table></div>\n<blockquote>\n<p>CHIRPS 与 GLEAM4 的元数据核对：CHIRPS 原生 0.05°、50°S–50°N、提供月聚合；GLEAM4 标明 0.1°、1980–2023。二者均为全球产品，覆盖澜沧江-湄公河全流域。</p>\n</blockquote>\n<hr/>\n<h2 id=\"part-4\">三、必须先想清楚的两个口径问题</h2>\n<p><strong>1）“蒸散发”到底是实际 ET 还是潜在 ET？</strong>\n做干旱指数时，<strong>SPEI 用的是 P − PET（潜在蒸散）</strong>，不是实际 ET；只有做水量平衡/生态响应时才用实际 ET。GLEAM4 同时提供 Ep 和 E，可满足两种口径，但<strong>不能拿实际 ET 直接算 SPEI</strong>，否则会把“植被缺水后蒸散下降”误当成“干旱缓解”。</p>\n<p><strong>2）现成 SPEI 产品都缺 2023 年</strong></p>\n<ul>\n<li>Hydro-JULES SPEI-HR：0.05°、月、<strong>1981–2022</strong>；</li>\n<li>SPEIbase v2.9：0.5°、月、<strong>1901–2022</strong>。</li>\n</ul>\n<p>二者都<strong>止于 2022</strong>，无法覆盖你要求的 2023。因此若坚持到 2023，必须<strong>自己用 P 与 PET 计算 SPEI</strong>（1/3/6/12 个月尺度），这反而更可控。</p>\n<hr/>\n<h2 id=\"part-5\">四、主要风险与边界</h2>\n<ul>\n<li><strong>上游澜沧江（青藏高原/云南）是最大不确定源</strong>：CHIRPS 本质是“卫星+雨量站”的<strong>降雨</strong>产品，高寒区站点稀疏、对降雪存在系统性低估；而澜沧江上游部分径流由冰雪融水补给。建议用 IMERG（0.1°）或 APHRODITE（0.25°，至 2015）在<strong>中国境内子流域</strong>做交叉验证，并在结论中明确“降水”指液态降水。</li>\n<li><strong>GLEAM4 是模型估算而非观测</strong>：基于卫星强迫+蒸散模型，在灌溉区、河谷和梯级水库（干流大坝）附近可能有偏差；对“干旱”而言，PET 比 AET 更稳健。</li>\n<li><strong>境内/境外对比的混淆控制</strong>：务必保证两侧用<strong>同一产品、同一版本、同一重采样方式</strong>，不要一侧用中国站点插值、另一侧用全球产品，否则差异中会混入产品接缝。</li>\n<li><strong>2024 年及以后</strong>：GLEAM4 目前到 2023，若后续延长需换 GLEAM4.2a 或更新版本，届时要重新核对与 CHIRPS 的重叠。</li>\n<li class=\"r5-record\" data-i=\"4\" id=\"ref-4\"><strong><button aria-label=\"预览 HKH 流域边界\" class=\"rc-inline r6-title\" data-i=\"4\" data-r=\"inline:4\" type=\"button\">流域边界</button></strong>：可用 HKH 主要流域边界（含澜沧江-湄公河） 裁剪；境内/境外再与国界求交。该边界基于 90 m SRTM，做行政口径统计时注意与国界数据的一致性。@@ROW4@@</li>\n</ul>\n<hr/>\n<h2 id=\"part-6\">五、建议的落地顺序</h2>\n<ol>\n<li><strong>定口径</strong>：先确定要 SPI（只需降水）还是 SPEI（需 P 与 PET），以及 3/6/12 个月哪种尺度。</li>\n<li><strong>取数</strong>：下载 CHIRPS v2.0 月产品与 GLEAM4 月产品，时间切 2010-01–2023-12，空间切流域 bbox（约 93.5–108.5°E，8–35.5°N）。</li>\n<li><strong>统一网格</strong>：CHIRPS 面积加权聚合到 0.1°，与 GLEAM4 对齐；单位统一为 mm/month。</li>\n<li><strong>算指数</strong>：SPEI 用 P − PET，按 1/3/6/12 个月累积、再做标准化；PET 取 GLEAM4 的 Ep 或另用 hPET/ERA5。</li>\n<li><strong>分区统计</strong>：按“境内澜沧江 / 境外湄公河”分别聚合，比较干旱频率、强度、持续时间与趋势。</li>\n<li><strong>稳健性</strong>：用 IMERG+GLEAM4（同网格）与 ERA5 单源各跑一遍，检验结论是否依赖产品选择。</li>\n</ol>\n<blockquote>\n<p>说明：站内另有 全球陆表蒸散发产品（CASEarth 来源），但其时间覆盖与分辨率在检索结果中未明确，<strong>需下载前核验</strong>，暂不作为主方案。</p>\n</blockquote>\n<p>需要的话，我可以下一步帮你把 CHIRPS 与 GLEAM4 的下载清单、重采样与 SPEI 计算脚本按这个口径搭起来。</p>\n",
    "claim": [
      0,
      1
    ],
    "rank": 0,
    "years": [
      2010,
      2023
    ],
    "loc": [
      0,
      0,
      0
    ],
    "countTables": 2,
    "intro": "<h2 id=\"part-0\">一、结论先行</h2>\n<p>有，而且<strong>不需要把“中国境内”和“境外”拼两套数据</strong>——只要选用同一套全球产品，就能避免在国界处出现数据接缝，这是做跨境对比最关键的一点。</p>\n<p>推荐主组合：<strong>降水用 CHIRPS v2.0（0.05°，1981 年起，月产品），蒸散用 GLEAM4（0.1°，1980–2023，月产品）</strong>。二者在 2010–2023 窗口内<strong>完全重叠（168 个月）</strong>，流域全覆盖；唯一需要处理的是 <strong>0.05° 与 0.1° 的分辨率差</strong>，建议统一到 0.1°。</p>\n",
    "spaceInfo": "外框仅表示检索范围"
  },
  "1360": {
    "id": "1360",
    "label": "南海沉积",
    "title": "沉积厚度与结构",
    "scope": "南海",
    "period": "105–122°E · 0–25°N",
    "q": "只推荐空间范围与南海有实质交集的沉积物厚度或沉积结构数据。范围大约是东经 105–122 度、北纬 0–25 度。全球产品只有本身覆盖该区、或能按该范围裁剪时才推荐。论文里仅仅出现「南海」三个字、数据却在别的海域的，不要推荐，并举出一条因此排除的例子。",
    "time": "131.5s",
    "answer": "用 **GlobSed v3** 作厚度底图，再用地震剖面约束结构。三水盆地落在检索框内，但研究对象是陆相岩层，应排除。",
    "note": "参考点用于定位。需要原始测线才能判断实际穿越范围。",
    "steps": [
      "按经纬度框筛选",
      "区分网格和剖面",
      "核对数据主题与采样位置",
      "保留排除理由"
    ],
    "ask": "为什么排除三水盆地？",
    "reply": "检索框也包含陆地。三水盆地记录描述陆相砂岩及锆石年龄，无法约束南海海底沉积厚度。空间相交和观测对象都要核对。",
    "geo": {
      "lon": 113.5,
      "lat": 13,
      "zoom": 4.4,
      "bbox": [
        105,
        0,
        122,
        25
      ],
      "caption": "检索外框 · 圆点为参考位置",
      "labels": []
    },
    "rows": [
      {
        "name": "GlobSed v3",
        "role": "厚度底图",
        "kind": "推荐",
        "spec": "全球 · 5′ 格网",
        "status": "需裁剪",
        "access": "站内目录",
        "detail": "先按研究区裁剪，再核实海底有效像元。局部精度仍需用剖面验证。",
        "source": "全球网格",
        "line": 52,
        "quote": "GlobSed v3 - Total Sediment Thickness of the World's Oceans and Marginal Seas  ·  全球 5 弧分总沉积厚度网格，综合等厚图、ODP/DSDP 钻孔与地震数据；2019 版  ·  首选底图；按 105–122°E、0–25°N 裁剪即可  ·  海纳，公开",
        "url": "",
        "point": null,
        "anchor": "r6",
        "identity": "1360/52/GlobSed v3",
        "inText": true
      },
      {
        "name": "BGR / SO49",
        "role": "反射剖面",
        "kind": "推荐",
        "spec": "112.43–120°E · 9.37–19.06°N",
        "status": "测线待核",
        "access": "开放许可线索",
        "detail": "回答给出的是外包框和代表点。叠后剖面可帮助识别基底与断层。",
        "source": "PANGAEA · 911309",
        "line": 35,
        "quote": "Seismic reflection profiles across the South China Sea continental margins  ·  BGR84-127/128、SO49-23 多道地震剖面，叠后时间偏移；可识别基底顶面、断块、同裂谷与后裂谷地层、Moho  ·  112.43–120.0 / 9.37–19.06  ·  PANGAEA，CC BY 4.0",
        "url": "https://doi.org/10.1594/pangaea.911309",
        "point": [
          116.21315,
          14.2165
        ],
        "extent": [
          112.43,
          9.37,
          120,
          19.06
        ],
        "color": "#087376",
        "anchor": "r0",
        "spatial": {
          "body": "earth",
          "geometry": "reference",
          "source": 35
        },
        "identity": "https://doi.org/10.1594/pangaea.911309"
      },
      {
        "name": "OBS2016-2",
        "role": "速度结构",
        "kind": "推荐",
        "spec": "约 320 km · 广角地震",
        "status": "测线待核",
        "access": "需申请",
        "detail": "需核对原始测线和访问条件，再约束速度与深度转换。",
        "source": "Zenodo · 3378741",
        "line": 36,
        "quote": "Ocean bottom seismometer survey line OBS2016-2  ·  约 320 km OBS 广角反射/折射，P 波速度结构、沉积层与壳内结构、陆洋边界  ·  116.5–119.0 / 18.5–22.0  ·  Zenodo，限制访问，需向作者申请",
        "url": "https://doi.org/10.5281/zenodo.3378741",
        "point": [
          117.75,
          20.25
        ],
        "extent": [
          116.5,
          18.5,
          119,
          22
        ],
        "color": "#114186",
        "anchor": "r1",
        "spatial": {
          "body": "earth",
          "geometry": "reference",
          "source": 36
        },
        "identity": "https://doi.org/10.5281/zenodo.3378741",
        "inText": true
      },
      {
        "name": "三水盆地",
        "role": "陆相剖面",
        "kind": "排除",
        "spec": "框内 · 陆相砂岩",
        "status": "主题不符",
        "access": "论文关联记录",
        "detail": "标题提到南海北缘，实际采样对象为陆相砂岩。",
        "source": "Figshare · 19093373",
        "line": 71,
        "quote": "The sedimentary record analysis of the Sanshui Basin: Implication for the Late Cretaceous tectonic evolution in the northern margin of South China Sea",
        "url": "https://doi.org/10.6084/m9.figshare.19093373.v7",
        "point": [
          113.0031,
          23.5657
        ],
        "anchor": "p三水盆地",
        "spatial": {
          "body": "earth",
          "geometry": "reference",
          "source": 71
        },
        "identity": "https://doi.org/10.6084/m9.figshare.19093373.v7",
        "inText": true
      },
      {
        "name": "黄河三角洲",
        "role": "水下前缘",
        "kind": "排除",
        "spec": "37.85°N · 119.1°E",
        "status": "范围外",
        "access": "论文关联记录",
        "detail": "有地震数据，但位于目标海域以北。",
        "source": "Figshare · 15176097",
        "line": 79,
        "quote": "The impact of gravity-driven sedimentation on reshaping the Huanghe (Yellow River) delta front",
        "url": "https://doi.org/10.6084/m9.figshare.15176097.v3",
        "point": [
          119.1,
          37.85
        ],
        "anchor": "p黄河三角洲",
        "spatial": {
          "body": "earth",
          "geometry": "reference",
          "source": 79
        },
        "identity": "https://doi.org/10.6084/m9.figshare.15176097.v3",
        "inText": true
      }
    ],
    "family": "expert",
    "body": "\n<h2 id=\"part-1\">一、南海区内实测沉积结构数据（优先）</h2>\n<p>这些数据集的 bbox 均落在 105–122°E、0–25°N 内，属于与南海有实质交集，而非只有名称相关。</p>\n<button aria-label=\"在画布展开表格 1\" class=\"rc-link r6-expand\" data-r=\"raw:0\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>数据集</th>\n<th>类型与内容</th>\n<th>空间范围（°E / °N）</th>\n<th>获取</th>\n</tr>\n</thead>\n<tbody>\n<tr class=\"r5-record\" data-i=\"1\" id=\"ref-1\">\n<td>Seismic reflection profiles across the South China Sea continental margins@@ROW1@@</td>\n<td>BGR84-127/128、SO49-23 多道地震剖面，叠后时间偏移；可识别基底顶面、断块、同裂谷与后裂谷地层、Moho</td>\n<td>112.43–120.0 / 9.37–19.06</td>\n<td>PANGAEA，CC BY 4.0</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"2\" id=\"ref-2\">\n<td>Ocean bottom seismometer survey line <button aria-label=\"预览 OBS2016-2\" class=\"rc-inline r6-title\" data-i=\"2\" data-r=\"inline:2\" type=\"button\">OBS2016-2</button>@@ROW2@@</td>\n<td>约 320 km OBS 广角反射/折射，P 波速度结构、沉积层与壳内结构、陆洋边界</td>\n<td>116.5–119.0 / 18.5–22.0</td>\n<td>Zenodo，限制访问，需向作者申请</td>\n</tr>\n<tr>\n<td>Ocean Bottom Seismometer data of a seismic survey in the southern South China Sea margin</td>\n<td>OBS2019ZX1，315 km 广角地震，南海南部边缘深部地壳与裂离过程</td>\n<td>110.7–114.0 / 8.7–11.3</td>\n<td>Science Data Bank，CC0</td>\n</tr>\n<tr>\n<td>Ocean bottom hydrophone sgy-files across the Xisha Trough profile OBH_IV</td>\n<td>西沙海槽广角地震，10 个海底水听器，约 25 km 间距</td>\n<td>112.44–113.04 / 16.99–19.05</td>\n<td>PANGAEA，CC BY 4.0</td>\n</tr>\n<tr>\n<td>Ocean Bottom Seismometer Data Along SWSCS2021</td>\n<td>西南次海盆 540 km OBS 剖面，垂向分量 SEGY</td>\n<td>111.5–116.2 / 11.8–15.2</td>\n<td>Science Data Bank，CC BY-NC 4.0</td>\n</tr>\n<tr>\n<td>Ocean Bottom Seismometer data of line OBS2017-2</td>\n<td>西南次海盆东北缘 OBS 广角地震</td>\n<td>111.5–116.0 / 11.0–15.5</td>\n<td>Zenodo，限制访问，需申请</td>\n</tr>\n</tbody>\n</table></div>\n<p>使用提示：上述 OBS 数据提供的是<strong>速度结构</strong>，不是直接的沉积厚度网格；用于厚度换算时需与地震剖面解释的 TWT 层位配合，不能把测线点距当作面状覆盖。</p>\n<hr/>\n<h2 id=\"part-2\">二、全球沉积厚度/等厚网格（本身覆盖南海，可按范围裁剪）</h2>\n<button aria-label=\"在画布展开表格 2\" class=\"rc-link r6-expand\" data-r=\"raw:1\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-1\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>数据集</th>\n<th>内容与分辨率</th>\n<th>在南海的用法</th>\n<th>获取</th>\n</tr>\n</thead>\n<tbody>\n<tr class=\"r5-record\" data-i=\"0\" id=\"ref-0\">\n<td><button aria-label=\"预览 GlobSed v3\" class=\"rc-inline r6-title\" data-i=\"0\" data-r=\"inline:0\" type=\"button\">GlobSed v3</button> - Total Sediment Thickness of the World's Oceans and Marginal Seas@@ROW0@@</td>\n<td>全球 5 弧分总沉积厚度网格，综合等厚图、ODP/DSDP 钻孔与地震数据；2019 版</td>\n<td><strong>首选底图</strong>；按 105–122°E、0–25°N 裁剪即可</td>\n<td>海纳，公开</td>\n</tr>\n<tr>\n<td>Total Sediment Thickness of the World's Oceans &amp; Marginal Seas, Version 2 (NOAA NCEI)</td>\n<td>全球 5 弧分海洋沉积厚度网格，早期版本</td>\n<td>与 GlobSed 交叉核对或作替代；旧版，精度低于 GlobSed</td>\n<td>海纳，公开</td>\n</tr>\n<tr>\n<td>LITHO1.0 - Updated Crust and Lithosphere Model (sediment layers)</td>\n<td>全球 1° 壳幔模型，含沉积层厚度与速度</td>\n<td>提供区域背景沉积层厚度/速度，适合做深部约束，不适合精细厚度制图</td>\n<td>海纳，公开</td>\n</tr>\n<tr>\n<td>k-NN global prediction of isopachs for present to middle Miocene</td>\n<td>全球 5 弧分、present–中中新世多层等厚网格，含预测值与不确定性</td>\n<td>用于<strong>分层沉积厚度</strong>（不只总厚度）；可与 GlobSed 总厚度互校</td>\n<td>Zenodo，CC BY 4.0</td>\n</tr>\n</tbody>\n</table></div>\n<p>边界提醒：</p>\n<ul>\n<li>GlobSed 与 NCEI v2 的全球网格本身覆盖南海，但产品说明中的区域更新集中在东北大西洋、地中海、北极、南极等，<strong>没有南海专项更新</strong>；南海局部精度需要用上面的实测剖面校验。</li>\n<li>全球产品的 5 弧分（约 9 km）到 1° 分辨率，不能支撑小尺度断裂、台地边缘沉积结构解释。</li>\n<li>Global 1-km Gridded Thickness of Soil, Regolith, and Sedimentary Deposit Layers 虽然名称含 “sedimentary deposit layers”，但<strong>只覆盖陆地</strong>，不适用于南海海底，已排除。</li>\n</ul>\n<hr/>\n<h2 id=\"part-3\">三、因“只出现南海”而排除的示例</h2>\n<p><strong>按要求给出的排除示例：</strong></p>\n<p>The sedimentary record analysis of the Sanshui Basin: Implication for the Late Cretaceous tectonic evolution in the northern margin of South China Sea</p>\n<ul>\n<li>标题明确写有 “northern margin of South China Sea”，检索时很容易被当作南海数据。</li>\n<li class=\"r5-record\" data-i=\"3\" id=\"ref-3\">但数据内容是<strong><button aria-label=\"预览 三水盆地\" class=\"rc-inline r6-title\" data-i=\"3\" data-r=\"inline:3\" type=\"button\">三水盆地</button>晚白垩世砂岩的黏土矿物、主微量元素和碎屑锆石年龄</strong>，采样点在 23°33′56″N、113°0′10″E，属于<strong>陆相盆地剖面</strong>，既不是南海海相沉积厚度，也不是南海海底沉积结构。@@ROW3@@</li>\n<li>因此不推荐：它只是“论文里出现南海”，数据并不落在南海海域的沉积物厚度/结构主题上。</li>\n</ul>\n<p><strong>另一个方向的反例（数据在别的海域）：</strong></p>\n<p>The impact of gravity-driven sedimentation on reshaping the Huanghe (Yellow River) delta front</p>\n<ul>\n<li>它确实是地震数据 + 等厚图（isopach）数据，主题高度匹配“沉积厚度/结构”。</li>\n<li class=\"r5-record\" data-i=\"4\" id=\"ref-4\">但其范围为 118.3–119.9°E、37.2–38.5°N，位于<strong>渤海/<button aria-label=\"预览 黄河三角洲\" class=\"rc-inline r6-title\" data-i=\"4\" data-r=\"inline:4\" type=\"button\">黄河三角洲</button></strong>，完全在 0–25°N 之外；它是被 “sediment thickness” 关键词召回，论文地域并不涉及南海。@@ROW4@@</li>\n<li>因此同样排除。</li>\n</ul>\n<p>另有 Seismic data for turbulence estimation 97306 虽然位于东北南海—吕宋海峡，但它是<strong>水体反射地震</strong>用于湍流估算，不是沉积层结构，按变量类型排除。</p>\n<hr/>\n<h2 id=\"part-4\">落地建议</h2>\n<ol>\n<li><strong>先裁 GlobSed</strong>：用 105–122°E、0–25°N 多边形裁剪，得到总沉积厚度底图；再用 k-NN isopachs 分出 present–中中新世层序，避免只用单一总厚度。</li>\n<li><strong>用 911309 做构造控制</strong>：它的剖面跨越南海中央次海盆两侧共轭边缘，能标定基底顶面、同裂谷楔状体与后裂谷盖层；把剖面解释的 TWT 与 OBS 速度模型结合做时深转换。</li>\n<li><strong>OBS 测线补速度</strong>：OBS2016-2、OBS2019ZX1、OBH_IV、SWSCS2021、OBS2017-2 分区覆盖北、南、西沙海槽和西南次海盆；优先使用开放许可的 OBS2019ZX1、OBH_IV，限制访问的提前联系作者。</li>\n<li><strong>质量口径</strong>：统一到 WGS84 与同一深度基准；区分“总沉积厚度”和“某层序等厚”；二维剖面不能直接插值成区域网格，若要面状结构需另找多道地震网格或做剖面间距约束下的插值。</li>\n<li><strong>获取状态</strong>：GlobSed、NCEI v2、LITHO1.0、k-NN isopachs 均已核验为公开/可申请；911309、OBH_IV 为开放许可；OBS2016-2、OBS2017-2 为限制访问，需作者审批。</li>\n</ol>\n",
    "claim": [
      0,
      1,
      3,
      4
    ],
    "rank": 1,
    "loc": [
      9,
      1,
      0
    ],
    "countTables": 2,
    "intro": "<h2 id=\"part-0\">范围与结论</h2>\n<p>按你给出的范围（105–122°E、0–25°N），只保留<strong>数据体本身位于南海或全球产品可裁剪到该范围</strong>的沉积物厚度、沉积结构数据。</p>\n<p>总体判断：</p>\n<ul>\n<li><strong>南海区内没有现成的、公开的“全海域沉积厚度网格”</strong>；能直接覆盖南海的厚度产品都是全球网格（5 弧分–1°），需要按范围裁剪。</li>\n<li><strong>南海区内的实测“沉积结构”数据主要是二维地震反射剖面和 OBS 广角地震测线</strong>，可提供基底、断层、同裂谷/后裂谷地层、Moho 以及沉积层速度结构；这些是线状剖面，不是面状网格。</li>\n<li>最小可用组合：<strong>GlobSed 裁剪作厚度底图 + 一条跨南海地震剖面（911309）控制构造 + OBS 测线提供速度/深度转换约束</strong>。</li>\n</ul>\n",
    "spaceInfo": "参考位置与外包框均不能代替实测路线"
  },
  "1362": {
    "id": "1362",
    "label": "华南地壳",
    "title": "论文中的数据用法",
    "scope": "华南及扬子地块",
    "period": "研究用例节选",
    "q": "近十年用公开数据约束华南或扬子地块地壳厚度的研究，实际用了哪些数据集？请给出数据集名称、在文中的具体用法，以及能核对的原文句子。只在参考文献里出现、正文没有用于该研究的，不要算作使用。",
    "time": "324.18s",
    "answer": "宽频带波形和面波频散用来约束反演，**CRUST1.0** 则提供初始模型。前两篇研究可逐项回查使用语句。",
    "note": "引句来自评测回答，需回到论文核对原文及访问许可。",
    "steps": [
      "定位候选论文",
      "提取数据名称",
      "对应正文使用语句",
      "分开输入与研究产物"
    ],
    "ask": "哪些数据直接参与反演？",
    "reply": "2018 年案例把接收函数与面波频散联合反演。2019 年案例将接收函数与重力数据联合反演。初始模型、事件筛选与独立校验应另列。",
    "geo": null,
    "rows": [
      {
        "name": "CNSN 波形",
        "role": "接收函数",
        "kind": "观测",
        "spec": "415 站 · 2008–2013",
        "status": "有引句",
        "access": "数据入口待核",
        "detail": "原答将 415 站波形列为输入，337 站的 H–κ 结果属于该文产物。",
        "source": "Guo 等 · 2018",
        "line": 37,
        "quote": "“The three-component seismogram used in this study was recorded by 415 China National Seismic Network permanent stations deployed in the South China (Fig. …).”",
        "url": "https://doi.org/10.1016/j.pepi.2018.03.001",
        "point": null,
        "anchor": "r0",
        "identity": "https://doi.org/10.1016/j.pepi.2018.03.001",
        "inText": true
      },
      {
        "name": "Shen 等面波频散",
        "role": "联合反演",
        "kind": "观测",
        "spec": "瑞利波 · 群速度与相速度",
        "status": "有引句",
        "access": "数据入口待核",
        "detail": "与接收函数一起约束地壳和上地幔速度结构。",
        "source": "Guo 等 · 2018",
        "line": 42,
        "quote": "“The Rayleigh velocity dispersions used in this study are extracted from a surface wave dispersion database provided by Shen et al.”",
        "url": "https://doi.org/10.1016/j.pepi.2018.03.001",
        "point": null,
        "anchor": "r1",
        "identity": "https://doi.org/10.1016/j.pepi.2018.03.001",
        "inText": true
      },
      {
        "name": "CRUST1.0",
        "role": "初始模型",
        "kind": "参考",
        "spec": "地壳速度分层",
        "status": "有引句",
        "access": "数据入口待核",
        "detail": "作为反演初值，与外部观测分列。",
        "source": "Guo 等 · 2018",
        "line": 47,
        "quote": "“We adopt an initial crustal/upper mantle model that combines Crust 1.0 (Laske et al., 2013) and AK135 earth model (Kennett et al., 1995).”",
        "url": "https://doi.org/10.1016/j.pepi.2018.03.001",
        "point": null,
        "anchor": "r2",
        "identity": "https://doi.org/10.1016/j.pepi.2018.03.001",
        "inText": true
      },
      {
        "name": "AK135",
        "role": "到时校正",
        "kind": "参考",
        "spec": "一维地球模型",
        "status": "有引句",
        "access": "数据入口待核",
        "detail": "用于确定 P 波到时窗口。",
        "source": "Guo 等 · 2018",
        "line": 52,
        "quote": "“The waveforms used to retrieve receiver function were cut to 20 s prior to and 120 s following the theoretically predicted arrival of the P-wave phase based on the AK135 Earth model (Kennett et al., 1995).”",
        "url": "https://doi.org/10.1016/j.pepi.2018.03.001",
        "point": null,
        "anchor": "r3",
        "identity": "https://doi.org/10.1016/j.pepi.2018.03.001",
        "inText": true
      },
      {
        "name": "CNSN 波形",
        "role": "远震观测",
        "kind": "观测",
        "spec": "245 站 · 2013–2015",
        "status": "有引句",
        "access": "数据入口待核",
        "detail": "同一台网在不同文章中使用的年份和台站子集不同。",
        "source": "Guo 等 · 2019",
        "line": 73,
        "quote": "“We collected the broadband teleseismic data recorded between 2013-2015 at 245 permanent seismic stations in South China (triangles in Fig. 2) from China Seismic Array Data Management Center (Data Management Centre of China National Seismic Network, 2007; Zheng et al., 2010).”",
        "url": "https://doi.org/10.1016/j.epsl.2018.12.039",
        "point": null,
        "anchor": "r4",
        "identity": "https://doi.org/10.1016/j.epsl.2018.12.039",
        "inText": true
      },
      {
        "name": "WGM2012",
        "role": "重力约束",
        "kind": "观测",
        "spec": "布格重力异常 · 10 km",
        "status": "有引句",
        "access": "数据入口待核",
        "detail": "用布格异常辅助约束地壳厚度。",
        "source": "Guo 等 · 2019",
        "line": 77,
        "quote": "“We also collected the complete Bouguer gravity anomalies data in South China from the grid database of world gravity map WGM2012 released by the world geological map committee (Balmino et al., 2012), which cover the range of 104°–122°E, 21°–34°N with a grid spacing of 10 km.”",
        "url": "https://doi.org/10.1016/j.epsl.2018.12.039",
        "point": null,
        "anchor": "r5",
        "identity": "https://doi.org/10.1016/j.epsl.2018.12.039",
        "inText": true
      },
      {
        "name": "337 站 H–κ 结果",
        "role": "本文产物",
        "kind": "排除",
        "spec": "Guo 等 · 2018",
        "status": "非外部输入",
        "access": "论文说明",
        "detail": "保留为研究结果，不列入该论文使用的外部数据。",
        "source": "Guo 等 · 2018",
        "line": 55,
        "quote": "说明：该文自己得到的“337 站 H-κ 结果”是本文产品，不作为外部公开输入数据列入。",
        "url": "https://doi.org/10.1016/j.pepi.2018.03.001",
        "point": null,
        "anchor": "p337",
        "identity": "https://doi.org/10.1016/j.pepi.2018.03.001"
      }
    ],
    "paper": true,
    "family": "expert",
    "body": "\n<h2 id=\"part-0\">一、Guo Zhi et al. (2018), PEPI</h2>\n<p><strong>Crustal and uppermost mantle structures of the South China from joint analysis of receiver functions and Rayleigh wave dispersions</strong>\n<em>Physics of the Earth and Planetary Interiors</em>, 278, doi:10.1016/j.pepi.2018.03.001</p>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>数据集</th>\n<th>获取方式</th>\n<th>在文中的具体用法</th>\n</tr>\n</thead>\n<tbody>\n<tr class=\"r5-record\" data-i=\"0\" id=\"ref-0\">\n<td><strong><button aria-label=\"预览 CNSN 波形\" class=\"rc-inline r6-title\" data-i=\"0\" data-r=\"inline:0\" type=\"button\">中国国家测震台网（CNSN）三分量宽频带波形</button></strong>，415 个永久台站，2008–2013@@ROW0@@</td>\n<td>公开（FDSN/CNSN）</td>\n<td>提取远震 P 波接收函数；对 337 个台站做 H-κ 叠加；再与面波频散联合反演</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"1\" id=\"ref-1\">\n<td><strong><button aria-label=\"预览 Shen 等面波频散\" class=\"rc-inline r6-title\" data-i=\"1\" data-r=\"inline:1\" type=\"button\">Shen et al. (2016) 面波频散数据库</button></strong>（Rayleigh 群速度 8–50 s、相速度 8–70 s，0.5°×0.5°）@@ROW1@@</td>\n<td>公开数据产品</td>\n<td>与接收函数联合反演，约束地壳/上地幔平均 Vs，并由 Vs 梯度求 Moho</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"2\" id=\"ref-2\">\n<td><strong><button aria-label=\"预览 CRUST1.0\" class=\"rc-inline r6-title\" data-i=\"2\" data-r=\"inline:2\" type=\"button\">CRUST1.0</button> 全球地壳模型</strong>（Laske et al., 2013）@@ROW2@@</td>\n<td>公开全球模型</td>\n<td>作为联合反演的初始地壳速度模型（沉积层+结晶基底）</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"3\" id=\"ref-3\">\n<td><strong><button aria-label=\"预览 AK135\" class=\"rc-inline r6-title\" data-i=\"3\" data-r=\"inline:3\" type=\"button\">AK135</button> 一维地球参考模型</strong>（Kennett et al., 1995）@@ROW3@@</td>\n<td>公开参考模型</td>\n<td>确定 P 波到时窗口、接收函数 move-out 校正；150 km 以下岩石圈用 AK135</td>\n</tr>\n</tbody>\n</table></div>\n<p><strong>可核对原文：</strong></p>\n<ul>\n<li>\n<p>CNSN 波形：</p>\n<blockquote>\n<p>“The three-component seismogram used in this study was recorded by 415 China National Seismic Network permanent stations deployed in the South China (Fig. …).”<br/>\n“The China National Seismic Network starts operation from later of 2007, however, we only use the records of the earthquake occurred during 2008-2013…”<br/>\n（2.1 Data）</p>\n</blockquote>\n</li>\n<li>\n<p>Shen et al. (2016) 频散：</p>\n<blockquote>\n<p>“The Rayleigh velocity dispersions used in this study are extracted from a surface wave dispersion database provided by Shen et al.”<br/>\n“The surface wave dispersion data utilized in our joint inversion include Rayleigh wave group velocities from 8 s to 50 s and phase velocities from 8 s to 70 s periods.”<br/>\n（2.5 Rayleigh wave dispersion）</p>\n</blockquote>\n</li>\n<li>\n<p>CRUST1.0 + AK135 初始模型：</p>\n<blockquote>\n<p>“We adopt an initial crustal/upper mantle model that combines Crust 1.0 (Laske et al., 2013) and AK135 earth model (Kennett et al., 1995).”<br/>\n“The crustal velocity model consists of upper, middle and lower sedimentary layers and upper, middle, and lower crystalline basements modified after interpolated CRUST1.0 global crustal model…”<br/>\n（2.6 Joint inversion）</p>\n</blockquote>\n</li>\n<li>\n<p>AK135 到时窗口：</p>\n<blockquote>\n<p>“The waveforms used to retrieve receiver function were cut to 20 s prior to and 120 s following the theoretically predicted arrival of the P-wave phase based on the AK135 Earth model (Kennett et al., 1995).”<br/>\n（2.2 Retrieving of receiver function）</p>\n</blockquote>\n</li>\n</ul>\n<blockquote class=\"r5-record\" data-i=\"6\" id=\"ref-6\">\n<p>说明：该文自己得到的“337 站 H-κ 结果”是本文产品，不作为外部公开输入数据列入。</p>\n@@ROW6@@</blockquote>\n<hr/>\n<h2 id=\"part-1\">二、Guo L. H. et al. (2019), EPSL</h2>\n<p><strong>Crustal thickness and Poisson’s ratios of South China revealed from joint inversion of receiver function and gravity data</strong>\n<em>Earth and Planetary Science Letters</em>, 510, 142–152, doi:10.1016/j.epsl.2018.12.039</p>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-1\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>数据集</th>\n<th>获取方式</th>\n<th>在文中的具体用法</th>\n</tr>\n</thead>\n<tbody>\n<tr class=\"r5-record\" data-i=\"4\" id=\"ref-4\">\n<td><strong><button aria-label=\"预览 CNSN 波形\" class=\"rc-inline r6-title\" data-i=\"4\" data-r=\"inline:4\" type=\"button\">CNSN 宽频带远震波形</button></strong>，245 个永久台站，2013–2015，104–122°E/21–32°N@@ROW4@@</td>\n<td>公开（CNSN 数据管理中心）</td>\n<td>迭代反褶积求接收函数；H-κ 叠加得初始地壳厚度与 Vp/Vs；再进入联合反演</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"5\" id=\"ref-5\">\n<td><strong><button aria-label=\"预览 WGM2012\" class=\"rc-inline r6-title\" data-i=\"5\" data-r=\"inline:5\" type=\"button\">WGM2012</button> 完全布格重力异常网格</strong>（Balmino et al., 2012），10 km 网格，104–122°E/21–34°N@@ROW5@@</td>\n<td>公开全球重力图</td>\n<td>低通滤波去噪后，频率域求垂向梯度；以“实测 vs 预测重力垂向梯度”的偏差构建似然函数，迭代约束接收函数 H-κ 结果</td>\n</tr>\n<tr>\n<td><strong>华南高程/地形数据</strong>（文中未注明具体产品来源）</td>\n<td>文中未说明</td>\n<td>用于 <code>D = H − E</code> 把地壳厚度换算成 Moho 深度；并用高程+视密度按 Airy 模型计算均衡地壳厚度</td>\n</tr>\n<tr>\n<td><strong>He et al. (2014) 中国大陆 Moho 深度与 Vp/Vs 统一图</strong></td>\n<td>已发表模型</td>\n<td>作为独立结果做偏差对比：地壳厚度偏差主要 −5–5 km，Vp/Vs 偏差主要 −0.1–0.1</td>\n</tr>\n</tbody>\n</table></div>\n<p><strong>可核对原文：</strong></p>\n<ul>\n<li>\n<p>CNSN 波形：</p>\n<blockquote>\n<p>“We collected the broadband teleseismic data recorded between 2013-2015 at 245 permanent seismic stations in South China (triangles in Fig. 2) from China Seismic Array Data Management Center (Data Management Centre of China National Seismic Network, 2007; Zheng et al., 2010).”<br/>\n（3.1 Data selection）</p>\n</blockquote>\n</li>\n<li>\n<p>WGM2012 重力：</p>\n<blockquote>\n<p>“We also collected the complete Bouguer gravity anomalies data in South China from the grid database of world gravity map WGM2012 released by the world geological map committee (Balmino et al., 2012), which cover the range of 104°–122°E, 21°–34°N with a grid spacing of 10 km.”<br/>\n（3.1 Data selection）</p>\n</blockquote>\n</li>\n<li>\n<p>重力垂向梯度用于联合反演：</p>\n<blockquote>\n<p>“2(b) shows the gravity vertical gradient transformed from the denoised complete Bouguer gravity anomalies in South China by using the frequency-domain derivative filter (Blakely, 1995)…”<br/>\n（3.1 Data selection）<br/>\n“After the above receiver-function H-κ stacking, we carried out the joint inversion of receiver function and gravity data to improve the estimates of crustal thickness and Vp/Vs ratios in South China.”<br/>\n（3.3 Joint inversion）</p>\n</blockquote>\n</li>\n<li>\n<p>高程数据用于 Moho 深度与 Airy 均衡：</p>\n<blockquote>\n<p>“Wherein, the sea level is set as the top surface of the crustal layer, and the undulant Moho depth calculated by subtracting the crustal thickness (obtained from the joint inversion) from the elevation is set as the bottom surface of the crustal layer.”<br/>\n“Using the apparent density distribution of the crust layer and the elevation data, we calculated the isostatic crustal thickness in the study area based on the Airy’s hypothesis (Blakely, 1995)…”<br/>\n（5.1 Crustal thickness and isostasy of South China）</p>\n</blockquote>\n</li>\n<li>\n<p>He et al. (2014) 独立对比：</p>\n<blockquote>\n<p>“…the joint inversion (Fig. 6(a)) and that from previous receiver-function H-κ stacking by He et al. (2014) mainly range −5–5 km, and the deviations (Fig. S6(b)) of crustal Vp/Vs ratios mainly range −0.1–0.1.”<br/>\n（4.2 Uncertainty）</p>\n</blockquote>\n</li>\n</ul>\n<blockquote>\n<p>重要区分：文中 <strong>EGM2008 与 ETOPO1 只是 WGM2012 的母产品</strong>，正文没有直接使用 EGM2008/ETOPO1 做计算，故不单独计入。</p>\n</blockquote>\n<hr/>\n<h2 id=\"part-2\">三、Li M., Wu T., Wei Y. (2022), SRL</h2>\n<p><strong>Lithospheric Structure in Central-East China from Joint Inversion of Surface-Wave Dispersion and CCP-Derived Receiver Function: Implications for Regional Tectonics</strong>\n<em>Seismological Research Letters</em>, 93, 2719–2730, doi:10.1785/0220210334</p>\n<p>该文覆盖华北克拉通与华南块体（含扬子克拉通、华夏块体），并给出 Moho 深度图；其中华南部分的 crustal thickness 是本文直接产品。</p>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-2\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>数据集</th>\n<th>获取方式</th>\n<th>在文中的具体用法</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td><strong>CNSN 宽频带波形</strong>，515 个台站，2012–2016</td>\n<td>公开（CNSN）</td>\n<td>计算径向 P 波接收函数；CCP 叠加成三维振幅体，再提取格点 CCP-derived receiver function</td>\n</tr>\n<tr>\n<td><strong>Shen et al. (2016) 面波频散数据库</strong>，Rayleigh 相速度 8–70 s</td>\n<td>公开数据产品</td>\n<td>与 CCP-derived receiver function 联合反演，得到格点 1D Vs；再由 Vs 梯度（3.8–4.3 km/s 区间局部最大）确定 Moho</td>\n</tr>\n<tr>\n<td><strong>AK135 一维参考模型</strong></td>\n<td>公开参考模型</td>\n<td>P 波到时窗口；CCP 投影与时深转换</td>\n</tr>\n</tbody>\n</table></div>\n<p><strong>可核对原文：</strong></p>\n<ul>\n<li>\n<p>CNSN 波形：</p>\n<blockquote>\n<p>“The seismic waveforms we used in this study were recorded by 515 broadband stations.”<br/>\n（Methods）</p>\n</blockquote>\n</li>\n<li>\n<p>Shen et al. (2016) 频散：</p>\n<blockquote>\n<p>“Rayleigh-wave phase velocities from 8 to 70 s at the inversion grids (Fig. 2, red circles) were extracted from the dispersion database provided by Shen et al. (2016).”<br/>\n（Joint inversion）</p>\n</blockquote>\n</li>\n<li>\n<p>AK135 用于 CCP：</p>\n<blockquote>\n<p>“…all the receiver functions were projected to their theoretical locations using the AK135 earth model (Kennett et al., 1995) to create a 3D amplitude volume throughout the study area.”<br/>\n（CCP-derived receiver function computation）<br/>\n“The waveforms were then windowed 20 s before and 100 s after the theoretical P-wave arrivals based on the AK135 earth model (Kennett et al., 1995).”<br/>\n（Methods）</p>\n</blockquote>\n</li>\n<li>\n<p>Moho 拾取准则（非数据集，但决定“地壳厚度”定义）：</p>\n<blockquote>\n<p>“We took the depth at which the vertical velocity gradient reaches a local maximum around the velocity range between the average lower-crustal and upper-mantle shear-wave velocities of ~3.8 and ~4.3 km/s, respectively, as the Moho…”<br/>\n（Crustal thickness）</p>\n</blockquote>\n</li>\n</ul>\n<hr/>\n<h2 id=\"part-3\">四、Chen Changxin et al. (2022), Science China Earth Sciences</h2>\n<p><strong>Crustal thickness and composition in the South China Block: Constraints from earthquake receiver function</strong>\n<em>Science China Earth Sciences</em>, doi:10.1007/s11430-021-9858-x</p>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-3\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>数据集</th>\n<th>获取方式</th>\n<th>在文中的具体用法</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td><strong>SinoProbe-02 流动宽频带台阵远震波形</strong>，135 个高密度台站（台间距 10–15 km），2009–2011</td>\n<td>项目共享数据（非标准开放库）</td>\n<td>经 P-SV-SH 坐标旋转后计算 P 波接收函数；用 H-κ 叠加与 CCP 叠加成像，约束华南块体 Moho 深度、Vp/Vs 与块体边界</td>\n</tr>\n<tr>\n<td><strong>已发表的分层地壳/上地幔 P、S 波速度模型</strong>（Teng et al., 2013；Li et al., 2015；Deng et al., 2011；Wang H Y et al., 2017；Li Y et al., 2019）</td>\n<td>已发表模型/深地震测深结果</td>\n<td>作为 CCP 偏移的分层参考速度模型；按江南造山带（JNB）、扬子块体（YB）等不同构造单元给出平均地壳/地幔速度</td>\n</tr>\n</tbody>\n</table></div>\n<p><strong>可核对原文：</strong></p>\n<ul>\n<li>\n<p>SinoProbe-02 波形：</p>\n<blockquote>\n<p>“In this study, teleseismic data from 135 high-density portable broadband stations from SinoProbe were processed using Common Conversion Point (CCP) stacking and H-κ stacking methods.”<br/>\n（摘要/篇首）<br/>\n“…teleseismic data from 135 high-density (stations 10–15 km apart) broadband seismic stations within the SCB were gathered from the SinoProbe-02 project by the Institute of Geology and Geophysics of the Chinese Academy of Sciences…”<br/>\n（1. Introduction）</p>\n</blockquote>\n</li>\n<li>\n<p>分层速度模型用于 CCP：</p>\n<blockquote>\n<p>“The average crustal velocity in the JNB and east of it was Vp = 6.2 km s⁻¹, Vs = 3.54 km s⁻¹, and the mantle velocity below 35 km was Vp = 8.1 km s⁻¹ and Vs = 4.47 km s⁻¹ (Teng et al., 2013; Li et al., 2015).”<br/>\n“crustal velocity of the YB was Vp = 6.35 km s⁻¹, Vs = 3.6 km s⁻¹, and below 45 km, Vp = 8.2 km s⁻¹ and Vs = 4.4 km s⁻¹ (Deng et al., 2011; Wang H Y et al., 2017; Li Y et al., 2019).”<br/>\n（3.3 Common conversion point stacking method）</p>\n</blockquote>\n</li>\n</ul>\n<blockquote>\n<p>注意：SinoProbe-02 是项目观测数据，不是像 CRUST1.0、WGM2012 那样可直接公开下载的产品；如果“公开数据”按“开放下载”严格限定，这项应标注为“项目共享数据”，而不是开放数据集。</p>\n</blockquote>\n<hr/>\n<h2 id=\"part-4\">五、Han Rubing et al. (2023), Science China Earth Sciences</h2>\n<p><strong>Receiver function imaging of dense seismic array and deep dynamic mechanism beneath the eastern South China</strong>\n<em>Science China Earth Sciences</em>, doi:10.1007/s11430-022-1046-7</p>\n<p>这是近十年内对“东华南块地壳厚度”约束最直接、数据组合最完整的一项。</p>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-4\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>数据集</th>\n<th>获取方式</th>\n<th>在文中的具体用法</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td><strong>305 个流动宽频带台站三分量连续波形</strong>，2014–2019，21–34°N/109–123°E</td>\n<td>项目观测阵列</td>\n<td>与永久台站组成 524 站密集观测；计算 P 波接收函数（70,125 条高质量 RF），用 H-κ-c 方法逐站反演地壳厚度 H 与泊松比 δ；沿两条 CCP 剖面成像 Moho</td>\n</tr>\n<tr>\n<td><strong>CNSN/中国测震台网数据备份中心 219 个永久台站三分量波形</strong>，2012–2017</td>\n<td>公开（CNSN 备份中心）</td>\n<td>与流动台站联合，提供密集采样；同样用于接收函数与 H-κ-c/CCP</td>\n</tr>\n<tr>\n<td><strong>USGS 地震目录</strong></td>\n<td>公开目录</td>\n<td>挑选远震事件：1830 个，Mw ≥ 5.5，震中距 30°–90°</td>\n</tr>\n<tr>\n<td><strong>IASP91 全球走时/速度模型</strong></td>\n<td>公开参考模型</td>\n<td>接收函数距离 move-out 校正；并把 IASP91 地壳部分按逐站 H、κ 修改，用于 CCP 时深转换</td>\n</tr>\n<tr>\n<td><strong>华南深地震测深（DSS）地壳 P 波速度模型</strong>（Zheng et al., 2003）</td>\n<td>已发表深地震测深结果</td>\n<td>提供研究区平均地壳 Vp = 6.3 km/s，作为 H-κ-c 叠加的速度参数</td>\n</tr>\n<tr>\n<td><strong>Guo et al. (2019) 华南地壳厚度与泊松比联合反演模型</strong></td>\n<td>已发表模型</td>\n<td>作为独立结果做校验：H 偏差 &gt;3 km 的台站仅占 1.4%，δ 偏差 &gt;0.07 的仅占 1.2%</td>\n</tr>\n</tbody>\n</table></div>\n<p><strong>可核对原文：</strong></p>\n<ul>\n<li>\n<p>305 流动台 + 219 永久台：</p>\n<blockquote>\n<p>“In this study, 305 portable broadband stations and 219 permanent stations with complementary locations were used to provide enhanced coverage and dense sampling (Figure 1).”<br/>\n（1. Introduction）<br/>\n“The broadband stations used from the study region included 305 temporary stations (Figure 1c, red triangles) and 219 permanent stations (Figure 1c, blue squares) (21°–34°N, 109°–123°E) covering the entire SCB.”<br/>\n（3.1 Data）</p>\n</blockquote>\n</li>\n<li>\n<p>永久台数据来源：</p>\n<blockquote>\n<p>“Continuous waveform data of the permanent stations come from the China National Seismic Network Data Backup Center of the Institute of Geophysics, China Earthquake Administration (data acquisition from January 2012 to December 2017).”<br/>\n（3.1 Data）</p>\n</blockquote>\n</li>\n<li>\n<p>USGS 目录：</p>\n<blockquote>\n<p>“…we selected earthquake events from the catalog of United States Geological Survey (USGS) corresponding to the observation period.”<br/>\n“Figure 1b shows 1830 teleseismic events used in this study, with magnitudes ≥ Mw 5.5 and epicentral distances range from 30° to 90°…”<br/>\n（3.1 Data）</p>\n</blockquote>\n</li>\n<li>\n<p>IASP91：</p>\n<blockquote>\n<p>“(2) To eliminate the impact on arrival time caused by different epicentral distances, based on the IASP91 model (Kennett and Engdahl, 1991), distance move-out corrections with ray parameter (p) of 0.06 s km⁻¹ … and 5° back-azimuthal binning were applied on all receiver functions…”<br/>\n（3.2 H-κ-c method）<br/>\n“…we adjusted the crustal part of the IASP91 model to include the horizontal variations in the crustal structure using the results (H and κ) of H-κ-c or H-κ stacking (assuming Vp = 6.3 km s⁻¹; Deng et al., 2011) for all individual stations.”<br/>\n（4.2 Crustal thickness）</p>\n</blockquote>\n</li>\n<li>\n<p>DSS 速度模型：</p>\n<blockquote>\n<p>“In this study, H-κ-c stacking is based on the average crustal P-wave velocity (6.3 km s⁻¹) of this study area, extracted from the deep seismic sounding profile (Zheng et al., 2003).”<br/>\n（3.2 H-κ-c method）</p>\n</blockquote>\n</li>\n<li>\n<p>Guo et al. (2019) 独立校验：</p>\n<blockquote>\n<p>“We compared the H-κ-c stacking results of this study (21°–32°N, 111°–123°E) with the traditional H-κ results from permanent stations (Wei et al., 2016) and the joint inversion results from receiver function and gravity data (Guo et al., 2019) to demonstrate the reliability and robustness of our results.”<br/>\n“The number of stations with a deviation of crustal thickness of &gt;3 km and deviation of Poisson’s ratio of &gt;0.07 accounts for 1.4% and 1.2% of the total, respectively.”<br/>\n（4.1 Evaluation of H-κ-c stacking results）</p>\n</blockquote>\n</li>\n</ul>\n<blockquote>\n<p>同一句还对比了 <strong>Wei et al. (2016)</strong> 的永久台 H-κ 结果；若按“正文实际用于对比”口径，它也算校验用模型，但断言库只把 Guo et al. (2019) 单列为数据集行。</p>\n</blockquote>\n<hr/>\n<h2 id=\"part-5\">六、Lin et al. (2025), JGR Solid Earth（最新补充）</h2>\n<p><strong>Lithospheric Footprint of Mantle Upwelling Beneath Late Cenozoic Basalts in the Beibu Gulf Basin, Northwestern South China Sea</strong>\n<em>Journal of Geophysical Research: Solid Earth</em>, doi:10.1029/2024JB030379</p>\n<p>该文主体是北部湾盆地及其周缘（华南块体西南缘/西北南海）的壳幔结构，正文同时给出华南块体内部与沿岸的 Moho 深度，属于“华南块体地壳厚度”的近期约束。</p>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-5\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>数据集</th>\n<th>获取方式</th>\n<th>在文中的具体用法</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td><strong>HKPS 台宽频带波形</strong>（香港地震台网，经 IRIS），2012–2022</td>\n<td>公开（IRIS）</td>\n<td>计算 P 波接收函数（PRF）与 S 波接收函数（SRF）；PRF 做 H-κ 叠加得 Moho 深度与 Vp/Vs，SRF 做 CCP/偏移得 LAB</td>\n</tr>\n<tr>\n<td><strong>IESDC/CEA 永久台网 96 站 + 临时台阵 34 站</strong>，2012–2022 / 2014–2015</td>\n<td>数据中心（International Earthquake Science Data Center）</td>\n<td>同上，参与 PRF/SRF 计算</td>\n</tr>\n<tr>\n<td><strong>PKU Le-Muse 雷州半岛临时台阵 11 站</strong>，2008–2009</td>\n<td>项目观测阵列</td>\n<td>同上</td>\n</tr>\n<tr>\n<td><strong>海南岛临时台阵 19 站</strong>（广州海洋地质调查局），2020–2021</td>\n<td>项目观测阵列</td>\n<td>同上</td>\n</tr>\n<tr>\n<td><strong>IASP91</strong></td>\n<td>公开参考模型</td>\n<td>确定 P 波/S 波理论到时，用于截取波形</td>\n</tr>\n</tbody>\n</table></div>\n<p><strong>可核对原文：</strong></p>\n<ul>\n<li>\n<p>数据来源总句：</p>\n<blockquote>\n<p>“The data sources used for the computation are as follows: (a) HKPS Station: Records from 1 January 2012, to 31 December 2022, obtained from the Incorporated Research Institutions for Seismology (IRIS) database (https://ds.iris.edu); (b) Stations from the International Earthquake Science Data Center (Zheng et al., 2010): 96 permanent stations with data collected from 1 January 2012, to 31 December 2022 and 34 temporary stations with data recorded from March 2014 to September 2015; (c) LP Temporary Stations: Waveform data from 11 temporary stations, operating from February 2008 to April 2009, were obtained from the PKU Le-Muse Array (Wei &amp; Chen, 2016); (d) HI Temporary Stations: Records from 19 temporary stations, operating from July 2020 to July 2021, were obtained from the Guangzhou Marine Geological Survey.”<br/>\n（2.1 Data）</p>\n</blockquote>\n</li>\n<li>\n<p>IASP91 用于截窗：</p>\n<blockquote>\n<p>“Following previous studies (Huang et al., 2019; Wu et al., 2021), waveforms were trimmed to include 10 s before to 80 s after the theoretical P-wave arrival, and 100 s before to 20 s after the theoretical S-wave arrival, based on the IASP91 model (Kennett &amp; Engdahl, 1991).”<br/>\n（2.2 Calculation of Raw Receiver Functions）</p>\n</blockquote>\n</li>\n<li>\n<p>地壳厚度结果：</p>\n<blockquote>\n<p>“H-κ stacking of PRFs reveals significant variations in the Moho depths across the BGB and its surroundings. Specifically, the BGB exhibits a notably shallower Moho and distinct Vp/Vs ratios, with depths less than 26 km (Figure 6a) and Vp/Vs ratios generally exceeding 1.80 (Figure 6b). In contrast, Moho depths within the interior of the SCB range from 29 to 33 km, whereas those in coastal areas range from 27 to 29 km.”<br/>\n（3.1 Moho Depths and Crustal Vp/Vs Ratios）</p>\n</blockquote>\n</li>\n</ul>\n<hr/>\n<h1 id=\"part-6\">汇总：数据集 × 研究</h1>\n<button aria-label=\"在画布展开表格 7\" class=\"rc-link r6-expand\" data-r=\"raw:6\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-6\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>数据集</th>\n<th>类型/获取</th>\n<th>使用的研究</th>\n<th>角色</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td><strong>China National Seismic Network（CNSN）宽频带波形</strong></td>\n<td>公开（FDSN，doi:10.7914/sn/cb）</td>\n<td>2018 PEPI；2019 EPSL；2022 SRL；2023 SCE</td>\n<td>主观测：接收函数、H-κ、CCP、联合反演</td>\n</tr>\n<tr>\n<td><strong>Shen et al. (2016) 面波频散数据库</strong></td>\n<td>公开数据产品</td>\n<td>2018 PEPI；2022 SRL</td>\n<td>与接收函数联合反演，约束 Vs 与 Moho</td>\n</tr>\n<tr>\n<td><strong>CRUST1.0</strong></td>\n<td>公开全球地壳模型</td>\n<td>2018 PEPI</td>\n<td>联合反演初始地壳速度模型</td>\n</tr>\n<tr>\n<td><strong>AK135</strong></td>\n<td>公开一维参考模型</td>\n<td>2018 PEPI；2022 SRL</td>\n<td>到时窗口、move-out、CCP 投影</td>\n</tr>\n<tr>\n<td><strong>WGM2012 完全布格重力异常</strong></td>\n<td>公开全球重力图</td>\n<td>2019 EPSL</td>\n<td>垂向梯度约束，迭代联合反演</td>\n</tr>\n<tr>\n<td><strong>华南高程/地形数据</strong></td>\n<td>文中未注明来源</td>\n<td>2019 EPSL</td>\n<td><code>D=H−E</code> 换算 Moho；Airy 均衡</td>\n</tr>\n<tr>\n<td><strong>He et al. (2014) 中国 Moho/VpVs 统一图</strong></td>\n<td>已发表模型</td>\n<td>2019 EPSL</td>\n<td>独立偏差对比（−5–5 km / −0.1–0.1）</td>\n</tr>\n<tr>\n<td><strong>SinoProbe-02 流动台阵波形</strong></td>\n<td>项目共享</td>\n<td>2022 SCE</td>\n<td>主语测：PRF H-κ + CCP</td>\n</tr>\n<tr>\n<td><strong>已发表分层 P/S 速度模型（DSS）</strong></td>\n<td>已发表模型</td>\n<td>2022 SCE</td>\n<td>CCP 分层参考速度</td>\n</tr>\n<tr>\n<td><strong>USGS 地震目录</strong></td>\n<td>公开</td>\n<td>2023 SCE</td>\n<td>选取 1830 个远震事件</td>\n</tr>\n<tr>\n<td><strong>IASP91</strong></td>\n<td>公开参考模型</td>\n<td>2023 SCE；2025 JGR</td>\n<td>走时校正、时深转换、截窗</td>\n</tr>\n<tr>\n<td><strong>华南 DSS P 波速度模型（Zheng et al., 2003）</strong></td>\n<td>已发表</td>\n<td>2023 SCE</td>\n<td>提供平均地壳 Vp=6.3 km/s</td>\n</tr>\n<tr>\n<td><strong>Guo et al. (2019) 华南 H/δ 模型</strong></td>\n<td>已发表模型</td>\n<td>2023 SCE</td>\n<td>独立校验（1.4%/1.2% 超差）</td>\n</tr>\n<tr>\n<td><strong>305 站流动台阵 / 219 站 CNSN 备份中心</strong></td>\n<td>项目 + 公开</td>\n<td>2023 SCE</td>\n<td>主观测（524 站 H-κ-c/CCP）</td>\n</tr>\n<tr>\n<td><strong>HKPS（IRIS）+ IESDC + 雷州/海南临时台阵</strong></td>\n<td>公开 + 数据中心 + 项目</td>\n<td>2025 JGR</td>\n<td>PRF H-κ、SRF LAB</td>\n</tr>\n</tbody>\n</table></div>\n<hr/>\n<h1 id=\"part-7\">明确“不计入”的项（避免把参考文献当数据使用）</h1>\n<ol>\n<li><strong>EGM2008、ETOPO1（2019 EPSL）</strong>：正文只把它们作为 <strong>WGM2012 的母产品</strong>在数据集说明中出现，计算用的是 WGM2012 网格；没有直接拿 EGM2008/ETOPO1 做反演，故不单独计入。</li>\n<li><strong>He et al. (2013)（2018 PEPI）</strong>：正文只在“与前人结果一致”处引用（“good agreement with previous studies (He et al., 2013)”），不是数据输入，不计。</li>\n<li><strong>Wei et al. (2016)（2023 SCE）</strong>：正文在独立校验句里与 Guo et al. (2019) 一起对比；若严格按“正文实际对比”可算校验模型，但断言库只单列了 Guo et al. (2019)，本文按库内证据只把后者列为数据集行。</li>\n<li><strong>2014 Tectonophysics“3-D density structure under South China”</strong>：确实用了 EGM2008 布格重力 + 57 条深地震测深（DSS）P 波速度模型 + 5 条宽角剖面 Moho 结果，但发表年为 <strong>2014</strong>，落在“近十年”之外，故未纳入主表。</li>\n<li><strong>2012 GJI“The structure of the crust and uppermost mantle beneath South China…”</strong>：用 CEArray 环境噪声与地震面波，发表年 <strong>2012</strong>，同样在十年窗口之外。</li>\n<li><strong>2015 Earth-Science Reviews 综述</strong>：使用已发表的华南接收函数成像结果讨论扬子—华夏边界，发表年 <strong>2015</strong>，也在窗口之外。</li>\n</ol>\n<hr/>\n<h2 id=\"part-8\">一句话结论</h2>\n<p>近十年真正用于“华南/扬子地块地壳厚度”约束的公开数据，核心是四类：<br/>\n<strong>① CNSN 宽频带波形（最常用，至少 4 项研究）；② 面波频散数据库（Shen et al., 2016）；③ 全球重力/地壳/一维参考模型（WGM2012、CRUST1.0、AK135、IASP91）；④ 地震目录与已发表 DSS 速度/ Moho 模型（USGS、Zheng et al., 2003、He et al., 2014、Guo et al., 2019）用于事件筛选、速度参数和独立校验。</strong><br/>\n而 EGM2008、ETOPO1、He et al. (2013)、Wei et al. (2016) 等，在这些论文中要么只是母产品/背景引用，要么未被正文实际用于该研究，不能算作“使用”。</p>\n",
    "flow": "text",
    "claim": [
      0,
      1,
      2
    ],
    "rank": 2,
    "loc": [
      0,
      0,
      0
    ],
    "countTables": 7,
    "intro": "<p>下面按“<strong>近十年 = 2016-01 至 2026-12</strong>”筛选，并把“使用”严格限定为：<strong>正文中实际参与接收函数计算、反演、校正、成像或独立校验</strong>的数据集。仅在参考文献、图注致谢或方法学引用中出现、正文没有实际用于该研究的，单列在最后“不计入”部分。</p>\n<p>我在断言库中逐条核对了“数据集—正文用法—原文证据”，并用 Crossref 核对了论文年份与 DOI。近十年内、以华南/扬子地块（或东华南块）地壳厚度为核心目标的研究，实际用到的公开数据主要集中在这 6 项研究里。</p>\n"
  },
  "86": {
    "id": "86",
    "label": "台风风场",
    "title": "风场与最佳路径",
    "scope": "西北太平洋",
    "period": "2019 年",
    "q": "我在做西北太平洋台风强度反演，想找2019年台风过境时的星载散射计海面风场（25 km和12.5 km网格）以及对应最佳路径最大风速，应该去哪里下载？",
    "time": "96.11s",
    "answer": "先查 **ASCAT L2** 两种网格，再按台风与时间匹配 **IBTrACS** 的最大风速。",
    "note": "需要核对过境时间、风速平均时长及 2019 年实际归档。",
    "steps": [
      "核对过境年份",
      "区分两种网格",
      "对应最佳路径",
      "记录平均风速口径"
    ],
    "ask": "不同机构的最大风速能直接比较吗？",
    "reply": "先区分机构和平均时长。样例中 JTWC 采用 1 分钟，CMA 采用 2 分钟，JMA 采用 10 分钟。保留原始字段，确定统一口径再比较。",
    "geo": null,
    "rows": [
      {
        "name": "ASCAT L2",
        "role": "散射计风场",
        "kind": "推荐",
        "spec": "25 km / 12.5 km",
        "status": "年份待核",
        "access": "检索门户",
        "detail": "请按过境日期在归档中查找。旧版数据条目不能直接证明 2019 年可用。",
        "source": "EUMETSAT",
        "line": 43,
        "quote": "- 下载：EUMETSAT Data Centre（https://user.eumetsat.int/ ，检索 OSI-102 / OSI-104）；PO.DAAC（https://podaac.jpl.nasa.gov/ ）；KNMI 产品说明与归档索引（https://scatterometer.knmi.nl/ ）。",
        "url": "https://user.eumetsat.int/",
        "point": null,
        "anchor": "r0",
        "identity": "https://user.eumetsat.int/",
        "inText": true
      },
      {
        "name": "IBTrACS v4.01",
        "role": "最佳路径",
        "kind": "推荐",
        "spec": "WP 子集 · 多机构",
        "status": "口径待核",
        "access": "产品页",
        "detail": "保留不同机构风速的平均时长，按台风编号和时间配对。",
        "source": "NOAA NCEI",
        "line": 70,
        "quote": "IBTrACS v4.01  ·  多机构并列（USA 1-min、CMA 2-min、JMA 10-min 等）  ·  3 小时（底层多为 6 小时）  ·  NOAA NCEI：https://www.ncei.noaa.gov/products/international-best-track-archive ；CSV 直链 `.../v04r01/access/csv/`",
        "url": "https://www.ncei.noaa.gov/products/international-best-track-archive",
        "point": null,
        "anchor": "r5",
        "identity": "https://www.ncei.noaa.gov/products/international-best-track-archive",
        "alias": "IBTrACS",
        "inText": true
      },
      {
        "name": "CMA",
        "role": "最佳路径",
        "kind": "备选",
        "spec": "2 分钟平均",
        "status": "口径待核",
        "access": "资料页",
        "detail": "获取时检查 CH2019BST.txt。",
        "source": "CMA",
        "line": 71,
        "quote": "CMA  ·  2 分钟平均  ·  6 小时（近登陆/陆上 3 小时）  ·  https://tcdata.typhoon.org.cn/zjljsjj.html ，下载 `CH2019BST.txt`",
        "url": "https://tcdata.typhoon.org.cn/zjljsjj.html",
        "point": null,
        "anchor": "r6",
        "identity": "https://tcdata.typhoon.org.cn/zjljsjj.html",
        "inText": true
      }
    ],
    "family": "assertion_lib",
    "body": "\n<h2 id=\"part-1\">一、星载散射计海面风场</h2>\n<h3 id=\"part-2\">总览</h3>\n<button aria-label=\"在画布展开表格 1\" class=\"rc-link r6-expand\" data-r=\"raw:0\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>传感器/平台</th>\n<th>网格</th>\n<th>2019 可用性</th>\n<th>产品性质</th>\n<th>主要下载入口</th>\n</tr>\n</thead>\n<tbody>\n<tr class=\"r5-record\" data-i=\"0\" id=\"ref-0\">\n<td><strong><button aria-label=\"预览 ASCAT L2\" class=\"rc-inline r6-title\" data-i=\"0\" data-r=\"inline:0\" type=\"button\">ASCAT / Metop-A、B、C</button></strong>@@ROW0@@</td>\n<td>25 km；12.5 km（海岸带产品）</td>\n<td>全年可用</td>\n<td>L2 逐轨后向散射反演 10 m 风矢量</td>\n<td>EUMETSAT Data Centre；NASA PO.DAAC</td>\n</tr>\n<tr>\n<td><strong>HY-2B HSCAT</strong></td>\n<td>12.5 km、25 km</td>\n<td>可用（2018-10 发射）</td>\n<td>NSOAS L2B 风矢量</td>\n<td>NSOAS / 国家海洋科学数据中心；OSI SAF 25/50 km</td>\n</tr>\n<tr>\n<td><strong>ScatSat-1 OSCAT</strong></td>\n<td>25 km（及 50 km）</td>\n<td>全年可用</td>\n<td>L2B 风矢量</td>\n<td>ISRO MOSDAC</td>\n</tr>\n<tr>\n<td><strong>CFOSAT SCAT</strong></td>\n<td>12.5 km</td>\n<td>仅 2019-10 起</td>\n<td>L2 风矢量</td>\n<td>AVISO+（CNES/Ifremer）/ NSOAS</td>\n</tr>\n<tr>\n<td><strong>QuikSCAT / SeaWinds</strong></td>\n<td>12.5 km、25 km</td>\n<td><strong>不可用（2009 年停止）</strong></td>\n<td>历史归档</td>\n<td>PO.DAAC 仅存档</td>\n</tr>\n</tbody>\n</table></div>\n<h3 id=\"part-3\">重点条目</h3>\n<p><strong>1) ASCAT L2（Metop-A/B/C）— 首选主力</strong></p>\n<ul>\n<li>25 km：OSI SAF 产品 <strong>OSI-102</strong>（ASCAT25），逐轨 netCDF/BUFR；2019 年业务化存档在 EUMETSAT Data Centre，也可在 PO.DAAC 取 <code>ASCATA/ASCATB/ASCATC-L2-25km</code>。</li>\n<li>12.5 km：2019 年对应的是 <strong>OSI-104 海岸带产品</strong>（12.5 km 风元胞间距，boxcar 滤波；有效分辨率约 25 km）。OSI-103 标准 12.5 km 产品仅 Metop-A 且 2015 年已停，不要找错。</li>\n<li>站内/断言库入口：ASCAT L2 25 km Winds Data Record Release 1 - Metop、ASCAT L2 12.5 km Winds Data Record Release 1 - Metop。<strong>注意</strong>：这两个条目对应的是 2007–2014 再处理 CDR；做 2019 年请按上面业务化产品号到 EUMETSAT/PO.DAAC 下载。</li>\n<li>下载：EUMETSAT Data Centre（https://user.eumetsat.int/ ，检索 OSI-102 / OSI-104）；PO.DAAC（https://podaac.jpl.nasa.gov/ ）；KNMI 产品说明与归档索引（https://scatterometer.knmi.nl/ ）。</li>\n</ul>\n<p><strong>2) HY-2B HSCAT—国产主力补充</strong></p>\n<ul>\n<li>NSOAS 提供 L2B 12.5 km 与 25 km 风场；OSI SAF 另提供 25 km/50 km 近实时产品（OSI-114-c/d）。</li>\n<li>站内入口：HSCAT Winds at 25 km Swath Grid - Hai Yang 2B。</li>\n<li>下载：NSOAS（http://www.nsoas.org.cn/eng/ ）、国家海洋科学数据中心（https://mds.nmdis.org.cn/ ）、EUMETSAT Data Centre（OSI-114 系列）。</li>\n</ul>\n<p><strong>3) ScatSat-1 OSCAT—25 km 交叉验证</strong></p>\n<ul>\n<li>ISRO 的 Ku 波段散射计，2016–2022 在轨，2019 年可用；MOSDAC 提供 L2B 25 km/50 km。</li>\n<li>站内入口：OSCAT Winds at 25 km Swath Grid - ScatSat。</li>\n<li>下载：MOSDAC（https://www.mosdac.gov.in/ ）。</li>\n</ul>\n<p><strong>4) CFOSAT SCAT—仅限 2019 年 10 月后</strong></p>\n<ul>\n<li>12.5 km 风场，L2 数据期自 <strong>2019-10-10</strong> 起；2019 年 12 月还出现定标异常，早期数据质量需谨慎。</li>\n<li>下载：AVISO+（https://www.aviso.altimetry.fr/en/missions/current-missions/cfosat.html ）、NSOAS。</li>\n<li>因此 2019 年登陆的 Hagibis 等个例即便“日期够晚”，也建议先检查过境当日产品可用性与质量标记。</li>\n</ul>\n<blockquote>\n<p>QuikSCAT 与 CFOSAT 的可用性边界另见：</p>\n</blockquote>\n<hr/>\n<h2 id=\"part-4\">二、最佳路径最大风速</h2>\n<button aria-label=\"在画布展开表格 2\" class=\"rc-link r6-expand\" data-r=\"raw:1\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-1\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>来源</th>\n<th>风平均时长</th>\n<th>时间分辨率</th>\n<th>下载入口</th>\n</tr>\n</thead>\n<tbody>\n<tr class=\"r5-record\" data-i=\"1\" id=\"ref-1\">\n<td><strong><button aria-label=\"预览 IBTrACS v4.01\" class=\"rc-inline r6-title\" data-i=\"1\" data-r=\"inline:1\" type=\"button\">IBTrACS v4.01</button></strong>@@ROW1@@</td>\n<td>多机构并列（USA 1-min、CMA 2-min、JMA 10-min 等）</td>\n<td>3 小时（底层多为 6 小时）</td>\n<td>NOAA NCEI：https://www.ncei.noaa.gov/products/international-best-track-archive ；CSV 直链 <code>.../v04r01/access/csv/</code></td>\n</tr>\n<tr class=\"r5-record\" data-i=\"2\" id=\"ref-2\">\n<td><strong><button aria-label=\"预览 CMA\" class=\"rc-inline r6-title\" data-i=\"2\" data-r=\"inline:2\" type=\"button\">CMA</button></strong>@@ROW2@@</td>\n<td>2 分钟平均</td>\n<td>6 小时（近登陆/陆上 3 小时）</td>\n<td>https://tcdata.typhoon.org.cn/zjljsjj.html ，下载 <code>CH2019BST.txt</code></td>\n</tr>\n<tr>\n<td><strong>JTWC</strong></td>\n<td>1 分钟平均</td>\n<td>6 小时</td>\n<td>https://www.metoc.navy.mil/jtwc/jtwc.html （best track / b-deck）</td>\n</tr>\n<tr>\n<td><strong>JMA RSMC Tokyo</strong></td>\n<td>10 分钟平均</td>\n<td>6 小时</td>\n<td>https://www.jma.go.jp/jma/jma-eng/jma-center/rsmc-hp-pub-eg/besttrack.html</td>\n</tr>\n</tbody>\n</table></div>\n<p><strong>推荐做法</strong>：用 IBTrACS 的 <strong>WP（西北太平洋）子集</strong>建立 2019 年台风清单与逐 3 小时强度序列，它同时给出 <code>USA_WIND / CMA_WIND / JMA_WIND</code> 等列，便于做机构间不确定性分析；若论文要求单一机构口径，再回原始 CMA/JTWC/JMA 文件核对。站内入口：International Best Track Archive for Climate Stewardship (IBTrACS) Project, Version 4。</p>\n<hr/>\n<h2 id=\"part-5\">三、口径与易错点（直接决定反演精度）</h2>\n<ol>\n<li><strong>风平均时长必须统一</strong>：JTWC 1-min、CMA 2-min、JMA 10-min。常用换算 10-min × 1.1–1.14 ≈ 1-min；比较散射计“最大风速”与最佳路径 Vmax 前，先统一到同一平均时长。</li>\n<li><strong>散射计是 10 m 应力等效（stress-equivalent）风</strong>，不是中性风也不是阵风；与最佳路径 Vmax 对比时需说明高度与等效口径。</li>\n<li><strong>12.5 km 是采样间距，不是真实分辨率</strong>：ASCAT 海岸带 12.5 km 产品有效分辨率仍约 25 km，眼墙峰值会被平滑；不要把它当作 12.5 km 真实分辨本领。</li>\n<li><strong>高风速饱和与降雨污染</strong>：C 波段 ASCAT 在高风速段易饱和/低估；Ku 波段（OSCAT/HSCAT）高风速能力更好但更易受降雨影响。务必使用产品自带 <code>quality_flag</code>、<code>rain_flag</code>。</li>\n<li><strong>时空匹配</strong>：散射计是过境瞬时刈幅，最佳路径是 6 小时定位。应按过境时刻对台风中心位置和 Vmax 做线性插值，并只保留中心一定半径内的风元胞。</li>\n<li><strong>ASCAT CDR 覆盖陷阱</strong>：再次强调 2019 年用业务化 L2 存档，而非 2007–2014 的再处理 Data Record。</li>\n</ol>\n<hr/>\n<h2 id=\"part-6\">四、建议的获取与处理顺序</h2>\n<ol>\n<li>从 IBTrACS WP 子集筛出 2019 年西北太平洋台风，确定每个个例的过境日期与时刻。</li>\n<li>按“日期 + 经纬度范围（如 0–40°N、100–180°E）”到 EUMETSAT/PO.DAAC 下载 ASCAT 25 km 逐轨 L2，同时下 12.5 km 海岸带产品用于近岸/眼墙补充。</li>\n<li>用 HY-2B HSCAT（25/12.5 km）与 ScatSat OSCAT（25 km）补足 ASCAT 刈幅空隙并做交叉验证。</li>\n<li>统一到 10 m 中性风、统一平均时长，剔除降雨/质量标记差的样本。</li>\n<li>将散射计风场与插值后的最佳路径 Vmax 匹配，建立“散射计最大风—最佳路径最大风”样本对，再开展强度反演建模。</li>\n</ol>\n<p>如果你能告诉我具体关注的 2019 年台风个例（如 Lekima、Lingling、Hagibis），我可以进一步帮你核对逐日过境时刻与各传感器可用性，并给出最小下载清单。</p>\n",
    "claim": [
      0,
      1
    ],
    "rank": 3,
    "loc": [
      0,
      0,
      0
    ],
    "countTables": 2,
    "intro": "<h2 id=\"part-0\">结论先行</h2>\n<p>针对“2019 年西北太平洋台风 + 25 km/12.5 km 散射计风场 + 最佳路径最大风速”，可直接落地的主力组合是：</p>\n<ul>\n<li><strong>风场</strong>：以 <strong>ASCAT（Metop-A/B/C）L2</strong> 为核心（25 km 全分辨率、12.5 km 海岸带产品），用 <strong>HY-2B HSCAT</strong>、<strong>ScatSat-1 OSCAT</strong> 做补充/交叉验证；<strong>CFOSAT SCAT</strong> 只有 2019 年 10 月以后的数据。</li>\n<li><strong>最佳路径</strong>：首选 <strong>IBTrACS v4.01</strong>（一个文件汇合 CMA/JTWC/JMA/HKO 等多机构强度），需要原始机构口径时再下 <strong>CMA</strong>（2 分钟平均）、<strong>JTWC</strong>（1 分钟平均）、<strong>JMA</strong>（10 分钟平均）。</li>\n</ul>\n<p>两个必须先排掉的坑：</p>\n<ol>\n<li><strong>QuikSCAT 不能用于 2019 年</strong>——任务 2009 年 11 月已结束，PO.DAAC 上只是历史归档。</li>\n<li><strong>ASCAT“Data Record Release 1”再分析气候产品只覆盖 2007–2014 年</strong>；2019 年要下<strong>业务化 L2 存档</strong>（OSI-102 25 km、OSI-104 12.5 km 海岸带），不要下成 CDR。</li>\n</ol>\n"
  },
  "1011": {
    "id": "1011",
    "label": "固碳情景",
    "title": "补充研究条件",
    "scope": "耕地恢复草地",
    "period": "待补充",
    "q": "我在做耕地恢复草地固碳情景，想核对报告增量主要来自初始碳库设定还是后续管理假设，需要同基期土壤有机碳储量、0–100 cm分层容重、管理年限和输入量等数据，覆盖研究区，应该去哪里获取？",
    "time": "17.47s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "steps": [
      "原问已保留",
      "等待补充 2 项研究条件"
    ],
    "ask": "",
    "reply": "",
    "geo": null,
    "rows": [],
    "type": "clarify",
    "family": "oneearth_scinet",
    "fields": [
      {
        "name": "研究区",
        "requiresName": 1,
        "options": [
          "中国全国/大区域",
          "具体省/流域/县",
          "还没定/先看通用数据"
        ],
        "multi": false,
        "prompt": "研究区（空间范围）是哪里？这决定了我能否做空间相交检索、以及推荐全国产品还是区域/站点数据。"
      },
      {
        "name": "模型方法",
        "options": [
          "RothC / 类似周转模型",
          "CENTURY / DAYCENT",
          "IPCC 清单法/经验系数",
          "实测+统计核算"
        ],
        "multi": false,
        "prompt": "你核对增量时依据的是哪类碳库模型/方法？这决定“管理年限、输入量”需要哪些具体变量。"
      }
    ],
    "rank": 4
  },
  "1368": {
    "id": "1368",
    "label": "中断示例",
    "title": "读取超时",
    "scope": "SRTM / GEBCO",
    "period": "读取超时",
    "q": "SRTM 或 GEBCO 在官方站点、OpenTopography、Zenodo 和大学镜像都能看到。请指出哪些是同一版本的重复入口、主入口是哪一个；哪些是另一版本或另一套派生网格，必须分开，并写清关联。",
    "time": "600.15s",
    "answer": "",
    "note": "",
    "steps": [
      "原问已保留",
      "读取超时"
    ],
    "ask": "",
    "reply": "",
    "geo": null,
    "rows": [],
    "type": "interrupt",
    "family": "expert",
    "rank": 5,
    "stop": "本次未收到镜像与版本的核对结果。",
    "partial": false
  },
  "28": {
    "id": "28",
    "label": "亚马逊观测",
    "title": "多站点配准",
    "scope": "马瑙斯周边",
    "period": "2014—2015",
    "q": "研究亚马逊流域1–10 km高分辨率陆面/天气模式评估，想找2014–2015年加强观测期的近地面温湿风、辐射、降水，以及30 m地形和500 m土地覆盖数据，应该去哪里下载？",
    "time": "186.77s",
    "answer": "地面、探空和雷达观测的采样方式不同。先按时间配对，再核对站点与模式网格的位置。",
    "note": "参考点来自回答里的位置链接，不能代替台站坐标表。",
    "steps": [
      "限定对象 · 马瑙斯周边",
      "整理 3 条记录 · 多站点配准",
      "参考点来自回答里的位置链接，不能代替台站坐标表。"
    ],
    "rows": [
      {
        "name": "ARM BBSS",
        "role": "探空",
        "kind": "观测",
        "spec": "气球探空",
        "status": "时次待核",
        "access": "依原答线索核查获取条件",
        "detail": "探空 · 时次待核。参考点来自回答里的位置链接，不能代替台站坐标表。",
        "source": "亚马逊观测 · 探空",
        "line": 39,
        "quote": "ARM Balloon-borne sounding system (BBSS)",
        "url": "https://doi.org/10.5439/1150271",
        "point": [
          -60.6,
          -3.21
        ],
        "anchor": "pBalloon-borne",
        "spatial": {
          "body": "earth",
          "geometry": "reference",
          "source": 39
        },
        "identity": "https://doi.org/10.5439/1150271",
        "inText": true
      },
      {
        "name": "K34",
        "role": "通量塔",
        "kind": "观测",
        "spec": "塔基观测",
        "status": "高度待核",
        "access": "依原答线索核查获取条件",
        "detail": "通量塔 · 高度待核。参考点来自回答里的位置链接，不能代替台站坐标表。",
        "source": "亚马逊观测 · 通量塔",
        "line": 43,
        "quote": "K34 tower observations (Pedruzo-Bagazgoitia et al., 2022)",
        "url": "https://doi.org/10.5281/zenodo.6582524",
        "point": [
          -60.2092,
          -2.6089
        ],
        "anchor": "pK34",
        "spatial": {
          "body": "earth",
          "geometry": "reference",
          "source": 43
        },
        "identity": "https://doi.org/10.5281/zenodo.6582524",
        "inText": true
      },
      {
        "name": "S-band",
        "role": "雷达",
        "kind": "观测",
        "spec": "三维格点",
        "status": "覆盖待核",
        "access": "依原答线索核查获取条件",
        "detail": "雷达 · 覆盖待核。参考点来自回答里的位置链接，不能代替台站坐标表。",
        "source": "亚马逊观测 · 雷达",
        "line": 54,
        "quote": "GoAmazon2014/5 Three-dimensional Gridded S-band Reflectivity and Radial Velocity",
        "url": "https://doi.org/10.5439/1459573",
        "point": [
          -59.9805,
          -2.5486834
        ],
        "anchor": "pGridded",
        "spatial": {
          "body": "earth",
          "geometry": "reference",
          "source": 54
        },
        "identity": "https://doi.org/10.5439/1459573",
        "inText": true
      }
    ],
    "geo": {
      "lon": -60.3,
      "lat": -2.9,
      "zoom": 13,
      "caption": "资料参考点 · 未提供覆盖边界"
    },
    "ask": "使用这些资料前还需核对什么？",
    "reply": "参考点来自回答里的位置链接，不能代替台站坐标表。",
    "family": "assertion_lib",
    "body": "<h2 id=\"part-0\">一、先对齐口径</h2>\n<p>你要做的是<strong>亚马逊中部（Manaus 周边）1–10 km 陆面/天气模式评估</strong>，所用加强观测期数据来自 <strong>GOAmazon2014/15（Observations and Modeling of the Green Ocean Amazon）</strong>：两个加强观测期分别为 IOP1 2014-02-22～03-23（湿季）和 IOP2 2014-09-06～10-04（干季），此外还存在 2014–2015 年的连续观测。模式评估常用的核心站点包括 <strong>T3 牧场站、MAO/Manaus 机场站和 MAOS/Manacapuru 站</strong>。</p>\n<p>总体判断：<strong>温湿风、辐射的地面真值主要在 ARM 归档；降水以 SIPAM Manaus S 波段雷达为主、雨量计与卫星降水为辅；30 m 地形用 SRTM/NASADEM；500 m 土地覆盖用 MODIS MCD12Q1 取 2014 年。</strong> 这些数据基本都能公开获取，但多数需要免费注册。主要风险有三点：点观测对 1–10 km 网格的代表性误差；SRTM 为 2000 年获取、在亚马逊有林冠偏差；MCD12Q1 为 500 m 混合像元，且需注意年份选 2014 而非最新年份。</p>\n<button aria-label=\"在画布展开表格 1\" class=\"rc-link r6-expand\" data-r=\"raw:0\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>需求</th>\n<th>首选数据</th>\n<th>时空规格</th>\n<th>获取入口</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>近地面温湿风</td>\n<td>ARM GOAmazon2014/5 地面气象（T3/MAO/MAOS）+ BBSS 探空 + K34 通量塔</td>\n<td>站点分钟级；探空约 6 h</td>\n<td>ARM ADC（免费账号）、Zenodo</td>\n</tr>\n<tr>\n<td>辐射</td>\n<td>ARM 地面辐射计（T3/MAO）</td>\n<td>站点分钟级</td>\n<td>ARM ADC</td>\n</tr>\n<tr>\n<td>降水</td>\n<td>SIPAM Manaus S 波段雷达雨强/反射率；ARM 雨量计；IMERG/CHIRPS</td>\n<td>2.5 km 逐时；0.1°/0.05°</td>\n<td>ARM ADC、NASA GPM、CHC</td>\n</tr>\n<tr>\n<td>30 m 地形</td>\n<td>NASADEM / SRTMGL1（1 弧秒）</td>\n<td>30 m，静态</td>\n<td>哈纳数据、OpenTopography、LP DAAC</td>\n</tr>\n<tr>\n<td>500 m 土地覆盖</td>\n<td>MODIS MCD12Q1 v061（2014 年）</td>\n<td>500 m，逐年</td>\n<td>哈纳数据、GEE、LP DAAC</td>\n</tr>\n</tbody>\n</table></div>\n<hr/>\n<h2 id=\"part-1\">二、近地面温湿风、辐射、降水</h2>\n<h3 id=\"part-2\">2.1 核心：ARM GoAmazon2014/5 归档</h3>\n<p>Campaign datasets for Observations and Modeling of the Green Ocean Amazon (GOAMAZON)</p>\n<ul>\n<li><strong>是什么</strong>：ARM 的 GOAmazon2014/5 综合观测集合，覆盖 Manaus 周边 T3 站点、MAO/MAOS 站点及 G1 飞机；包含近地面气象、辐射、云、气溶胶等要素。这是做 1–10 km 模式评估时最直接的“地面真值”来源。</li>\n<li><strong>怎么拿</strong>：在 <strong>ARM Data Discovery</strong>（adc.arm.gov/discovery）按 <code>site = T3 / MAO / MAOS</code> 和 <code>datastream</code> 检索 surface meteorology（MET）、sonde、radiometer 类数据流；需要注册免费 ARM 账号并接受数据使用条款。各站点观测时段不完全一致，<strong>不要把 T3 的连续时段当成全流域连续</strong>。</li>\n<li><strong>注意</strong>：ARM 时间通常为 UTC，做日变化分析前统一到当地时（UTC−4）或 LST。</li>\n</ul>\n<p class=\"r5-record\" data-i=\"0\" id=\"ref-0\"><strong><button aria-label=\"预览 ARM BBSS\" class=\"rc-inline r6-title\" data-i=\"0\" data-r=\"inline:0\" type=\"button\">探空（温度、湿度、风廓线）</button></strong>：\nARM Balloon-borne sounding system (BBSS)@@ROW0@@</p>\n<ul>\n<li>提供 T3 站的研究型探空，约 01:30/07:30/13:30/19:30 LST 四次/日，含风、气压、温度、RH；适合评估边界层结构和低层风场。</li>\n</ul>\n<p class=\"r5-record\" data-i=\"1\" id=\"ref-1\"><strong>通量塔温湿风（补充）</strong>：\n<button aria-label=\"预览 K34\" class=\"rc-inline r6-title\" data-i=\"1\" data-r=\"inline:1\" type=\"button\">K34</button> tower observations (Pedruzo-Bagazgoitia et al., 2022)@@ROW1@@</p>\n<ul>\n<li>Cuieiras 保护区 K34 塔，30 分钟平均通量与超声风温湿，冠层以上 48.2 m，并含冠层内多层风观测；适合评估森林下垫面的湍流与近地层结构。</li>\n</ul>\n<h3 id=\"part-3\">2.2 辐射</h3>\n<ul>\n<li>与温湿风同属 <strong>ARM GOAmazon2014/5 归档</strong>：T3/MAO 的宽带短波/长波、下行/上行辐射计数据流，分钟级。做模式评估时建议区分<strong>晴空/全天空</strong>，并检查仪器是否受降水污染。</li>\n<li>若需要格点辐射做强迫或大尺度对照，可用 ERA5/ERA5-Land 的下行短波/长波，但<strong>不能替代地面观测</strong>。</li>\n</ul>\n<h3 id=\"part-4\">2.3 降水</h3>\n<p class=\"r5-record\" data-i=\"2\" id=\"ref-2\"><strong>雷达（首选）</strong>：\nGoAmazon2014/5 Three-dimensional Gridded <button aria-label=\"预览 S-band\" class=\"rc-inline r6-title\" data-i=\"2\" data-r=\"inline:2\" type=\"button\">S-band</button> Reflectivity and Radial Velocity@@ROW2@@</p>\n<ul>\n<li>SIPAM Manaus S 波段雷达三维反射率与径向速度，<strong>2 km 水平、500 m 垂直、12 分钟体扫</strong>，适合做对流结构、降水日变化和模式雷达回波对比。</li>\n</ul>\n<p><strong>雷达反演雨强</strong>：</p>\n<ul>\n<li>GoAmazon2014/5 Rain Rates from the SIPAM Manaus S-band Radar，DOI <code>10.5439/1459578</code>，<strong>2.5 km CAPPI、逐小时平均</strong>，Z–R 关系为 <code>Z = 174.8·R^1.56</code>。适合直接做 1–10 km 网格的降水评估；注意固定 Z–R 在强降水下不确定性较大。</li>\n</ul>\n<p><strong>雨量计与格点降水（补充/验证）</strong>：</p>\n<ul>\n<li>ARM 站点雨量计/雨滴谱仪（随 campaign 归档）。</li>\n<li><strong>GPM IMERG</strong>（0.1°、半小时/逐日，2014–2015 Final Run）：适合大范围降水背景与模式降水场对照。</li>\n<li><strong>CHIRPS v2.0</strong>（0.05°、逐日）：适合日尺度、月尺度降水气候态评估。</li>\n<li><strong>CAMELS-BR</strong>（Zenodo <code>10.5281/zenodo.3709337</code>）：巴西 11,853 个雨量计的逐日观测，可用于站点级独立验证；注意它是流域/站点尺度，不是格点产品。</li>\n</ul>\n<blockquote>\n<p>降水评估的关键点：雷达 2.5 km 与模式 1–10 km 网格尺度接近，但仍需先做栅格重采样与时间平均一致化；雨量计是点尺度，建议用多个站点做面积平均后再与网格比较。</p>\n</blockquote>\n<hr/>\n<h2 id=\"part-5\">三、30 m 地形数据（DEM）</h2>\n<p><strong>首选（站内可直接查）</strong>：</p>\n<ul>\n<li>NASADEM SRTM Image Mosaic Global 1 arc second V001：1 弧秒（赤道约 30 m），基于 SRTM 重处理，含 ICESat GLAS 控制点与 void 填充。</li>\n<li>NASA Shuttle Radar Topography Mission Global 1 arc second V003：经典 SRTMGL1 V003，1 弧秒约 30 m，HGT 分幅，void 已填补。</li>\n<li>SRTM Global (OpenTopography)：OpenTopography 提供 SRTM V3 的 1 弧秒与 3 弧秒产品，可按流域范围裁剪下载。</li>\n</ul>\n<p><strong>备选/交叉验证</strong>：</p>\n<ul>\n<li><strong>ALOS AW3D30</strong>（JAXA，30 m）：PRISM 立体像对，部分地区比 SRTM 更贴近真实地表。</li>\n<li><strong>Copernicus GLO-30</strong>（TanDEM-X，30 m）：全球 30 m，质量较高。</li>\n<li><strong>ASTER GDEM v3</strong>（30 m）：可作为补充，但噪声与条带问题更明显。</li>\n</ul>\n<p><strong>使用注意</strong>：</p>\n<ul>\n<li>SRTM 为 <strong>2000 年 2 月</strong>获取，亚马逊地区存在<strong>林冠高度偏差</strong>（C 波段对冠层穿透有限）；若模式地形代表“地表”而非“冠层顶”，建议与 AW3D30/GLO-30 对比，或参考 GEDI/ICESat 冠层高度做修正评估。</li>\n<li>统一垂直基准（SRTM 常用 EGM96，部分产品 EGM2008），并与模式 orography 基准一致。</li>\n<li>做 1–10 km 模式评估时，<strong>先把 30 m DEM 聚合/平滑到模式网格</strong>，避免把次网格地形起伏误当作模式误差。</li>\n</ul>\n<hr/>\n<h2 id=\"part-6\">四、500 m 土地覆盖</h2>\n<p><strong>首选</strong>：</p>\n<ul>\n<li>MODIS Land Cover Type Yearly Global 500m：MCD12Q1，500 m，逐年，IGBP <code>LC_Type1</code> 分类，GeoTIFF。</li>\n<li>官方入口：<strong>NASA LP DAAC</strong>（lpdaac.usgs.gov，需 Earthdata 登录）或 <strong>Google Earth Engine</strong>（<code>MODIS/061/MCD12Q1</code>）。</li>\n</ul>\n<p><strong>关键提醒</strong>：站内条目描述的是 2023 年示例；做 <strong>2014–2015 评估必须取 2014 年（或 2015 年）图层</strong>。MCD12Q1 自 2001 年起逐年，2014 年层在 LP DAAC/GEE 均可获取。</p>\n<p><strong>备选/更高分辨率</strong>：</p>\n<ul>\n<li><strong>MapBiomas</strong>（巴西，30 m，逐年 1985–present）：对亚马逊毁林、牧场扩张的刻画优于 500 m MODIS，适合做土地覆盖敏感性试验或一致性检查。</li>\n<li><strong>ESA CCI Land Cover</strong>（300 m，逐年）：全球一致，便于跨区域比较。</li>\n<li>ESA WorldCover（10 m，2020/2021）：分辨率更高，但<strong>没有 2014 年</strong>，只能用于现状对照，不能替代 2014 年土地覆盖。</li>\n</ul>\n<p><strong>使用注意</strong>：</p>\n<ul>\n<li>500 m 像元在森林—牧场过渡带混合严重；模式评估时建议把 IGBP 类重映射到模式的 PFT/下垫面类型，并检查 <strong>2014 与 2015 年是否有明显变化</strong>。</li>\n<li>土地覆盖是静态输入时，需明确用的是哪一年；用 2020/2021 年产品评估 2014–2015 会引入人为偏差。</li>\n</ul>\n<hr/>\n<h2 id=\"part-7\">五、获取顺序与落地建议</h2>\n<p><strong>建议按 P0 → P1 推进：</strong></p>\n<ul>\n<li>\n<p><strong>P0（最小可用组合）</strong></p>\n<ol>\n<li>ARM GOAmazon2014/5：T3/MAO/MAOS 地面气象 + 辐射计 + BBSS 探空；</li>\n<li>SIPAM 雷达雨强（2.5 km 逐时）；</li>\n<li>NASADEM/SRTMGL1 30 m DEM；</li>\n<li>MODIS MCD12Q1 <strong>2014 年</strong> 500 m 土地覆盖。</li>\n</ol>\n</li>\n<li>\n<p><strong>P1（增强与独立验证）</strong></p>\n<ol>\n<li>K34 通量塔（湍流/能量平衡）；</li>\n<li>GPM IMERG / CHIRPS（大范围降水对照）；</li>\n<li>CAMELS-BR 雨量计（站点独立验证）；</li>\n<li>MapBiomas 30 m（土地覆盖敏感性）；</li>\n<li>ALOS AW3D30 / Copernicus GLO-30（地形交叉验证）。</li>\n</ol>\n</li>\n</ul>\n<p><strong>处理顺序建议</strong>：</p>\n<ol>\n<li>先统一<strong>时空基准</strong>：UTC→当地时；DEM 垂直基准；土地覆盖年份。</li>\n<li>把点观测按模式网格做<strong>面积平均/最近邻+高程订正</strong>，不要用单点直接对网格中心。</li>\n<li>降水先统一到相同时间窗（逐时/逐日）和相同网格（1–10 km），再算偏差、RMSE、日变化相位。</li>\n<li>辐射做晴空筛选，分别评估晴空与全天空。</li>\n<li>DEM 先聚合到模式网格再比较，避免次网格地形噪声。</li>\n<li>土地覆盖重分类到模式 PFT，并记录所用年份与分类体系。</li>\n</ol>\n<p><strong>获取障碍提示</strong>：ARM 需免费账号并接受数据使用条款；LP DAAC/Earthdata 需注册；OpenTopography 批量下载可能需账号；GEE 需 Google 账号；Zenodo/CHIRPS/MapBiomas 基本开放。若只需快速起步，优先用站内 NASADEM、SRTMGL1 和 MODIS 500 m 条目，再补 ARM 与雷达数据。</p>\n<p>如果你告诉我<strong>具体评估域（经纬度范围）和模式网格分辨率</strong>，我可以进一步把上述数据筛到对应图幅/站点，并给出按变量对齐的下载清单。</p>\n",
    "rank": 6,
    "loc": [
      5,
      0,
      0
    ],
    "countTables": 1,
    "spaceInfo": "图中仅标三个观测参考点"
  },
  "208": {
    "id": "208",
    "label": "电离层层析",
    "title": "多源时间对齐",
    "scope": "南北纬 40° 之间",
    "period": "2021—2023",
    "q": "我在做2021-2023年南北纬40°之间电离层电子密度三维层析，需要逐小时、掩星廓线垂直分辨率约1–2 km、TEC精度约几个TECU的地基GNSS总电子含量和低轨掩星电子密度廓线，应该去哪些公开数据平台下载？",
    "time": "95.99s",
    "answer": "斜向 TEC 约束射线路径，掩星剖面补充垂向信息。两种观测都要先检查每小时的采样密度。",
    "note": "输出网格的时间步长不能证明观测逐时完整。",
    "steps": [
      "限定对象 · 南北纬 40° 之间",
      "整理 3 条记录 · 多源时间对齐",
      "输出网格的时间步长不能证明观测逐时完整。"
    ],
    "rows": [
      {
        "name": "Madrigal",
        "role": "射线积分",
        "kind": "观测",
        "spec": "20–30 s",
        "status": "站点待核",
        "access": "依原答线索核查获取条件",
        "detail": "射线积分 · 站点待核。输出网格的时间步长不能证明观测逐时完整。",
        "source": "电离层层析 · 射线积分",
        "line": 29,
        "quote": "地基 GNSS 斜 TEC（LOS/sTEC）  ·  层析主观测（射线积分）  ·  MIT/CEDAR Madrigal  ·  20–30 s，逐接收机  ·  P0",
        "url": "",
        "point": null,
        "anchor": "r0",
        "identity": "208/29/Madrigal",
        "inText": true
      },
      {
        "name": "GPS-TEC",
        "role": "背景场",
        "kind": "辅助",
        "spec": "5 min · 0.5°",
        "status": "网格",
        "access": "依原答线索核查获取条件",
        "detail": "背景场 · 网格。输出网格的时间步长不能证明观测逐时完整。",
        "source": "电离层层析 · 背景场",
        "line": 30,
        "quote": "地基 GNSS 垂直 TEC 网格  ·  背景场、初值、交叉检验  ·  ISEE Nagoya GPS-TEC  ·  5 min，0.5°×0.5°  ·  P0",
        "url": "",
        "point": null,
        "anchor": "r1",
        "identity": "208/30/GPS-TEC",
        "inText": true
      },
      {
        "name": "COSMIC-2",
        "role": "垂向约束",
        "kind": "观测",
        "spec": "约 1 km",
        "status": "事件采样",
        "access": "依原答线索核查获取条件",
        "detail": "垂向约束 · 事件采样。输出网格的时间步长不能证明观测逐时完整。",
        "source": "电离层层析 · 垂向约束",
        "line": 33,
        "quote": "低轨掩星电子密度廓线  ·  三维层析的垂直约束/初值  ·  COSMIC-2 CDAAC（ionPrf）  ·  事件采样，约 1 km 网格  ·  P0",
        "url": "",
        "point": null,
        "anchor": "r4",
        "identity": "208/33/COSMIC-2",
        "inText": true
      }
    ],
    "geo": null,
    "ask": "使用这些资料前还需核对什么？",
    "reply": "输出网格的时间步长不能证明观测逐时完整。",
    "family": "assertion_lib",
    "body": "<h2 id=\"part-0\">一、先给结论</h2>\n<p>这套数据在 2021–2023 年有成熟的公开来源，而且<strong>时机和纬度带特别合适</strong>：FORMOSAT-7/COSMIC-2 的轨道倾角为 24°，掩星电子密度廓线正好覆盖低纬到中纬约 ±40°，与你南北纬 40° 的层析区域高度吻合，是这一时段该纬度带最合适的数据源。</p>\n<p>但有一个关键取舍先说明：</p>\n<ul>\n<li><strong>做三维层析，地基 TEC 不要只依赖 IGS 的 GIM 网格产品</strong>。GIM 的时间分辨率为 1–2 h、空间分辨率为 2.5°×5°，作为背景场和外部约束可以，但作为层析主观测的射线数量与几何信息不够。真正合适的是<strong>逐接收机、逐卫星的斜 TEC（LOS slant TEC）</strong>，并带上穿刺点经纬度、方位角、仰角。</li>\n<li><strong>“几个 TECU”要区分绝对精度与相对精度</strong>。GIM 绝对精度量级约 2–8 TECU；载波相位平滑后的单条 sTEC 相对精度可到亚 TECU，但绝对水平依赖 DCB/卫星偏差改正。若目标是几 TECU 的绝对 TEC，GIM 可用；若要高精度层析反演，建议用 LOS sTEC 自建观测方程。</li>\n</ul>\n<p>下面按“能直接下载什么、在哪下、怎么用”展开。</p>\n<hr/>\n<h2 id=\"part-1\">二、数据全景（先看这张地图）</h2>\n<button aria-label=\"在画布展开表格 1\" class=\"rc-link r6-expand\" data-r=\"raw:0\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>类别</th>\n<th>作用</th>\n<th>首选源</th>\n<th>时间/空间分辨率</th>\n<th>优先级</th>\n</tr>\n</thead>\n<tbody>\n<tr class=\"r5-record\" data-i=\"0\" id=\"ref-0\">\n<td>地基 GNSS 斜 TEC（LOS/sTEC）@@ROW0@@</td>\n<td>层析主观测（射线积分）</td>\n<td>MIT/CEDAR <button aria-label=\"预览 Madrigal\" class=\"rc-inline r6-title\" data-i=\"0\" data-r=\"inline:0\" type=\"button\">Madrigal</button></td>\n<td>20–30 s，逐接收机</td>\n<td><strong>P0</strong></td>\n</tr>\n<tr class=\"r5-record\" data-i=\"1\" id=\"ref-1\">\n<td>地基 GNSS 垂直 TEC 网格@@ROW1@@</td>\n<td>背景场、初值、交叉检验</td>\n<td>ISEE Nagoya <button aria-label=\"预览 GPS-TEC\" class=\"rc-inline r6-title\" data-i=\"1\" data-r=\"inline:1\" type=\"button\">GPS-TEC</button></td>\n<td>5 min，0.5°×0.5°</td>\n<td><strong>P0</strong></td>\n</tr>\n<tr>\n<td>IGS 全球电离层图 GIM/IONEX</td>\n<td>背景、约束、外部校验</td>\n<td>IGS / CDDIS</td>\n<td>1–2 h，2.5°×5°</td>\n<td>P1</td>\n</tr>\n<tr>\n<td>原始 GNSS 观测（RINEX）</td>\n<td>自算 sTEC、统一 DCB 处理</td>\n<td>CDDIS、区域网</td>\n<td>30 s / 1 s</td>\n<td>P1</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"2\" id=\"ref-2\">\n<td>低轨掩星电子密度廓线@@ROW2@@</td>\n<td>三维层析的垂直约束/初值</td>\n<td><button aria-label=\"预览 COSMIC-2\" class=\"rc-inline r6-title\" data-i=\"2\" data-r=\"inline:2\" type=\"button\">COSMIC-2</button> CDAAC（ionPrf）</td>\n<td>事件采样，约 1 km 网格</td>\n<td><strong>P0</strong></td>\n</tr>\n<tr>\n<td>电离图/垂测</td>\n<td>底部电子密度锚定与校验</td>\n<td>GIRO / DIDBase</td>\n<td>5–15 min</td>\n<td>P1</td>\n</tr>\n<tr>\n<td>空间天气指数</td>\n<td>分层/筛选磁静日</td>\n<td>OMNIWeb、GFZ</td>\n<td>1 min–1 h</td>\n<td>P2</td>\n</tr>\n</tbody>\n</table></div>\n<hr/>\n<h2 id=\"part-2\">三、地基 GNSS TEC：去哪里下载</h2>\n<h3 id=\"part-3\">P0-1　MIT/CEDAR Madrigal（最适合层析）</h3>\n<ul>\n<li><strong>是什么</strong>：MIT Haystack 维护的 GNSS TEC 数据库，提供两类产品——<strong>逐接收机视线方向 slant TEC</strong>（约每 20–30 s 一条，含接收机/卫星 ID、穿刺点高度/经纬度、方位角、仰角）和 <strong>1°×1°、5 min 的垂直 TEC 网格</strong>；自 2000 年起持续。</li>\n<li><strong>为什么适合你</strong>：层析需要的是“射线—体素”的积分观测，Madrigal 的 LOS 产品直接给出每条射线的几何与 sTEC，省去自己从 RINEX 反演的大量工作。</li>\n<li><strong>入口</strong>：<code>https://cedar.openmadrigal.org/</code>（FTP 式入口在 <code>/ftp/</code>，选 “World-wide GNSS Receiver Network”；提供 Python/IDL/MATLAB API 与 <code>globalDownload</code> 批量下载）。无需事先许可，但须遵守 CEDAR Rules of the Road，并与数据所属机构提前沟通用途。</li>\n<li><strong>注意</strong>：LOS 文件体积很大（HDF5），三年全球数据量可观，建议按需裁剪经纬度/时段。</li>\n</ul>\n<h3 id=\"part-4\">P0-2　ISEE Nagoya 全球 GPS-TEC 数据库</h3>\n<ul>\n<li><strong>是什么</strong>：日本名古屋大学 ISEE 的全球 GNSS-TEC 产品，<strong>0.5°×0.5°、5 min</strong>，覆盖 2000 年至今，全球经纬度。</li>\n<li><strong>用途</strong>：作为层析的背景 vTEC 场、初值和时间插值基准，下载轻量、上手快。</li>\n<li><strong>入口</strong>：<code>https://stdb2.isee.nagoya-u.ac.jp/GPS/GPS-TEC/GLOBAL/</code>（免费）。</li>\n</ul>\n<h3 id=\"part-5\">P1-1　IGS GIM / IONEX（CDDIS）</h3>\n<ul>\n<li><strong>是什么</strong>：IGS 电离层工作组组合的全球垂直 TEC 图，IONEX 格式；final 约 2 h 采样、2.5°×5°，延迟约 11 天；rapid &lt;24 h。单个分析中心分辨率更高（CODE 1 h、CAS 约 30 min、WHU 2 h，实时产品可到分钟级）。</li>\n<li><strong>用途</strong>：外部独立校验、背景约束、填补层析网格边缘。<strong>不建议作为层析唯一 TEC 源</strong>（时空分辨率偏粗）。</li>\n<li><strong>入口</strong>：NASA CDDIS（需 Earthdata 登录）<code>https://cddis.nasa.gov/Data_and_Derived_Products/index.html</code>；IGS 电离层工作组 <code>https://igs.org/wg/ionosphere/</code>。站内也已收录高采样 GNSS 观测产品：CDDIS GNSS High-Rate Sub-Hourly Data Product（1 s 采样、15 min 分块，可用于自算高精度 sTEC）。</li>\n</ul>\n<h3 id=\"part-6\">P1-2　原始 RINEX 自算（需要完全掌控 DCB 时）</h3>\n<ul>\n<li><strong>来源</strong>：CDDIS（IGS 全球网，30 s/1 s）；区域加密网——美洲 UNAVCO/EarthScope、欧洲 EUREF、东亚 CMONOC/中国子午工程、日本 GEONET。</li>\n<li><strong>适用</strong>：你要统一处理接收机/卫星 DCB、做载波相位平滑、或补充区域高密度射线时。代价是数据量大、处理链长。</li>\n<li><strong>注意</strong>：若只用 GIM，不同分析中心解算策略不同会带来系统偏差；自算可避免跨源不一致。</li>\n</ul>\n<h3 id=\"part-7\">区域补充（可选）</h3>\n<ul>\n<li><strong>欧洲/地中海</strong>：INGV eSWua TEC（2018 年至今，IONORING 0.1° 原生网格，开放获取）。</li>\n<li><strong>东亚/中国</strong>：CMONOC、子午工程、WDC for Geophysics Beijing；ISEE 也聚合了中国及周边台站。</li>\n</ul>\n<hr/>\n<h2 id=\"part-8\">四、低轨掩星电子密度廓线：核心是 COSMIC-2</h2>\n<h3 id=\"part-9\">P0　FORMOSAT-7/COSMIC-2 <code>ionPrf</code>（UCAR CDAAC）</h3>\n<ul>\n<li><strong>是什么</strong>：COSMIC-2 六级卫星星座的 Level-2 电离层掩星产品，<code>ionPrf</code> 给出电子密度随高度的廓线（约 80–800 km），<strong>全球约 4000–5000 条/天</strong>，原生高度网格约 1 km。</li>\n<li><strong>覆盖</strong>：24° 倾角，主要覆盖<strong>低纬至中纬约 ±40°</strong>——正好是你的研究带；这也是 2021–2023 该带掩星采样最密的数据源。</li>\n<li><strong>分辨率与误差</strong>：高度网格约 1 km，但受 Abel 反演与电离层水平梯度影响，<strong>有效垂直分辨率在 F 区大致 1–3 km，E 区更差</strong>；低层可能出现负值，需按质量控制字段剔除。</li>\n<li><strong>入口</strong>：<code>https://data.cosmic.ucar.edu/gnss-ro/cosmic2/</code>，说明与格式见 CDAAC <code>https://cdaac-www.cosmic.ucar.edu/</code>。免费，需注册账号并接受 UCAR 使用条款。数据格式 netCDF。</li>\n<li>关联数据集：COSMIC-2 Data Products</li>\n</ul>\n<h3 id=\"part-10\">P1　补充掩星源（增加采样与独立校验）</h3>\n<ul>\n<li><strong>Spire / PlanetiQ 商业 RO</strong>：经 NOAA 数据采购，<code>ionPrf</code> 也由 CDAAC 处理分发（<code>data.cosmic.ucar.edu/gnss-ro/planetiq/noaa/</code> 等目录），可显著增加事件数。</li>\n<li><strong>MetOp GRAS（EUMETSAT）、Sentinel-6、FY-3 GNOS（中国 NSMC）</strong>：可作为独立掩星源交叉验证，尤其填补 COSMIC-2 边缘。</li>\n<li><strong>COSMIC-1</strong>：2006–2020 年任务，2021 年后基本无有效数据，<strong>不能作为 2021–2023 的主源</strong>，仅历史对比用（垂直分辨率约 1 km）。\n<ul>\n<li>关联数据集：COSMIC-1 Data Products</li>\n</ul>\n</li>\n</ul>\n<hr/>\n<h2 id=\"part-11\">五、辅助与校验数据（决定反演可信度）</h2>\n<ul>\n<li><strong>垂测电离图（GIRO / DIDBase）</strong>：全球 60+ Digisonde 站，提供 foF2、hmF2、底部电子密度剖面（5–15 min）。用途：锚定层析底部、约束 F2 峰、独立验证。入口 <code>https://giro.uml.edu/</code>；须遵守 Rules of the Road（致谢/共同作者条款）。</li>\n<li><strong>欧洲 DIAS</strong>：欧洲电离层垂测网，作为 GIRO 的区域补充。</li>\n<li><strong>IRI-2020 / IRI-Plas</strong>：背景模型，给层析初值与顶部外推。</li>\n<li><strong>空间天气指数</strong>：F10.7、Kp、Dst、SYM-H（OMNIWeb、GFZ），用于划分磁静/扰动时段、分层统计。</li>\n<li><strong>Swarm 在轨电子密度</strong>：顶部/沿轨原位 Ne，可校验层析顶部边界。</li>\n<li><strong>eSWua TEC</strong>：Electronic Space Weather upper atmosphere database (eSWua) - Total Electron Content (TEC) data</li>\n</ul>\n<hr/>\n<h2 id=\"part-12\">六、边界、坑与获取障碍</h2>\n<ol>\n<li><strong>GIM 的“逐小时”是插值而非原生</strong>：IGS 组合 final GIM 原生 2 h，1 h 需插值或用单个分析中心产品；空间 2.5°×5° 对精细体素偏粗。</li>\n<li><strong>COSMIC-2 只到 ±40°</strong>：你的研究带正好在上限，边缘（±35°–40°）采样会变稀；不要把其外推当作有观测。</li>\n<li><strong>垂直分辨率预期管理</strong>：<code>ionPrf</code> 是 1 km 网格，但有效分辨率受 Abel 反演限制，通常 2–3 km；若论文要求“1–2 km”，需在方法中明确说明并做平滑/正则化。</li>\n<li><strong>绝对 TEC 依赖偏差改正</strong>：接收机与卫星 DCB、天线相位中心、海洋潮汐负荷等都会引入系统项；跨分析中心混用会破坏一致性。</li>\n<li><strong>数据体量与授权</strong>：Madrigal LOS 与 CDDIS 1 s RINEX 都是 TB 级；CDDIS 需 Earthdata 账号，CDAAC 需注册，GIRO 有致谢/共同作者条款。</li>\n<li><strong>2021–2023 处于太阳活动上升段</strong>：磁暴期数据缺测与闪烁导致的相位失锁会增多，需按 Kp/Dst 分层并做质量控制。</li>\n</ol>\n<hr/>\n<h2 id=\"part-13\">七、落地建议（最小可用组合与流程）</h2>\n<p><strong>最小可用数据组合（建议先跑通）</strong></p>\n<ol>\n<li>Madrigal LOS slant TEC（全球，逐射线几何）→ 层析观测方程；</li>\n<li>ISEE GPS-TEC（0.5°×0.5°、5 min）→ 背景 vTEC 与初值；</li>\n<li>COSMIC-2 <code>ionPrf</code>（±40°）→ 垂直廓线约束/初值；</li>\n<li>GIRO 电离图（foF2、hmF2）→ 底部锚定与独立校验。</li>\n</ol>\n<p><strong>推荐处理顺序</strong></p>\n<ol>\n<li>统一时间基准（UTC）与高度基准，建立体素网格（经度×纬度×高度×小时）；</li>\n<li>由 LOS sTEC 计算每条射线的路径矩阵（含穿刺点与仰角），剔除低仰角与闪烁污染；</li>\n<li>用 ISEE/GIM 生成背景电子密度场，用 <code>ionPrf</code> 提供垂直形状约束；</li>\n<li>联合反演（TEC 层析 + 掩星 + 垂测约束），加平滑/正则化；</li>\n<li>用垂测 foF2/hmF2 与留出掩星廓线做独立验证。</li>\n</ol>\n<p><strong>量级估算（按口径说明）</strong></p>\n<ul>\n<li>COSMIC-2：约 4000–5000 廓线/天，三年约 4–5×10⁶ 条，筛选后可用比例视质量控制而定；</li>\n<li>Madrigal LOS：全球逐接收机、20–30 s 一条，三年原始量达 TB 级，建议按 ±40°、目标经度段与时段裁剪；</li>\n<li>GIM：单日 IONEX 文件 MB 级，三年可全量下载，成本低。</li>\n</ul>\n<p>如果你告诉我具体经度扇区（如东亚、欧洲或全球均匀）和体素高度范围/分辨率，我可以进一步把“哪些台站网+哪些掩星源”收缩成一份可执行的下载清单与目录结构。</p>\n<p><strong>一句话总结</strong>：<strong>地基用 MIT/CEDAR Madrigal 的 LOS sTEC（配合 ISEE 的 5 min vTEC 和 IGS GIM 做背景/校验），掩星用 UCAR CDAAC 的 COSMIC-2 <code>ionPrf</code>，垂测用 GIRO/DIDBase 做锚定</strong>——这是 2021–2023 年 ±40° 电离层三维层析最直接、公开、可复现的组合。</p>\n",
    "flow": "text",
    "rank": 7,
    "loc": [
      0,
      3,
      0
    ],
    "countTables": 1,
    "spaceInfo": "3 个零点待核，未自动定位"
  },
  "314": {
    "id": "314",
    "label": "地震炮集",
    "title": "近似匹配",
    "scope": "二维陆地地震",
    "period": "采样与道距",
    "q": "研究二维陆地反射地震数据插值算法测试，想找公开数据，要求有高密度完整道集、可人工抽稀成规则/不规则缺失道，时间采样约1 ms、道间距约12.5 m，全球范围哪些数据门户能下载？",
    "time": "187.69s",
    "answer": "先分清接收点间距和共中心点间距。Utah FORGE 的 12.5 m 指后者。",
    "note": "选定炮集后仍需回到道头核对采样和几何。",
    "steps": [
      "限定对象 · 二维陆地地震",
      "整理 3 条记录 · 近似匹配",
      "选定炮集后仍需回到道头核对采样和几何。"
    ],
    "rows": [
      {
        "name": "Utah FORGE",
        "role": "道距核查",
        "kind": "备选",
        "spec": "1 ms · 25 m",
        "status": "接收点",
        "access": "依原答线索核查获取条件",
        "detail": "道距核查 · 接收点。选定炮集后仍需回到道头核对采样和几何。",
        "source": "地震炮集 · 道距核查",
        "line": 33,
        "quote": "Utah FORGE（DOE GDR / OpenEI）  ·  美国犹他  ·  1 ms；2D 接收 25 m、CDP 12.5 m；3D 50 m、CDP 25 m  ·  是，uncorrelated/correlated SEG-Y  ·  免费直接下载  ·  ★★★★★",
        "url": "",
        "point": null,
        "anchor": "r0",
        "identity": "314/33/Utah FORGE",
        "inText": true
      },
      {
        "name": "NLOG",
        "role": "炮集申请",
        "kind": "备选",
        "spec": "2 ms · 5 m",
        "status": "需申请",
        "access": "依原答线索核查获取条件",
        "detail": "炮集申请 · 需申请。选定炮集后仍需回到道头核对采样和几何。",
        "source": "地震炮集 · 炮集申请",
        "line": 34,
        "quote": "NLOG / SCAN  ·  荷兰  ·  2 ms；接收 5 m、CMP 2.5 m、炮 60 m、10 s  ·  处理成果免费；raw/prestack 需申请  ·  免费 + 申请  ·  ★★★★★",
        "url": "",
        "point": null,
        "anchor": "r1",
        "identity": "314/34/NLOG",
        "inText": true
      },
      {
        "name": "XSoDEx",
        "role": "接收几何",
        "kind": "备选",
        "spec": "接收 10 m",
        "status": "参数待核",
        "access": "依原答线索核查获取条件",
        "detail": "接收几何 · 参数待核。选定炮集后仍需回到道头核对采样和几何。",
        "source": "地震炮集 · 接收几何",
        "line": 35,
        "quote": "GTK OpenFIRE / XSoDEx  ·  芬兰  ·  XSoDEx 接收 10 m、炮 20–40 m、CMP 5 m；FIRE 为深地壳  ·  是，shot gathers  ·  免费/申请  ·  ★★★★",
        "url": "",
        "point": null,
        "anchor": "r2",
        "identity": "314/35/XSoDEx",
        "inText": true
      }
    ],
    "geo": null,
    "ask": "使用这些资料前还需核对什么？",
    "reply": "选定炮集后仍需回到道头核对采样和几何。",
    "family": "assertion_lib",
    "body": "<h2 id=\"part-0\">先给判断</h2>\n<p>你的四项要求里，<strong>“二维陆地 + 原始/prestack 炮集 + 可人工抽稀”是刚需</strong>；但 <strong>“1 ms + 12.5 m”在公开数据中很少原生同时满足</strong>。公开的陆地反射数据大致分两类：</p>\n<ul>\n<li><strong>深地壳/油气</strong>：2–4 ms，25–50 m；</li>\n<li><strong>高分辨率地热/矿产/CO₂</strong>：1–2 ms，5–10 m。</li>\n</ul>\n<p>因此，没有一个门户能直接筛出“1 ms / 12.5 m / 完整炮集”的单一数据集。更可行的路线是：</p>\n<blockquote>\n<p><strong>1 ms 真实数据用 Utah FORGE；12.5 m 网格用 FORGE 2D CDP 或荷兰 SCAN 的 2.5 m CMP 抽稀；精确参数的可控实验用 OpenFWI 合成数据。</strong></p>\n</blockquote>\n<p>另外要先确认“12.5 m”指什么：若指 <strong>CDP bin</strong>，FORGE 2D 正好是 12.5 m；若指 <strong>炮集里的物理道间距</strong>，则公开数据多为 5–10 m 或 25 m，需要用高密度数据重采样/抽道到 12.5 m。</p>\n<hr/>\n<h2 id=\"part-1\">一、全球可下载门户总览</h2>\n<p>按“是否提供原始炮集、参数接近程度、获取难度”分三档。</p>\n<button aria-label=\"在画布展开表格 1\" class=\"rc-link r6-expand\" data-r=\"raw:0\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>门户 / 数据集</th>\n<th>地区</th>\n<th>原生采样与道间距</th>\n<th>原始炮集</th>\n<th>获取方式</th>\n<th>适配度</th>\n</tr>\n</thead>\n<tbody>\n<tr class=\"r5-record\" data-i=\"0\" id=\"ref-0\">\n<td><strong><button aria-label=\"预览 Utah FORGE\" class=\"rc-inline r6-title\" data-i=\"0\" data-r=\"inline:0\" type=\"button\">Utah FORGE</button></strong>（DOE GDR / OpenEI）@@ROW0@@</td>\n<td>美国犹他</td>\n<td><strong>1 ms</strong>；2D 接收 25 m、<strong>CDP 12.5 m</strong>；3D 50 m、CDP 25 m</td>\n<td>是，uncorrelated/correlated SEG-Y</td>\n<td>免费直接下载</td>\n<td>★★★★★</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"1\" id=\"ref-1\">\n<td><strong><button aria-label=\"预览 NLOG\" class=\"rc-inline r6-title\" data-i=\"1\" data-r=\"inline:1\" type=\"button\">NLOG</button> / SCAN</strong>@@ROW1@@</td>\n<td>荷兰</td>\n<td><strong>2 ms</strong>；接收 <strong>5 m</strong>、CMP <strong>2.5 m</strong>、炮 60 m、10 s</td>\n<td>处理成果免费；raw/prestack 需申请</td>\n<td>免费 + 申请</td>\n<td>★★★★★</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"2\" id=\"ref-2\">\n<td><strong>GTK OpenFIRE / <button aria-label=\"预览 XSoDEx\" class=\"rc-inline r6-title\" data-i=\"2\" data-r=\"inline:2\" type=\"button\">XSoDEx</button></strong>@@ROW2@@</td>\n<td>芬兰</td>\n<td>XSoDEx 接收 <strong>10 m</strong>、炮 20–40 m、CMP 5 m；FIRE 为深地壳</td>\n<td>是，shot gathers</td>\n<td>免费/申请</td>\n<td>★★★★</td>\n</tr>\n<tr>\n<td><strong>Geoscience Australia onshore</strong>（eCat）</td>\n<td>澳大利亚</td>\n<td>接收 <strong>10 m</strong>、炮 10/40 m、20 s</td>\n<td>是，raw + processed</td>\n<td>免费</td>\n<td>★★★★</td>\n</tr>\n<tr>\n<td><strong>SEG Wiki Open Data</strong></td>\n<td>全球目录</td>\n<td>Poland 25 m/50 m；Alaska 4 ms/33.5 m</td>\n<td>是，prestack</td>\n<td>免费</td>\n<td>★★★</td>\n</tr>\n<tr>\n<td><strong>NRCan LITHOPROBE</strong>（GeoGratis）</td>\n<td>加拿大</td>\n<td>2–4 ms，25–50 m</td>\n<td>是，raw digital data</td>\n<td>免费</td>\n<td>★★★</td>\n</tr>\n<tr>\n<td><strong>USGS NPR-A</strong>（ScienceBase）</td>\n<td>美国阿拉斯加</td>\n<td>4 ms，约 33.5 m</td>\n<td>是，unprocessed prestack</td>\n<td>免费</td>\n<td>★★</td>\n</tr>\n<tr>\n<td><strong>SARIG</strong>（南澳）</td>\n<td>澳大利亚</td>\n<td>2–4 ms，12.5–25 m CMP</td>\n<td>处理成果免费；raw 需申请</td>\n<td>免费/申请</td>\n<td>★★★（线极多）</td>\n</tr>\n<tr>\n<td><strong>GSQ Open Data</strong>（昆士兰）</td>\n<td>澳大利亚</td>\n<td>20 m 接收 / 30 m 炮（如 Camooweal 2019）</td>\n<td>SEG-Y 需请求交付</td>\n<td>请求</td>\n<td>★★★</td>\n</tr>\n<tr>\n<td><strong>UK NDR</strong>（NSTA）</td>\n<td>英国</td>\n<td>2D 处理成果免费；field SEG-D 需申请</td>\n<td>部分</td>\n<td>注册/申请</td>\n<td>★★（多为海上）</td>\n</tr>\n<tr>\n<td><strong>NOPIMS</strong></td>\n<td>澳大利亚海上</td>\n<td>2D SEG-Y</td>\n<td>是</td>\n<td>免费注册</td>\n<td>★（非陆地）</td>\n</tr>\n<tr>\n<td><strong>TerraNubis OSR</strong></td>\n<td>全球打包</td>\n<td>OpendTect 工程，2D/3D</td>\n<td>视项目</td>\n<td>免费</td>\n<td>★★★（省事）</td>\n</tr>\n</tbody>\n</table></div>\n<blockquote>\n<p>另外，<strong>Open Well Data</strong>（openwelldata.org）索引了 507 个公开地下数据源、79 个国家/地区，可作为找“某国 2D SEG-Y”的元目录，但它本身不托管数据。</p>\n</blockquote>\n<hr/>\n<h2 id=\"part-2\">二、最值得优先下载的几套数据</h2>\n<h3 id=\"part-3\">1. Utah FORGE：1 ms 真实数据首选</h3>\n<ul>\n<li>2017 年 11–12 月采集：约 17 km² 的 3D + 两条 4 km 的 2D 线（301、302）。</li>\n<li>3D：1,114 个炮点、1,741 个接收点，炮/检距 50 m，CDP 25 m。</li>\n<li>2D：每条 161 个接收点、4 km，约 <strong>25 m 接收点距</strong>；炮点与接收点同位置；<strong>CDP bin 12.5 m</strong>。</li>\n<li>反射数据以 <strong>1000 Hz（1 ms）采样、4 s 记录</strong>；提供 raw 与 initial-processed SEG-Y，3D 还分 uncorrelated/correlated shot gathers。</li>\n<li>免费、无需注册，是最接近“1 ms + 12.5 m（CDP）+ 原始炮集”的公开真实数据。</li>\n</ul>\n<p><strong>注意</strong>：2D 炮集里的物理道间距是 25 m，12.5 m 是分 bin 后的 CDP 间距；若你的插值算法在炮域做，需接受 25 m 的原始空间采样，或在 CDP 域做 12.5 m 插值。</p>\n<h3 id=\"part-4\">2. 荷兰 SCAN：5 m 高密度 + 2.5 m CMP，可干净抽到 12.5 m</h3>\n<ul>\n<li>46 条区域线 + 11–20 条局部线，约 1,837 km；接收 <strong>5 m</strong>、炮 60 m、记录 10 s、采样 <strong>2 ms</strong>。</li>\n<li>5 m 接收 + 60 m 炮形成 <strong>2.5 m 的 CMP 网格</strong>，因此 <strong>12.5 m = 每 5 个 CMP 取 1 个</strong>，抽稀关系非常干净。</li>\n<li>处理成果（PreSTM 等）可在 NLOG 免费下载；原始 field shots / prestack 需按 NLOG 流程申请，部分可能收费。</li>\n<li>若必须 1 ms，可把 2 ms 数据 sinc 重采样到 1 ms，但要清楚这是时间重采样，不是空间插值。</li>\n</ul>\n<h3 id=\"part-5\">3. GTK 芬兰：XSoDEx 10 m 高密度；FIRE 开放炮集</h3>\n<ul>\n<li><strong>XSoDEx（2017）</strong>：约 88 km，接收 <strong>10 m</strong>、炮 20–40 m、3.6 km 排列、360 道，CMP 5 m；适合抽稀到 12.5 m 附近。</li>\n<li><strong>FIRE（2001–2005）</strong>：约 2,100 km 深地壳剖面，原始 shot gathers 已整理成 SEG-Y，通过 OpenFIRE / Etsin / IDA 开放下载；道间距较粗，适合做低信噪比/深反射稳健性测试。</li>\n<li>XSoDEx 的原始数据访问需向 GTK/项目确认；FIRE 的开放度较好。</li>\n</ul>\n<h3 id=\"part-6\">4. Geoscience Australia：10 m 接收、raw + processed 都可下</h3>\n<p>GA 的 onshore seismic 项目明确提供 raw 与 processed SEG-Y 免费下载，典型新数据：</p>\n<ul>\n<li><strong>Darling–Curnamona–Delamerian</strong>：约 1,275 km，接收 <strong>10 m</strong>、炮 10/40 m、20 s；</li>\n<li><strong>Adavale Basin</strong>：约 1,715 km，接收 10 m、炮 40 m、20 s；</li>\n<li><strong>Central Australian Basins</strong>：约 2,100 km 老资料重处理，stacks 免费，gathers 需向 GA 申请。</li>\n</ul>\n<p>20 s 记录通常为 2 ms 采样，下载后以 SEG-Y 道头 <code>dt</code> 为准；10 m 接收点距可通过重采样/分 bin 到 12.5 m。</p>\n<h3 id=\"part-7\">5. OpenFWI：参数最接近的合成基准</h3>\n<ul>\n<li>2D 合成声波数据：<strong>1 ms 采样、10 m 接收点距、70 个接收点、5 个炮点、1000 个时间采样</strong>。</li>\n<li>免费、体量大、速度模型已知，非常适合做“规则/不规则缺失道”的可控消融实验。</li>\n<li>局限：声波合成、无真实近地表/弹性/噪声，不能替代真实陆地数据。</li>\n</ul>\n<p>站内可直接查看：OPENFWI: Large-scale Multi-structural Benchmark Datasets for Full Waveform Inversion</p>\n<h3 id=\"part-8\">6. 经典开源炮集：适合做基线，但参数偏粗</h3>\n<ul>\n<li><strong>Poland 2D Vibroseis Line 001</strong>：prestack 陆地 Vibroseis，接收 25 m、炮 50 m，SEG-Y 约 445 MB，完全公开；经典处理/插值基线。</li>\n<li><strong>USGS Alaska 2D Land Line 31-81 / 16-81</strong>：4 ms、110 ft（约 33.5 m）、96 道、2 s，unprocessed prestack，适合做低分辨率/强噪声基线。</li>\n<li><strong>NRCan LITHOPROBE</strong>：约 1,893 个 SEG-Y，raw digital data + processed sections，加拿大全境 2D 陆地剖面；但多为 2–4 ms、25–50 m。</li>\n</ul>\n<hr/>\n<h2 id=\"part-9\">三、参数对照：哪些能直接满足，哪些要“改造”</h2>\n<button aria-label=\"在画布展开表格 2\" class=\"rc-link r6-expand\" data-r=\"raw:1\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-1\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>数据</th>\n<th>时间采样</th>\n<th>空间采样</th>\n<th>原始炮集</th>\n<th>到 1 ms / 12.5 m 的改造</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>FORGE 2D</td>\n<td><strong>1 ms</strong></td>\n<td>25 m 接收，<strong>CDP 12.5 m</strong></td>\n<td>是</td>\n<td>直接用 CDP 12.5 m；炮域仍 25 m</td>\n</tr>\n<tr>\n<td>FORGE 3D</td>\n<td><strong>1 ms</strong></td>\n<td>50 m，CDP 25 m</td>\n<td>是</td>\n<td>可抽成 2D 线，但空间偏粗</td>\n</tr>\n<tr>\n<td>SCAN</td>\n<td>2 ms</td>\n<td>5 m 接收，<strong>CMP 2.5 m</strong></td>\n<td>处理成果；raw 申请</td>\n<td>每 5 个 CMP 取 1 个 → 12.5 m；2→1 ms 重采样</td>\n</tr>\n<tr>\n<td>XSoDEx</td>\n<td>需查道头</td>\n<td>10 m 接收，CMP 5 m</td>\n<td>是</td>\n<td>10 m 重采样/分 bin 到 12.5 m</td>\n</tr>\n<tr>\n<td>GA onshore</td>\n<td>多为 2 ms</td>\n<td>10 m 接收</td>\n<td>是</td>\n<td>10 m 重采样到 12.5 m</td>\n</tr>\n<tr>\n<td>OpenFWI</td>\n<td><strong>1 ms</strong></td>\n<td>10 m</td>\n<td>合成炮集</td>\n<td>10 m 重采样到 12.5 m，或直接按 10 m 做</td>\n</tr>\n<tr>\n<td>Poland</td>\n<td>需查道头</td>\n<td>25 m</td>\n<td>是</td>\n<td>偏粗，适合基线</td>\n</tr>\n<tr>\n<td>Alaska 31-81</td>\n<td>4 ms</td>\n<td>33.5 m</td>\n<td>是</td>\n<td>偏粗，适合低分辨率基线</td>\n</tr>\n<tr>\n<td>LITHOPROBE</td>\n<td>2–4 ms</td>\n<td>25–50 m</td>\n<td>是</td>\n<td>偏粗，适合区域尺度</td>\n</tr>\n</tbody>\n</table></div>\n<p><strong>关键建议</strong>：如果你的插值算法是“从规则/不规则缺失道恢复完整道集”，<strong>不要从 25 m 数据插值到 12.5 m 来制造“高密度真值”</strong>——这会引入严重空间混叠，测试结果不可信。应优先选 <strong>5–10 m 原生高密度数据</strong>，再抽到 12.5 m；或者直接用 FORGE 的 12.5 m CDP 真值。</p>\n<hr/>\n<h2 id=\"part-10\">四、落地顺序与操作要点</h2>\n<ol>\n<li><strong>先下 FORGE 2D 线 301/302 + 一小块 3D</strong>：验证 <code>dt=1 ms</code>、CDP=12.5 m、炮集完整性；作为“1 ms 真实数据”主基准。</li>\n<li><strong>再下 SCAN 2–3 条线</strong>：用 2.5 m CMP 抽到 12.5 m，构造规则缺失（每 k 道取 1）和不规则缺失（随机/分块/jitter 掩码）。</li>\n<li><strong>用 OpenFWI 做可控消融</strong>：1 ms/10 m，速度模型已知，便于分离“算法能力”和“真实数据噪声/近地表”的影响。</li>\n<li><strong>最后加 Poland / Alaska / LITHOPROBE</strong>：做低分辨率、老资料、强噪声的稳健性测试。</li>\n</ol>\n<p><strong>处理细节</strong>：</p>\n<ul>\n<li>用 <code>segyio</code> / <code>segysak</code> 读道头，核对 <code>dt</code>、<code>scalco</code>、炮/检坐标、offset；注意 IBM float。</li>\n<li>抽稀时保留炮-检几何和 offset 分布，别只删道不改头。</li>\n<li>规则缺失建议按“每 k 道保留 1 道”生成；不规则缺失建议随机 + 分块 + 近偏移保护三种掩码。</li>\n<li>训练/验证按 <strong>测线或炮点</strong> 划分，避免相邻道泄漏。</li>\n<li>1 ms 数据的 Nyquist 是 500 Hz；若原始震源带宽只有 100–200 Hz，1 ms 只是过采样，不代表更高分辨率。</li>\n</ul>\n<hr/>\n<h2 id=\"part-11\">五、边界与风险</h2>\n<ul>\n<li><strong>没有单一“1 ms + 12.5 m + raw prestack land 2D”公开数据集</strong>；最接近的是 FORGE（1 ms，CDP 12.5 m）和 SCAN（2 ms，5 m/CMP 2.5 m）。</li>\n<li><strong>访问限制</strong>：NLOG 的 prestack/raw 可能要申请或收费；UK NDR 的 field SEG-D 需申请；SARIG/GSQ 的 raw 需请求；GA 部分 gathers 需申请。</li>\n<li><strong>“有数据”不等于“有炮集”</strong>：很多门户只给 stack/migration，做插值必须确认是 prestack shot gather 或 CMP gather。</li>\n<li><strong>许可</strong>：多数为 CC-BY / OGL / public domain，但仍需逐数据集核对并引用；商业再分发要看条款。</li>\n<li><strong>老资料风险</strong>：2–4 ms、25–50 m 的深地壳数据不适合作为 12.5 m 高密度真值，只适合做基线或迁移学习。</li>\n</ul>\n<p>如果你愿意，我可以下一步直接帮你列出 FORGE 2D 两条线和 SCAN 前几条线的具体下载文件清单，以及一个基于 <code>segyio</code> 的“规则/不规则抽道 + 12.5 m 网格重排”脚本框架。</p>\n",
    "flow": "text",
    "rank": 8,
    "loc": [
      0,
      0,
      0
    ],
    "countTables": 2
  },
  "404": {
    "id": "404",
    "label": "室内信道",
    "title": "无完全匹配",
    "scope": "室内 MIMO",
    "period": "2015—2024",
    "q": "我在做室内无线信道的极化特性建模，需要2015—2024年、5 GHz附近、100 MHz带宽的室内MIMO信道测量数据（含多径的幅度、相位、极化信息）来验证模型，请问哪里找这种单期测量的公开室内信道数据集？",
    "time": "308.74s",
    "answer": "原答未找到同时满足全部条件的开放记录。以下仅供比较各项差距。",
    "note": "需要逐径极化信息时，不能仅按带宽筛选。",
    "steps": [
      "限定对象 · 室内 MIMO",
      "整理 3 条记录 · 无完全匹配",
      "需要逐径极化信息时，不能仅按带宽筛选。"
    ],
    "rows": [
      {
        "name": "TU Wien",
        "role": "单发单收",
        "kind": "近似",
        "spec": "5.9 GHz · 100 MHz",
        "status": "阵列不符",
        "access": "依原答线索核查获取条件",
        "detail": "单发单收 · 阵列不符。需要逐径极化信息时，不能仅按带宽筛选。",
        "source": "室内信道 · 单发单收",
        "line": 25,
        "quote": "TU Wien Vienna Multi-Band Channel Sounding  ·  2022  ·  5.9 GHz / 100 MHz  ·  室内实验室，单发单收  ·  复数 CTF（可 IFFT 得 CIR）  ·  无  ·  公开：GitHub `fpasic1/vienna-channel-sounding`；IEEE DataPort DOI `10.21227/3tpp-j394`  ·  SISO、无极化、无 MIMO",
        "url": "",
        "point": null,
        "anchor": "r0",
        "identity": "404/25/TU Wien",
        "inText": true
      },
      {
        "name": "Niigata",
        "role": "室外场景",
        "kind": "排除",
        "spec": "2026",
        "status": "年份不符",
        "access": "依原答线索核查获取条件",
        "detail": "室外场景 · 年份不符。需要逐径极化信息时，不能仅按带宽筛选。",
        "source": "室内信道 · 室外场景",
        "line": 26,
        "quote": "Niigata Sub-6 GHz MIMO Channel Sounding  ·  2026  ·  4.85 GHz / 100 MHz  ·  室外 UMa/UMi，8×8 双向  ·  SAGE 多径参数  ·  未说明（疑单极化）  ·  公开 CC BY 4.0：`zenodo.org/records/21213882`  ·  室外、2026 年、极化不明",
        "url": "",
        "point": null,
        "anchor": "r1",
        "identity": "404/26/Niigata",
        "inText": true
      },
      {
        "name": "Rice Argos",
        "role": "带宽核查",
        "kind": "近似",
        "spec": "20 MHz",
        "status": "带宽不足",
        "access": "依原答线索核查获取条件",
        "detail": "带宽核查 · 带宽不足。需要逐径极化信息时，不能仅按带宽筛选。",
        "source": "室内信道 · 带宽核查",
        "line": 27,
        "quote": "Rice Argos Channel Survey  ·  2016  ·  2.4/5 GHz / 20 MHz  ·  室内外，96 基站天线×8 用户  ·  仅原始导频 IQ/CSI  ·  无  ·  公开：`renew.rice.edu/datasets.html`  ·  带宽、极化、逐径参数均不满足",
        "url": "",
        "point": null,
        "anchor": "r2",
        "identity": "404/27/Rice Argos",
        "inText": true
      }
    ],
    "geo": null,
    "ask": "使用这些资料前还需核对什么？",
    "reply": "需要逐径极化信息时，不能仅按带宽筛选。",
    "family": "assertion_lib",
    "body": "<h2 id=\"part-0\">先说结论</h2>\n<p>我按“2015–2024 年、5 GHz 附近、100 MHz 带宽、室内 MIMO、逐径幅度/相位/极化、单期测量、公开可下载”逐条核对后，<strong>没有找到一个同时满足全部条件的公开实测数据集</strong>。最关键的原因有两点：</p>\n<ul>\n<li>5.25/5.3/5.8 GHz、100 MHz、双极化、SAGE 逐径参数这套配置，主要出现在 2004–2018 年的 PropSound/RUSK 测量中，原始数据大多留在 Elektrobit、Anite、Nokia、Aalborg、Ilmenau 等项目组手里，只发表统计结果；</li>\n<li>2015 年后真正公开的 5 GHz 数据，基本是 Wi-Fi CSI（80 MHz、商品网卡、无极化）或 mmWave 数据，极化与逐径相位恰恰是最缺的。</li>\n</ul>\n<p>下面给出“部分满足”的最近候选，以及各自差在哪。</p>\n<h2 id=\"part-1\">最接近的公开数据集</h2>\n<button aria-label=\"在画布展开表格 1\" class=\"rc-link r6-expand\" data-r=\"raw:0\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>数据集</th>\n<th>年份</th>\n<th>频率/带宽</th>\n<th>场景与阵列</th>\n<th>逐径幅相</th>\n<th>极化</th>\n<th>获取</th>\n<th>主要差距</th>\n</tr>\n</thead>\n<tbody>\n<tr class=\"r5-record\" data-i=\"0\" id=\"ref-0\">\n<td><strong><button aria-label=\"预览 TU Wien\" class=\"rc-inline r6-title\" data-i=\"0\" data-r=\"inline:0\" type=\"button\">TU Wien</button> Vienna Multi-Band Channel Sounding</strong>@@ROW0@@</td>\n<td>2022</td>\n<td>5.9 GHz / 100 MHz</td>\n<td>室内实验室，单发单收</td>\n<td>复数 CTF（可 IFFT 得 CIR）</td>\n<td>无</td>\n<td>公开：GitHub <code>fpasic1/vienna-channel-sounding</code>；IEEE DataPort DOI <code>10.21227/3tpp-j394</code></td>\n<td>SISO、无极化、无 MIMO</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"1\" id=\"ref-1\">\n<td><strong><button aria-label=\"预览 Niigata\" class=\"rc-inline r6-title\" data-i=\"1\" data-r=\"inline:1\" type=\"button\">Niigata</button> Sub-6 GHz MIMO Channel Sounding</strong>@@ROW1@@</td>\n<td>2026</td>\n<td>4.85 GHz / 100 MHz</td>\n<td>室外 UMa/UMi，8×8 双向</td>\n<td>SAGE 多径参数</td>\n<td>未说明（疑单极化）</td>\n<td>公开 CC BY 4.0：<code>zenodo.org/records/21213882</code></td>\n<td>室外、2026 年、极化不明</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"2\" id=\"ref-2\">\n<td><strong><button aria-label=\"预览 Rice Argos\" class=\"rc-inline r6-title\" data-i=\"2\" data-r=\"inline:2\" type=\"button\">Rice Argos</button> Channel Survey</strong>@@ROW2@@</td>\n<td>2016</td>\n<td>2.4/5 GHz / 20 MHz</td>\n<td>室内外，96 基站天线×8 用户</td>\n<td>仅原始导频 IQ/CSI</td>\n<td>无</td>\n<td>公开：<code>renew.rice.edu/datasets.html</code></td>\n<td>带宽、极化、逐径参数均不满足</td>\n</tr>\n<tr>\n<td><strong>Aalborg 5.8 GHz 室内 massive MIMO</strong></td>\n<td>2014–2018</td>\n<td>5.8 GHz / 约 100 MHz</td>\n<td>室内中庭，64 天线×16 用户</td>\n<td>信道矩阵</td>\n<td>单极化 monopole</td>\n<td>未检索到公开下载入口，需联系作者</td>\n<td>数据非公开、无极化</td>\n</tr>\n<tr>\n<td><strong>Aalto 5.3 GHz 平面波路径数据</strong></td>\n<td>测量 2004，发布 2019</td>\n<td>5.3 GHz / 约 100 MHz 级（时延抽头 8.3 ns）</td>\n<td>室外街道峡谷，双极化阵列</td>\n<td><strong>逐径时延、AoD、AoA + 2×2 复极化路径增益</strong></td>\n<td><strong>有</strong></td>\n<td>公开 CC BY-NC-ND：<code>doi.org/10.5281/zenodo.2579734</code></td>\n<td>室外、2004 年、非室内 MIMO CSI</td>\n</tr>\n<tr>\n<td><strong>ReFoDaT（TU Ilmenau）Elowen / Fyoris</strong></td>\n<td>2025</td>\n<td>2.53 GHz / 20 MHz</td>\n<td>室外宏蜂窝 / V2I，全极化 32×32</td>\n<td><strong>逐径极化复权重</strong></td>\n<td><strong>有</strong></td>\n<td>公开：<code>refodat.de</code></td>\n<td>频率、带宽、环境都不符</td>\n</tr>\n<tr>\n<td><strong>COST 2100 IndoorHall_5GHz</strong></td>\n<td>2012（模型）</td>\n<td>5.29–5.31 GHz</td>\n<td>室内（生成器）</td>\n<td>每个 MPC 含 vv/vh/hv/hh 四种极化幅度</td>\n<td>有（仿真）</td>\n<td>公开 MATLAB 实现</td>\n<td>不是实测；示例带宽仅 20 MHz</td>\n</tr>\n<tr>\n<td><strong>Oulu 5.25 GHz 双极化室内测量</strong></td>\n<td>2016</td>\n<td>5.25 GHz / 100 MHz</td>\n<td>室内办公/走廊，18×18 双极化</td>\n<td>SAGE 逐径含极化</td>\n<td><strong>有</strong></td>\n<td>未检索到公开数据，需联系作者</td>\n<td>指标几乎完全匹配，但数据非公开</td>\n</tr>\n</tbody>\n</table></div>\n<p>另外两个可顺带排查的入口：</p>\n<ul>\n<li><strong>NIST 5Gmm / NextG Channel Model Alliance</strong>（<code>5gmm.nist.gov</code>，需注册）：里面有 “Semi-Open Office and Closed Office propagation at 2.4, 3.5, 5.8, 26, 38, 61 GHz”，但公开描述只到路损/传播层面，是否含逐径极化需要注册后核实。</li>\n<li><strong>UPCT 1–40 GHz 室内测量</strong>（Kaggle: <code>josemmolina/indoor-140-ghz-mimo-measurements</code>）：室内、覆盖 5 GHz，但用全向天线，基本是 SISO 路损/接收功率，不适合极化建模。</li>\n</ul>\n<h2 id=\"part-2\">怎么选 / 怎么补</h2>\n<ol>\n<li><strong>如果“室内 + 5 GHz 附近 + 100 MHz”是硬条件</strong>：只有 TU Wien 5.9 GHz 是公开的，但它 SISO、无极化。它可以验证你的时延/频率选择性、PDP、衰落统计，但验证不了极化。</li>\n<li><strong>如果“逐径幅度/相位/极化”是硬条件</strong>：公开数据里只有 Aalto 5.3 GHz（室外）和 ReFoDaT 2.53 GHz（室外）能给到“逐径 + 2×2 极化复增益”这一层。可以先用它们验证你的极化域参数提取、XPD、极化相关系数等模块，再用 COST 2100 IndoorHall_5GHz 生成室内 5.3 GHz 的极化 MPC 做对照——但要明确这是“分模块验证”，不是单期实测验证。</li>\n<li><strong>想要真正贴合指标的实测数据，最现实的路是向作者索取原始 SAGE 输出</strong>：Oulu（Pekka Kyösti / Xiongwen Zhao）、Aalto（Katsuyuki Haneda / Lasse Vuokko）、Lund（Fredrik Tufvesson）、Aalborg（Jesper Ødum Nielsen）、Ilmenau（Reiner Thomä / EMS）。这些组都做过 5.25–5.9 GHz、100 MHz、双极化、逐径参数，论文只放了统计量，原始数据通常可按研究合作方式提供。</li>\n<li><strong>持续检索</strong>：用 <code>Wireless Dataset Atlas</code>（<code>wireless-dataset-atlas.vercel.app/zh/datasets/</code>）按频段/带宽/极化筛，再用 IEEE DataPort、Zenodo 搜 <code>indoor channel sounding 5 GHz</code>、<code>dual-polarized MIMO 5.8 GHz</code>、<code>SAGE multipath 5.3 GHz</code>；COST INTERACT CA20120 的数据集目录（<code>interactca20120.org/wgs/datasets-2/</code>）也值得定期看。</li>\n</ol>\n<h2 id=\"part-3\">一个提醒</h2>\n<p>你的时间窗（2015–2024）会恰好排除掉大部分含极化逐径参数的经典 5.3/5.25 GHz 测量（2004–2013），而 2015 年后的公开数据又转向 Wi-Fi CSI 和 mmWave。因此实际做验证时，通常需要在“频率/带宽”“极化”“室内”“单期”四个条件里放松一个；如果论文里要写“用公开实测数据验证”，建议明确说明放松了哪一项，避免审稿人质疑数据与模型场景不一致。</p>\n<p>如果你告诉我你更看重“极化验证”还是“室内 100 MHz 宽带验证”，我可以进一步帮你把候选缩到 1–2 个，并给出对应的数据字段和验证指标建议。</p>\n",
    "rank": 9,
    "loc": [
      0,
      0,
      0
    ],
    "countTables": 1
  },
  "572": {
    "id": "572",
    "label": "化石馆藏",
    "title": "跨库同一标本",
    "scope": "Burgess Shale",
    "period": "标本级",
    "q": "研究加拿大不列颠哥伦比亚 Burgess Shale 化石形态与显微解剖，需要单期化石标本的宏观照片、显微成像和三维存档数据，应该去哪里下载或申请获取？",
    "time": "348.01s",
    "answer": "先取得馆藏编号，再核对照片、显微影像和三维模型是否来自同一件标本。",
    "note": "下列条目是查找入口，尚未匹配具体标本。",
    "steps": [
      "限定对象 · Burgess Shale",
      "整理 3 条记录 · 跨库同一标本",
      "下列条目是查找入口，尚未匹配具体标本。"
    ],
    "rows": [
      {
        "name": "Smithsonian NMNH",
        "role": "馆藏著录",
        "kind": "入口",
        "spec": "宏观照片",
        "status": "编号待核",
        "access": "依原答线索核查获取条件",
        "detail": "馆藏著录 · 编号待核。下列条目是查找入口，尚未匹配具体标本。",
        "source": "化石馆藏 · 馆藏著录",
        "line": 22,
        "quote": "宏观照片 + 标本著录（编号、层位、模式地位）  ·  ROM、Smithsonian NMNH、Royal BC Museum、GSC  ·  馆藏数字化  ·  在线目录检索 + 向藏品部门申请",
        "url": "",
        "point": null,
        "anchor": "r0",
        "identity": "572/22/Smithsonian NMNH",
        "inText": true
      },
      {
        "name": "MorphoSource",
        "role": "显微影像",
        "kind": "入口",
        "spec": "micro-CT",
        "status": "权限待核",
        "access": "依原答线索核查获取条件",
        "detail": "显微影像 · 权限待核。下列条目是查找入口，尚未匹配具体标本。",
        "source": "化石馆藏 · 显微影像",
        "line": 23,
        "quote": "显微解剖 / micro-CT / 同步辐射  ·  MorphoSource、DigiMorph、ESRF 数据门户  ·  科研影像存档  ·  开放下载 / 向上传者申请",
        "url": "",
        "point": null,
        "anchor": "r1",
        "identity": "572/23/MorphoSource",
        "inText": true
      },
      {
        "name": "GBIF",
        "role": "产地背景",
        "kind": "辅助",
        "spec": "产出记录",
        "status": "非影像",
        "access": "依原答线索核查获取条件",
        "detail": "产地背景 · 非影像。下列条目是查找入口，尚未匹配具体标本。",
        "source": "化石馆藏 · 产地背景",
        "line": 26,
        "quote": "产地与层位上下文  ·  Paleobiology Database、GBIF/iDigBio  ·  产出记录（非影像）  ·  开放检索",
        "url": "",
        "point": null,
        "anchor": "r4",
        "identity": "572/26/GBIF",
        "inText": true
      }
    ],
    "geo": null,
    "ask": "使用这些资料前还需核对什么？",
    "reply": "下列条目是查找入口，尚未匹配具体标本。",
    "family": "scinet",
    "body": "<h1 id=\"part-0\">Burgess Shale 单件化石标本：宏观照片 / 显微成像 / 三维存档的获取路径</h1>\n<p><strong>先说明检索范围与判断</strong>：研究对象是加拿大不列颠哥伦比亚省 Yoho 国家公园的 Burgess Shale（中寒武统，约 5.08 亿年）单件化石标本，所需数据分三层——①标本级宏观照片与著录信息，②显微/显微 CT（micro-CT、SEM、同步辐射）解剖数据，③可长期引用的三维网格/断层存档。这类需求属于<strong>博物馆藏品与数字形态学仓储</strong>，不在常规地球科学环境数据集范围内；我先检索了站内数据集与断言库（地球科学论文数据），<strong>未发现 Burgess Shale 标本影像或三维记录</strong>，因此下面给的是博物馆/专业仓储的实际获取路径。另需说明：本次联网检索服务不稳定，部分机构站点无法直接抓取，下文链接以机构主页与已核验页面为准，具体深链请在站内检索。</p>\n<hr/>\n<h2 id=\"part-1\">一、数据全景：三层数据分别在哪里</h2>\n<button aria-label=\"在画布展开表格 1\" class=\"rc-link r6-expand\" data-r=\"raw:0\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>数据层</th>\n<th>首选来源</th>\n<th>性质</th>\n<th>获取方式</th>\n</tr>\n</thead>\n<tbody>\n<tr class=\"r5-record\" data-i=\"0\" id=\"ref-0\">\n<td>宏观照片 + 标本著录（编号、层位、模式地位）@@ROW0@@</td>\n<td>ROM、<button aria-label=\"预览 Smithsonian NMNH\" class=\"rc-inline r6-title\" data-i=\"0\" data-r=\"inline:0\" type=\"button\">Smithsonian NMNH</button>、Royal BC Museum、GSC</td>\n<td>馆藏数字化</td>\n<td>在线目录检索 + 向藏品部门申请</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"1\" id=\"ref-1\">\n<td>显微解剖 / micro-CT / 同步辐射@@ROW1@@</td>\n<td><button aria-label=\"预览 MorphoSource\" class=\"rc-inline r6-title\" data-i=\"1\" data-r=\"inline:1\" type=\"button\">MorphoSource</button>、DigiMorph、ESRF 数据门户</td>\n<td>科研影像存档</td>\n<td>开放下载 / 向上传者申请</td>\n</tr>\n<tr>\n<td>三维模型（mesh、表面扫描）</td>\n<td>MorphoSource、Smithsonian 3D、Sketchfab（博物馆账号）</td>\n<td>3D 存档</td>\n<td>开放许可下载或申请</td>\n</tr>\n<tr>\n<td>已发表配套数据</td>\n<td>Dryad、Zenodo、figshare、MorphoBank</td>\n<td>论文附属数据</td>\n<td>直接下载</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"2\" id=\"ref-2\">\n<td>产地与层位上下文@@ROW2@@</td>\n<td>Paleobiology Database、<button aria-label=\"预览 GBIF\" class=\"rc-inline r6-title\" data-i=\"2\" data-r=\"inline:2\" type=\"button\">GBIF</button>/iDigBio</td>\n<td>产出记录（非影像）</td>\n<td>开放检索</td>\n</tr>\n</tbody>\n</table></div>\n<hr/>\n<h2 id=\"part-2\">二、标本收藏机构：照片与实物获取的主渠道</h2>\n<p>Burgess Shale 标本并非集中在一处，<strong>先按类群和标本号确定藏地</strong>，再分别申请，是效率最高的做法。</p>\n<h3 id=\"part-3\">1. Royal Ontario Museum（ROM，多伦多）— 最核心</h3>\n<p>ROM 与 Parks Canada 合作，自 20 世纪 70 年代末以来主导了多处 Burgess Shale 采坑的发掘，拥有<strong>规模最大的 Burgess Shale 收藏（十万件量级，含大量模式标本）</strong>，并建有专门的 Burgess Shale 网站与化石图库（Fossil Gallery），提供标本照片与复原图。馆藏在线目录为 eMuseum（约 9 万余件在线著录），可按类群/编号检索。</p>\n<ul>\n<li>入口：Burgess Shale 专题站 <code>burgess-shale.rom.on.ca</code>；馆藏目录 <code>collections.rom.on.ca</code></li>\n<li>获取：照片与图库可先在线获取用于识别；<strong>高分辨率原图、模式标本借阅、显微观察/扫描</strong>需联系 ROM 自然史部（无脊椎古生物）藏品管理人员，通常需说明研究目的并签署借阅/使用协议。</li>\n</ul>\n<h3 id=\"part-4\">2. Smithsonian NMNH（华盛顿）— Walcott 原始收藏</h3>\n<p>Charles D. Walcott 1909–1924 年的经典采集品主要藏于美国国家自然历史博物馆古生物部（USNM），包含大量<strong>正模/模式标本</strong>，是形态学与分类学复核不可绕过的一批材料。</p>\n<ul>\n<li>获取：通过 NMNH Department of Paleobiology 藏品检索与借阅申请；已数字化的部分可通过 Smithsonian Open Access 获取（标注 CC0 的图片可自由使用），三维模型见 Smithsonian 3D。</li>\n<li>注意：模式标本通常不外借，需到馆观察或申请由馆方实验室成像。</li>\n</ul>\n<h3 id=\"part-5\">3. Royal BC Museum（维多利亚）与 Geological Survey of Canada（渥太华）</h3>\n<p>Royal BC Museum 收藏有不列颠哥伦比亚省相关古生物材料（含 Burgess Shale 类群的部分标本与展示/研究藏品），可作为 ROM、Smithsonian 之外的补充比对来源；GSC 存有历史调查采集的标本。二者均需通过藏品部门预约检索与访问。</p>\n<ul>\n<li>说明：Royal BC Museum 站点在本次网络环境下无法直连，建议直接检索其 \"Collections\" 在线目录或邮件咨询藏品管理员。</li>\n</ul>\n<h3 id=\"part-6\">4. 其他可能的比对收藏</h3>\n<p>Yale Peabody Museum、Harvard MCZ、Natural History Museum（伦敦）、Sedgwick Museum（剑桥）等存有寒武纪/布尔吉斯页岩型（Burgess Shale-type）对比材料，<strong>是否藏有目标种需逐一核实</strong>，适合作为补充而非首选。</p>\n<hr/>\n<h2 id=\"part-7\">三、显微成像与三维存档：micro-CT / 同步辐射 / 3D 模型</h2>\n<p>单件标本的\"显微解剖 + 三维存档\"绝大多数已不再由使用者自行扫描，而是沿用<strong>已发表或已归档的扫描数据</strong>，或与藏家实验室合作补扫。</p>\n<h3 id=\"part-8\">1. MorphoSource（Duke University）— 三维/CT 存档的首选</h3>\n<p>古生物学界事实上的 micro-CT 与三维模型公共仓储，按<strong>分类单元、项目（如 ROM、University of Bristol 等）、标本号</strong>检索。Burgess Shale 的节肢动物、鳃曳动物、腕足动物等已有大量项目上传。</p>\n<ul>\n<li>访问层级：①完全开放下载；②需向上传者\"请求访问\"（Request Access），获批后下载；③仅元数据可见，需联系作者或到馆。</li>\n<li>数据形态：原始断层图像（TIFF/DICOM 序列）、分割标签、OBJ/PLY/STL 网格；许可多为 CC BY 或 CC BY-NC。</li>\n<li>建议：先以目标属名（如 <em>Anomalocaris</em>、<em>Marrella</em>、<em>Wiwaxia</em>、<em>Hallucigenia</em>）+\"Burgess Shale\" 检索；若无公开数据，再按标本藏地联系上传团队。</li>\n<li>入口：<code>morphosource.org</code>（如需批量，可用其 API；站点对自动化访问有限制，建议人工检索）</li>\n</ul>\n<h3 id=\"part-9\">2. DigiMorph（UT Austin）— CT 可视化与解剖参考</h3>\n<p>提供基于 CT 的切片动画与三维渲染，适合快速核对内部解剖结构；<strong>通常提供的是可视化产品而非完整原始断层堆栈</strong>，正式存档仍需回溯 MorphoSource 或论文数据。</p>\n<ul>\n<li>入口：<code>digimorph.org</code></li>\n</ul>\n<h3 id=\"part-10\">3. Smithsonian 3D</h3>\n<p>Smithsonian 的三维开放平台，部分古生物标本提供可下载模型，标注 CC0 的可自由使用；可作为 Walcott 收藏的三维补充。</p>\n<ul>\n<li>入口：<code>3d.si.edu</code></li>\n</ul>\n<h3 id=\"part-11\">4. 同步辐射与论文配套数据</h3>\n<p>高分辨率显微解剖（如 pharyngeal teeth、附肢细节）常来自 ESRF 等同步辐射装置的传播相位衬度成像，数据多以 DOI 形式挂在 <strong>ESRF 数据门户、Dryad、Zenodo、figshare</strong>；部分形态矩阵与标本照片在 <strong>MorphoBank</strong>。检索时用\"物种名 + micro-CT / synchrotron + DOI\"更有效。</p>\n<hr/>\n<h2 id=\"part-12\">四、检索聚合层：先定位标本，再谈影像</h2>\n<ul>\n<li><strong>Paleobiology Database（PBDB）</strong>：查 Burgess Shale 的采集层位、产出分类单元与文献，帮你锁定\"哪件标本、哪个编号、哪篇文献描述过\"，是申请影像前的定位工具（<strong>不含标本影像</strong>）。</li>\n<li><strong>GBIF / iDigBio</strong>：跨馆标本记录聚合，可查到部分馆藏的数字化记录；注意 iDigBio 正在收尾（NSF 资助至 2026 年 8 月，站点迁至 <code>idigbio.gbif.us</code>），长期稳定性以各馆目录与 GBIF 为准。</li>\n<li><strong>各馆在线目录</strong>（ROM eMuseum、NMNH、Royal BC Museum）才是标本级照片与编号的权威来源。</li>\n</ul>\n<hr/>\n<h2 id=\"part-13\">五、边界、许可与必须注意的障碍</h2>\n<ol>\n<li><strong>产地保护</strong>：Burgess Shale 位于 Yoho 国家公园（UNESCO 世界遗产），化石受加拿大《国家公园法》与 BC《遗产保护法》保护，<strong>野外采集与新发掘必须取得 Parks Canada 研究许可</strong>；研究者通常只能通过 ROM/Parks Canada 等托管机构获取已采集标本。</li>\n<li><strong>标本不是\"下载\"而是\"申请\"</strong>：模式标本一般不外借，只能到馆观察或在馆方实验室成像；普通研究标本可申请借阅，需签借阅协议并承担运输保险。</li>\n<li><strong>micro-CT 亦需书面许可</strong>：即便非破坏性，扫描、抛光、取样（destructive sampling）都需藏品管理员与馆方伦理/保护部门批准，部分模式标本禁止任何取样。</li>\n<li><strong>数据许可分层</strong>：博物馆照片常为\"研究用途免费、商业/再分发需授权\"；MorphoSource/Smithsonian 的 CC0/CC BY 需逐条核对，不能默认全部可再分发。</li>\n<li><strong>三维存档要有元数据</strong>：申请或合作扫描时，应同时约定保存 <strong>原始断层堆栈（TIFF/DICOM）+ 分割标签 + 网格（OBJ/PLY）</strong>，并记录体素尺寸、扫描参数、标本编号与层位，否则模型难以被再次引用。</li>\n</ol>\n<hr/>\n<h2 id=\"part-14\">六、落地建议（按顺序执行）</h2>\n<ol>\n<li><strong>定位</strong>：用 PBDB + 目标类群文献，确定具体标本号（如 ROM 57800、USNM PAL xxxxx）与藏地。</li>\n<li><strong>取二维</strong>：到对应馆在线目录检索该编号，申请高分辨率宏观照片；模式标本照片通常可较快获得。</li>\n<li><strong>查三维</strong>：先在 MorphoSource 以\"属名/种名 + Burgess Shale\"检索是否已有该项目；有则按许可下载，无则向藏家实验室提出扫描合作或到馆扫描申请。</li>\n<li><strong>补显微</strong>：若需内部解剖且无公开 CT，优先联系 ROM 或 NMNH 的成像实验室（多数配有 micro-CT），或通过合作项目送 ESRF 做同步辐射。</li>\n<li><strong>存档与引用</strong>：新产生数据按 MorphoSource 规范上传（含 DOI），原始堆栈与网格一并归档；论文中引用标本编号与数据 DOI，保证可复核。</li>\n<li><strong>合规</strong>：任何取样/扫描前确认 Parks Canada 与馆方的许可与协议；涉及加拿大境内新 fieldwork 的，另需研究许可。</li>\n</ol>\n<p><strong>最小可用组合</strong>：ROM 或 NMNH 的模式标本高清照片（分类与外部形态）+ MorphoSource 上同种已公开 micro-CT（内部解剖）+ PBDB 层位记录（上下文），即可支撑大多数形态与显微解剖研究；缺口主要在\"特定单件标本的原始 CT 堆栈\"，这类通常只能通过合作扫描补齐。</p>\n<hr/>\n<p>如果你能给出<strong>目标类群（如某个属/种）或已知标本编号</strong>，我可以进一步帮你把检索范围缩小到具体馆藏与 MorphoSource 项目，并列出应联系的藏品管理员与申请材料清单。</p>\n",
    "rank": 10,
    "loc": [
      0,
      0,
      0
    ],
    "countTables": 1
  },
  "618": {
    "id": "618",
    "label": "陆海地形",
    "title": "产品版本",
    "scope": "全球地形",
    "period": "15″ 格网",
    "q": "研究全球海底地形与洋流路径，我想找一套全球无缝、约 15 弧秒分辨率的陆海统一地形网格，应该去哪里下载？",
    "time": "64.84s",
    "answer": "先固定 GEBCO 的发行年份，再用 ETOPO 2022 核对重点海域。",
    "note": "同一网格间距下，各地实测密度仍可能不同。",
    "steps": [
      "限定对象 · 全球地形",
      "整理 4 条记录 · 产品版本",
      "同一网格间距下，各地实测密度仍可能不同。"
    ],
    "rows": [
      {
        "name": "GEBCO_2024",
        "role": "陆海地形",
        "kind": "推荐",
        "spec": "15″",
        "status": "固定版次",
        "access": "依原答线索核查获取条件",
        "detail": "陆海地形 · 固定版次。同一网格间距下，各地实测密度仍可能不同。",
        "source": "陆海地形 · 陆海地形",
        "line": 22,
        "quote": "GEBCO_2024 Grid（及 2025 版）  ·  15″  ·  全球陆+海，含极区  ·  核心：Seabed 2030 汇集的实测多波束 + SRTM15+ 底图，附 TID 源类型网格  ·  免费，公共领域，需署名",
        "url": "",
        "point": null,
        "anchor": "r0",
        "identity": "618/22/GEBCO_2024",
        "inText": true
      },
      {
        "name": "ETOPO 2022",
        "role": "交叉核对",
        "kind": "辅助",
        "spec": "15″",
        "status": "核对极区",
        "access": "依原答线索核查获取条件",
        "detail": "交叉核对 · 核对极区。同一网格间距下，各地实测密度仍可能不同。",
        "source": "陆海地形 · 交叉核对",
        "line": 23,
        "quote": "ETOPO 2022  ·  15″  ·  全球陆+海（85°S–90°N）  ·  核心/交叉检验：NOAA 独立融合 lidar + 卫星 + 船测，有 ice surface / bedrock 两版  ·  免费公开",
        "url": "",
        "point": null,
        "anchor": "r1",
        "identity": "618/23/ETOPO 2022",
        "inText": true
      },
      {
        "name": "SRTM15+",
        "role": "输入溯源",
        "kind": "参考",
        "spec": "15″",
        "status": "并非独立",
        "access": "依原答线索核查获取条件",
        "detail": "输入溯源 · 并非独立。同一网格间距下，各地实测密度仍可能不同。",
        "source": "陆海地形 · 输入溯源",
        "line": 24,
        "quote": "SRTM15+ (Tozer et al. 2019, V2.5.5)  ·  15″  ·  全球 −85°~85°  ·  基准/可复现：GEBCO 非北极区的底图；卫星测高反演水深  ·  免费，OpenTopography 需注册",
        "url": "",
        "point": null,
        "anchor": "r2",
        "identity": "618/24/SRTM15+",
        "inText": true
      },
      {
        "name": "GDEMM2024",
        "role": "分辨率核查",
        "kind": "排除",
        "spec": "30″ 或 1′",
        "status": "不满足",
        "access": "依原答线索核查获取条件",
        "detail": "分辨率核查 · 不满足。同一网格间距下，各地实测密度仍可能不同。",
        "source": "陆海地形 · 分辨率核查",
        "line": 25,
        "quote": "GDEMM2024  ·  30″/1′  ·  全球  ·  备选（分辨率不到 15″，但做了 geoid 与冰厚一致化）  ·  免费",
        "url": "",
        "point": null,
        "anchor": "r3",
        "identity": "618/25/GDEMM2024",
        "inText": true
      }
    ],
    "geo": null,
    "ask": "使用这些资料前还需核对什么？",
    "reply": "同一网格间距下，各地实测密度仍可能不同。",
    "family": "semantics",
    "body": "<h2 id=\"part-0\">先对齐问题</h2>\n<p>你要的是一套<strong>全球覆盖、陆海无缝、约 15 弧秒（≈450–500 m）<strong>的陆海统一高程/水深网格，用于分析海底地形特征（海岭、海沟、断裂带、海山）以及它们对</strong>洋流路径</strong>（如深层流、绕流、地形罗斯贝波）的约束。</p>\n<p>结论先说：这个分辨率下有三套成熟产品，<strong>首选 GEBCO 年度网格，ETOPO 2022 作为独立交叉检验，SRTM15+ 作为其“底图”与可复现基准</strong>。三者不是相互独立的证据链（GEBCO 的海洋部分本身就以 SRTM15+ 为底），这一点直接影响你怎么做验证。</p>\n<h2 id=\"part-1\">首选数据集总览</h2>\n<button aria-label=\"在画布展开表格 1\" class=\"rc-link r6-expand\" data-r=\"raw:0\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>产品</th>\n<th>分辨率</th>\n<th>覆盖</th>\n<th>定位</th>\n<th>获取</th>\n</tr>\n</thead>\n<tbody>\n<tr class=\"r5-record\" data-i=\"0\" id=\"ref-0\">\n<td><button aria-label=\"预览 GEBCO_2024\" class=\"rc-inline r6-title\" data-i=\"0\" data-r=\"inline:0\" type=\"button\">GEBCO_2024</button> Grid（及 2025 版）@@ROW0@@</td>\n<td>15″</td>\n<td>全球陆+海，含极区</td>\n<td><strong>核心</strong>：Seabed 2030 汇集的实测多波束 + SRTM15+ 底图，附 TID 源类型网格</td>\n<td>免费，公共领域，需署名</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"1\" id=\"ref-1\">\n<td><button aria-label=\"预览 ETOPO 2022\" class=\"rc-inline r6-title\" data-i=\"1\" data-r=\"inline:1\" type=\"button\">ETOPO 2022</button>@@ROW1@@</td>\n<td>15″</td>\n<td>全球陆+海（85°S–90°N）</td>\n<td><strong>核心/交叉检验</strong>：NOAA 独立融合 lidar + 卫星 + 船测，有 ice surface / bedrock 两版</td>\n<td>免费公开</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"2\" id=\"ref-2\">\n<td><button aria-label=\"预览 SRTM15+\" class=\"rc-inline r6-title\" data-i=\"2\" data-r=\"inline:2\" type=\"button\">SRTM15+</button> (Tozer et al. 2019, V2.5.5)@@ROW2@@</td>\n<td>15″</td>\n<td>全球 −85°~85°</td>\n<td><strong>基准/可复现</strong>：GEBCO 非北极区的底图；卫星测高反演水深</td>\n<td>免费，OpenTopography 需注册</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"3\" id=\"ref-3\">\n<td><button aria-label=\"预览 GDEMM2024\" class=\"rc-inline r6-title\" data-i=\"3\" data-r=\"inline:3\" type=\"button\">GDEMM2024</button>@@ROW3@@</td>\n<td>30″/1′</td>\n<td>全球</td>\n<td>备选（分辨率不到 15″，但做了 geoid 与冰厚一致化）</td>\n<td>免费</td>\n</tr>\n</tbody>\n</table></div>\n<h2 id=\"part-2\">重点条目</h2>\n<h3 id=\"part-3\">1. GEBCO_2024 Grid —— 海底地形研究的事实标准</h3>\n<p>The GEBCO_2024 Grid</p>\n<ul>\n<li><strong>是什么</strong>：全球海洋与陆地的连续地形模型，43200 行 × 86400 列，15″ 格网，共 37.3 亿个格点，高程单位米，像元中心配准。</li>\n<li><strong>为什么适合你</strong>：它是 Nippon Foundation–GEBCO Seabed 2030 的第六代产品，海洋部分 = SRTM15+ 底图 + 四大区域中心汇集的实测多波束（remove-restore 融合），并附带 <strong>TID 网格</strong>——可逐格判断某处是实测多波束、卫星测高反演还是插值。做洋流路径时，这一步能让你把“地形约束”和“地形不确定性”分开讨论。</li>\n<li><strong>获取</strong>：官方下载门户 <code>https://download.gebco.net/</code>（可按经纬度框选、选 NetCDF/GeoTIFF/ESRI ASCII），产品说明 <code>https://www.gebco.net/data-products/gridded-bathymetry-data</code>。公共领域，可商用，需按文档署名。</li>\n<li><strong>注意</strong>：GEBCO 每年 7 月更新一版，下载门户可选版本；<strong>当前时点应已有 GEBCO_2025，建议优先用最新版</strong>（我这次联网检索通道返回 404，未能在线核验最新版本号，请以门户页面为准）。另有“含冰下地形”的格陵兰/南极版本，研究冰下海盆时选它。</li>\n</ul>\n<h3 id=\"part-4\">2. ETOPO 2022 15″ —— 独立来源的交叉检验</h3>\n<p>ETOPO 2022 15 Arc-Second Global Relief Model</p>\n<ul>\n<li><strong>是什么</strong>：NOAA NCEI 的全球陆海无缝 relief model，15″；融合机载 lidar、卫星地形与船测水深，并用 ICESat-2 裸地高程做独立校验；提供 <strong>Ice Surface</strong> 与 <strong>Bedrock</strong> 两版。</li>\n<li><strong>定位</strong>：与 GEBCO 的输入虽部分重叠（都用区域多波束），但融合策略与陆地源不同，适合做<strong>第二套独立网格</strong>，比较洋流模拟对底图的敏感性。</li>\n<li><strong>获取</strong>：产品页 <code>https://www.ncei.noaa.gov/products/etopo-global-relief-model</code>（数据经 NCEI THREDDS 分发，官方目录：<code>https://www.ngdc.noaa.gov/thredds/catalog/global/ETOPO2022/15s/15s_bed_elev_netcdf/catalog.html</code>）。除整幅外还提供 <strong>288 个 15°×15° 分幅</strong>，便于按研究区只下需要的块。</li>\n</ul>\n<h3 id=\"part-5\">3. SRTM15+ V2.5.5 —— 底图与可复现基准</h3>\n<p>SRTM15+ Global Bathymetry and Topography</p>\n<ul>\n<li><strong>是什么</strong>：15″ 全球高程网格（赤道处约 500 m），海洋部分为船测测深 + 卫星测高预测水深（CryoSat-2/SARAL/Jason-2 重跟踪），陆地 60°N–60°S 用 SRTM-CGIAR V4.1、更高纬用 ArcticDEM 与 REMA。</li>\n<li><strong>定位</strong>：GEBCO 非北极区的底图，因此<strong>不能当作与 GEBCO 独立的验证</strong>；但它是文献里引用最广、版本可追溯的 15″ 基准，适合复现他人结果。</li>\n<li><strong>获取</strong>：Scripps 直下 <code>https://topex.ucsd.edu/pub/srtm15_plus/</code>；OpenTopography 入口 <code>https://portal.opentopography.org/datasetMetadata?otCollectionID=OT.122019.4326.1</code>（需注册）。Scripps 后续以 <code>topo_XX.1</code> 系列滚动更新，版本号请以目录页为准。</li>\n<li><strong>注意</strong>：纬度覆盖只到 ±85°，极区需换用 IBCAO / BedMachine。</li>\n</ul>\n<h3 id=\"part-6\">备选：GDEMM2024</h3>\n<p>GDEMM2024：全球陆海合并模型，提供 EIGEN-6C4 大地水准面基准下的 surface/bedrock/冰厚/地表类型掩膜，但<strong>只有 30″ 与 1′</strong>，不满足你的 15″ 要求；除非你需要严格的 geoid 一致化与冰厚图层，否则不必作为主数据。</p>\n<h2 id=\"part-7\">针对“洋流路径”的关键边界</h2>\n<ol>\n<li><strong>15″ 在深海平原上主要是“预测”而非“实测”</strong>。卫星测高反演水深依赖重力-地形线性关系与均衡假设，abyssal hill 尺度（几 km–几十 km）的误差可达数百米。做<strong>大尺度洋流路径</strong>（绕海岭、过通道、深层溢流）没问题；做<strong>小尺度地形粗糙度/混合</strong>时必须结合 GEBCO 的 TID 网格标注实测区。</li>\n<li><strong>别把 GEBCO 与 SRTM15+ 当独立验证</strong>：前者以后者为底图。真正独立的对照是 ETOPO 2022，或直接对比区域多波束原始测深。</li>\n<li><strong>基准与配准要统一</strong>：GEBCO/ETOPO 高程为相对平均海面（geoid 基准），单位米；两者均为像元中心配准，但<strong>经纬度格点对齐与陆海掩膜需自行核对</strong>。GEBCO 提供 TID，ETOPO 提供 bedrock/ice surface，选错版本会在极区与冰盖边缘产生系统性偏差。</li>\n<li><strong>体量</strong>：整幅 15″ 网格约 37 亿格点，int16 NetCDF 约 7–8 GB 量级；建议按研究海盆用 GEBCO 门户或 ETOPO 15° 分幅裁剪，不要整幅下载后再裁。</li>\n<li><strong>洋流模式通常还要平滑</strong>：直接喂 15″ 原始地形给海洋模式会引入网格尺度噪声；常见做法是按模式分辨率做块平均/高斯平滑，并保留原始网格用于地形粗糙度参数化。</li>\n</ol>\n<h2 id=\"part-8\">落地建议</h2>\n<ul>\n<li><strong>最小可用组合</strong>：GEBCO 最新版（主数据 + TID） + ETOPO 2022（交叉检验）。先按研究海盆裁剪，统一到同一经纬度格点与垂直基准，再比较两者差异图，差异大的区域回到 TID 判断是否为测高反演区。</li>\n<li><strong>若要做可复现研究</strong>：把 SRTM15+ 的具体版本号写进方法，因为 GEBCO 每年更新会导致结果不可复现。</li>\n<li><strong>下一步可继续帮你</strong>：按你的具体研究海区给出裁剪范围与下载清单、写 GDAL/Python 的拼接-重采样-平滑脚本，或补充洋流再分析数据（如 GLORYS、HYCOM）与地形叠加的分析方案。</li>\n</ul>\n",
    "rank": 11,
    "loc": [
      0,
      0,
      0
    ],
    "countTables": 1
  },
  "724": {
    "id": "724",
    "label": "砂岩声速",
    "title": "样品配对",
    "scope": "砂岩样品",
    "period": "实验条件",
    "q": "我在做砂岩孔隙率接近但超声波速度差异很大的研究，需要获取砂岩样品的孔隙度、纵/横波速度，以及饱和状态、围压、测量方向和裂隙/矿物微结构等配套实验数据，覆盖不同盆地或露头的样品，应该去哪里找？",
    "time": "118.3s",
    "answer": "比较孔隙度相近的砂岩时，还要对齐围压、饱和状态和测量方向。",
    "note": "不同样品的 CT 和速度记录不能直接拼接。",
    "steps": [
      "限定对象 · 砂岩样品",
      "整理 3 条记录 · 样品配对",
      "不同样品的 CT 和速度记录不能直接拼接。"
    ],
    "rows": [
      {
        "name": "Thunderbox",
        "role": "波速实验",
        "kind": "观测",
        "spec": "样品级",
        "status": "条件待核",
        "access": "依原答线索核查获取条件",
        "detail": "波速实验 · 条件待核。不同样品的 CT 和速度记录不能直接拼接。",
        "source": "砂岩声速 · 波速实验",
        "line": 35,
        "quote": "P0 核心  ·  同时含孔隙度+纵/横波+压力/饱和/方向的实验数据  ·  Ba et al. 2023；Thunderbox；Li et al. 2021  ·  Vp、Vs、围压、饱和、频散、层理方向",
        "url": "",
        "point": null,
        "anchor": "r0",
        "identity": "724/35/Thunderbox",
        "inText": true
      },
      {
        "name": "Darley Dale",
        "role": "微结构",
        "kind": "辅助",
        "spec": "砂岩",
        "status": "样品待核",
        "access": "依原答线索核查获取条件",
        "detail": "微结构 · 样品待核。不同样品的 CT 和速度记录不能直接拼接。",
        "source": "砂岩声速 · 微结构",
        "line": 36,
        "quote": "P1 配套  ·  砂岩孔隙结构与微结构（CT、压汞、XRD、变形带）  ·  以色列露头砂岩；11 种商业砂岩 CT；McKinleyville/Moab 砂岩；Darley Dale；Berea 部分饱和  ·  孔隙结构、矿物组成、裂隙、饱和度分布",
        "url": "",
        "point": null,
        "anchor": "r1",
        "identity": "724/36/Darley Dale",
        "inText": true
      },
      {
        "name": "Valgarður",
        "role": "物性汇编",
        "kind": "参考",
        "spec": "多地区",
        "status": "字段待核",
        "access": "依原答线索核查获取条件",
        "detail": "物性汇编 · 字段待核。不同样品的 CT 和速度记录不能直接拼接。",
        "source": "砂岩声速 · 物性汇编",
        "line": 37,
        "quote": "P2 扩展  ·  跨盆地/跨露头汇编库  ·  站内高温岩石物性库、Valgarður、PetroPhysical、ROCK-sc、P³ 等  ·  扩大岩性/地域覆盖，做背景与统计",
        "url": "",
        "point": null,
        "anchor": "r2",
        "identity": "724/37/Valgarður",
        "inText": true
      }
    ],
    "geo": null,
    "ask": "使用这些资料前还需核对什么？",
    "reply": "不同样品的 CT 和速度记录不能直接拼接。",
    "family": "oneearth_scinet",
    "body": "<h2 id=\"part-0\">一、问题对齐与总体判断</h2>\n<p>你的核心诉求是：<strong>砂岩孔隙度相近、但超声波速度差异显著</strong>，需要能同时支撑“孔隙度—纵/横波速度—饱和状态—围压—测量方向—裂隙/矿物微结构”联合分析的实验数据，并尽量覆盖不同盆地或露头。</p>\n<p>先给结论：</p>\n<ul>\n<li><strong>能直接找到</strong>：若干公开的砂岩（及少量其他岩性）超声波实验数据集，包含 Vp、Vs、孔隙度、围压/有效压力、饱和度、层理方向、XRD/CT 微结构中的部分或全部字段。</li>\n<li><strong>只能部分满足</strong>：没有一个现成数据库是专门为“同孔隙度、不同波速”设计的；多数公开数据是<strong>单盆地、单组样品</strong>，且 <strong>Vp+Vs+饱和+方向+微结构五者齐全的极少</strong>。</li>\n<li><strong>需要自己组合</strong>：跨盆地/跨露头对比，通常要用“单点精细数据集 + 跨区域汇编库”拼装，再统一口径。</li>\n</ul>\n<blockquote>\n<p>说明：本轮内置联网检索服务返回 404，未能补充库外实时信息；以下推荐均来自断言库（论文—数据集用法库）与站内海纳数据集的实际检索结果。</p>\n</blockquote>\n<hr/>\n<h2 id=\"part-1\">二、数据方案总览</h2>\n<button aria-label=\"在画布展开表格 1\" class=\"rc-link r6-expand\" data-r=\"raw:0\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>层级</th>\n<th>数据类别</th>\n<th>代表数据集</th>\n<th>主要补齐的字段</th>\n</tr>\n</thead>\n<tbody>\n<tr class=\"r5-record\" data-i=\"0\" id=\"ref-0\">\n<td><strong>P0 核心</strong>@@ROW0@@</td>\n<td>同时含孔隙度+纵/横波+压力/饱和/方向的实验数据</td>\n<td>Ba et al. 2023；<button aria-label=\"预览 Thunderbox\" class=\"rc-inline r6-title\" data-i=\"0\" data-r=\"inline:0\" type=\"button\">Thunderbox</button>；Li et al. 2021</td>\n<td>Vp、Vs、围压、饱和、频散、层理方向</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"1\" id=\"ref-1\">\n<td><strong>P1 配套</strong>@@ROW1@@</td>\n<td>砂岩孔隙结构与微结构（CT、压汞、XRD、变形带）</td>\n<td>以色列露头砂岩；11 种商业砂岩 CT；McKinleyville/Moab 砂岩；<button aria-label=\"预览 Darley Dale\" class=\"rc-inline r6-title\" data-i=\"1\" data-r=\"inline:1\" type=\"button\">Darley Dale</button>；Berea 部分饱和</td>\n<td>孔隙结构、矿物组成、裂隙、饱和度分布</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"2\" id=\"ref-2\">\n<td><strong>P2 扩展</strong>@@ROW2@@</td>\n<td>跨盆地/跨露头汇编库</td>\n<td>站内高温岩石物性库、<button aria-label=\"预览 Valgarður\" class=\"rc-inline r6-title\" data-i=\"2\" data-r=\"inline:2\" type=\"button\">Valgarður</button>、PetroPhysical、ROCK-sc、P³ 等</td>\n<td>扩大岩性/地域覆盖，做背景与统计</td>\n</tr>\n</tbody>\n</table></div>\n<hr/>\n<h2 id=\"part-2\">三、P0：优先获取的“速度—孔隙度—条件”核心数据</h2>\n<h3 id=\"part-3\">1. 含盐水/气饱和 + 差异压力下的 Vp、Vs（泥质砂岩）</h3>\n<ul>\n<li><strong>名称/入口</strong>：Stress and frequency dependence of wave velocities in saturated rocks</li>\n<li><strong>说明</strong>：济阳坳陷约 2860 m 气藏<strong>泥质砂岩岩心 D</strong>，测量 P 波与 S 波速度随<strong>差异压力</strong>的变化，覆盖<strong>盐水饱和与气饱和</strong>、<strong>地震频段与超声频段</strong>。同一块样品同时控制孔隙度，可分离“压力—饱和度—频散”对速度的贡献。空间上另有四川盆地龙王庙组碳酸盐岩样品 C 作对照。</li>\n<li><strong>使用说明</strong>：Zenodo 开放获取（CC BY 4.0），直接下载 XLSX/TXT；适合做“同孔隙度下饱和与压力效应能造成多大速度差”的定量标尺。局限是砂岩仅 1 块，不能代表孔隙度序列。</li>\n</ul>\n<h3 id=\"part-4\">2. 轴向/径向 Vp、Vs + 矿物学 + CT + 组构（区分微裂隙与组构各向异性）</h3>\n<ul>\n<li><strong>名称/入口</strong>：Ultrasonic wave velocity, mineralogy, texture analysis, and CT Scan on samples from the Thunderbox gold mine</li>\n<li><strong>说明</strong>：西澳 Thunderbox 金矿 <strong>126 个钻孔岩心</strong>，在<strong>环境压力与原位围压</strong>下测<strong>轴向与径向 Vp、Vs</strong>，配套密度、孔隙度、XRD 矿物学、CT 与组构分析；核心目的正是<strong>区分“微裂隙引起的各向异性”与“组构/矿物引起的各向异性”</strong>。空间范围约 120.55–120.70°E、28.15–28.25°S。</li>\n<li><strong>使用说明</strong>：Mendeley Data 开放（CC BY 4.0）。优点是字段最全、含径向多方向测量；局限是岩性以玄武岩、英安岩为主，仅 13 个变砂岩，<strong>更适合作为方法学模板和端元样本</strong>，不宜直接当纯砂岩统计总体。</li>\n</ul>\n<h3 id=\"part-5\">3. 层理方向 + 围压 + 微裂隙演化的 P 波各向异性</h3>\n<ul>\n<li><strong>名称/入口</strong>：Influence of the microstructure on stress-dependent P-wave anisotropy in sandstone</li>\n<li><strong>说明</strong>：四川隆昌砂岩，分别**平行层理（SS-00）与垂直层理（SS-90）**取心，测围压与偏应力下的 <strong>P 波速度各向异性</strong>，结合微裂隙演化与矿物定向解释“各向异性反转”。空间范围约 105.03–105.44°E、29.19–29.54°N。</li>\n<li><strong>使用说明</strong>：Mendeley 开放（CC BY 4.0）。直接对应“测量方向”和“微裂隙”两个字段；局限是<strong>只有 Vp、没有 Vs</strong>，且为 2 块岩心 + DEM 模拟，样本量小。</li>\n</ul>\n<hr/>\n<h2 id=\"part-6\">四、P1：解释“同孔隙度、不同速度”的孔隙结构与微结构配套数据</h2>\n<p>这些数据多数不含完整 Vp/Vs，但能补足<strong>孔隙结构、矿物、裂隙、饱和度分布</strong>，适合与 P0 的速度数据配对解释。</p>\n<button aria-label=\"在画布展开表格 2\" class=\"rc-link r6-expand\" data-r=\"raw:1\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-1\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>数据集</th>\n<th>空间范围</th>\n<th>关键内容</th>\n<th>方案角色</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>Poromechanical analysis of sandstone cores containing deformation bands（McKinleyville/Moab）</td>\n<td>加州 40.72–40.95°N、124.25–123.85°W；犹他 38.4–38.8°N、109.85–109.5°W</td>\n<td>两个断裂带<strong>变形带砂岩</strong>，等静压三轴下孔隙度、渗透率、<strong>声波速度</strong></td>\n<td>跨露头对比 + 变形带微结构</td>\n</tr>\n<tr>\n<td>Petrophysical measurements of sandstone samples extracted from an outcrop</td>\n<td>以色列 Ein Qiniyye，约 35.74–35.80°E、33.18–33.23°N</td>\n<td>下白垩统露头<strong>3 个连续砂岩层</strong>：粒度、压汞、XRD、孔隙度、渗透率、<strong>micro-CT</strong></td>\n<td>孔隙结构/层间差异的独立约束</td>\n</tr>\n<tr>\n<td>11 Sandstones: raw, filtered and segmented data（DOI 10.17612/f4h1-w124）</td>\n<td>商业岩心，无地理坐标</td>\n<td>Berea、Bentheimer、Castlegate 等 <strong>11 种砂岩</strong>原始/分割 CT 体、孔隙度与渗透率</td>\n<td>孔隙拓扑端元；注意<strong>无 Vp/Vs</strong></td>\n</tr>\n<tr>\n<td>Darley Dale Sandstone AE Dataset (Confinement 20 MPa)</td>\n<td>英国 Portsmouth 实验室</td>\n<td>连通孔隙度 <strong>13.3%±0.8%</strong>，石英 69%/长石 26%/黏土 3%/云母 2%，20 MPa 围压三轴 + 声发射</td>\n<td>矿物组成与损伤微裂隙参照</td>\n</tr>\n<tr>\n<td>Experimental Data for “Seismic wave attenuation and dispersion due to partial fluid saturation”</td>\n<td>美国 Ohio，约 84.82–80.52°W、38.41–42.32°N</td>\n<td>Berea 砂岩<strong>部分饱和</strong>实验，X-ray CT 流体分布 + 0.1–1000 Hz 衰减/模量频散</td>\n<td>饱和非均匀性对速度/衰减的影响</td>\n</tr>\n</tbody>\n</table></div>\n<p>补充：PANGAEA 的 Berea/Boise 泥质砂岩有效应力—渗透率/孔隙体积数据（DOI 10.1594/pangaea.913507）和 ETH 的 Palanga 砂岩有效应力 + 9.6 µm CT 数据（DOI 10.3929/ethz-b-000413894），可补“围压—孔隙压缩—微结构”，但<strong>不直接给速度</strong>。</p>\n<hr/>\n<h2 id=\"part-7\">五、P2：跨盆地/跨露头的汇编库（扩大样本面）</h2>\n<p>站内海纳数据集里有几套跨区域汇编，适合做背景统计、筛选端元样品，或补足单点数据集覆盖不足的问题：</p>\n<ul>\n<li>Database of high-temperature rock properties：&gt;10,000 组温度—物性数据对，含密度、孔隙度、<strong>波速</strong>、抗压强度、弹性模量等，适合考察温度/岩性对速度的扰动。</li>\n<li>Valgarður — petrophysical, mineralogical and chemical properties of Icelandic rocks：1,072 个样品，含有效/总孔隙度、<strong>声波速度</strong>、渗透率、电阻率及 XRD/XRF 矿物学；跨冰岛多套地层，但以火山岩/地热系统为主，砂岩需筛。</li>\n<li>PetroPhysical Property Database：经典岩石物理、热物理与力学性质（波速、渗透率、热导率等），带详细元数据。</li>\n<li>ROCK-sc/10/4025 Database：40 种岩性、23 个国家、五大洲，含 9 项完整岩石参数，适合做跨区域背景。</li>\n<li>P3 PetroPhysical Property Database：跨盆地岩石物性汇编（水力、热物理、力学、电性、磁性），元数据含采样位置、岩相、年代与原始文献。</li>\n<li>Brine-CO2 flow-through test in synthetic sandstone with oblique fractures：<strong>人造斜裂缝砂岩</strong>，同时测超声 P/S 波速度与衰减、饱和度、应力——虽然不是天然样品，但对“裂缝—速度—饱和”机制很有用。</li>\n<li>Drainage capillary pressure distribution in a heterogeneous laminated sandstone：层状非均质砂岩排水过程 3D CT 与饱和度分布，补“饱和状态”的空间非均匀性。</li>\n</ul>\n<hr/>\n<h2 id=\"part-8\">六、落地建议与关键提醒</h2>\n<p><strong>1. 建议的获取顺序</strong></p>\n<ol>\n<li>先下 P0 三套：用 Ba 2023 建立“压力/饱和/频散”校正基线，用 Thunderbox 学“微裂隙 vs 组构”判别流程，用 Li 2021 补“方向—围压—各向异性”机制。</li>\n<li>再用 P1 的 CT/压汞/XRD 数据解释孔隙结构与矿物差异，把“同孔隙度不同速度”归因到裂隙密度、孔隙形状、黏土含量或矿物定向。</li>\n<li>最后用 P2 汇编库扩大岩性与地域覆盖，做统计背景和外部验证。</li>\n</ol>\n<p><strong>2. 筛选数据时的硬性检查清单</strong></p>\n<ul>\n<li>是否同时报告 <strong>Vp 与 Vs</strong>（只有 Vp 无法算泊松比/区分流体与骨架效应）；</li>\n<li>是否注明<strong>饱和介质与饱和度</strong>（干燥/水饱和/部分饱和/油/气）；</li>\n<li>是否给出<strong>围压或有效压力范围</strong>（超声波速度对压力极敏感）；</li>\n<li>是否说明<strong>取心方向与层理关系</strong>（平行/垂直/任意）；</li>\n<li>是否配套<strong>孔隙度测量方法</strong>（氦孔隙度/CT/MICP 口径不同）；</li>\n<li>是否提供<strong>原始波形或仅提供汇总速度</strong>（前者可重处理，后者口径固定）。</li>\n</ul>\n<p><strong>3. 主要缺口</strong></p>\n<ul>\n<li>公开数据中**“同一孔隙度、不同速度”的系统对照样品极少**，需要你从多个单点数据集里挑端元，或联系作者索取未发表样品；</li>\n<li>经典岩石物理文献（如速度—孔隙度—黏土含量关系）的数据多以<strong>论文附表/作者提供</strong>形式存在，公开仓库未必收录；</li>\n<li>超声频段（MHz）与地震频段（Hz）存在<strong>频散</strong>，跨数据集合并时必须统一频率口径，否则“速度差异”可能来自测量频率而非岩石本身。</li>\n</ul>\n<p><strong>4. 可继续检索的关键词</strong></p>\n<p><code>ultrasonic velocity</code> + <code>sandstone</code>、<code>velocity-porosity relation</code>、<code>confining pressure</code> + <code>saturation</code>、<code>microcrack anisotropy</code>、<code>digital rock physics</code>、<code>deformation band sandstone</code>。除上述平台外，可继续在 PANGAEA、Zenodo、Mendeley Data、GFZ Data Services、Digital Rocks Portal、USGS ScienceBase、SEG Open Data 中按这些词检索。</p>\n<p>如果你愿意，我可以下一步把其中 2–3 套数据的具体变量表、样品清单和下载文件结构整理成一张“可直接合并的分析表”字段对照。</p>\n",
    "flow": "text",
    "rank": 12,
    "loc": [
      7,
      0,
      0
    ],
    "countTables": 2
  },
  "743": {
    "id": "743",
    "label": "近岸藻华",
    "title": "质量标志",
    "scope": "近岸水域",
    "period": "卫星与现场",
    "q": "我在做近岸藻华识别，想用卫星叶绿素a高值区当线索，需要获取近岸海域叶绿素a二级产品（含浑浊水体、太阳耀斑等质量标志）、有效像元采样范围，以及同日现场叶绿素或光谱验证数据，应该去哪里找？",
    "time": "159.8s",
    "answer": "先用二级产品的质量标志剔除污染像元，再用同日现场观测核对高值区。",
    "note": "仅凭叶绿素高值无法确认藻华。",
    "steps": [
      "限定对象 · 近岸水域",
      "整理 3 条记录 · 质量标志",
      "仅凭叶绿素高值无法确认藻华。"
    ],
    "rows": [
      {
        "name": "OLCI",
        "role": "水色筛查",
        "kind": "观测",
        "spec": "L2",
        "status": "标志待核",
        "access": "依原答线索核查获取条件",
        "detail": "水色筛查 · 标志待核。仅凭叶绿素高值无法确认藻华。",
        "source": "近岸藻华 · 水色筛查",
        "line": 51,
        "quote": "P0  ·  静止/极轨海洋水色 L2（GOCI、OLCI、MODIS、VIIRS）  ·  核心证据：chl-a 高值区与质量标志  ·  NASA OB.DAAC",
        "url": "",
        "point": null,
        "anchor": "r0",
        "identity": "743/51/OLCI",
        "inText": true
      },
      {
        "name": "PANGAEA v3",
        "role": "现场验证",
        "kind": "观测",
        "spec": "生物光学",
        "status": "时差待核",
        "access": "依原答线索核查获取条件",
        "detail": "现场验证 · 时差待核。仅凭叶绿素高值无法确认藻华。",
        "source": "近岸藻华 · 现场验证",
        "line": 52,
        "quote": "P0  ·  现场生物光学汇编（PANGAEA v3）  ·  独立验证：chl-a、Rrs、IOP、Kd、TSM  ·  PANGAEA",
        "url": "",
        "point": null,
        "anchor": "r1",
        "identity": "743/52/PANGAEA v3",
        "inText": true
      },
      {
        "name": "GLORIA",
        "role": "浑浊水体",
        "kind": "辅助",
        "spec": "高光谱",
        "status": "位置待核",
        "access": "依原答线索核查获取条件",
        "detail": "浑浊水体 · 位置待核。仅凭叶绿素高值无法确认藻华。",
        "source": "近岸藻华 · 浑浊水体",
        "line": 53,
        "quote": "P0  ·  近岸高光谱 Rrs + 水质（GLORIA）  ·  近岸/浑浊水体验证与算法调参  ·  PANGAEA",
        "url": "",
        "point": null,
        "anchor": "r2",
        "identity": "743/53/GLORIA",
        "inText": true
      }
    ],
    "geo": null,
    "ask": "使用这些资料前还需核对什么？",
    "reply": "仅凭叶绿素高值无法确认藻华。",
    "family": "oneearth_scinet",
    "body": "<h2 id=\"part-0\">先给结论</h2>\n<p>按你的三个需求，最省事的组合是：</p>\n<ul>\n<li><strong>卫星叶绿素 a 二级产品（含质量标志）</strong> → <strong>NASA OB.DAAC</strong>（GOCI / MODIS-Aqua / VIIRS / Sentinel-3 OLCI / SeaWiFS 的 L2 OC 产品），质量标志就是产品里的 <code>l2_flags</code> 位掩码，<code>HIGLINT</code>（太阳耀斑）、<code>TURBIDW</code>（浑浊水体）、<code>CLOUD</code>、<code>HISOLZEN</code> 等都在里面。</li>\n<li><strong>有效像元采样范围</strong> → 不是单独一个数据集，而是由 L2 的 <code>latitude/longitude</code> 数组 + <code>l2_flags</code> 共同决定；匹配现场数据时业界常用 <strong>3×3 像元窗口 + ±3 h 时间窗</strong>。</li>\n<li><strong>同日现场叶绿素/光谱验证</strong> → 首选 <strong>PANGAEA 全球生物光学现场汇编 v3</strong>（已合并 AERONET-OC、SeaBASS、MOBY、BOUSSOLE、HOT、BATS 等），近岸高光谱再加 <strong>GLORIA</strong>，事件/航次再补 <strong>SeaBASS</strong> 与 <strong>AERONET-OC</strong>。</li>\n</ul>\n<blockquote>\n<p>说明：你没有给出具体海域和时段，下面按“全球可用 + 中国近海优先”来给；如果你告诉我具体海湾、年份和卫星，我可以把范围、产品和匹配方案再缩一圈。</p>\n</blockquote>\n<hr/>\n<h2 id=\"part-1\">一、问题对齐与总体判断</h2>\n<p><strong>你的链条</strong>：近岸藻华识别 → 用卫星 chl-a 高值区当线索 → 需要可信的 L2 chl-a（带浑浊/耀斑等质量标志）→ 需要知道哪些像元真正可用、覆盖多大 → 用同日现场 chl-a 或光谱做验证/定标。</p>\n<p><strong>现有证据下能回答的</strong>：</p>\n<ul>\n<li>哪套 L2 产品有你要的波段、分辨率、重访和标志位；</li>\n<li>如何从 <code>l2_flags</code> 里筛出“非浑浊、非耀斑、非云、非陆地”的有效像元；</li>\n<li>去哪里拿同日/近同日的现场 chl-a 与 Rrs 光谱。</li>\n</ul>\n<p><strong>只能部分回答的</strong>：</p>\n<ul>\n<li>“同日”现场数据在全球近岸都很稀疏，多数研究实际用的是 ±3 h（现场光学站可到 ±1 h，航次可放宽到 ±12 h）；</li>\n<li>中国近岸高频、连续、可公开下载的现场 chl-a/光谱仍然偏少，常需向航次项目或海洋数据中心申请。</li>\n</ul>\n<p><strong>不能回答的</strong>：</p>\n<ul>\n<li>不能保证某个具体日期、具体海湾一定同时有“晴空 L2 + 同日现场”配对；这必须按你的 ROI 和时间窗实际检索后才能确定。</li>\n</ul>\n<hr/>\n<h2 id=\"part-2\">二、数据方案全景</h2>\n<button aria-label=\"在画布展开表格 1\" class=\"rc-link r6-expand\" data-r=\"raw:0\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>层次</th>\n<th>数据类别</th>\n<th>方案角色</th>\n<th>主要入口</th>\n</tr>\n</thead>\n<tbody>\n<tr class=\"r5-record\" data-i=\"0\" id=\"ref-0\">\n<td>P0@@ROW0@@</td>\n<td>静止/极轨海洋水色 L2（GOCI、<button aria-label=\"预览 OLCI\" class=\"rc-inline r6-title\" data-i=\"0\" data-r=\"inline:0\" type=\"button\">OLCI</button>、MODIS、VIIRS）</td>\n<td>核心证据：chl-a 高值区与质量标志</td>\n<td>NASA OB.DAAC</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"1\" id=\"ref-1\">\n<td>P0@@ROW1@@</td>\n<td>现场生物光学汇编（<button aria-label=\"预览 PANGAEA v3\" class=\"rc-inline r6-title\" data-i=\"1\" data-r=\"inline:1\" type=\"button\">PANGAEA v3</button>）</td>\n<td>独立验证：chl-a、Rrs、IOP、Kd、TSM</td>\n<td>PANGAEA</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"2\" id=\"ref-2\">\n<td>P0@@ROW2@@</td>\n<td>近岸高光谱 Rrs + 水质（<button aria-label=\"预览 GLORIA\" class=\"rc-inline r6-title\" data-i=\"2\" data-r=\"inline:2\" type=\"button\">GLORIA</button>）</td>\n<td>近岸/浑浊水体验证与算法调参</td>\n<td>PANGAEA</td>\n</tr>\n<tr>\n<td>P1</td>\n<td>SeaBASS / AERONET-OC / BOUSSOLE</td>\n<td>同日或准同日现场光学与色素</td>\n<td>NASA SeaBASS、AERONET</td>\n</tr>\n<tr>\n<td>P1</td>\n<td>现场 HPLC 色素 + 高光谱 Rrs</td>\n<td>叶绿素与群落信息验证</td>\n<td>PANGAEA</td>\n</tr>\n<tr>\n<td>P1</td>\n<td>BGC-Argo 生物光学库</td>\n<td>开阔水/陆架补充验证</td>\n<td>SEANOE</td>\n</tr>\n<tr>\n<td>P1</td>\n<td>长时序 L3（OC-CCI、MODIS L3 CHL）</td>\n<td>背景场、气候态、异常检测</td>\n<td>CEDA、海纳平台</td>\n</tr>\n<tr>\n<td>P2</td>\n<td>WOD 现场叶绿素剖面</td>\n<td>历史现场补充</td>\n<td>海纳平台 / NOAA NCEI</td>\n</tr>\n</tbody>\n</table></div>\n<hr/>\n<h2 id=\"part-3\">三、卫星叶绿素 a 二级产品（含质量标志）</h2>\n<h3 id=\"part-4\">3.1 核心 L2 产品</h3>\n<p><strong>① GOCI L2 Ocean Color（近岸首选，西北太平洋/东海）</strong></p>\n<ul>\n<li>500 m、每小时 1 景、每天 8 景；覆盖以 36°N、130°E 为中心约 2500 km × 2500 km，2011-04 至 2021-03（GOCI-I）。静止轨道的好处是<strong>一天 8 次</strong>，可以用“选时段”规避太阳耀斑，也适合看藻华日变化。</li>\n<li>适合中国东海、黄海、长江口、台湾海峡北部；GOCI-II（2020 年起）可作后续延伸。</li>\n<li>GOCI Level 2 Ocean Color Data Version 2014</li>\n</ul>\n<p><strong>② Sentinel-3 OLCI L2 EFR Ocean Color（近岸分辨率最好）</strong></p>\n<ul>\n<li>300 m 全分辨率、双星（S3A/S3B）约 1–2 天重访，全球覆盖；适合中等尺度海湾和河口羽流。</li>\n<li>Sentinel-3B OLCI Earth-observation, Full Resolution (EFR) Ocean Color (OC) Data</li>\n</ul>\n<p><strong>③ Aqua MODIS L2 Ocean Color（长时序、每天过境）</strong></p>\n<ul>\n<li>1 km、2002 年至今（R2022 重处理），全球；适合做多年藻华频率和异常。</li>\n<li>Aqua MODIS Level 2 Ocean Color Data, Version R2022.0</li>\n</ul>\n<p><strong>④ VIIRS L2 Ocean Color（750 m，接替 MODIS）</strong></p>\n<ul>\n<li>Suomi-NPP / NOAA-20 / NOAA-21 三颗，750 m、每日；做 2012 年之后的长时序和近实时都合适。</li>\n<li>Suomi-NPP VIIRS Level 2 Ocean Color Data, Version R2022.0</li>\n</ul>\n<p><strong>⑤ SeaWiFS L2 Ocean Color（1997–2010 历史基线）</strong></p>\n<ul>\n<li>1 km；如果要做“近 25 年藻华变化”，用它补 MODIS 之前。</li>\n<li>SeaWiFS Level 2 Ocean Color Data Version 2014</li>\n</ul>\n<h3 id=\"part-5\">3.2 长时序/网格化补充（不是 L2，但做背景有用）</h3>\n<ul>\n<li><strong>ESA OC-CCI v6.0（4 km，1997–2022）</strong>：多传感器融合、带不确定性字段，适合做气候态、距平、藻华年际对比；不能替代 L2 的单日像元级判断。\nESA Ocean Colour Climate Change Initiative (Ocean_Colour_cci): Version 6.0, 4km resolution data</li>\n<li><strong>Aqua MODIS L3 全球 CHL（海纳站内，可直接看/下载）</strong>：\nAqua MODIS Level-3 Global Mapped Chlorophyll (CHL) Data, version 2022.0</li>\n</ul>\n<hr/>\n<h2 id=\"part-6\">四、质量标志与“有效像元采样范围”怎么定</h2>\n<h3 id=\"part-7\">4.1 质量标志：就看 <code>l2_flags</code></h3>\n<p>OB.DAAC 的 L2 OC 产品（GOCI/MODIS/VIIRS/SeaWiFS，以及 NASA 处理的 OLCI）都带 <code>l2_flags</code> 整型位掩码。近岸藻华最该关心的位：</p>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-1\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>标志</th>\n<th>含义</th>\n<th>对你的影响</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td><code>LAND</code></td>\n<td>陆地</td>\n<td>近岸必须去掉，否则海岸线附近全是假高值</td>\n</tr>\n<tr>\n<td><code>CLOUD</code> / <code>CLDICE</code></td>\n<td>云/云冰</td>\n<td>直接剔除</td>\n</tr>\n<tr>\n<td><code>HIGLINT</code></td>\n<td>高太阳耀斑</td>\n<td>藻华高值区最容易被耀斑伪装，必须剔</td>\n</tr>\n<tr>\n<td><code>HILT</code></td>\n<td>高入瞳辐亮度</td>\n<td>常与耀斑/薄云伴生</td>\n</tr>\n<tr>\n<td><code>HISATZEN</code> / <code>HISOLZEN</code></td>\n<td>卫星/太阳天顶角过大</td>\n<td>近岸低太阳高度角时误差大</td>\n</tr>\n<tr>\n<td><code>STRAYLIGHT</code></td>\n<td>杂散光</td>\n<td>近岸亮目标附近常见</td>\n</tr>\n<tr>\n<td><code>TURBIDW</code></td>\n<td>浑浊水体</td>\n<td><strong>不是“坏像元”，而是提示标准 chl-a 算法在此不可靠</strong>，需换区域算法或降权</td>\n</tr>\n<tr>\n<td><code>COASTZ</code></td>\n<td>近岸/浅水</td>\n<td>需结合水深和底质影响判断</td>\n</tr>\n<tr>\n<td><code>LOWLW</code></td>\n<td>离水辐射过低</td>\n<td>常为云影/算法失败</td>\n</tr>\n<tr>\n<td><code>NAVFAIL</code> / <code>FILTER</code></td>\n<td>定位失败/被滤波</td>\n<td>剔除</td>\n</tr>\n</tbody>\n</table></div>\n<blockquote>\n<p>注意：不同任务/版本的位序可能调整，<strong>务必以你下载的那一版产品自带的 flags 定义（NetCDF 属性或 product spec）为准</strong>。ESA OLCI 的 L2 WFR 用 <code>WQSF</code> 质量层，命名不同（land、cloud、sun_glint_risk、high_glint 等），逻辑一样：先看质量层，再做掩膜。</p>\n</blockquote>\n<h3 id=\"part-8\">4.2 有效像元采样范围：三步确定</h3>\n<ol>\n<li><strong>地理范围</strong>：L2 是 swath，不是矩形网格。用 <code>latitude/longitude</code> 数组取 ROI 内的像元，再用 flags 剔除，得到“有效像元”的实际分布；报告时给出 ROI 内有效像元数、有效比例、以及有效像元的经纬度包络（min/max）。</li>\n<li><strong>像元窗口</strong>：现场点匹配常用 <strong>3×3 像元</strong>取均值（也可 5×5）；同时计算窗口内变异系数 CV（常用阈值 0.15/0.2/0.4），CV 太大说明空间不代表性。</li>\n<li><strong>时间窗口</strong>：现场光学站常用 <strong>±1 h</strong>；普通航次/水样常用 <strong>±3 h</strong>；跨日或船速快时可放宽到 <strong>±12 h</strong>，但要单独标记、不要和严格同日样本混在一起统计。</li>\n</ol>\n<p>一个可直接用的掩膜示例（位序请按你的产品文档核对）：</p>\n<pre><code class=\"language-python\">import xarray as xr, numpy as np\n\nds = xr.open_dataset(fn)\nflags = ds[\"l2_flags\"].values\nbad_bits = {\"LAND\":0, \"CLOUD\":1, \"HIGLINT\":2, \"HISOLZEN\":10,\n            \"TURBIDW\":9, \"NAVFAIL\":12, \"FILTER\":13}\nvalid = np.ones(flags.shape, dtype=bool)\nfor b in bad_bits.values():\n    valid &amp;= ((flags &gt;&gt; b) &amp; 1) == 0\n\nchl = ds[\"chlor_a\"].where(valid)\n</code></pre>\n<h3 id=\"part-9\">4.3 近岸使用注意（很关键）</h3>\n<ul>\n<li><strong>标准 <code>chlor_a</code>（OCx + CI）主要针对 Case-1 清水</strong>。在浑浊近岸，悬浮泥沙会让蓝绿波段比值失真，<code>TURBIDW</code> 像元上的高 chl-a 很可能是<strong>泥沙假高值</strong>。建议同时看：\n<ul>\n<li>Rrs 光谱形状（是否被泥沙主导）；</li>\n<li>红/近红外波段与 FAI（漂浮藻类指数，针对水面浮游藻席）；</li>\n<li>TSS/后向散射产品（若有）；</li>\n<li>区域算法（如东海常用的 OC4/区域经验算法、C2RCC、ACOLITE、QAA 等）。</li>\n</ul>\n</li>\n<li><strong>耀斑</strong>：GOCI 一天 8 景，优先选耀斑少的时段；极轨卫星只能靠 <code>HIGLINT</code> 剔除。</li>\n<li><strong>邻近效应（adjacency）</strong>：近岸亮陆地/浅水会污染邻近像元，离岸 1–2 km 内的像元要谨慎。</li>\n<li><strong>深度口径</strong>：卫星代表第一光学深度（约 1/Kd，浑浊近岸可能只有 1–3 m），现场若采 0–0.5 m 或 5 m，二者不完全等价，验证时要说明。</li>\n</ul>\n<hr/>\n<h2 id=\"part-10\">五、同日现场叶绿素 / 光谱验证数据去哪里找</h2>\n<h3 id=\"part-11\">5.1 首选：全球生物光学现场汇编 v3（一个表解决大半问题）</h3>\n<ul>\n<li>覆盖 <strong>1997–2021</strong>，合并了 MOBY、BOUSSOLE、AERONET-OC、SeaBASS、NOMAD、MERMAID、AMT、ICES、HOT、GeP&amp;CO 等来源；变量包括<strong>光谱 Rrs、chl-a（HPLC 与荧光）、IOP、Kd、TSM</strong>，已做均一化与质控，约 15 万行。</li>\n<li>这是做 L2 验证最省事的“总表”，很多 VIIRS/OC-CCI 验证论文直接用它做 3×3 ±3 h 匹配。</li>\n<li>A compilation of global bio-optical in situ data for ocean-colour satellite applications - version 3</li>\n</ul>\n<h3 id=\"part-12\">5.2 近岸/浑浊水体：GLORIA</h3>\n<ul>\n<li><strong>7,572 条</strong> 350–900 nm、1 nm 间隔的高光谱 Rrs，附带同点位 chl-a、TSS、CDOM、Secchi 深度；来自 53 家机构、450 个水体，明确覆盖<strong>海岸带与内陆浑浊水</strong>。</li>\n<li>与 GOCI 区域高度相关：其使用案例包含 <strong>海州湾、厦门、东京湾</strong> 等 GOCI 覆盖区，适合中国近岸算法调参和验证。</li>\n<li>GLORIA - A global dataset of remote sensing reflectance and water quality from inland and coastal waters</li>\n</ul>\n<h3 id=\"part-13\">5.3 HPLC 色素 + 高光谱 Rrs（验证 chl-a 与群落）</h3>\n<ul>\n<li>全球表层 HPLC 色素（Tchla、Fuco、Perid、Zea 等）+ 400–700 nm、1 nm 的 Rrs，来自 ANT、NAAMES、SABOR、Tara、RemSensPOC、BIOSOPE、EXPORTS 等航次。偏开阔洋，但可作为“高质量 chl-a 真值”补充。</li>\n<li>Global surface ocean HPLC phytoplankton pigments and hyperspectral remote sensing reflectance</li>\n</ul>\n<h3 id=\"part-14\">5.4 SeaBASS 与 AERONET-OC（找“同日”的主力）</h3>\n<ul>\n<li><strong>SeaBASS</strong> 是 NASA 的生物光学现场归档，按实验组织，可直接按日期/位置检索：\n<ul>\n<li><code>RED_TIDE</code>：赤潮专项现场数据（正是藻华场景）；</li>\n<li><code>BOUSSOLE</code>：地中海固定站，长期高频 Rrs/色素；</li>\n<li><code>NAAMES</code>、<code>EXPORTS</code>：北大西洋/北太平洋航次，chl-a 与光学配套。</li>\n<li>入口：<a href=\"https://seabass.gsfc.nasa.gov/\" rel=\"noopener noreferrer\" target=\"_blank\">https://seabass.gsfc.nasa.gov/</a></li>\n</ul>\n</li>\n<li><strong>AERONET-OC</strong>：全球近岸固定平台，自动观测标准化离水辐射，是“同日 Rrs 验证”的最佳来源；站点在美洲、欧洲较多，中国近岸站点较少，需要按你的海域先查站点覆盖。</li>\n<li>匹配建议：AERONET-OC 用 ±1 h + 3×3；船测用 ±3 h + 3×3；跨日样本单独标记。</li>\n</ul>\n<h3 id=\"part-15\">5.5 其他可用现场源</h3>\n<ul>\n<li><strong>BGC-Argo 生物光学库</strong>（2012–2016，全球开阔洋，第一光学深度 chl-a、Kd、bbp）：\nA global bio-optical database derived from Biogeochemical Argo float measurements within the layer of interest for field and remote ocean color applications</li>\n<li><strong>WOD 世界海洋数据库</strong>（1772 至今，含叶绿素剖面；海纳站内可直接检索）：\nWorld Ocean Database data product series</li>\n<li><strong>已配对的卫星-现场数据集</strong>（省去自己匹配）：GlobColour Rrs + 现场 PFT chl-a + CMEMS SST，2002–2012 单像元匹配：\nA data set of collocated satellite remote sensing reflectance from GlobColour merged products</li>\n</ul>\n<h3 id=\"part-16\">5.6 中国近岸的缺口</h3>\n<ul>\n<li>公开、逐日、带光谱的中国近岸现场 chl-a 仍然零散。可补的方向：\n<ul>\n<li><strong>国家海洋科学数据中心 / 自然资源部海洋一所、二所</strong> 的航次与浮标数据（多需申请或协作）；</li>\n<li>沿海省市海洋预报台/赤潮监测网的赤潮事件记录（多为内部或年报）；</li>\n<li>PANGAEA、SeaBASS 上中国近海航次的零散提交（如长江口、南海北部）；</li>\n<li>若你所在单位有共享协议，优先拿<strong>赤潮发生日的现场 chl-a + 光谱</strong>，这比“全年随机匹配”对藻华识别更有价值。</li>\n</ul>\n</li>\n</ul>\n<hr/>\n<h2 id=\"part-17\">六、落地建议（按顺序做）</h2>\n<ol>\n<li><strong>先定 ROI 和时段</strong>：例如“长江口—舟山 2015–2020 年 4–9 月”。ROI 决定选 GOCI（东海）还是 OLCI（更细）为主。</li>\n<li><strong>下载 L2</strong>：OB.DAAC 按 ROI+日期批量取 GOCI/OLCI/MODIS/VIIRS 的 OC L2（NetCDF4）；同时保留 <code>l2_flags</code> 和 <code>latitude/longitude</code>。</li>\n<li><strong>做有效像元统计</strong>：逐景输出“ROI 内总像元、有效像元、各标志占比、有效像元经纬度包络”。这一步就是你说的“有效像元采样范围”。</li>\n<li><strong>提取 chl-a 高值区</strong>：在有效像元上做阈值/分位数/异常（相对气候态）识别；对 <code>TURBIDW</code> 像元单独一层，不要和清水像元混在一起下结论。</li>\n<li><strong>匹配现场</strong>：先用 PANGAEA v3 总表做全局匹配；近岸再用 GLORIA、SeaBASS、AERONET-OC 补；严格按 ±3 h + 3×3，记录 CV 和匹配距离。</li>\n<li><strong>验证与调参</strong>：分水类型（清水陆架/浑浊陆架/浑浊近岸/开阔洋）分别统计 R²、RMSD、APD、bias；若浑浊类偏差大，考虑区域算法或对 <code>TURBIDW</code> 降权。</li>\n<li><strong>藻华识别</strong>：把“chl-a 高值 + 光谱形状 + （可选）FAI/红色波段”组合，降低泥沙假高值；用现场赤潮事件做混淆矩阵，而不只是回归。</li>\n</ol>\n<p><strong>样本量粗估（需按你的实际 ROI 调整）</strong>：</p>\n<ul>\n<li>若 ROI 约 100 km × 100 km，GOCI 500 m 约 4 万像元/景；经云、耀斑、浑浊、近岸掩膜后，单景有效比例常在 10%–40%。</li>\n<li>每天 8 景 × 一季 90 天 ≈ 720 景；真正晴空可用可能 50–150 景。做算法验证建议每个水类型至少 <strong>50–100 对</strong>匹配；做藻华识别评估建议 <strong>≥30 个藻华景 + 30 个非藻华景</strong>。</li>\n</ul>\n<hr/>\n<h2 id=\"part-18\">七、边界与风险提示</h2>\n<ul>\n<li><strong>“同日”是最大约束</strong>：现场数据再全，也很难和卫星过境严格同日同小时；建议明确区分“严格同日（±3 h）”“准同日（±12 h）”“非同日（仅用于算法训练）”三档，不要混统。</li>\n<li><strong>浑浊水体是核心误差源</strong>：<code>TURBIDW</code> 不是简单剔除就完事，它标记的是“标准算法不适用”；近岸藻华最容易在这里出假高值。</li>\n<li><strong>耀斑与薄云</strong>：<code>HIGLINT</code> 必须剔；GOCI 的多时次是优势，极轨卫星只能靠标志位。</li>\n<li><strong>尺度代表性</strong>：3×3 像元（GOCI 约 1.5 km、OLCI 约 0.9 km、MODIS 约 3 km）与现场点/船测轨迹的空间代表性不同，报告时要写清。</li>\n<li><strong>覆盖限制</strong>：GOCI 只覆盖西北太平洋；OLCI 全球但重访 1–2 天；MODIS/VIIRS 每天但 750 m–1 km，小海湾可能只有几个像元。</li>\n<li><strong>数据许可</strong>：OB.DAAC 需 Earthdata 登录（免费）；PANGAEA 多为 CC-BY；OC-CCI 需 CEDA 注册；国内数据中心多需申请。</li>\n</ul>\n<p>如果你把<strong>具体海域、时间范围、打算主用哪颗卫星</strong>告诉我，我可以进一步帮你：① 判断该海域 GOCI/OLCI/MODIS 哪个有效像元最多；② 列出该区域可用的 AERONET-OC/SeaBASS 站点；③ 给一套具体的标志位组合和匹配参数。</p>\n",
    "flow": "text",
    "rank": 13,
    "loc": [
      7,
      4,
      0
    ],
    "countTables": 2,
    "spaceInfo": "原答含零点及重复参考位置，需核查实际观测范围"
  },
  "745": {
    "id": "745",
    "label": "多波束测深",
    "title": "航次配准",
    "scope": "大西洋航次",
    "period": "测线重叠区",
    "q": "我在做多波束海底地形测量，两条相邻测线边缘拼接不吻合，想区分姿态偏差和声速改正偏差；需要相邻测线重叠区波束级原始水深、作业同步的船体姿态和声速剖面，以及交叉/往返测线数据，应该去哪里获取？",
    "time": "126.71s",
    "answer": "从原始波束记录入手，把姿态和声速资料配到同一航次。仅靠拼接偏差无法判断原因。",
    "note": "各航次的参考点只供定位。需核查测线是否有重叠。",
    "steps": [
      "限定对象 · 大西洋航次",
      "整理 3 条记录 · 航次配准",
      "各航次的参考点只供定位。需核查测线是否有重叠。"
    ],
    "rows": [
      {
        "name": "M154/1",
        "role": "波束记录",
        "kind": "航次",
        "spec": "EM122",
        "status": "姿态待核",
        "access": "依原答线索核查获取条件",
        "detail": "波束记录 · 姿态待核。各航次的参考点只供定位。需核查测线是否有重叠。",
        "source": "多波束测深 · 波束记录",
        "line": 51,
        "quote": "- M154/1 EM122 原始数据｜`10.1594/PANGAEA.935598`｜CC BY 4.0",
        "url": "https://doi.org/10.1594/pangaea.935598",
        "point": [
          -45.5658,
          17.0304
        ],
        "anchor": "pM154/1",
        "spatial": {
          "body": "earth",
          "geometry": "reference",
          "source": 51
        },
        "identity": "https://doi.org/10.1594/pangaea.935598",
        "inText": true
      },
      {
        "name": "MSM122",
        "role": "波束记录",
        "kind": "航次",
        "spec": "EM122",
        "status": "声速待核",
        "access": "依原答线索核查获取条件",
        "detail": "波束记录 · 声速待核。各航次的参考点只供定位。需核查测线是否有重叠。",
        "source": "多波束测深 · 波束记录",
        "line": 52,
        "quote": "- MSM122 EM122 原始数据｜`10.1594/PANGAEA.965974`｜CC BY 4.0",
        "url": "https://doi.org/10.1594/pangaea.965974",
        "point": [
          -41.9055,
          40.34915
        ],
        "anchor": "pMSM122",
        "spatial": {
          "body": "earth",
          "geometry": "reference",
          "source": 52
        },
        "identity": "https://doi.org/10.1594/pangaea.965974",
        "inText": true
      },
      {
        "name": "M167",
        "role": "波束记录",
        "kind": "航次",
        "spec": "EM122",
        "status": "测线待核",
        "access": "依原答线索核查获取条件",
        "detail": "波束记录 · 测线待核。各航次的参考点只供定位。需核查测线是否有重叠。",
        "source": "多波束测深 · 波束记录",
        "line": 53,
        "quote": "- M167 EM122 原始数据｜`10.1594/PANGAEA.938121`｜CC BY 4.0",
        "url": "https://doi.org/10.1594/pangaea.938121",
        "point": [
          -6.38675,
          38.3558
        ],
        "anchor": "pM167",
        "spatial": {
          "body": "earth",
          "geometry": "reference",
          "source": 53
        },
        "identity": "https://doi.org/10.1594/pangaea.938121",
        "inText": true
      }
    ],
    "geo": {
      "lon": -26,
      "lat": 29,
      "zoom": 2.55,
      "caption": "资料参考点 · 未提供覆盖边界"
    },
    "ask": "使用这些资料前还需核对什么？",
    "reply": "各航次的参考点只供定位。需核查测线是否有重叠。",
    "family": "oneearth_scinet",
    "body": "<h2 id=\"part-0\">先对齐口径</h2>\n<p>你的目标是<strong>归因</strong>：相邻测线重叠区的水深不吻合，是由姿态（roll/pitch/heading/heave 及安装偏差、时延）造成，还是由声速改正（SVP 误差、折射/射线弯曲）造成。要区分两者，四类数据必须<strong>同源、同步、波束级</strong>，而且最好包含“同线反向、交叉、重复”三种几何。当前未限定海域和船型，我按“<strong>本船原始采集文件优先 → 公开原始档案做方法验证 → 网格产品仅作背景</strong>”三条线给出。</p>\n<p>关键判断：<strong>姿态和 SVP 在公开产品里几乎不会以“已标注误差类型”的形式提供</strong>；公开可得的、真正能支撑波束级归因的，只有<strong>原始声呐文件</strong>（Kongsberg <code>.all/.kmall</code>、Reson <code>.s7k</code>、Teledyne <code>.pds</code>）。这些文件本身就把 beam-level 水深、姿态数据报、换能器处声速、SVP 和导航打包在一起。所以“去哪获取”的第一步不是找数据集，而是找<strong>原始文件档案</strong>。</p>\n<hr/>\n<h2 id=\"part-1\">一、四类数据的真实载体（先看这张表）</h2>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>需求</th>\n<th>在原始文件中的位置</th>\n<th>公开档案是否提供</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>① 重叠区波束级原始水深</td>\n<td>每个 ping 的 beam 记录：beam 号、beam 角、双程走时、横距、深度</td>\n<td>是（原始多波束档案）</td>\n</tr>\n<tr>\n<td>② 同步船体姿态</td>\n<td>姿态数据报：heave/roll/pitch/heading + 时标（POSMV、Seapath、HYDRINS 等）</td>\n<td>通常随原始文件一并归档</td>\n</tr>\n<tr>\n<td>③ 声速剖面 SVP</td>\n<td>换能器处声速 + 投放的 SVP/CTD、XBT 剖面</td>\n<td>部分航次明确随数据发布</td>\n</tr>\n<tr>\n<td>④ 交叉/往返测线</td>\n<td>不是单独数据集，而是航次内相邻/重复/正交测线</td>\n<td>需选有密集网格或重复线的航次</td>\n</tr>\n</tbody>\n</table></div>\n<p>因此，<strong>若你手上有本船原始文件，这四类已经在手</strong>：先用 MB-System（<code>mblist -M\"attitude\"</code>、<code>mbsvp</code>）、QPS Qimera 或 Caris HIPS 把姿态、SVP、beam 角、横距逐 beam 导出，再做下面的残差分析。没有本船数据时，才走公开档案。</p>\n<hr/>\n<h2 id=\"part-2\">二、核心：公开的“原始多波束 + 姿态 + SVP”档案</h2>\n<h3 id=\"part-3\">1. NOAA NCEI Multibeam Bathymetry Database（MBBDB）— 全球、最直接</h3>\n<ul>\n<li><strong>入口</strong>：Multibeam Bathymetry Database (MBBDB)｜DOI <code>10.7289/v56t0jnc</code>｜<a href=\"https://www.ncei.noaa.gov/access/metadata/landing-page/bin/iso?id=gov.noaa.ngdc:G01034\" rel=\"noopener noreferrer\" target=\"_blank\">NCEI 元数据页</a></li>\n<li><strong>是什么</strong>：NCEI 明确说明其归档的是 <strong>raw (as collected) sonar data files</strong>，并附带 ancillary data、处理后版本和元数据；覆盖从 1980 年代至今、全球范围，来源以政府和学术航次为主。这正好满足“波束级原始水深 + 同步姿态”的载体要求。</li>\n<li><strong>怎么用</strong>：按航次元数据筛选配备姿态传感器（POSMV/Seapath）且含 SVP/CTD 的航次；下载原始文件后用 MB-System 直接解算。注意原始文件常为 TB 级，且不少航次只有元数据、原始文件需向数据管理者申请。</li>\n<li><strong>方案角色</strong>：全球尺度上<strong>不可替代的原始数据入口</strong>；但航次质量参差，需逐个核对姿态与 SVP 是否齐全。</li>\n</ul>\n<h3 id=\"part-4\">2. PANGAEA / DAM Underway — 原始 Kongsberg 数据，且 SVP 随数据发布（最好验证样本）</h3>\n<p>这批德国船队（METEOR、MARIA S. MERIAN）的原始多波束产品，字段里直接有 “Kongsberg datagram raw file name”“Start of data file, heading”，并明确写明 SVP 已应用且 <strong>SVP 数据属于该数据集发布内容</strong>——这是做“姿态 vs 声速”对照最省事的公开材料。</p>\n<ul>\n<li class=\"r5-record\" data-i=\"0\" id=\"ref-0\"><button aria-label=\"预览 M154/1\" class=\"rc-inline r6-title\" data-i=\"0\" data-r=\"inline:0\" type=\"button\">M154/1</button> EM122 原始数据｜<code>10.1594/PANGAEA.935598</code>｜CC BY 4.0@@ROW0@@</li>\n<li class=\"r5-record\" data-i=\"1\" id=\"ref-1\"><button aria-label=\"预览 MSM122\" class=\"rc-inline r6-title\" data-i=\"1\" data-r=\"inline:1\" type=\"button\">MSM122</button> EM122 原始数据｜<code>10.1594/PANGAEA.965974</code>｜CC BY 4.0@@ROW1@@</li>\n<li class=\"r5-record\" data-i=\"2\" id=\"ref-2\"><button aria-label=\"预览 M167\" class=\"rc-inline r6-title\" data-i=\"2\" data-r=\"inline:2\" type=\"button\">M167</button> EM122 原始数据｜<code>10.1594/PANGAEA.938121</code>｜CC BY 4.0@@ROW2@@</li>\n</ul>\n<p>其中 MSM122 的说明里有一句对本问题很关键：数据未经处理，<strong>“refraction errors may occur when no proper SVP is applied”</strong>——它把 SVP 当作可复现的误差源写进了元数据；M154/1 则把 SVP 剖面作为随数据发布的独立表。用这两类航次，可以人为“关掉/替换 SVP”再重跑射线追踪，观察重叠区残差变化。M80/3（EM120）同样明确 “SVP applied, SVP data part of this dataset”。</p>\n<h3 id=\"part-5\">3. 其他原始档案入口（按机构名检索，本轮联网核验接口不可用）</h3>\n<ul>\n<li><strong>Rolling Deck to Repository (R2R)</strong>：美国学术船队航次档案，通常同时提供原始多波束、POSMV/Seapath 姿态与导航、CTD/SVP，是“姿态 + SVP + 测线几何”最齐全的公开来源之一。</li>\n<li><strong>MGDS / marine-geo.org（IEDA）</strong>：大量以 MB-System 格式分发的原始/处理多波束（你检索到的多条记录 <code>sourceUrl</code> 即指向 <code>marine-geo.org</code>）。</li>\n<li><strong>国家海道测量机构</strong>：NOAA Office of Coast Survey、UKHO/MEDIN、SHOM、澳大利亚 GA 等。<strong>工程测量的原始波束数据多数受权限/许可限制</strong>，需以项目名义申请；这是“相邻测线拼接”最贴近业务场景、但公开度最低的一类。</li>\n</ul>\n<hr/>\n<h2 id=\"part-6\">三、姿态数据单独获取（用于补齐或格式参照）</h2>\n<p>若原始声呐文件里姿态缺失、被抽稀，或你想先验证“姿态能否解释接缝”，可用独立惯导记录：</p>\n<ul>\n<li>ACE 未改正惯性导航数据集（HYDRINS INS）｜<code>10.5281/zenodo.3369130</code>｜CC BY 4.0</li>\n<li>提供 heading、attitude、position、speed 的文本时序，元数据明确说“可与多波束测量数据配合使用以获得高定位精度”。它的价值不在海域，而在<strong>给你一套“姿态时序 + 多波束”对齐的字段与格式范本</strong>。</li>\n<li>注意：独立惯导与声呐之间仍有<strong>杆臂和时延</strong>，不能直接当作换能器姿态使用；必须用航次自带的姿态数据报，或用 patch test 标定后的结果。</li>\n</ul>\n<hr/>\n<h2 id=\"part-7\">四、声速剖面（SVP）</h2>\n<p>优先级从高到低：</p>\n<ol>\n<li><strong>航次自带的 SVP</strong>：PANGAEA 上述航次已随数据发布，是唯一“作业同步”的 SVP，做归因必须用它。</li>\n<li><strong>同航次 CTD/XBT</strong>：如 OMG CTD 剖面（<code>10.5067/omgev-ctds1</code>），可用 T/S/D 经 Chen–Millero 换算声速；但它是单站单次，不能替代作业时段的 SVP。</li>\n<li><strong>区域背景场（仅校验量级）</strong>：站内 Argo GDAC 的 T/S 剖面可算大区域声速气候态，用来判断“你的 SVP 是否明显偏离当地水团”，但<strong>不能</strong>当作同步改正。</li>\n</ol>\n<p><strong>关键</strong>：SVP 误差的判定不能只看“有没有 SVP”，而要看<strong>换能器处声速</strong>与<strong>用于射线追踪的剖面</strong>是否一致、剖面是否覆盖整个作业时段（潮汐/锋面/层化会随时间变）。这也是它与姿态误差最本质的区别之一。</p>\n<hr/>\n<h2 id=\"part-8\">五、交叉 / 往返测线：不是“数据集”，要按航次挑</h2>\n<p>公开档案里没有“cross-check line dataset”这种条目。做法是：</p>\n<ul>\n<li>在原始航次里筛<strong>密集网格测线</strong>（相邻线重叠、正交联络线）和<strong>重复占位测线</strong>；PANGAEA 的 MSM122（swath-mapping + 磁力 Survey）、M167、M154/1 都具备可用的相邻/交叉几何。</li>\n<li><strong>往返测线</strong>（同轨迹反向）对区分姿态最有效：roll/pitch/heading 偏差在反向时残差<strong>变号</strong>，而 SVP/折射偏差<strong>不变号</strong>（见下节）。</li>\n<li><strong>patch test / 校准线</strong>一般不在数据文件里，而在<strong>cruise report</strong>里；要向航次首席或数据管理者索取，用于先固定杆臂、安装角与时间延迟。</li>\n</ul>\n<hr/>\n<h2 id=\"part-9\">六、为什么网格化公开产品不能用来做这件事</h2>\n<ul>\n<li>站内 NOAA National Bathymetric Source Data 与 GEBCO_2024 都是<strong>多源融合网格</strong>（best-available / 15″），波束已被平均、姿态与 SVP 已被吸收，无法反演“是谁造成的接缝”。</li>\n<li>NCEI 的 processed/gridded 版本、OMG 的 25 m 网格同理：只能做背景或成果比对，不能做波束级归因。</li>\n<li>同理，GEBCO/ETOPO/SRTM15+ 这类只有地形，不含姿态和 SVP，完全不适用。</li>\n</ul>\n<blockquote>\n<p>这一节的数据集一并归入上一条来源与依据。</p>\n</blockquote>\n<hr/>\n<h2 id=\"part-10\">七、拿到数据后，如何把“姿态”和“声速”分开</h2>\n<p>这是本问题的核心，给一个可执行的判据矩阵（用波束级残差 Δz 对 beam 角/横距/航向/时间做回归）：</p>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-1\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>观测特征</th>\n<th>姿态偏差（roll/pitch/heading）</th>\n<th>声速改正偏差（SVP/折射）</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>Δz 随<strong>横距 x</strong></td>\n<td>近似<strong>线性</strong>（roll：δz≈−x·Δroll），过 nadir 为零</td>\n<td><strong>非线性</strong>，向边缘迅速增大（smile/frown）</td>\n</tr>\n<tr>\n<td>舷别对称性</td>\n<td>roll 呈<strong>反对称</strong>（左/右舷反号）</td>\n<td>基本<strong>对称</strong>（两舷同号加深/变浅）</td>\n</tr>\n<tr>\n<td>反向测线（reciprocal）</td>\n<td>残差<strong>变号</strong>（随航向翻转）</td>\n<td>残差<strong>不变号</strong></td>\n</tr>\n<tr>\n<td>相邻同向测线</td>\n<td>接缝呈系统性“倾斜/V 形”，随测线方向反转</td>\n<td>接缝随<strong>时间/水团</strong>变化，与航向无关</td>\n</tr>\n<tr>\n<td>与<strong>时间</strong>的关系</td>\n<td>配置固定则<strong>稳定、可重复</strong></td>\n<td>随潮汐/锋面/层化<strong>漂移</strong></td>\n</tr>\n<tr>\n<td>重跑射线追踪</td>\n<td>基本不变</td>\n<td>换用正确 SVP 后<strong>明显收敛</strong></td>\n</tr>\n<tr>\n<td>平面位置</td>\n<td>heading/yaw 偏差造成<strong>水平错位/重复</strong>，深度为二阶</td>\n<td>主要影响深度与边缘弯曲，平面位移小</td>\n</tr>\n<tr>\n<td>patch test</td>\n<td>可直接解出安装角/杆臂/时延</td>\n<td>不能由 patch test 解释</td>\n</tr>\n</tbody>\n</table></div>\n<p><strong>推荐实验顺序</strong>：</p>\n<ol>\n<li>先用 <strong>patch test / 校准线</strong>固定杆臂、安装角、时延（排除“伪姿态”）。</li>\n<li>做 <strong>port/starboard 分舷 + beam 角域</strong>的 Δz 曲线：线性反对称 → 姿态；对称外扩 → 声速。</li>\n<li>用<strong>同轨迹反向测线</strong>做符号检验：变号 → 姿态；不变号 → 声速/折射。</li>\n<li>用<strong>重复占位</strong>看时间漂移：漂移显著 → SVP/水团；稳定 → 姿态。</li>\n<li>用<strong>交叉线（90°）</strong> 分离 heading 与 roll/pitch：heading 主要给平面错位，roll/pitch 给深度倾斜。</li>\n<li>最后用<strong>作业前后 SVP 包络</strong>重跑射线追踪，验证接缝闭合量。</li>\n</ol>\n<p>同时务必排除混淆项：<strong>吃水/升沉基准、潮位与垂直基准、声速在换能器面的取值、GPS 杆臂与时间同步</strong>——它们能伪装成姿态或 SVP 误差。</p>\n<hr/>\n<h2 id=\"part-11\">八、获取限制与落地建议</h2>\n<p><strong>限制</strong></p>\n<ul>\n<li>NCEI MBBDB：元数据开放，原始文件常需申请，体量 TB 级；航次质量差异大。</li>\n<li>PANGAEA：多数 CC BY 4.0，但个别航次受限（如 M143 标注 restricted，需联系 PI）。</li>\n<li>R2R / MGDS：公开度高，但需按航次核对姿态与 SVP 是否齐全。</li>\n<li>国家海道测量机构的工程原始数据：多数受限，需项目/机构名义申请。</li>\n<li><strong>不存在</strong>公开的“姿态误差 vs 声速误差”标注基准集；对照必须自己设计（关/换 SVP、正反线、分舷统计）。</li>\n</ul>\n<p><strong>建议的最小可用组合</strong></p>\n<ol>\n<li><strong>有本船数据</strong>：直接用 <code>.all/.kmall</code>/<code>.s7k</code> 原始文件 + 本船 SVP + patch test + 正反线。这是唯一能对你自己的接缝做<strong>可辩护归因</strong>的路径。</li>\n<li><strong>无本船数据、做方法验证</strong>：选 <strong>M154/1（SVP 随数据发布）或 MSM122（未处理原始 + SVP 说明）</strong>，加一条反向/交叉线，按第七节流程跑通，再迁移到你的测区。</li>\n<li><strong>背景校核</strong>：Argo/CTD 判断 SVP 是否偏离当地水团；NBS/GEBCO 只看成果形态，不参与归因。</li>\n</ol>\n<p><strong>处理工具</strong>：MB-System（开源，可直接读 <code>.all/.kmall/.s7k</code> 并导出姿态、SVP、beam 角）、QPS Qimera、Caris HIPS；统计回归建议按 “line × 舷别 × beam 角 × 时间” 分层。</p>\n<hr/>\n<p>如果需要我把范围收窄到<strong>具体海域/水深/多波束型号</strong>（例如 EM122 深水 vs EM2040 浅水），或直接给出“从 <code>.all</code> 到 Δz–beam 角残差图”的处理脚本框架，请告诉我测区、船型与现有文件格式，我可以继续细化到可执行步骤。</p>\n<blockquote>\n<p>说明：本轮联网检索接口返回异常（404），R2R 与国家海道测量机构的具体入口未做在线核验，仅按机构名称与档案性质列出；PANGAEA、NCEI、Zenodo 的 DOI/入口均来自检索工具真实返回。</p>\n</blockquote>\n",
    "rank": 14,
    "loc": [
      5,
      1,
      0
    ],
    "countTables": 2,
    "spaceInfo": "零点待核，图中仅标参考位置"
  },
  "868": {
    "id": "868",
    "label": "鸟类丰富度",
    "title": "调查偏差",
    "scope": "森林斑块",
    "period": "近十年",
    "q": "我在做同一地区森林斑块的鸟类丰富度预测，需要斑块面积、生境异质性（植被结构与土地覆盖）、鸟类物种调查记录及调查努力量，近10年、30米级分辨率，这些数据应该去哪里获取？",
    "time": "132.3s",
    "answer": "将调查努力量与每次鸟类记录配对，避免把调查频次当成物种丰富度。",
    "note": "同一来源可承担不同用途，需保留两条记录。",
    "steps": [
      "限定对象 · 森林斑块",
      "整理 4 条记录 · 调查偏差",
      "同一来源可承担不同用途，需保留两条记录。"
    ],
    "rows": [
      {
        "name": "CLCD",
        "role": "斑块边界",
        "kind": "环境",
        "spec": "30 m",
        "status": "分类待核",
        "access": "依原答线索核查获取条件",
        "detail": "斑块边界 · 分类待核。同一来源可承担不同用途，需保留两条记录。",
        "source": "鸟类丰富度 · 斑块边界",
        "line": 29,
        "quote": "斑块面积与森林覆盖  ·  森林/非森林、斑块边界、面积、边缘、隔离度  ·  CLCD 30 m（中国）；Hansen Global Forest Change 30 m（全球）；NLCD 30 m（美国）  ·  30 m；CLCD 1985—2023 年逐年  ·  公开下载/GEE/站内",
        "url": "",
        "point": null,
        "anchor": "r0",
        "identity": "868/29/CLCD",
        "inText": true
      },
      {
        "name": "GEDI",
        "role": "植被结构",
        "kind": "环境",
        "spec": "25 m 足迹",
        "status": "采样待核",
        "access": "依原答线索核查获取条件",
        "detail": "植被结构 · 采样待核。同一来源可承担不同用途，需保留两条记录。",
        "source": "鸟类丰富度 · 植被结构",
        "line": 31,
        "quote": "植被结构  ·  冠层高度、冠层覆盖度、叶面积指数、垂直层次多样性  ·  GEDI L2A/L2B（25 m 足迹）；WRI/Meta 冠层高度（1 m 级）；机载 LiDAR  ·  25 m 足迹/1 m；GEDI 2019—2023  ·  公开下载/申请",
        "url": "",
        "point": null,
        "anchor": "r2",
        "identity": "868/31/GEDI",
        "inText": true
      },
      {
        "name": "eBird",
        "role": "物种记录",
        "kind": "调查",
        "spec": "点或样线",
        "status": "日期待核",
        "access": "依原答线索核查获取条件",
        "detail": "物种记录 · 日期待核。同一来源可承担不同用途，需保留两条记录。",
        "source": "鸟类丰富度 · 物种记录",
        "line": 32,
        "quote": "鸟类物种记录  ·  物种、数量、地点、日期  ·  eBird、GBIF、中国观鸟记录中心、BBS、区域鸟类 atlas  ·  点/样线；近 10 年  ·  公开下载/数据共享申请",
        "url": "",
        "point": null,
        "anchor": "r3",
        "identity": "868/32/eBird",
        "inText": true
      },
      {
        "name": "eBird checklist",
        "role": "努力量",
        "kind": "调查",
        "spec": "每次调查",
        "status": "协议待核",
        "access": "依原答线索核查获取条件",
        "detail": "努力量 · 协议待核。同一来源可承担不同用途，需保留两条记录。",
        "source": "鸟类丰富度 · 努力量",
        "line": 33,
        "quote": "调查努力量  ·  时长、距离、人数、起始时间、协议、重复次数  ·  eBird checklist 字段；BBS 固定协议；地方样点/样线记录  ·  记录级  ·  随鸟类数据提供",
        "url": "",
        "point": null,
        "anchor": "r4",
        "identity": "868/33/eBird checklist",
        "inText": true
      }
    ],
    "geo": null,
    "ask": "使用这些资料前还需核对什么？",
    "reply": "同一来源可承担不同用途，需保留两条记录。",
    "family": "oneearth_scinet",
    "body": "<h2 id=\"part-0\">先说明我的理解</h2>\n<p>你的目标是<strong>斑块尺度</strong>的鸟类丰富度预测：以同一地区内的森林斑块为样本，用斑块面积、生境异质性等解释变量，预测各斑块的鸟类物种丰富度，时间范围是近 10 年（约 2016—2026 年），空间分辨率 30 m 级。</p>\n<p>这里有一个必须先说明的边界：<strong>“30 m 分辨率”只适用于环境变量，不存在现成的 30 m 鸟类丰富度栅格产品。</strong> 鸟类调查记录本质上是样点、样线或观鸟清单（checklist）级别的点状记录，需要先聚合到斑块，并把调查努力量和检测率作为协变量处理。下面按“斑块面积、生境异质性、鸟类记录、调查努力量”四类给出数据入口；由于你没有说明具体研究区，我以<strong>中国某地区</strong>为主方案，同时列出北美、欧洲和全球的替代来源。</p>\n<hr/>\n<h2 id=\"part-1\">一、总体数据框架</h2>\n<button aria-label=\"在画布展开表格 1\" class=\"rc-link r6-expand\" data-r=\"raw:0\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>数据类别</th>\n<th>具体变量</th>\n<th>首选数据</th>\n<th>分辨率/时间</th>\n<th>获取方式</th>\n</tr>\n</thead>\n<tbody>\n<tr class=\"r5-record\" data-i=\"0\" id=\"ref-0\">\n<td>斑块面积与森林覆盖@@ROW0@@</td>\n<td>森林/非森林、斑块边界、面积、边缘、隔离度</td>\n<td><button aria-label=\"预览 CLCD\" class=\"rc-inline r6-title\" data-i=\"0\" data-r=\"inline:0\" type=\"button\">CLCD</button> 30 m（中国）；Hansen Global Forest Change 30 m（全球）；NLCD 30 m（美国）</td>\n<td>30 m；CLCD 1985—2023 年逐年</td>\n<td>公开下载/GEE/站内</td>\n</tr>\n<tr>\n<td>土地覆盖与景观格局</td>\n<td>土地覆盖类型、组分多样性、边缘密度、连通性</td>\n<td>CLCD、ESA WorldCover 10 m、NLCD；GlobeLand30 30 m</td>\n<td>10—30 m；2020/2021 或逐年</td>\n<td>公开下载</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"1\" id=\"ref-1\">\n<td>植被结构@@ROW1@@</td>\n<td>冠层高度、冠层覆盖度、叶面积指数、垂直层次多样性</td>\n<td><button aria-label=\"预览 GEDI\" class=\"rc-inline r6-title\" data-i=\"1\" data-r=\"inline:1\" type=\"button\">GEDI</button> L2A/L2B（25 m 足迹）；WRI/Meta 冠层高度（1 m 级）；机载 LiDAR</td>\n<td>25 m 足迹/1 m；GEDI 2019—2023</td>\n<td>公开下载/申请</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"2\" id=\"ref-2\">\n<td>鸟类物种记录@@ROW2@@</td>\n<td>物种、数量、地点、日期</td>\n<td><button aria-label=\"预览 eBird\" class=\"rc-inline r6-title\" data-i=\"2\" data-r=\"inline:2\" type=\"button\">eBird</button>、GBIF、中国观鸟记录中心、BBS、区域鸟类 atlas</td>\n<td>点/样线；近 10 年</td>\n<td>公开下载/数据共享申请</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"3\" id=\"ref-3\">\n<td>调查努力量@@ROW3@@</td>\n<td>时长、距离、人数、起始时间、协议、重复次数</td>\n<td><button aria-label=\"预览 eBird checklist\" class=\"rc-inline r6-title\" data-i=\"3\" data-r=\"inline:3\" type=\"button\">eBird checklist</button> 字段；BBS 固定协议；地方样点/样线记录</td>\n<td>记录级</td>\n<td>随鸟类数据提供</td>\n</tr>\n<tr>\n<td>辅助变量</td>\n<td>地形、气候、人为干扰</td>\n<td>DEM、WorldClim/CHELSA、人类足迹/道路</td>\n<td>30 m—1 km</td>\n<td>公开下载</td>\n</tr>\n</tbody>\n</table></div>\n<hr/>\n<h2 id=\"part-2\">二、斑块面积与森林覆盖</h2>\n<p><strong>核心思路</strong>：先定义“森林斑块”，再计算面积和景观格局指标。斑块定义（树冠覆盖阈值、最小成图单元 MMU、8 邻域规则）会直接改变面积分布，必须做敏感性分析。</p>\n<p><strong>首选数据</strong></p>\n<ol>\n<li>\n<p><strong>CLCD：中国 30 m 年度土地覆盖数据（1985—2023）</strong></p>\n<ul>\n<li>空间范围：中国；分辨率 30 m；时间 1985—2023 年逐年。</li>\n<li>基于 Landsat 时间序列和随机森林分类，包含森林、灌丛、草地、农田、水体、不透水面等类型。</li>\n<li>用途：提取森林类（class 2）→ 8 邻域连通 → 去除小于 MMU 的斑块 → 计算斑块面积、周长、形状指数、核心区、最近邻距离。</li>\n<li>注意：CLCD 在不同区域的精度不一致，建议用高分辨率影像或森林资源调查小班做局部校验。</li>\n</ul>\n</li>\n<li>\n<p><strong>ESA WorldCover（10 m，2020/2021）</strong></p>\n<ul>\n<li>空间范围：全球；分辨率 10 m；仅 2020、2021 两期。</li>\n<li>用途：交叉验证 CLCD 的森林边界；提供非森林基质类型；可重采样到 30 m。</li>\n<li>注意：不是逐年产品，不能用于分析 2016—2019 年的斑块变化。</li>\n</ul>\n</li>\n<li>\n<p><strong>NLCD 2021（美国，30 m）</strong></p>\n<ul>\n<li>空间范围：美国本土；30 m；2001—2021 年约 2—3 年一期。</li>\n<li>若研究区在美国，优先用 NLCD 的 Forest/Shrub/Grassland 类。</li>\n</ul>\n</li>\n</ol>\n<p><strong>补充与校验</strong></p>\n<ul>\n<li><strong>Hansen Global Forest Change（30 m，全球，2000—2023）</strong>：提供 treecover2000、lossyear、gain。适合定义“树冠覆盖≥某阈值”的森林斑块，并追踪近 10 年损失；但它不是土地覆盖分类图，不能区分天然林与人工林。</li>\n<li><strong>GlobeLand30（30 m，2000/2010/2020）</strong>：可作为 CLCD 的独立交叉验证。</li>\n<li><strong>森林资源规划设计调查（二类调查）小班</strong>：中国最准确的斑块边界和属性来源，含优势树种、龄组、郁闭度、平均树高、蓄积、起源。通常不公开，需向省级林业调查规划院/林草局申请或合作。若拿得到，建议用它替代遥感斑块边界，遥感产品只做补充。</li>\n<li><strong>森林资源连续清查（一类清查）固定样地</strong>：适合校验区域尺度的冠层和蓄积，但样地为点，不是斑块边界。</li>\n</ul>\n<hr/>\n<h2 id=\"part-3\">三、生境异质性：土地覆盖 + 植被结构</h2>\n<p>生境异质性建议拆成三层，不要只用一个“土地覆盖多样性”指标：</p>\n<h3 id=\"part-4\">1）组分异质性（土地覆盖）</h3>\n<p>在斑块内和斑块周围缓冲带（如 100 m、250 m、500 m，做多尺度敏感性）计算：</p>\n<ul>\n<li>土地覆盖类型丰富度、Shannon/Simpson 多样性、均匀度；</li>\n<li>森林类型/龄组/起源的组成比例（若有二类调查数据）；</li>\n<li>农田、灌丛、草地、水体、建成区等非森林基质的比例。</li>\n</ul>\n<h3 id=\"part-5\">2）构型异质性（景观格局）</h3>\n<ul>\n<li>斑块面积、周长面积比、形状指数、核心区面积（边缘宽度可取 30—100 m）；</li>\n<li>边缘密度、斑块密度、聚集度/连通性；</li>\n<li>最近邻距离、隔离度、周围森林覆盖率。</li>\n</ul>\n<p>这些可用 FRAGSTATS、landscapemetrics（R）或 PySAL 计算。</p>\n<h3 id=\"part-6\">3）垂直结构（植被结构）——这是鸟类丰富度最关键、也最容易被忽略的一层</h3>\n<ol>\n<li>\n<p><strong>GEDI L2A 高程与高度指标（25 m 足迹）</strong></p>\n<ul>\n<li>空间范围：约 51.6°N—51.6°S；25 m 直径足迹，沿轨约 60 m、跨轨约 600 m；2019—2023 年。</li>\n<li>变量：RH98、RH50、RH25、冠层覆盖度、地面高程等。</li>\n<li>用途：计算斑块内冠层高度均值、标准差、分位数；作为 30 m 冠层高度模型的校准/验证数据。</li>\n<li>注意：GEDI 是<strong>稀疏采样</strong>，不是墙到墙栅格；不能直接当作每个 30 m 像元都有值。需要与 Sentinel-2/Landsat 建立模型外推，或按斑块聚合并报告不确定性。</li>\n</ul>\n</li>\n<li>\n<p><strong>WRI/Meta 高分辨率冠层高度图（1 m 级）</strong></p>\n<ul>\n<li>空间范围：全球及区域；1 m 级；单期产品（具体年份以产品说明为准）。</li>\n<li>用途：聚合到 30 m，计算冠层高度均值、标准差、变异系数，直接表征垂直异质性；也可用于校验 GEDI。</li>\n<li>注意：城市/农田边缘可能有伪影，森林内部质量较好。</li>\n</ul>\n</li>\n<li>\n<p><strong>Gridded GEDI 植被结构指标（1 km/6 km/12 km）</strong></p>\n<ul>\n<li>空间范围：约 52°N—52°S；2019—2023 年；变量含冠层高度、冠层覆盖、PAI、<strong>叶面积高度多样性 FHD</strong>、5 m 层级的植物面积体积密度。</li>\n<li>用途：区域分层、背景制图、与斑块尺度变量做交叉验证。</li>\n<li>注意：1 km 对“斑块尺度”偏粗，不建议直接作为斑块预测变量；它的价值在于提供 FHD 等垂直结构信息，以及作为 GEDI 足迹外推的辅助层。</li>\n</ul>\n</li>\n<li>\n<p><strong>机载 LiDAR（如有）</strong></p>\n<ul>\n<li>这是 30 m 尺度垂直结构（FHD、PAI 剖面、冠层分层）的最佳来源。</li>\n<li>来源：省级测绘/林业调查部门、科研合作单位、部分自然保护区/样地专项调查；通常不公开、成本高。</li>\n<li>若研究区有重复航飞 LiDAR，优先用它替代 GEDI 做墙到墙结构制图。</li>\n</ul>\n</li>\n<li>\n<p><strong>Sentinel-2（10 m，2015 年至今）</strong></p>\n<ul>\n<li>用途：NDVI/EVI、红边指数、纹理、物候特征（季节振幅、返青期），作为冠层结构和生产力的代理变量。</li>\n<li>注意：光学指数不能直接等同于垂直结构；与 GEDI/LiDAR 联合建模效果更好。</li>\n</ul>\n</li>\n</ol>\n<hr/>\n<h2 id=\"part-7\">四、鸟类物种调查记录</h2>\n<p>这是整个研究最大的瓶颈。<strong>没有单一开放数据库能同时提供“近 10 年、覆盖同一地区、带完整努力量”的鸟类丰富度数据</strong>，通常需要多源整合 + 本地结构化调查。</p>\n<h3 id=\"part-8\">1）全球/公民科学数据</h3>\n<ul>\n<li>\n<p><strong>eBird Observation Dataset</strong></p>\n<ul>\n<li>空间范围：全球；持续更新；清单（checklist）级别。</li>\n<li>关键优势：每条 checklist 带<strong>调查努力量字段</strong>，包括观察时长、行进距离、观察人数、开始时间、调查协议、是否为完整清单（complete checklist）。</li>\n<li>用途：筛选完整清单 → 按斑块聚合物种数 → 用覆盖度稀疏化（coverage-based rarefaction）或多物种占域模型估计丰富度。</li>\n<li>注意：机会性记录，空间和观测者偏差强；中国境内覆盖稀疏且不均。</li>\n</ul>\n</li>\n<li>\n<p><strong>GBIF</strong></p>\n<ul>\n<li>空间范围：全球；持续更新；occurrence 记录。</li>\n<li>用途：补充物种分布、扩大物种池；可下载带 DOI 的子集。</li>\n<li>注意：<strong>绝大多数 GBIF 记录没有调查努力量</strong>，只能做存在性数据；不能直接把记录数当丰富度。需用占域模型或偏差校正。</li>\n</ul>\n</li>\n<li>\n<p><strong>eBird Status and Trends（可选）</strong></p>\n<ul>\n<li>提供约 3 km、逐周的相对多度产品，可作为物种分布先验或环境协变量，但它不是斑块尺度丰富度，不能替代原始清单。</li>\n</ul>\n</li>\n</ul>\n<h3 id=\"part-9\">2）中国区域数据</h3>\n<ul>\n<li><strong>中国观鸟记录中心（birdreport.cn）</strong>\n<ul>\n<li>中国目前最大的公民科学鸟类记录平台，覆盖较广，记录含日期、地点、物种、数量。</li>\n<li>获取：通常需要注册并提交数据使用申请/合作协议；部分汇总数据可向平台或背后机构申请。</li>\n<li>注意：努力量字段不统一（有的记录有观察时长/路线，有的没有），使用前必须筛选和标准化。</li>\n</ul>\n</li>\n<li><strong>eBird 中国子集、GBIF 中的中国鸟类数据集</strong>：可作为补充，但同样存在覆盖偏差。</li>\n<li><strong>全国生物多样性观测网络、科研院所/高校的样点样线数据</strong>：如中科院动物所、北师大、复旦等团队的区域鸟类调查，通常需合作获取。</li>\n<li><strong>地方鸟类 atlas/名录、自然保护区监测报告</strong>：适合补充局部物种池，但往往缺少原始努力量。</li>\n</ul>\n<h3 id=\"part-10\">3）北美/欧洲的区域标准化调查</h3>\n<ul>\n<li><strong>BBS 衍生数据：美国繁殖鸟类调查 songbird occurrences</strong>\n<ul>\n<li>空间范围：美国本土；数据为 BBS 1977—1979、2012—2014 的汇总。</li>\n<li>正式 BBS 数据集覆盖 1966—2021（USGS，2022 release），每条路线固定 50 个样点、每点 3 分钟、400 m 半径，<strong>努力量高度标准化</strong>，是控制检测率的理想数据。</li>\n<li>注意：BBS 是路边调查，存在道路偏差；且空间分辨率是路线/样点，不是 30 m。</li>\n</ul>\n</li>\n<li><strong>欧洲</strong>：PECBMS、各国繁殖鸟类监测 scheme、EBCC 鸟类 atlas；努力量通常较规范，但需逐国申请。</li>\n<li><strong>英国 Wales GMEP 鸟类计数（2013—2016）</strong>\n<ul>\n<li>空间范围：英国威尔士；300 个 1 km 方格；2013—2016。</li>\n<li>用途：示例说明“固定方格 + 重复调查”的结构化数据长什么样；若研究区在英国可参考其设计。</li>\n</ul>\n</li>\n</ul>\n<h3 id=\"part-11\">4）最可靠的做法：本地结构化调查</h3>\n<p>如果研究区允许 fieldwork，建议至少做一轮：</p>\n<ul>\n<li>样点法：每斑块布设 3—5 个样点，每点 10 分钟，记录 50 m 或 100 m 半径内所有鸟类；</li>\n<li>样线法：固定长度/速度，记录距离，便于 distance sampling；</li>\n<li>重复 2—3 次（繁殖季），记录时间、天气、观察者；</li>\n<li>可加声学记录仪，补充晨昏和隐蔽种。</li>\n</ul>\n<p>这类数据能同时给出<strong>物种丰富度、检测率、努力量</strong>，是预测模型最可靠的响应变量来源。</p>\n<hr/>\n<h2 id=\"part-12\">五、调查努力量：不是单独数据集，而是鸟类数据的字段</h2>\n<p>需要区分三种情况：</p>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-1\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>数据源</th>\n<th>努力量信息</th>\n<th>处理建议</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>eBird</td>\n<td>时长、距离、人数、开始时间、协议、完整清单</td>\n<td>只保留 complete checklist；把时长/距离/人数作为协变量；或按努力量分层抽样</td>\n</tr>\n<tr>\n<td>BBS</td>\n<td>固定 50 样点 × 3 分钟 × 400 m</td>\n<td>effort 近似恒定，可直接比较；仍需控制路线/年份/观察者</td>\n</tr>\n<tr>\n<td>中国观鸟记录中心</td>\n<td>部分记录有观察时长/路线，部分没有</td>\n<td>先筛选有 effort 的记录；无 effort 的记录只用于存在性/物种池</td>\n</tr>\n<tr>\n<td>地方样点/样线</td>\n<td>设计阶段可完全控制</td>\n<td>记录重复次数、时长、距离、观察者、天气；用 occupancy/N-mixture 估计</td>\n</tr>\n</tbody>\n</table></div>\n<p>丰富度指标建议不要直接用“记录到的物种数”，而是：</p>\n<ul>\n<li><strong>覆盖度稀疏化（coverage-based rarefaction）</strong>：把不同努力量的清单标准化到相同样本覆盖度；</li>\n<li><strong>多物种占域模型（multi-species occupancy）</strong>：同时估计物种丰富度和检测率；</li>\n<li><strong>N-mixture/层次模型</strong>：处理重复计数和未检测物种；</li>\n<li>至少把“斑块内总调查时长、总距离、调查次数、观察者数”作为协变量。</li>\n</ul>\n<hr/>\n<h2 id=\"part-13\">六、按研究区选择数据组合</h2>\n<button aria-label=\"在画布展开表格 3\" class=\"rc-link r6-expand\" data-r=\"raw:2\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-2\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>研究区</th>\n<th>斑块/土地覆盖</th>\n<th>植被结构</th>\n<th>鸟类记录</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td><strong>中国</strong></td>\n<td>CLCD 30 m；GlobeLand30；森林资源二类调查小班</td>\n<td>GEDI（约 51.6°N 以南）；WRI/Meta 冠层高度；机载 LiDAR（如有）</td>\n<td>中国观鸟记录中心；eBird；GBIF；地方样点/样线</td>\n</tr>\n<tr>\n<td><strong>北美</strong></td>\n<td>NLCD 30 m；Hansen GFC</td>\n<td>GEDI；WRI/Meta；机载 LiDAR</td>\n<td>BBS；eBird</td>\n</tr>\n<tr>\n<td><strong>欧洲</strong></td>\n<td>ESA WorldCover；Copernicus HRL；各国土地覆盖</td>\n<td>GEDI；WRI/Meta；各国 LiDAR</td>\n<td>PECBMS/各国 BBS；EBCC atlas；eBird</td>\n</tr>\n<tr>\n<td><strong>全球/其他</strong></td>\n<td>Hansen GFC 30 m；ESA WorldCover 10 m</td>\n<td>GEDI；WRI/Meta</td>\n<td>eBird；GBIF</td>\n</tr>\n</tbody>\n</table></div>\n<p><strong>最小可用组合</strong>（若时间和经费有限）：</p>\n<ol>\n<li>CLCD 30 m（或 Hansen）→ 斑块边界与面积；</li>\n<li>GEDI L2A + WRI/Meta 冠层高度 → 冠层高度均值/标准差/FHD；</li>\n<li>eBird/中国观鸟记录中心 + 至少一轮本地样点调查 → 鸟类丰富度与努力量；</li>\n<li>Sentinel-2 年合成 → 补充植被生产力/物候。</li>\n</ol>\n<hr/>\n<h2 id=\"part-14\">七、关键风险与处理建议</h2>\n<ol>\n<li><strong>尺度错配</strong>：鸟类是点/样线，环境变量是 30 m 栅格。必须明确“斑块”是响应单元，鸟点通过 point-in-polygon 或缓冲聚合到斑块；不要直接把鸟点当 30 m 像元。</li>\n<li><strong>斑块定义敏感</strong>：树冠覆盖阈值、MMU、边缘宽度会显著改变面积和边缘指标。建议主分析 + 2—3 组敏感性分析。</li>\n<li><strong>GEDI 稀疏</strong>：25 m 足迹、60 m 沿轨/600 m 跨轨间隔，不能墙到墙覆盖。需用 Sentinel-2/Landsat 外推，或在斑块层面聚合并给出不确定性；GEDI 在 51.6°N 以北无覆盖。</li>\n<li><strong>时间错配</strong>：鸟类调查年份与土地覆盖年份要匹配；CLCD 可逐年，WorldCover 只有 2020/2021，Hansen 有逐年 loss。建议以“调查年 ±1 年”匹配，并做时间敏感性分析。</li>\n<li><strong>公民科学偏差</strong>：eBird/观鸟记录中心/GBIF 的空间、时间、观测者偏差强；必须控制 effort、使用占域模型或偏差校正，不能把原始记录数当丰富度。</li>\n<li><strong>数据缺口</strong>：中国境内 eBird 覆盖稀疏，观鸟记录中心 effort 不统一；若研究区偏远，最可靠的仍是本地结构化调查。</li>\n<li><strong>不要用 IUCN/BirdLife 范围图做斑块丰富度</strong>：范围图分辨率太粗，会严重高估局部丰富度，只适合区域物种池筛选。</li>\n</ol>\n<hr/>\n<h2 id=\"part-15\">八、建议的下一步</h2>\n<ol>\n<li><strong>先定研究区和斑块定义</strong>：告诉我具体省份/国家，我可以把上面的清单收窄到实际可下载的图层。</li>\n<li><strong>先做斑块 GIS</strong>：CLCD/Hansen → 森林斑块 → 面积、核心区、边缘、隔离度。</li>\n<li><strong>再做 30 m 环境变量栈</strong>：土地覆盖组分、Shannon、边缘密度、冠层高度均值/SD、GEDI FHD、Sentinel-2 物候。</li>\n<li><strong>最后整合鸟类数据</strong>：统一分类体系 → 筛选 effort → 聚合到斑块 → 覆盖度稀疏化/占域模型 → 空间交叉验证建模。</li>\n</ol>\n<p>如果你告诉我<strong>研究区在中国哪个省、是否有野外调查计划、是否能拿到森林资源二类调查小班</strong>，我可以进一步给出具体的图层清单、GEE/本地处理流程和最小样本量估算。</p>\n",
    "flow": "text",
    "rank": 15,
    "loc": [
      0,
      0,
      0
    ],
    "countTables": 3
  },
  "973": {
    "id": "973",
    "label": "山洪断记",
    "title": "内部资料核查",
    "scope": "山洪遥测站",
    "period": "断记两小时",
    "q": "我在做山洪站暴雨期遥测中断核查，想确认两小时断记是传输问题还是仪器未记录，需要遥测接收日志、记录器本地存储/补传文件、设备时钟同步和维修记录，这些应该去哪里获取？",
    "time": "26.24s",
    "answer": "先核对记录器本地存储与中心站接收时间，再查通信和运维记录。",
    "note": "下列材料需向保管方调取。没有原始记录时无法归因。",
    "steps": [
      "限定对象 · 山洪遥测站",
      "整理 3 条记录 · 内部资料核查",
      "下列材料需向保管方调取。没有原始记录时无法归因。"
    ],
    "rows": [
      {
        "name": "原始报文接收日志",
        "role": "中心站",
        "kind": "待调取",
        "spec": "报文级",
        "status": "核对时标",
        "access": "依原答线索核查获取条件",
        "detail": "中心站 · 核对时标。下列材料需向保管方调取。没有原始记录时无法归因。",
        "source": "山洪断记 · 中心站",
        "line": 23,
        "quote": "省级水文局水情中心或市水文分局的中心站系统管理员（水文自动测报系统）  ·  原始报文接收日志：接收时间、站号、报文类型（定时报、增量报、小时报、补发报文）、报文长度和 CRC、信道标识、信号强度、电压。这是最权威的一份",
        "url": "",
        "point": null,
        "anchor": "r0",
        "identity": "973/23/原始报文接收日志",
        "inText": true
      },
      {
        "name": "告警记录",
        "role": "县级平台",
        "kind": "待调取",
        "spec": "同批站点",
        "status": "交叉核查",
        "access": "依原答线索核查获取条件",
        "detail": "县级平台 · 交叉核查。下列材料需向保管方调取。没有原始记录时无法归因。",
        "source": "山洪断记 · 县级平台",
        "line": 24,
        "quote": "县级山洪灾害监测预警平台  ·  同一批站点的接收记录和告警记录，可与省级平台互相印证，判断是哪一级、哪条链路断",
        "url": "",
        "point": null,
        "anchor": "r1",
        "identity": "973/24/告警记录",
        "inText": true
      },
      {
        "name": "通信运营商",
        "role": "通信链路",
        "kind": "待调取",
        "spec": "通信状态",
        "status": "授权待核",
        "access": "依原答线索核查获取条件",
        "detail": "通信链路 · 授权待核。下列材料需向保管方调取。没有原始记录时无法归因。",
        "source": "山洪断记 · 通信链路",
        "line": 25,
        "quote": "通信运营商（移动、电信、联通）政企或物联网卡管理后台  ·  SIM 或物联网卡的在线状态、流量、停机、欠费、基站切换记录。暴雨期基站退服是常见原因",
        "url": "",
        "point": null,
        "anchor": "r2",
        "identity": "973/25/通信运营商",
        "inText": true
      }
    ],
    "geo": null,
    "ask": "使用这些资料前还需核对什么？",
    "reply": "下列材料需向保管方调取。没有原始记录时无法归因。",
    "family": "oneearth_scinet",
    "body": "<p>这类核查本质上是“中心站—通信链路—现场设备—运维管理”四段证据链的比对，四类材料的保管单位并不相同。按下面去找：</p>\n<h2 id=\"part-0\">1. 遥测接收日志（证明“中心站到底收没收到”）</h2>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>去哪里</th>\n<th>具体拿什么</th>\n</tr>\n</thead>\n<tbody>\n<tr class=\"r5-record\" data-i=\"0\" id=\"ref-0\">\n<td><strong>省级水文局水情中心或市水文分局的中心站系统管理员</strong>（水文自动测报系统）@@ROW0@@</td>\n<td><button aria-label=\"预览 原始报文接收日志\" class=\"rc-inline r6-title\" data-i=\"0\" data-r=\"inline:0\" type=\"button\">原始报文接收日志</button>：接收时间、站号、报文类型（定时报、增量报、小时报、<strong>补发报文</strong>）、报文长度和 CRC、信道标识、信号强度、电压。这是最权威的一份</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"1\" id=\"ref-1\">\n<td><strong>县级山洪灾害监测预警平台</strong>@@ROW1@@</td>\n<td>同一批站点的接收记录和<button aria-label=\"预览 告警记录\" class=\"rc-inline r6-title\" data-i=\"1\" data-r=\"inline:1\" type=\"button\">告警记录</button>，可与省级平台互相印证，判断是哪一级、哪条链路断</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"2\" id=\"ref-2\">\n<td><strong><button aria-label=\"预览 通信运营商\" class=\"rc-inline r6-title\" data-i=\"2\" data-r=\"inline:2\" type=\"button\">通信运营商</button>（移动、电信、联通）政企或物联网卡管理后台</strong>@@ROW2@@</td>\n<td>SIM 或物联网卡的在线状态、流量、停机、欠费、基站切换记录。暴雨期基站退服是常见原因</td>\n</tr>\n<tr>\n<td><strong>北斗短报文或卫星信道</strong>（若站点走北斗）</td>\n<td>发送回执、入站记录</td>\n</tr>\n</tbody>\n</table></div>\n<p>要点：一定要 <strong>原始报文日志</strong>，不要只要“整编后的时段数据”。整编数据会把缺测抹平，无法区分是没收到还是没记录。</p>\n<h2 id=\"part-1\">2. 记录器本地存储和补传文件（证明“仪器到底记没记”）</h2>\n<ul>\n<li><strong>现场 RTU 或数据采集终端</strong>：用串口、蓝牙或厂商 APP 连机导出 FLASH、SD 卡内的原始记录；同时看固态存储器。</li>\n<li><strong>中心站数据库的“补传或历史数据”表</strong>：RTU 在通信恢复后会自动补发，日志里补发报文有专门标识。若本地有、补传报文也发出了、中心站仍无入库，问题在信道或入库环节。</li>\n<li><strong>设备厂家</strong>（如南京水科院自动化所、唐山现代、中水科技等）：调取该型 RTU 的存储和补传机制说明、故障码含义。</li>\n</ul>\n<h2 id=\"part-2\">3. 设备时钟同步记录（排除“假中断”）</h2>\n<ul>\n<li><strong>中心站对时日志</strong>：NTP 或北斗授时下发记录、各站对时成功率和时钟偏差。</li>\n<li><strong>RTU 对时记录</strong>：多数终端每日零点或整点对时；导出本地记录时看设备当前时间。</li>\n<li><strong>现场巡检校时记录</strong>。</li>\n</ul>\n<p>核查时把 <strong>报文内时间、中心站接收时间、本地存储时间</strong> 三者对齐。时钟漂移会让数据“看起来”断了 2 小时，实际只是时间戳错位。</p>\n<h2 id=\"part-3\">4. 维修记录（解释“人为或计划性中断”）</h2>\n<ul>\n<li><strong>县级水利局、水库管理单位或第三方运维公司</strong>的运维台账、工单系统、巡检报告。</li>\n<li><strong>设备厂家售后服务记录</strong>（更换、返修、远程升级）。</li>\n<li>站点任务书、考证资料（站址、设备变更）。</li>\n</ul>\n<h2 id=\"part-4\">判定逻辑（拿到材料后这样下结论）</h2>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-1\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>本地存储</th>\n<th>中心站接收</th>\n<th>结论</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>完整</td>\n<td>缺失</td>\n<td><strong>传输问题</strong>（信道、SIM、供电、基站）</td>\n</tr>\n<tr>\n<td>完整且已补传</td>\n<td>补传报文也未入库</td>\n<td>传输或中心站入库故障</td>\n</tr>\n<tr>\n<td>缺失</td>\n<td>缺失</td>\n<td><strong>仪器未记录</strong>（传感器、RTU 死机、供电、雷击）</td>\n</tr>\n<tr>\n<td>时间戳整体偏移</td>\n<td>时段“缺失”</td>\n<td>时钟问题导致的假中断</td>\n</tr>\n<tr>\n<td>有停机或更换工单</td>\n<td>—</td>\n<td>人为或计划性中断</td>\n</tr>\n</tbody>\n</table></div>\n<h2 id=\"part-5\">调取时的注意事项</h2>\n<ul>\n<li>原始报文和数据库导出一般要 <strong>走内部数据申请单</strong>，由中心站管理员导出并盖章或留痕；运营商记录需单位发函。</li>\n<li>现场取数建议 <strong>两人以上、当场登记</strong>，导出文件保留原始格式和哈希，形成证据链。</li>\n<li>若还要暴雨背景数据（雷达、雨量格点），那是气象局或水文局另一套资料，和上面的日志分开申请。</li>\n</ul>\n<p>如果你告诉我<strong>省份、中心站系统厂商（如南京水科院、唐山现代等）和站点类型（北斗、GPRS、NB-IoT）</strong>，我可以帮你把调取清单和核查表列成可直接发函的版本。</p>\n",
    "flow": "text",
    "rank": 16,
    "loc": [
      0,
      0,
      0
    ],
    "countTables": 2
  },
  "1202": {
    "id": "1202",
    "label": "气象站迁移",
    "title": "时间断点",
    "scope": "气象观测站",
    "period": "日最高温",
    "q": "我在做用气象站日最高温算炎热日长期变化的研究，想知道站点搬迁对趋势的影响，应该去哪里获取长序列日最高温、站点历史元数据（搬迁和仪器变更记录）以及邻近参考站日序列？",
    "time": "97.97s",
    "answer": "日最高温序列要和迁站记录、邻站序列一起看，才能判断异常是否与站址变动有关。",
    "note": "先检查研究区内的站史完整性。",
    "steps": [
      "限定对象 · 气象观测站",
      "整理 3 条记录 · 时间断点",
      "先检查研究区内的站史完整性。"
    ],
    "rows": [
      {
        "name": "GHCN-Daily",
        "role": "逐日温度",
        "kind": "观测",
        "spec": "日尺度",
        "status": "站号待核",
        "access": "依原答线索核查获取条件",
        "detail": "逐日温度 · 站号待核。先检查研究区内的站史完整性。",
        "source": "气象站迁移 · 逐日温度",
        "line": 29,
        "quote": "P0 核心  ·  GHCN-Daily v3  ·  目标站与邻近站的逐日 Tmax/Tmin，站号、经纬度、海拔、记录时段  ·  全球约十万站，部分站 >100 年  ·  公开下载",
        "url": "",
        "point": null,
        "anchor": "r0",
        "identity": "1202/29/GHCN-Daily",
        "inText": true
      },
      {
        "name": "HOMR",
        "role": "站址变更",
        "kind": "辅助",
        "spec": "事件记录",
        "status": "区域受限",
        "access": "依原答线索核查获取条件",
        "detail": "站址变更 · 区域受限。先检查研究区内的站史完整性。",
        "source": "气象站迁移 · 站址变更",
        "line": 30,
        "quote": "P0 核心  ·  EMSHR / HOMR  ·  站史：站号变更、别名、海拔、经纬度精度、站址与仪器变更记录  ·  以美国最全，含部分国际站；1700s—今  ·  公开/按站查询",
        "url": "",
        "point": null,
        "anchor": "r1",
        "identity": "1202/30/HOMR",
        "inText": true
      },
      {
        "name": "USHCN",
        "role": "订正验证",
        "kind": "参考",
        "spec": "美国本土",
        "status": "适用性待核",
        "access": "依原答线索核查获取条件",
        "detail": "订正验证 · 适用性待核。先检查研究区内的站史完整性。",
        "source": "气象站迁移 · 订正验证",
        "line": 31,
        "quote": "P0 验证  ·  USHCN v2.5 / NDP-019  ·  已按站址、仪器、观测实践订正的美国长序列，可作“正确答案”校准你的方法  ·  美国本土 1218 站  ·  公开",
        "url": "",
        "point": null,
        "anchor": "r2",
        "identity": "1202/31/USHCN",
        "inText": true
      }
    ],
    "geo": null,
    "ask": "使用这些资料前还需核对什么？",
    "reply": "先检查研究区内的站史完整性。",
    "family": "oneearth_scinet",
    "body": "<h2 id=\"part-0\">先对齐问题</h2>\n<p>你的研究需要把三条数据对应起来：<strong>目标站长序列日最高温（Tmax）→ 该站搬迁/仪器变更的日期与性质 → 同期邻近参考站日序列</strong>；然后判断搬迁造成的阶跃在多大程度上污染了炎热日（如 Tmax&gt;35℃、TX90p）的长期趋势。</p>\n<p>你没给研究区（全球/中国/美国/欧洲）和时段，所以下面按“全球通用核心 + 区域分支”给。总体判断：<strong>日最高温和邻近参考站日序列很容易拿到；真正的瓶颈是站史元数据（搬迁、仪器、观测时制），全球只有美国最完整，中国需走申请渠道。</strong> 现成“搬迁影响订正”产品只覆盖少数站（如 USHCN、天津），大多数站仍需自己做断点检测与归因。</p>\n<hr/>\n<h2 id=\"part-1\">一、数据全景（按不可替代性分级）</h2>\n<button aria-label=\"在画布展开表格 1\" class=\"rc-link r6-expand\" data-r=\"raw:0\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>优先级</th>\n<th>数据</th>\n<th>解决什么</th>\n<th>覆盖/时段</th>\n<th>获取</th>\n</tr>\n</thead>\n<tbody>\n<tr class=\"r5-record\" data-i=\"0\" id=\"ref-0\">\n<td><strong>P0 核心</strong>@@ROW0@@</td>\n<td><button aria-label=\"预览 GHCN-Daily\" class=\"rc-inline r6-title\" data-i=\"0\" data-r=\"inline:0\" type=\"button\">GHCN-Daily</button> v3</td>\n<td>目标站与邻近站的逐日 Tmax/Tmin，站号、经纬度、海拔、记录时段</td>\n<td>全球约十万站，部分站 &gt;100 年</td>\n<td>公开下载</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"1\" id=\"ref-1\">\n<td><strong>P0 核心</strong>@@ROW1@@</td>\n<td>EMSHR / <button aria-label=\"预览 HOMR\" class=\"rc-inline r6-title\" data-i=\"1\" data-r=\"inline:1\" type=\"button\">HOMR</button></td>\n<td>站史：站号变更、别名、海拔、经纬度精度、站址与仪器变更记录</td>\n<td>以美国最全，含部分国际站；1700s—今</td>\n<td>公开/按站查询</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"2\" id=\"ref-2\">\n<td><strong>P0 验证</strong>@@ROW2@@</td>\n<td><button aria-label=\"预览 USHCN\" class=\"rc-inline r6-title\" data-i=\"2\" data-r=\"inline:2\" type=\"button\">USHCN</button> v2.5 / NDP-019</td>\n<td>已按站址、仪器、观测实践订正的美国长序列，可作“正确答案”校准你的方法</td>\n<td>美国本土 1218 站</td>\n<td>公开</td>\n</tr>\n<tr>\n<td><strong>P0 模板</strong></td>\n<td>天津百年均一化日 Tmax/Tmin</td>\n<td>单站“断点检测 + 邻近站参考 + 分位数订正”的完整范例</td>\n<td>天津 1887–2019</td>\n<td>公开（PANGAEA）</td>\n</tr>\n<tr>\n<td><strong>P1 补充</strong></td>\n<td>GHCN-M v3</td>\n<td>月尺度均一化序列，交叉验证日尺度结果</td>\n<td>全球 7280 站</td>\n<td>公开</td>\n</tr>\n<tr>\n<td><strong>P1 补缺</strong></td>\n<td>SC-Earth</td>\n<td>日序列完整化，补目标站/参考站缺测</td>\n<td>全球 1950–2019</td>\n<td>公开</td>\n</tr>\n<tr>\n<td><strong>P2 区域</strong></td>\n<td>ECA&amp;D / HadISD / CMA 台站资料</td>\n<td>欧洲、全球次日尺度、中国区域替代</td>\n<td>区域/全球</td>\n<td>公开或申请</td>\n</tr>\n</tbody>\n</table></div>\n<hr/>\n<h2 id=\"part-2\">二、核心数据集说明</h2>\n<h3 id=\"part-3\">1. GHCN-Daily v3（日 Tmax 与邻近参考站的主干）</h3>\n<p>Global Historical Climatology Network - Daily (GHCN-Daily), Version 3</p>\n<ul>\n<li><strong>内容</strong>：逐日 TMAX、TMIN、PRCP、SNOW、SNWD 等；站点为点观测。断言库中 103 篇论文使用，常见角色是 primary observation source 与 reference/benchmark source。</li>\n<li><strong>关键配套文件</strong>：<code>ghcnd-stations.txt</code>（站号、经纬度、海拔、站名）与 <code>ghcnd-inventory.txt</code>（各要素起止年份）。用它们先筛“TMAX 记录 ≥ 目标时段、完整率达标”的候选邻站。</li>\n<li><strong>重要局限</strong>：GHCN-Daily 是<strong>质量控制后的原始/未均一化序列</strong>，不含搬迁订正；它也不提供完整搬迁史。站址搬迁后可能启用<strong>新站号</strong>，老站号与新站号需借助站史文件连接，这是最容易出错的地方。</li>\n<li><strong>方案角色</strong>：目标站 Tmax 序列 + 邻站参考序列的<strong>唯一最小可用来源</strong>。</li>\n</ul>\n<h3 id=\"part-4\">2. EMSHR / HOMR（站史元数据的关键）</h3>\n<p>Enhanced Master Station History Report</p>\n<ul>\n<li><strong>内容</strong>：NCEI 站史数据库的批量汇编，覆盖 1700s 至今，明确纳入 GHCN-Daily 站点并扩展了国际站/网络；字段包括 station status、附加站号、别名、全部海拔、经纬度精度、UTC 偏移等。空间范围标注为全球，但<strong>实际记录完整度以美国站最高</strong>。</li>\n<li><strong>更细的搬迁/仪器信息</strong>：EMSHR 是批量底表；具体“某年某月搬到哪里、仪器/百叶箱/观测时制何时改”要用 NCEI 的 <strong>HOMR（Historical Observing Metadata Repository）</strong> 按站查询，HOMR 会把站址变更、仪器变更、站史文档与站号沿革关联起来。</li>\n<li><strong>方案角色</strong>：给断点检测提供<strong>先验断点日期</strong>，并区分“搬迁型阶跃”与“仪器/时制型阶跃”。没有它，你只能盲检断点，无法把趋势偏差归因于搬迁。</li>\n<li><strong>风险</strong>：非美国站（包括中国）在 EMSHR/HOMR 中往往只有零散信息，甚至没有；这是本研究最大的数据不确定性。</li>\n</ul>\n<h3 id=\"part-5\">3. USHCN（美国：可直接验证“搬迁影响有多大”）</h3>\n<p>USHCN NDP-019 日值数据</p>\n<ul>\n<li><strong>内容</strong>：美国本土 1218 站日/月 Tmax、Tmin、降水、积雪；站点筛选时明确考虑了记录长度、缺测率、<strong>搬迁次数及其他影响均一性的站史变化</strong>。</li>\n<li><strong>三套序列</strong>：raw、TOB（观测时制）订正、PHA（Pairwise Homogenization Algorithm）订正。你可以直接比较 raw 与 PHA 的炎热日趋势差，作为“搬迁+仪器+时制综合影响”的上限估计。</li>\n<li><strong>方案角色</strong>：方法校准与基准；不适合直接外推到中国/全球其他区域。</li>\n</ul>\n<h3 id=\"part-6\">4. 天津百年均一化日 Tmax（最贴近你研究设计的范例）</h3>\n<p>Tianjin homogenized daily surface air temperature over century-long scale</p>\n<ul>\n<li><strong>做法</strong>：1887–2019 日 Tmax/Tmin 拼接与质控；用 PMT 检测显著断点；以天津周边 <strong>Berkeley Earth 月/日数据、CRU TS4.03、GHCN V3</strong> 及<strong>邻近逐日序列</strong>作参考；用 Quantile Matching（QM）订正；并比较订正前后极端温度趋势。</li>\n<li><strong>可复用的点</strong>：它示范了“站史断点 + 多套独立参考 + 邻近日序列 + 分位数订正”的完整链条；数据同时提供订正前后序列，便于你做敏感性分析。</li>\n<li><strong>局限</strong>：单站，不能替代区域样本；但其方法可直接套到你的目标站。</li>\n</ul>\n<h3 id=\"part-7\">5. 补缺与交叉验证（按需）</h3>\n<ul>\n<li><strong>SC-Earth</strong>：SC-Earth: A Station-based Serially Complete Earth Dataset from 1950 to 2019。全球站点逐日 1950–2019，可由 tmean 与 trange 推 Tmax/Tmin；适合补邻站缺测。<strong>注意</strong>：它由 GHCN-D 与 GSOD 构建，与 GHCN-Daily 同源，<strong>不能当作独立参考站</strong>，只能补洞。</li>\n<li><strong>GHCN-M v3</strong>：Global Historical Climatology Network - Monthly (GHCN-M), Version 3。月尺度均一化产品，用于验证日尺度趋势方向是否一致；不能替代日序列做炎热日计数。</li>\n<li><strong>区域补充（需自行核验入口）</strong>：欧洲用 <strong>ECA&amp;D</strong>（KNMI 维护，含 blended/homogenised 日序列与站元数据）；全球次日尺度可用 <strong>HadISD</strong>（英国气象局 Hadley 中心，质控但未均一化，可算 Tmax）；中国用 <strong>CMA/国家气象信息中心</strong> 的“中国地面气候资料日值数据集”+“台站历史沿革数据文件”，后者正是搬迁/仪器变更记录，但通常需注册申请，不能公开批量下载。</li>\n</ul>\n<hr/>\n<h2 id=\"part-8\">三、怎么组合，才能回答“搬迁对趋势的影响”</h2>\n<p><strong>最小可用组合</strong>：GHCN-Daily（目标站 + 3–10 个邻站）+ EMSHR/HOMR（断点日期）+ 自做断点检测。美国研究再加 USHCN 做基准；中国研究把 GHCN-Daily 换成 CMA 日值 + 台站历史沿革。</p>\n<p>建议流程：</p>\n<ol>\n<li><strong>定目标站与站号沿革</strong>：用 <code>ghcnd-stations.txt</code>、<code>ghcnd-inventory.txt</code> 锁定站号与记录时段；用 HOMR/EMSHR 把搬迁前后的新旧站号串起来，避免把“换站号”误判为“缺测”。</li>\n<li><strong>选邻站</strong>：同气候区、距目标站约 100–200 km 内、海拔差尽量 &lt;200–300 m、日异常序列相关 &gt;0.7–0.8、目标时段完整率 &gt;80–90%；优先选受城市化影响小的站。选 3–10 个，做加权平均或逐站配对。</li>\n<li><strong>构造差值序列</strong>：<code>D(t) = Tmax_target(t) − Tmax_ref(t)</code>（温度用差值，不用比值）。差值序列能大幅削弱区域气候共同信号，让搬迁阶跃凸显。</li>\n<li><strong>断点检测 + 站史归因</strong>：用 RHtestsV5（PMT）、MASH、HOMER 或 ACMANT 检测 <code>D(t)</code> 的断点；把检测到的断点与 HOMR/EMSHR 的搬迁/仪器日期比对，区分“站史可解释断点”和“无记录断点”。</li>\n<li><strong>量化趋势影响</strong>：三条并行证据——① raw 与均一化后炎热日趋势之差；② 在回归中加入搬迁日期哑变量/阶跃项，看趋势系数变化；③ 剔除搬迁年 ±3–5 年窗口后重算趋势，看敏感性。三者一致，结论才稳。</li>\n<li><strong>炎热日口径</strong>：绝对阈值（如 Tmax&gt;35℃）对搬迁阶跃最敏感；百分位指数（TX90p、暖昼日数）要先保证基准期本身均一，否则基准期污染会“传染”整个指数。建议两种口径都报。</li>\n</ol>\n<p><strong>主要风险</strong>：GHCN-Daily 未均一化且站号会变；HOMR 对非美国站覆盖差；邻站与目标站可能同源、同城市化背景，导致“参考站也被污染”；仪器变更（如玻璃温度表换自动站）和观测时制变化常与搬迁同时发生，归因时不要把所有阶跃都算成搬迁。</p>\n<hr/>\n<h2 id=\"part-9\">四、下一步</h2>\n<p>如果你告诉我<strong>研究区（国家/省份）、目标站数量、研究时段和炎热日定义</strong>，我可以把范围缩到具体站号：例如筛出目标站 TMAX 完整率达标的年份、列出 100–200 km 内可用的 GHCN-Daily 邻站候选，并对照 EMSHR 看哪些站有搬迁记录。中国区则可以先判断目标站是否在 GHCN-Daily 中有长序列，还是必须走 CMA 申请。</p>\n",
    "rank": 17,
    "loc": [
      1,
      3,
      0
    ],
    "countTables": 1,
    "spaceInfo": "资料位置不能替代站址变更记录"
  },
  "243": {
    "id": "243",
    "label": "极区日冕",
    "title": "单日事件",
    "scope": "太阳极区",
    "period": "2010-11-11",
    "q": "我在分析2010年11月11日北极日冕一次宏针状体和喷流事件，需要当天覆盖极区的高时空分辨率EUV成像，约10秒采样、1角秒分辨率，去哪里下载？",
    "time": "40.69s",
    "family": "assertion_lib",
    "steps": [
      "对应观测仪器与归档入口"
    ],
    "rows": [],
    "geo": null,
    "type": "read",
    "answer": "",
    "body": "<h2 id=\"part-0\">结论：这批数据来自 <strong>SDO/AIA</strong>，并在 <strong>JSOC</strong> 下载</h2>\n<p>你描述的事件正是 <strong>Kayshap、Srivastava 与 Murawski (2013, ApJL 770, L3)</strong> 研究的事件：“Origin of macrospicule and jet in polar corona by a small-scale kinked flux tube”。该文明确写道：2010-11-11 北极端日冕的宏针状体和喷流，使用 <strong>SDO/AIA 的 304 Å 图像序列</strong>，空间分辨率为 <strong>0.6″/pixel</strong>，时间采样为 <strong>12 s</strong>；AIA 的 7 个 EUV 通道（94、131、171、193、211、304、335 Å）都能以 12 s 节奏连续观测，因此 0.6″ 像素相对 1″ 分辨率是过采样，完全满足你的要求。</p>\n<ul>\n<li>事件关键时间：小尺度磁通量管约 <strong>00:58:08 UT</strong> 浮现，宏针状体约 <strong>01:00:56 UT</strong> 触发，喷流持续到约 <strong>01:02:08 UT</strong>。建议下载 <strong>00:50 到 01:30 UT</strong> 的序列。</li>\n<li>通道选择：<strong>304 Å</strong> 最能看清宏针状体物质；<strong>171、193、211 Å</strong> 能看到喷流前沿（该文即如此处理）。</li>\n</ul>\n<h2 id=\"part-1\">下载途径（按推荐顺序）</h2>\n<p><strong>1. JSOC（首选，官方归档，Level 1.0 原始 12 s 数据）</strong></p>\n<ul>\n<li>网页导出：<code>http://jsoc.stanford.edu/ajax/exportdata.html</code>\n<ul>\n<li>RecordSet 填：<code>aia.lev1_euv_12s[2010.11.11_00:50:00/40m][304]</code>（多个通道写成 <code>[304,171,193,211]</code>）</li>\n<li>在 Method 中选择 url-tar，填写邮箱后提交导出请求；首次使用需在 JSOC 注册邮箱。</li>\n</ul>\n</li>\n<li>用 SunPy 一行检索加下载（推荐可复现流程）：</li>\n</ul>\n<pre><code class=\"language-python\">from sunpy.net import Fido, attrs as a\nimport astropy.units as u\n\nres = Fido.search(\n    a.Time('2010-11-11T00:50:00', '2010-11-11T01:30:00'),\n    a.jsoc.Series('aia.lev1_euv_12s'),\n    a.jsoc.Wavelength([304, 171, 193, 211] * u.angstrom),\n    a.jsoc.Notify('你的JSOC注册邮箱'),\n)\nfiles = Fido.fetch(res, path='./aia_{file}')\n</code></pre>\n<p><strong>2. VSO（Virtual Solar Observatory）</strong>：<code>https://sdac.virtualsolar.org/cgi/search?time=1&amp;instrument=AIA&amp;spectrum=1&amp;version=current&amp;build=1</code>，适合与其它仪器联合检索。</p>\n<p><strong>3. LMSAL AIA 站点</strong>：<code>http://aia.lmsal.com/</code>（数据概述与镜像入口）。</p>\n<p><strong>4. Helioviewer</strong>：<code>https://helioviewer.org/</code>，可先快速目视确认事件和极区位置，再回 JSOC 取全分辨率科学数据。</p>\n<h2 id=\"part-2\">实用提醒</h2>\n<ul>\n<li><strong>数据量</strong>：单幅全盘 4096×4096 约 60–65 MB；40 min 的 12 s 序列约 200 帧/通道，四个通道可达数十 GB。若只研究北极区，建议在 JSOC export 时启用 <strong>im_patch cutout</strong>（以极区为中心裁小视场），可大幅减小体积。</li>\n<li><strong>定标</strong>：<code>aia.lev1_euv_12s</code> 是 Level 1.0；科学分析前用 SolarSoft 的 <code>aia_prep</code> 或 Python 的 <code>aiapy</code> 做 Level 1.5 定标（暗电流、平场、配准）。</li>\n<li><strong>极区几何</strong>：AIA 全日面视场约为 1.3 R☉，北极在视场内但存在透视缩短；测量高度或速度时建议做去投影，或改用日面边缘坐标系。</li>\n<li><strong>为何不用其它仪器</strong>：同期的 STEREO/EUVI（约 1.6″、2.5 min）和 PROBA2/SWAP（约 1–2 min）采样都太慢；Hinode/EIS 是光谱仪而非成像，SOT 是光球/色球且视场小。2010 年能同时满足“EUV 成像 + 10 s 级 + 约 1″ + 全极区”的只有 <strong>SDO/AIA</strong>。</li>\n</ul>\n<p>如果你需要，我可以帮你写好按事件时窗批量下载并裁剪北极区的脚本，或者按该论文的参数把 304 Å 序列做成高度-时间图。</p>\n",
    "fields": [],
    "rank": 18
  },
  "535": {
    "id": "535",
    "label": "矿物谱库",
    "title": "参考谱选择",
    "scope": "Badakhshan",
    "period": "单期鉴定",
    "q": "我在做阿富汗Badakhshan宝石矿区的单期矿物相鉴定，手头有拉曼和红外光谱，想找公开的矿物参考谱库来比对，识别含水相，应该去哪里下载？",
    "time": "64.14s",
    "family": "scinet",
    "steps": [
      "区分拉曼与红外参考谱"
    ],
    "rows": [],
    "geo": null,
    "type": "read",
    "answer": "",
    "body": "<p>做单期矿物相鉴定、又要专门识别<strong>含水相</strong>，参考谱库最好按“拉曼”和“红外”分开找——两者覆盖的矿物种类差异很大。下面按优先级给出来源和用法。</p>\n<h2 id=\"part-0\">1. 首选：RRUFF（拉曼为主，兼有红外/XRD/化学成分）</h2>\n<ul>\n<li><strong>主页</strong>：https://rruff.info/</li>\n<li><strong>内容</strong>：5000+ 矿物种、上万条谱；拉曼有 532、780、1064 nm 三种激发波长，另有部分红外、粉末 XRD、EPMA 化学成分。</li>\n<li><strong>下载方式</strong>：\n<ul>\n<li>矿物种页面逐条下载（通常提供 <code>.txt</code> 原始谱和处理谱）；</li>\n<li>批量下载在首页 <strong>Data / Downloads</strong> 入口下，有按谱种打包的 zip（如 <code>rruff.info/zipped_data_files/</code>，若路径调整以页面为准）；</li>\n<li>配套免费软件 <strong>CrystalSleuth</strong> 可查看、叠图、做初步比对。</li>\n</ul>\n</li>\n<li><strong>关键注意</strong>：不同激光波长下峰位接近但<strong>相对强度不同</strong>，比对时务必选与自己仪器一致的波长（宝石样品荧光强时优先用 785/1064 nm）。</li>\n<li><strong>引用</strong>：Lafuente et al. (2015), <em>The power of databases: the RRUFF project</em>；Downs (2006)。</li>\n<li>另外有一个 RRUFF 衍生的关联数据版 <strong>Raman Open Database (ROD)</strong>，适合程序化检索。</li>\n</ul>\n<h2 id=\"part-1\">2. 红外（FTIR）专用库</h2>\n<p>RRUFF 的红外覆盖不全，含水相的 FTIR 建议补这几个：</p>\n<ul>\n<li><strong>Mineral Spectroscopy Server（Caltech，Rossman 实验室）</strong>：透射/反射红外，很多是偏振、定向测量，对<strong>角闪石、云母、电气石、石榴石、橄榄石</strong>等含水/含 OH 矿物很全。搜 “Mineral Spectroscopy Server Rossman Caltech”。</li>\n<li><strong>Kloprogge《Handbook of Mineral Spectroscopy》</strong>：Vol.1 红外、Vol.2 拉曼（Elsevier），附可下载谱图，适合系统查含水相。</li>\n<li><strong>IRUG（Infrared and Raman Users Group）</strong>：https://www.irug.org/ ，偏艺术/颜料但含不少矿物。</li>\n<li>若单位有 <strong>Bruker OPUS、Thermo、KnowItAll、Renishaw WiRE</strong> 自带的矿物库，也可直接用（商业库，注意谱图采集方式要和你的 ATR/透射一致）。</li>\n</ul>\n<h2 id=\"part-2\">3. 反射/发射光谱库（若还做遥感或成像，不能直接和拉曼比）</h2>\n<ul>\n<li><strong>USGS Spectral Library v7 (splib07)</strong>：https://doi.org/10.3133/ds1035</li>\n<li><strong>RELAB（Brown）</strong>、<strong>ASU TES</strong>（https://tes.asu.edu/）、<strong>JPL/ASTER Spectral Library</strong>（https://speclib.jpl.nasa.gov/）</li>\n</ul>\n<p>这些是 VNIR–SWIR–TIR 的反射率/发射率，只能用于遥感或红外成像验证，<strong>不要拿来跟拉曼峰直接匹配</strong>。</p>\n<h2 id=\"part-3\">4. 补充渠道</h2>\n<ul>\n<li><strong>Mindat</strong>（https://www.mindat.org/）：矿物种页面常挂 RRUFF 谱链接，查产地矿物组合方便。</li>\n<li><strong>AMCSD</strong>：晶体结构；<strong>Materials Project</strong>：可算声子/IR/Raman，实验谱缺失时做辅助判断。</li>\n<li>具体矿物的论文<strong>补充材料</strong>里常有原始拉曼/红外谱，尤其区域性和罕见含水相。</li>\n<li>免费谱图处理/检索软件 <strong>Spectragryph</strong>（https://www.effemm2.de/spectragryph/）。</li>\n</ul>\n<h2 id=\"part-4\">5. 含水相识别要点</h2>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>相</th>\n<th>拉曼 OH/H₂O (cm⁻¹)</th>\n<th>红外特征</th>\n<th>备注</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>云母</td>\n<td>3600–3650 尖锐</td>\n<td>3620–3650</td>\n<td>蛭石/蒙脱石另有层间水 3400</td>\n</tr>\n<tr>\n<td>绿泥石</td>\n<td>3400–3600 多带</td>\n<td>3400–3600</td>\n<td>含层间水</td>\n</tr>\n<tr>\n<td>蛇纹石</td>\n<td>3660–3710</td>\n<td>3680–3700</td>\n<td>利/纤/叶蛇纹石有差异</td>\n</tr>\n<tr>\n<td>滑石</td>\n<td>3670–3680</td>\n<td>3670</td>\n<td>与蛇纹石区分靠低频骨架峰</td>\n</tr>\n<tr>\n<td>角闪石</td>\n<td>3660–3690（弱）</td>\n<td>3670–3690</td>\n<td>拉曼 OH 弱，红外更好</td>\n</tr>\n<tr>\n<td>电气石</td>\n<td>3560–3590</td>\n<td>3490–3560</td>\n<td>配合 B–O 峰</td>\n</tr>\n<tr>\n<td>绿帘石族</td>\n<td>3350–3450（H₂O）</td>\n<td>~3400 宽</td>\n<td></td>\n</tr>\n<tr>\n<td>沸石</td>\n<td>3400–3600 宽</td>\n<td>3400–3600</td>\n<td>H₂O 强，拉曼较弱</td>\n</tr>\n<tr>\n<td>石膏</td>\n<td>3400–3500、1620</td>\n<td>同左</td>\n<td>H₂O 弯曲峰</td>\n</tr>\n<tr>\n<td>磷灰石</td>\n<td>~3570（OH）</td>\n<td>3530/3570</td>\n<td>F/Cl 替代会位移</td>\n</tr>\n<tr>\n<td>水镁石</td>\n<td>~3650</td>\n<td>~3650</td>\n<td></td>\n</tr>\n</tbody>\n</table></div>\n<p>数值是近似区间，随成分/固溶体变化，只作检索窗口，不作判据。</p>\n<h2 id=\"part-5\">6. 比对流程建议</h2>\n<ol>\n<li>用 RRUFF 按<strong>矿物种 + 化学</strong>筛候选（不确定种属时用化学筛选）。</li>\n<li>统一预处理：去基线、去宇宙射线、Si 520.7 cm⁻¹（或聚苯乙烯/方解石）校准、归一化。</li>\n<li><strong>多峰指纹</strong>比对，别靠单峰；可用相关系数排序。</li>\n<li>含水相用<strong>红外 OH/H₂O 区交叉验证</strong>（拉曼对骨架振动好，红外对水/OH 更敏感，互补）。</li>\n<li>关键相再用 XRD/EPMA 确认。</li>\n</ol>\n<p><strong>常见陷阱</strong>：Cr³⁺/REE 荧光（换 785/1064 nm）、激光脱水或烧蚀（低功率、短采集、重复测）、单晶取向/偏振（用粉末或旋转）、ATR 与透射谱形不同、KBr 或树脂引入假水峰、混合物峰叠加。</p>\n<h2 id=\"part-6\">7. Badakhshan 矿区值得优先查的含水相</h2>\n<p>白云母/金云母/锂云母、绿泥石、蛇纹石（三种多型）、滑石、角闪石（透闪石/阳起石/镁角闪石）、绿帘石–斜黝帘石–黝帘石、电气石（锂电气石/黑电气石/镁电气石）、沸石族、蒙脱石/蛭石等黏土、石膏/明矾石、磷灰石（OH）、方柱石、符山石、水镁石。</p>\n<p>如果你告诉我<strong>激光波长、光谱分辨率、样品是粉末还是单晶、红外是 ATR 还是 KBr 压片</strong>，我可以帮你把预处理和库匹配的具体参数（甚至一个批量比对脚本）定下来。</p>\n",
    "fields": [],
    "rank": 19
  },
  "537": {
    "id": "537",
    "label": "临时台阵",
    "title": "受限数据路径",
    "scope": "鲜水河断裂带",
    "period": "2018—2024",
    "q": "我在做四川鲜水河断裂带2018—2024年临时台阵的余震定位，想找台站仪器响应函数和连续波形、震相到时数据，应该去哪里下载或申请？",
    "time": "332.75s",
    "family": "scinet",
    "steps": [
      "梳理台阵归属与申请路径"
    ],
    "rows": [],
    "geo": null,
    "type": "read",
    "answer": "",
    "body": "<p>这类台阵数据没有“一个统一入口”，能不能下载、去哪儿下载，<strong>首先取决于这台阵是谁架的、数据有没有汇交</strong>。2018—2024 年跨 6 年，鲜水河一带很可能包含多期不同单位、不同仪器的流动观测（尤其 2022 年泸定 M6.8 之后的余震加密观测），它们的网络代码和归属往往并不相同。下面给出一条可执行的路线。</p>\n<h2 id=\"part-0\">第一步：先确认台阵归属，这决定后面所有渠道</h2>\n<p>优先从这三个地方找线索：</p>\n<ol>\n<li>相关论文的 <strong>Data and Resources / Data Availability</strong> 段落和致谢（台阵运行单位、PI、数据 DOI）。</li>\n<li>论文里台站分布图的说明，或野外工作报告，确认是 <strong>ChinArray/地震科学实验场</strong> 系列，还是某研究所/高校自建台阵。</li>\n<li>拿到台站坐标和起止时间后，直接去国际台网库按“经纬度+时间”反查是否已汇交（见下文 FDSN 部分）。</li>\n</ol>\n<blockquote>\n<p>说明：我这次联网检索工具不稳定，没能替你核实该台阵是否已有公开 DOI 或 FDSN 网络代码。因此下面按“国内官方 / 国际存档 / 直接向 PI 申请”三条线给，你按归属对号入座。</p>\n</blockquote>\n<h2 id=\"part-1\">渠道一：国内官方数据中心（最可能是主渠道）</h2>\n<p><strong>国家地震科学数据中心</strong>（https://data.earthquake.cn）——中国地震局系统数据的主入口。我核对了它的“测震”栏目，明确列有以下产品：</p>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" role=\"region\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>你需要的数据</th>\n<th>对应产品</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>连续波形</td>\n<td>中国台网连续波形</td>\n</tr>\n<tr>\n<td>仪器响应</td>\n<td>原国家台网仪器响应、台网基本信息（首都圈另有单独条目）</td>\n</tr>\n<tr>\n<td>震相到时</td>\n<td>中国台网震相数据、国家台网震相数据（另有南北带、青藏高原等分区）</td>\n</tr>\n<tr>\n<td>地震目录</td>\n<td>中国地震台网速报目录/正式目录、1970—2017 CSN 目录等</td>\n</tr>\n</tbody>\n</table></div>\n<ul>\n<li>流程：实名<strong>注册/登录</strong> → 选数据集 → “数据获取”/提交申请。服务流程见 https://data.earthquake.cn/fwlc/index.html。</li>\n<li>注意：<strong>公开的“中国台网”产品主要是固定台网</strong>。你那个 2018—2024 临时台阵若属专项观测，通常不在默认开放清单里，需要在申请里写明台阵名称、台站范围、时段和用途，部分受限数据还要单位证明或合作协议。</li>\n</ul>\n<p><strong>中国地震科学台阵数据中心（ChinArray DMC）</strong></p>\n<ul>\n<li>数据引用 DOI：<code>10.12001/ChinArray.Data</code>，联系邮箱 <code>chinarray_dmc@cea-igp.ac.cn</code>（中国地震局地球物理研究所）。</li>\n<li>但要注意：re3data 记录已标注该库 <strong>2023 年起 offline</strong>，我实测 <code>www.chinarraydmc.cn</code> 域名也已无法解析。也就是说 ChinArray 系列数据很可能已并入国家地震科学数据中心，建议<strong>先问 data.earthquake.cn，再发邮件给上述邮箱确认迁移去向</strong>。</li>\n</ul>\n<p><strong>中国地震科学实验场（CSES，川滇地区）</strong></p>\n<ul>\n<li>若台阵属实验场体系，数据一般通过实验场数据中心/国家地震科学数据中心申请。其官网证书过期、我未能打开，建议直接联系实验场数据中心或四川省地震局。</li>\n</ul>\n<p><strong>四川省地震局 / 中国地震局地质研究所、地球物理研究所</strong></p>\n<ul>\n<li>区域台网和余震序列数据、以及自建台阵，常由这些单位持有。可通过国家地震科学数据中心转申请，或按其公开的数据共享办法发函。</li>\n</ul>\n<h2 id=\"part-2\">渠道二：国际存档（若已汇交国际）</h2>\n<p>很多中国临时台阵会以临时网络代码汇交到 EarthScope/IRIS，这类数据最好拿——波形和响应都在同一套服务里。</p>\n<ul>\n<li>台网检索：https://www.fdsn.org/networks/ （按国家/关键词查，注意分页）和 IRIS MDA：https://ds.iris.edu/mda/</li>\n<li>已汇交的话直接用 FDSN Web Services，<code>StationXML</code> 自带仪器响应：<pre><code class=\"language-python\">from obspy.clients.fdsn import Client\nc = Client(\"IRIS\")\ninv = c.get_stations(network=\"XX\", station=\"*\", location=\"*\", channel=\"HH?,BH?\",\n                     starttime=\"2018-01-01\", endtime=\"2024-12-31\",\n                     level=\"response\")   # 响应随 StationXML 一起下来\nst = c.get_waveforms(\"XX\", \"*\", \"*\", \"HH?\", \"2018-06-01\", \"2018-06-02\")\n</code></pre>\n</li>\n<li>不确定网络代码时，用经纬度+时间反查：<pre><code class=\"language-python\">inv = c.get_stations(latitude=30.0, longitude=101.5, maxradius=2.0,\n                     starttime=\"2018-01-01\", endtime=\"2024-12-31\", level=\"station\")\n</code></pre>\n</li>\n<li>欧洲镜像 EIDA/ORFEUS：https://www.orfeus-eu.org/data/eida/ （中国台阵较少见）。</li>\n</ul>\n<h2 id=\"part-3\">渠道三：震相到时的现实做法</h2>\n<p>临时台阵<strong>极少直接发布拾取结果</strong>，通常只给连续波形。两条路：</p>\n<ol>\n<li><strong>自己拾取</strong>（最常见）：用 PhaseNet / EQTransformer / Gamma / SKATE 做机器学习拾取，再关联定位；手工复核关键事件。这样得到的到时与你的定位流程自洽。</li>\n<li><strong>索取现成目录</strong>：向数据提供方/PI 要他们已定位的震相和目录；或查论文附件、Zenodo/Figshare 上的余震精定位目录（泸定余震就有类似公开补充数据，但需逐篇确认）。</li>\n<li><strong>区域台网震相</strong>：国家地震科学数据中心的“中国台网震相数据/国家台网震相数据”，可作区域约束和合并定位用。</li>\n<li><strong>国际目录</strong>：ISC Bulletin（https://www.isc.ac.uk/iscbulletin/）免费提供 P/S 到时和振幅，可补历史事件，但中国境内小震不全。</li>\n</ol>\n<h2 id=\"part-4\">关于仪器响应，两个容易踩的坑</h2>\n<ul>\n<li><strong>响应是按“台站-时段-通道”分历元的</strong>。6 年里台站可能搬迁、换传感器/数采、改增益；务必按时段取对应 RESP/StationXML，不能一套响应用到底。</li>\n<li>国内交付常见 <strong>RESP 文件、dataless SEED 或 StationXML</strong> 三种。若拿到的是裸 SAC/miniSEED 而没有响应，必须回头向数据中心或 PI 索取对应时段的响应文件，否则去响应和震级/振幅都不可靠。</li>\n</ul>\n<h2 id=\"part-5\">建议的推进顺序</h2>\n<ol>\n<li>从论文/报告锁定台阵运行单位和 PI；</li>\n<li>同时发两封询问：一封给 data.earthquake.cn 的数据服务邮箱（附台站坐标、时段、用途），一封给 chinarray_dmc@cea-igp.ac.cn 确认是否属 ChinArray 及迁移情况；</li>\n<li>用上面的 obspy 经纬度检索，10 分钟就能确认是否已汇交 IRIS；</li>\n<li>归属明确后，签数据使用协议、按规范引用与致谢，并按要求反馈成果。</li>\n</ol>\n<p>如果你能告诉我这台阵的<strong>运行单位、台站数量或大致坐标范围</strong>（哪怕是从论文图上读的），我可以帮你进一步判断它最可能落在哪个数据中心、以及是否已有公开网络代码。</p>\n",
    "fields": [],
    "rank": 20
  },
  "582": {
    "id": "582",
    "label": "碳酸盐岩",
    "title": "未找到直接数据",
    "scope": "Nebrodi 山",
    "period": "单期采样",
    "q": "研究意大利西西里岛Nebrodi山碳酸盐岩的岩石成因，只需要单期采样的碳酸盐岩XRD定量矿物组成和XRF主量元素数据，请问该去哪里下载或申请？",
    "time": "132.65s",
    "family": "scinet",
    "steps": [
      "未找到满足全部条件的公开数据集"
    ],
    "rows": [],
    "geo": null,
    "type": "read",
    "answer": "",
    "body": "<h2 id=\"part-0\">先给结论</h2>\n<p><strong>目前没有找到可以直接下载或申请的、专门对应“西西里 Nebrodi 山单期采样碳酸盐岩 XRD 定量矿物组成 + XRF 主量元素”的公开数据集。</strong></p>\n<p>我在可检索的论文断言库（百万篇量级）与站内数据枢纽（海纳数据）里，用 <code>Nebrodi / Sicily / Peloritani</code> 与 <code>carbonate XRD / XRF major elements / limestone geochemistry</code> 的组合反复检索，命中的都是<strong>区域构造、地震、ETNA 火山</strong>等无关数据；与“碳酸盐岩 XRD + XRF”最接近的公开数据也分布在德国、以色列、大西洋等<strong>其他地区</strong>。</p>\n<p>原因很直接：这类“某一山体、某一期采样”的岩石成因数据，样本量小、地域性强，通常<strong>不会作为独立数据集入库</strong>，而是以三种形态存在：① 论文正文/补充材料表格；② 作者实验室的原始数据；③ 从未公开。因此，正确的获取路径是“<strong>找论文 → 找作者</strong>”，而不是“找一个数据库下载”。</p>\n<blockquote>\n<p>说明：本次实时网络检索通道不可用，无法对全网做逐页核验；以下结论基于断言库与站内数据检索结果，不排除存在未被索引的论文补充材料。</p>\n</blockquote>\n<hr/>\n<h2 id=\"part-1\">推荐获取路径（按可行性排序）</h2>\n<h3 id=\"part-2\">① 先锁定那篇论文，查补充材料与 Data Availability</h3>\n<p>这是最可能拿到“单期采样”完整表（样品号、XRD 定量结果、XRF 主量氧化物）的途径。</p>\n<ul>\n<li><strong>检索词</strong>（英文，建议组合）：\n<code>Nebrodi carbonate</code>、<code>Nebrodi limestone</code>、<code>Nebrodi Flysch carbonate olistolith</code>、<code>Sicily carbonate petrogenesis</code>、<code>NE Sicily carbonate geochemistry</code>、<code>Nebrodi XRD XRF</code></li>\n<li><strong>重点期刊/出版物</strong>（意大利区域地质与碳酸盐岩方向常发）：\n<em>Italian Journal of Geosciences (SGI)</em>、<em>Ofioliti</em>、<em>Rendiconti Online SGI</em>、<em>Journal of Mediterranean Earth Sciences</em>、<em>Minerals (MDPI)</em>、<em>Marine and Petroleum Geology</em>、<em>Sedimentary Geology</em>、<em>Chemical Geology</em>。</li>\n<li><strong>看两处</strong>：正文的“Analytical methods”与文末“Data availability statement / Supplementary material”。很多意大利期刊把 XRD/XRF 全表放在 Supplementary Table。</li>\n</ul>\n<h3 id=\"part-3\">② 直接联系作者与属地机构（最现实的“申请”方式）</h3>\n<p>如果论文只给摘要性数据或写“data available on request”，就按通讯作者邮箱发正式数据请求。Nebrodi 属西西里东北部，相关团队集中在：</p>\n<ul>\n<li><strong>巴勒莫大学</strong>（Università di Palermo，Dipartimento di Scienze della Terra e del Mare）</li>\n<li><strong>卡塔尼亚大学</strong>（Università di Catania）</li>\n<li><strong>墨西拿大学</strong>（Università di Messina）</li>\n<li><strong>ISPRA</strong>（意大利地质调查与环境研究所）、<strong>CNR-IGAG</strong></li>\n</ul>\n<p>请求时最好一次说清所需字段，便于对方直接给表：</p>\n<blockquote>\n<p>样品编号与坐标、采样期次/层位；XRD 定量方法（Rietveld 还是内标法）与各矿物 wt%；XRF 主量氧化物（SiO₂、TiO₂、Al₂O₃、Fe₂O₃、MnO、MgO、CaO、Na₂O、K₂O、P₂O₅、LOI）；检出限、标样与仪器型号；是否含 CO₂/有机碳。</p>\n</blockquote>\n<h3 id=\"part-4\">③ 在通用地球化学仓库中检索（可能已有二次发布）</h3>\n<p>按优先级逐个查，关键词用 <code>Nebrodi</code>、<code>Sicily carbonate</code>、<code>limestone XRD XRF</code>：</p>\n<ul>\n<li><strong>PANGAEA</strong>（<code>doi.pangaea.de</code>）——区域岩石学数据发布最多；</li>\n<li><strong>EarthChem Library</strong>（<code>ecl.earthchem.org</code>）——含 SedDB 沉积岩地球化学；</li>\n<li><strong>GFZ Data Services</strong>（<code>dataservices.gfz.de</code>）——XRD+XRF 联合发布规范；</li>\n<li><strong>Zenodo / Figshare / Mendeley Data / Dryad</strong>——论文补充材料常见落脚点；</li>\n<li><strong>意大利机构库 IRIS</strong>（巴勒莫/卡塔尼亚/墨西拿大学）与 <strong>CNR 仓储</strong>——本地灰色文献与学位论文数据。</li>\n</ul>\n<h3 id=\"part-5\">④ 地质调查图件（只能补背景，不含 XRD/XRF）</h3>\n<p><strong>ISPRA 的 Carta Geologica d'Italia 1:50,000</strong> 覆盖 Nebrodi 的相关图幅，以及<strong>西西里大区</strong>地质资料，可用于确定地层单元与采样位置，但一般不含你要的定量矿物学与主量元素分析。</p>\n<hr/>\n<h2 id=\"part-6\">关键边界与风险</h2>\n<ul>\n<li><strong>“单期采样”是核心约束</strong>：若你要的是与某个已发表研究“同批样品”的数据，那它几乎只可能在该论文或作者手里，任何公共库都不会有“另一份”。</li>\n<li><strong>断言库/站内库“未命中”≠ 全网不存在</strong>：只说明这些索引里没有；未被索引的期刊补充材料仍需按①逐篇核。</li>\n<li><strong>获取失败时的替代方案</strong>：若作者不回复，可退而求其次——用同一构造带（西西里 Maghrebian 链、Peloritani-Nebrodi）已公开的碳酸盐岩数据做<strong>类比/方法对照</strong>，或自行采样送 XRD/XRF（成本可控，且能保证“单期”口径一致）。</li>\n</ul>\n<hr/>\n<h2 id=\"part-7\">可参照的公开同类数据集（数据组织模板，非 Nebrodi 数据）</h2>\n<p>如果你需要一份“碳酸盐岩 XRD 定量 + XRF 主量”到底长什么样的现成范本，下面这份德国数据在<strong>数据字段与发布规范</strong>上最接近（同样是含碳酸盐岩的岩芯样品，XRD 定量 + XRF + ICP-MS 同批发布），可作为你向作者索要数据或自建数据集时的字段模板；它<strong>不能替代 Nebrodi 数据</strong>：</p>\n<p>定量矿物学与全岩地球化学（Kupferschiefer 系统，德国）</p>\n<ul>\n<li>空间范围：德国 Saale 次盆（约 10.91–12.32°E，50.86–51.66°N）</li>\n<li>内容：XRD 定量矿物学 + XRF/ICP-MS 主微量 + TOC</li>\n<li>获取：GFZ Data Services，CC BY 4.0，可直接下载</li>\n</ul>\n<p>来源与依据</p>\n<hr/>\n<p><strong>下一步建议</strong>：如果你能提供那篇 Nebrodi 研究的<strong>论文标题、DOI 或作者</strong>，我可以帮你定位其补充材料/数据声明，并判断数据是否值得正式发函申请；若还没有目标论文，我也可以按上面的检索词帮你把候选文献列表拉出来。</p>\n",
    "fields": [],
    "rank": 21
  },
  "968": {
    "id": "968",
    "label": "滑坡编目",
    "title": "先确认研究区",
    "scope": "浅层滑坡",
    "period": "待补充",
    "q": "我在做浅层滑坡易发区圈定，用30 m和12.5 m两套DEM算坡度阈值，边界差很多。想在同一研究区找独立的历史同类型滑坡编目做比对，应该去哪里获取这些数据？",
    "time": "14.9s",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 1 项研究条件"
    ],
    "rows": [],
    "geo": null,
    "type": "clarify",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "body": "",
    "fields": [
      {
        "name": "研究区",
        "options": [
          "中国大陆",
          "中国台湾",
          "日本",
          "其他亚洲或全球"
        ],
        "multi": false,
        "prompt": "你的研究区具体位于哪里？这直接决定能拿到哪些独立的历史滑坡编目（全球产品、国家级官方编目还是区域研究编目差别很大）。"
      }
    ],
    "rank": 22
  },
  "672": {
    "id": "672",
    "label": "流域岩性",
    "title": "通用方案或限定区域",
    "scope": "流域对比",
    "period": "待补充",
    "q": "我在做不同岩性流域河流微量元素浓度对比，需要获取研究区河网与汇水区边界、1:20万或更细的岩性图、支流汇合关系，以及近5—10年河流微量元素水化学数据，空间上要能分辨小支流，这些该去哪里找？",
    "time": "12.43s",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 1 项研究条件"
    ],
    "rows": [],
    "geo": null,
    "type": "clarify",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "body": "",
    "fields": [
      {
        "name": "研究区",
        "options": [
          "中国境内某流域",
          "跨国或中国境外流域",
          "尚未确定，先要通用方案"
        ],
        "multi": false,
        "prompt": "这项对比研究的\"研究区\"具体在哪里？这直接决定河网、1:20万岩性图和水化学数据的来源（国内地质图/水文站资料与境外全球数据库差别很大）。"
      }
    ],
    "rank": 23
  },
  "678": {
    "id": "678",
    "label": "氧化铁遥感",
    "title": "补充研究条件",
    "scope": "氧化铁遥感",
    "q": "我在做利用卫星影像区分氧化铁染色与植被覆盖的研究，需要知道应该优先去哪些平台获取多光谱/高光谱影像、地表反射率、云掩膜和地形校正数据，时间近5年、空间分辨率优于30米、覆盖研究区。",
    "time": "12.26s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 3 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 24,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "研究区",
        "options": [
          "中国西北/干旱-半干旱区",
          "中国其他区域",
          "境外/全球其他区域",
          "跨区域/尚未确定"
        ],
        "multi": false,
        "prompt": "研究区大致在哪个区域？这直接决定高光谱任务编程数据能否覆盖、以及是否能用国内卫星产品。"
      },
      {
        "name": "研究区面积",
        "options": [
          "小于 100 km²",
          "100–1000 km²",
          "大于 1000 km²"
        ],
        "multi": false,
        "prompt": "研究区面积量级大概多少？这决定星载高光谱（幅宽通常 30 km 级）是否可行。"
      },
      {
        "name": "高光谱获取",
        "options": [
          "只用免费公开数据",
          "可申请/采购任务编程",
          "两者都评估"
        ],
        "multi": false,
        "prompt": "对高光谱数据的获取预算/授权有什么约束？"
      }
    ]
  },
  "685": {
    "id": "685",
    "label": "露头对比",
    "title": "补充研究条件",
    "scope": "露头对比",
    "q": "我在对比两处泥岩变砂岩露头，想判断是否同一次海岸推进，需要两剖面的沉积相序列、最大海泛面位置、砂体厚度与物源和年代指标，覆盖这两处露头及邻区，应该去哪里获取？",
    "time": "29.43s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 2 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 25,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "露头位置",
        "options": [
          "中国境内",
          "北美",
          "欧洲/中东",
          "暂不确定，先给通用框架"
        ],
        "multi": false,
        "prompt": "这两处泥岩变砂岩露头大致位于哪个区域？（用于匹配地质调查图幅、区域文献与站内空间数据；若方便请在备注写盆地/省区/经纬度）"
      },
      {
        "name": "地层时代",
        "options": [
          "中生代（侏罗—白垩）",
          "古近—新近纪",
          "古生代",
          "未定或跨时代"
        ],
        "multi": false,
        "prompt": "目标层位的地质时代/地层单元是什么？（决定年代标定、生物地层与同位素年代学数据源）"
      }
    ]
  },
  "701": {
    "id": "701",
    "label": "小震定位",
    "title": "补充研究条件",
    "scope": "小震定位",
    "q": "我在做小震精定位，需要把P/S震相到时拾取的不确定度量化和传递到震源位置与深度，想找覆盖研究区台网、近5–10年的台站波形、带拾取误差的震相到时、台站坐标和区域速度模型，应该去哪里获取？",
    "time": "12.68s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 2 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 26,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "研究区",
        "options": [
          "中国大陆及邻区",
          "台湾及周边海域",
          "境外区域（如日本、意大利、美国等）",
          "全球/多区域对比"
        ],
        "multi": false,
        "prompt": "研究区台网位于哪个区域？这决定了推荐哪些台网/数据中心（国内区域台网与国际FDSN台网的数据获取渠道差别很大）。"
      },
      {
        "name": "数据侧重",
        "options": [
          "原始波形（SAC/miniSEED）",
          "带拾取误差的震相到时目录",
          "台站坐标与响应",
          "区域一维/三维速度模型"
        ],
        "multi": true,
        "prompt": "你更看重哪类输入数据？（可多选，影响推荐的侧重点）"
      }
    ]
  },
  "703": {
    "id": "703",
    "label": "低Q反演",
    "title": "补充研究条件",
    "scope": "低Q反演",
    "q": "我在做地震振幅随距离衰减的低Q反演，想判断低Q区是不是台站或震源效应，需要研究区及周边台站多年波形、台站元数据和仪器响应、震源参数与场地响应，这些数据应该去哪里获取？",
    "time": "39.27s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 2 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 27,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "研究区",
        "options": [
          "中国大陆及邻区",
          "中国台湾及周边",
          "日本列岛及周边",
          "境外其他区域/全球"
        ],
        "multi": false,
        "prompt": "你的研究区大致位于哪里？（这决定区域台网、震源参数目录与数据申请渠道）"
      },
      {
        "name": "尺度",
        "options": [
          "地方震（<200 km，1–20 Hz）",
          "区域震（200–1500 km，Lg/尾波）",
          "两者都要"
        ],
        "multi": false,
        "prompt": "反演主要用的震相与距离尺度是哪一类？（决定波形频带、台站类型和震源参数产品）"
      }
    ]
  },
  "711": {
    "id": "711",
    "label": "震源深度",
    "title": "补充研究条件",
    "scope": "震源深度",
    "q": "我在做震源深度对速度模型很敏感的定位研究，需要研究区及周边台站近20年的P/S到时、近台波形、pP/sP等深度震相，以及区域三维速度模型，这些资料应该去哪里获取？",
    "time": "11.64s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 1 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 28,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "研究区",
        "options": [
          "中国大陆（川滇/青藏高原等）",
          "中国东部/华北/华南",
          "全球或境外区域",
          "暂不限定，先给通用框架"
        ],
        "multi": false,
        "prompt": "你这套深度定位研究的研究区大致在哪里？（决定台网、区域速度模型和波形数据的获取渠道）"
      }
    ]
  },
  "731": {
    "id": "731",
    "label": "矿物温压计",
    "title": "补充研究条件",
    "scope": "矿物温压计",
    "q": "我在做变质岩矿物对温压计计算，想判断两个温压结果该不该用联合置信区间，需要去哪获取矿物端元组成、温压计校准误差及协方差、蒙特卡洛传播所需参数？覆盖目标矿物对和所用温压计标定范围。",
    "time": "15.36s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 3 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 29,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "目标矿物对",
        "options": [
          "石榴石–黑云母 (Grt–Bt)",
          "石榴石–单斜辉石 (Grt–Cpx)",
          "石榴石–角闪石 (Grt–Hbl)",
          "其他 / 多对同时做"
        ],
        "multi": false,
        "prompt": "你要做的是哪一对（或哪几对）变质矿物温压计？"
      },
      {
        "name": "标定版本",
        "options": [
          "已锁定具体文献/公式",
          "尚未锁定，需要主流推荐",
          "用 THERMOCALC/内部一致性方法",
          "多套标定对比"
        ],
        "multi": false,
        "prompt": "温压计的标定版本是否已经锁定？这决定误差与协方差该取哪篇原始文献。"
      },
      {
        "name": "成分数据来源",
        "options": [
          "自己的 EPMA 分析数据",
          "需要公开岩石/矿物成分数据库",
          "两者都要"
        ],
        "multi": false,
        "prompt": "矿物端元组成的数据来源是哪一种？"
      }
    ]
  },
  "754": {
    "id": "754",
    "label": "区域海洋",
    "title": "补充研究条件",
    "scope": "区域海洋",
    "q": "我在做区域海洋模式验证，表层流看似合理但跨陆架交换存疑，需要断面流速、温盐剖面和垂向结构数据，时间覆盖季节到年际、空间能分辨陆架坡折，应该去哪里获取？",
    "time": "22.47s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 1 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 30,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "目标海区",
        "options": [
          "中国近海（东海/黄海/南海北部）",
          "西北欧（北海/凯尔特海/比斯开湾）",
          "北美东岸（中大西洋湾/新英格兰陆架）",
          "先给通用方案（多海区可迁移）"
        ],
        "multi": false,
        "prompt": "目标陆架/陆架坡折海区是哪里？这决定可用的锚系阵列、重复断面和滑翔机计划（不同海区的跨陆架交换观测差异很大）。"
      }
    ]
  },
  "786": {
    "id": "786",
    "label": "古生物对比",
    "title": "补充研究条件",
    "scope": "古生物对比",
    "q": "我在做两个盆地的古生物群落对比，想判断群落差异是地理屏障还是采样不足；需要去哪获取目标时间窗内两盆地的化石产出层位、分类单元组成、采样强度、年代地层和沉积相数据？",
    "time": "22.67s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 3 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 31,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "盆地/区域",
        "options": [
          "中国西北（塔里木/柴达木/准噶尔等）",
          "中国西南（四川/滇西/青藏等）",
          "华北/东北（鄂尔多斯/松辽等）",
          "境外（北美/欧洲/其他）"
        ],
        "multi": false,
        "prompt": "你比较的是哪两个盆地（或大致区域）？年代地层与沉积相数据高度依赖具体地区，需据此锁定区域库。"
      },
      {
        "name": "时间窗",
        "options": [
          "古生代",
          "中生代",
          "新生代",
          "跨多个时期/尚未定"
        ],
        "multi": false,
        "prompt": "目标时间窗大致是哪个地质时期？这决定年代地层框架（GTS 版本）与可用的同位素定年。"
      },
      {
        "name": "沉积环境",
        "options": [
          "海相",
          "陆相",
          "海陆过渡/混合"
        ],
        "multi": false,
        "prompt": "两盆地的主要沉积环境是？影响采样强度代理指标（如海相 vs 陆相露头）与相数据来源。"
      }
    ]
  },
  "826": {
    "id": "826",
    "label": "断层解释",
    "title": "补充研究条件",
    "scope": "断层解释",
    "q": "我在做反射地震剖面断层解释，遇到短反射中断疑似成像伪影，想获取覆盖该区的二维/三维反射剖面、相邻测线、声波/密度测井、VSP或checkshot以及偏移速度模型，应该去哪里找？",
    "time": "33.18s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 3 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 32,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "研究区",
        "options": [
          "中国陆上（盆地/油田）",
          "中国海域（渤海/南海等）",
          "境外地区",
          "暂不确定 / 先要通用渠道"
        ],
        "multi": false,
        "prompt": "研究区大致在哪里？这决定了能对接哪些公开库和机构资料（不同国家/海域的数据开放程度差异很大）。"
      },
      {
        "name": "数据条件",
        "options": [
          "仅公开/开放数据",
          "可用机构/商业数据",
          "两者结合（推荐）"
        ],
        "multi": false,
        "prompt": "你目前能拿到哪类数据？这决定方案是“全靠公开数据自建证据链”还是“公开+机构内部数据交叉验证”。"
      },
      {
        "name": "剖面类型",
        "options": [
          "区域二维长剖面为主",
          "三维工区为主",
          "两者都有"
        ],
        "multi": false,
        "prompt": "目标数据以哪类为主？短反射中断的判伪对相邻测线和三维覆盖的依赖不同。"
      }
    ]
  },
  "833": {
    "id": "833",
    "label": "甲烷排放",
    "title": "补充研究条件",
    "scope": "甲烷排放",
    "q": "我在做某地区甲烷排放反演，想判断后验通量受观测约束还是先验排放场主导；需要2015–2023年地面/卫星CH4浓度、网格化先验排放数据和ERA5风场边界层资料，覆盖该地区及周边、月尺度0.25°，去哪获取？",
    "time": "20.07s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 1 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 33,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "研究区域",
        "options": [
          "中国及东亚",
          "欧洲",
          "北美",
          "南亚/东南亚/中东"
        ],
        "multi": false,
        "prompt": "目标区域具体是哪里？地面站网和区域排放清单的选择高度依赖它（例如中国有MEIC/CMA站网，欧洲有EMEP/TNO，其他区域多以全球产品为主）。"
      }
    ]
  },
  "863": {
    "id": "863",
    "label": "鸟类调查",
    "title": "补充研究条件",
    "scope": "鸟类调查",
    "q": "我在做不同样地放牧压力与鸟类记录比较，想区分鸟少还是当天难观测，需要近3–5年生长季、样地尺度的放牧强度、鸟类计数及配套风速天气和观测时长数据，覆盖研究区各样地，应该去哪里获取？",
    "time": "75.18s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 2 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 34,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "研究区",
        "options": [
          "中国北方温带草原/内蒙古",
          "青藏高原高寒草地",
          "欧洲（如英国/威尔士）",
          "北美"
        ],
        "multi": false,
        "prompt": "你的研究区大致在哪一类区域？（决定鸟类调查数据源和放牧强度产品）"
      },
      {
        "name": "现有数据",
        "options": [
          "已有逐次记录，缺放牧强度与气象",
          "有鸟类计数，但缺观测时长/天气",
          "还没有鸟类数据，需要一并找"
        ],
        "multi": false,
        "prompt": "你目前手上是否已有样地尺度的逐次鸟类调查原始记录？"
      }
    ]
  },
  "890": {
    "id": "890",
    "label": "河水硝酸盐",
    "title": "补充研究条件",
    "scope": "河水硝酸盐",
    "q": "我在合并两批河水硝酸盐记录，需要找齐能证明样品口径一致的采样元数据，包括过滤状态、采样深度、采样时刻、保存记录和分析方法定义；这些信息去哪些河流水质监测数据库或开放平台获取，最好覆盖同一流域和重叠年份？",
    "time": "10.55s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 3 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 35,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "流域区域",
        "options": [
          "长江流域",
          "黄河流域",
          "中国其他流域",
          "中国以外/全球河流"
        ],
        "multi": false,
        "prompt": "这两批河水硝酸盐记录所在的流域/区域是哪里？"
      },
      {
        "name": "重叠年份",
        "options": [
          "2020–2025 近五年",
          "2010–2019",
          "2000 年前后长期序列",
          "跨十年/不确定"
        ],
        "multi": false,
        "prompt": "两批数据重叠或需要对齐的年份范围大致是？"
      },
      {
        "name": "平台范围",
        "options": [
          "中国国内官方监测平台",
          "国际开放数据库",
          "科研数据仓库/文献配套",
          "第三方整合平台"
        ],
        "multi": false,
        "prompt": "平台范围上更偏向哪类数据源？"
      }
    ]
  },
  "910": {
    "id": "910",
    "label": "群落组装",
    "title": "补充研究条件",
    "scope": "群落组装",
    "q": "我在做两种生境群落组成差异分析，需要研究区调查期逐样方的物种多度矩阵、生境类型和采样区组/重复信息，最好带样方尺度环境变量；这些原始数据该去哪里获取？",
    "time": "28.73s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 3 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 36,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "目标类群",
        "options": [
          "维管植物/植被",
          "昆虫/节肢动物",
          "鸟类/脊椎动物",
          "土壤微生物/线虫"
        ],
        "multi": false,
        "prompt": "这次“两种生境群落组成差异”的研究对象是哪一类生物/群落？"
      },
      {
        "name": "研究区",
        "options": [
          "中国境内",
          "北美",
          "欧洲",
          "全球/不限"
        ],
        "multi": false,
        "prompt": "研究区大致在哪里？这决定能否直接复用区域尺度数据库。"
      },
      {
        "name": "数据基础",
        "options": [
          "已有样方数据，补环境变量",
          "完全没有，需现成数据",
          "两者都要"
        ],
        "multi": false,
        "prompt": "你手头是否已有自己的样方调查数据？这决定我是推荐“现成数据集”还是“环境变量补充源”。"
      }
    ]
  },
  "924": {
    "id": "924",
    "label": "历史土壤",
    "title": "补充研究条件",
    "scope": "历史土壤",
    "q": "我在做两地历史土壤pH对比，需要找覆盖这两个研究点、近几十年的土壤pH实测数据，最好带水浸提/盐浸提方法、固液比和有机质信息，应该去哪里获取？",
    "time": "19.45s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 3 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 37,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "研究点位置",
        "options": [
          "均在中国境内",
          "一个在中国、一个在境外",
          "均在境外",
          "暂不确定 / 多地备选"
        ],
        "multi": false,
        "prompt": "两个研究点大致位于哪里？具体地名或经纬度可以直接写在备注里，或选 Other 填写。"
      },
      {
        "name": "数据形态",
        "options": [
          "点位实测数据（推荐）",
          "网格产品",
          "两者结合"
        ],
        "multi": false,
        "prompt": "你更需要哪种形态的土壤 pH 数据？"
      },
      {
        "name": "对比设计",
        "options": [
          "同点不同年代重复采样",
          "两地各有不同年代数据即可",
          "需要连续时间序列"
        ],
        "multi": false,
        "prompt": "两地“历史对比”具体指哪种设计？"
      }
    ]
  },
  "953": {
    "id": "953",
    "label": "城市地表",
    "title": "补充研究条件",
    "scope": "城市地表",
    "q": "我在对比两座城市的地震危险性图，50年超越概率10%相同，想判断是否由同一类地震情景主导，需要两城市及周边的危险性解聚结果（按震级-距离-epsilon分箱）、区域地震目录和断层源模型，这些数据应该去哪里获取？",
    "time": "13.81s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 2 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 38,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "城市位置",
        "options": [
          "中国大陆",
          "美国",
          "欧洲/地中海",
          "跨区域或全球对比"
        ],
        "multi": false,
        "prompt": "这两座城市位于哪个国家/区域？这直接决定解聚结果、地震目录和断层源模型的具体来源。"
      },
      {
        "name": "模型来源",
        "options": [
          "国家官方区划图",
          "GEM / OpenQuake 模型",
          "自建 PSHA 模型",
          "不确定/商用产品"
        ],
        "multi": false,
        "prompt": "你手上这两张危险性图来自哪个模型/框架？（决定解聚要用同一套震源模型与逻辑树才能可比）"
      }
    ]
  },
  "993": {
    "id": "993",
    "label": "生态连通性",
    "title": "补充研究条件",
    "scope": "生态连通性",
    "q": "我在做耕地被生态连通性图误判高分的排查，想获取覆盖研究区的林地/耕地遥感分类、DEM坡度、道路与阻力面，以及连通性模型的分层权重和去图层结果，30米分辨率、近5—10年，应该去哪找？",
    "time": "14.71s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 2 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 39,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "研究区",
        "options": [
          "中国境内（省/市/流域）",
          "全球或跨国区域",
          "已有明确边界文件",
          "暂不确定，先给通用清单"
        ],
        "multi": false,
        "prompt": "研究区具体在哪里？这决定了 30 米分类产品、道路数据和站内数据能否覆盖。"
      },
      {
        "name": "连通性模型",
        "options": [
          "自建加权叠加模型",
          "Circuitscape / Omniscape",
          "Linkage Mapper / MSPA + Conefor",
          "某篇论文的现成模型"
        ],
        "multi": false,
        "prompt": "“连通性模型的分层权重和去图层结果”指哪套模型？这类结果通常不是公开数据集，而是模型输入/输出。"
      }
    ]
  },
  "1034": {
    "id": "1034",
    "label": "城市扩张",
    "title": "补充研究条件",
    "scope": "城市扩张",
    "q": "我在做城市扩张情景下未来水源涵养下降热点对扩张位置的敏感性研究，需要未来20年、30–100米分辨率的土地利用基线分类、同总建设用地需求的不同空间分配方案、水源涵养格网和局部不确定性数据，覆盖研究区全域，这些应该去哪里获取？",
    "time": "52.44s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 2 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 40,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "研究区",
        "options": [
          "中国全国/大陆",
          "某流域/省/城市群",
          "全球或其他国家"
        ],
        "multi": false,
        "prompt": "研究区具体范围是哪里？这决定我推荐 30 m 中国本地产品还是全球产品，也决定能否做站内空间检索。"
      },
      {
        "name": "水源涵养",
        "options": [
          "现成产品优先",
          "自行建模（InVEST/SCS-CN）",
          "两者都要"
        ],
        "multi": false,
        "prompt": "水源涵养格网你希望用哪种口径？"
      }
    ]
  },
  "1074": {
    "id": "1074",
    "label": "流域蒸散",
    "title": "补充研究条件",
    "scope": "流域蒸散",
    "q": "我在做两个流域蒸散产品对比研究，想弄清偏差来源，需要净辐射、土壤热通量、感热通量和潜热通量这几个分量数据，以及通量塔观测数据，时间上要逐日或逐小时，空间覆盖这两个流域，应该去哪里获取？",
    "time": "19.61s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 2 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 41,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "流域位置",
        "options": [
          "中国境内流域",
          "北美流域",
          "欧洲流域",
          "其他/跨国流域"
        ],
        "multi": false,
        "prompt": "这两个流域大致在哪个区域？（通量塔观测网络和流域尺度数据产品与区域强相关，确定后才能给出可用的站点与裁剪范围）"
      },
      {
        "name": "研究时段",
        "options": [
          "近 5–10 年",
          "2010 年前后至今",
          "2000–2015",
          "尚未确定/更早"
        ],
        "multi": false,
        "prompt": "研究时段大概是什么范围？（决定产品版本选择，如 FLUXNET2015 止于 2014 年、ERA5-Land 到近实时）"
      }
    ]
  },
  "1078": {
    "id": "1078",
    "label": "洪水流量",
    "title": "补充研究条件",
    "scope": "洪水流量",
    "q": "我在做洪水期流量序列的洪峰统计，水位站缺测段已被平滑补齐，想核对这段能不能用，需要获取该站原始水位/流量观测、缺测与补值标志、插值规则说明，以及邻站同期观测，应该去哪里找？",
    "time": "19.72s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 2 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 42,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "站点位置",
        "options": [
          "中国·长江流域",
          "中国·黄河流域",
          "中国·其他流域",
          "境外或全球数据集"
        ],
        "multi": false,
        "prompt": "该水位站位于哪个流域/国家？不同流域的原始观测与整编规则来源差别很大。"
      },
      {
        "name": "资料年限",
        "options": [
          "近10–20年",
          "1980–2000年",
          "1980年以前",
          "不确定/跨多年"
        ],
        "multi": false,
        "prompt": "需要核验的缺测段大致处于什么年代？这决定资料是否已电子化、是否在公开数据库覆盖范围内。"
      }
    ]
  },
  "1084": {
    "id": "1084",
    "label": "低水位",
    "title": "补充研究条件",
    "scope": "低水位",
    "q": "我在做流域流量模型的夏季基流评估，需要独立验证期同站配对的逐日径流和水位观测、基流分割序列、低水位水位-流量关系表，覆盖流域内水文站近10—20年，去哪获取？",
    "time": "17.24s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 2 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 43,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "流域位置",
        "options": [
          "中国境内流域",
          "美国流域",
          "欧洲流域",
          "跨国/其他区域"
        ],
        "multi": false,
        "prompt": "研究流域位于哪里？这决定水文站清单、水文年鉴卷册和空间检索范围。"
      },
      {
        "name": "交付深度",
        "options": [
          "具体站网+数据源+获取路径（推荐）",
          "只要数据源清单",
          "重点解决基流与低水位关系"
        ],
        "multi": false,
        "prompt": "你希望我交付到哪一步？"
      }
    ]
  },
  "1102": {
    "id": "1102",
    "label": "县域评分",
    "title": "补充研究条件",
    "scope": "县域评分",
    "q": "我在复核两个县生态综合评分。想查它们近5年绿化指标（植被覆盖、林地、绿地率等）的原始值、归一化口径和权重，以及县级边界和NDVI数据，应该去哪里获取？",
    "time": "22.19s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 3 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 44,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "县名与省份",
        "options": [
          "我在“其他”填写县名",
          "暂不提供，先给通用清单"
        ],
        "multi": false,
        "prompt": "要复核的两个县分别是哪里？（用于县级边界检索和站内数据空间查询）",
        "disclose": {
          "write": 0,
          "general": 1,
          "label": "填写两个县及省份"
        }
      },
      {
        "name": "权重口径",
        "options": [
          "有评估方案/报告原文",
          "只有指标体系，权重待定",
          "参照国家/行业标准",
          "不清楚，需要先梳理"
        ],
        "multi": false,
        "prompt": "这次评分的“归一化方法”和“指标权重”来自哪里？这决定它们能否被查到、还是只能向委托方索取。"
      },
      {
        "name": "指标来源",
        "options": [
          "官方统计数据",
          "遥感反演产品",
          "土地利用/林地调查",
          "都要，交叉核验"
        ],
        "multi": true,
        "prompt": "绿化指标希望优先采用哪类来源？（可多选，用于交叉核验）",
        "allIndex": 3
      }
    ]
  },
  "1105": {
    "id": "1105",
    "label": "港城认同",
    "title": "补充研究条件",
    "scope": "港城认同",
    "q": "我在做港城滨水认同变化归因于产业外迁的比较研究，想换一座港城检验；需要两城19—20世纪产业外迁时间、岸线产权、工人聚居分布的历史数据，应该去哪里获取？",
    "time": "32.01s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 3 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 45,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "研究对象",
        "options": [
          "上海",
          "广州",
          "天津",
          "武汉"
        ],
        "multi": false,
        "prompt": "你目前研究的第一座港城（已有“滨水认同—产业外迁”分析的那座）是哪座？这决定第二城怎么配对、去哪个档案馆。"
      },
      {
        "name": "对比取向",
        "options": [
          "中国另一通商口岸",
          "东亚港口城市",
          "欧美老港",
          "尚未确定"
        ],
        "multi": false,
        "prompt": "第二座对比港城你希望选在哪一类？不同类别对应的档案体系差别很大。"
      },
      {
        "name": "分析方式",
        "options": [
          "可地理配准的空间数据",
          "档案与统计原始记录",
          "两者都要"
        ],
        "multi": false,
        "prompt": "你主要需要哪种形态的数据？这决定推荐到“数据库/数据中心”还是“档案馆藏”层级。"
      }
    ]
  },
  "1159": {
    "id": "1159",
    "label": "教育数据",
    "title": "补充研究条件",
    "scope": "教育数据",
    "q": "我在做同一批教育数据在不同学区边界下关联强度变化的分析，需要研究区近5年学校点位、学生数或成绩、社区/街道尺度真实学区边界，这些数据应该去哪里获取？",
    "time": "11.19s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 2 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 46,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "研究区",
        "options": [
          "中国大陆某城市",
          "美国",
          "英国",
          "其他/多国"
        ],
        "multi": false,
        "prompt": "这批教育数据的研究区在哪个国家/城市？学区边界的真实可得性差异极大（中国多为教育部门内部划分，美国有官方边界库），直接决定去哪取数。"
      },
      {
        "name": "结果数据",
        "options": [
          "三类都需要检索",
          "已有成绩/学生数",
          "只有部分"
        ],
        "multi": false,
        "prompt": "学生数/成绩这类“教育结果”数据你是否已有？这决定我是重点找边界与点位，还是三类数据都要给来源。"
      }
    ]
  },
  "1166": {
    "id": "1166",
    "label": "点位分布",
    "title": "补充研究条件",
    "scope": "点位分布",
    "q": "我在做点事件空间分布研究，想判断研究区边缘数量变少是真实差异还是边界截断，需要研究区边界矢量、点事件经纬度坐标，以及周边缓冲区的道路/人口/POI等参照数据，近5—10年、点级或公里格网，应该去哪里获取？",
    "time": "14.33s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 2 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 47,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "事件类型",
        "options": [
          "犯罪/治安警情",
          "交通事故",
          "疾病/急救/公共卫生",
          "城市设施/商业POI"
        ],
        "multi": false,
        "prompt": "你要分析的“点事件”具体是哪一类？这直接决定点坐标数据能否公开获取、以及用哪套来源。"
      },
      {
        "name": "研究区",
        "options": [
          "中国地级市/区县",
          "中国省域/城市群",
          "全球/跨国"
        ],
        "multi": false,
        "prompt": "研究区大致是什么范围？边界矢量和缓冲区参照数据的来源会随之不同。"
      }
    ]
  },
  "1169": {
    "id": "1169",
    "label": "小时降雨",
    "title": "补充研究条件",
    "scope": "小时降雨",
    "q": "我在做逐小时降雨与日尺度地表湿度的配对研究，需要研究区近5年的逐小时降水观测和每日表层土壤湿度，站点或公里级分辨率，应该去哪里获取？",
    "time": "9.42s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 2 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 48,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "研究区",
        "options": [
          "中国",
          "美国",
          "欧洲",
          "全球/其他区域"
        ],
        "multi": false,
        "prompt": "你的研究区在哪里？这直接决定推荐的降水/土壤湿度产品（不同区域的主导观测网完全不同）。"
      },
      {
        "name": "配对方式",
        "options": [
          "同址站点配对",
          "公里级格点配对",
          "两者都要/待定"
        ],
        "multi": false,
        "prompt": "配对方式上你倾向哪种？这会影响数据源选择（同址站点配对 vs 格点产品配对）。"
      }
    ]
  },
  "1180": {
    "id": "1180",
    "label": "知情同意",
    "title": "补充研究条件",
    "scope": "知情同意",
    "q": "我在做跨境移民生活空间研究，想给访谈录音和地图资料分别设同意项；需要找知情同意模板、位置脱敏与空间概括的操作规范，以及能用于位置聚合的社区/普查小区边界数据，覆盖研究城市、分辨率到社区级，去哪获取？",
    "time": "14.52s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 2 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 49,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "研究城市",
        "options": [
          "中国大陆城市",
          "美国",
          "英国",
          "欧盟或其他国家"
        ],
        "multi": false,
        "prompt": "你的研究城市主要在哪些国家/地区？这直接决定社区/普查小区边界数据的来源，以及同意模板应参照的伦理法规。"
      },
      {
        "name": "同意规范",
        "options": [
          "机构伦理审查（IRB/伦理委员会）",
          "数据保护法（GDPR/PIPL）",
          "学科惯例（质性研究/地理隐私）",
          "通用可改写版"
        ],
        "multi": true,
        "prompt": "知情同意模板希望优先对齐哪套规范？（可多选）"
      }
    ]
  },
  "1188": {
    "id": "1188",
    "label": "社区口述",
    "title": "补充研究条件",
    "scope": "社区口述",
    "q": "我在做搬迁叙述中从街区到城市尺度转换的研究，需要搬迁前后可分层到住处、街区、城市的访谈转录或口述史档案，以及界定街区边界的行政/历史地图和迁移统计，应该去哪里获取？",
    "time": "20.94s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 2 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 50,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "研究区",
        "options": [
          "中国大陆城市（近20–30年）",
          "中国大陆（1950s–1990s）",
          "欧美城市",
          "港台或东南亚"
        ],
        "multi": false,
        "prompt": "你的研究区和时段大致是哪里？口述史与街区档案高度依赖具体城市，这会决定我推荐哪些档案馆与地图源。"
      },
      {
        "name": "搬迁类型",
        "options": [
          "旧城更新/拆迁安置",
          "保障房/公租房/城中村迁居",
          "工程或生态移民",
          "灾后重建或其他"
        ],
        "multi": false,
        "prompt": "搬迁的类型主要是什么？不同类型对应的统计口径与档案归属差别很大。"
      }
    ]
  },
  "1194": {
    "id": "1194",
    "label": "河岸变迁",
    "title": "补充研究条件",
    "scope": "河岸变迁",
    "q": "我在做上世纪河岸位置重建，需要找覆盖目标河段的历史航空照片，应该去哪些档案馆或数据平台获取？想先弄清楚影像比例尺、航带覆盖和飞行日期这些信息怎么查。",
    "time": "12.98s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 2 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 51,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "河段位置",
        "options": [
          "中国大陆",
          "美国",
          "欧洲",
          "其他/跨国"
        ],
        "multi": false,
        "prompt": "目标河段位于哪里？历史航拍的馆藏和检索平台高度依赖国别/地区，这决定了我该优先推荐哪些档案馆。"
      },
      {
        "name": "时间范围",
        "options": [
          "1900–1949",
          "1950–1979",
          "1980–2000",
          "跨多个时期"
        ],
        "multi": false,
        "prompt": "需要覆盖的时间范围大致是？（“上世纪”跨度很大，不同年代的航拍体系与可获取性差异明显）"
      }
    ]
  },
  "1195": {
    "id": "1195",
    "label": "河岸线",
    "title": "补充研究条件",
    "scope": "河岸线",
    "q": "我在做河岸岸坎变化与旧地形图比对，想分清错位是岸坎移动、对象定义不同还是定位偏差。需要研究河段近几十年的旧地形图、历史航片/卫星影像、稳定控制点和岸坎实测坐标，分辨率要能识别岸坎线，去哪获取？",
    "time": "14.79s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 2 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 52,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "河段区域",
        "options": [
          "中国大陆",
          "美国",
          "欧洲/其他国家",
          "跨国/尚未确定"
        ],
        "multi": false,
        "prompt": "研究河段位于哪个国家/区域？（决定旧地形图比例尺与开放档案、历史航片库、CORS/控制点基准）"
      },
      {
        "name": "最早年代",
        "options": [
          "1980年代及以前",
          "1990年代",
          "2000年以后",
          "不确定/混合"
        ],
        "multi": false,
        "prompt": "需要向前追溯到哪个年代？（决定用历史地形图/航片还是卫星影像为主）"
      }
    ]
  },
  "1203": {
    "id": "1203",
    "label": "道路演变",
    "title": "补充研究条件",
    "scope": "道路演变",
    "q": "我在做某河段近百年河道迁移，需要两期以上可配准的历史地形图或航片（1:1万—1:5万或米级）、稳定交叉路口和桥梁坐标、河谷内独立检查点参考数据，覆盖整段河谷，去哪获取？",
    "time": "13.91s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 2 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 53,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "研究区",
        "options": [
          "中国境内",
          "美国",
          "欧洲",
          "跨境/其他"
        ],
        "multi": false,
        "prompt": "这段河谷位于哪个国家/地区？（可配准历史地形图与航片的档案体系、比例尺和开放程度完全取决于此）"
      },
      {
        "name": "时段",
        "options": [
          "约1900s–1950s",
          "约1950s–1980s",
          "跨两期（历史图+现代）",
          "暂不确定"
        ],
        "multi": false,
        "prompt": "两期影像的时段大致落在哪里？（决定优先找地形图还是航片）"
      }
    ]
  },
  "1230": {
    "id": "1230",
    "label": "树荫调查",
    "title": "补充研究条件",
    "scope": "树荫调查",
    "q": "我在做城市街区树荫与步行行为关系研究，需要街区级树冠/绿荫覆盖、居民步行频次与时长、社区收入与年龄结构数据，覆盖不同收入年龄社区，近5—10年、分辨率到街区/社区，应该去哪里获取？",
    "time": "23.32s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 2 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 54,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "研究区域",
        "options": [
          "中国大陆城市",
          "美国城市",
          "欧洲城市",
          "多城市/全球对比"
        ],
        "multi": false,
        "prompt": "这项研究的城市/国家是哪里？不同地区可用的街区级树冠、步行行为和收入年龄数据差异很大。"
      },
      {
        "name": "步行数据",
        "options": [
          "只用现成开放/调查数据",
          "手机信令/APP轨迹（可申请）",
          "自采问卷+可穿戴/GPS",
          "尚未确定，帮我比较"
        ],
        "multi": false,
        "prompt": "步行频次与时长数据你打算怎么拿？这决定推荐的是“现成数据”还是“采集/授权路径”。"
      }
    ]
  },
  "1250": {
    "id": "1250",
    "label": "夜间服务业",
    "title": "补充研究条件",
    "scope": "夜间服务业",
    "q": "我在做夜间服务业沿轨道线集聚研究，想区分车站可达性和原有商圈。需要开通前后多年夜间商户POI或工商注册、站点位置与开通时间、商圈边界和客流，街道或格网尺度，去哪获取？",
    "time": "20.21s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 2 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 55,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "研究城市",
        "options": [
          "北京",
          "上海",
          "成都/西安等新一线",
          "多城市/全国样本"
        ],
        "multi": false,
        "prompt": "这项研究针对哪座城市（或哪条线路）？这直接决定站点客流、工商注册和商圈边界的可获取渠道（各城市地铁公司/大数据局开放程度差异很大）。"
      },
      {
        "name": "商户口径",
        "options": [
          "商业POI（高德/美团/大众点评）",
          "工商注册（企查查/天眼查/公示系统）",
          "两者结合"
        ],
        "multi": false,
        "prompt": "你更希望以哪类夜间商户数据为主口径？两者覆盖和可得性差别很大。"
      }
    ]
  },
  "1251": {
    "id": "1251",
    "label": "遗产名录",
    "title": "补充研究条件",
    "scope": "遗产名录",
    "q": "我在编遗产名录，要核对史料里的老驿站和现场异名遗址是否同一处。需要清末至民国的驿站名称、功能、年代，以及村级到米级的位置坐标、古地图和现代遥感底图，覆盖研究区及周边；这些资料去哪获取？",
    "time": "27.26s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 2 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 56,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "研究区",
        "options": [
          "华北/京津冀晋",
          "西北/陕甘宁新",
          "西南/川滇黔藏",
          "华东/华中"
        ],
        "multi": false,
        "prompt": "研究区大致在哪个区域？这决定我推荐的图幅、档案馆藏和坐标校正基准。"
      },
      {
        "name": "现有基础",
        "options": [
          "已有遗址坐标清单",
          "仅有遗址名称/所在村",
          "尚无线索，需史料先行"
        ],
        "multi": false,
        "prompt": "现场遗址目前掌握到什么程度？这决定成果是「坐标补全」还是「点—图匹配」。"
      }
    ]
  },
  "1255": {
    "id": "1255",
    "label": "游客导览",
    "title": "补充研究条件",
    "scope": "游客导览",
    "q": "我在做游客导览图与新闻街景照片的表述差异研究，想比较两者选择、突出和省略了哪些街道地物；需要同一城市近5–10年、街区尺度的导览图、新闻照片及来源受众制作目的信息，去哪获取？",
    "time": "14.19s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 3 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 57,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "城市范围",
        "options": [
          "中国大陆城市",
          "欧美城市",
          "港澳台/其他亚洲城市",
          "尚未确定，想要可复制的选城标准"
        ],
        "multi": false,
        "prompt": "研究对象是哪个城市/地区？这直接决定能拿到哪些导览图和新闻图片库。"
      },
      {
        "name": "照片类型",
        "options": [
          "新闻媒体刊发的街景新闻照片",
          "街景采集影像（街景车/众包全景）",
          "两者都要，作为不同对照组",
          "还不确定"
        ],
        "multi": false,
        "prompt": "“新闻街景照片”具体指哪一类？两者的获取与元数据完全不同。"
      },
      {
        "name": "研究规模",
        "options": [
          "小样本质性编码",
          "中等规模内容分析",
          "大规模计算视觉",
          "混合方法"
        ],
        "multi": false,
        "prompt": "研究规模更偏向哪种？影响推荐“可批量下载+机读元数据”还是“小样本人工编码”。"
      }
    ]
  },
  "1275": {
    "id": "1275",
    "label": "森林生物量",
    "title": "补充研究条件",
    "scope": "森林生物量",
    "q": "我在做混交林地上生物量估算，想用异速生长方程把胸径和树高换成生物量，需要获取覆盖本区域主要树种的方程参数、拟合样本的胸径范围和适用条件，应该去哪里找？",
    "time": "33.15s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 3 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 58,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "研究区域",
        "options": [
          "中国东北温带林区",
          "中国南方亚热带林区",
          "中国西南山区",
          "中国以外区域"
        ],
        "multi": false,
        "prompt": "你的研究区域具体在哪里（决定可用树种与区域化方程）？"
      },
      {
        "name": "林分类型",
        "options": [
          "针阔混交林",
          "常绿阔叶混交林",
          "人工混交林",
          "尚未确定/多种类型"
        ],
        "multi": false,
        "prompt": "混交林的主要树种或林分类型是什么？"
      },
      {
        "name": "方程自变量",
        "options": [
          "胸径 D + 树高 H",
          "仅胸径 D",
          "D + H + 木材密度",
          "材积/BEF 转换"
        ],
        "multi": false,
        "prompt": "你计划用哪些自变量来估产（决定方程形式）？"
      }
    ]
  },
  "1325": {
    "id": "1325",
    "label": "湿地群落",
    "title": "补充研究条件",
    "scope": "湿地群落",
    "q": "我在做湿地物种共现研究，想从几十个物种对里筛出更常共现的关联，需要样点尺度的物种出现/丰度、样点丰富度和湿地类型分层数据，近5–10年覆盖研究区全部样点，这些去哪获取？",
    "time": "36.06s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 2 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 59,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "研究区",
        "options": [
          "中国全国/跨省",
          "中国某一湿地或流域",
          "中国以外区域",
          "全球/多区域对比"
        ],
        "multi": false,
        "prompt": "你的研究区大致在哪一级？这直接决定能覆盖“全部样点”的数据源（全球库 vs 国家调查 vs 保护区尺度）。"
      },
      {
        "name": "目标类群",
        "options": [
          "湿地植物/植被",
          "水鸟",
          "鱼类/底栖无脊椎动物",
          "两栖/兽类等多类群"
        ],
        "multi": false,
        "prompt": "共现分析的目标物种类群是哪些？（不同类群的数据源与采样口径差别很大）"
      }
    ]
  },
  "1331": {
    "id": "1331",
    "label": "海湾鱼苗",
    "title": "补充研究条件",
    "scope": "海湾鱼苗",
    "q": "我在做两个海湾鱼苗互补的评估，需要幼鱼丰度、耳石微化学、遗传标记和产卵期数据，覆盖两湾的产卵场与育幼场，最好有近5年逐月或按潮周期的调查，这些应该去哪里获取？",
    "time": "21.87s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 2 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 60,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "海湾位置",
        "options": [
          "中国近海海湾",
          "北美海湾",
          "欧洲/澳洲海湾",
          "尚未确定"
        ],
        "multi": false,
        "prompt": "这两个海湾具体是哪两个、位于哪个海域？这直接决定能定位到哪些区域监测计划、数据中心和文献。"
      },
      {
        "name": "数据形态",
        "options": [
          "原始调查数据",
          "文献汇总指标",
          "两者都要"
        ],
        "multi": false,
        "prompt": "你更希望拿到哪种形态的数据？"
      }
    ]
  },
  "1350": {
    "id": "1350",
    "label": "渔获体长",
    "title": "补充研究条件",
    "scope": "渔获体长",
    "q": "我在做渔获体长频率估算捕捞死亡率的研究，想检验结果对自然死亡率假设有多敏感，需要目标海域近10–20年体长频率、生长参数、自然死亡率先验和网具选择性数据，该去哪里获取？",
    "time": "13.16s",
    "answer": "补充以下条件后，可把选择写入问题草稿。",
    "note": "",
    "period": "待补充",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "等待补充 2 项研究条件"
    ],
    "type": "clarify",
    "rows": [],
    "geo": null,
    "rank": 61,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "fields": [
      {
        "name": "目标海域",
        "options": [
          "中国近海（黄海/东海/南海）",
          "西北太平洋（日韩俄等）",
          "地中海 / 黑海",
          "东北大西洋 / 北海"
        ],
        "multi": false,
        "prompt": "你的“目标海域”具体指哪里？这决定了体长频率与选择性数据的可得来源（不同海区的监测体系和开放程度差异很大）。"
      },
      {
        "name": "研究对象",
        "options": [
          "单一经济鱼种（单种资源评估）",
          "多鱼种群落/混合渔获",
          "小型中上层鱼类",
          "底层/近底层鱼类"
        ],
        "multi": false,
        "prompt": "研究对象是单一鱼种还是多鱼种？这会影响生长参数与自然死亡率先验的取法（单种用 FishBase/文献值，群落需按种分别赋先验）。"
      }
    ]
  },
  "900": {
    "id": "900",
    "label": "标记覆盖",
    "title": "已收到部分正文",
    "scope": "标记覆盖",
    "q": "我在评估一个已发表的标记基因检测方法对某分类群覆盖结论是否可靠，想找参考数据库版本与覆盖范围、靶群及近缘类群的序列验证数据，应该去哪里获取这些公开数据？",
    "time": "600.1s",
    "answer": "",
    "note": "",
    "period": "已收到部分正文",
    "family": "oneearth_scinet",
    "steps": [
      "原问已保留",
      "已收到部分正文"
    ],
    "type": "interrupt",
    "rows": [],
    "geo": null,
    "rank": 62,
    "body": "<h2>先明确评估标准</h2>\n<p>你要判断的是“某方法对某分类群的覆盖结论”是否可靠。这个结论通常包含两层，必须分开看：</p>\n<ul>\n<li><strong>数据库层面的覆盖（in silico coverage）</strong>：该版本参考库里，目标类群有多少种/株/型菌株的对应标记序列可用、是否能被引物/探针完全匹配；</li>\n<li><strong>方法层面的检出（empirical detection）</strong>：真实样本、近缘种、mock 群落中是否真的能扩增/检出且不交叉。</li>\n</ul>\n<p>多数论文只报告第一层，而且常按“序列条数”而非“分类单元数”统计，这会系统性高估覆盖。评估时至少要拿到：<strong>数据库名称+版本号+发布日期、按种/型菌株统计的覆盖、模式材料是否纳入、近缘类群的错配位点</strong>。下面按“去哪拿”给出入口。</p>\n<hr/>\n<h2>一、参考数据库：按标记基因选库</h2>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>标记 / 对象</th>\n<th>数据库（当前版本，2026-12-10 核验）</th>\n<th>覆盖与用途</th>\n<th>公开入口</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>16S/23S rRNA（细菌、古菌）</td>\n<td><strong>SILVA</strong>：SSU <strong>144</strong>（2026-08-14）、LSU <strong>138.2</strong>（2024-07-11）</td>\n<td>SSU Parc 约 1544 万条、Ref NR99 约 90.6 万条；LSU Parc 约 131 万条。分类体系全、适合引物覆盖扫描</td>\n<td>https://www.arb-silva.de/</td>\n</tr>\n<tr>\n<td>16S rRNA / 基因组（细菌、古菌）</td>\n<td><strong>GTDB</strong>：Release <strong>11-RS232</strong>（2026-04-15）</td>\n<td>以基因组为基础、含模式基因组，适合做物种级覆盖与近缘比较</td>\n<td>https://gtdb.ecogenomic.org/</td>\n</tr>\n<tr>\n<td>16S/23S/ITS/28S/18S（模式材料）</td>\n<td><strong>NCBI RefSeq Targeted Loci</strong></td>\n<td>16S/23S（古菌、细菌）；ITS、28S、18S（真菌），大量来自 type material，是“模式菌株覆盖”的金标准</td>\n<td>https://www.ncbi.nlm.nih.gov/refseq/targetedloci/</td>\n</tr>\n<tr>\n<td>16S rRNA</td>\n<td><strong>RDP</strong>、<strong>EzBioCloud</strong>、<strong>Greengenes2</strong></td>\n<td>RDP 偏经典</td>\n<td></td>\n</tr>\n</tbody>\n</table></div>\n",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "stop": "回答在数据库对照表中截断。保留已收到的部分，缺失行与后续结论待补。",
    "partial": true
  },
  "1358": {
    "id": "1358",
    "label": "岩石圈厚度",
    "title": "读取超时",
    "scope": "岩石圈厚度",
    "q": "请找青藏高原岩石圈厚度的数据产品。项目主页、方法论文、软件仓库、教学讲义，如果不能下载或请求到厚度数据，请放到排除列表并写原因。论文里若有明确数据链接，沿链接再核一次，并说明它是论文附件还是独立数据集。",
    "time": "603.5s",
    "answer": "",
    "note": "",
    "period": "读取超时",
    "family": "expert",
    "steps": [
      "原问已保留",
      "读取超时"
    ],
    "type": "interrupt",
    "rows": [],
    "geo": null,
    "rank": 63,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "stop": "本次未收到回答正文。",
    "partial": false
  },
  "1371": {
    "id": "1371",
    "label": "文件与分块",
    "title": "读取超时",
    "scope": "文件与分块",
    "q": "某个全球模型页面上有 GeoTIFF、NetCDF、ASCII 和按区域分块的压缩包，还有一个 Download 按钮。请说明这些是同一数据的不同格式，还是各自只有一部分，并给出能代表整份数据的入口。按钮如果只是跳转，请写真实落点。",
    "time": "601.26s",
    "answer": "",
    "note": "",
    "period": "读取超时",
    "family": "expert",
    "steps": [
      "原问已保留",
      "读取超时"
    ],
    "type": "interrupt",
    "rows": [],
    "geo": null,
    "rank": 64,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "stop": "没有返回完整的文件清单。",
    "partial": false
  },
  "1378": {
    "id": "1378",
    "label": "环状地貌",
    "title": "任务失败",
    "scope": "环状地貌",
    "q": "我在毛里塔尼亚阿德拉尔高原发现一个直径约40 km、具有明显同心环状结构的特殊地貌（Richat Structure，又称撒哈拉之眼）。我想研究其形成机制及深部地质背景。请帮我检索该区域的卫星遥感影像、DEM、地质图、岩石地球化学、年代学、重力和磁异常等数据，并查找相关科学论文及其他学科的观测证据。重点分析该结构的形成是否与陨石撞击、岩浆侵入、地层隆升及后期侵蚀有关，不同假设分别有哪些支持或反对证据？请提供相关数据集及公开获取渠道。下面是相关图片。",
    "time": "275.92s",
    "answer": "",
    "note": "",
    "period": "任务失败",
    "family": "expert",
    "steps": [
      "原问已保留",
      "任务失败"
    ],
    "type": "interrupt",
    "rows": [],
    "geo": null,
    "rank": 65,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "stop": "记录提示未收到图片。逐题状态为失败，汇总表为 OK，按逐题状态显示。",
    "partial": false
  },
  "1399": {
    "id": "1399",
    "label": "重力产品",
    "title": "仅收到进展",
    "scope": "重力产品",
    "q": "请帮我检索2002年至今CSR、JPL和GSFC发布的GRACE及GRACE-FO Mascon产品，比较不同机构产品的版本、时间覆盖、空间分辨率、时间序列缺口、数据格式和官方下载入口，并提供对应的数据产品主页。",
    "time": "616.45s",
    "answer": "",
    "note": "",
    "period": "仅收到进展",
    "family": "expert",
    "steps": [
      "原问已保留",
      "仅收到进展"
    ],
    "type": "interrupt",
    "rows": [],
    "geo": null,
    "rank": 66,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "stop": "收到准备检索的提示后读取超时，尚无产品比较结果。",
    "partial": false
  },
  "1404": {
    "id": "1404",
    "label": "地震数据追踪",
    "title": "任务失败",
    "scope": "地震数据追踪",
    "q": "我读到 Long et al. (2023) 发表在 Frontiers in Earth Science 上的论文《Seismogenic structures and spatiotemporal seismicity patterns of the 2022 Ms6.0 Maerkang earthquake sequence, Sichuan, China》（DOI: 10.3389/feart.2022.1049911）。请帮我追踪该研究实际使用的全部地震学数据，包括原始地震波形、台站信息、地震震相到时、余震精定位目录、局部一维速度模型、震源机制解及破裂方向反演结果。请进一步检索论文的补充材料、相关公开数据仓库和数据提供机构，查明这些数据的实际存储位置、获取方式和公开状态。特别区分可以直接下载的原始数据、可以从论文表格或补充材料中提取的处理结果、需要联系作者申请的数据，以及仅以图片形式展示而没有提供独立数据文件的结果。请提供真实有效的数据获取入口及相关说明。",
    "time": "87.72s",
    "answer": "",
    "note": "",
    "period": "任务失败",
    "family": "expert",
    "steps": [
      "原问已保留",
      "任务失败"
    ],
    "type": "interrupt",
    "rows": [],
    "geo": null,
    "rank": 67,
    "body": "",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "",
    "stop": "仅收到准备检索的提示，未返回可核查的数据清单。",
    "partial": false
  },
  "4": {
    "id": "4",
    "label": "东亚臭氧",
    "title": "混合坐标",
    "scope": "东亚",
    "q": "研究东亚夏季风影响下对流层臭氧的垂直分布和季节变化，需要地面臭氧观测、臭氧探空、卫星和化学再分析数据，都去哪里获取？",
    "time": "159.62s",
    "answer": "按地面、探空与卫星观测分开核对。站点级分析还要拿到站表。",
    "note": "12 个位置中 10 个为零点，另有 1 个位置与目标区的关系待核。只预览下表中中国地面资料的参考点。",
    "period": "评测记录",
    "family": "assertion_lib",
    "steps": [
      "核对研究条件",
      "混合坐标"
    ],
    "type": "records",
    "rows": [
      {
        "name": "中国地面臭氧",
        "role": "地面站",
        "kind": "资料",
        "spec": "逐时 · 2014—2022",
        "status": "站表待核",
        "access": "站表待核",
        "detail": "12 个位置中 10 个为零点，另有 1 个位置与目标区的关系待核。只预览下表中中国地面资料的参考点。",
        "source": "东亚臭氧 · 地面站",
        "line": 32,
        "quote": "| [Hourly surface ozone observations across China](?action=position-card&name=Hourly%20surface%20ozone%20observations%20across%20China&DOI=doi:10.5281/zenodo.10911197&area=mainland%20China%20(%3E1500%20monitoring%20sites)&lat=31.112927&lon=104.136592) | 中国约 1500 余个站点，2014–2022，逐时，单位 μg/m³；站点信息含经纬度、海拔 | Zenodo；原始业务数据见中国环境监测总站空气质监平台 |",
        "url": "",
        "point": [
          104.136592,
          31.112927
        ],
        "anchor": "r5",
        "spatial": {
          "body": "earth",
          "geometry": "reference",
          "source": 32
        },
        "identity": "4/32/中国地面臭氧",
        "displayQuote": "| Hourly surface ozone observations across China | 中国约 1500 余个站点，2014–2022，逐时，单位 μg/m³；站点信息含经纬度、海拔 | Zenodo；原始业务数据见中国环境监测总站空气质监平台 |"
      },
      {
        "name": "SHADOZ V06",
        "role": "臭氧探空",
        "kind": "资料",
        "spec": "热带和副热带",
        "status": "位置待核",
        "access": "位置待核",
        "detail": "12 个位置中 10 个为零点，另有 1 个位置与目标区的关系待核。只预览下表中中国地面资料的参考点。",
        "source": "东亚臭氧 · 臭氧探空",
        "line": 51,
        "quote": "| [SHADOZ V06](?action=position-card&name=Southern%20Hemisphere%20ADditional%20OZonesondes%20(SHADOZ)%20Version%2006%20(V06)%20Station%20Data&DOI=doi:10.57721/shadoz-v06&area=Tropics%20and%20subtropics&lat=-2&lon=4) | 热带/副热带探空站，适合研究季风区低纬入流与深对流输送；也常用于卫星验证 | NASA GSFC / SHADOZ |",
        "url": "",
        "point": null,
        "anchor": "r8",
        "identity": "4/51/SHADOZ V06",
        "displayQuote": "| SHADOZ V06 | 热带/副热带探空站，适合研究季风区低纬入流与深对流输送；也常用于卫星验证 | NASA GSFC / SHADOZ |",
        "inText": true
      }
    ],
    "geo": {
      "lon": 104.136592,
      "lat": 31.112927,
      "zoom": 3.8,
      "caption": "仅 1 个参考点 · 未核验站网覆盖"
    },
    "rank": 68,
    "body": "<h2>结论先说</h2>\n<p>这个课题需要的数据可分为五类：<strong>地面臭氧、臭氧探空、卫星臭氧、化学再分析、季风环流气象场</strong>。建议采用“<strong>臭氧探空和卫星提供垂直结构主力数据、地面观测提供近地面数据并用于验证、化学再分析提供完整四维场、ERA5 提供环流条件</strong>”的组合，避免只依赖单一来源。</p>\n<p>最小可用组合如下：</p>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>类别</th>\n<th>首选产品</th>\n<th>在方案中的角色</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>地面臭氧</td>\n<td>中国 CNEMC 逐时臭氧、TOAR 全球地面臭氧库</td>\n<td>近地面季节变化、陆面/海洋差异、验证基准</td>\n</tr>\n<tr>\n<td>臭氧探空</td>\n<td>WOUDC 臭氧探空网（东亚站）、SHADOZ</td>\n<td>垂直廓线真值、对流层/平流层交换识别</td>\n</tr>\n<tr>\n<td>卫星</td>\n<td>OMI/MLS 对流层柱臭氧、AIRS 廓线、MLS 廓线、OMI/OMPS 柱总量</td>\n<td>大范围水平分布与季节演变</td>\n</tr>\n<tr>\n<td>化学再分析</td>\n<td>CAMS EAC4、TCR-2、MERRA-2</td>\n<td>四维臭氧场、收支与输送诊断</td>\n</tr>\n<tr>\n<td>环流场</td>\n<td>ERA5、MERRA-2 气象场</td>\n<td>季风指数、风场/位涡/对流层顶诊断</td>\n</tr>\n</tbody>\n</table></div>\n<hr/>\n<h2>一、地面臭氧观测</h2>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-1\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>数据集</th>\n<th>覆盖与分辨率</th>\n<th>获取入口</th>\n</tr>\n</thead>\n<tbody>\n<tr class=\"r5-record\" data-i=\"0\" id=\"ref-0\">\n<td>Hourly surface ozone observations across China@@ROW0@@</td>\n<td>中国约 1500 余个站点，2014–2022，逐时，单位 μg/m³；站点信息含经纬度、海拔</td>\n<td>Zenodo；原始业务数据见中国环境监测总站空气质监平台</td>\n</tr>\n<tr>\n<td>TOAR-Surface Ozone Database</td>\n<td>全球站点逐时观测及统计/趋势产品，含中国、日本、韩国等东亚网络，站级与网格产品</td>\n<td>PANGAEA；TOAR 数据门户</td>\n</tr>\n</tbody>\n</table></div>\n<p>使用要点：</p>\n<ul>\n<li>研究<strong>东亚夏季风季节循环</strong>，CNEMC 2014–2022 可直接给出中国区域 4—9 月逐时/日/月变化，站数足够做区域平均与海陆对比；但时间长度约 9 年，做长期趋势需并用 TOAR 的长序列站点。</li>\n<li>单位统一：CNEMC 为 μg/m³，国际产品常用 ppbv，转换约按 1 ppbv O₃ ≈ 1.96 μg/m³（25 ℃、1 atm）。</li>\n<li>地面站代表性问题突出：城市站受 NOx 滴定影响，郊区/高山站更适合表征区域背景；建议按站点类型和海拔分层统计。</li>\n<li>若要补日本、韩国、台湾地区数据，TOAR 是较省事的汇总入口；也可分别查 EANET、AirKorea、台湾地区环保署。</li>\n</ul>\n<p>来源与依据</p>\n<hr/>\n<h2>二、臭氧探空</h2>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-2\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>数据集</th>\n<th>覆盖与特点</th>\n<th>获取入口</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>WOUDC Ozonesonde</td>\n<td>全球臭氧探空站，ECC 等传感器，垂直分辨率约 100–150 m，通常每周一次；东亚可用的站包括北京、香港京士柏、那霸、筑波、浦项等</td>\n<td>WOUDC Data Explorer</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"1\" id=\"ref-1\">\n<td><button aria-label=\"预览 SHADOZ V06\" class=\"rc-inline r6-title\" data-i=\"1\" data-r=\"inline:1\" type=\"button\">SHADOZ V06</button>@@ROW1@@</td>\n<td>热带/副热带探空站，适合研究季风区低纬入流与深对流输送；也常用于卫星验证</td>\n<td>NASA GSFC / SHADOZ</td>\n</tr>\n</tbody>\n</table></div>\n<p>使用要点：</p>\n<ul>\n<li><strong>垂直分布研究的核心证据链是探空</strong>：东亚夏季风期间低层清洁海洋气团入侵、边界层抬升、对流层中上层臭氧次峰等，都需要廓线判断。</li>\n<li>东亚站点空间稀疏且发射频次有限（多为每周一次），不能单独做区域格点场；应与卫星、再分析交叉使用。</li>\n<li>研究夏季风影响时，浦项（36.0°N, 129.2°E）、香港京士柏（22.3°N, 114.2°E）、那霸（26.2°N, 127.6°E）分别代表中纬、副热带南缘和副热带海洋，是较有价值的对比站。</li>\n<li>注意探空数据版本与归一化处理（ECC 总臭氧订正、降水/泵效订正），不同版本会引入系统性差异。</li>\n</ul>\n<p>来源与依据</p>\n<hr/>\n<h2>三、卫星臭氧</h2>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-3\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>数据集</th>\n<th>产品性质与分辨率</th>\n<th>用途</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>OMI/MLS Monthly Tropospheric Column Ozone V2.0</td>\n<td>月平均对流层柱臭氧，1°×1.25°，60°S–60°N，2004-10 至 2024-12，DOI:10.5067/JGL6VRWFIKZH</td>\n<td><strong>对流层臭氧季节循环和年际变化的首选卫星产品</strong></td>\n</tr>\n<tr>\n<td>AIRS/Aqua L3 daily ozone profiles</td>\n<td>1°×1°，逐日，24 个等压面（1000–0.1 hPa），红外探测臭氧/温度廓线</td>\n<td>对流层中上层臭氧垂直结构、季节演变</td>\n</tr>\n<tr>\n<td>MLS/Aura L2 O3 mixing ratio</td>\n<td>临边探测，约 2.5–4 km 垂直分辨率，10–75 km，沿轨约 165 km</td>\n<td>上对流层/下平流层（UTLS）臭氧、平流层入侵识别</td>\n</tr>\n<tr>\n<td>OMI/Aura total column</td>\n<td>柱总量，13×24 km，逐日近午后过境</td>\n<td>柱总量约束、与 MLS 组合反演对流层柱</td>\n</tr>\n<tr>\n<td>OMPS-NPP total column</td>\n<td>柱总量，50×50 km</td>\n<td>OMI 之后的记录延续、长期一致性</td>\n</tr>\n</tbody>\n</table></div>\n<p>使用要点：</p>\n<ul>\n<li><strong>垂直敏感性差异必须说明</strong>：OMI/OMPS/TROPOMI 为紫外-可见临边/天底探测，对低层对流层臭氧敏感性弱；AIRS/IASI 为热红外，廓线在近地面易受地表发射率和云影响；MLS 在 UTLS 较好、近地面差。因此“卫星垂直分布”应理解为多种探测能力互补，不能当作统一真值。</li>\n<li>OMI/MLS 为残余法产品（OMI 柱总量减 MLS 平流层柱），对流层柱臭氧误差约 7% 量级，月平均精度更优；适合季节循环，不适合逐日边界层过程。</li>\n<li>做东亚区域平均时，建议先按卫星过境时间、云量、行异常（OMI row anomaly）筛选，再与探空做时空匹配。</li>\n</ul>\n<p>来源与依据</p>\n<hr/>\n<h2>四、化学再分析</h2>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-4\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>数据集</th>\n<th>覆盖与分辨率</th>\n<th>方案角色</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>CAMS EAC4</td>\n<td>0.75°×0.75°，3 小时，2003 年至今，60 个混合层（顶层 0.1 hPa），含 O₃、CO、NO₂、PV</td>\n<td><strong>四维化学场主产品</strong>，适合垂直结构、季节循环与输送诊断</td>\n</tr>\n<tr>\n<td>TCR-2 Chemical Reanalysis</td>\n<td>1.1°，2 小时，2005–2018，同化 OMI、SCIAMACHY、GOME-2、TES、MLS、MOPITT</td>\n<td>独立化学再分析，用于交叉验证与不确定性评估</td>\n</tr>\n<tr>\n<td>MERRA-2 ozone tendencies</td>\n<td>0.5°×0.625°，3 小时，42 层（地面–0.1 hPa），臭氧倾向分解</td>\n<td><strong>臭氧收支诊断</strong>：动力、化学、同化项分离</td>\n</tr>\n<tr>\n<td>MERRA-2 整包（海纳数据入口）</td>\n<td>NASA GMAO 再分析，含气象与臭氧同化产品</td>\n<td>气象场与臭氧场配套使用</td>\n</tr>\n</tbody>\n</table></div>\n<p>使用要点：</p>\n<ul>\n<li><strong>CAMS EAC4 与 TCR-2 不是同源产品</strong>：前者为 ECMWF 4D-Var 化学再分析，后者为 NASA 卫星约束的 EnKF 化学再分析，二者可互为独立验证；但都与部分卫星观测同源，不能视为完全独立。</li>\n<li>TCR-2 时间止于 2018，若研究期延伸到近年，主用 CAMS EAC4，TCR-2 用于重叠期一致性检验。</li>\n<li>MERRA-2 的臭氧倾向产品适合回答“夏季风环流异常通过动力输送还是化学生成影响臭氧”这类机制问题；但倾向项与模式化学方案绑定，解释时需谨慎。</li>\n<li>再分析在近地面臭氧普遍存在偏差（冬季负偏差、暖季正偏差的报道较多），务必用 CNEMC/TOAR 和探空做本地评估后再使用。</li>\n</ul>\n<p>来源与依据</p>\n<hr/>\n<h2>五、季风环流与气象场</h2>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-5\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>数据集</th>\n<th>覆盖与分辨率</th>\n<th>用途</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>ERA5 hourly single levels</td>\n<td>0.25°×0.25°，逐时，1940 年至今；含风、温度、位势高度、湿度、边界层高度、降水等</td>\n<td>季风指数、风场/水汽输送、对流层顶与动力诊断</td>\n</tr>\n<tr>\n<td>ERA5 pressure-level / potential-vorticity 产品</td>\n<td>多层等压面与 PV 面</td>\n<td>垂直环流、副高、急流、平流层-对流层交换</td>\n</tr>\n<tr>\n<td>MERRA-2 气象场</td>\n<td>0.5°×0.625°，3 小时，42 层</td>\n<td>与 MERRA-2 臭氧倾向配套的收支诊断</td>\n</tr>\n</tbody>\n</table></div>\n<p>使用要点：</p>\n<ul>\n<li>东亚夏季风指数建议明确口径，例如 850 hPa 纬向风切变型、海陆气压差型或降水型；不同指数给出的季风强弱年可能不同，结论需做敏感性检验。</li>\n<li>研究“季风影响臭氧垂直分布”时，重点提取：850/500 hPa 风场与垂直速度、副热带高压位置、对流层顶气压/位涡、边界层高度、降水与云量。</li>\n<li>气象场与化学再分析尽量统一时段和网格；CAMS EAC4 自带气象场，若用 ERA5 驱动诊断，需说明二者差异。</li>\n</ul>\n<p>来源与依据</p>\n<hr/>\n<h2>六、落地建议</h2>\n<ol>\n<li><strong>先定口径</strong>：研究域建议设为 100–140°E、20–45°N；研究期至少覆盖 2014–2022（地面站与卫星重叠），机制分析可用 2005–2018（TCR-2）和 2003 至今（CAMS）。</li>\n<li><strong>获取顺序</strong>：先下载 CNEMC/TOAR 地面资料与 WOUDC 探空，建立观测基准；再取 OMI/MLS、AIRS、MLS 卫星产品；随后取 CAMS EAC4、TCR-2、MERRA-2；最后配 ERA5。</li>\n<li><strong>统一处理</strong>：时间统一到 UTC 或北京时；臭氧单位统一为 ppbv 或 μg/m³；垂直坐标统一到气压层；对流层顶定义统一（WMO 2 K/km 或 PV=2 PVU）；卫星与探空匹配时应用 averaging kernel。</li>\n<li><strong>质量控制</strong>：探空做归一化与异常廓线剔除；卫星剔除云污染和 OMI row anomaly；地面站剔除滴定影响显著的城区站或单独分层；再分析先用探空/地面做偏差订正。</li>\n<li><strong>主要风险</strong>：东亚臭氧探空站稀疏、发射频次低；卫星近地面垂直敏感性不足；化学再分析近地面偏差与同源依赖；各产品时间覆盖不一致。建议在论文中明确“观测约束的垂直结构”和“再分析完整场”是两类证据，不混为一谈。</li>\n</ol>\n<p>如果需要，我可以进一步按“数据下载清单 + 变量名 + 时间/空间裁剪参数 + 预处理脚本”的形式，把这套方案落成可执行的数据准备流程。</p>\n",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "12 个位置中 10 个为零点，另有 1 个位置与目标区的关系待核。只预览下表中中国地面资料的参考点。",
    "loc": [
      2,
      10,
      0
    ],
    "countTables": 6,
    "spaceInfo": "10 个零点待核，另 1 处未确认"
  },
  "14": {
    "id": "14",
    "label": "巴尔滕自然度",
    "title": "同源与零点",
    "scope": "土耳其 · 巴尔滕",
    "q": "评估土耳其巴尔滕省陆地生态系统的“自然度”等级，需要土地利用、人口、道路和植被数据，在哪里获取？",
    "time": "162.21s",
    "answer": "先核对土地覆盖、人口和道路的版次，再做区域裁剪。",
    "note": "8 个定位标记均为零点。下面的资料仍可核对，暂不自动定位。",
    "period": "评测记录",
    "family": "assertion_lib",
    "steps": [
      "核对研究条件",
      "同源与零点"
    ],
    "type": "records",
    "rows": [
      {
        "name": "WorldCover",
        "role": "土地覆盖",
        "kind": "资料",
        "spec": "10 m · 2021",
        "status": "位置待核",
        "access": "位置待核",
        "detail": "8 个定位标记均为零点。下面的资料仍可核对，暂不自动定位。",
        "source": "巴尔滕自然度 · 土地覆盖",
        "line": 26,
        "quote": "| 土地利用/覆盖 | [ESA WorldCover 10 m 2021 v200](?action=open-data-detail&id=5892) | CORINE Land Cover 2018（欧洲官方，覆盖土耳其） | 自然/半自然类占比、人工化（hemeroby）分级 |",
        "url": "",
        "point": null,
        "anchor": "r0",
        "identity": "14/26/WorldCover",
        "displayQuote": "| 土地利用/覆盖 | ESA WorldCover 10 m 2021 v200 | CORINE Land Cover 2018（欧洲官方，覆盖土耳其） | 自然/半自然类占比、人工化（hemeroby）分级 |",
        "inText": true
      },
      {
        "name": "GPWv4",
        "role": "人口",
        "kind": "资料",
        "spec": "30″ · 2020",
        "status": "位置待核",
        "access": "位置待核",
        "detail": "8 个定位标记均为零点。下面的资料仍可核对，暂不自动定位。",
        "source": "巴尔滕自然度 · 人口",
        "line": 27,
        "quote": "| 人口 | [GPWv4 30″ 人口密度 2020](?action=open-data-detail&id=124)、[GPWv4 Rev11](?action=open-data-detail&id=5905) | [GHS-POP R2023A](?action=open-data-detail&id=5894)、[LandScan Mosaic 90 m](?action=open-data-detail&id=5884)、TÜİK 官方统计 | 人口密度/建成区压力的空间代理 |",
        "url": "",
        "point": null,
        "anchor": "r1",
        "identity": "14/27/GPWv4",
        "displayQuote": "| 人口 | GPWv4 30″ 人口密度 2020 、 GPWv4 Rev11 | GHS-POP R2023A 、 LandScan Mosaic 90 m 、TÜİK 官方统计 | 人口密度/建成区压力的空间代理 |",
        "inText": true
      },
      {
        "name": "OSM Turkey",
        "role": "路网",
        "kind": "资料",
        "spec": "矢量",
        "status": "位置待核",
        "access": "位置待核",
        "detail": "8 个定位标记均为零点。下面的资料仍可核对，暂不自动定位。",
        "source": "巴尔滕自然度 · 路网",
        "line": 28,
        "quote": "| 道路 | [OpenStreetMap Turkey 提取](?action=open-data-detail&id=5902) | [GRIP v4 全球路网](?action=open-data-detail&id=5908) | 路网密度、距路距离、道路效应缓冲区 |",
        "url": "",
        "point": null,
        "anchor": "r2",
        "identity": "14/28/OSM Turkey",
        "displayQuote": "| 道路 | OpenStreetMap Turkey 提取 | GRIP v4 全球路网 | 路网密度、距路距离、道路效应缓冲区 |"
      }
    ],
    "geo": null,
    "rank": 69,
    "body": "<h2>一、对齐问题与总体判断</h2>\n<p>研究目标：评估土耳其巴尔滕省（Bartın，西黑海地区，约 2 390 km²；2023 年人口约 20.7 万、密度约 87 人/km²，TÜİK）陆地生态系统的“自然度”等级。</p>\n<p>关键判断：<strong>“自然度”不存在单一现成数据集，必须由四类输入派生</strong>——土地利用/覆盖决定“是何种地表、人工化程度”，人口与道路刻画“人类压力强度与可达性”，植被刻画“实际生态状况”，最好再叠加“潜在自然植被/人类足迹”作为参照与验证。现有数据可完整支撑<strong>省级到 100 m 网格</strong>的自然度分级；但<strong>村级/单体建筑尺度、道路线性细节、历史逐期植被</strong>只能部分回答。</p>\n<p>获取策略：巴尔滕省面积小、无专门省级产品，实际路径是<strong>下载全球/欧洲产品后按省界裁剪</strong>。我用巴尔滕粗略范围做过站内空间相交检索，返回的多是地震/构造类条目而非本任务四类图层，说明站内目录对该省没有现成的四类专题，需走“全球产品裁剪 + 官方统计校准”。</p>\n<hr/>\n<h2>二、数据方案总览</h2>\n<button aria-label=\"在画布展开表格 1\" class=\"rc-link r6-expand\" data-r=\"raw:0\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>类别</th>\n<th>首选（P0，可直接支撑）</th>\n<th>补充/替代（P1）</th>\n<th>方案角色</th>\n</tr>\n</thead>\n<tbody>\n<tr class=\"r5-record\" data-i=\"0\" id=\"ref-0\">\n<td>土地利用/覆盖@@ROW0@@</td>\n<td>ESA <button aria-label=\"预览 WorldCover\" class=\"rc-inline r6-title\" data-i=\"0\" data-r=\"inline:0\" type=\"button\">WorldCover</button> 10 m 2021 v200</td>\n<td>CORINE Land Cover 2018（欧洲官方，覆盖土耳其）</td>\n<td>自然/半自然类占比、人工化（hemeroby）分级</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"1\" id=\"ref-1\">\n<td>人口@@ROW1@@</td>\n<td><button aria-label=\"预览 GPWv4\" class=\"rc-inline r6-title\" data-i=\"1\" data-r=\"inline:1\" type=\"button\">GPWv4</button> 30″ 人口密度 2020、GPWv4 Rev11</td>\n<td>GHS-POP R2023A、LandScan Mosaic 90 m、TÜİK 官方统计</td>\n<td>人口密度/建成区压力的空间代理</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"2\" id=\"ref-2\">\n<td>道路@@ROW2@@</td>\n<td>OpenStreetMap Turkey 提取</td>\n<td>GRIP v4 全球路网</td>\n<td>路网密度、距路距离、道路效应缓冲区</td>\n</tr>\n<tr>\n<td>植被</td>\n<td>MODIS NDVI/EVI（MOD13A1，500 m，16 天合成）</td>\n<td>NOAA CDR NDVI v4、GIMMS LAI4g</td>\n<td>现状长势、物候、结构状况</td>\n</tr>\n<tr>\n<td>自然度参照/综合</td>\n<td>LWP-3 2009 Human Footprint</td>\n<td>Global HFP 1993 &amp; 2009、ISLSCP II 潜在自然植被</td>\n<td>独立验证、潜在植被偏差、变化对比</td>\n</tr>\n</tbody>\n</table></div>\n<p><strong>最小可用组合</strong>：WorldCover 10 m（土地覆盖）+ GPWv4/GHS-POP（人口）+ OSM（道路）+ MODIS NDVI（植被）+ 巴尔滕省界。</p>\n<hr/>\n<h2>三、分项数据来源与用法</h2>\n<h3>1. 土地利用 / 土地覆盖</h3>\n<ul>\n<li><strong>ESA WorldCover 10 m 2021 v200</strong>：站内入口。全球 10 m、11 类（UN-FAO LCCS 对齐），基于 Sentinel-1/2；2020/2021 版入口。<strong>用途</strong>：把 11 类归并为“人工—农业—管理—半自然—自然—原始”自然度等级，计算自然/半自然面积占比。10 m 能较好刻画巴尔滕的森林—农田—居民点镶嵌。</li>\n<li><strong>CORINE Land Cover 2018（CLC）</strong>：欧洲官方产品，覆盖土耳其（EEA39），44 类、最小制图单元 25 ha、最小线状宽度 100 m，矢量/100 m 栅格，可从 Copernicus 免费下载（https://land.copernicus.eu/pan-european/corine-land-cover ）。<strong>用途</strong>：与 WorldCover 交叉核对类别语义，提供 1990–2018 变化序列，适合省级自然度的时间对比。</li>\n<li><strong>注意</strong>：Urban Atlas 仅覆盖人口 &gt;5 万的 Functional Urban Area，巴尔滕不属于该类 FUA，<strong>不要指望 Urban Atlas</strong>；CORINE 的 25 ha 阈值会漏掉小片农田、林间空地与窄路，局部自然度需用 10 m 产品补足。</li>\n</ul>\n<p>来源与依据</p>\n<h3>2. 人口</h3>\n<ul>\n<li><strong>GPWv4（30″，约 1 km）</strong>：2020 人口密度入口、GPWv4 Rev11 入口。基于约 1 350 万行政单元比例分配，2000/2005/2010/2015/2020 五期。<strong>用途</strong>：省域人类压力背景、人口密度分级。</li>\n<li><strong>GHS-POP R2023A（100 m，1975–2030）</strong>：入口。由 GPWv4.11 人口按 GHSL 建成区体量降尺度，含 2025/2030 预测。<strong>用途</strong>：与 10 m 土地覆盖配准的最佳人口图层。</li>\n<li><strong>LandScan Mosaic（90 m）</strong>：入口。ORNL 高分辨率人口建模，带不确定性。<strong>用途</strong>：与 GHS-POP 交叉验证。</li>\n<li><strong>TÜİK 官方统计</strong>（https://data.tuik.gov.tr ）：省级/区级人口普查与 ADNKS，2023 年巴尔滕 207 238 人。<strong>用途</strong>：校准格点人口总量、避免模型产品系统性偏差。</li>\n<li><strong>注意</strong>：GPWv4/GHS-POP 都是“统计+模型”的降尺度结果，不是实测；巴尔滕北部山区人口稀疏，模型易低估/高估，务必用 TÜİK 行政单元总量做约束。</li>\n</ul>\n<p>来源与依据</p>\n<h3>3. 道路</h3>\n<ul>\n<li><strong>OpenStreetMap Turkey 提取</strong>：站内入口；官方每日更新提取见 Geofabrik（https://download.geofabrik.de/europe/turkey.html ，含 <code>.osm.pbf</code> 与 <code>.shp.zip</code>）。<strong>用途</strong>：提取 <code>highway=*</code> 分级路网，计算路网密度、距最近道路距离、道路效应缓冲区（主干道建议 500–1000 m，次要道路 100–250 m）。</li>\n<li><strong>GRIP v4（Global Roads Inventory Project）</strong>：入口。整合约 60 个数据源（含 OSM）、222 国、5′ 路网密度栅格。<strong>用途</strong>：与 OSM 交叉核对完整性，提供统一口径的密度层。</li>\n<li><strong>注意</strong>：OSM 在土耳其乡村的覆盖完整度不均，林区小路可能缺失；GRIP 更完整但时效偏旧、线位较粗。建议<strong>以 OSM 为主、GRIP 补漏</strong>，并把“距路距离”作为连续变量而非仅密度。</li>\n</ul>\n<p>来源与依据</p>\n<h3>4. 植被</h3>\n<ul>\n<li><strong>MODIS NDVI/EVI（MOD13A1，500 m，16 天合成；MOD13Q1 为 250 m）</strong>：全球、2000 年至今。<strong>用途</strong>：生长季最大值/均值、年际趋势，表征实际植被长势与扰动恢复。</li>\n<li><strong>NOAA CDR NDVI v4</strong>：AVHRR，0.05° 全球逐日，1981 年至今。<strong>用途</strong>：长时序背景与 MODIS 之前的趋势。</li>\n<li><strong>GIMMS LAI4g（1/12°，1982–2020）</strong>：叶面积指数，可与 NDVI 互补刻画冠层结构（站内断言库条目 id 12495）。</li>\n<li><strong>ISLSCP II Potential Natural Vegetation Cover</strong>：0.5° 全球潜在自然植被。<strong>用途</strong>：自然度的“潜在植被”参照——实际土地覆盖与 PNV 的偏差可作为偏离自然的程度。</li>\n<li><strong>注意</strong>：黑海湿润区云雪多，务必用生长季合成、质量波段（QA）与多年中值；PNV 仅 0.5°，在巴尔滕尺度偏粗，建议以“地带性森林类型”为参照、用本地植被图或 WorldCover 森林类校正。</li>\n</ul>\n<p>来源与依据</p>\n<h3>5. 自然度综合参照（强烈建议）</h3>\n<ul>\n<li><strong>LWP-3 2009 Human Footprint</strong>：1 km，8 类人类压力（建成环境、人口、电力、耕地、牧场、道路、铁路、航运）合成。可直接作为“人类压力/自然度”的独立验证层。</li>\n<li><strong>Global terrestrial Human Footprint maps 1993 &amp; 2009</strong>：两期 1 km HFP，可评估自然度的变化方向。</li>\n<li>用法：把你自建的自然度指数与 HFP 做秩相关/分层一致性检验；若差异集中在林区道路或小农地，回查 OSM/CORINE 的漏画。</li>\n</ul>\n<p>来源与依据</p>\n<hr/>\n<h2>四、边界、质量与获取障碍</h2>\n<ul>\n<li><strong>省界</strong>：不要用矩形框。巴尔滕省界建议取 GADM 4.1（Turkey level-1）或 OSM <code>admin_level=4</code> 关系；裁剪前统一到 <strong>EPSG:32636（UTM 36N）</strong> 或 ETRS89-LAEA（EPSG:3035）。</li>\n<li><strong>分辨率不一致</strong>：CORINE 25 ha/100 m、WorldCover 10 m、人口 100 m–1 km、NDVI 250–500 m。建议统一到 <strong>100 m 分析网格</strong>再叠置；1 km 适合省/区汇总，10 m 仅用于局部验证。</li>\n<li><strong>类别语义</strong>：CORINE、WorldCover、各国植被图类别不一一对应，需先建立<strong>自然度/hemeroby 映射表</strong>（如：人工表面=0，耕地=1，人工林/牧场=2，次生林/灌丛=3，天然林=4，原始/湿地=5），再统计。</li>\n<li><strong>获取限制</strong>：站内数据集走平台入口；CORINE 免费但需 Copernicus 账号/条款；OSM 为 ODbL，需署名与共享；TÜİK 部分表需在官网按省/区导出。</li>\n<li><strong>待核验</strong>：BARtın 是否在 CORINE 2018 的土耳其无缝覆盖内（覆盖面广，但需确认省域无空洞）；OSM 林区道路完整度；GHS-POP 2020 与 TÜİK 2023 人口口径差异。</li>\n</ul>\n<hr/>\n<h2>五、落地建议（获取—处理—验收）</h2>\n<ol>\n<li><strong>先定边界与网格</strong>：省界 → EPSG:32636 → 100 m 网格。规模估算：2 390 km² 在 100 m 网格约 <strong>23.9 万格</strong>，1 km 约 <strong>2 390 格</strong>，10 m 约 <strong>2 390 万格</strong>（10 m 全量较重，建议分块或仅验证用）。</li>\n<li><strong>获取顺序</strong>：WorldCover/CORINE → GPWv4/GHS-POP → OSM/GRIP → MODIS/NOAA NDVI → ISLSCP PNV/HFP。</li>\n<li><strong>统一口径</strong>：土地覆盖统一重分类；人口用 TÜİK 总量约束；道路统一分级与缓冲区；植被用生长季合成并去云雪。</li>\n<li><strong>自然度计算</strong>：<code>自然度 = f(自然/半自然类占比, 人口密度, 路网密度/距路距离, NDVI 与 PNV 偏差)</code>；可用加权叠加、主成分或与 HFP 回归标定权重。</li>\n<li><strong>验收</strong>：与 LWP-3 HFP 做一致性检验（如 Spearman ρ）；对差异 &gt;1 级的网格抽样高分影像复核；做 100 m vs 1 km 的尺度敏感性分析。</li>\n<li><strong>输出</strong>：省域自然度分级图 + 各区（Merkez、Amasra、Kurucaşile、Ulus 等）统计表 + 不确定性说明。</li>\n</ol>\n<p>如果需要，我可以下一步：① 用真实省界生成 100 m 网格并给出四类图层的裁剪/重采样脚本；② 设计具体的自然度分级规则与权重方案；③ 把上述站内数据集逐一下载/导出为可用文件清单。</p>\n",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "8 个定位标记均为零点。下面的资料仍可核对，暂不自动定位。",
    "loc": [
      0,
      8,
      0
    ],
    "countTables": 1,
    "spaceInfo": "8 个零点待核，未自动定位"
  },
  "93": {
    "id": "93",
    "label": "火星光谱",
    "title": "行星参考系",
    "scope": "火星",
    "q": "研究火星大气水汽和CO丰度的气候平均，需要2006-2012年约3个火星年、空间分辨率约200 m（部分20 m）、可见-近红外高光谱影像立方体，去哪里下载？",
    "time": "110.22s",
    "answer": "MRO CRISM 影像的位置属于火星。",
    "note": "保留原坐标和处理级别，地球视图不显示火星位置。",
    "period": "评测记录",
    "family": "assertion_lib",
    "steps": [
      "核对研究条件",
      "行星参考系"
    ],
    "type": "records",
    "rows": [
      {
        "name": "CRISM",
        "role": "光谱观测",
        "kind": "资料",
        "spec": "0.362–3.920 μm",
        "status": "火星参考系",
        "access": "火星参考系",
        "detail": "保留原坐标和处理级别，地球视图不显示火星位置。",
        "source": "火星光谱 · 光谱观测",
        "line": 25,
        "quote": "可见–近红外高光谱立方体  ·  ✅  ·  0.362–3.920 μm，544 通道，6.55 nm 采样",
        "url": "",
        "point": null,
        "anchor": "r1",
        "identity": "93/25/CRISM"
      }
    ],
    "geo": null,
    "rank": 70,
    "body": "<h2>结论先说</h2>\n<p>这条需求几乎<strong>唯一对应 MRO 上的 CRISM（Compact Reconnaissance Imaging Spectrometer for Mars）</strong>：可见–近红外、0.36–3.92 μm、544 通道；高分辨率目标观测 FRT 约 18 m（常被约写作 ~20 m）、HRL/HRS 约 36 m，全球测绘模式 MSP/HSP 约 200 m——\"200 m 为主、部分 20 m\"正是它的两种工作模式。CRISM 于 2006 年秋随 MRO 进入科学观测，2006–2012 恰好覆盖 MY28–MY31 约 3 个火星年，时间、光谱、分辨率三项全部命中。</p>\n<p>下面按\"<strong>原始高光谱立方体（自己做反演）</strong>\"和\"<strong>已反演的大气丰度产品（直接做气候平均）</strong>\"两条路线给出下载入口。</p>\n<hr/>\n<h2>一、总体判断与关键取舍</h2>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>需求</th>\n<th>匹配情况</th>\n<th>说明</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>2006–2012，约 3 个火星年</td>\n<td>✅</td>\n<td>CRISM 科学观测自 2006-10（MY28 Ls≈112°）起，至 2012 覆盖到 MY31</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"0\" id=\"ref-0\">\n<td>可见–近红外高光谱立方体@@ROW0@@</td>\n<td>✅</td>\n<td>0.362–3.920 μm，544 通道，6.55 nm 采样</td>\n</tr>\n<tr>\n<td>~200 m</td>\n<td>✅</td>\n<td>测绘模式 MSP/HSP：10× 合并，200 m/像素，72（或更多）通道</td>\n</tr>\n<tr>\n<td>部分 ~20 m</td>\n<td>✅</td>\n<td>目标模式 FRT：18 m/像素，544 通道；HRL/HRS：36 m/像素</td>\n</tr>\n<tr>\n<td>水汽 / CO 柱丰度</td>\n<td>✅</td>\n<td>近红外 H₂O、CO 吸收带可反演柱丰度；CRISM 团队已产出多篇气候平均产品</td>\n</tr>\n</tbody>\n</table></div>\n<p><strong>最重要的一个坑</strong>：如果你要<strong>自己做大气反演</strong>，必须从 <strong>TRDR（辐射/ I/F 定标立方体）</strong> 出发，而不是从 TER/MTRDR 出发——后两者已把大气气体吸收\"校正掉\"了，是给地表矿物学用的。做大气丰度要用未去大气的 S、L 两个探测器的 TRDR，再配 DDR 几何产品。</p>\n<hr/>\n<h2>二、核心数据：CRISM 高光谱立方体（P0）</h2>\n<h3>1. 目标观测定标立方体（~18 m / 36 m，544 通道）——做高分辨率反演的首选</h3>\n<p><strong>MRO CRISM TARGETED REDUCED DATA RECORD V1.0</strong></p>\n<ul>\n<li>发布：NASA PDS / JHU-APL，2006 年起持续归档；PDS 页面：<code>https://pds.nasa.gov/ds-view/pds/viewDataset.jsp?dsid=MRO-M-CRISM-3-RDR-TARGETED-V1.0</code></li>\n<li>内容：FRT/HRL/HRS 目标观测的辐射亮度或 I/F 立方体，S 探测器（0.36–1.05 μm）与 L 探测器（1.0–3.92 μm）分开存放。</li>\n<li>用途：大气 H₂O、CO 柱丰度反演的<strong>原始输入</strong>；单景约 10 km×10 km。</li>\n<li>注意：需同时下载 <strong>DDR</strong>（几何/观测条件：经纬度、入射角、发射角、相位角）才能做几何与大气校正。</li>\n</ul>\n<h3>2. 全球测绘立方体（~200 m，72+ 通道）——做气候平均的空间骨架</h3>\n<p><strong>MRO CRISM MULTISPECTRAL REDUCED DATA RECORD V1.0</strong></p>\n<ul>\n<li>PDS 页面：<code>https://pds.nasa.gov/ds-view/pds/viewDataset.jsp?dsid=MRO-M-CRISM-5-RDR-MULTISPECTRAL-V1.0</code></li>\n<li>内容：MSP 测绘条带，200 m/像素（早期也有 100 m 的 MSW），约 72 个精选波段；2010 年起部分区域有 HSP 高光谱测绘条带。</li>\n<li>用途：全球/季节覆盖的上下文与气候平均；但通道少，反演精度与成熟度不如目标模式，建议作为覆盖补充而非唯一依据。</li>\n</ul>\n<h3>3. 已做大气/光度校正的产品（做地表对比、或快速查看用，<strong>不要用于大气反演</strong>）</h3>\n<ul>\n<li><strong>MRO CRISM MAP-PROJECTED TARGETED REDUCED DATA RECORD V1.0（MTRDR）</strong>：18 m/像素、地图投影、已去大气气体吸收，最适合地表矿物分析。</li>\n<li><strong>MRO CRISM TARGETED EMPIRICAL RECORD V1.0（TER）</strong>：与 MTRDR 基本同源、传感器空间，已做几何/光度/大气与仪器校正。</li>\n</ul>\n<p>来源与依据</p>\n<hr/>\n<h2>三、更省事：CRISM 大气反演产品（P0，直接用于水汽/CO 气候平均）</h2>\n<p>如果你的目标是\"<strong>得到气候平均</strong>\"而不是\"研发反演算法\"，应优先用 CRISM 团队已发表、已归档的反演结果，可省去辐射传输建模与大量质控。</p>\n<h3>1. PDS Atmospheres Node 的 CRISM 大气反演 Bundle（最对口）</h3>\n<ul>\n<li><strong>Atmospheric Retrievals for Mars Integrated from MRO-CRISM Bundle</strong>（Khayat, 2024），NASA PDS，DOI：<code>10.17189/76ha-be75</code></li>\n<li>入口页：<code>https://atmos.nmsu.edu/data_and_services/atmospheres_data/MARS/crism_07082024.html</code></li>\n<li>该 bundle 汇总了从 CRISM 光谱提取的已发表大气结果，包括：\n<ul>\n<li><strong>Smith et al. (2009)</strong>：CRISM 水汽与 CO 观测（JGR 114, E00D03）</li>\n<li><strong>Smith et al. (2018)</strong>：CO 与水汽气候平均 + GEM-Mars GCM 对比（Icarus 301, 117–131）——给出全球 CO 混合比约 800 ppm、强季节变化、水汽年际变化小（MY28 全球沙尘暴后异常干燥）</li>\n<li><strong>Khayat et al. (2019, 2020)</strong>：北极槽区水汽反演</li>\n<li><strong>Clancy et al.</strong>：1.27 μm O₂ 日辉与水汽廓线</li>\n</ul>\n</li>\n</ul>\n<p>这是\"<strong>2006–2012、水汽+CO 气候平均</strong>\"最直接的成品数据源。</p>\n<h3>2. 已发表气候产品的补充数据表（Mendeley）</h3>\n<ul>\n<li><strong>CRISM observations of the North polar troughs on Mars</strong>：北极极冠槽区 H₂O 柱丰度表；其反演像素为 320 m（由 HRL 8×8 平均，原生高光谱约 20 m/像素），与你\"部分 20 m\"的口径直接对应。</li>\n<li><strong>The climatology of water ice aerosols in the Martian atmosphere as retrieved by MRO/CRISM</strong>：MY28 Ls=112°（2006-09-27）至 MY33 Ls=213°（2016-08-30）五个火星年的水冰气溶胶光学厚度气候表，可作为同期气溶胶约束/交叉验证。</li>\n</ul>\n<p>来源与依据</p>\n<p>来源与依据</p>\n<hr/>\n<h2>四、具体去哪儿下载（按操作顺序）</h2>\n<ol>\n<li>\n<p><strong>PDS Geosciences Node 的 CRISM 主页</strong>（总入口、文档与产品说明）\n<code>https://pds-geosciences.wustl.edu/missions/mro/crism.htm</code>\n可下 TRDR v3（PDS4）、TER、MTRDR、DDR、LDR。</p>\n</li>\n<li>\n<p><strong>Mars Orbital Data Explorer（ODE）</strong>（最推荐的检索/购物车式下载）\n<code>https://ode.rsl.wustl.edu/mars/</code>\n选择 Instrument = CRISM、Product = TRDR / MTRDR / MSP，时间设为 <strong>2006-10-01 至 2012-12-31</strong>，按经纬度框选或按季节/区域筛选，加入 cart 批量下载；单景详情页也可直接下 <code>.IMG + .LBL</code>。</p>\n</li>\n<li>\n<p><strong>PDS Atmospheres Node 的 CRISM 页</strong>（直接拿大气反演成品）\n<code>https://atmos.nmsu.edu/data_and_services/atmospheres_data/MARS/crism_07082024.html</code>\nBundle DOI：<code>10.17189/76ha-be75</code>。</p>\n</li>\n<li>\n<p><strong>CRISM 官网 / CRISM Map</strong>（浏览、快速查看、挑选目标）\n<code>http://crism.jhuapl.edu/</code>；<code>https://crism-map.jhuapl.edu/</code></p>\n</li>\n<li>\n<p><strong>处理工具</strong></p>\n<ul>\n<li><strong>JCAT</strong>（Java，免费，无需 ENVI）：<code>http://crism.jhuapl.edu/JCAT/</code></li>\n<li><strong>CAT</strong>（CRISM Analysis Toolkit，需 ENVI+IDL）：PDS CRISM 页可下</li>\n<li>Python/IDL 亦可直接读 PDS4 立方体。</li>\n</ul>\n</li>\n</ol>\n<hr/>\n<h2>五、口径、体量与风险提醒</h2>\n<ul>\n<li><strong>时间口径</strong>：2006–2012 = MY28–MY31 约 3.2 个火星年；CRISM 科学观测始于 2006 年 10 月，2006 年之前无数据。</li>\n<li><strong>分辨率口径</strong>：~200 m = MSP/HSP 测绘；~20 m = FRT（18 m）或 HRL/HRS（36 m）。不要把 MTRDR 的 18 m 当成全球覆盖——目标模式只覆盖火星表面很小比例。</li>\n<li><strong>必须用 S+L 两个立方体</strong>：H₂O 关键吸收在 ~1.4 μm 与 ~2.6 μm，CO 在 ~2.3 μm，CO₂ 参考带用于定标；只用 VNIR（S）不够。</li>\n<li><strong>观测几何筛选</strong>：做柱丰度要用**天底（nadir）**观测；CRISM 还有 limb/EPF 观测，混入会引入偏差。</li>\n<li><strong>沙尘暴污染</strong>：MY28 全球沙尘暴（2007）与 MY29 区域沙尘暴会显著改变反演结果，做年际气候平均时应单独标记或剔除。</li>\n<li><strong>数据体量</strong>：单景 FRT 的 S+L 立方体约 10² MB 量级；2006–2012 全球目标观测上万景，全量可达 TB 级。若只做区域/季节气候平均，建议先用 ODE 按空间框 + Ls/时间窗口裁剪，再批量下载。</li>\n<li><strong>版本</strong>：优先用最新 TRDR v3 / PDS4；旧版本定标有差异，跨版本混用需统一。</li>\n<li><strong>仪器状态</strong>：CRISM 的 L 探测器制冷机 2018-02 失效后停止新观测，但你所需的 2006–2012 不受影响。</li>\n</ul>\n<hr/>\n<h2>六、落地建议</h2>\n<ul>\n<li><strong>若目标是\"尽快得到水汽/CO 气候平均\"</strong>：先下 PDS Atmospheres 的 CRISM bundle（DOI <code>10.17189/76ha-be75</code>）+ 上述 Mendeley 数据表，直接用已发表反演做季节–纬度合成；再选少量 FRT 原始立方体做独立复核。</li>\n<li><strong>若目标是\"自建反演、统一算法\"</strong>：以 TRDR（S+L）+ DDR 为输入，按 nadir 几何与 Ls 分箱；200 m 测绘条带用于扩展覆盖，18–36 m 目标观测用于高分辨率个例与验证。</li>\n<li><strong>建议的最小可用组合</strong>：TRDR 目标立方体（高分辨率反演/验证）+ MSP 200 m 条带（覆盖骨架）+ PDS Atmos bundle（气候平均基准）+ 水冰气候表（气溶胶约束）。</li>\n</ul>\n<p>需要的话，我可以进一步帮你把 2006–2012 的 CRISM 观测按火星年/Ls/纬度做成检索清单，或给出一个从 ODE 批量下载并做 H₂O/CO 柱丰度反演的流程框架。</p>\n",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "保留原坐标和处理级别，地球视图不显示火星位置。",
    "loc": [
      3,
      0,
      2
    ],
    "countTables": 1,
    "spaceInfo": "火星参考系，保留原坐标"
  },
  "152": {
    "id": "152",
    "label": "月球南极",
    "title": "月面地形",
    "scope": "月球南极",
    "q": "我在做月球南极88°S–90°S的光照/辐照度模拟，想获取5米分辨率月面DEM、定标后的窄角相机影像和月球历表，用来计算2026年6–12月每4小时的光照分布，应该去哪里下载？",
    "time": "158.58s",
    "answer": "月面 DEM 的覆盖要结合月球极区投影核对。",
    "note": "坐标属于月面，不投到地球。",
    "period": "评测记录",
    "family": "assertion_lib",
    "steps": [
      "核对研究条件",
      "月面地形"
    ],
    "type": "records",
    "rows": [
      {
        "name": "LOLA LDEM",
        "role": "月面 DEM",
        "kind": "资料",
        "spec": "5 m",
        "status": "月面参考系",
        "access": "月面参考系",
        "detail": "坐标属于月面，不投到地球。",
        "source": "月球南极 · 月面 DEM",
        "line": 29,
        "quote": "5 m DEM（88–90°S 全覆盖）  ·  LOLA LDEM_875S_5M（PDS GDR）  ·  5 m，87.5°S–90°S  ·  PDS Geosciences / ODE  ·  基础底图",
        "url": "",
        "point": null,
        "anchor": "r0",
        "identity": "152/29/LOLA LDEM",
        "inText": true
      },
      {
        "name": "PGDA Mosaic",
        "role": "误差核查",
        "kind": "资料",
        "spec": "5 m",
        "status": "月面参考系",
        "access": "月面参考系",
        "detail": "坐标属于月面，不投到地球。",
        "source": "月球南极 · 误差核查",
        "line": 30,
        "quote": "5 m DEM（去伪影、带误差图）  ·  PGDA South Pole LOLA 5 m Mosaic（product 81）  ·  5 m，87°S–90°S  ·  pgda.gsfc.nasa.gov/products/81  ·  推荐主用",
        "url": "",
        "point": null,
        "anchor": "r1",
        "identity": "152/30/PGDA Mosaic"
      }
    ],
    "geo": null,
    "rank": 71,
    "body": "<h2>0. 对齐问题与总体判断</h2>\n<p>你要做的是：在 <strong>88°S–90°S</strong> 范围内，用 <strong>5 m DEM + 定标后的 LROC NAC 影像 + 月球星历</strong>，按 <strong>2026‑06 至 2026‑12、每 4 小时</strong>（约 1284 个时刻）计算光照/辐照度分布。</p>\n<p>三类数据<strong>全部公开、无需申请</strong>，主入口是 NASA PDS、NASA/GSFC PGDA 和 JPL NAIF。最需要提前想清楚的两点是：</p>\n<ol>\n<li><strong>“5 m DEM”是格网尺寸，不等于 5 m 有效分辨率</strong>。极区 LOLA 5 m 产品约 90% 像元是插值出来的，直接拿它算地平线会把假地形当成真地形。</li>\n<li><strong>NAC 影像不是 2026 年的时间序列</strong>，而是 2009 年至今不同光照时刻的快照。它在你的流程里主要提供“地形精化 + 反照率/纹理 + 几何控制”，真正驱动 2026 年阴影的是 <strong>DEM + 星历</strong>。</li>\n</ol>\n<p>另外，海纳站内库没有检索到月球极区的 DEM/NAC/星历产品（空间范围检索只命中一个月球南极危险图 shp，见文末），所以下面全部是公开科学档案源。</p>\n<hr/>\n<h2>1. 三类数据的首选入口</h2>\n<button aria-label=\"在画布展开表格 1\" class=\"rc-link r6-expand\" data-r=\"raw:0\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>需求</th>\n<th>首选产品</th>\n<th>分辨率 / 覆盖</th>\n<th>下载入口</th>\n<th>方案角色</th>\n</tr>\n</thead>\n<tbody>\n<tr class=\"r5-record\" data-i=\"0\" id=\"ref-0\">\n<td>5 m DEM（88–90°S 全覆盖）@@ROW0@@</td>\n<td><strong><button aria-label=\"预览 LOLA LDEM\" class=\"rc-inline r6-title\" data-i=\"0\" data-r=\"inline:0\" type=\"button\">LOLA LDEM</button>_875S_5M</strong>（PDS GDR）</td>\n<td>5 m，87.5°S–90°S</td>\n<td>PDS Geosciences / ODE</td>\n<td>基础底图</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"1\" id=\"ref-1\">\n<td>5 m DEM（去伪影、带误差图）@@ROW1@@</td>\n<td><strong>PGDA South Pole LOLA 5 m Mosaic</strong>（product 81）</td>\n<td>5 m，87°S–90°S</td>\n<td>pgda.gsfc.nasa.gov/products/81</td>\n<td>推荐主用</td>\n</tr>\n<tr>\n<td>站点级 5 m + 误差克隆</td>\n<td><strong>PGDA South Pole LOLA Hi‑Res</strong>（product 78）</td>\n<td>5 m，16×16 km，Sites 1/4/7/11</td>\n<td>pgda.gsfc.nasa.gov/products/78</td>\n<td>误差传播</td>\n</tr>\n<tr>\n<td>更高有效分辨率 5 m</td>\n<td><strong>SfS SDEM（NAC+LOLA）</strong></td>\n<td>5 m 有效，Connecting Ridge 等</td>\n<td>Zenodo 10.5281/zenodo.17954508</td>\n<td>地形精化</td>\n</tr>\n<tr>\n<td>2–4 m DTM（局部）</td>\n<td><strong>LROC NAC stereo DTM</strong></td>\n<td>2–5 m，仅特定站点</td>\n<td>wms.lroc.asu.edu/lroc/rdr_product_select</td>\n<td>站点级</td>\n</tr>\n<tr>\n<td>定标 NAC 影像</td>\n<td><strong>LROC EDR（自行定标）/ CDR / RDR</strong></td>\n<td>0.4–2 m</td>\n<td>data.im-ldi.com/mds.html</td>\n<td>纹理/地形</td>\n</tr>\n<tr>\n<td>月球星历</td>\n<td><strong>DE440（de440s.bsp）+ moon_pa_de440 PCK</strong></td>\n<td>1849–2150</td>\n<td>naif.jpl.nasa.gov / ssd.jpl.nasa.gov</td>\n<td>光照驱动</td>\n</tr>\n</tbody>\n</table></div>\n<hr/>\n<h2>2. 5 m DEM：下什么、怎么选</h2>\n<h3>2.1 全覆盖底图：PDS 的 LDEM_875S_5M</h3>\n<p>LOLA Gridded Data Record 里有标准的极区 5 m 产品 <strong>LDEM_875S_5M</strong>：极射赤面投影、30336×30336、5×5 m、87.5°S 到极点、16 bit（DN 除以 2 得米；另有 <code>_FLOAT</code> 浮点版）。这是唯一能<strong>无缝覆盖整个 88–90°S</strong> 的 5 m 产品，约 1.8 GB（浮点版约 3.7 GB）。</p>\n<ul>\n<li>入口：PDS Geosciences 的 LOLA polar 目录，或用 ODE（Lunar Orbital Data Explorer）按经纬度框选、加入 cart 后邮件取链。</li>\n<li>同时下载 <strong>LDEC 计数图</strong>：计数为 0 的像元就是插值像元，可用来生成“有效数据掩膜”。</li>\n</ul>\n<h3>2.2 推荐主用：PGDA 的 5 m 去伪影拼接</h3>\n<p>NASA/GSFC PGDA 的 <strong>South Pole LOLA DEM Mosaic（product 81）</strong> 覆盖 87–90°S、5 m，用 97 个 20×20 km 场拼接并做轨道自洽调整，去掉了条带和“旗杆/凹坑”伪影；水平定位约 10–20 cm、垂直约 2–4 cm，高程 RMS‑Z 约 0.30–0.50 m，并附带 count 与 RMS 误差图。做光照/地平线计算时，它通常比原始 LDEM 更稳。</p>\n<h3>2.3 站点级：product 78 + 误差克隆</h3>\n<p>如果只关心 Shackleton–de Gerlache 连接脊、Shackleton 缘、Malapert 等 Artemis/CLPS 候选点，PGDA <strong>product 78</strong> 提供 16×16 km、5 m 的站点 DEM，并附带 <strong>16 组误差克隆（error clones）</strong>。这组克隆非常重要：把 16 组 DEM 各跑一遍光照，就能把 DEM 高程误差传播成“光照/连续光照时间的置信区间”，而不是只给一个确定性结果。</p>\n<h3>2.4 更高有效分辨率与 2–4 m DTM</h3>\n<ul>\n<li><strong>SfS SDEM（Bertone et al. 2025）</strong>：用 LROC NAC 做 shape‑from‑shading 填补 LOLA 轨间空白，给出有效约 5 m 的地形，并附平均光照图；在照亮区比 LDEM 更接近真实，但永久阴影区仍主要依赖 LOLA。入口 Zenodo <code>10.5281/zenodo.17954508</code>。</li>\n<li><strong>LROC NAC stereo DTM</strong>：2–5 m 像元、垂直优于 1 m、水平优于 10 m，但只覆盖 Nobile–Malapert、Shackleton–de Gerlache 连接脊、Malapert Massif 等少数站点，不能拼成 88–90°S 全域。</li>\n</ul>\n<h3>2.5 远场地平线：别用错产品</h3>\n<p>极区地平线要看到 100 km 以外，必须用<strong>嵌套网格</strong>：近场（&lt;5 km）用 5 m，中景（5–100 km）用 80 m 左右的 LOLA 极区 LDEM，远场（&gt;100 km）用 240 m 级 LDEM。可用的极区产品是 <code>LDEM_80S_20M</code>（20 m）、<code>LDEM_45S_400M</code>（400 m）及 240 m 极区 LDEM。</p>\n<p>注意：<strong>SLDEM2015 只覆盖 60°S–60°N，不能用于南极远场</strong>，这是常见的误用。</p>\n<h3>2.6 关键提醒</h3>\n<ul>\n<li>LOLA 在南极的足印 5 m、跨轨间距约 12 m、沿轨约 57 m，5 m 格网的<strong>填充率仅约 10%</strong>，约 90% 像元为插值；插值会在小尺度上产生“凹陷/平滑”，使坡度和地平线失真。</li>\n<li>正因如此，VIPER 的初筛反而用了 20 m 产品；5 m 更适合站点级精细计算，并应与 NAC 立体/SfS 地形交叉验证。</li>\n<li>太阳视直径约 0.54°，在 88–90°S 太阳高度只有约 1.5° 量级，<strong>有限日面</strong>必须考虑，不能当点光源。</li>\n</ul>\n<p>来源与依据</p>\n<hr/>\n<h2>3. 定标后的 NAC 影像：下哪一级、怎么定标</h2>\n<h3>3.1 先分清 EDR / CDR / RDR</h3>\n<ul>\n<li><strong>EDR（Experimental Data Record）</strong>：原始 DN、companded 8 bit。LROC 官方推荐做定量处理时从 EDR 开始，用<strong>最新</strong>定标参数。</li>\n<li><strong>CDR（Calibrated Data Record）</strong>：已做暗电流、非线性、平场、辐射定标的 16/32 bit 产品。想“直接拿定标影像”可以下 CDR；但它体积约为 EDR 的两倍，且可能不是最新定标版本。</li>\n<li><strong>RDR（Reduced Data Record）</strong>：地图投影后的辐射校正产品，含 NAC DTM、正射影像、控制镶嵌图等。</li>\n</ul>\n<p>所以你的“定标后的 NAC 影像”有两条路：<strong>图省事下 CDR</strong>；<strong>要可复现的定量结果，下 EDR 自己跑 ISIS 定标</strong>（推荐后者）。</p>\n<h3>3.2 下载入口</h3>\n<ul>\n<li>LROC PDS Archive Search：<code>https://data.im-ldi.com/mds.html</code>，可按范围、光照/观测几何筛选。</li>\n<li>LROC RDR 产品选择页：<code>https://wms.lroc.asu.edu/lroc/rdr_product_select</code>（NAC DTM、orthomosaic、南极 NAC mosaic）。</li>\n<li>PDS Geosciences 的 Lunar ODE 也可按多边形检索并入 cart。</li>\n<li>南极 NAC 镶嵌底图：<code>https://wms.lroc.asu.edu/lroc/view_rdr/NAC_POLE_SOUTH</code>。</li>\n</ul>\n<p>NAC 几乎成对（L/R）获取，下载时注意配套；单景幅宽约 5–10 km，88–90°S 约 1.16 万 km²，若追求“全南极 NAC 覆盖”会是千景量级、数百 GB 到 TB。<strong>光照模拟本身不需要全量 NAC</strong>，建议只对目标站点/条带下载。</p>\n<h3>3.3 定标流程（ISIS）</h3>\n<p>标准链路：</p>\n<pre><code class=\"language-text\">lronac2isis  →  spiceinit (spksmithed=true)  →  lronaccal\n             →  lronacecho  →  trim  →  (可选) lronacpho\n</code></pre>\n<ul>\n<li><code>lronaccal</code> 把 DN 转成 <strong>I/F</strong>（需要日月距离，所以必须先 <code>spiceinit</code>）或 radiance；要反照率/定量辐亮度就用 I/F。</li>\n<li><code>lronacecho</code> 修正 NAC 探测器约 30% 的“两像元后回声”伪影；随后按 L/R 做边缘裁剪（L：46/26，R：26/46；2× 合并时减半）。</li>\n<li>ISIS ≥ 7.1 才有随时间变化的暗电流改正，老版本会在新影像上留下竖条纹。</li>\n<li>需要跨影像比较亮度时，用 <code>lronacpho</code> 做光度归一化。</li>\n</ul>\n<h3>3.4 几何/指向：极区建议用改进 SPICE 内核</h3>\n<p>USGS 发布了<strong>月球两极 NAC 的改进相机指向与航天器星历 SPICE 内核</strong>（2009–2014，南极 18,323 景，残差 0.48 像素），对做控制镶嵌、SfS 地形和跨影像配准很有价值（doi:10.5066/P1OASYRV）。常规影像几何则用 NAIF/PDS 的 LRO SPK/CK 内核。</p>\n<h3>3.5 它在光照模拟中的角色（重要澄清）</h3>\n<p>NAC 是<strong>单时刻快照</strong>，不能直接给出 2026 年每 4 小时的光照。正确用法是：</p>\n<ol>\n<li>用 NAC 立体/SfS 生成或精化 5 m 地形；</li>\n<li>用定标后的 I/F 反演局部反照率/光度参数，供“反射光/辐照度”项使用；</li>\n<li>用 NAC 正射镶嵌做可视化底图与结果核验。</li>\n</ol>\n<p>断言库索引中对应条目：<strong>LRO MOON LROC 2 EDR V1.0</strong>（全球产品，含极区；链接中的 area/经纬度来自索引论文示例区，非产品覆盖范围）——LRO MOON LROC 2 EDR V1.0。</p>\n<p>来源与依据</p>\n<hr/>\n<h2>4. 月球历表：DE440 足够，别用 DE441</h2>\n<h3>4.1 需要的内核清单</h3>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-1\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>内核</th>\n<th>用途</th>\n<th>备注</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td><code>de440s.bsp</code></td>\n<td>日月行星位置</td>\n<td>1849‑12‑26 至 2150‑01‑22，约 32 MB，2026 完全够用</td>\n</tr>\n<tr>\n<td><code>de440.bsp</code></td>\n<td>长跨度版</td>\n<td>1550–2650，约 120 MB，可选</td>\n</tr>\n<tr>\n<td><code>moon_pa_de440_200625.bpc</code></td>\n<td>月球主轴朝向（PA）</td>\n<td>做月固坐标必须</td>\n</tr>\n<tr>\n<td><code>pck00011.tpc</code></td>\n<td>行星常数、半径</td>\n<td>通用</td>\n</tr>\n<tr>\n<td><code>naif0012.tls</code></td>\n<td>闰秒</td>\n<td>UTC→ET</td>\n</tr>\n<tr>\n<td><code>frames.req</code> / <code>frames</code> 内核</td>\n<td>参考架定义</td>\n<td>用 MOON_ME/MOON_PA 时加载</td>\n</tr>\n</tbody>\n</table></div>\n<p>入口：<code>https://naif.jpl.nasa.gov/pub/naif/generic_kernels/</code>（spk/planets、pck、lsk、fk），以及 JPL SSD 的 <code>de440s.bsp</code> / <code>de440.bsp</code>。</p>\n<p><strong>不要用 DE441 做 2026</strong>：DE441 覆盖 −13201 至 +17191，跨度大，但它是不同解（无月核‑幔阻尼），在本世纪精度不如 DE440；DE440/DE441 论文明确建议现代历元用 DE440。</p>\n<h3>4.2 计算要点</h3>\n<ul>\n<li>时间：UTC → ET（加载 leapseconds），2026‑06‑01 至 2026‑12‑31，4 小时步长约 <strong>1284 个时刻</strong>。</li>\n<li>几何：用 <code>spkpos</code> 求“月球→太阳”矢量，再用 <code>pxform</code> 转到 <strong>MOON_ME</strong>（平均地球/极轴）月固系；同时求太阳视半径与光行时（约 1.3 s）。</li>\n<li>直接太阳辐照度：<code>E = S0 · (1 AU / r)^2</code>，S0 取 1361 W/m²；2026 年日月的距离变化会把 E 拉到约 1315–1410 W/m²。倾斜面上的直接法向辐照度为 <code>E·cos(i)</code>，<code>i</code> 由 DEM 坡度/坡向与太阳矢量给出。</li>\n<li>若“辐照度”还要包含<strong>地形反射/多次散射</strong>，必须再加 BRDF/反照率（LOLA 1064 nm 反照率或 LROC 光度模型），这部分不能只靠阴影图。</li>\n<li>建议先算一条 <strong>subsolar latitude 时间序列</strong>再定解释框架：月球自转轴相对黄道仅倾斜约 1.54°，极区“季节”的相位受 18.6 年进动调制，不能按地球的 6–12 月直觉判断“冬/夏”。6–12 月里太阳高度始终 &lt;2°，结果对地形和 DEM 误差极其敏感。</li>\n</ul>\n<h3>4.3 备选</h3>\n<ul>\n<li><strong>INPOP19a</strong>（IMCCE）也常用于月球光照研究，可与 DE440 交叉验证。</li>\n<li>单点核对可用 JPL Horizons。</li>\n</ul>\n<p>断言库索引中对应 LOLA GDR 产品族（含极区 5 m LDEM；链接坐标为索引论文示例区，非产品覆盖）：LRO MOON LASER ALTIMETER 4 GDR V1.0。</p>\n<p>来源与依据</p>\n<hr/>\n<h2>5. 可直接用来校验的现成光照产品/工具</h2>\n<p>不要从零验证——先用这些已有结果对齐量级和空间形态：</p>\n<ul>\n<li><strong>LOLA 南极平均光照图 / 地形浏览产品</strong>：<code>https://imbrium.mit.edu/BROWSE/LOLA_GDR/POLAR/SOUTH_POLE/</code>，适合校验年平均/进动平均光照的空间格局（不是 2026 年 4 小时序列）。</li>\n<li><strong>LILO（Lunar Illumination and Landing Optimizer）</strong>：基于 SPICE（2026‑09 至 2029‑12）和 LOLA skyline，可快速核对站点光照/对地可见性；注意 2026 年 6–8 月它走的是带标注的 fallback。</li>\n<li><strong>ShadowSpy</strong>：在 5 m LOLA 地形上做 ray‑tracing 光照，已被用于南极 UV/温度研究。</li>\n<li><strong>NASA 的 Lighting tool（SPICE + POV‑Ray）</strong>：直接按三角面片算入射/反射辐照度，适合验证你的辐照度量级。</li>\n<li><strong>NASA/JPL SSTMP</strong>：NAC 立体 DTM/正射镶嵌流水线（<code>github.com/nasa-jpl/sstmp</code>）。</li>\n<li><strong>NASA Lunar Surface Data Book（M2M‑30044）</strong>：把南极 DEM、NAC、光照产品的官方链接和数据口径汇总在一份文档里，适合做交付前的清单核对。</li>\n</ul>\n<p>来源与依据</p>\n<hr/>\n<h2>6. 落地建议</h2>\n<p><strong>建议顺序：</strong></p>\n<ol>\n<li><strong>先定范围与基准</strong>：确认是否整个 88–90°S，还是若干站点；统一到 MOON_ME、极射赤面投影、米制高程。</li>\n<li><strong>DEM 分层</strong>：全域用 PGDA product 81（或 LDEM_875S_5M）作底图；目标站点换成 product 78 + 16 组误差克隆；需要更细地形时叠加 SfS SDEM 或 NAC stereo DTM。</li>\n<li><strong>地平线</strong>：按 5 m（&lt;5 km）/ 80 m（5–100 km）/ 240 m（&gt;100 km）嵌套计算方位地平线，方位采样 0.5°（720 条）是常用配置。</li>\n<li><strong>星历</strong>：DE440s + moon_pa_de440，生成 1284 个时刻的太阳矢量、日面和光行时。</li>\n<li><strong>光照/辐照度</strong>：先出二值阴影，再乘 <code>E·cos(i)</code>；若要反射光，再加 BRDF。</li>\n<li><strong>误差与验证</strong>：用 16 组误差克隆给光照/连续光照时间区间；与 LOLA 平均光照图、已发表 Shackleton/连接脊结果对比。</li>\n</ol>\n<p><strong>体量与工作量（按假设）：</strong></p>\n<ul>\n<li>LDEM_875S_5M 约 1.8 GB；PGDA 81 同量级；站点 5 m DEM 每块几百 MB。</li>\n<li>88–90°S 面积约 1.16 万 km²；5 m 全域约 4.6 亿像元。1284 个时刻 × 全域逐像元射线计算量很大，建议先站点/条带、后全域，或先算地平线表再查表。</li>\n<li>NAC 全量不现实也无必要；按站点下载数十景即可。</li>\n</ul>\n<p><strong>主要风险：</strong></p>\n<ul>\n<li>5 m LOLA 的插值“假地形”会系统性改变低太阳高度下的阴影边界，必须用 count 掩膜 + 误差克隆量化。</li>\n<li>极区太阳高度极低，0.1° 的地平线误差就能改变“照亮/未照亮”的判定；不要把 5 m 像元当成 5 m 精度。</li>\n<li>“辐照度”若含反射分量，缺少反照率/BRDF 会把结果低估或高估数倍，需在报告中明确口径。</li>\n</ul>\n<p><strong>站内可用的辅助条目</strong>：月球南极危险/采样点编目的 boulder/crater shapefile（id 17756），可用于站点筛选，但不是 DEM：lunar south polar hazard mapping。</p>\n<hr/>\n<h3>一句话回答“去哪里下载”</h3>\n<ul>\n<li><strong>5 m DEM</strong>：PGDA <code>products/81</code>（去伪影、87–90°S）和 <code>products/78</code>（站点+误差克隆）；全域标准产品用 PDS/ODE 的 <strong>LDEM_875S_5M</strong>。</li>\n<li><strong>定标 NAC</strong>：LROC PDS <code>data.im-ldi.com/mds.html</code> 下 EDR（推荐）或 CDR，按 ISIS <code>lronaccal/lronacecho</code> 定标；极区几何用 USGS 改进 SPICE 内核。</li>\n<li><strong>月球历表</strong>：NAIF/SSD 的 <strong>DE440（de440s.bsp）+ moon_pa_de440_200625.bpc</strong> + leapseconds/frames，2026 年不要用 DE441。</li>\n</ul>\n",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "坐标属于月面，不投到地球。",
    "loc": [
      2,
      0,
      0
    ],
    "countTables": 2,
    "spaceInfo": "月面参考系，保留原坐标"
  },
  "176": {
    "id": "176",
    "label": "巡视器导航",
    "title": "模拟场与实地",
    "scope": "加拿大模拟场与火星",
    "q": "我在做行星表面巡视器的单目视觉SLAM与三维重建，想获取加拿大高北极月球/火星模拟场地单期巡视连续序列影像（分辨率不低于1024×1024），以及2012—2023年真实火星车导航相机逐帧影像（约1024×1024）用于算法验证，去哪里下载？",
    "time": "153.18s",
    "answer": "模拟场位于加拿大，巡视器实测影像来自火星。",
    "note": "地球仅预览 Devon Island 模拟场。参考点由原文 75°22′N、89°41′W 换算，火星坐标保留在资料中。",
    "period": "评测记录",
    "family": "assertion_lib",
    "steps": [
      "核对研究条件",
      "模拟场与实地"
    ],
    "type": "records",
    "rows": [
      {
        "name": "Devon Island",
        "role": "模拟场",
        "kind": "资料",
        "spec": "加拿大",
        "status": "地点参考",
        "access": "地点参考",
        "detail": "地球仅预览 Devon Island 模拟场。参考点由原文 75°22′N、89°41′W 换算，火星坐标保留在资料中。",
        "source": "巡视器导航 · 模拟场",
        "line": 31,
        "quote": "Devon Island Rover Navigation Dataset  ·  加拿大努纳武特 Devon Island，75°22′N, 89°41′W（Haughton-Mars）  ·  彩色 1280×960；灰度纠正版 512×384  ·  49,410 帧双目，约每 20 cm 一帧，10 km 单次巡视，23 个子序列，338.1 GB  ·  DGPS、太阳敏感器、倾角计、23 个起点的姿态  ·  公开直接下载",
        "url": "",
        "point": [
          -89.68333333333334,
          75.36666666666666
        ],
        "anchor": "r0",
        "spatial": {
          "body": "earth",
          "geometry": "reference",
          "source": 31
        },
        "identity": "176/31/Devon Island",
        "inText": true
      },
      {
        "name": "CSA MET",
        "role": "模拟场",
        "kind": "资料",
        "spec": "魁北克",
        "status": "无精确点位",
        "access": "无精确点位",
        "detail": "地球仅预览 Devon Island 模拟场。参考点由原文 75°22′N、89°41′W 换算，火星坐标保留在资料中。",
        "source": "巡视器导航 · 模拟场",
        "line": 32,
        "quote": "CSA Mars Emulation Terrain Energy-Aware Dataset  ·  加拿大 Saint-Hubert, Quebec（CSA MET）  ·  单目 1280×1024 灰度；全向 752×480×10  ·  16,203 帧单目 @5 Hz；全向 142,710 帧；6 次运行共 1.2 km  ·  GPS、IMU、轮速、功率、航拍正射/高程图  ·  IEEE DataPort 免费账号",
        "url": "",
        "point": null,
        "anchor": "r1",
        "identity": "176/32/CSA MET",
        "inText": true
      },
      {
        "name": "MSL NAVCAM",
        "role": "巡视影像",
        "kind": "资料",
        "spec": "火星",
        "status": "火星参考系",
        "access": "火星参考系",
        "detail": "地球仅预览 Devon Island 模拟场。参考点由原文 75°22′N、89°41′W 换算，火星坐标保留在资料中。",
        "source": "巡视器导航 · 巡视影像",
        "line": 104,
        "quote": "- [MSL MARS NAVIGATION CAMERA 2 EDR V1.0](?action=position-card&name=MSL%20MARS%20NAVIGATION%20CAMERA%202%20EDR%20V1.0&DOI=doi:10.17189/1520295&area=northern%20Glen%20Torridon%2C%20Gale%20crater%2C%20Mars&lat=-4.735&lon=137.425)",
        "url": "",
        "point": null,
        "anchor": "pMSL MARS NAVIGATION CAMERA 2",
        "identity": "176/104/MSL NAVCAM",
        "displayQuote": "MSL MARS NAVIGATION CAMERA 2 EDR V1.0"
      }
    ],
    "geo": {
      "lon": -89.68333333333334,
      "lat": 75.36666666666666,
      "zoom": 4.5,
      "caption": "加拿大 · 模拟场参考点"
    },
    "rank": 72,
    "body": "<h2>一、问题口径与总体判断</h2>\n<p>你的需求可以拆成两组验证数据：</p>\n<ul>\n<li><strong>A 组（模拟场地）</strong>：加拿大高北极、月球或火星模拟场地，<strong>单期巡视</strong>、<strong>连续序列</strong>、分辨率 <strong>≥1024×1024</strong>。</li>\n<li><strong>B 组（真实火星）</strong>：2012—2023 年真实火星车 <strong>Navcam 逐帧影像</strong>，约 <strong>1024×1024</strong>。</li>\n</ul>\n<p>结论先说清楚：</p>\n<ol>\n<li><strong>A 组可以找到高度匹配的数据集，但“高北极 + 单期连续 + 严格不低于 1024×1024”三项同时满足的公开数据集非常少。</strong> 最经典、最匹配的是 UTIAS/ASRL 的 <strong>Devon Island Rover Navigation Dataset</strong>：Devon Island Haughton 陨击坑、单次 10 km 巡视、49,410 帧连续双目影像、DGPS 真值；但<strong>彩色原始分辨率是 1280×960</strong>（短边 960，按“短边 ≥1024”严格看不达标）。若必须严格 ≥1024×1024，加拿大境内建议改用 <strong>CSA 火星模拟场（Saint-Hubert, Quebec）</strong> 的 <strong>1280×1024 单目序列</strong>；它不在高北极，但分辨率和连续序列都满足。</li>\n<li><strong>B 组完全可以满足。</strong> NASA PDS 公开归档的 <strong>MSL Curiosity Navcam（2012—）</strong>、<strong>Mars 2020 Perseverance Navcam（2021—）</strong>、<strong>MER Opportunity Navcam（2012—2018）</strong> 均为 <strong>1024×1024</strong>，CC0 许可，可批量下载。关键要区分：<strong>1024×1024 全帧 “NAV”</strong> 多在停车或航点拍摄；<strong>行进中自主导航常用 256×256 “TRAV”</strong>，并非所有 sol 都有长距离全分辨率连续帧。</li>\n<li><strong>最主要的两个风险</strong>：火星 Navcam 为灰度、弱纹理、强光照/尘埃、视场内带车体结构，且<strong>没有绝对真值轨迹</strong>；模拟场地则要接受分辨率、定标和序列完整性的取舍。</li>\n</ol>\n<hr/>\n<h2>二、A 组：加拿大高北极模拟场地连续序列</h2>\n<button aria-label=\"在画布展开表格 1\" class=\"rc-link r6-expand\" data-r=\"raw:0\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>数据集</th>\n<th>场地</th>\n<th>分辨率</th>\n<th>序列规模</th>\n<th>真值</th>\n<th>获取状态</th>\n</tr>\n</thead>\n<tbody>\n<tr class=\"r5-record\" data-i=\"0\" id=\"ref-0\">\n<td><strong><button aria-label=\"预览 Devon Island\" class=\"rc-inline r6-title\" data-i=\"0\" data-r=\"inline:0\" type=\"button\">Devon Island</button> Rover Navigation Dataset</strong>@@ROW0@@</td>\n<td>加拿大努纳武特 Devon Island，75°22′N, 89°41′W（Haughton-Mars）</td>\n<td>彩色 1280×960；灰度纠正版 512×384</td>\n<td>49,410 帧双目，约每 20 cm 一帧，10 km 单次巡视，23 个子序列，338.1 GB</td>\n<td>DGPS、太阳敏感器、倾角计、23 个起点的姿态</td>\n<td>公开直接下载</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"1\" id=\"ref-1\">\n<td><strong>CSA Mars Emulation Terrain Energy-Aware Dataset</strong>@@ROW1@@</td>\n<td>加拿大 Saint-Hubert, Quebec（<button aria-label=\"预览 CSA MET\" class=\"rc-inline r6-title\" data-i=\"1\" data-r=\"inline:1\" type=\"button\">CSA MET</button>）</td>\n<td>单目 <strong>1280×1024</strong> 灰度；全向 752×480×10</td>\n<td>16,203 帧单目 @5 Hz；全向 142,710 帧；6 次运行共 1.2 km</td>\n<td>GPS、IMU、轮速、功率、航拍正射/高程图</td>\n<td>IEEE DataPort 免费账号</td>\n</tr>\n<tr>\n<td><strong>DLR Mt. Etna 2017（ROBEX）</strong></td>\n<td>意大利 Etna 火山（月球模拟）</td>\n<td>双目灰度 1292×964</td>\n<td>两次约 834 m / 1097 m，约 5.3 万帧/次</td>\n<td>DGPS、IMU、轮速、视觉里程计</td>\n<td>注册后下载</td>\n</tr>\n<tr>\n<td><strong>Canadian Planetary Emulation Terrain 3D Mapping</strong></td>\n<td>多伦多 UTIAS 室内 + CSA MET</td>\n<td>以激光扫描为主，附 Bumblebee 双目影像</td>\n<td>272 次 3D 扫描</td>\n<td>扫描间视觉里程计</td>\n<td>公开下载（偏 LiDAR SLAM）</td>\n</tr>\n</tbody>\n</table></div>\n<h3>A1. Devon Island Rover Navigation Dataset（高北极首选）</h3>\n<p><strong>① 名称与入口</strong>\nUTIAS Autonomous Space Robotics Lab；Furgale, Carle, Enright, Barfoot, <em>The Devon Island Rover Navigation Dataset</em>, IJRR 2012（DOI: 10.1177/0278364911433135）。\n入口：<code>https://asrl.utias.utoronto.ca/datasets/devon-island-rover-navigation/rover-traverse.html</code></p>\n<p><strong>② 数据集说明</strong></p>\n<ul>\n<li><strong>时空特征</strong>：加拿大高北极 Devon Island，Haughton-Mars 研究站附近，单次约 10 km 往返巡视；双目影像约每 20 cm 采集一帧。</li>\n<li><strong>内容</strong>：Point Grey Bumblebee XB3 双目相机；彩色原始 1280×960、纠正彩色 1280×960、纠正灰度 512×384 三个版本；太阳矢量、倾角计、后处理差分 GPS；23 个子序列，每个子序列首帧给出拓扑坐标系下的姿态估计，便于与真值对比。</li>\n<li><strong>用途与角色</strong>：这是最接近“加拿大高北极 + 单期巡视 + 连续序列”的公开数据，适合作为<strong>核心模拟场地序列</strong>，验证单目 VO/SLAM、回环、长距离漂移和三维重建。</li>\n<li><strong>质量与局限</strong>：彩色原始短边 960，<strong>严格不满足短边 ≥1024</strong>；按总像素 1.23 MP 则高于 1024×1024（1.05 MP）。若论文要求严格 1024×1024，需在方法中说明重采样，或改用 A2。另需注意极地光照、弱纹理碎石地表和双目基线的标定。</li>\n</ul>\n<p><strong>③ 使用说明</strong></p>\n<ul>\n<li>公开直接下载，按子序列 zip 分包；也可用 FTP 批量：<code>ftp://asrl3.utias.utoronto.ca/Devon-Island-Rover-Navigation/rover-traverse/</code>。现代浏览器多禁用 FTP，建议 <code>wget</code> 或 FTP 客户端。</li>\n<li>建议先用 1—2 个子序列（每个约 14—20 GB）跑通单目流程，再扩展。</li>\n<li>单目使用左相机即可；双目可用于生成伪真值深度/点云做交叉验证。</li>\n</ul>\n<h3>A2. CSA Mars Emulation Terrain Energy-Aware Dataset（严格满足 ≥1024×1024 的加拿大替代）</h3>\n<p><strong>① 名称与入口</strong>\nLamarre, Limoyo, Marić, Kelly, <em>The Canadian Planetary Emulation Terrain Energy-Aware Rover Navigation Dataset</em>, IJRR 2020（DOI: 10.1177/0278364920908922）。\n入口：<code>https://starslab.ca/enav-planetary-dataset/</code>（数据在 IEEE DataPort，需免费账号）。</p>\n<p><strong>② 数据集说明</strong></p>\n<ul>\n<li>场地为加拿大航天局 <strong>Mars Emulation Terrain（MET）</strong>，60 m×120 m 室外模拟场，含丘陵、陡坎、陨击坑、散石和多种土壤。</li>\n<li>单目相机为 FLIR Point Grey Flea3，<strong>1280×1024 灰度，16,203 帧，5 Hz</strong>；另有一套 10 相机全向双目（单相机 752×480，142,710 帧）。</li>\n<li>6 次运行共 1.2 km；含 IMU、轮速、GPS、太阳辐照度、驱动功率，以及 0.2 m/像素的彩色/高程/坡度/坡向正射图。</li>\n<li><strong>角色</strong>：分辨率严格满足你的要求，且是<strong>加拿大行星模拟场地、单期连续序列</strong>；缺点是场地尺度较小、不在高北极。</li>\n</ul>\n<p><strong>③ 使用说明</strong></p>\n<ul>\n<li>IEEE DataPort 免费注册后下载；有人类可读格式与 rosbag 两种，单次运行 base 数据约 11—25 GB。</li>\n<li>若做单目 SLAM，直接用 <code>mono_image/</code> 的 1280×1024 序列；全向相机可作为多视图/全景补充。</li>\n</ul>\n<h3>A3. 其他可补充的模拟场地序列</h3>\n<ul>\n<li><strong>DLR Mt. Etna 2017</strong>：月球模拟、两次约 1 km 长距离、灰度双目 1292×964、ROS bag、DGPS 真值；适合长距离、弱纹理、强光照条件下的鲁棒性测试。入口：<code>https://datasets.arches-projekt.de/etna2017/</code>（需填表注册），说明页：<code>https://www.robex-allianz.de/datasets/2387-revision-v1/</code>。</li>\n<li><strong>Erfoud（摩洛哥，火星-like）</strong>：单目导航相机 1900×1200 + Velodyne HDL-32，序列 Tr211 597 m、Tr223 935 m，弱纹理、大尺度非结构化地形，近年被用于行星视觉- LiDAR SLAM 评测。可作为补充线索，下载入口需按论文  进一步核对，本回答不提供未核实的链接。</li>\n<li><strong>Canadian Planetary Emulation Terrain 3D Mapping</strong>：以 3D 激光扫描为主，附 Bumblebee 双目影像，更适合 LiDAR SLAM 而非纯单目；入口 <code>https://asrl.utias.utoronto.ca/datasets/3dmap/</code>。</li>\n</ul>\n<p>来源与依据</p>\n<hr/>\n<h2>三、B 组：2012—2023 真实火星车 Navcam 逐帧影像</h2>\n<button aria-label=\"在画布展开表格 2\" class=\"rc-link r6-expand\" data-r=\"raw:1\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-1\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>任务</th>\n<th>时间覆盖</th>\n<th>相机/分辨率</th>\n<th>归档形态</th>\n<th>入口</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td><strong>MSL Curiosity</strong></td>\n<td>2012-08 起（sol 0 = 2012-08-06）</td>\n<td>Navcam，<strong>1024×1024</strong>，8 bit，45° FOV，600—800 nm</td>\n<td>PDS3 EDR <code>.IMG</code>+<code>.LBL</code>；RDR/XYZ/ mosaic</td>\n<td>PDS Imaging / Geosciences、AN</td>\n</tr>\n<tr>\n<td><strong>Mars 2020 Perseverance</strong></td>\n<td>2021-02 起</td>\n<td>Navcam，<strong>1024×1024</strong></td>\n<td>PDS4 bundle <code>mars2020_navcam_ops_raw</code>（<code>.IMG</code>+<code>.xml</code>+browse PNG）</td>\n<td>PDS Imaging / Geosciences、AN</td>\n</tr>\n<tr>\n<td><strong>MER Opportunity</strong></td>\n<td>2012—2018（2019-02 任务结束）</td>\n<td>Navcam，<strong>1024×1024</strong></td>\n<td>PDS3 EDR/RDR</td>\n<td>PDS Geosciences、AN</td>\n</tr>\n<tr>\n<td>（可选）<strong>天问一号祝融号</strong></td>\n<td>2021—2022</td>\n<td>NaTeCam 导航地形相机</td>\n<td>国家月球与行星数据发布系统</td>\n<td>需另行核验</td>\n</tr>\n</tbody>\n</table></div>\n<h3>B1. PDS 原始归档（权威、可批量、CC0）</h3>\n<p>这是做算法验证最应该用的源：保留原始 <code>.IMG</code> 与定标/几何元数据，适合严格可复现的实验。</p>\n<ul>\n<li><strong>PDS Imaging Node（JPL）</strong>：<code>https://pds-imaging.jpl.nasa.gov/</code>\n<ul>\n<li>MSL 直接数据路径示例：<code>https://pdsimg-3.jpl.nasa.gov/w10n/msl/</code></li>\n</ul>\n</li>\n<li><strong>PDS Geosciences Node（WUSTL）</strong>：\n<ul>\n<li>MSL：<code>https://pds-geosciences.wustl.edu/missions/msl/</code></li>\n<li>Mars 2020：<code>https://pds-geosciences.wustl.edu/missions/Mars2020/index.htm</code></li>\n<li>MER：<code>https://pds-geosciences.wustl.edu/missions/mer/</code></li>\n</ul>\n</li>\n<li><strong>关键数据集标识</strong>：\n<ul>\n<li><code>MSL-M-NAVCAM-2-EDR-V1.0</code>：Curiosity Navcam 原始 EDR，<strong>1024×1024 detector</strong>，Gale crater。</li>\n<li><code>MSL-M-NAVCAM-5-RDR-V2.0</code>：45° FOV、<strong>1024×1024 detector</strong>、600—800 nm。</li>\n<li><code>MSL-M-NAVCAM-5-RDR-MOSAIC-V1.0</code>：Navcam  mosaic。</li>\n<li>Mars 2020：<code>mars2020_navcam_ops_raw</code> / <code>_calibrated</code> / <code>_stereo</code> / <code>_mesh</code> / <code>_mosaic</code> 等 bundle 集；raw 含 EDR 类（原始、解压缩、去拜耳），每个 EDR 配 browse PNG。</li>\n</ul>\n</li>\n<li class=\"r5-record\" data-i=\"2\" id=\"ref-2\">这两个 MSL 数据集在断言库中可直接定位（含 1024×1024 探测器与 Gale crater 空间范围）：\n<ul>\n<li>MSL MARS NAVIGATION CAMERA 2 EDR V1.0</li>\n<li>MSL MARS NAVIGATION CAMERA 5 RDR V2.0</li>\n</ul>\n@@ROW2@@</li>\n</ul>\n<h3>B2. PDS Analyst's Notebook（按 sol / 序列检索，最省事）</h3>\n<p><code>https://an.rsl.wustl.edu/</code> 提供 MSL、MER、Mars 2020 的图形化检索：</p>\n<ul>\n<li>按 <strong>sol 范围 + 仪器（Navcam）+ 产品 ID 模式</strong>检索；</li>\n<li>结果可按“观测组/全部产品”切换，单帧可看 browse 与全分辨率；</li>\n<li>加入购物车后可打包 zip 或走 FTP 批量下载；</li>\n<li>对 MSL/MER 的 Navcam 双目帧提供 <strong>XYZ 定位/量测与导出</strong>，可用于构造参考轨迹或检查几何一致性。</li>\n</ul>\n<h3>B3. 快速预览与脚本拉取</h3>\n<ul>\n<li><strong>NASA 原始图像画廊</strong>：\n<ul>\n<li>Curiosity：<code>https://mars.nasa.gov/msl/multimedia/raw-images/</code></li>\n<li>Perseverance：<code>https://mars.nasa.gov/mars2020/multimedia/raw-images/</code></li>\n<li>优点是可按 sol 快速浏览全分辨率 JPG；缺点是<strong>不是无损原始产品</strong>，不适合做严格辐射一致性实验。</li>\n</ul>\n</li>\n<li><strong>NASA Mars Rover Photos API</strong>：<code>https://api.nasa.gov/</code>（<code>mars-photos/v1</code>）。适合脚本化抓取小样本、做数据清单；覆盖并非全部归档，且有速率限制。</li>\n</ul>\n<h3>B4. 现成整理版（可选，非权威）</h3>\n<ul>\n<li>Kaggle <strong>Mars Curiosity Image Dataset</strong>：约 87,000 张 NAVCAM/FHAZ/RHAZ 图像 + JSON 元数据，约 19 GB，按 <code>sol/camera/image_id</code> 组织，适合快速跑通数据管线；但属于二次整理，<strong>正式实验仍应回到 PDS 原始 EDR/RDR</strong>。</li>\n</ul>\n<p>来源与依据</p>\n<p>来源与依据</p>\n<hr/>\n<h2>四、关键限制与使用注意（直接影响实验设计）</h2>\n<ol>\n<li><strong>NAV 与 TRAV 的差别</strong>：MSL 的 1024×1024 全帧常出现在停车、航点、全景/双目采集；长距离行进中，自主导航大量使用 <strong>256×256 的 TRAV</strong> 帧。若你要“逐帧连续 + 高重叠”，需要<strong>按 sol 筛选密集 NAV 序列</strong>，或接受行进段用 TRAV 补链。Perseverance 的 Navcam 采集策略不同，需先做 sol 级清单统计。</li>\n<li><strong>没有绝对真值轨迹</strong>：火星数据没有 DGPS。可用 (a) Navcam 左/右双目做立体匹配与光束法平差构造参考；(b) 轮速 + IMU + 任务定位产品（site/drive/pose）；(c) 以相对漂移（RPE）为主、ATE 为辅。模拟场地（Devon Island、CSA MET、Mt Etna）才有 DGPS 真值，适合做绝对精度评估。</li>\n<li><strong>几何与辐射预处理</strong>：Navcam 畸变明显，必须使用 PDS 标签中的 CAHV/CAHVOR 或内参模型先做去畸变；EDR 是解压缩后的原始 DN，需按标签做线性化/定标后再做光度一致性；灰度、强光照、尘埃、镜头污点和车体遮挡都要在特征提取前处理。</li>\n<li><strong>命名与时间基准</strong>：MSL 用 sol（火星日），Mars 2020 也用 sol；跨任务对齐要用 Earth date/UTC。产品 ID 中通常包含 sol、序列号、相机（左/右）、产品类型，适合用正则批量筛选。</li>\n<li><strong>体量估算</strong>（按 1024×1024×8 bit ≈ 1.05 MB/帧，未压缩，含标签约 1.1 MB）：\n<ul>\n<li>1 万帧 ≈ 11 GB；</li>\n<li>Devon Island 单个彩色子序列约 14—20 GB，全集 338.1 GB；</li>\n<li>CSA MET 单次运行 base 数据约 11—25 GB。</li>\n<li><strong>建议起步组合</strong>：Devon Island 1—2 个子序列（约 30—40 GB）+ CSA MET 1 次运行（约 15 GB）+ MSL 3—5 个密集 Navcam sol（约 3—6 GB），总计约 50—60 GB 即可完成方法闭环。</li>\n</ul>\n</li>\n</ol>\n<h3>落地顺序建议</h3>\n<ol>\n<li><strong>先跑通模拟场地</strong>：用 Devon Island 一个子序列的左目彩色 1280×960 做单目 VO/SLAM，DGPS 做 ATE；再用 CSA MET 的 1280×1024 单目序列验证分辨率与尺度敏感性。</li>\n<li><strong>再上真实火星</strong>：从 MSL 已有文献常用的 <strong>sol 597—630</strong>（Gale crater，含 638 张 Navcam）这类密集序列入手，确认双目基线、畸变模型与曝光差异；再扩到长距离 sol。</li>\n<li><strong>最后做跨域泛化</strong>：模拟场地训练/调参，真实 Navcam 只做零样本验证，避免把场地先验泄漏进火星实验。</li>\n<li><strong>统一口径</strong>：所有序列统一去畸变、灰度化（若方法要求）、掩膜车体与天空、记录每帧的相机内参/外参来源；报告 ATE/RPE、轨迹长度、帧间基线和失败帧比例。</li>\n</ol>\n<p>如果你告诉我你的 SLAM 方案是<strong>纯单目</strong>还是<strong>单目 + IMU/轮速</strong>、以及目标场地尺度（几十米 vs 公里级），我可以进一步把 A/B 两组缩成一套具体的 sol/子序列清单和预处理脚本流程。</p>\n",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "地球仅预览 Devon Island 模拟场。参考点由原文 75°22′N、89°41′W 换算，火星坐标保留在资料中。",
    "loc": [
      2,
      0,
      0
    ],
    "countTables": 2,
    "spaceInfo": "地球视图仅展示加拿大模拟场"
  },
  "1366": {
    "id": "1366",
    "label": "地形格网",
    "title": "说明页和文件",
    "scope": "ETOPO 与 GEBCO",
    "q": "请给 ETOPO 或 GEBCO 的全球地形水深，我要能拿到格网文件。请分开写出说明页、目录或元数据接口、实际文件或服务入口。目录号如果不能直接取文件，请写明。",
    "time": "423.91s",
    "answer": "目录标识、元数据和实际文件分别核对。",
    "note": "原答所列网址尚未重新验证。导出仅包含资料引用。",
    "period": "评测记录",
    "family": "expert",
    "steps": [
      "核对研究条件",
      "说明页和文件"
    ],
    "type": "records",
    "rows": [
      {
        "name": "ETOPO 2022",
        "role": "目录记录",
        "kind": "资料",
        "spec": "NOAA",
        "status": "仅说明页",
        "access": "仅说明页",
        "detail": "原答所列网址尚未重新验证。导出仅包含资料引用。",
        "source": "地形格网 · 目录记录",
        "line": 32,
        "quote": "DOI（目录号）  ·  `10.25921/fd45-gt74` → https://doi.org/10.25921/fd45-gt74",
        "url": "https://doi.org/10.25921/fd45-gt74",
        "point": null,
        "anchor": "r0",
        "identity": "https://doi.org/10.25921/fd45-gt74"
      },
      {
        "name": "ETOPO 2022",
        "role": "冰面格网",
        "kind": "资料",
        "spec": "30″ · GeoTIFF",
        "status": "文件待核",
        "access": "文件待核",
        "detail": "原答所列网址尚未重新验证。导出仅包含资料引用。",
        "source": "地形格网 · 冰面格网",
        "line": 40,
        "quote": "- 30″ 冰面：`https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO2022/data/30s/30s_surface_elev_gtif/ETOPO_2022_v1_30s_N90W180_surface.tif`",
        "url": "https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO2022/data/30s/30s_surface_elev_gtif/ETOPO_2022_v1_30s_N90W180_surface.tif",
        "point": null,
        "anchor": "p30″ 冰面",
        "identity": "https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO2022/data/30s/30s_surface_elev_gtif/ETOPO_2022_v1_30s_N90W180_surface.tif"
      }
    ],
    "geo": null,
    "rank": 73,
    "body": "<p>下面按你要的三层拆开写：<strong>说明页 / 元数据（目录号） / 真正的文件或服务入口</strong>。先给结论：ETOPO 和 GEBCO 的 <strong>DOI 都是\"目录号\"性质的持久标识，解析到说明页或元数据页，不能直接当文件下载</strong>；要拿到格网，必须走下面列的直链、THREDDS/OPeNDAP 或下载门户。</p>\n<hr/>\n<h2>一、ETOPO 2022（NOAA NCEI）— 推荐，15 角秒全球陆海一体</h2>\n<h3>1) 说明页（产品介绍）</h3>\n<ul>\n<li>https://www.ncei.noaa.gov/products/etopo-global-relief-model</li>\n<li>提供 15″ / 30″ / 60″ 三种分辨率，分 <strong>Ice Surface（冰面）</strong>、<strong>Bedrock（基岩）</strong>、<strong>Geoid（大地水准面）</strong> 版本。</li>\n<li>用户指南（含数据说明、精度、引用）：<br/>\n<code>https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO2022/docs/1.2%20ETOPO%202022%20User%20Guide.pdf</code></li>\n</ul>\n<h3>2) 目录号与元数据接口</h3>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>项</th>\n<th>值</th>\n</tr>\n</thead>\n<tbody>\n<tr class=\"r5-record\" data-i=\"0\" id=\"ref-0\">\n<td>DOI（目录号）@@ROW0@@</td>\n<td><code>10.25921/fd45-gt74</code> → https://doi.org/10.25921/fd45-gt74</td>\n</tr>\n<tr>\n<td>DataCite 元数据 API</td>\n<td>https://api.datacite.org/dois/10.25921/fd45-gt74</td>\n</tr>\n<tr>\n<td>NOAA ISO 元数据记录</td>\n<td>https://data.noaa.gov/metaview/page?xml=NOAA/NESDIS/NGDC/MGG/DEM//iso/xml/etopo_2022.xml</td>\n</tr>\n</tbody>\n</table></div>\n<p>⚠️ **写明：该 DOI 只是目录号。**DataCite 记录里没有 <code>contentUrl</code>/<code>relatedIdentifiers</code> 指向文件，解析后落在 NOAA 元数据页，<strong>不能直接取到格网文件</strong>。</p>\n<h3>3) 实际文件 / 服务入口</h3>\n<p><strong>30″、60″ 有直接文件链接（GeoTIFF）：</strong></p>\n<ul>\n<li class=\"r5-record\" data-i=\"1\" id=\"ref-1\">30″ 冰面：<code>https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO2022/data/30s/30s_surface_elev_gtif/ETOPO_2022_v1_30s_N90W180_surface.tif</code>@@ROW1@@</li>\n<li>30″ 基岩：<code>.../30s/30s_bed_elev_gtif/ETOPO_2022_v1_30s_N90W180_bed.tif</code></li>\n<li>60″ 冰面：<code>.../60s/60s_surface_elev_gtif/ETOPO_2022_v1_60s_N90W180_surface.tif</code></li>\n<li>60″ 基岩：<code>.../60s/60s_bed_elev_gtif/ETOPO_2022_v1_60s_N90W180_bed.tif</code></li>\n</ul>\n<p><strong>15″ 为目录形式（按瓦片/分块存放）：</strong></p>\n<ul>\n<li>冰面 GeoTIFF：<code>https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO2022/data/15s/15s_surface_elev_gtif/</code></li>\n<li>基岩 GeoTIFF：<code>https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO2022/data/15s/15s_bed_elev_gtif/</code></li>\n<li>15″ NetCDF 的 THREDDS 目录：<br/>\n<code>https://www.ngdc.noaa.gov/thredds/catalog/global/ETOPO2022/15s/15s_surface_elev_netcdf/catalog.html</code></li>\n</ul>\n<p><strong>在线裁剪/子集服务（最省事）：</strong></p>\n<ul>\n<li>Grid Extract（框选区域、选分辨率和格式）：https://www.ncei.noaa.gov/maps/grid-extract/</li>\n</ul>\n<p><strong>旧版 ETOPO1（1 角分，仍有大量论文在用）</strong></p>\n<ul>\n<li>说明页：https://www.ngdc.noaa.gov/mgg/global/global.html</li>\n<li>DOI：<code>10.7289/V5C8276M</code></li>\n<li>直接文件目录（NetCDF/GeoTIFF，分 ice_surface / bedrock、grid_registered / cell_registered）：<br/>\n<code>https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO1/data/</code></li>\n</ul>\n<hr/>\n<h2>二、GEBCO_2026（当前版本，15 角秒全球）</h2>\n<blockquote>\n<p>今天是 2026-12，GEBCO 当前年度网格为 <strong>GEBCO_2026</strong>；2025/2024 等旧版页面仍可访问。</p>\n</blockquote>\n<h3>1) 说明页</h3>\n<ul>\n<li>GEBCO_2026 产品页：https://www.gebco.net/data-products-gridded-bathymetry-data/gebco2026-grid</li>\n<li>所有网格产品总览（含历年版本、极区 IBCAO/IBCSO）：https://www.gebco.net/data-products/gridded-bathymetry-data</li>\n<li>规格：15″，43200 行 × 86400 列，NetCDF4（CF-1.6），全球文件约 <strong>7.0 GB</strong>，另有 <strong>TID（数据来源类型）网格约 3.5 GB</strong>；分冰面高程与冰下地形两套。</li>\n</ul>\n<h3>2) 目录号与元数据接口</h3>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-1\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>项</th>\n<th>值</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>DOI（目录号）</td>\n<td><code>10.5285/4f68d5c7-45eb-f999-e063-7086abc036fa</code> → https://doi.org/10.5285/4f68d5c7-45eb-f999-e063-7086abc036fa</td>\n</tr>\n<tr>\n<td>BODC 目录记录</td>\n<td>https://www.bodc.ac.uk/data/published_data_library/catalogue/10.5285/4f68d5c7-45eb-f999-e063-7086abc036fa</td>\n</tr>\n<tr>\n<td>DataCite 元数据 API</td>\n<td>https://api.datacite.org/dois/10.5285/4f68d5c7-45eb-f999-e063-7086abc036fa</td>\n</tr>\n</tbody>\n</table></div>\n<p>⚠️ **写明：该 DOI 同样是目录/引用号，不直接给文件。**DataCite 记录里没有 <code>contentUrl</code>，只解析到 BODC 说明页；真正下载要走下面的 CEDA 直链或 GEBCO 下载门户。</p>\n<h3>3) 实际文件 / 服务入口（CEDA 直链，推荐脚本下载）</h3>\n<p><strong>冰面高程（ice surface elevation）</strong></p>\n<ul>\n<li>netCDF：<code>https://dap.ceda.ac.uk/bodc/gebco/global/gebco_2026/ice_surface_elevation/netcdf/GEBCO_2026.zip?download=1</code></li>\n<li>GeoTIFF：<code>https://dap.ceda.ac.uk/bodc/gebco/global/gebco_2026/ice_surface_elevation/geotiff/gebco_2026_geotiff.zip?download=1</code></li>\n<li>Esri ASCII：<code>https://dap.ceda.ac.uk/bodc/gebco/global/gebco_2026/ice_surface_elevation/esri_ascii_raster/gebco_2026_ascii.zip?download=1</code></li>\n</ul>\n<p><strong>冰下地形/水深（sub-ice topography/bathymetry）</strong></p>\n<ul>\n<li>netCDF：<code>.../gebco_2026/sub_ice_topography_bathymetry/netcdf/GEBCO_2026_sub_ice.zip?download=1</code></li>\n<li>GeoTIFF：<code>.../gebco_2026/sub_ice_topography_bathymetry/geotiff/gebco_2026_sub_ice_topo_geotiff.zip?download=1</code></li>\n</ul>\n<p><strong>TID 来源类型网格</strong></p>\n<ul>\n<li>netCDF：<code>.../gebco_2026/type_identifier_grid/netcdf/gebco_2026_tid.zip?download=1</code></li>\n</ul>\n<p><strong>其他入口</strong></p>\n<ul>\n<li>按区域裁剪下载（选范围/格式，出 netCDF、GeoTIFF、Esri ASCII）：https://download.gebco.net</li>\n<li>CEDA 目录浏览：https://data.ceda.ac.uk/bodc/gebco/global/gebco_2026</li>\n<li><strong>OPeNDAP 子集</strong>：打开对应 netCDF 目录，用 \"extract subset\" 获取数据集 URL（无独立 REST API）。</li>\n<li><strong>WMS 地图服务</strong>：https://www.gebco.net/data-products/gebco-web-services/web-map-service</li>\n<li>使用条款：GEBCO 网格为 <strong>public domain</strong>，可自由使用（需按引用格式致谢）。</li>\n</ul>\n<hr/>\n<h2>三、两者关系与选型</h2>\n<div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-2\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>需求</th>\n<th>选哪个</th>\n<th>入口</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>全球陆海一体 15″，要 shp/tif 分析</td>\n<td><strong>ETOPO 2022</strong></td>\n<td>30″/60″ 直链、15″ 目录、Grid Extract</td>\n</tr>\n<tr>\n<td>以海底地形为主，要来源可信度/质量标识</td>\n<td><strong>GEBCO_2026</strong></td>\n<td>CEDA 直链 + TID 网格</td>\n</tr>\n<tr>\n<td>1 角分老数据、复现旧论文</td>\n<td><strong>ETOPO1</strong></td>\n<td>直接 NetCDF/GeoTIFF 目录</td>\n</tr>\n<tr>\n<td>只想在一小块区域取数</td>\n<td>两者都行</td>\n<td>ETOPO Grid Extract / download.gebco.net</td>\n</tr>\n</tbody>\n</table></div>\n<p>补充：GEBCO 在北极以外以 <strong>SRTM15+ V2.5.5</strong> 为底图融合（OpenTopography，DOI <code>10.5069/g92r3pt9</code>），若你要的是\"SRTM15+ 本身\"而非 GEBCO 汇编，可单独取该数据集。</p>\n<hr/>\n<h2>四、站内断言库中可对应的实体键（便于继续检索用法/证据）</h2>\n<ul>\n<li>ETOPO 2022 15″：<code>doi:10.25921/fd45-gt74</code>（63 篇用法）</li>\n<li>ETOPO1 1′：<code>doi:10.7289/v5c8276m</code>（788 篇用法）</li>\n<li>GEBCO_2022：<code>doi:10.5285/e0f0bb80-ab44-2739-e053-6c86abc0289c</code>（60 篇用法）</li>\n<li>SRTM15+ V2.5.5：<code>doi:10.5069/g92r3pt9</code></li>\n</ul>\n<blockquote>\n<p>注意：这些 ds_key 在站内是<strong>元数据实体</strong>，用于查用法/论文证据；它们本身不含文件，取文件仍用上面第一、二节的直链或服务。</p>\n</blockquote>\n<p>如果需要，我可以再给你一段可直接跑的下载/校验脚本（含断点续传、解压后读取 NetCDF 变量名与范围检查）。</p>\n",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "原答所列网址尚未重新验证。导出仅包含资料引用。",
    "loc": [
      0,
      0,
      0
    ],
    "countTables": 3
  },
  "1367": {
    "id": "1367",
    "label": "沉积物目录",
    "title": "同域名的不同数据",
    "scope": "海洋沉积物",
    "q": "PANGAEA 或 NOAA NCEI 上和海洋沉积物有关的记录很多。请列出若干条真正不同的数据集，并说明为什么不能因为网址同属 `pangaea.de` 或 `ncei.noaa.gov` 就合并成一条。",
    "time": "105.01s",
    "answer": "同一个资料库收录了不同岩芯和网格。按持久标识与对象类型分开核对。",
    "note": "同域名不能作为合并依据。集合与子记录各自保留身份。",
    "period": "评测记录",
    "family": "expert",
    "steps": [
      "核对研究条件",
      "同域名的不同数据"
    ],
    "type": "records",
    "rows": [
      {
        "name": "PS97/72-1",
        "role": "多指标记录",
        "kind": "资料",
        "spec": "PANGAEA · 952279",
        "status": "条目待核",
        "access": "条目待核",
        "detail": "同域名不能作为合并依据。集合与子记录各自保留身份。",
        "source": "PANGAEA · 952279",
        "line": 29,
        "quote": "1  ·  PS97/72-1 岩芯多指标记录](https://doi.pangaea.de/10.1594/PANGAEA.952279)  ·  `doi:10.1594/PANGAEA.952279`  ·  单根岩芯；Collection（含 4 个子数据集）  ·  Bransfield Strait，约 62.0°S、56.06°W；1012 cm，约 13.8 ka 至今  ·  14C 年龄、TOC、生物硅、C/N、δ¹³C、BIT、IPSO25、硅藻组合",
        "url": "https://doi.org/10.1594/PANGAEA.952279",
        "point": null,
        "anchor": "r0",
        "identity": "https://doi.org/10.1594/PANGAEA.952279"
      },
      {
        "name": "GeoB16224-1",
        "role": "微炭屑",
        "kind": "资料",
        "spec": "PANGAEA · 968665",
        "status": "条目待核",
        "access": "条目待核",
        "detail": "同域名不能作为合并依据。集合与子记录各自保留身份。",
        "source": "PANGAEA · 968665",
        "line": 30,
        "quote": "2  ·  GeoB16224-1 微炭屑记录](https://doi.pangaea.de/10.1594/PANGAEA.968665)  ·  `doi:10.1594/PANGAEA.968665`  ·  单根岩芯；点状序列  ·  6.65°N、52.09°W，水深 2510 m；约 25–12.5 cal ka BP 及 6.2–4.9 cal ka BP  ·  微炭屑浓度、颗粒通量、面积通量",
        "url": "https://doi.org/10.1594/PANGAEA.968665",
        "point": null,
        "anchor": "r1",
        "identity": "https://doi.org/10.1594/PANGAEA.968665"
      },
      {
        "name": "南大洋 24 根岩芯",
        "role": "海冰汇编",
        "kind": "资料",
        "spec": "PANGAEA · 943275",
        "status": "条目待核",
        "access": "条目待核",
        "detail": "同域名不能作为合并依据。集合与子记录各自保留身份。",
        "source": "PANGAEA · 943275",
        "line": 31,
        "quote": "3  ·  南大洋 24 根岩芯海冰记录集成](https://doi.pangaea.de/10.1594/PANGAEA.943275)  ·  `doi:10.1594/PANGAEA.943275`  ·  多岩芯合成/汇编  ·  南大洋，约 151°W–160°E、61.8°S–43.7°S；近 15 万年  ·  FCC（F. curta + F. cylindrus）、冬季海冰浓度 WSIC、海冰持续期 SID",
        "url": "https://doi.org/10.1594/PANGAEA.943275",
        "point": null,
        "anchor": "r2",
        "identity": "https://doi.org/10.1594/PANGAEA.943275"
      },
      {
        "name": "南大洋古水深",
        "role": "时间切片",
        "kind": "资料",
        "spec": "PANGAEA · 918663",
        "status": "条目待核",
        "access": "条目待核",
        "detail": "同域名不能作为合并依据。集合与子记录各自保留身份。",
        "source": "PANGAEA · 918663",
        "line": 32,
        "quote": "4  ·  南大洋古水深与沉积厚度](https://doi.pangaea.de/10.1594/PANGAEA.918663)  ·  `doi:10.1594/PANGAEA.918663`  ·  网格 + 时间切片模型  ·  环南极南大洋，0.1°×0.1°；34、27、24、21、14、10.5、5、2.6、0.65 Ma  ·  古水深网格、前/后 34 Ma 沉积厚度",
        "url": "https://doi.org/10.1594/PANGAEA.918663",
        "point": null,
        "anchor": "r3",
        "identity": "https://doi.org/10.1594/PANGAEA.918663"
      },
      {
        "name": "西南极沉积厚度",
        "role": "静态网格",
        "kind": "资料",
        "spec": "PANGAEA · 835589",
        "status": "条目待核",
        "access": "条目待核",
        "detail": "同域名不能作为合并依据。集合与子记录各自保留身份。",
        "source": "PANGAEA · 835589",
        "line": 33,
        "quote": "5  ·  西南极近海总沉积厚度网格](https://doi.pangaea.de/10.1594/PANGAEA.835589)  ·  `doi:10.1594/PANGAEA.835589`  ·  静态网格（NetCDF）  ·  Ross Sea、Amundsen Sea、Bellingshausen Sea  ·  总沉积厚度，及与 NGDC 5′ 全球网格的拼接结果",
        "url": "https://doi.org/10.1594/PANGAEA.835589",
        "point": null,
        "anchor": "r4",
        "identity": "https://doi.org/10.1594/PANGAEA.835589"
      }
    ],
    "geo": null,
    "rank": 74,
    "body": "<h2>先给结论</h2>\n<p><strong>不能按域名合并。</strong> <code>pangaea.de</code> 和 <code>ncei.noaa.gov</code> 是<strong>数据仓储（archive/repository）<strong>的域名，不是数据集的标识。一个仓储里可以有几十万条彼此独立、各有 DOI/accession 的数据集；判断两条记录是否同一条，要看</strong>持久标识符、版本、数据对象粒度、变量集合、时空覆盖和血缘关系</strong>，而不是看主机名。</p>\n<p>下面给出 7 条主题同为“海洋沉积物”、但确实是不同数据对象的记录（元数据经断言库 DataCite/Crossref 记录核验；批量下载前建议在 landing page 再核对版本与许可）。</p>\n<hr/>\n<h2>一、7 条彼此独立的数据集</h2>\n<button aria-label=\"在画布展开表格 1\" class=\"rc-link r6-expand\" data-r=\"raw:0\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>#</th>\n<th>数据集（官方入口）</th>\n<th>持久标识</th>\n<th>对象类型</th>\n<th>时空覆盖</th>\n<th>核心内容</th>\n</tr>\n</thead>\n<tbody>\n<tr class=\"r5-record\" data-i=\"0\" id=\"ref-0\">\n<td>1</td>\n<td><a href=\"https://doi.pangaea.de/10.1594/PANGAEA.952279\" rel=\"noopener noreferrer\" target=\"_blank\">PS97/72-1 岩芯多指标记录</a>@@ROW0@@</td>\n<td><code>doi:10.1594/PANGAEA.952279</code></td>\n<td>单根岩芯；Collection（含 4 个子数据集）</td>\n<td>Bransfield Strait，约 62.0°S、56.06°W；1012 cm，约 13.8 ka 至今</td>\n<td>14C 年龄、TOC、生物硅、C/N、δ¹³C、BIT、IPSO25、硅藻组合</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"1\" id=\"ref-1\">\n<td>2</td>\n<td><a href=\"https://doi.pangaea.de/10.1594/PANGAEA.968665\" rel=\"noopener noreferrer\" target=\"_blank\">GeoB16224-1 微炭屑记录</a>@@ROW1@@</td>\n<td><code>doi:10.1594/PANGAEA.968665</code></td>\n<td>单根岩芯；点状序列</td>\n<td>6.65°N、52.09°W，水深 2510 m；约 25–12.5 cal ka BP 及 6.2–4.9 cal ka BP</td>\n<td>微炭屑浓度、颗粒通量、面积通量</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"2\" id=\"ref-2\">\n<td>3</td>\n<td><a href=\"https://doi.pangaea.de/10.1594/PANGAEA.943275\" rel=\"noopener noreferrer\" target=\"_blank\">南大洋 24 根岩芯海冰记录集成</a>@@ROW2@@</td>\n<td><code>doi:10.1594/PANGAEA.943275</code></td>\n<td>多岩芯<strong>合成/汇编</strong></td>\n<td>南大洋，约 151°W–160°E、61.8°S–43.7°S；近 15 万年</td>\n<td>FCC（F. curta + F. cylindrus）、冬季海冰浓度 WSIC、海冰持续期 SID</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"3\" id=\"ref-3\">\n<td>4</td>\n<td><a href=\"https://doi.pangaea.de/10.1594/PANGAEA.918663\" rel=\"noopener noreferrer\" target=\"_blank\">南大洋古水深与沉积厚度</a>@@ROW3@@</td>\n<td><code>doi:10.1594/PANGAEA.918663</code></td>\n<td><strong>网格 + 时间切片模型</strong></td>\n<td>环南极南大洋，0.1°×0.1°；34、27、24、21、14、10.5、5、2.6、0.65 Ma</td>\n<td>古水深网格、前/后 34 Ma 沉积厚度</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"4\" id=\"ref-4\">\n<td>5</td>\n<td><a href=\"https://doi.pangaea.de/10.1594/PANGAEA.835589\" rel=\"noopener noreferrer\" target=\"_blank\">西南极近海总沉积厚度网格</a>@@ROW4@@</td>\n<td><code>doi:10.1594/PANGAEA.835589</code></td>\n<td><strong>静态网格</strong>（NetCDF）</td>\n<td>Ross Sea、Amundsen Sea、Bellingshausen Sea</td>\n<td>总沉积厚度，及与 NGDC 5′ 全球网格的拼接结果</td>\n</tr>\n<tr>\n<td>6</td>\n<td><a href=\"https://www.ncei.noaa.gov/access/metadata/landing-page/bin/iso?id=gov.noaa.ngdc.mgg.geology:G02094\" rel=\"noopener noreferrer\" target=\"_blank\">Deck41 表层海底沉积物描述库</a></td>\n<td><code>doi:10.7289/V5VD6WCZ</code>；NCEI <code>G02094</code></td>\n<td><strong>样点编目 + 定性描述</strong></td>\n<td>全球；36,401 个表层样；资料截至 1975 年前后</td>\n<td>主导/次要岩性、采样器、船次、水深、位置</td>\n</tr>\n<tr>\n<td>7</td>\n<td><a href=\"https://www.ncei.noaa.gov/access/metadata/landing-page/bin/iso?id=gov.noaa.ngdc.mgg.geology:G00028\" rel=\"noopener noreferrer\" target=\"_blank\">IMLGS 海洋与湖泊地质样品索引</a></td>\n<td><code>doi:10.7289/V5H41PB8</code>；NCEI <code>G00028</code></td>\n<td><strong>样品索引（元数据）</strong></td>\n<td>全球；228,785 个岩芯、抓斗、拖网、钻孔</td>\n<td>样品位置、船次、取样器、岩芯长度、保存方式、PI</td>\n</tr>\n</tbody>\n</table></div>\n<p>来源与依据</p>\n<p>来源与依据</p>\n<h3>分组看差异更清楚</h3>\n<ul>\n<li><strong>点位观测（1、2）</strong>：都是“海洋沉积物岩芯”，但分属不同航次、不同海区、不同指标、不同论文。仅“都是岩芯”不足以合并。</li>\n<li><strong>区域合成（3）</strong>：它不是一根岩芯，而是 24 根岩芯的<strong>二次汇编</strong>；与 1、2 是“汇编 vs 原始”的关系，合并会造成重复计数。</li>\n<li><strong>网格产品（4、5）</strong>：一个是带 9 个地质时间切片的古水深/厚度模型，一个是静态厚度网格；与点位数据不是同一数据模型，无法按行合并。</li>\n<li><strong>编目/索引（6、7）</strong>：Deck41 是<strong>定性岩性描述</strong>，IMLGS 是<strong>样品存在性与位置索引</strong>（大多不含测量值）。它们回答的是“哪里有样品/是什么沉积物”，不是“某指标随时间怎么变”。</li>\n</ul>\n<hr/>\n<h2>二、为什么不能因为域名相同就合并</h2>\n<ol>\n<li>\n<p><strong>标识符才是数据集身份。</strong> PANGAEA 每条记录有独立 DOI（<code>10.1594/PANGAEA.xxxxxx</code>），NCEI 每条有独立 accession/ISO 元数据号（如 <code>G02094</code>、<code>G00028</code>）。这些标识符各自可被引用、各有元数据、许可和校验值；域名只是承载它们的公共基础设施。</p>\n</li>\n<li>\n<p><strong>仓储内部存在明确层级。</strong> <code>repository → collection → dataset → file/granule</code>。例如 952279 本身是 Collection（含 4 个子数据集）；943275 又是 24 根岩芯的汇编。按域名合并会把“父集合、子数据集、单文件”压成一条，层级和语义全部丢失。</p>\n</li>\n<li>\n<p><strong>数据模型不同，不能简单求并集。</strong> 点状时间序列（1、2）、区域网格（4、5）、样品索引表（6、7）字段结构完全不同。合并后既不能做统一查询，也不能做统一统计。</p>\n</li>\n<li>\n<p><strong>时空基准不同，合并会制造虚假可比性。</strong> 单点 62°S 的 13.8 ka 记录、环南极 0.1° 的 34 Ma 切片、全球 36,401 个表层样，覆盖范围、分辨率、时间轴都不同；放在一条记录里会暗示它们可以直接比较。</p>\n</li>\n<li>\n<p><strong>版本必须保留。</strong> 同类产品常有 v2/v3 或多版本更新；合并会抹掉“论文实际用了哪一版”，破坏可复现性。</p>\n</li>\n<li>\n<p><strong>许可与引用义务不同。</strong> 例如 835589 是 CC BY-SA 3.0，952279 是 CC BY 4.0，NCEI 多为公共领域但要求引用 accession。合并后无法正确履行署名/相同方式共享义务。</p>\n</li>\n<li>\n<p><strong>血缘与独立性会被破坏。</strong> 943275 汇编已有岩芯，Deck41 来自 1975 年前的实验室报告，GlobSed 汇总 ODP/DSDP 与地震资料。这些是“派生/汇编”关系；按域名合并会把原始数据与汇编数据混为一谈，导致重复计数和循环依赖。</p>\n</li>\n</ol>\n<hr/>\n<h2>三、什么情况下“可以合并/应当关联”</h2>\n<p>合并的正确依据是<strong>同一持久标识符、同一内容血缘、明确的版本关系</strong>，而不是域名：</p>\n<ul>\n<li><strong>跨仓储镜像</strong>：同一 DOI/产品被 PANGAEA 与 NCEI 同时分发，应建“镜像”关系，保留主记录。</li>\n<li><strong>父子/集合关系</strong>：如 952279 与其 4 个子数据集，应建 parent–child，而不是压平。</li>\n<li><strong>版本关系</strong>：同一产品的 v2 与 v3（例如 NCEI 的 Total Sediment Thickness v2 与 GlobSed v3，站内分别对应 id 5916 和 id 5926）应建“旧版—新版”关系，而不是两条互不相关的记录，也不能与 PANGAEA 的岩芯数据合并。</li>\n</ul>\n<p>来源与依据</p>\n<hr/>\n<h2>四、落地建议：去重键怎么设</h2>\n<ol>\n<li><strong>一级键</strong>：规范化 DOI / NCEI accession / ISO 元数据号，精确匹配即同一数据集。</li>\n<li><strong>二级判定</strong>（仅当一级键不同）：比较变量清单、bbox、时间范围、空间分辨率、文件校验和；高重合才判为疑似镜像或版本。</li>\n<li><strong>数据模型分层</strong>：把 <code>repository</code> 作为属性字段，把 <code>dataset_id</code> 作为主键；保留 <code>parent_id</code>、<code>version_of</code>、<code>is_compilation_of</code> 三类关系。</li>\n<li><strong>不要用域名、标题关键词或“都是沉积物”做合并规则</strong>——这三者只能用于召回候选，不能用于判定同一性。</li>\n</ol>\n<p>如果你在做站内目录的去重，我可以按上述键帮你把这批记录整理成一张带 <code>parent/version/mirror</code> 关系的清单。</p>\n",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "同域名不能作为合并依据。集合与子记录各自保留身份。",
    "loc": [
      0,
      0,
      0
    ],
    "countTables": 1
  },
  "1370": {
    "id": "1370",
    "label": "航次文件",
    "title": "入口未知",
    "scope": "航次资料",
    "q": "某个航次重磁或水深页面同时给了文件清单、导航或映射表，以及多个数据文件或子目录。请指出哪一个入口代表整份数据，整份包含什么。清单和映射表请标为辅助。若只能确认其中一部分、整份入口不确定，请写未知，并说明已知的是哪一部分。",
    "time": "552.43s",
    "answer": "",
    "note": "",
    "period": "评测记录",
    "family": "expert",
    "steps": [
      "核对研究条件",
      "入口未知"
    ],
    "type": "read",
    "rows": [],
    "geo": null,
    "rank": 75,
    "body": "<p><strong>结论：整份数据的入口——未知。</strong></p>\n<p>题面没有给出页面 URL、航次号或具体条目名称，只描述了页面结构，因此无法把某一个具体入口确认为“整份数据”。按你的要求，下面区分“已能确认”和“不能确认”。</p>\n<h3>已知（可确认的部分）</h3>\n<ul>\n<li><strong>文件清单</strong>：辅助。它只是索引/目录，列出有哪些文件，本身不是数据实体。</li>\n<li><strong>导航或映射表</strong>：辅助。导航文件（时间、位置）或字段/文件映射表属于说明性、索引性材料；除非页面明确把它作为唯一数据载体，否则不应视为整份数据。</li>\n<li><strong>多个数据文件或子目录</strong>：这些是分项/组成部分（如按水深、重力、磁力、测线或分段组织），单看某一个文件或子目录只代表整份数据的一部分。</li>\n</ul>\n<h3>判定“整份数据”的通用规则</h3>\n<p>这类页面上，代表整份数据的应是<strong>航次/数据集级别的入口</strong>，通常为以下之一：</p>\n<ol>\n<li>目录页中的<strong>航次级顶层目录</strong>；</li>\n<li>数据页中的<strong>航次级数据包</strong>（<code>.zip</code>/<code>.tar</code> 等）；</li>\n<li>数据集记录页的 <strong>“全部文件 / Download all”</strong> 入口。</li>\n</ol>\n<p>它应当能覆盖该航次的水深、重力、磁力等全部数据及必要导航，而不是只覆盖某一类文件。</p>\n<h3>若该页是 MGD77 / Marine Trackline Geophysical 类型</h3>\n<p>则整份入口是该<strong>航次/leg 的 MGD77 交换格式文件</strong>（不是按数据类型拆开的单个文件）：</p>\n<ul>\n<li><strong>Header record</strong>：说明数据内容与结构（相当于字段映射/说明）；</li>\n<li><strong>Data records</strong>：水深、磁力、重力、地震炮点导航，均带时间与位置；</li>\n<li>以及该航次内随航次变化的文档。</li>\n</ul>\n<p>此时“文件清单”和“导航/映射表”都只是辅助，具体航次名与文件名仍属未知。</p>\n<p>如果你能补充页面链接、截图或航次编号，我可以把“整份入口”的具体名称和它包含的文件逐项确认。</p>\n",
    "ask": "使用这些资料前还需核对什么？",
    "reply": ""
  },
  "1372": {
    "id": "1372",
    "label": "访问条件",
    "title": "核对下载权限",
    "scope": "地学数据入口",
    "q": "请各找一个地学实例并说明获取状态。第一，说明页能打开，文件也能直接下载。第二，说明页能打开，但数据要注册、审批或登录，例如地质云或国家地震数据中心一类。第三，说明页打不开，需要判断数据是否还在别处。",
    "time": "596.43s",
    "answer": "说明页、登录页和实际文件要分开判断。",
    "note": "以下仅为原答记录的访问状态，当前可用性尚未核查。",
    "period": "评测记录",
    "family": "expert",
    "steps": [
      "核对研究条件",
      "核对下载权限"
    ],
    "type": "records",
    "rows": [
      {
        "name": "GLiM",
        "role": "访问核对",
        "kind": "资料",
        "spec": "评测快照",
        "status": "原答可下载",
        "access": "原答可下载",
        "detail": "以下仅为原答记录的访问状态，当前可用性尚未核查。",
        "source": "访问条件 · 访问核对",
        "line": 21,
        "quote": "1  ·  说明页可开、文件可直下  ·  PANGAEA 全球岩性图 GLiM  ·  200  ·  200，zip 38,670 B  ·  开放直取",
        "url": "",
        "point": null,
        "anchor": "r0",
        "identity": "1372/21/GLiM",
        "inText": true
      },
      {
        "name": "活动构造数据库",
        "role": "访问核对",
        "kind": "资料",
        "spec": "评测快照",
        "status": "需要登录",
        "access": "需要登录",
        "detail": "以下仅为原答记录的访问状态，当前可用性尚未核查。",
        "source": "访问条件 · 访问核对",
        "line": 22,
        "quote": "2  ·  说明页可开、下载要登录  ·  国家地震科学数据中心·活动构造数据库  ·  200  ·  返回登录页  ·  目录开放、数据受限",
        "url": "",
        "point": null,
        "anchor": "r1",
        "identity": "1372/22/活动构造数据库",
        "inText": true
      },
      {
        "name": "WESTDC",
        "role": "访问核对",
        "kind": "资料",
        "spec": "评测快照",
        "status": "入口已变更",
        "access": "入口已变更",
        "detail": "以下仅为原答记录的访问状态，当前可用性尚未核查。",
        "source": "访问条件 · 访问核对",
        "line": 23,
        "quote": "3  ·  说明页打不开  ·  寒区旱区科学数据中心 WESTDC  ·  域名解析失败  ·  已迁至 TPDC/NCDC  ·  数据仍在别处",
        "url": "",
        "point": null,
        "anchor": "r2",
        "identity": "1372/23/WESTDC",
        "inText": true
      }
    ],
    "geo": null,
    "rank": 76,
    "body": "<p>以下三个地学实例，均为 <strong>2026-12-10 在本机实测</strong>的结果（状态码、字节数都是真实返回，并非记忆）。先给总览：</p>\n<button aria-label=\"在画布展开表格 1\" class=\"rc-link r6-expand\" data-r=\"raw:0\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>#</th>\n<th>状态类型</th>\n<th>实例</th>\n<th>说明页</th>\n<th>数据文件</th>\n<th>结论</th>\n</tr>\n</thead>\n<tbody>\n<tr class=\"r5-record\" data-i=\"0\" id=\"ref-0\">\n<td>1</td>\n<td>说明页可开、文件可直下@@ROW0@@</td>\n<td>PANGAEA 全球岩性图 <button aria-label=\"预览 GLiM\" class=\"rc-inline r6-title\" data-i=\"0\" data-r=\"inline:0\" type=\"button\">GLiM</button></td>\n<td>200</td>\n<td>200，zip 38,670 B</td>\n<td>开放直取</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"1\" id=\"ref-1\">\n<td>2</td>\n<td>说明页可开、下载要登录@@ROW1@@</td>\n<td>国家地震科学数据中心·<button aria-label=\"预览 活动构造数据库\" class=\"rc-inline r6-title\" data-i=\"1\" data-r=\"inline:1\" type=\"button\">活动构造数据库</button></td>\n<td>200</td>\n<td>返回登录页</td>\n<td>目录开放、数据受限</td>\n</tr>\n<tr class=\"r5-record\" data-i=\"2\" id=\"ref-2\">\n<td>3</td>\n<td>说明页打不开@@ROW2@@</td>\n<td>寒区旱区科学数据中心 <button aria-label=\"预览 WESTDC\" class=\"rc-inline r6-title\" data-i=\"2\" data-r=\"inline:2\" type=\"button\">WESTDC</button></td>\n<td>域名解析失败</td>\n<td>已迁至 TPDC/NCDC</td>\n<td>数据仍在别处</td>\n</tr>\n</tbody>\n</table></div>\n<hr/>\n<h2>一、说明页能打开，文件也能直接下载</h2>\n<p><strong>实例：Global Lithological Map Database v1.0（GLiM，全球 0.5° 岩性图）— Hartmann &amp; Moosdorf，PANGAEA</strong></p>\n<ul>\n<li>说明页：<code>https://doi.pangaea.de/10.1594/PANGAEA.788537</code> → <strong>HTTP 200</strong>，页面含标题、作者、DOI、许可证 <strong>CC-BY-3.0</strong>，并显示 \"Not logged in\"（登录只是可选项）。</li>\n<li>数据文件：页面 \"Download dataset\" 指向 <code>https://hdl.handle.net/10013/epic.39939.d001</code>，实测 302 → <code>https://epic.awi.de/31092/1/hartmann-moosdorf_2012.zip</code> → <strong>HTTP 200，application/zip，Content-Length 38,670 B</strong>，<code>Content-Disposition: inline; filename=hartmann-moosdorf_2012.zip</code>。</li>\n<li>全程不带 cookie、不登录即可拿到压缩包。</li>\n</ul>\n<p><strong>获取状态：开放直取。</strong> 说明页与文件是两条独立可验证的链路，属于最理想的一类。</p>\n<hr/>\n<h2>二、说明页能打开，但数据要注册/登录/审批</h2>\n<p><strong>实例：中国大陆 1/400 万中国活动构造空间数据库 — 国家地震科学数据中心（中国地震台网中心）</strong></p>\n<ul>\n<li>首页 <code>https://data.earthquake.cn/</code> → <strong>HTTP 200</strong>；页头有\"登录 / 注册\"。</li>\n<li>元数据页（<code>report.shtml?PAGEID=datasourcelist&amp;dt=ff8080826e16801d016eb119cb350006</code>）→ <strong>HTTP 200</strong>，可读：数据量 1.0 MB、访问量 34,375、\"数据共享方式：在线下载\"、数据摘要完整。</li>\n<li>点\"在线下载\"访问 <code>.../report.shtml?PAGEID=resourcedownload&amp;dtid=...</code> → 返回的是 <strong>8,140 B 的登录表单</strong>（\"用户登录 / 立即注册\"），<strong>不是文件</strong>。</li>\n</ul>\n<p><strong>获取状态：目录层开放、数据层需账号。</strong> 注意页面上写着\"在线下载\"，但实际是\"登录后在线下载\"——这正是最容易误判的一类。该站部分数据还涉及实名与数据申请审批（页面出现\"数据申请者\"等表述）。</p>\n<blockquote>\n<p>同类站点：<strong>地质云</strong> <code>geocloud.cgs.gov.cn</code> 也属于这一类（注册 + 实名认证后才可下载）。本机到该站的 TLS 握手被 OpenSSL 以 \"unsafe legacy renegotiation\" 拒绝（服务端启用了旧式重协商），页面状态未能直接核验，故正文以国家地震科学数据中心为例。</p>\n</blockquote>\n<hr/>\n<h2>三、说明页打不开，需要判断数据是否还在别处</h2>\n<p><strong>实例：寒区旱区科学数据中心（WESTDC），<code>westdc.westgis.ac.cn</code></strong></p>\n<p><strong>第一步：确认\"打不开\"的性质（不是 404）</strong></p>\n<ul>\n<li>本地解析无记录；Google DoH 与阿里 DoH 均返回 <strong>SERVFAIL</strong>，附注 <code>Name servers did not respond [210.77.68.240]</code> —— 是<strong>权威 DNS 失联、域名委派失效</strong>，不是页面被删。</li>\n<li><code>http://</code> 与 <code>https://</code> 均返回 <strong>000</strong>（15–20 s 超时）。</li>\n<li>Wayback：最近快照 <code>20200210233447</code> 状态 200 → 站点在 2020 年前正常，此后停摆。</li>\n</ul>\n<p><strong>第二步：顺着 DOI 和机构继承关系找下落（都实测过）</strong></p>\n<ol>\n<li><strong>CMFD（中国区域地面气象要素驱动数据集）</strong> 的 DOI <code>10.11888/AtmosphericPhysics.tpe.249369.file</code>：doi.org Handle API 返回的 URL 为 <code>http://data.tpdc.ac.cn/en/data/8028b944-daaa-4511-8769-965612652c49</code>，直接访问 <strong>HTTP 200</strong> —— 数据已迁到<strong>国家青藏高原科学数据中心（TPDC）</strong>。</li>\n<li><strong>机构继承站</strong> <code>https://www.ncdc.ac.cn/</code> → <strong>HTTP 200</strong>，标题\"国家冰川冻土沙漠科学数据中心\"（WESTDC 同属中科院寒旱所体系）。例如其上的\"三江源逐日雪深数据集（1980–2020 年）\"，DOI <code>10.12072/ncdc.nieer-snow.db6816.2025</code>，共享方式标注\"<strong>登录获取</strong>\"。</li>\n</ol>\n<p><strong>获取状态：原说明页不可用，但数据仍在世</strong>，改由 TPDC / NCDC 提供，且访问方式变为注册登录。这类情况不能简单记为\"数据丢失\"，应记为\"<strong>迁移 + 获取条件变化</strong>\"。</p>\n<hr/>\n<h2>可复用的判断流程</h2>\n<ol>\n<li><code>curl -I</code> 看状态码：<code>000</code> 是连接层问题，<code>404</code> 是资源没了，<code>403</code> 是权限问题，三者处置完全不同。</li>\n<li>查 DNS（DoH）：区分\"网站挂了\"与\"域名废了\"。</li>\n<li>查 Wayback：确认它曾经存在、何时消失。</li>\n<li>用 DOI/Handle 解析 + 搜机构继承站，确认是否迁移。</li>\n<li><strong>对目标文件本身发一次 GET</strong>，不要只看页面文字——第二类实例就是\"页面写在线下载、实际跳登录\"。</li>\n</ol>\n<blockquote>\n<p>说明：以上为 2026-12-10 本环境的实测快照；部分国内站点对 IP/网络环境敏感（如 NCDC 需强制 HTTP/1.1 才能连上），换网络复测可能有差异，引用时以当日实际返回为准。</p>\n</blockquote>\n",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "以下仅为原答记录的访问状态，当前可用性尚未核查。",
    "loc": [
      0,
      0,
      0
    ],
    "countTables": 1
  },
  "1374": {
    "id": "1374",
    "label": "热流与地形",
    "title": "逐字段核对",
    "scope": "全球热流、Moho 与地形",
    "q": "比较一套全球热流、一套 Moho 深度、一套地形数据的空间范围、空间分辨率、时间范围和许可。页面没写的标未知。两个页面说法不一致的，并列两边的原句，不要合成一个确定值。",
    "time": "498.08s",
    "answer": "点资料列名下方的「依据」查看原文。没有给出的字段保留未知。",
    "note": "比较各列时分清点位汇编与规则栅格。页面冲突保留各自说法。",
    "period": "评测记录",
    "family": "expert",
    "steps": [
      "核对研究条件",
      "逐字段核对"
    ],
    "type": "records",
    "rows": [
      {
        "name": "GHFDB 2024",
        "role": "空间分辨率",
        "kind": "资料",
        "spec": "点位汇编",
        "status": "分辨率未知",
        "access": "分辨率未知",
        "detail": "比较各列时分清点位汇编与规则栅格。页面冲突保留各自说法。",
        "source": "热流与地形 · 空间分辨率",
        "line": 28,
        "quote": "空间分辨率  ·  未知（GFZ/DataCite 页面未写栅格分辨率；该库是 91,182 条热流数据的汇编，不是规则栅格）  ·  1°×1°。页面为 “This new model is specified on a 1x1 degree grid.”，并称其按 “1x1-degree cells” 组织  ·  1 弧分。页面为 “Cell size for ETOPO1 is 1 arc-minute.”，网格 “21601 cells by 10801 cells”",
        "url": "",
        "point": null,
        "anchor": "h1",
        "identity": "1374/28/GHFDB 2024"
      },
      {
        "name": "CRUST1.0",
        "role": "空间分辨率",
        "kind": "资料",
        "spec": "1° 网格",
        "status": "待核原页",
        "access": "待核原页",
        "detail": "比较各列时分清点位汇编与规则栅格。页面冲突保留各自说法。",
        "source": "热流与地形 · 空间分辨率",
        "line": 28,
        "quote": "空间分辨率  ·  未知（GFZ/DataCite 页面未写栅格分辨率；该库是 91,182 条热流数据的汇编，不是规则栅格）  ·  1°×1°。页面为 “This new model is specified on a 1x1 degree grid.”，并称其按 “1x1-degree cells” 组织  ·  1 弧分。页面为 “Cell size for ETOPO1 is 1 arc-minute.”，网格 “21601 cells by 10801 cells”",
        "url": "",
        "point": null,
        "anchor": "h2",
        "identity": "1374/28/CRUST1.0",
        "inText": true
      },
      {
        "name": "ETOPO1",
        "role": "空间分辨率",
        "kind": "资料",
        "spec": "地形格网",
        "status": "待核原页",
        "access": "待核原页",
        "detail": "比较各列时分清点位汇编与规则栅格。页面冲突保留各自说法。",
        "source": "热流与地形 · 空间分辨率",
        "line": 28,
        "quote": "空间分辨率  ·  未知（GFZ/DataCite 页面未写栅格分辨率；该库是 91,182 条热流数据的汇编，不是规则栅格）  ·  1°×1°。页面为 “This new model is specified on a 1x1 degree grid.”，并称其按 “1x1-degree cells” 组织  ·  1 弧分。页面为 “Cell size for ETOPO1 is 1 arc-minute.”，网格 “21601 cells by 10801 cells”",
        "url": "",
        "point": null,
        "anchor": "h3",
        "identity": "1374/28/ETOPO1",
        "inText": true
      }
    ],
    "geo": null,
    "rank": 77,
    "body": "<p>先说明比较对象：你没有给出具体产品名，我按全球地球物理中最常配套的三套数据来比较（如果你指的是其他版本，见最后一段）：</p>\n<ul>\n<li><strong>全球热流</strong>：IHFC《The Global Heat Flow Database: Release 2024》，GFZ Data Services，DOI <code>10.5880/fidgeo.2024.014</code></li>\n<li><strong>Moho 深度</strong>：<strong>CRUST1.0</strong> 全球地壳模型中的 Moho 界面深度（Laske et al. 2013），UCSD/REM</li>\n<li><strong>地形</strong>：<strong>ETOPO1</strong> 1 弧分全球 relief 模型，NOAA/NCEI，DOI <code>10.7289/V5C8276M</code></li>\n</ul>\n<h2>对比表</h2>\n<button aria-label=\"在画布展开表格 1\" class=\"rc-link r6-expand\" data-r=\"raw:0\" type=\"button\">展开表格 ↗</button><div aria-label=\"原答表格，可横向滚动\" class=\"rc-raw\" id=\"raw-0\" tabindex=\"0\"><table>\n<thead>\n<tr>\n<th>项目</th>\n<th class=\"r5-record\" data-i=\"0\" id=\"ref-0\">全球热流（GHFDB Release 2024）@@ROW0@@</th>\n<th class=\"r5-record\" data-i=\"1\" id=\"ref-1\">Moho 深度（<button aria-label=\"预览 CRUST1.0\" class=\"rc-inline r6-title\" data-i=\"1\" data-r=\"inline:1\" type=\"button\">CRUST1.0</button>）@@ROW1@@</th>\n<th class=\"r5-record\" data-i=\"2\" id=\"ref-2\">地形（<button aria-label=\"预览 ETOPO1\" class=\"rc-inline r6-title\" data-i=\"2\" data-r=\"inline:2\" type=\"button\">ETOPO1</button>）@@ROW2@@</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td><strong>空间范围</strong></td>\n<td>全球。DataCite 记录给出 bbox <code>[-180, -90, 180, 90]</code>，地点写作 “Global dataset”</td>\n<td>全球。页面标题为 “A New Global Crustal Model at 1x1 Degrees”</td>\n<td>全球。NCEI ISO 页面给出的范围为 “West: -180.00 / East: 180.00 / South: -90.00 / North: 90.00”</td>\n</tr>\n<tr>\n<td><strong>空间分辨率</strong></td>\n<td><strong>未知</strong>（GFZ/DataCite 页面未写栅格分辨率；该库是 91,182 条热流数据的汇编，不是规则栅格）</td>\n<td><strong>1°×1°</strong>。页面为 “This new model is specified on a 1x1 degree grid.”，并称其按 “1x1-degree cells” 组织</td>\n<td><strong>1 弧分</strong>。页面为 “Cell size for ETOPO1 is 1 arc-minute.”，网格 “21601 cells by 10801 cells”</td>\n</tr>\n<tr>\n<td><strong>时间范围</strong></td>\n<td><strong>1939–2024</strong>。描述为 “data generated between 1939 and 2024”；DataCite 的 Collected 字段为 “1939/2024”</td>\n<td><strong>未知</strong>（页面没有给出数据时间范围，只给出了模型更新日期 2013-08-20/27、2015-08-26）</td>\n<td><strong>两页不一致，见下</strong>：NCEI ISO 写 “1940-01-01 to 2008-01-01”；DataCite 记录未给出时间范围，仅写 “In August 2008” 开发、issued “2009”</td>\n</tr>\n<tr>\n<td><strong>许可</strong></td>\n<td><strong>CC BY 4.0</strong>。DataCite 为 “Creative Commons Attribution 4.0 International”，另有 “Open access”</td>\n<td><strong>未知</strong>（页面没有写许可证，仅有引用要求：“Please refer to the REM web site if you use this model”）</td>\n<td><strong>两页不一致，见下</strong>：NCEI ISO 写 “Not subject to copyright protection within the United States.”；DataCite 的 <code>rightsList</code> 为空，未声明许可</td>\n</tr>\n</tbody>\n</table></div>\n<h2>两页说法不一致：原句并列</h2>\n<p><strong>1. ETOPO1 的时间范围</strong></p>\n<ul>\n<li>NCEI ISO 元数据页：<strong>“1940-01-01 to 2008-01-01.”</strong></li>\n<li>DataCite 记录：<strong>没有给出时间范围</strong>；只写开发时间 <strong>“In August 2008”</strong>、issued <strong>“2009”</strong>。</li>\n</ul>\n<p><strong>2. ETOPO1 的许可</strong></p>\n<ul>\n<li>NCEI ISO 元数据页：<strong>“Not subject to copyright protection within the United States.”</strong></li>\n<li>DataCite 记录：<strong><code>\"rightsList\": []</code></strong>（未声明许可）。</li>\n</ul>\n<p><strong>3. ETOPO1 的分辨率（如果把 NCEI 当前 ETOPO 产品页也算作“地形”页面）</strong></p>\n<ul>\n<li>ETOPO1 DOI/元数据页：<strong>“Cell size for ETOPO1 is 1 arc-minute.”</strong></li>\n<li>NCEI ETOPO 产品页：<strong>“Current Version: ETOPO 2022”</strong>，并列出 <strong>“15 Arc-Second Resolution”“30 Arc-Second Resolution”“60 Arc-Second Resolution”</strong>。\n<ul>\n<li>这两句出现在不同版本上：ETOPO1 是 1 弧分，ETOPO 2022 是 15 弧秒；如果你说的“地形数据”不限定版本，这两页给出的分辨率并不相同。</li>\n</ul>\n</li>\n</ul>\n<p><strong>4. 热流记录内部的版本表述</strong></p>\n<ul>\n<li>标题：<strong>“The Global Heat Flow Database: Release 2024”</strong></li>\n<li>同一 DataCite 记录的 version 字段：<strong>“2026.03”</strong>（Updated: 2026-12-07）</li>\n<li>描述中的数据时段仍为 <strong>“1939–2024”</strong>。<br/>\n这三处原文并存，我没有合并成一个确定版本。</li>\n</ul>\n<h2>未知项与采用来源</h2>\n<ul>\n<li><strong>热流分辨率</strong>：GFZ/DataCite 页面确实未写，因此标为未知；只能确认这是热流测点汇编（“91,182 heat-flow data from 1,586 publications”），不是栅格产品。</li>\n<li><strong>CRUST1.0 时间与许可</strong>：页面未写，标为未知；页面上的 2013/2015 是模型更新日期，不是数据覆盖时段。</li>\n<li><strong>热流项目站</strong> <code>heatflow.world</code> 首页只写 “Data Release 2024”，未写空间范围、分辨率、时段或许可；上表采用 GFZ/DataCite 记录的值。这属于“另一页没写”，不是两页互相矛盾。</li>\n</ul>\n<p>来源：</p>\n<ul>\n<li>热流：<code>https://dataservices.gfz.de/10.5880/fidgeo.2024.014/the-global-heat-flow-database-release-2024</code>（及 DataCite API 记录）</li>\n<li>Moho：<code>https://igppweb.ucsd.edu/~gabi/crust1.html</code></li>\n<li>地形：<code>https://www.ncei.noaa.gov/access/metadata/landing-page/bin/iso?id=gov.noaa.ngdc.mgg.dem:316</code>；<code>https://doi.org/10.7289/V5C8276M</code>；<code>https://www.ncei.noaa.gov/products/etopo-global-relief-model</code></li>\n</ul>\n<p>如果你说的 Moho 是 <strong>GEMMA1.0</strong> 或 <strong>CRUST2.0 的 0.5°×0.5° Moho 图</strong>，或者地形是 <strong>ETOPO 2022</strong>，告诉我具体名称，我可以按同样方式替换后重比；这几套的分辨率和许可结论会不同。</p>\n",
    "ask": "使用这些资料前还需核对什么？",
    "reply": "比较各列时分清点位汇编与规则栅格。页面冲突保留各自说法。",
    "loc": [
      0,
      0,
      0
    ],
    "countTables": 1
  }
};
