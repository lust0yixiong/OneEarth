# 工作台 AG-UI 接口契约

工作台向同源运行时提交 AG-UI 1.0 请求，受理后在同一个 HTTP 响应接收 SSE。网页使用 `@ag-ui/client` 1.0.5 的 `HttpAgent`，命令行可直接调用同一入口。工作台访问仍受部署的 Host、Origin 和局域网网段校验。以下命令以账号关闭的隔离实例为例，首次提交会实际执行一轮模型。[运行时入口](../server/ag-ui-workbench.ts) · [AG-UI HTTP 绑定](https://docs.ag-ui.com/spec/1.0/basic/transports/http-sse) · [访问范围](部署与恢复.md#原生-ag-ui-发布与回退)

[提交](#提交一轮-chat) · [读取 SSE](#读取-sse) · [恢复与取消](#原任务恢复取消和追问) · [错误](#http-与流内错误) · [候选修订记录](archive/工作台候选.md)

[模块边界与服务调用规范](模块边界与服务调用规范.md)将同源请求分成研究受理、普通查询与限定资源代理。浏览器不能直连四项服务的 A2A 或内部路径。AG-UI 断流按原运行查证，服务订阅和取消由运行时处理。已发布图层按同源资源路径读取，用户打开公开原页按阅读许可处理。

## 会话与首页问题

- `GET /api/auth/session` 默认返回 `{"enabled":false,"principal":null}`。账号启用后，工作台对受保护请求携带登录会话和当前 `X-OneEarth-Workspace`。切换工作区后重新读取会话。跨账号访问原任务受归属校验。[会话路由](../server/account-routes.ts)
- 首页与空白对话通过 `GET /api/settings/chat-home` 读取 `questions` 和 `revision`。本机保存用相同字段发起 PUT，修订过期返回 409，重新读取后再编辑。关闭账号时共享配置，开启后按工作区保存。[配置实现](../server/chat-home.ts) · [工作区文件](../server/workspace-files.ts)

### 候选首页查询

下表沿用 `ae8044c` 候选登记，0.4.2 按实际开关及角色配置核对。主线 `63dbc28` 的首页设置不保证有这些响应。题键、题版与工作区设置修订分开使用。

| 模式 | 同源 GET | 返回与限制 |
| --- | --- | --- |
| 公开轮播 | 首页设置提供首批，`/api/chat-home/rotation?cursor=…` 续页 | 只在 `ONEEARTH_CHAT_HOME_PUBLIC_QUESTIONS=1` 且未启用账号时挂载。每批至多 12 题，游标空闲 10 分钟过期。无效 400，已知过期或换版 409，来源不可用 503。换版丢弃旧游标和拼接结果，重读首页。 |
| 公开资料 | `/api/chat-home/questions/:questionKey/materials?questionVersion=…` | 仅按题键和题版读获准的 `paperListedMaterials` 名称，`versionStatus:"unverified"`。返回 `catalogue` 头、`source.revision:null`，可能有 `partial:true`。`members:[]`、`complete:false` 和各项计数 `null` 不代表零资料，不能据以下载、计算或推断全量。 |
| 账号资料 | 同一资料路径，带当前会话及工作区 | 独立核对账号、工作区、有效发布和题版，读取前及返回前均复核权限。无会话 401、拒绝 403、不可见 404、换版 409、授权或映射不可用 503。不得转为公开读取。 |

[公开路由](../server/chat-home-rq1-public.ts)与[账号路由](../server/chat-home-questions.ts)分别装配。默认账号映射不保证可用。公开资料请求也会核对版次，参数不合约返回 400，题目不可见 404，过期 409，来源不可用 503。首页可带空间锚点，缺少锚点仍可显示获准题录。浏览器不得取得[内部题目索引](发现服务-A2A.md#内部题目索引)或发布授权数据。[同源客户端](../src/shell/published-question-materials.ts)核对题键、题版、来源和目录版本，已核成员按资料 ID 与版本分组，保留各自的 `paperUsageKey`。

### 候选资料触达查询

同源 `POST /api/data-access/search` 沿用页号从 0 起、每页 1–60 条的查询。主线的布尔字段 `mappable` 在候选[响应类型](../src/domain/data-access.ts)中增加 `null`，表示空间状态未知。普通查询可显示题录，不能把未知显示成不可定位。只筛可上图资料时传 `{"capability":"map"}` 作为查询的一部分，匹配范围无法核实时返回 503。老客户端须先验证能处理空值。具体分批和版本约束见[时空接口](时空数据服务-接口.md#内部空间操作)。

### V2.1 候选的检索高亮

`POST /api/data-access/search` 仍按 `section,query,type,source,scope,capability` 查询，`page` 从零开始，`limit` 为 1–60。可独立增加 `highlight={grid,cells,coverageRevision,head,queryId?,domain?}`。头含字符串 `generation,revision`，`coverageRevision` 为 64 位小写十六进制，`grid` 只支持 H3 R2，`cells` 为 1–512 个互异合法格号。禁止附可见名单、凭据或自行指定授权。首查省略 `queryId`。

`domain` 缺省或为 `section` 时依原分区。论文只取 `clues` 与 `paper` 的交集，海纳只取 `entities` 与 `haina` 的交集。仅在用户没有明确选择分区且未限定来源时，工作台可在默认 `clues` 查询显式传 `paper-haina`，先核论文全域，再在已证全无命中时核海纳。明确选海纳而未指定分区时，高亮请求取 `entities`。列表查询与分页不随高亮切域。双域与明确来源或其他分区冲突时，保留列表并返回高亮不支持。该参数只选择查询范围，不授予访问权。

运行时签发的 `queryId` 为 64 位小写十六进制，绑定当前公开主体与用途、实际查询域、规范化完整条件、索引和目录修订、发布头及精度。翻页、改变分页大小或平移只改变展示部分。换条件、身份、工作区、授权或版本后丢弃旧值。本版仅支持获准公开用途，账号无相应用途时高亮为 `unsupported`。

结果页可带 `highlight={state:"ready",queryId,head,coverageRevision,grid,hits:string[]}`，或仅有 `state` 的 `unsupported`、`expired`、`unavailable`。只有同头、同序、完整核验后的 `ready` 空数组才能表示当前视野无命中。缺字段或失败时清除高亮，保留有效列表。运行时不向前端提供高亮内部来源、成员、坐标、命中数或权重。查询不自动发起研究，详见[受控批次](时空数据服务-接口.md#v21-候选的查询高亮)。

### 0.4.2 工作台交付边界

本节是面向 `b16f7911` 的[拟修要求](模块边界与服务调用规范.md#042-整改矩阵)。[逐项验收](工作台研究界面-联调.md#接口整改验收对照)还需分别对照界面与服务回执。浏览器只使用已有同源入口。服务端身份、授权头、投影原页和内部绑定均不进入浏览器。界面能否显示取决于当前用途的有效回执。

| 操作 | 工作台应保存或撤下的内容 |
| --- | --- |
| 首页与资料列表（02、04、07、08） | 只读有权题录与公开位置。题版或水位变化撤下旧锚点。目录仍可读时，可定位性未知按 `null` 显示；仅筛可上图且不可核时保持不可用。高亮、对照与位置各自失效，各自清除。不得从题录、健康检查或空列表推断额外许可。 |
| 详情、带入和新问（03） | 沿用 [当前发布查询](发现服务-A2A.md#03-论文发布头) 两字段各 200 个 UTF-16 码元的约束。父项与子项同头，`submission.paperHead` 只约束显式附件。400 修正输入，409 撤下旧证明再核，503 只表示待核。按[附件恢复](#新轮论文附件与本地恢复)处理拒权和并发替换，不能自动改头重发。 |
| 登记、取格与恢复（11） | 按[批次范围](时空数据服务-接口.md#11-批次范围)区分未限定、已选零项和非空集合。明确清空仍保存有效批次及 `ids:[]`，清除旧成员、数量、计数缓存及旧范围号。只有用户明确解除限定才回到未限定。刷新后携原限定重核，空集已核可显示零，旧入口拒绝或未就绪显示不可用。 |
| 任务与观测（01、09、10） | 界面只按原运行号读取、续接或请求取消，不选择远端提供方。不确认受理时保留原意图，禁止重投。定位失败不移动视图，匹配失权不再展示候选位置。旧结果仅按原档权限回看。 |

## 来源与引用

对于已采用研究范围的会话，引用目录条目时同时提交当前 `workspaceResearch` 的修订与动作号，以及所引原 Chat 的出处绑定。球体上条目的编号对应原答复中的编号。地图操作的 ID 标识绘制和回执；出处读取使用原答复的 run ID 及其读回凭据。原身份用于定位原轮，回看时按当前读者权展示历史版，限制已撤销原件。重开不触发补读、计算或模型调用。

按[版本与撤销](模块边界与服务调用规范.md#版本与撤销)，重新采用、追问、重算、模型输入、下载和导出都须核对当前用途、版本和全部成员。原批次含已失效成员时提示重选，不能删项重算或改成全库。候选登记失效批次可能返回 503，旧范围可能返回 410，见[范围处理](时空数据服务-接口.md#旧范围与当前计算)。这些检查不能单独证明跨账号或外发权限。

通过证据阅读器引用已发布的论文表格时，`context.citation.locator` 中的内容 ID、表和原行号交服务端核对。执行器取得已选行的出处和有界字段，回复可保留该行引用。已选会话范围的修订继续独立核对。

### V2.1 候选的范围与原回答

相对 `21e84cb7`，保留 AG-UI 1.x、OneEarth 封装版本 1 和 SSE 结束事件。浏览、勾选、带入和提交分开处理。运行时持有受理后的状态。调用方只需保留原会话、轮次和请求身份，不得让显示记录替代服务端历史。

| 用途 | 请求 | 成功与拒绝 |
| --- | --- | --- |
| 明确采用范围 | 向 `POST /api/workspaces/:conversationId/actions` 提交 `kind=adopt-research-range`、UUID 型 `actionId`、非负整数 `expectedRevision` 和 `range.scope`。清除用 `clear-research-range`，省略范围。 | 只有 `applied` 且原动作和新修订相符才更新。未决按原凭据 GET 同路径加 `/:actionId`，按 `/research-state` 核对状态。修订冲突返回 409，资格未核不得宣布采用。 |
| 带入资料 | `submission.workspaceResearch={revision,actionId}` 指向服务端范围。`context.attachedScope` 的数据集项保留 `kind=dataset`、内容 ID、标题、来源、显示版本。论文可无独立显示版号，内容 ID 仍须精确核对。 | 当前发布、来源、范围和时间分别核验。资料缺项、换版、服务不可用分别拒绝，不能删项或放宽到全库。 |
| 指定原出处续问 | 新运行提交 `previousTaskId`。引用项 `kind=reference` 的 `messageId` 为原运行 UUID，`number` 从 1 开始，`reference` 对应原答复。同级 `answerReferenceSources` 提供原轮身份和必要访问凭据。 | 原出处按会话、原轮、原序号和保存值核对。无权或不匹配返回 404 或 409。确认卡按原 `interruptId` 和既有 `resume` 契约处理，子轮使用独立凭据。 |

标准续接只传 `submission.previousTaskId`，受保护卡加 `clarificationReference={runId,accessKey}`，父卡有操作才再带 `operationReply={operationId,stepId}`。使用原 `threadId`、独立的新 `runId`、用户消息 ID 和操作凭据。原父持久输入决定执行器、配置、工具和研究上下文；原配置缺失或失效返回 409。新客户端不发送重建的 `context`、当前执行器、研究范围或出处授权。需要当前页面核对的动作若缺少必要现场证明应拒绝。问题确认的用户消息恒为原问题，`choice` 与编辑值仅进 `resume.payload`。旧客户端携带的镜像不能改写原任务。

本地续接句柄仅保存新操作及其父任务和父轮次关联，不记录限时授权或编造上下文。跨设备时仅原账号与工作区可分别通过 `POST /api/tasks/:id/access` 取父、子任务的短时读权。任务状态与 `/record` 分别核读，归档不返回完整模型配置。409 或受理回执不明时先重读原父卡的 `interrupt.resumedBy`。若有 `Location`，必须是同源严格任务路径并与认领一致。子状态的可选 `resumeParentRunId` 只从 PostgreSQL 已消费的中断及同一认领关系反查，普通续问无此字段。子任务、会话、轮次或读权不符即停止，已完成子轮还须核档案可读。未确认不清稿，不自动创建新任务。见父输入测试（随版 `server/ag-ui-parent-binding.test.ts`）与跨端读回测试（随版 `src/domain/native-resume-claim.test.ts`）。

同一请求并发受理时，以已提交原轮的访问资格和指纹决定响应。同一内容返回 409 `RUN_ALREADY_ACCEPTED`，冲突返回 409 `RUN_ID_CONFLICT`，无权不返回原轮位置。断流只终止读取，使用原 `runId` 回读状态与归档，不能依靠重复 POST 恢复。见并发与取消用例（随版 `server/ag-ui-admission-race.test.ts`）。

#### D4 只读对象与原回答

在旧版记录上追加只读索引，不改变原交付内容。共享引用 `{kind,objectId,version}` 只在原 runId、turnId、可选 citationNumber 或原 operationId、batchId、itemId 下有意义。回答沿已核 researchDelivery 版本。引用逐一匹配该轮唯一的 answerReferenceFacts 及原参考对象。资料使用原内容身份。原操作中可读成员与完整性分开保留，未完成的查询不得被当作完整范围。索引不承载权限。历史对象的 read 不扩展为新研究、导出或第三方投递。

有交付版及结构化 research.rows 时可按原行号、名称、说明和成员显示研究表，引用只来自明确的原始来源。缺行、版本或来源时保留未核状态，不从 Markdown 猜测单元格、通用数值序列或正文行内位置。对照有独立当前作用域及动作回执，不自动附入问题。

## 提交一轮 Chat

工作台新增的可选字段位于 `forwardedProps.oneearth.submission.context.browserTurnFrame`，沿用版本 1 和原有 SSE 事件。`presentation` 说明可指代的视图。`answerSelection` 和 `hourly` 分别表示回答表选区和逐时降水选区，每次最多一种。回答表按原表从零计数，不能用排序后的行位置。详见[结构和限制](工作台研究界面-联调.md#请求与兼容)及[视觉上下文](组件四态与工作台.md)。已有论文表格继续用 `citation.locator`。

示例需要 `curl`、`jq`、Node.js，以及实例已经配置的 DeepSeek Flash。先在同一终端执行以下命令。将 `base` 换成要联调的工作台地址。

```sh
base=http://127.0.0.1:5894
new_key() { node -p 'require("node:crypto").randomBytes(32).toString("hex")'; }
run_key=$(new_key)
new_id() { node -p 'require("node:crypto").randomUUID()'; }
thread_id=$(new_id)
run_id=$(new_id)
turn_id=$(new_id)

request=$(jq -n --arg thread "$thread_id" --arg run "$run_id" --arg turn "$turn_id" '
{
  protocolVersion: "1.0",
  threadId: $thread,
  runId: $run,
  messages: [{id: $turn, role: "user", content: "用一句话解释地图比例尺。"}],
  tools: [],
  context: [],
  state: {},
  forwardedProps: {
    oneearth: {
      version: 1,
      submission: {
        context: {
          caseId: null,
          filters: {need: -1, type: "", source: "", place: "", period: null, depth: null, maxDem: null},
          gridSystem: "h3",
          layer: "all",
          camera: {center: [0, 0], zoom: 1, reason: "接口示例"},
          citation: null,
          selection: null
        },
        executorSelection: {executorId: "oneearth", modelServiceId: "deepseek", modelId: "deepseek-flash"}
      }
    }
  }
}')

post_run() {
  curl -sS -i -N -H 'Content-Type: application/json' -H 'Accept: text/event-stream' \
    -H "X-OneEarth-Operation-Key: $2" --data-binary "$1" "$base/api/ag-ui"
}
post_run "$request" "$run_key"
```

- `threadId` 对应会话。每次新运行用新的 `runId` 和末条用户消息 ID，分别对应任务和用户轮次。三者均使用小写 UUID。
- 用户问题来自最后一条 `role: "user"` 消息，最长 4,000 字符。业务上下文与新轮执行器和模型选择放在 `forwardedProps.oneearth.submission`。可选项及错误码见[运行时与执行器契约](运行时与执行器-接口.md#执行器和模型选择)。旧客户端仍可发送 `config`。先前的对话由服务端从同会话的持久记录读取。
- 提交 JSON 请求体上限为 256 KiB。普通 Chat 可用空 `tools`。需要地图动作时使用[工作台工具声明](../src/domain/native-workspace-tool.ts)和[地图回执契约](架构与接口现状.md#原生-ag-ui)。[请求解析](../server/ag-ui-input.ts) · [业务校验](../server/runtime-input.ts) · [请求体限制](../server/runtime-api-service.ts)

### 新轮论文附件与本地恢复

应用 0.4.2 的普通资料详情、草稿恢复、带入及发送前检查使用同源 `POST /api/paper-records/current`。请求由当前会话签入，失效的选择不得通过旧 `?ids` 回填。工作台分批读时沿用首批发布头，核对原顺序、每项 `id` 和 `dsKey` 后才允许整批带入。子项 404 时先撤下旧内容，再按原头复读父项。父项仍可读时只提示该子项不可用。父项 404、401、403、409 或 410 时移除旧的可操作状态。503 隐藏未核内容并提示稍后重验，保留草稿。取消和过时回执不发布错误。当前没有静默撤权的推送保证。

显式提交本轮论文 `dataset` 时，`forwardedProps.oneearth.submission.paperHead` 携带同一批的 `generation` 和 `revision`。附件的 `id` 仍为精确内容 ID，`version` 保留 `null`。不向续接、独立动作、查找命令或单纯原轮引用附加该字段。同一运行编号改头会改变指纹，不可当成重传。未受理时保留草稿，禁止自动再发。

1. 仅新轮使用 `prepareChatDelivery`。准备前和本地事务完成后都检查草稿、附件实例、当前资格和取消信号。准备项不进入原投递键、运行元数据、归档键或会话索引。
2. 最后一次检查通过后，`begin()` 同步设置账户范围的随机派发标记，随即交给原提交函数。标记只存状态位。此后按可能送达处理，不能因暂未收到应答而撤掉恢复依据。四项可见记录在一个 IndexedDB 事务中建立，冲突时整体回滚。读取运行列表时可继续处理有标记的准备项。
3. 未进入 `begin()` 或标记写入失败时，`discard()` 仅能清本句柄对应的准备项。写入后、派发前刷新或删除失败可能遗留不可见项。不得由缺少标记推断可批量删除，也不得把这类项作为历史、发起 GET 或再次提交。恢复已派发请求只读原任务和原归档。原确认卡续接仍走专用保存路径。

原轮展示向 `readAnswerSource(record, n)` 传入当前获准的完整原档，绑定原轮、引用、目标和来源版本。仅已读网页使用其自身摘录，检索、目录与论文各用自己的回执。旧目录缺少来源时仅接受服务端核准且唯一的 `catalogueRead`，不派生摘录、锚点、统计或新用途。逐项论文数只用于原问题明确要求的同批、已核、未截断引用，不能解释为交集或共同使用。

## 读取 SSE

受理后返回 `200`，响应类型为 `text/event-stream; charset=utf-8`。每条业务帧以 `data: ` 开头，后接一个 JSON 事件对象和一个空行。空闲时可能收到 `: keep-alive` 注释。以下示例保留普通答复的关键字段，实际分段及附加字段由本轮结果决定。

```text
data: {"type":"RUN_STARTED","threadId":"ebd75d0c-0e40-45e9-93bc-1864defb33d0","runId":"a6de3ccc-5532-43ca-a794-d62f99749cf5","protocolVersion":"1.0"}

data: {"type":"TEXT_MESSAGE_START","messageId":"a6de3ccc-5532-43ca-a794-d62f99749cf5","role":"assistant"}

data: {"type":"TEXT_MESSAGE_CONTENT","messageId":"a6de3ccc-5532-43ca-a794-d62f99749cf5","delta":"地图比例尺表示"}

data: {"type":"TEXT_MESSAGE_CONTENT","messageId":"a6de3ccc-5532-43ca-a794-d62f99749cf5","delta":"图上距离与实际距离的比例。"}

data: {"type":"TEXT_MESSAGE_END","messageId":"a6de3ccc-5532-43ca-a794-d62f99749cf5"}

data: {"type":"RUN_FINISHED","threadId":"ebd75d0c-0e40-45e9-93bc-1864defb33d0","runId":"a6de3ccc-5532-43ca-a794-d62f99749cf5","result":{"oneearth":{"version":1,"messageId":"a6de3ccc-5532-43ca-a794-d62f99749cf5","response":{"message":"地图比例尺表示图上距离与实际距离的比例。"}}}}

```

先用 `RUN_STARTED` 绑定请求身份，再按同一 `messageId` 拼接正文 `delta`。正常完成时，`TEXT_MESSAGE_END` 闭合正文，`RUN_FINISHED.result.oneearth.response.message` 给出同字终稿。一部分进度和错误事件没有 `runId`，从已绑定的连接归属到原运行。部分模型和执行路径会在终结前一次性发正文。普通成功可省略 `outcome`。`cancelled`、`interrupt`，以及带待办地图工具的 `success` 以实际 `outcome` 区分。

普通 Chat 和研究运行都可收到 `STEP_STARTED` / `STEP_FINISHED`。Chat 按原运行持久保存的事实显示当前步骤。

| 标准步骤 | 工作台提示 | 依据 |
| --- | --- | --- |
| `foreground` | 已受理，正在准备 | 原 Chat 受理事务已提交。 |
| `preparing-model` | 正在准备或等待模型答复 | 此次原模型阶段已持久登记，开始准备调用。该状态本身不确认供应商已接收请求。 |
| `discovery-wait` / `source-read-wait` | 等待资料发现 / 等待读取资料 | 原任务已经进入发现或来源读取等待。执行器轮次依赖的已受理资料发现尚未终止时，会保持同一个发现等待步骤。 |
| `finalizing-answer` | 正在整理答复 | 原执行器答复决策已保存，运行时正在校验和交付终稿。 |

研究运行还可收到如下 `STATE_SNAPSHOT`。只接受同一运行、更新的 `revision`。研究动作、交付质量与正文有各自字段。收到正常业务终态后，仍需查看 `response.answerDelivery` 的 `partial` 或 `unavailable`，以及终稿所附的来源引用。

```text
data: {"type":"STATE_SNAPSHOT","snapshot":{"oneearth":{"researchProgress":{"version":1,"runId":"a6de3ccc-5532-43ca-a794-d62f99749cf5","revision":2,"actions":[{"id":"source-paper-1","order":1,"area":"literature","status":"running","topic":"地质填图"}]}}}}
```

受权资料发现的规划明确地区或时间后，运行时将原操作的 `researchIntent` 与定位结果 `researchRegion`（候选经时空服务取得） 随检查点保存。当首阶段的首项操作是资料发现时，可通过名为 `oneearth.research-focus` 的 `CUSTOM` 事件发布这一范围。该事件的 `value` 同时携带 `researchIntent` 和 `researchRegion`，与研究进度和工作台状态快照分别传送。它只绑定原运行，用于地球上的范围标注和镜头定位。同轮镜头优先服从浏览器最后一次手动操作。答复归档继续使用 `response.researchIntent` 与 `response.researchRegion`。定位结果只用于视图展示。

[公开事件与终态写入](../server/ag-ui-persistence.ts) · [研究进度结构](../src/domain/native-agui-research-progress.ts) · [答复交付和出处](架构与接口现状.md#研究答复输入与证据降级)

## 原任务恢复、取消和追问

SSE 在收到终态之前断开时，按原 ID 读取状态。状态为 `queued` 或 `running` 时可继续查询，已保存的 `runtimePhase.phase` 用于恢复等待提示。其中 `waiting-executor` 表示原模型结果待核实，可以明确取消。已终止的运行直接按终态处理。终态出现后读取原档，并核对 `id`、`conversationId`、`turnId`。归档只有在存在可交付的记录时才返回 200，失败或取消也可能只有状态而无归档。状态和归档都可能有顶层 `researchProgress`。断流或退出 `curl` 只结束当前连接，恢复流程使用 GET。明确取消才发送 DELETE，可从另一个终端执行，保留原运行的 `base`、`run_id` 和私密 `run_key`，不要将读回凭据写入日志或议题。

```sh
curl -sS -i -H "X-OneEarth-Operation-Key: $run_key" "$base/api/tasks/$run_id"
curl -sS -i -H "X-OneEarth-Operation-Key: $run_key" "$base/api/tasks/$run_id/record"

# 仅在需要停止该运行时执行
curl -sS -i -X DELETE -H "X-OneEarth-Operation-Key: $run_key" "$base/api/tasks/$run_id"
```

普通文字追问会以 `RUN_FINISHED.outcome.type: "interrupt"` 返回。下例仅适用于上述 Flash 组合的执行器澄清卡，要求原卡 `responseSchema` 接受文字。续答使用新凭据，将原凭据限定在 `clarificationReference`，并移除新轮专用的 `executorSelection`。示例沿用上面的请求对象和会话，`run_id` 应为实际发出原追问的运行 ID。

```sh
interrupt_id=$run_id
answer='只看 2020 年至 2023 年。'
next_key=$(new_key)
next_run=$(new_id)
next_turn=$(new_id)
resume_request=$(printf '%s' "$request" | jq --arg parent "$interrupt_id" --arg parentKey "$run_key" \
  --arg next "$next_run" --arg turn "$next_turn" --arg text "$answer" '
  .runId = $next |
  .messages = [{id: $turn, role: "user", content: $text}] |
  del(.forwardedProps.oneearth.submission.executorSelection) |
  .forwardedProps.oneearth.submission.config = {executor:"codex",model:"deepseek-flash",provider:"deepseek"} |
  .forwardedProps.oneearth.submission.clarificationReference = {runId:$parent,accessKey:$parentKey} |
  .forwardedProps.oneearth.submission.previousTaskId = $parent |
  .resume = [{interruptId: $parent, status: "resolved", payload: {text: $text}}]
')
post_run "$resume_request" "$next_key"
```

- `previousTaskId` 与 `resume[0].interruptId` 都引用持久原卡。选项答复用原卡的 `optionId`，末条用户消息写实际选项标签。卡允许选项加补充时，消息写实际标签、换行、补充文字。普通确认类卡的选项与文字需按其 `responseSchema` 选择。
- 问题确认使用 `payload.choice` 的 `original`、`proposed` 或 `edited`。只有 `edited` 需要 `dataQuestion`，此类续答的末条用户消息仍是原卡的原问题。
- 明确放弃用新运行、同样的原卡绑定和 `status: "cancelled"`，省略 `payload`。续答仍需带实际末条用户消息。`parentRunId` 在此入口返回 422。地图工具有待办结果时，按[地图回执契约](架构与接口现状.md#原生-ag-ui)随显式新轮提交已存结果。[追问绑定](../server/ag-ui-interrupt.ts) · [任务状态路由](../server/task-store.ts)

## HTTP 与流内错误

| 状态或事件 | 示例或触发条件 | 调用方处理 |
| --- | --- | --- |
| HTTP 400 | 非法 JSON、请求过大、字段不合规或无效任务编号 | 核对 `error` 及请求体。 |
| HTTP 403 | 访问的 Host、Origin 或局域网来源未获准 | 改用实例配置的访问地址。 |
| HTTP 404 | 查不到原生追问、任务或可读取的现存归档 | 对照原 ID。运行中归档未生成时先查状态。 |
| HTTP 406 / 415 | `Accept` 不接受 SSE / 提交媒体类型非 JSON | 用示例中的两个请求头。 |
| HTTP 409 · `RUN_ALREADY_ACCEPTED` | 同一运行 ID 和同一请求，带 `Location: /api/tasks/<runId>` | GET 该运行的状态与归档。 |
| HTTP 409 · `RUN_ID_CONFLICT` | 同一运行 ID 对应不同提交，同样带原任务 `Location` | 原 ID 继续属于原请求。明确发起另一轮才分配新 ID。 |
| HTTP 409 · `WORKSPACE_TOOL_RESULTS_REQUIRED` | 当前会话的待办地图结果缺失或已变化，响应带 `pendingToolCallIds` | 读取当前待办与原档，按实际已保存结果准备下一次明确提交。 |
| HTTP 409 · 其他冲突 | 追问已被领取、续答水位失效或取消时任务已终结 | 读取原卡或原运行的真实状态。DELETE 的 409 为文本状态响应。 |
| HTTP 422 | 不支持的协议主版本、`parentRunId` 或工具声明 | 使用 1.0 和已登记的工作台能力。 |
| HTTP 429 | 前台容量不足，`Retry-After: 2` | 等待后再发起明确提交。 |
| HTTP 503 | 服务停止受理或无法持久受理 | 若接收结果不确定，先按原 ID 查状态。 |
| HTTP 204（DELETE） | 原任务取消事务成功，响应无正文 | 同流可用 `RUN_FINISHED.outcome.type: "cancelled"` 确认。晚到的远端停止回执从状态另查。 |
| SSE `RUN_ERROR` | 已受理运行遇到执行或终稿交付失败，HTTP 仍为 200 | 按流内失败处理，再读原任务状态和已保存资料。 |

可用下面的命令核验 `406`。它在受理前返回 `{"error":"AG-UI 需要 text/event-stream。"}`。

```sh
curl -sS -i -H 'Content-Type: application/json' -H 'Accept: application/json' \
  --data-binary "$request" "$base/api/ag-ui"
```

重复受理的响应示例（`Location` 指向实际原运行）。

```http
HTTP/1.1 409 Conflict
Location: /api/tasks/a6de3ccc-5532-43ca-a794-d62f99749cf5
Content-Type: application/json

{"error":"该运行已受理，请只读原状态与归档。","code":"RUN_ALREADY_ACCEPTED"}
```

受理后的流内失败帧示例。

```text
data: {"type":"RUN_ERROR","message":"本轮未完成。请查看该运行的已保存记录。","code":"run_failed"}

```

[HTTP 受理和重号处理](../server/ag-ui-workbench.ts) · [终态投影](../server/ag-ui-persistence.ts) · [地图待办查询](../server/ag-ui-workspace-inventory.ts)

## 持久业务操作

发现委托等待用户补答时，原卡在 `GET /api/tasks/:runId/record` 的 `interrupt.operation` 中给出 `operationId` 和 `stepId`。收到此字段时，在原生 `resume` 之外，把原卡上的两项值原样放入 `forwardedProps.oneearth.submission.operationReply`。下面是要合入正常续答请求的字段：

```json
{
  "previousTaskId": "a6de3ccc-5532-43ca-a794-d62f99749cf5",
  "operationReply": {
    "operationId": "5f901d09-e501-4307-b450-cf62efefbe21",
    "stepId": "23d3fc2a-56fd-45ce-9f2a-41778c69793f"
  }
}
```

`previousTaskId` 和标准 `resume[0].interruptId` 指向同一原卡，`runId` 和末条用户消息 ID 属于新的交互。普通提问可以在同会话里继续受理。过期、错步骤、已消费的补答返回 409。服务端无法为经核实的原操作准备续行时，返回 `OPERATION_RESUME_UNAVAILABLE`。

同一地图业务可以发布多个 `STATE_SNAPSHOT.snapshot.oneearth.workspaceEffect`。每个待办包含原 `runId`、`operationId`、`stepId`、`stepOrder`。`stepOrder` 严格递增，中间可以有服务步骤。浏览器创建原轮时发送 `forwardedProps.oneearth.submission.workspacePage.token`，其值是本页面生成的 64 位十六进制凭据。原页面断流后带 `X-OneEarth-Workspace-Page` 读取原运行的当前待办。收到实际观察后，使用同一凭据发送：

```http
PUT /api/workspaces/<conversationId>/actions/<operationId>/effects/<stepId>/receipt
Content-Type: application/json
X-OneEarth-Workspace-Page: <原页面凭据>
```

飞行回执使用 `{kind:"flight",flight:{state,observedAt,...}}`，确认实际到达时带实际 H3 地面点。目录绘制使用 `{kind:"catalogue-presentation",presentation:{conversationId,turnId,batchId,coverageRevision,items}}`，每项绑定原数据集 ID 和版本。200 返回保存的事实；能力凭据或归属失配返回 404，事实与原待办冲突返回 409。归档的 `workspaceEffects` 可读本轮各浏览器步骤。等待状态表明尚未验证回执，整页刷新只恢复已存结果及原任务状态。用户可显式取消。

[工作台运行时](../server/runtime-map-operation.ts) · [回执路由](../server/workspace-effect-routes.ts) · [原追问事务](../server/ag-ui-operation-discovery.ts)

### 从工作台独立发现资料

工作台使用当前输入和会话修订，在原会话提交长操作。此路径直接保存资料批次。用户选择「引用到 Chat」后，下次实际发送的消息才读取相应原批次。

```http
POST /api/workspaces/<conversationId>/actions
Content-Type: application/json
X-OneEarth-Operation-Key: <本操作独立的64位小写十六进制随机值>

{"kind":"discover-materials","actionId":"a6de3ccc-5532-43ca-a794-d62f99749cf5","expectedRevision":0,"query":"查找祁连山冰川前缘资料"}
```

受理返回 HTTP 202 和 `Location: /api/workspaces/<conversationId>/operations/<operationId>`。响应结构如下。

```json
{"operationId":"5f901d09-e501-4307-b450-cf62efefbe21","actionId":"a6de3ccc-5532-43ca-a794-d62f99749cf5","conversationId":"4a5a2f00-e513-4154-8792-b59fe643bd17","status":"queued"}
```

| 请求 | 行为 |
| --- | --- |
| `GET /api/workspaces/:conversationId/actions/:actionId` | 在 202 响应丢失时用原动作和原凭据找回受理结果。 |
| `GET /api/workspaces/:conversationId/operations/:operationId` | 读取当前状态、受理时的会话修订和已归档资料。 |
| `GET /api/workspaces/:conversationId/operations/:operationId/record` | 读取原资料批次及出处。尚无归档时返回 404。 |
| `DELETE /api/workspaces/:conversationId/operations/:operationId` | 持久化取消。成功返回 204，已终结返回 409。 |

这些请求使用提交时的同一 `X-OneEarth-Operation-Key`。错会话、错凭据或未知编号返回 404。会话修订冲突和同动作编号改输入返回 409。已登记的同包重传返回原操作地址。读回和历史重开保持原批次。

原生 Chat 发起明确发现命令时，末条用户消息为「发现资料：<题目>」，`forwardedProps.oneearth.submission.discoveryAction` 带 `{actionId,expectedRevision,accessKey}`。选择原批次后使用 `discoveryReference:{operationId,batchId,accessKey}`，其中私密值属于原操作；与发现动作互斥。服务端使用原档的标题、出处和实际记录。既有静态引用路径整理原批次；后述产品候选按已注册的模型能力接入该批次并支持原轮授权追问。凭据从解析后移出正文、历史与模型资料。`GET /api/tasks/:runId`、`/record` 及取消携带该轮实际绑定的 `X-OneEarth-Operation-Key`，缺失或错误时为 404。产品候选允许引用新轮使用独立 run key，旧 source key 继续只用于核验原资料；旧客户端沿用原凭据的用法保持兼容。

[运行时受理](../server/ag-ui-workbench.ts) · [受保护操作路由](../server/workspace-discovery-operations.ts) · [输入和结果结构](../src/domain/workspace-discovery.ts)

### 工作台集合及专题控件

候选与清单动作使用本次提交的 `context.workspaceCollection`。运行时对原页面、原会话、视图修订、候选顺序和已选版次冻结目标。打开或比较只接收原候选中的编号对应项。保存当前、勾选集合及整批分别读取原保存目标；浏览器实际保存后按原 operationId 读回。收藏、清单和返回动作核浏览器的实际视图。刷新仅读取原事实。

大集合先通过 `POST /api/workspace-collection-snapshots/:conversationId/:runId` 登记完整快照，以原操作访问能力、原页面令牌、用户轮次和快照摘要绑定。这是供本轮使用的暂存，随后照常通过 256 KiB 原生 AG-UI 入口提交 `context.workspaceCollectionReference:{revision}`。该引用和内嵌快照互斥。相同身份的准确登记可读回确认，变更内容返回冲突。此过程不授予额外资料或工具许可，原清单没有截断。

森林日期和 C40 城市的 Chat 切换使用已发布的准确修订与原控件。正在看的图层是工作台上下文，显式数据集附件另核原版次。原页面 PUT 写应用事实，随后只在实际 Cesium 帧确认目标存在时记录绘制；调用仍在等帧时可用原轮操作 GET 读取已保存的应用。网页取证的同网址不同摘录按本轮引用号绑定原操作和步骤，可以冷刷分别打开。

从浏览器恢复的研究清单保留原条目身份，展示与新用途按当前权限复核。返回球面以原批为候选，沿用当时查询、来源、类别和收藏等可见筛选。未另外筛选时保留完整原批限定，显式空选不扩大范围。资料触达的「在球上查看本页」和单条查看则使用当前页面实际已核成员。两种浏览操作独立于已采用的研究范围；显式绘制原权威目录批次继续通过运行时受理和实际绘制回执。

### 科研问答的渠道进度

工作台从当前运行的原操作接收发现和网页取证的进度。worker 将远端已发出的渠道状态与原操作、当前步骤绑定，在一次租约事务中保存检查点和 AG-UI 快照。浏览器断线后可重放同一快照。只有取得实际回执的渠道才显示完成数，终止时仍在运行的查询显示未完成。模型准备、渠道查询和整理答复分别显示；渠道尚未发回事实时页面保留已核的当前阶段。

### 研究进度与来源展示

聊天使用运行时当前阶段和已经收到的操作事实显示准备、等待资料发现、等待读取与整理等进度。同一轮已进入整理时，早期仍保存在快照里的运行中条目不得覆盖当前阶段。工作台跟随最新消息时将首段答复带入视口。用户主动回看上文时保留浏览位置，可用「回到最新位置」恢复跟随。刷新沿原任务读取已交付结果。

来源抽屉按取得渠道显示「专区数据／文献依据／网页来源」。各卡片标明目录元数据、文献索引或实际保存的读据。已读来源分别标明文件清单、摘要、网页摘录或 PDF 原文摘录。数据速览显示本轮记录的条目编号、目录版次、来源和已有访问标记，发布方入口单列。

发现服务返回的目录条目与终稿引用按原操作、批次和条目绑定。海纳条目进入「专区数据」，文献资料库条目进入「文献依据」。海纳来源卡、正文编号及精确匹配的正文标题链接先打开「数据速览」。从来源抽屉打开的速览停靠在该抽屉底部，普通内容预览也留在同一抽屉。关闭抽屉并返回对话时恢复打开抽屉前的工作台预览状态。在速览里选择「预览原目录记录」才进入「内容预览」。关闭内容预览返回原速览及触发位置，继续关闭速览返回来源列表或正文。发布方入口可独立打开。旧归档只有在已保存回执能唯一确认标题、网址和目录记录时才恢复这一入口。同一网址的独立网页引用按其原编号和证据保留在「网页来源」。
