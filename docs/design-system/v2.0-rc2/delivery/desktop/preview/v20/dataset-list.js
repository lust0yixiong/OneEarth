// Components 0.1 · 05A.3 DatasetList and its DatasetView.
// Extracted from research/v3/catalogue.html. Only the host, catalogue fields,
// external actions and availability are bound here. No demo gravity data.
function mountDiscovery(inline,canvas,records,title,callbacks) {
 const a=inline.attachShadow({mode:'open'}),b=canvas.shadowRoot||canvas.attachShadow({mode:'open'});
 const style="<style>*{box-sizing:border-box}\nbody{margin:0;background:white;color:var(--oe-copy);font:400 15px/1.65 var(--oe-sans);height:100dvh;display:flex;flex-direction:column;font-variant-numeric:tabular-nums}\nbutton,input,select{font:inherit;color:inherit}\nbutton{display:inline-flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;border:none;color:var(--oe-muted);background:transparent;border-radius:10px;transition:background .16s,color .16s;padding:0}\nbutton:hover,button[aria-expanded=true]{background:var(--oe-canvas);color:var(--oe-primary)}\nbutton:focus-visible,select:focus-visible{outline:2px solid var(--oe-focus);outline-offset:1px}\nbutton:active{background:var(--oe-selected)}\nsvg{display:block}\n.ico{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;flex:none}\n.ib{width:32px;height:32px;flex:none}\n.flex,.top,.head,.foot,.id,.ops,.row,.bar,nav,.switch{display:flex;align-items:center}\n.top{padding:0 clamp(20px,3.4vw,72px);height:68px;flex:none;border-bottom:1px solid var(--oe-rule);gap:20px}\n.top img{width:136px;display:block}\n.sep{background:var(--oe-rule);width:1px;height:16px;margin:0 6px;flex:none}\n.top .sep{margin:0 -4px;height:20px}\n.caption,.switch{font-size:13px;color:var(--oe-muted)}\n.switch{margin-left:auto;gap:8px}\n.switch b{border-radius:18px;background:#d5e0e7;width:30px;height:18px;display:flex;align-items:center;padding:3px}\n.switch b:before{content:'';width:12px;height:12px;border-radius:50%;background:white}\n.switch[aria-checked=true] b{background:var(--oe-primary);justify-content:end}\nnav{background:#edf3f6;padding:4px;border-radius:12px;gap:2px}\nnav button{height:32px;font-size:13px;padding:0 16px;font-weight:500;border-radius:8px}\nnav button[aria-pressed=true]{background:white;color:var(--oe-primary);box-shadow:0 1px 3px #13335418}\nmain{min-height:0;flex:1;overflow:auto;display:flex;flex-direction:column}\n.thread{width:min(780px,100% - 48px);margin:0 auto;padding:clamp(22px,5vh,64px) 0 22px;display:flex;flex-direction:column;gap:16px;font-size:16px;line-height:1.75}\np{margin:0}\n.ask{text-wrap:pretty;align-self:flex-end;max-width:92%;padding:9px 16px;border-radius:18px 18px 4px 18px;background:#edf4f8;color:var(--oe-ink)}\n.ask.follow{margin-top:12px}\nstrong{font-weight:600;color:var(--oe-ink)}\n.card{flex:none;border-radius:14px;box-shadow:inset 0 0 0 1px var(--oe-rule);padding:0 16px;min-width:0}\n.head,.foot{justify-content:space-between;gap:8px}\n.head{height:48px;flex:none}\n.foot{height:40px;font-size:12px;color:var(--oe-muted)}\n.source{color:var(--oe-link);font-size:12px;min-height:32px}\n.source:hover{text-decoration:underline}\n.ops{gap:4px}\n.id{gap:8px;font-size:14px;color:var(--oe-ink);font-weight:500;min-width:0}\n.id>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.id>.ico,.id button,.id .ico{color:var(--oe-primary)}\n.id .done .ico{color:var(--oe-verified);width:15px;height:15px;stroke-width:2.4}\n.id .ib{margin:0 -8px}\n.id .done{display:inline-flex}\n.body{height:clamp(215px,32vh,340px);position:relative;min-height:0;container-type:inline-size}\n.canvas{width:min(1320px,100% - 96px);margin:20px auto 0;display:flex;flex:1;flex-direction:column;min-height:340px}\n.canvas .body{flex:1;height:auto;margin:12px 0 8px}\n.canvas .head{border-bottom:1px solid var(--oe-rule)}\n.canvas .ops{margin-right:-7px}\n.chart{height:100%;display:flex;flex-direction:column;padding:8px 0 2px}\n.bar{font-size:12px;color:var(--oe-muted);gap:8px;padding:0 4px;margin-bottom:8px}\n.dot{background:#278c89;width:9px;height:9px;border-radius:2px}\n.bar .active{margin-left:auto;color:var(--oe-muted)}\n.bar b{font-weight:600;color:var(--oe-primary);min-width:62px;text-align:right}\n.canvas .bar{font-size:14px;padding:0 8px;margin:6px 0 16px}\n.plot{flex:1;min-height:0;position:relative}\n.plot svg{width:100%;height:100%;position:absolute;inset:0;overflow:visible;touch-action:pan-y}\n.blank{height:100%;background:var(--oe-canvas);border-radius:8px;color:var(--oe-muted);display:grid;place-content:center;text-align:center;font-size:13px;gap:8px}\n.blank .ico{width:28px;height:28px;opacity:.62;stroke-width:1.3;margin:auto}\n.dock{width:min(800px,100% - 40px);margin:16px auto 26px;flex:none}\nform{border:1px solid #bfd3e1;border-radius:20px;box-shadow:0 6px 24px #1333540a;display:flex;flex-direction:column;padding:10px 14px;gap:5px}\nform:focus-within{border-color:var(--oe-primary)}\n.row{gap:8px}\n.row input{min-width:0;flex:1;outline:0;font-size:16px;border:none;background:none;padding:0 4px}\n.row .send,.row .send:hover{background:var(--oe-primary);color:white;border-radius:50%}\n.row .send .ico{width:19px;height:19px}\n.context{display:inline-flex;gap:6px;align-items:center;background:var(--oe-canvas);color:var(--oe-muted);border-radius:8px;font-size:12px;align-self:flex-start;padding:4px 8px;max-width:100%}\n.context .ico{width:14px;height:14px}\n#pop{position:fixed;z-index:3;border-radius:14px;border:1px solid var(--oe-rule);box-shadow:0 8px 30px #13335414;background:white;padding:12px;width:min(288px,100vw - 28px);max-height:calc(100dvh - 24px);overflow:auto;font-size:14px}\n#pop h3{font-size:14px;font-weight:600;margin:4px 6px 8px;color:var(--oe-ink)}\n#pop small{display:block;color:var(--oe-muted);font-size:12px;padding:6px 6px 2px}\n#pop button{height:40px;justify-content:flex-start;padding:0 6px;width:100%;gap:8px;color:var(--oe-ink)}\n#pop label{display:flex;align-items:center;justify-content:space-between;margin:8px 6px;min-height:36px}\n#pop select{border:1px solid var(--oe-rule);border-radius:8px;padding:4px;background:white}\n#pop input{accent-color:var(--oe-primary);width:16px;height:16px}\n#tip,#toast{position:fixed;z-index:8;pointer-events:none;padding:5px 10px;background:var(--oe-ink);color:white;font-size:12px;border-radius:8px}\n#toast{bottom:120px;left:50%;transform:translateX(-50%);font-size:14px;padding:8px 16px;max-width:90vw;width:max-content}\n.data{overflow:auto;flex:1;min-height:0;padding:16px 0}\n.rows{position:relative;padding:0;scrollbar-width:thin;scrollbar-color:#afc8d5 transparent}\n.rows .peak{color:var(--oe-primary);background:#e7f5f3;font-weight:500}\n.card .rows{height:clamp(216px,32vh,324px)}\n.card .rows td,.card .rows th{font-size:13px;line-height:20px;padding:8px}\n.canvas .rows{padding:0;margin:12px auto 0;width:min(100%,1050px)}\n@media(max-width:540px){\n .rows td,.rows th,.card .rows td,.card .rows th{font-size:12px;white-space:nowrap;padding:9px 3px}\n .card .foot{gap:0}\n}\ntable{width:100%;border-collapse:collapse;text-align:right;font-size:14px}\nth,td{padding:10px 12px;border-bottom:1px solid var(--oe-rule)}\nth{position:sticky;top:0;background:var(--oe-canvas);font-weight:500}td:first-child,th:first-child{text-align:left}\ndl{margin:auto;max-width:760px}dt{color:var(--oe-muted);font-size:13px;margin:12px 0 4px}dd{margin:0;padding-bottom:12px;border-bottom:1px solid var(--oe-rule)}\n[hidden]{display:none!important}\n@media(max-width:780px){\n .top{padding:12px 16px;gap:10px;flex-wrap:wrap;height:auto}\n .top img{width:112px}\n .caption,.top .sep{display:none}\n nav{width:100%}nav button{flex:1;padding:0 3px;height:36px}\n .switch{min-height:30px}\n .thread{width:calc(100% - 32px);gap:14px;font-size:15px;padding:22px 0 12px}\n .ask{padding:8px 13px}\n .ask.follow{margin-top:6px}\n .card{padding:0 16px}\n .ops{gap:0;margin-right:-12px}\n .ib{width:44px;height:44px}\n .id .ib{margin:0 -14px}\n .foot .ib{height:40px;position:relative}\n .foot .ib:after{position:absolute;inset:-2px 0;content:\"\"}\n .canvas{width:calc(100% - 32px);margin-top:10px}\n .canvas .sep{margin:0 3px}\n .canvas .bar{font-size:12px;padding:0 2px;margin-bottom:10px}\n .bar{gap:5px}\n .dock{width:calc(100% - 28px);margin:10px auto 14px}\n form{padding:6px 8px;border-radius:20px}\n .context{margin:3px 4px 0}\n .row{gap:3px}\n .row input{font-size:15px}\n .canvas .ops{margin-right:-10px}\n .body{height:clamp(190px,29vh,260px)}\n .canvas .head{gap:2px}\n .canvas .id{gap:6px}\n .canvas .id>span{font-size:14px}\n}\n@media(max-width:480px){.canvas .deskOnly{display:none}}\n@media(min-width:481px){.phoneOnly{display:none}}\n@media(max-height:740px){.thread{padding-top:16px;gap:12px}.canvas{margin-top:6px}.dock{margin:8px auto 12px}}\n\n.id .done{flex:none}\n.id .ib.prior{margin:0 -4px 0 0}\n.id .prior+.ib{margin:0 -4px 0 0}\n.card .data.datasetInfo{max-height:min(400px,45dvh);padding-top:0}\n@media(max-width:480px){.id .ib.prior{margin-left:-9px}.id .prior+.ib{margin-inline:-6px}}\n@media(max-width:375px){.canvas .head:has(.prior) .ops .ib{width:36px}.canvas .head:has(.prior) .id{gap:3px}.canvas .id .prior+.ib{margin-inline:-3px;width:32px}}\n/* Attach only to the content viewport, not the card, its controls or the page. */\n.scrollHint{--edge:40px;--fixed:0px;--start:#000;--end:#000;scroll-padding-block:calc(var(--fixed) + var(--edge)) var(--edge)}\n.scrollHint.above{--start:transparent}\n.scrollHint.below{--end:transparent}\n.scrollHint:is(.above,.below){\n mask-image:linear-gradient(to bottom,#000 var(--fixed),var(--start) var(--fixed),#000 calc(var(--fixed) + var(--edge)),#000 calc(100% - var(--edge)),var(--end));\n}\n.scrollHint.rows{--edge:21px}\n@media(forced-colors:active){.scrollHint:is(.above,.below){mask-image:none}}\n\n\n :host{--light:#e8f5f2}\nnav{margin-left:auto}\nmain{display:grid;grid-template-columns:minmax(435px,47fr) minmax(350px,53fr);width:min(1392px,94%);margin:0 auto;gap:clamp(24px,4vw,72px);padding:24px 0 4px;overflow:hidden}\nmain>*{min-height:0;min-width:0}\n#chat{display:flex;flex-direction:column;gap:16px;overflow:auto;padding:2px 0 0}\n.intro{display:contents}\n.answer{font-size:16px;line-height:1.75}\n.card{display:flex;flex-direction:column;min-height:0;max-height:min(650px,65dvh);container-type:inline-size}\n#list, #panel{min-height:0;display:flex;flex-direction:column}\n#work{flex:1;min-height:0;display:flex;flex-direction:column}\n#scroller{overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#b6cbd5 transparent;min-height:0;flex:1}\n#panel{flex:1}\n.head,.foot,.controls{flex:none}\n.id{flex:1}\n.id .ok{color:var(--oe-verified);width:15px;stroke-width:2.3}\n.controls,.meta,.entry,.next,.stage,.geohead,.rail,.summary{display:flex;align-items:center}\n.controls{gap:12px;border-bottom:1px solid var(--oe-rule);height:40px;color:var(--oe-muted);font-size:13px}\n.controls select{border:none;padding:4px 2px;border-radius:6px;color:var(--oe-muted);background:white;cursor:pointer}\n.controls #order{margin-left:auto}\n.controls strong{color:var(--oe-ink);font-weight:500}\n#find{font-size:13px;width:44%;border:1px solid var(--oe-rule);padding:6px 10px;min-width:0;border-radius:8px}\n.entry{align-items:stretch;gap:16px;padding:14px 2px;border-bottom:1px solid var(--oe-rule);position:relative}\n.entry:last-child{border:0}\n.entry.focus{background:#f2f9f9}\n.entry.focus:before{content:\"\";position:absolute;left:0;top:14px;bottom:14px;border-left:3px solid var(--oe-primary)}\n.entry.focus .desc{padding-left:9px}\n.desc{min-width:0;flex:1}\n.title{font-size:15px;font-weight:500;line-height:22px;color:var(--oe-ink);text-align:left;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere}\n.title:hover,.next button:hover,.more:hover{text-decoration:underline;color:var(--oe-primary)}\n.meta,.specs{line-height:20px;font-size:13px;color:var(--oe-muted);margin-top:4px}\n.meta{gap:6px;flex-wrap:wrap;row-gap:0}\n.meta em{font-style:normal;color:#95aab8}\n.specs{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--oe-copy)}\n.next{flex:none;min-width:88px;flex-direction:column;align-items:end;justify-content:space-between;gap:5px;padding-right:5px}\n.next button,.geohead button,.more,.summary button{font-size:13px;font-weight:500;color:var(--oe-primary);min-height:30px}\n.next button .ico{width:14px}\n.state{font-size:12px;line-height:22px;padding:0 7px;white-space:nowrap;border-radius:6px;color:var(--oe-muted);background:var(--oe-canvas)}\n.state.local{color:var(--oe-verified);background:var(--oe-verified-bg)}\n.state.limit{color:var(--oe-pending);background:var(--oe-pending-bg)}\n.foot{border-top:1px solid var(--oe-rule)}\n.foot .ops{gap:2px}\n#geo{display:flex;flex-direction:column;align-items:stretch;position:relative}\n.geohead{gap:8px;font-weight:500;color:var(--oe-ink);height:48px;flex:none;font-size:14px}\n.geohead .ico{color:var(--oe-primary)}\n.geohead button{margin-left:auto}\n.stage{justify-content:center;min-height:0;flex:1;position:relative}\n#earth{max-height:100%;max-width:100%;aspect-ratio:1;object-fit:contain;filter:drop-shadow(0 7px 16px #25597312)}\n#earth.values{filter:none;border-radius:12px;aspect-ratio:auto;cursor:crosshair}\n.summary{flex-direction:column;justify-content:center;min-height:80px;font-size:13px;color:var(--oe-muted);gap:4px;text-align:center}\n.summary b{font-size:14px;font-weight:500;color:var(--oe-ink)}\n.outline{border:1.5px solid var(--oe-primary);background:#d1ece7;width:14px;height:10px;display:inline-block;border-radius:2px;margin-right:7px}\n.scale{display:flex;align-items:center;font-size:12px;gap:9px}\n.scale i{width:180px;height:8px;border-radius:3px;background:linear-gradient(90deg,#235696,#52b0cc,#f7f5dd,#edb769,#b93f36)}\n.dock{margin:14px auto 22px}\n#pop{width:min(390px,94vw);padding:16px}\n#pop p{margin:10px 6px;font-size:14px}\n#pop small{font-size:13px}\n#pop .dismiss{width:32px;height:32px;float:right}\n#pop h3{font-size:16px;padding-right:30px;line-height:24px}\n#pop .primary{background:var(--oe-primary);color:white;width:auto;padding:0 15px;margin:8px 6px 0}\n#pop .primary:hover{background:var(--oe-hover)}\n#pop .muted{font-size:13px;color:var(--oe-muted)}\n#pop .sources{display:block;overflow-wrap:anywhere}\n.big .intro,.big .foot{display:none}\n.big .card{max-height:100%;height:100%;box-shadow:none;padding:0}\n.big #list{flex:1}\n.big .head{border-bottom:1px solid var(--oe-rule)}\n.big .controls{height:56px}\n.big .specs{white-space:normal}\n.big .entry{padding-block:16px}\n.big .id .ib{margin:0 -8px}\n.rail{min-height:40px;justify-content:space-between;font-size:13px;color:var(--oe-muted);gap:10px;border-top:1px solid var(--oe-rule)}\n.pick{display:flex;align-items:center;cursor:pointer;justify-content:center}\n.pick input{accent-color:var(--oe-primary);width:16px;height:16px;margin:0 2px}\n#pop table{font-size:13px;text-align:left}\n#pop td{padding:8px;vertical-align:top}\n#pop b{font-weight:500;color:var(--oe-ink)}\n#empty{padding:32px 8px;text-align:center;color:var(--oe-muted)}\n#empty button{color:var(--oe-primary)}\n@container (max-width:485px){\n .entry{gap:8px;padding:12px 0}\n .title{font-size:14px;line-height:20px}\n .next{min-width:68px;padding-right:2px}\n .next button,.next span,.specs,.meta{font-size:12px}\n .meta{gap:4px;row-gap:0}\n .specs{line-height:18px}\n .state{padding:0 4px}\n .controls{gap:6px;font-size:12px}\n .controls select{max-width:105px}\n .big .entry{gap:8px}\n}\n@media(max-width:930px){\n main{grid-template-columns:1fr;grid-template-rows:clamp(162px,23dvh,260px) minmax(0,1fr);gap:10px;padding:0;width:calc(100% - 32px)}\n #geo{grid-row:1;display:grid;grid-template-columns:52% 48%;grid-template-rows:auto 1fr;align-items:center;border-bottom:1px solid var(--oe-rule)}\n .geohead{grid-area:1/2;height:auto;margin-top:18px;flex-wrap:wrap;line-height:20px;font-size:13px}\n .geohead button{margin:0}\n .stage{grid-area:1/1/3/2;height:100%;padding-right:10px}\n .summary{grid-area:2/2;text-align:left;align-items:start;font-size:12px;line-height:1.55;min-height:0}\n .summary b{font-size:13px}\n .scale i{width:50px}\n #geo.detail{grid-template-columns:1fr;grid-template-rows:32px 1fr 33px}\n .detail .stage{grid-area:2/1;padding:0}\n .detail .geohead{grid-area:1/1;margin:0;justify-content:space-between}\n .detail .summary{grid-area:3/1;flex-direction:row;justify-content:space-between;align-items:center;gap:2px}\n .detail .summary b{font-size:12px}\n .detail .summary .scale{gap:4px;font-size:10px}\n #chat{gap:10px}\n .answer,.ask{font-size:14px;line-height:1.6}\n .ask{padding:6px 12px}\n .card{flex:1;max-height:100%;padding:0 12px}\n .dock{margin:6px auto 10px}\n .big .controls{height:44px}\n #find{width:32%}\n .head .ops,.foot .ops{margin-right:-8px}\n .controls{height:34px}\n .compact .card{flex:none}\n .compact main{grid-template-rows:minmax(0,1fr) auto}\n}\n@media(max-width:780px){\n .top{padding:8px 16px;gap:6px}\n .top img{width:98px}\n .top nav{width:auto;flex:1;background:#edf3f6}\n nav button{white-space:nowrap;padding:0 5px;font-size:12px;height:32px}\n .head .ops .ib,.foot .ops .ib{width:40px}\n .head .ops,.foot .ops{gap:0}\n .caption,.top .sep{display:none}\n .dock form{padding:4px 8px}\n}\n@media(max-width:400px){\n .top img{width:91px}\n .top{padding-inline:10px}\n main{width:calc(100% - 24px)}\n .detail .summary .scale i{width:32px}\n .foot{font-size:11px}\n .big #find{width:29%}\n}\n@media(max-width:360px){\n .top img{width:72px}\n .head .ops .ib,.foot .ops .ib{width:36px}\n .meta,.specs{font-size:11px}\n .detail .summary .scale{font-size:9px}\n .summary b{font-size:12px}\n .scale i{width:20px}\n .detail .summary b{font-size:10px}\n .big #find{max-width:80px}\n .big .controls select{max-width:92px}\n}\n@media(max-height:700px) and (max-width:930px){main{grid-template-rows:140px minmax(0,1fr)}.ask{display:none}.geohead{margin-top:0}.detail .summary b{font-size:11px}.answer{font-size:13px}}\n.entry{scroll-snap-align:start}\n#scroller{scroll-snap-type:y proximity}\n.expanded #scroller{--edge:44px;scroll-padding-block-start:36px}\n@container (max-width:485px){\n .expanded .entry{padding-block:9px}\n .expanded #scroller{--edge:38px;scroll-padding-block-start:32px}\n}\n.rail button:disabled{color:var(--oe-control);cursor:default}\n#geo.detail .stage{align-items:end;padding-bottom:12px}\n#geo.detail .summary{justify-content:start;min-height:120px}\n.big .caption{font-size:0}\n.big .caption:after{content:'数据发现 · 1 份本地切片，7 份模拟目录';font-size:13px}\n@media(max-width:930px){\n #geo.detail .stage{align-items:center;padding-bottom:0}\n #geo.detail .summary{justify-content:space-between;min-height:0}\n .answer{font-size:13px}\n}\n@media(min-width:931px){\n #geo.detail{justify-content:center}\n #geo.detail .geohead{position:absolute;top:0;left:0;right:0}\n #geo.detail .stage{flex:none;height:min(50%,32vw)}\n #geo.detail .summary{min-height:0;margin-top:8px}\n}\n/* The content card moves between the conversation and a single Canvas host. */\n#workspace{display:flex;flex-direction:column;overflow:hidden}\n#workspace:focus-visible{outline:2px solid var(--oe-focus);outline-offset:-2px}\n.big .intro{display:contents}\n.big #chat{padding-top:12px}\n#linked{min-height:48px;width:100%;justify-content:flex-start;padding:0 15px;gap:8px;background:var(--oe-canvas);color:var(--oe-ink);font-size:14px;font-weight:500;border-radius:14px}\n#linked .ico{color:var(--oe-primary)}\n#linked .locate{margin-left:auto;display:flex;align-items:center;gap:6px;font-size:13px;color:var(--oe-primary)}\n#linked .tick{width:14px;color:var(--oe-verified)}\n#workspace .head{padding-inline:2px}\n#workspace .head .ops{gap:3px}\n#workspace .head .resume{gap:4px;min-height:36px;padding:0 6px;font-size:13px;color:var(--oe-primary);white-space:nowrap}\n#workspace .head .resume .ico{width:15px}\n#workspace .head .id{white-space:nowrap;flex:1}\n#workspace .head .id span{text-overflow:ellipsis;overflow:hidden}\n#workspace .id .ib{margin:0 -6px}\n.paired #geo .geohead button{color:var(--oe-primary)}\n.paired #geo.detail .geohead button{margin-left:auto}\n#geo .exitGeo{white-space:nowrap;min-height:32px}\n#linked.flash,#workspace.flash .head{background:var(--light)}\n.entry.onmap{background:var(--light)}\n.entry.onmap .title{color:var(--oe-primary)}\n@media(max-width:930px){\n .big:not(.paired) main{grid-template-rows:auto minmax(0,1fr)}\n .big #chat{gap:8px;padding-top:12px}\n .big #linked{min-height:44px;padding-inline:12px;font-size:13px}\n #workspace .head .ops{gap:0;margin-right:0}\n #workspace .head .sep{margin:0 3px}\n #workspace .head .resume{font-size:12px;padding:0 1px 0 5px}\n #workspace .head .resume .ico{display:none}\n .paired main{grid-template-rows:clamp(175px,31dvh,340px) minmax(0,1fr)}\n}\n@media(max-width:400px){\n #workspace .head{gap:2px}\n #workspace .head .id{gap:5px}\n #workspace .head .ops .ib{width:36px}\n}\n@media(max-width:360px){\n #workspace .head .ops .ib{width:32px}\n #workspace .head .id .ok{display:none}\n .paired #workspace .head .id .ok{display:inline}\n .big .answer{font-size:12px}\n}\n@media(max-height:640px){\n .paired main{grid-template-rows:minmax(140px,29dvh) minmax(0,1fr)}\n}\n\n.single .controls,.single #panel{display:none}\n.single .head{border-bottom:1px solid var(--oe-rule)}\n.single .id .ib{margin:0 -4px}\n.single .id .ico{flex-shrink:0}\n.single .id .ok{color:var(--oe-verified)}\n.single .id .ib:first-child{margin-left:-7px}\n.single .head .ops{flex:none}\n#dataset{overflow:auto;min-height:0;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#b6cbd5 transparent;font-size:14px;color:var(--oe-copy);line-height:1.7;overflow-wrap:anywhere}\n#dataset section{padding:17px 2px;border-bottom:1px solid var(--oe-rule)}\n#dataset section:last-child{border:0}\n#dataset h2{font-size:15px;font-weight:500;margin:0 0 7px;color:var(--oe-ink)}\n#dataset h3{font-size:18px;line-height:1.5;font-weight:500;margin:0 0 3px;color:var(--oe-ink)}\n#dataset p{margin:0}\n#dataset .description{margin-top:14px;text-wrap:pretty}\n.expanded #dataset .description{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}\n#dataset .byline{color:var(--oe-muted);font-size:13px}\n#dataset .get{background:var(--oe-canvas);border-radius:10px;margin-top:15px;padding:13px 15px;display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:13px}\n#dataset .get p{margin-top:4px}\n#dataset .get button{border-radius:8px;min-height:36px;padding:0 13px;gap:6px;background:var(--oe-primary);color:white;white-space:nowrap;font-weight:500;font-size:14px}\n#dataset .get button:hover{background:var(--oe-hover)}\n#dataset dl{display:grid;grid-template-columns:84px 1fr;margin:0;row-gap:7px}\n#dataset dt{color:var(--oe-muted)}\n#dataset dd{margin:0;color:var(--oe-ink)}\n#dataset .sliceTitle{display:flex;align-items:baseline;justify-content:space-between}\n#dataset .sliceTitle button,#dataset a{color:var(--oe-primary);font-weight:500}\n#dataset .sliceTitle button{min-height:34px;font-size:13px;gap:4px}\n#dataset table{border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums;width:100%;text-align:right;margin:8px 0}\n#dataset :is(th,td){padding:6px;border-bottom:1px solid var(--oe-rule)}\n#dataset th{font-weight:500;background:var(--oe-canvas)}\n#dataset .sample{padding-top:10px}\n#dataset .sample p{font-size:12px;color:var(--oe-muted)}\n#dataset .byline+p{margin-top:7px}\n@container(max-width:490px){\n #dataset{font-size:13px;--edge:26px}\n #dataset h3{font-size:16px}\n #dataset h2{font-size:14px}\n #dataset section{padding:12px 0}\n #dataset .get{padding:10px;gap:7px;margin-top:10px;font-size:12px}\n #dataset .get button{font-size:13px;padding:0 9px;min-height:44px}\n #dataset dl{grid-template-columns:68px 1fr;row-gap:5px}\n #dataset table{font-size:11px}\n #dataset :is(th,td){padding:5px 2px}\n .single .id{gap:5px}\n .single .id .ib{margin:0 -8px}\n}\n#dataset dt,#dataset dd{margin:0;border:0;padding:0;font-size:inherit}\n#dataset .get .export{background:none;color:var(--oe-primary);padding:0;min-height:26px;font-size:13px;justify-content:start}\n#dataset .get .export:hover{text-decoration:underline}\n#dataset .get .export .ico{width:14px}\n#dataset .get .export:after{content:\"\";position:absolute;inset:-8px 0}\n#dataset .get .export{position:relative}\n#dataset .get button:disabled{background:var(--oe-verified-bg);color:var(--oe-verified);cursor:default}\n#dataset .accessLine{display:flex;align-items:center;flex-wrap:wrap;gap:4px 12px}\n#dataset .get p{margin:0 0 5px}\n@container(max-width:490px){\n #dataset .get .export{font-size:12px}\n #dataset .get .export .ico{display:none}\n}\n.big .single #dataset{flex:1;--edge:24px}\n#chapters{display:flex;align-items:stretch;flex:none;gap:24px;border-bottom:1px solid var(--oe-rule);height:44px}\n#chapters button{position:relative;font-size:14px;white-space:nowrap;border-radius:4px;padding:0 2px}\n#chapters button[aria-current]{color:var(--oe-primary);font-weight:500}\n#chapters button[aria-current]:after{content:\"\";height:2px;position:absolute;bottom:-1px;left:0;right:0;background:currentColor}\n#chapters button:focus-visible{outline-offset:-2px}\n#dataset .evidence dd+dt,#dataset .evidence dd~dd{margin-top:5px}\n#dataset .evidence a{overflow-wrap:anywhere}\n#dataset .evidence small{display:block;color:var(--oe-muted);font-size:12px}\n#dataset .sliceTitle button{align-items:center;min-height:40px}\n#dataset .sliceTitle{align-items:center}\n#dataset .sliceTitle h2{margin:0}\n#dataset .sample .range{color:var(--oe-copy);font-size:13px;margin-bottom:4px}\n@container(max-width:490px){\n #chapters{gap:0;justify-content:space-between}\n #chapters button{font-size:13px;padding:0 1px}\n #dataset .sliceTitle button{min-height:44px}\n}\n@container(max-width:340px){\n #chapters button{font-size:12px}\n}\n\n#dataset .coverageTitle{display:flex;align-items:center;justify-content:space-between;margin-bottom:7px}\n#dataset .coverageTitle h2{margin:0}\n#dataset .coverageTitle button{color:var(--oe-primary);font-size:13px;font-weight:500;min-height:44px;margin-block:-10px;gap:5px}\n#dataset .coverageTitle .ico{width:15px;height:15px}\n#dataset h4{margin:0;font-size:14px;color:var(--oe-ink);font-weight:500}\n#dataset .paperGroup{margin-top:16px;padding-top:13px;border-top:1px solid var(--oe-rule)}\n#dataset .paperGroup span{margin-left:4px;color:var(--oe-muted);font-size:13px}\n#dataset .paper{padding-bottom:12px;border-bottom:1px solid var(--oe-rule)}\n#dataset .paperMeta,#dataset .paperSource{display:flex;gap:10px;align-items:center;font-size:13px;color:var(--oe-muted)}\n#dataset .paperMeta{min-height:44px}\n#dataset .paperMeta span{color:var(--oe-primary);background:var(--light);font-size:12px;border-radius:5px;padding:1px 7px}\n#dataset .paperMeta button{margin-left:auto;min-height:44px;gap:4px;color:var(--oe-primary);font-size:13px}\n#dataset .paperTitle{display:inline-block;font-size:15px;color:var(--oe-ink);font-weight:500;text-decoration:none;line-height:1.45}\n#dataset .paperTitle:hover{text-decoration:underline;color:var(--oe-primary)}\n#dataset .paperScope{font-size:13px;line-height:1.6;color:var(--oe-muted);margin:6px 0 0}\n#dataset .paperNotes{border-left:2px solid var(--oe-rule);margin:12px 0 2px;padding-left:13px}\n#dataset .paperNotes dl{grid-template-columns:76px 1fr}\n#dataset .paperSource{margin-top:8px;font-size:12px;flex-wrap:wrap;row-gap:2px}\n#dataset .citation{margin-top:10px;font-size:13px}\n#dataset .citation a{display:inline-block;margin:6px 0}\n#dataset a:focus-visible{outline:2px solid var(--oe-focus);outline-offset:1px}\n@container(max-width:490px){\n #dataset .paperTitle{font-size:14px}\n #dataset .paperNotes{padding-left:9px}\n #dataset .paperNotes dl{grid-template-columns:62px 1fr}\n #dataset .paperMeta{gap:6px}\n #dataset .paperMeta,#dataset .paperMeta button{font-size:12px}\n}\n\n.resources:not(.big) main{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr);max-width:780px;padding-top:clamp(8px,3vh,32px)}\nhtml[data-collection] .big .caption:after{content:'研究材料 · 本地示例'}\n.resources .title{text-decoration:none;display:block}\n.resources .title:hover{text-decoration:underline}\n.resources .specs{white-space:normal}\n.resources:not(.big) .card{flex:0 1 auto}\n.resources .entry{padding-inline:0}\n.resources .entry .title{cursor:pointer}\n:host{display:block;color:var(--oe-copy);font:400 15px/1.65 var(--oe-sans);font-variant-numeric:tabular-nums} .expanded,.compact,.big{display:flex;min-height:0;flex-direction:column;background:white;border-radius:14px} .expanded{max-height:clamp(300px,calc(100dvh - 414px),620px)} .expanded>.card{max-height:inherit} .big,#workspace{height:100%} .big #workspace{padding:0 2px} </style>";
 a.innerHTML=style+'<div class="expanded" id="inline">'+"<button id=\"linked\" data-action=\"locate\" hidden></button>\n<article class=\"card\">\n<div class=\"head\"></div>\n<div id=\"list\"><div class=\"controls\"><strong id=\"count\"></strong><input id=\"find\" type=\"search\" placeholder=\"搜索结果\" aria-label=\"搜索数据集\"><select id=\"access\" aria-label=\"访问条件\"><option value=\"\">全部权限</option><option>本地可用</option><option>公开下载</option><option>需申请</option><option>权限待核</option></select>\n<select id=\"order\" aria-label=\"排序\"><option value=\"rank\">相关性优先</option><option value=\"local\">本地可用优先</option><option value=\"free\">开放获取优先</option><option value=\"time\">时间从新到旧</option></select>\n</div><div id=\"panel\"><div id=\"scroller\" tabindex=\"0\" aria-label=\"完整的发现结果\"></div><div class=\"rail\" hidden></div></div>\n<div id=\"chapters\" role=\"navigation\" aria-label=\"数据集章节\" hidden></div>\n<div id=\"dataset\" tabindex=\"0\" aria-label=\"数据集详情\" hidden></div><div class=\"foot\"></div></div>\n</article>\n"+'</div>';
 b.innerHTML=style+'<div class="big">'+"<section id=\"workspace\" tabindex=\"-1\" aria-label=\"数据集列表画布\" hidden></section>\n"+'</div>';
 const geoSurface={hidden:false};
 const $=sel=>sel==='#chat'?a.querySelector('#inline'):sel==='#geo'?geoSurface:a.querySelector(sel)||b.querySelector(sel);
 const all=sel=>[...a.querySelectorAll(sel),...b.querySelectorAll(sel)];
 const mixed=false,scroller=$('#scroller'),say=callbacks.note;
 const byKey=new Map(records.map(r=>[r.material.identity,r]));
 const entries=records.map(({material:m,cells},id)=>({
  id,key:m.identity,name:esc(m.title),org:esc(m.channel),area:cells.length?cells.length+' 个定位网格':'暂无定位',
  time:esc(m.span||'时段待核'),status:m.state,year:m.year||0,specs:esc(m.specs),action:m.action,
  description:esc(m.description),why:esc(m.why),coverage:esc(m.coverage),url:m.url,access:esc(m.access),box:cells.length>0
 }));
 const listName=esc(title),source=esc([...new Set(records.map(r=>r.material.channel))].join('、'));
 const closePop=()=>{};
const icons={
 filter:'M3 5h18l-7 8v6l-4 2v-8z',sort:'M8 14V4L4 8M16 10v10l4-4',
 chart:'M3 3v17h18M8 15V9m5 6V4m5 11v-4',line:'M3 3v17h18M6 14l5-6 4 4 6-8',
 up:'M6 15l6-6 6 6',down:'M6 9l6 6 6-6',check:'M5 12l4 4L19 6',
 open:'M4 3h16q1 0 1 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 1-2M15 3v18M8 9l3 3-3 3',
 link:'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4',
 copy:'M10 8h9q2 0 2 2v9q0 2-2 2h-9q-2 0-2-2v-9q0-2 2-2M4 15q-1 0-1-2V5q0-2 2-2h8q2 0 2 1',
 download:'M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4',
 close:'M5 5l14 14M5 19L19 5',settings:'M3 7h4m4 0h10M3 17h10m4 0h4M7 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0M13 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
 db:'M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0M4 6v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0',
 table:'M3 4h18v16H3zM3 9h18M3 14h18M10 4v16',
 more:'M5 12h.1M12 12h.1M19 12h.1',send:'M12 20V4M5 11l7-7 7 7',
 help:'M12 2a10 10 0 1 0 .01 0M9.4 9a2.7 2.7 0 1 1 4.1 2.4Q12 12.2 12 14M12 17v.2'
}
const ico=k=>'<svg aria-hidden="true" class="ico" viewBox="0 0 24 24"><path d="'+icons[k]+'" '+(k==='more'?'stroke-width="3"':'')+'/></svg>'
const btn=(id,k,label,cls='')=>'<button type="button" class="ib '+cls+'" data-act="'+id+'" aria-label="'+label+'" data-tip="'+label+'">'+ico(k)+'</button>'

// Each mounted result owns one scroll viewport. Rebind when replacing its DOM.
function bindScrollHint(el,header){
 if(!el)return ()=>{}
 el.classList.add('scrollHint')
 function edges(){
  const remaining=el.scrollHeight-el.clientHeight
  const canScroll=el.clientHeight>0&&remaining>1
  el.classList.toggle('above',canScroll&&el.scrollTop>1)
  el.classList.toggle('below',canScroll&&remaining-el.scrollTop>1)
 }
 function layout(){
  if(header)el.style.setProperty('--fixed',Math.floor(header.getBoundingClientRect().height)-1+'px')
  edges()
 }
 const resize=new ResizeObserver(layout)
 function observe(){
  resize.disconnect()
  resize.observe(el)
  if(header)resize.observe(header)
  for(const child of el.children)resize.observe(child)
  layout()
 }
 const changes=new MutationObserver(observe)
 changes.observe(el,{childList:true})
 observe()
 el.addEventListener('scroll',edges,{passive:true})
 return ()=>{el.removeEventListener('scroll',edges);changes.disconnect();resize.disconnect()}
}

icons.earth='M12 2a10 10 0 1 1-.01 0M2 12h20M12 2c-6 4-6 16 0 20M12 2c6 4 6 16 0 20'
icons.next='M9 5l7 7-7 7'
icons.star='M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z'
icons.back='M20 12H4m6-6-6 6 6 6'
let mode='expanded',focus=-1,layer=false,ids=[],selected=new Set(),pixels,raw,timer,base,cacheKey=''
function content(d){const s=d.status
 return '<span class="state '+(s==='需申请'?'limit':'')+'">'+s+'</span>'
}
function rangeText(){
 if(mode!=='expanded')return
 const r=scroller.getBoundingClientRect()
 const visible=all('.entry').filter(e=>{const t=e.getBoundingClientRect();return Math.min(r.bottom,t.bottom)-Math.max(r.top,t.top)>t.height/2})
 const rows=all('.entry')
 if(mixed&&visible.length===rows.length){$('#count').textContent='共 '+rows.length+' 项';return}
 if(visible.length)$('#count').textContent='第 '+(rows.indexOf(visible[0])+1)+'–'+(rows.indexOf(visible.at(-1))+1)+' 条 / 共 '+rows.length+' 条'
}
function fitList(){
 const card=$('.card')
 card.style.maxHeight=''
 if(current||mode==='compact')return
 const height=scroller.clientHeight, available=card.offsetHeight
 const rows=all('.entry')
 let used=0,full=0
 for(const el of rows){
  const h=el.offsetHeight
  if(mode==='expanded'&&full&&height-full>=h*.38)used=full+Math.min(height-full,Math.round(h*.48))
  full+=h
  if(full>height)break
  if(mode==='canvas')used=full
 }
 if(used&&used<height&&rows.length>0&&scroller.scrollHeight>height){
   card.style.maxHeight=available-height+used+'px'
 }
 rangeText()
}
bindScrollHint(scroller)
scroller.addEventListener('scroll',rangeText)
function render(reset=true){
 const big=mode==='canvas'
 const old=scroller.scrollTop
 const filter=big?$('#access').value:'',key=big?$('#find').value.trim().toLowerCase():''
 if(mixed){
  ids=resources.flatMap((r,i)=>(!filter||r.kind===filter)&&[r.title,r.source,r.note,r.kind].join(' ').toLowerCase().includes(key)?[i]:[])
  if($('#order').value==='kind')ids.sort((a,b)=>resources[a].kind.localeCompare(resources[b].kind,'zh'))
 }else ids=entries.filter(d=>(!filter||d.status===filter)&&[d.name,d.org,d.area].join(' ').toLowerCase().includes(key)).map(d=>d.id)
 const order=$('#order').value
 if(!mixed&&order!=='rank')ids.sort((a,b)=>{const f=d=>order==='time'?d.year:order==='free'?+(d.status==='标称公开'):0;return f(entries[b])-f(entries[a])})
 if(!ids.includes(focus))focus=-1
 $('#count').hidden=big;$('#count').textContent=big?'':ids.length+(mixed?' 项材料':' 份数据集')
 scroller.innerHTML=ids.map(i=>{
 if(mixed)return resourceRow(i)
 const d=entries[i]
 return '<div class="entry" data-key="'+esc(d.key)+'" data-i="'+i+'">'+(big?'<label class="pick"><input type="checkbox" value="'+i+'" aria-label="选择'+d.name+'" '+(selected.has(i)?'checked':'')+'></label>':'')+
 '<div class="desc"><button class="title" data-open="'+i+'" title="'+d.name+'">'+d.name+'</button><div class="meta">'+[d.org,d.area,d.time].join('<em>·</em>')+'</div><div class="specs" title="'+d.specs+'">'+d.specs+'</div></div><div class="next">'+content(d)+'<button data-use="'+i+'">'+d.action+ico('next')+'</button></div></div>'
 }).join('')||'<div id="empty">没有匹配的'+(mixed?'材料':'数据集')+'。<button data-action="clear">清空筛选</button></div>'
 $('.rail').hidden=!big||mixed
 fitList()
 scroller.scrollTop=reset?0:old
 rangeText()
 syncGeo()
}
// Local Shell facsimile. Preserve the two list contexts separately.
const cardNode=$('.card'),inlineHost=$('#chat'),canvasHost=$('#workspace'),geoHost=$('#geo')
let paired=false,returnMode='expanded',chatScroll=0
const saved={inline:{order:'rank',scroll:0,focus:-1,layer:false},canvas:null}
const linked=$('#linked')
icons.materials='M3 5h1M3 12h1M3 19h1M9 5h12M9 12h12M9 19h12'
const listIcon=ico(mixed?'materials':'db')
linked.innerHTML=listIcon+listName+ico('check').replace('class="ico"','class="ico tick"')+'<span class="locate">定位画布'+ico('open')+'</span>'
function storeView(){
 if(mode==='compact')return
 const key=mode==='canvas'?'canvas':'inline'
 saved[key]={order:$('#order').value,scroll:scroller.scrollTop,focus,layer}
 if(mode==='expanded')chatScroll=inlineHost.scrollTop
}
function layout(){
 const big=mode==='canvas'
 a.querySelector('#inline').className=big?'big':mode; b.querySelector('.big').classList.toggle('paired',paired);callbacks.layout(big,paired)
 
 if(!current)canvasHost.setAttribute('aria-label',mixed?'研究材料画布':'数据集列表画布')
 inlineHost.hidden=big&&paired
 canvasHost.hidden=!big
 geoHost.hidden=(big&&!paired)||(mixed&&!current)
 linked.hidden=!big
 const host=big?canvasHost:inlineHost
 if(cardNode.parentNode!==host)host.append(cardNode)
 all('nav button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.state===mode))
 const tools=btn('copy','copy','复制目录')+btn('download','download','下载目录 CSV')
 let controls=btn('toggle',mode==='compact'?'down':'up',mode==='compact'?'展开':'收起')+btn('open','open','在画布中打开')
 if(big){
  const geo=paired||mixed?'':btn('coverage','earth','与地球并排查看覆盖')
  const back=paired?'<button class="resume" data-act="resume">'+ico('back')+'恢复对话</button>':btn('back','close','关闭列表画布')
  controls=geo+tools+'<i class="sep"></i>'+back
 }
 $('.head').innerHTML='<div class="id">'+listIcon+'<span title="'+listName+'">'+listName+'</span>'+ico('check').replace('class="ico"','class="ico ok" data-tip="已完成"')+'</div><div class="ops">'+controls+'</div>'
 $('.foot').innerHTML='<span>来源：'+source+'</span><div class="ops">'+tools+'</div>'
 $('#list').hidden=mode==='compact'
 $('#find').hidden=$('#access').hidden=!big
 if(current)detailsHeader();
 for(const button of all('[data-tip]'))button.title=button.dataset.tip;
}
function shell(next,{retainLayer=false}={}){
 closePop()
 if(current)return detailMode(next)
 if(next===mode&&cardNode.parentNode===inlineHost&&$('.head').hasChildNodes())return
 if(next===mode&&next==='canvas'){if(paired)unpair();return}
 const old=mode
 if($('.head').hasChildNodes())storeView()
 if(next==='canvas'&&old!=='canvas'){
  returnMode=old
  if(!saved.canvas)saved.canvas={...saved.inline,scroll:0,focus:-1,layer:false}
 }
 const state=next==='canvas'?saved.canvas:saved.inline
 const oldLayer=layer
 mode=next;paired=false
 layer=retainLayer?oldLayer:state.layer
 focus=retainLayer?-1:state.focus
 $('#order').value=state.order
 layout()
 render(false)
 if(mode!=='compact')scroller.scrollTop=state.scroll
 if(mode==='expanded')inlineHost.scrollTop=chatScroll
 rangeText()
}
function pairWithGeo(values){
 closePop()
 if(mode==='canvas'&&!paired){
  const y=scroller.scrollTop
  paired=true
  layout()
  fitList()
  scroller.scrollTop=y
 }
 layer=values
 if(values)focus=-1
 syncGeo()
}
function unpair(){
 if(mode!=='canvas'||!paired)return
 const y=scroller.scrollTop
 paired=false
 layout()
 fitList()
 scroller.scrollTop=y
 syncGeo()
}
function restoreConversation(){
 if(mode==='canvas')shell(current?current.inlineMode:returnMode,{retainLayer:paired})
}
function locateList(){
 canvasHost.focus({preventScroll:true})
 canvasHost.classList.add('flash')
 setTimeout(()=>canvasHost.classList.remove('flash'),650)
}
const dataset=$('#dataset'), listLink=linked.innerHTML
let current=null
bindScrollHint(dataset)
const chapters=$('#chapters')
const chapterLabels={overview:'数据概览',structure:'数据结构',preview:'数据预览',evidence:'研究与证据'}
let targetPosition=null
function markChapter(){
 if(chapters.hidden)return
 const top=dataset.getBoundingClientRect().top
 const max=dataset.scrollHeight-dataset.clientHeight
 const sections=all('#dataset [data-section]')
 if(!sections.length)return
 // Near the end, two headings may share the same last reachable scroll position.
 if(targetPosition&&Math.abs(dataset.scrollTop-targetPosition.y)>1)targetPosition=null
 const atTop=sections.filter(el=>el.getBoundingClientRect().top<=top+34).at(-1)
 const last=max>1&&dataset.scrollTop>=max-1
 const active=targetPosition?.id||(last?sections.at(-1):atTop||sections[0]).dataset.section
 for(const button of chapters.children){
  if(button.dataset.chapter===active)button.setAttribute('aria-current','location')
  else button.removeAttribute('aria-current')
 }
}
function sizeChapters(){
 const available=$('#list').clientHeight
 chapters.hidden=!current||mode!=='canvas'||chapters.childElementCount<2||dataset.scrollHeight<=available+1
 markChapter()
}
function renderChapters(){
 targetPosition=null
 const keys=all('#dataset [data-section]').map(el=>el.dataset.section)
 chapters.innerHTML=keys.map(key=>'<button type="button" data-chapter="'+key+'" aria-controls="section-'+key+'">'+chapterLabels[key]+'</button>').join('')
 sizeChapters()
}
function goChapter(key){
 const section=$('#section-'+key)
 if(!section)return say('本条目录尚未提供'+chapterLabels[key])
 const delta=section.getBoundingClientRect().top-dataset.getBoundingClientRect().top
 dataset.scrollTop+=delta-18
 targetPosition={id:key,y:dataset.scrollTop}
 markChapter()
}
chapters.onclick=e=>{
 const button=e.target.closest('[data-chapter]')
 if(button)goChapter(button.dataset.chapter)
}
dataset.addEventListener('scroll',markChapter)
new ResizeObserver(sizeChapters).observe($('#list'))
function datasetChapters(d,terms){
 const section=(key,html)=>'<section id="section-'+key+'" data-section="'+key+'">'+html+'</section>'
 if(!d.local){
  const params=terms([['目录参数',d.specs],['可用内容','目前只有目录记录，尚无可预览的样本。']])
  return section('structure','<h2>数据结构</h2>'+params)
 }
}
function openDetail(i){
 if(current||!entries[i])return
 current={d:entries[i],mode,paired,focus,layer,scroll:scroller.scrollTop,chat:inlineHost.scrollTop,paperOpen:new Set([0]),preview:false,inlineMode:mode==='canvas'?'expanded':mode}
 focus=i
 layer=layer&&i===0
 cardNode.classList.add('single')
 cardNode.style.maxHeight=''
 dataset.hidden=false
 canvasHost.setAttribute('aria-label','数据集画布')
 layout()
 syncGeo()
 dataset.scrollTop=0
 $('.head [data-act=listBack]').focus({preventScroll:true})
}
function listBack(){
 const previous=current
 if(!previous)return
 current=null
 chapters.hidden=true
 chapters.innerHTML=''
 targetPosition=null
 ;({mode,paired,focus,layer}=previous)
 cardNode.classList.remove('single')
 dataset.hidden=true
 dataset.innerHTML=''
 canvasHost.setAttribute('aria-label','数据集列表画布')
 linked.innerHTML=listLink
 layout()
 fitList()
 scroller.scrollTop=previous.scroll
 inlineHost.scrollTop=previous.chat
 rangeText()
 syncGeo()
 const origin=$('[data-open="'+previous.d.id+'"]')
 if(origin)origin.focus({preventScroll:true})
}
function detailMode(next){
 if(next===mode)return
 if(mode!=='compact')current[mode+'Y']=dataset.scrollTop
 if(next!=='canvas')current.inlineMode=next
 mode=next
 paired=false
 layout()
 dataset.scrollTop=current[mode+'Y']||0
 syncGeo()
}
function detailsHeader(){
 const d=current.d, big=mode==='canvas', local=false
 const name=d.name
 const tools=btn('copyMeta','copy','复制数据集摘要')+btn('saveMeta','download','下载元数据 JSON')
 const back=paired?'<button class="resume" data-act="resume">'+ico('back')+'恢复对话</button>':btn('back','close','关闭数据集画布')
 const controls=big?tools+'<i class="sep"></i>'+back:btn('toggle',mode==='compact'?'down':'up',mode==='compact'?'展开':'收起')+btn('open','open','在画布中打开')
 const type=big?btn('datasetSource','db','查看来源'):ico('db')
 $('.head').innerHTML='<div class="id">'+btn('listBack','back',mixed?'返回材料列表':'返回数据集列表')+type+'<span title="'+d.name+'">'+name+'</span>'+ico('check').replace('class="ico"','class="ico ok" data-tip="已完成"')+'</div><div class="ops">'+controls+'</div>'
 $('.foot').innerHTML='<span>来源：'+d.org+'</span><div class="ops">'+tools+'</div>'
 linked.innerHTML=ico('db')+'<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+name+'</span><span class="locate" style="flex:none">定位画布'+ico('open')+'</span>'
 chapters.hidden=true
 if(mode==='compact')return
 const top=dataset.scrollTop
 
 const access=d.access
 const coverage=big&&!paired&&d.box?'<button data-act="coverage" aria-label="在地球上查看覆盖范围">'+ico('earth')+'查看覆盖范围</button>':''
 const fields=[['目录定位',d.coverage||d.area],['时间范围',d.time],['关键参数',d.specs]]
 const terms=rows=>'<dl>'+rows.map(([k,v])=>'<dt>'+k+'</dt><dd>'+v+'</dd>').join('')+'</dl>'
 const block=(h,p)=>'<section><h2>'+h+'</h2>'+p+'</section>'
 dataset.innerHTML=(big?'<section id="section-overview" data-section="overview">':'<section>')+'<h3>'+(d.name)+'</h3><p class="byline">'+d.org+' · 目录记录'+'</p><div class="get"><div><p>'+access+'</p><div class="accessLine">'+content(d)+(local?'<button class="export" data-act="exportSlice">'+ico('download')+'下载切片 CSV</button>':'')+'</div></div>'+(local?'<button data-act="mapSlice">'+ico('earth')+'数据上球</button>':'')+'</div>'+(d.description?'<p class="description">'+d.description+'</p>':'')+'</section>'+
 '<section><div class="coverageTitle"><h2>覆盖与参数</h2>'+coverage+'</div>'+terms(big?(local?fields.slice(0,3):fields.slice(0,2)):fields)+'</section>'+
 block('目录说明','<p>'+d.why+(local&&!big?'这是静态场，无法据此判断逐月变化。':'')+'</p>')+
 (big?datasetChapters(d,terms):'')
 if(d.url){
   const link=document.createElement('a');
   link.href=d.url;link.target='_blank';link.rel='noopener noreferrer';link.textContent='查看原始来源 ↗';
   dataset.querySelector('.accessLine').append(link);
 }
 renderChapters()
 dataset.scrollTop=top
 markChapter()
}

 function syncGeo(){
   if(current)focus=current.d.id;
   all('.entry').forEach(el=>el.classList.toggle('focus',!geoHost.hidden&&focus===Number(el.dataset.i)));
   const chosen=ids.filter(i=>selected.has(i));
   $('.rail').innerHTML='<span>'+ids.length+' 份结果 · 已选 '+chosen.length+' 份</span><button class="more" data-action="compare" '+(chosen.length<2?'disabled':'')+'>对比所选</button>';
   callbacks.geo(byKey.get(entries[focus]?.key)||null,(mode==='canvas'&&chosen.length?chosen:ids).map(i=>byKey.get(entries[i].key)),!geoHost.hidden);
 }
 function resultText(sep) {
   const target=mode==='canvas'&&ids.some(i=>selected.has(i))?ids.filter(i=>selected.has(i)):ids;
   const cell=x=>'"'+String(x).replaceAll('"','""')+'"';
   return [['名称','来源','定位','时间','关键参数','访问状态','编号'],...target.map(i=>{
     const m=byKey.get(entries[i].key).material;return [m.title,m.channel,entries[i].area,m.span,m.specs,m.state,m.key]
   })].map(row=>row.map(cell).join(sep)).join('\r\n');
 }
 const compare=()=>callbacks.modal('目录对比','<table>'+ids.filter(i=>selected.has(i)).map(i=>entries[i]).map(d=>'<tr><td><b>'+d.name+'</b><br>'+d.area+' · '+d.time+'<br>'+d.specs+'</td><td>'+content(d)+'</td></tr>').join('')+'</table>');
 const datasetAction=async(action)=>{
   const m=byKey.get(current.d.key).material;
   if(action==='listBack')return listBack();
   if(action==='datasetSource')return callbacks.modal('数据来源',esc(m.channel)+' · '+esc(m.key));
   if(action==='copyMeta'){try{await navigator.clipboard.writeText([m.title,m.channel,m.key,m.specs,m.state].join(' · '));say('已复制数据集摘要')}catch{say('无法访问剪贴板')}}
   if(action==='saveMeta')callbacks.download(JSON.stringify(m,null,2),'数据集元数据.json');
 };
$('#order').onchange=()=>render()
$('#access').onchange=$('#find').oninput=()=>{focus=-1;render()}
scroller.onchange=e=>{const i=+e.target.value;if(e.target.checked)selected.add(i);else selected.delete(i);focus=-1;syncGeo()}
scroller.onclick=e=>{
 const row=e.target.closest('.entry')
 if(!row||e.target.closest('button,label')||geoHost.hidden||paired&&layer)return
 layer=false;focus=focus===+row.dataset.i?-1:+row.dataset.i;syncGeo()
}
async function click(e){
 const b=e.target.closest('button')

 if(!b)return
 closePop()
 const a=b.dataset.action||b.dataset.act
 if(b.dataset.state)shell(b.dataset.state)
 if(b.dataset.open!==undefined)return openDetail(+b.dataset.open)
 if(current&&['listBack','paperNotes','copySource','exportSlice','copyMeta','saveMeta','mapSlice','sample','datasetSource'].includes(a))return datasetAction(a,b)
 if(b.dataset.use!==undefined){openDetail(+b.dataset.use)}
 if(a==='toggle')shell(mode==='compact'?'expanded':'compact')
 if(a==='open')shell('canvas')
 if(a==='back'||a==='resume')restoreConversation()
 if(a==='unpair')unpair()
 if(a==='coverage')pairWithGeo(false)
 if(a==='locate')locateList()
 if(a==='clearGeo')returnGeo()
 if(a==='clear'){$('#find').value='';$('#access').value='';render()}
 if(a==='compare')compare(b)
 if(a==='copy'){try{await navigator.clipboard.writeText(resultText('\t'));say('已复制目录信息')}catch{say('无法访问剪贴板，请下载目录 CSV')}}
 if(a==='download'){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+resultText(',')],{type:'text/csv'}));a.download=mixed?'研究材料.csv':'数据集目录.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000)}
}
 for(const root of [a,b]){
   root.addEventListener('click',click);
   root.querySelector('#access')?.querySelector('option[value="公开下载"]')?.remove();
 }
 for(const option of $('#access').options){if(option.text==='公开下载')option.text='标称公开';if(option.text==='本地可用')option.disabled=true}
 $('#order option[value=local]').disabled=true;
 for(const button of all('[data-tip]'))button.title=button.dataset.tip;
 layout();render();
 return {restoreConversation,render,clear(){if(current)listBack();focus=-1;selected.clear();syncGeo()},close:()=>{if(current)listBack();else restoreConversation()},selection:()=>focus};
}
