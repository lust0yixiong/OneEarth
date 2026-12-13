# 工作台 AG-UI 接口契约

工作台向同源运行时提交 AG-UI 1.0 请求，受理后在同一个 HTTP 响应接收 SSE。网页使用 `@ag-ui/client` 1.0.5 的 `HttpAgent`，命令行可直接调用同一入口。工作台访问仍受部署的 Host、Origin 和局域网网段校验。以下示例适用于获准访问的实例，首次提交会实际执行一轮模型。[运行时入口](../server/ag-ui-workbench.ts) · [AG-UI HTTP 绑定](https://docs.ag-ui.com/spec/1.0/basic/transports/http-sse) · [访问范围](部署与恢复.md#原生-ag-ui-发布与回退)

对于已采用研究范围的会话，引用目录条目时同时提交当前 `workspaceResearch` 的修订与动作号，以及所引原 Chat 的出处绑定。球体上条目的编号对应原答复中的编号。地图操作的 ID 标识绘制和回执；出处读取使用原答复的 run ID 及其读回凭据。重开会话、重新显示同一批次和引用其中一项均沿用原身份。

通过证据阅读器引用已发布的论文表格时，`context.citation.locator` 中的内容 ID、表和原行号交服务端核对。执行器取得已选行的出处和有界字段，回复可保留该行引用。已选会话范围的修订继续独立核对。

## 提交一轮 Chat

工作台新增的可选字段位于 `forwardedProps.oneearth.submission.context.browserTurnFrame`，沿用版本 1 和原有 SSE 事件。`presentation` 说明可指代的视图。`answerSelection` 和 `hourly` 分别表示回答表选区和逐时降水选区，每次最多一种。回答表按原表从零计数，不能用排序后的行位置。详见[结构和限制](工作台研究界面-联调.md#请求与兼容)及[视觉上下文](组件四态与工作台.md)。已有论文表格继续用 `citation.locator`。

示例需要 `curl`、`jq`、Node.js，以及实例已经配置的 DeepSeek Flash。先在同一终端执行以下命令。将 `base` 换成要联调的工作台地址。

```sh
base=http://127.0.0.1:5474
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
    --data-binary "$1" "$base/api/ag-ui"
}
post_run "$request"
```

- `threadId` 对应会话。每次新运行用新的 `runId` 和末条用户消息 ID，分别对应任务和用户轮次。三者均使用小写 UUID。
- 用户问题来自最后一条 `role: "user"` 消息，最长 4,000 字符。业务上下文与新轮执行器和模型选择放在 `forwardedProps.oneearth.submission`。可选项及错误码见[运行时与执行器契约](运行时与执行器-接口.md#执行器和模型选择)。旧客户端仍可发送 `config`。先前的对话由服务端从同会话的持久记录读取。
- 提交 JSON 请求体上限为 256 KiB。普通 Chat 可用空 `tools`。需要地图动作时使用[工作台工具声明](../src/domain/native-workspace-tool.ts)和[地图回执契约](架构与接口现状.md#原生-ag-ui)。[请求解析](../server/ag-ui-input.ts) · [业务校验](../server/runtime-input.ts) · [请求体限制](../server/runtime-api-service.ts)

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

受权资料发现的规划明确地区或时间后，运行时将原操作的 `researchIntent` 与本地定位结果 `researchRegion` 随检查点保存。当首阶段的首项操作是资料发现时，可通过名为 `oneearth.research-focus` 的 `CUSTOM` 事件发布这一范围。该事件的 `value` 同时携带 `researchIntent` 和 `researchRegion`，与研究进度和工作台状态快照分别传送。它只绑定原运行，用于地球上的范围标注和镜头定位。同轮镜头优先服从浏览器最后一次手动操作。答复归档继续使用 `response.researchIntent` 与 `response.researchRegion`。定位结果只用于视图展示。

[公开事件与终态写入](../server/ag-ui-persistence.ts) · [研究进度结构](../src/domain/native-agui-research-progress.ts) · [答复交付和出处](架构与接口现状.md#研究答复输入与证据降级)

## 原任务恢复、取消和追问

SSE 在收到终态之前断开时，按原 ID 读取状态。状态为 `queued` 或 `running` 时可继续查询，已保存的 `runtimePhase.phase` 用于恢复等待提示。其中 `waiting-executor` 表示原模型结果待核实，可以明确取消。已终止的运行直接按终态处理。终态出现后读取原档，并核对 `id`、`conversationId`、`turnId`。归档只有在存在可交付的记录时才返回 200，失败或取消也可能只有状态而无归档。状态和归档都可能有顶层 `researchProgress`。断流或退出 `curl` 只结束当前连接，恢复流程使用 GET。明确取消才发送 DELETE，可从另一个终端执行，令 `base` 和 `run_id` 指向原运行。

```sh
curl -sS -i "$base/api/tasks/$run_id"
curl -sS -i "$base/api/tasks/$run_id/record"

# 仅在需要停止该运行时执行
curl -sS -i -X DELETE "$base/api/tasks/$run_id"
```

普通文字追问会以 `RUN_FINISHED.outcome.type: "interrupt"` 返回。下面的命令用于原卡 `responseSchema` 接受文字时。示例沿用上面的请求对象和会话，`run_id` 应为实际发出原追问的运行 ID。

```sh
interrupt_id=$run_id
answer='只看 2020 年至 2023 年。'
next_run=$(new_id)
next_turn=$(new_id)
resume_request=$(printf '%s' "$request" | jq --arg parent "$interrupt_id" \
  --arg next "$next_run" --arg turn "$next_turn" --arg text "$answer" '
  .runId = $next |
  .messages = [{id: $turn, role: "user", content: $text}] |
  .forwardedProps.oneearth.submission.previousTaskId = $parent |
  .resume = [{interruptId: $parent, status: "resolved", payload: {text: $text}}]
')
post_run "$resume_request"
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

## 隔离候选：同轮多批次资料归档

2026-11-29 首批精确树 `318f716470d159e2bfb468d8c87f896c3517f755` 的 R05–R07 修复已通过外部总体复审。本节保留该阶段的多批次接口，不改变正式 5474 部署；下节默认入口产品候选为新的待审批次。执行器可以在同一 `runId` 内依据原回执继续提出操作。Chat 保留一个终态，每项操作仍按自身 `operationId` 保存状态、批次和实际来源。对本轮明确依赖的操作，收到回执后必须交回原执行器再决定交付；不能等回执到达后直接发布此前生成的正文并附上后来取得的来源。

候选的答复保留单项兼容字段 `response.workspaceDiscovery`（按确定的受理阶段和调用次序选择最后一个已完成批次），新增 `response.workspaceDiscoveries` 列出截至交付时已保存的全部批次。AG-UI 完整路径为 `RUN_FINISHED.result.oneearth.response.workspaceDiscoveries`，GET 归档的路径为 `result.workspaceDiscoveries`。每项含原 `operationId`、`batchId`、原问题和资料条目/出处。它们不表示所有仍在执行的独立工作已经结束。独立操作后到的结果从其原操作入口读取，不修改已交付的 Chat 正文或产生第二个终态。

原 `GET /api/tasks/:runId`、`GET /api/tasks/:runId/record` 和取消入口核对本轮关联的全部受保护资料操作。首批原操作按受理时的工作台凭据核验，缺少凭据或任一项归属不符即不可读取。后述产品候选为引用答复另存新 run key/source binding，不能将它混同为旧操作的直接读取凭据。归档保护同时识别单项及多项字段，普通追问不会把受保护批次偷偷作为一般历史材料。继续研究可以分别核验显式原批次，也可以按后述真实 parent/run 凭据核验原轮快照。

明确取消原轮会关闭随原轮取消的未完成操作，获准独立操作继续按原受理规则推进。单项取消和整轮取消使用同一业务保全规则，原操作中已校验、且绑定原批次和问题的部分资料仍可从原操作状态和归档读取，并标明取消及不完整。迟到回执仍归原操作，不改写已确定的 Chat 终态。取消某项被本轮等待的操作时返回 `EXECUTOR_DEPENDENCY_CANCELLED`。若下一阶段已经受理，旧续接的只读结果暂不可得时先核对并沿下一阶段原身份等待或推进，在前移前按原租约保存独立的未知历史，不重发旧调用；它自己的就绪、依赖和固定期限仍有效。原执行器会话停驻不能确认，或没有可接续的已受理下一阶段且旧结果仍未知时，分别记录 `EXECUTOR_SESSION_UNCONFIRMED`、`EXECUTOR_RESUME_UNCONFIRMED`，保留已得资料。客户端按原身份只读状态与归档，不创建一个新运行来自动重试未知模型调用。完整候选规则见[运行时与执行器接口](运行时与执行器-接口.md#隔离候选执行器同轮多操作与原会话续接)。

## 隔离产品候选：授权追问及原操作索引

本节为默认 Flash 最小产品链的修复候选接口草稿，正式 5474 未启用。产品树 `43b3b695e848fa5b825680ef6df5fac75011684b` 被总体复审退回，本次补齐持久多工具受理恢复和仅独立工具的真实确认，仍待总体复审及精确树独立验收。新轮的 `X-OneEarth-Operation-Key` 是该轮独立生成的私密读回凭据；引用的旧资料保留它们各自的原凭据。两者不能相互替换。私密值不进入模型提示、用户正文或公开归档。

单批引用沿用 `submission.discoveryReference:{operationId,batchId,accessKey}`，其中 `accessKey` 属于原操作。两个 ID 分别核验，可以与旧档一样不同；服务端只接受该操作真实保存的批次，伪造 batch 仍为 404。新整轮引用使用 `submission.discoveryRunReference:{runId,accessKey}`，其中 `accessKey` 属于被引用的原轮。两种来源引用互斥。正常追问可以同时带真实的 `previousTaskId` 与原轮引用，二者必须指向同一原轮；服务端核对同会话、原轮终态和实际来源权限后冻结材料。客户端只在拥有上一实际回答的同会话读回凭据时为自然追问携带它；客户端历史文字不是授权。选择更早资料时使用明确的批次或整轮引用。现有确认、澄清和观测流程仍沿自己的原卡及权限规则处理。

错误或缺失的受保护 parent/source 凭据在调用模型前返回 404。路径不支持新的整轮引用时返回 422，不会悄悄去掉引用继续发模型请求。纯历史答复没有新操作时，`GET /api/tasks/:runId` 与 `/record` 仍使用新轮凭据；旧 source key 不能当作新轮凭据。关闭产品注册后已有保护继续生效。关闭时的现行单批静态整理也保存独立的新轮读回绑定，并兼容旧客户端将来源凭据同时作为该轮读回凭据的用法。

新增同源只读接口：

```http
GET /api/tasks/:runId/operations
X-OneEarth-Operation-Key: <原轮读回凭据>
```

成功返回 `Cache-Control:no-store`，内容为 `{version:1,runId,conversationId,operations:WorkspaceDiscoveryView[]}`。它验证真实原轮/会话、原执行绑定和每项操作的访问范围，按受理阶段、调用次序及操作 ID 稳定排序。不存在或无权读取时为 404。没有实际受理操作、但原轮可读时返回空列表。重复 GET 不启动执行器、重投发现或创建新操作。

`operations` 只列这一轮实际受理或真实绑定的操作；被引用的旧批次不会因此得到新执行归属。每项视图含原 `operationId`、状态、问题、研究修订及已有稳定 `result`。当前索引不把仍在变化的 working checkpoint 自动变成可引用模型材料。取消已把合法部分资料保存为原操作结果时，索引和原操作归档可读这些资料及取消/不完整说明。

取消而尚未成文的 Chat 允许 `/record` 为 404。工作台可用这一索引找到所有实际原操作，再打开已有的原操作资料；无需伪造 Chat 终稿。Chat 的 `workspaceDiscoveries` 可包含此前获准引用的原批次，前端只能把它们作为来源展示，不能据此猜测“本轮新 key 能直读那个旧 operation”。继续使用这一回答的完整资料时引用该回答的原轮及其私密凭据；只有索引确认的实际操作，才登记相应的直接操作读回句柄。


产品执行器的一份模型决策可以受理多项资料操作。API 在部分事务提交后丢失时，worker 按原持久决策及稳定调用身份补齐缺失项；原模型调用不重复，原范围、权限和预算保持。读取索引仍是只读行为，不负责触发补齐。明确政策拒绝给出唯一失败终态并保留先前受理的操作和可读资料；503 或数据库暂错按原恢复期限让出步骤重试，逾期报告 `EXECUTOR_ADMISSION_RECOVERY_UNCONFIRMED`，不冒充永久政策拒绝或重新发模型。

若本次决策只有获准独立操作，全部持久受理后即可交付「已受理 N 项独立资料查找，可在本会话资料记录查看进展和结果。」这只是受理确认，操作可以仍在执行、已经完成或后来被单项取消；Chat 不等待它们，也不因它们迟到产生第二个终态。资料进展与结果继续从本会话资料记录、原轮操作索引和原操作入口读取。只要决策含一项本轮等待的操作，就不能用这一确认提前成文，必须等待原回执并由原执行器决定答复。

### 工作台原出处与冻结目录

引用以前答复时，`context.attachedScope` 保留原答复编号、出处序号及浏览器显示的身份。工作台在新轮请求的 `answerReferenceSources` 携带对应原答复访问凭据，运行时按同会话原答复和服务端原出处核验并冻结。源凭据只用于本次受理。引文的 `citationNumber` 是本轮编号，`number` 保留原答复序号，连续引用携带原出处身份。相同网址的不同原节选各按本轮编号展开与恢复。只保存标题和网址的原记录以链接资料交付。

自然续问沿用 `previousTaskId` 和 `discoveryRunReference`。在同一会话的最近已完成答复和已采用研究范围都核对成功时，运行时可提供上一答复已核对并交付的有界目录线索。执行器据本轮问题选择是否使用，序号有歧义时先澄清。显式引用仍是建立本轮编号出处的入口。

数据集详情提问随后续版次仍使用该轮冻结的目录事实。终稿和归档的 `datasetMetadata` 保存原编号、版次、目录说明与摘要，工作台的本轮目录打开入口直接使用冻结记录。授权原引用及连续引用保留该事实。旧批次只有稳定资料编号时无法证明其版次，运行时拒绝把当前目录版本归到原批次。

## 隔离候选：产品执行器澄清与人工领取

Flash 的 `clarify` 是独立的持久决策。协议为 `{kind:"clarify",message:"原问题",options:["选项一","选项二"]}`；`options` 可省略，服务端分配稳定选项 ID，并把规范 `prompt` 和 `responseSchema` 保存到原调用。原卡以原 `runId` 作为 `interruptId`，仍经本页的标准 interrupt/resume 和工作台卡读回。原问题、原调用及适用的服务端研究修订和授权资料上下文共同绑定目标。旧版已经作为普通答复结案的记录不反向改造成卡。

产品卡的人工答复或放弃使用同会话新 run，并分别提供两份能力凭据：

```json
{
  "forwardedProps": {"oneearth": {"version": 1, "submission": {
    "previousTaskId": "<原 interruptId>",
    "clarificationReference": {"runId": "<同一原 interruptId>", "accessKey": "<原卡运行凭据>"}
  }}},
  "resume": [{"interruptId": "<原 interruptId>", "status": "resolved", "payload": {"optionId": "option-1"}}]
}
```

其他必填工作台字段、末条实际用户消息和会话身份仍按正常请求提供。HTTP `X-OneEarth-Operation-Key` 是新 run 自己的新凭据，不能用原卡 key 替代；`clarificationReference` 只授权消费指定原卡，不授予新 run 读取其他原操作的能力。该字段仅在标准 resume 与相同 `interruptId` 一起合法，参与提交指纹；服务端消费原始 key 后仅保存核对过的摘要与来源绑定，不把原始 key 写入运行 body、事件或模型输入。原卡与新 run 的状态/归档各用各自 key，错误或缺失 key 不得读回受保护运行。

服务端固定原卡的适配器版本、模型配置、研究目标和获准上下文。界面设置的变动只影响新独立轮。提交前与领取事务内均核原卡身份及原权限；答复还核当前研究修订，目标改变返回 409，原卡不被领取。相同卡的两个新 run 争抢仅一份可消费。现有工作台写确认仍使用原 `pending.proposedAction`、`proposalOrigin` 和发布修订，确认卡的 resolved 答复除明确 decline 且无补充文字外，均在领取前复用领域发布目录的真实 HTTP、内容 SHA/ETag 和目标成员核验，旧浏览器 view 不能代替当前发布事实；stale 或不可核对返回 409 且不领取。领取事务重新核原目标，业务应用继续执行原领域发布重验以防检查后变化。明确 decline 与 cancelled 放弃不查询业务发布目录、不产生业务动作。Flash 自造 `confirmation`、动作或修订字段在解析时被拒绝，本批尚未新增 Flash 写能力。

原产品卡已经 resolved、cancelled 或 unavailable 后，普通新提问可以把原卡作为获准历史引用，继续使用当前新轮设置；服务端只按原产品决策与实际持久卡状态解除该卡的续接分流。unavailable 表示原卡不再可领取，并不抹去其真实历史。过期卡继续禁止 resume；它作为普通历史不消费、不重开。历史资料仍须提交原来源凭据，新轮使用自己的独立 key；这不会重新打开原卡或原取消终态。未消费的 pending 卡仍须明确答复或放弃，提交事务继续执行原单次领取检查。冷刷只读取这些持久事实，不自动续发模型。

卡的“稍后回答”只关闭卡且保留草稿，不提交请求、不领取原卡。“放弃回答”以新 run 发送同一原卡引用和 `status:"cancelled"`，省略 `payload`；放弃同样必须核原卡凭据，新 run 保留自己的独立访问摘要，不调用模型、不新增资料操作。放弃与补答复用同一领取事务，取消或迟到结果不会增加原轮终态。取消后可能只有状态而没有可交付 `/record`，沿既有归档语义返回 404。

API 在首项操作尚未受理时重启，先按原持久决策及授权恢复原轮；浏览器只读原 `runId`，不另建轮自动重试。请求已发但结果真正未知时，状态读回 `runtimePhase.phase:"waiting-executor"`，标准进度步骤为 `executor-wait`，界面显示“模型结果待核实”。原轮仍可明确取消。已保存的澄清决策恢复为同一原卡，冷刷新不生成新问题或新模型请求。

### 统一动作链的目录呈现（隔离候选）

`present_catalogue` 的模型提案只携带运行时给出的 `targetRef`。运行时以原归档目录批次、`authoritative-grid-catalogue` 渠道、ready 覆盖及修订、sourceIds 与原海纳记录版本产生目标；公开资料发现的标题或浏览器候选列表不授予绘制权限。当前入口仅接受完整原批次，最多二十个可核对条目。源 `sourceRunId/sourceTurnId/sourceBatchId` 与当前执行 `operationId/stepId/runId/turnId` 分开保存，不改写源批次归属。

工作台明确操作复用 `POST /api/workspaces/:conversationId/actions`，目录动作正文为 `{kind:"present-catalogue",actionId,sourceRunId,sourceBatchId,targetRef,expectedResearchRevision,context,workspacePage:{token},sourceReference:{accessRunId,accessKey}}`。新动作访问能力沿用 `X-OneEarth-Operation-Key`；原目录来源能力在 `sourceReference` 中单独提交，仅消费核验，服务端只持久其 hash 与原来源关系，不把原始 key 放入操作、模型、会话或事件。页面执行能力仍为原内存 page token。浏览器在唯一 POST 前保存 actionId、访问能力和请求导航记录，页面 token 不写入浏览器持久存储。相同请求返回原受理，内容、目标、页面或访问能力冲突不创建第二项。`GET .../actions/:actionId` 只读原操作；`DELETE` 取消原操作并保全已有资料。冷刷只读原事实，不再次提交或继承未知绘制的执行权。

动作读回含 `operationStatus`、`effects` 和独立 `result`。业务确已应用时才返回 `status:"applied"`，等待为 `accepted`，失败、取消或未应用终态为 `rejected`。`workspaceEffects` 数组按 `(operationId,stepId)` 保存各步骤；单个 `workspaceEffect` 字段仅用于旧消费方兼容。视口可串行应用多个待办，但不以单个当前槽覆盖原步骤事实。

原页面在相关导航、呈现及研究修订仍匹配时应用目标。真正 Cesium `postRender` 必须核对已安装原批次、覆盖修订、可见条目与各条目版本，再回传 `rendered/failed/superseded`。目录业务应用沿下述独立 application 接口保存；实际绘制回执不把应用状态合并成绘制成功。这里呈现的是目录条目及所属区域，不宣称已经加载栅格或观测影像。失效页面和版本变化返回未应用或被替代，未知结果不自动重画。重复同一事实读回原受理，冲突事实拒绝，迟到事实仍绑定原操作与步骤。

产品执行器关联的地图 worker 只完成原操作并保存真实结果，不直接写 Chat 终态。依赖回执回到原执行器，由它决定后续动作或交付；旧非产品地图流程保留既有终态边界。人工确认卡展示原目录标题、条目及数量，使用 `metadata.oneearth.runtimeAction=true`。新 AG-UI run 使用新交付能力并携带原卡访问能力领取一次；同页可以沿原内存页面能力继续，冷刷页面不能自动接管。确认自由文字不是批准，原精确批准选项才允许执行。

`query_catalogue` 复用既有时空覆盖与精确目录查询链，模型只引用服务端下发的原采用范围或明确单次授权范围 `targetRef`，临时选区不自动成为授权范围。运行时同事务受理 `query-catalogue` 操作及 service 首步，worker 在原租约下核原覆盖修订，再按 sourceIds 取得精确论文/海纳目录记录，调用原 `gridCatalogueAnswer/gridCatalogueBatch` 形成原操作拥有的目录批次。ready 零结果与缺项分别如实保留；只有收到真实 service 回执的完成操作才产生后续绘制目标。新目录来源的 taskId 是实际查询 operationId，turnId 和 batchId 保留原步骤身份，后续绘制和 Chat 不改写它们。

最终 Chat 通过 `catalogueResults:[{source:{operationId,accessRunId},result}]` 展示各次真实目录回执，按实际阶段及调用顺序排列；顶层 `catalogueSource` 和原目录字段仅兼容最新批次。工作台逐批显示原条目和版本，可明确请求再次呈现某一原批次。读取原资料的能力按 `accessRunId` 找回，新的呈现动作仍使用独立新能力；原目录直读、操作受理与 Chat 交付分别授权。

### 原轮全域操作找回与独立应用事实（修复候选，待复审）

`GET /api/tasks/:runId/operations` 保留 `version:1` 及旧资料查找 `operations` 字段，另返回 `runtimeOperations`。新数组按原执行器阶段、调用顺序列出该原会话的资料发现、研究范围、目录查询和目录呈现操作，包含 `operationId/accessRunId`、能力、状态、原步骤和已保存的领域回执。步骤含独立应用事实及迟到标识，但不返回原 page owner、传输请求、模型配置或访问能力。该索引不依赖 Chat 已成文；`/record` 尚不可用、整轮取消及冷刷后仍可按浏览器保存的原 run 身份读取原操作和资料。

`GET` 或 `DELETE /api/tasks/:runId/operations/:operationId` 返回 `{version:1,runId,conversationId,operation}`。当前 run 的访问能力只授权经过持久原 session、真实人工领取关系核验的成员操作。已终态的取消请求返回原状态，不覆盖已生效结果。工作台在活跃轮次内联展示已返回的候选资料，并在浏览器应用目录或范围效果前核验原操作和步骤。历史批次重现、确认卡续答、独立资料发现及「查看工作台操作」继续由各自的入口承接。单项运行时操作的取消仍可通过获准的 HTTP 接口调用，工作台输入框上方已移除「查看本会话操作记录」独立列表。刷新及重开只读取原记录，不重新提交模型、动作或呈现。

人工 child 可以按自己的 run 能力看原 session 索引，原资料来源直读仍使用其真实 `accessRunId` 对应的旧来源能力。目录卡显式呈现时，浏览器按该身份读取已保存的原能力，另生成独立的新 action 能力；缺少原能力时明确提示，不以 child 新能力或随机值替代。原来源能力经 `sourceReference` 只消费核验，未混入新操作、模型、事件或持久请求。

目录业务应用另使用 `PUT /api/workspaces/:conversationId/actions/:operationId/effects/:stepId/application`，正文 `{state:"applied"|"not-applied",observedAt,targetRevision}`，并提交原页面能力。`targetRevision` 绑定原目标、来源批次及条目版本、原相关视图和研究修订；只有服务端原步骤的冻结值匹配才受理。应用时间须处于原步骤允许窗口，原窗口内事实可在取消或过期后迟到保存。应用事实按原 `(operationId,stepId)` 独立、不可变地保存：相同事实返回原结果，冲突拒绝，不把缺字段或后来的 `not-applied` 覆盖真实 `applied`。

应用事实不会完成 browser step、唤醒新业务或交付 Chat。实际呈现仍使用原 `/receipt` 记录 `rendered/failed/superseded`，两者各自幂等；实际已发生的帧在应用 HTTP 确认等待期间保留，不能再次应用目标。未取得应用事实时返回 `unconfirmed`，不称已应用或未应用。取消、超时和页面关闭保全已存应用事实，迟到呈现仍归原步骤，不重开已终态 Chat。地图事实事务按原操作再原步骤加锁；AG-UI 投影在事实提交后进行，不用跨反向锁序维持事实。

没有独立数据几何的合法目录元数据仍可显示其**原授权目录成员区域**。目录 point/label 的锚点取原 H3 区域几何中心，原点选位置仍是原范围条件，两者都不代表条目观测坐标。实际 Cesium 实体安装及 `postRender` 后，消费方再核原来源、覆盖修订、已安装版本、实际 viewport 和未被非球体内容遮挡的可见性；不要求存在数据 footprint 的 React pin，也不以 DOM 标记或空画布认定成像。界面明确“目录成员区域；条目数据几何尚未核实，未加载观测影像”。被遮挡而拒绝的帧不记为已回执；后续真实可见帧可继续核验，同一原目标不重新应用。

目录卡同时显示已展开条数、权威覆盖总数、原版本与 `partial` 限制。原目录整理最多展开二十个已核对身份；未展开或尚未取得元数据的来源不称零覆盖，也不称完整清单，保留原 `answerNotes.limitation`。独立工作台研究范围动作在 `accepted` 时可从“查看工作台操作”取消，沿同一 `/actions/:actionId` DELETE 和原 action 能力核权；已生效动作只读回原结果，不反向清除或改写已保存范围。

新待办在真正应用前还会通过原 run-bound 索引或原手动 action GET 核该操作和步骤仍活动，并再次核同页、信号、版本和相关视图。读取未知或已取消时不应用；已有应用事实时不再应用同一步，只能读取或继续原观察。该 GET 与浏览器实际应用之间仍存在取消竞争，不能声称原子阻断所有迟到应用；真实迟到事实保持原操作归属，不复活状态。当前 child 的 run 能力可用于其原 session 索引和成员取消；资料“引用到 Chat”仍按该项真实 `accessRunId` 读取旧来源能力，不把 child 能力伪装成原资料能力。


### 同一原执行器会话的目录视图续接（送审草稿）

后续阶段再次呈现原目录时，以可核对的前一次实际视图事实推进本会话的绘制基线。服务端绘制 command 的可选 `expectedView` 是受理时冻结的原相关工作台视图，不由模型选择。原页面在只读核对原操作及步骤仍可应用后，再比较实际页面视图；外部导航、呈现或版本变化仍返回 `superseded`，不会把新页面或其他资源当作本轮的合法变化。

仅在原独立 application 已确认 `applied`、原目标全部准确版本已由 Cesium settled-camera `postRender` 确认可见后，浏览器才可在绘制 receipt 附上 `resultingView:{version:1,targetRevision,observedAt,view}`。浏览器再等一帧 RAF，核对已经提交的原 `mapResult`、当前渲染器相机、原页面导航和呈现修订仍匹配，才采集这个精确视图；该字段不代替独立应用或绘制事实。相机尚未到达、React 状态未提交、部分呈现、应用结果未知或外部操作发生时，都不产生后继视图基线。

服务端仍按原 operation→step 锁序保存绘制回执，核原页面 owner、`targetRevision`、独立应用事实、来源批次、覆盖修订和全部条目版本。后继视图只允许该原目录实际应用后的 earth/catalogue、selection/grid/filter/layer 及原目录成员；不能带入其他活动图层、案例或未授权资料。原步骤保存可读事实；相同回执幂等，后到的不同视图不能覆盖原事实。

运行时只能从同原页面的 `complete` 操作、完整且非迟到的原 browser 步骤和独立 `applied` 事实取得 before→after 过渡，并要求 before 与当前派生基线相同，才将 after 作为后续阶段的冻结视图。原 session 的初始上下文不改写，新卡仍精确核对该阶段的原对象和视图。取消、超时、迟到或缺事实仍归原 operation/step 保全，但不给新的视图基线。一次决策中多个呈现动作的冻结对象不能相互追改；当前接口在受理前明确拒绝同阶段多项呈现，执行器可在读回前一项真实结果后于后续阶段再提案。

视图事实仅用于运行时的新旧状态核验，不授予新资料读取、研究范围或工作台写权限，也不整份混入供应商的模型输入。实际来源、业务应用、实际绘制和 Chat 交付继续分别记录；本段实现仍待准确集成候选的独立浏览器复验。


### 自身研究范围回执与原页面绘制 guard（送审草稿）

`publishResearchRange` 继续让每次真实研究修订变化使原呈现失效；不删除全局失效，也不把新修订直接当作旧操作的执行权。浏览器额外保留内存中的逐 ordinal 失效原因：研究快照记录同 conversation 的前后 `revision/actionId`，其余呈现变化记为不可解释事件。原页面同时保留最初已知研究身份及已接受的呈现 ordinal；这些数据和页面能力均不持久化给冷刷页面。

仅新阶段的 v2 目录步骤准备在原页应用时，可用当前真实 run 能力读取已有受保护原会话操作索引。范围条目的可选 `researchTransition:{stepId,beforeRevision,beforeActionId,revision,actionId}` 由服务端严格核原 action、原 service 步骤、完整非迟到回执和业务成功事实后提供；地图条目的 `frozenResearchRevision` 来自该操作原受理 ledger，均不由浏览器或模型声明。

浏览器要求从原页面 ordinal 到当前 ordinal 的每个事件都是确切研究范围变化，且其整个 revision 区间可由同 session 更早阶段 `complete` 的范围操作逐项 +1 连成，`beforeActionId` 必须衔接上一项真实 `actionId`。一次快照可合并多次修订，但不能省略中间业务回执。当前全局研究身份必须等于链尾，修订必须等于地图原冻结修订；原 map 的原 browser step 仍须等待。这样才能只推进该原 page 的 guard，随后仍走 `expectedView`、原来源版本和实际渲染核验。

外部手动动作、其他 Chat、同阶段范围动作、失败或取消、迟到、缺失/重复/冲突事实、失效日志窗口缺口或其他呈现变化均不能继承。保护 GET 前后还核 conversation、导航 generation、呈现 generation 和研究身份均未变，原 page 的导航 generation 必须匹配；真实导航不以范围回执抵消。冷刷页面没有原能力和日志，不恢复未知绘制；已生效但尚未绘制的旧步骤也不会因为后续范围回执被重画或复活。

范围业务可能使本页的清除范围控件合法出现或消失。运行时只依据相同已核范围事实增删派生 `workspaceView.operations` 的这一项，保留原相机、网格、筛选、资源、图层及其余字段；当前实际页面仍须精确匹配该阶段冻结视图。这一派生不授予新范围资料读取或清除写权限，新动作仍沿同一受理和原用户确认。

这些读取与浏览器实际应用并非跨服务原子事务；GET 后尚未反映到本页的外部变动仍可能竞争。已经实际发生的应用和迟到渲染事实继续绑定原 operation/step 保全，不据此声称阻断了所有迟到应用，也不产生第二个 Chat 终态。以上守卫新增实现仅做定向开发检查，完整 adopt→query→两次呈现及外部范围负例仍待准确集成树的独立浏览器验收。


### 工作台集合及专题控件

候选与清单动作使用本次提交的 `context.workspaceCollection`。运行时对原页面、原会话、视图修订、候选顺序和已选版次冻结目标。打开或比较只接收原候选中的编号对应项。保存当前、勾选集合及整批分别读取原保存目标；浏览器实际保存后按原 operationId 读回。收藏、清单和返回动作核浏览器的实际视图。刷新仅读取原事实。

大集合先通过 `POST /api/workspace-collection-snapshots/:conversationId/:runId` 登记完整快照，以原操作访问能力、原页面令牌、用户轮次和快照摘要绑定。这是供本轮使用的暂存，随后照常通过 256 KiB 原生 AG-UI 入口提交 `context.workspaceCollectionReference:{revision}`。该引用和内嵌快照互斥。相同身份的准确登记可读回确认，变更内容返回冲突。此过程不授予额外资料或工具许可，原清单没有截断。

森林日期和 C40 城市的 Chat 切换使用已发布的准确修订与原控件。正在看的图层是工作台上下文，显式数据集附件另核原版次。原页面 PUT 写应用事实，随后只在实际 Cesium 帧确认目标存在时记录绘制；调用仍在等帧时可用原轮操作 GET 读取已保存的应用。网页取证的同网址不同摘录按本轮引用号绑定原操作和步骤，可以冷刷分别打开。

从浏览器恢复的研究清单保留全部原条目。返回球面以原批为候选，沿用当时查询、来源、类别和收藏等可见筛选。未另外筛选时带回完整原批。资料触达的「在球上查看本页」和单条查看则使用当前页面实际已核成员。两种浏览操作独立于已采用的研究范围；显式绘制原权威目录批次继续通过运行时受理和实际绘制回执。

### 科研问答的渠道进度

工作台从当前运行的原操作接收发现和网页取证的进度。worker 将远端已发出的渠道状态与原操作、当前步骤绑定，在一次租约事务中保存检查点和 AG-UI 快照。浏览器断线后可重放同一快照。只有取得实际回执的渠道才显示完成数，终止时仍在运行的查询显示未完成。模型准备、渠道查询和整理答复分别显示；渠道尚未发回事实时页面保留已核的当前阶段。

### 研究进度与来源展示

聊天使用运行时当前阶段和已经收到的操作事实显示准备、等待资料发现、等待读取与整理等进度。同一轮已进入整理时，早期仍保存在快照里的运行中条目不得覆盖当前阶段。工作台跟随最新消息时将首段答复带入视口。用户主动回看上文时保留浏览位置，可用「回到最新位置」恢复跟随。刷新沿原任务读取已交付结果。

来源抽屉按取得渠道显示「专区数据／文献依据／网页来源」。各卡片标明目录元数据、文献索引或实际保存的读据。已读来源分别标明文件清单、摘要、网页摘录或 PDF 原文摘录。数据速览显示本轮记录的条目编号、目录版次、来源和已有访问标记，发布方入口单列。

发现服务返回的目录条目与终稿引用按原操作、批次和条目绑定。海纳条目进入「专区数据」，文献资料库条目进入「文献依据」。海纳来源卡、正文编号及精确匹配的正文标题链接先打开「数据速览」。从来源抽屉打开的速览停靠在该抽屉底部，普通内容预览也留在同一抽屉。关闭抽屉并返回对话时恢复打开抽屉前的工作台预览状态。在速览里选择「预览原目录记录」才进入「内容预览」。关闭内容预览返回原速览及触发位置，继续关闭速览返回来源列表或正文。发布方入口可独立打开。旧归档只有在已保存回执能唯一确认标题、网址和目录记录时才恢复这一入口。同一网址的独立网页引用按其原编号和证据保留在「网页来源」。
