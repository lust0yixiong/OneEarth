# 运行时与数据发现服务

运行时持有研究记录、轮次、引用和研究者确认，发现服务持有一次受托任务及渠道检索过程。网页使用同源运行时任务接口，不直接调用发现端。服务关系与端口示例见[架构与接口现状](架构与接口现状.md)。

**0.4.2 修订送审**　[01 绑定原服务](运行时与执行器-接口.md#01-委托归属) · [02 题目索引](#02-题目索引专权) · [03 发布头](#03-论文发布头) · [04 普通投影](#04-普通投影分权) · [05 空终页](时空数据服务-接口.md#05-空投影终页) · [06 规范化](时空数据服务-接口.md#06-几何规范化)

## 委托与取回材料

主线 `63dbc28` 与未验收候选 `ae8044c` 均有同机发现 A2A。跨服务共用[模块边界与服务调用规范](模块边界与服务调用规范.md#a2a-互通与专业接口)。下表是发现端已挂载的操作，其余服务不继承这些业务消息或权限。

[A2A v1.0.0](https://a2a-protocol.org/v1.0.0/specification/) 第 11 节列出 HTTP+JSON 绑定。同机回环请求发 `A2A-Version: 1.0`，发现操作也读同名查询参数。缺失或不支持返回 400 `VERSION_NOT_SUPPORTED`。带正文的 A2A POST 要求 `application/a2a+json`，直接发 `application/json` 会收到 400 `CONTENT_TYPE_NOT_SUPPORTED`。这是本端的媒体类型限制，不能照搬到其他服务。

[服务卡](../server/discovery-a2a-server.ts)的服务 `version` 为 `1.0.0`，`supportedInterfaces` 指向实际回环端口，声明 `HTTP+JSON` 和 `protocolVersion:"1.0"`。默认输入输出模式为 `application/json`。技能含 `oneearth.discovery` 和 `oneearth.scene.catalog`，按[装配](../server/discovery-service.ts)加入 `oneearth.paper.query`、`oneearth.source.read`、`oneearth.haina.catalog` 与 `oneearth.paper.projection`。卡声明流式，未声明支持推送或扩展卡。私有观测未单列公开技能，凭据规则见下文。技能标识、业务 `kind` 与调用权限分别判断。

| 操作 | 在 OneEarth 中的用途 |
| --- | --- |
| `GET /.well-known/agent-card.json` | 声明数据发现能力和流式订阅 |
| `POST /message:send` | 论文查询、论文时空投影、海纳目录和指定条件逐景查询返回 `200 {message}`。开放发现、精确补读与私有观测委托返回 `200 {task}`。运行时设置 `configuration.returnImmediately=true`，受理后按原 Task ID 读取进展。 |
| `POST /message:stream` | 提交受托任务并开启该任务的 SSE。直接 Message 查询使用 `/message:send`。 |
| `GET /tasks/{id}` | 返回 Task 对象本身 `{id,contextId,status,artifacts}`。用于按原 ID 取回状态及已保存材料。 |
| `POST /tasks/{id}:subscribe` | SSE 首帧为 `{task}`，随后按序发送 `artifactUpdate` 与状态变更 `statusUpdate`。请求体可为空或为 `{}`。 |
| `POST /tasks/{id}:cancel` | 取消已验证受理的委托，成功返回 Task 对象本身。已取消的 Task 可重复核对取消结果。请求体可为空或为 `{}`。 |

所有委托用一条 `ROLE_USER` 消息和一个 `message.parts[0].data = {kind,input}` 数据 part。开放发现的 kind 为 `oneearth.discovery.request.v1`，其输入描述本次目的、证据缺口、已确认范围、引用或已得材料及本轮 DeepSeek Search 和 DeepSeek Fetch 开关。其他操作使用下文所列的 kind。发现服务用自己的配置选择规划模型并管理查找计划。公开网络的实际执行经过运行时适配层。机构和项目权限、具体材料能否外发由各自权限边界约束。

直接 Message 带每次响应新生成的 `contextId` 和 `messageId`，且没有 `taskId`。受托 Task 使用服务端生成的 Task ID，当前实现的 Task `contextId` 与 Task ID 相同。运行时分别保存提交消息 ID、发现 Task ID、上下文和消费进度。当前每条持久事件形成一个 Artifact，`artifactId` 为 `<taskId>:<seq>`，数据 part 使用 `oneearth.discovery.event.v1`。按原任务、产物 ID 和事件序号去重。首帧包含当前快照，断流时从同一个 Task 读回存档。SSE 数据帧为 `data: <JSON>` 加空行，也可能有 `: keepalive` 注释。[服务端路由](../server/discovery-a2a-server.ts) · [运行时客户端](../server/discovery-a2a-client.ts) · [A2A Message 规范](https://a2a-protocol.org/v1.0.0/specification/#414-message)

常驻研究 worker 在持久步骤中通过 GET 核对原 Task，远端仍执行时保存进度并让出 worker 名额。普通发现客户端在无持久步骤时使用 GET 与 SSE 订阅。私有观测客户端按原 Task 短请求读取状态与产物。订阅与完成竞态时，已结束的 Task 返回 HTTP 400，`error.status` 为 `FAILED_PRECONDITION`，`error.details[].reason` 为 `UNSUPPORTED_OPERATION`。改用 GET 读取原档。完成先于取消时，同样返回 HTTP 400，细因为 `TASK_NOT_CANCELABLE`。运行时通过原 Task 的 GET 核对实际终态，服务不可达时记录取消未确认。[持久研究步骤](../server/runtime-step.ts) · [状态、订阅与取消](../server/discovery-a2a-client.ts)

### 服务身份与凭据

普通开放发现、精确补读的 A2A 提交及其非私有 Task 操作，以及普通公开目录 Message，在回环入口沿用原凭据规则。题目索引与普通投影拟按 [02](#02-题目索引专权)、[04](#04-普通投影分权) 分权，受控投影和对照入口保留专用鉴权。具体网页读取仍由独立回调授权。以下三类服务凭据按接口使用。

| 凭据 | 调用方向及用途 |
| --- | --- |
| `ONEEARTH_DISCOVERY_RECOVERY_TOKEN` | 运行时 worker → 发现的本机回环受理查证。作为查证请求的 Bearer，另需原请求指纹。 |
| `ONEEARTH_SKILL_SERVICE_TOKEN` | 运行时 → 发现的私有观测提交、继续提交读据、读取、订阅及取消。提交凭据无效时返回 401。合法路径和任务身份下，无权读、订阅或取消私有 Task 返回 404。 |
| `runtimeWebToolGrant` | 运行时按本轮消息发给发现服务。发现 → 运行时的工具回调使用它作 Bearer，并出示实际受理身份和调用 ID。 |

[服务端授权](../server/discovery-a2a-server.ts) · [观测客户端](../server/observation-discovery-client.ts) · [部署与恢复](部署与恢复.md#端口)

### 受理回执恢复

持久委托请求发出后若未取得 Task ID，worker 在 IPv4 回环调用发现端 `GET /internal/discovery-delegations/{messageId}`，附查证 Bearer 及 `X-OneEarth-Request-Fingerprint`。观测类另带 `X-OneEarth-Delegation-Family: observation`。指纹是按对应业务种类选取身份和原输入后，对递归排序对象键的 JSON 求 SHA-256。数组顺序保留，传输选项不计入指纹。[指纹算法](../server/discovery-request-fingerprint.ts)

| 查证返回 | 运行时处理 |
| --- | --- |
| `200 {taskId,idempotentReplay:true}` | 已确认受理。读取原 Task。 |
| `404 {code:"DELEGATION_NOT_FOUND",idempotentReplay:true}` | 查证端未找到记录。`lookup-only` 仍只查原消息，到期限记受理结果未知。仅旧策略可将这个完整回执视作未受理，并在原授权、预算和协议允许时原号原包重送。 |
| 409、无受理身份的其他响应或网络失败 | 保留原执行记录。单独的 HTTP 404 不足以证明可重送。 |

恢复策略在受理时冻结。新委托采用 `lookup-only` 时，即使查证端更换或未找到记录，也不能重发。旧策略允许的发送次数含首次提交至多三次。已知 Task 只查原提供方，受理查证仅返回身份。`b16f7911` 尚未持久核对原提供方与版本，拟按[01 委托归属](运行时与执行器-接口.md#01-委托归属)补齐。[恢复测试](../server/discovery-a2a-continuity.test.ts)

离开持久步骤的普通客户端在还未受理时使用同一个消息 ID 和原请求做有界重试，取得受理后按原 Task 读回。[恢复客户端](../server/discovery-delegation-recovery.ts) · [提交及恢复策略](../server/discovery-a2a-client.ts)

### 发现渠道范围

发现服务从当前用户原问题、已确认问题和可信续查上下文解析来源范围，再启动相应渠道。问「海纳内部有哪些这类数据」即限定海纳。先前引用的论文或网页可帮助理解对象，不能授权新一次查询这些渠道。网页继续提交原问题和既有上下文字段。

运行时委托 `find_materials` 时，若执行器提案遗失或改变用户原问题明确给出的渠道或优先级，A2A `query` 使用运行时从原轮冻结的安全问题。明确保留同一渠道规则的提案可以继续细化查询。若用户指定零命中后备，委托按原问题检索，零命中判定覆盖原目标。首次发送和原委托恢复使用相同的查询与请求指纹。

运行时可以在新 A2A 委托冻结 `searchScope`。取 `catalogue` 或 `catalogue-handoff` 时只执行文献与目录，且请求不带网页工具凭据。后者在原范围允许且存在有效网络检索词时，以 `not_requested / separate-web-action` 记录网页转交。取 `web` 时必须携带该步骤的网络授权，仅执行网页关键词检索。先查网页的目录后备可携带运行时核实的同轮零命中操作引用 `catalogueFallbackAfterWeb`。分渠道任务的继续取材通过原工作台轮次受理新操作。指定来源读取仍走原 A2A 读取操作。未带字段的旧委托沿用原执行方式和请求身份。

`discovery-managed` 用于新原生执行器轮次，必须同时携带已冻结的 `sourceAuthority` 和运行时签发的 `runtimeWebToolGrant`。发现服务按原问题、获准来源和渠道顺序统一规划目录、文献及网页查找，具体 Search 与 Fetch 请求由运行时执行。此模式使用获准的公共工具供应方，返回同一委托的渠道状态和搜索、读取回执。缺少网页授权时，运行时可以按原范围委托 `catalogue`，回执如实标明网页未查。

| 用户表达 | 查找行为 |
| --- | --- |
| 限定一个或多个渠道 | 只执行所限定的渠道。全部无匹配时报告该范围内的结果，故障时报告还不能确认。扩大范围取决于用户的新指示。 |
| 优先某渠道 | 先完成优先渠道。有可用候选时先用该渠道；没有取得候选时，可按用户已给的范围继续查找。 |
| 指定顺序及后备条件 | 先等优先渠道的结果。「海纳找不到再看论文」在海纳完成且无匹配后执行论文。海纳有结果或查询失败时，论文和公开网络均不执行。 |
| 未限定渠道的开放查找 | 沿现有策略查询有有效参数的各路，保留每路的独立结果。 |

计划产物可包含 `sourcePolicy`，用 `restricted` 或 `preferred` 及有序的 `sources` 记录来源策略。只在前一渠道确认零命中后启用下一渠道时，计划包含 `fallback: "no_match"`。来源标识为 `haina`、`paper`、`web`、`constellation`。星座接收库查询由运行时负责。同一研究轮的补查继承归档中的范围和条件结果。父任务已在海纳找到资料时，子任务未查到该资料的某个字段不会打开原先未启用的论文渠道。执行产物 `sourceStatus` 中，`done` 且 `count: 0` 表示完成但未命中，`failed` 表示失败，`not_requested` 的渠道没有启动工具记录。

### 开放研究中的多主题文献检索

当一个研究计划有多个有效且去重的文献主题，且未指定单一名称时，发现服务在同一个受托任务内按计划顺序逐项查询。该文献分支共享 30 秒调度窗口，单一主题对论文上游的查询期限至多 13 秒，剩余不足 11 秒的主题记录为本轮未查。渠道范围仍沿原计划。主题结果按发布条件写入目录。候选遇空间规范化故障时保留限制，不以这次结果覆盖原发布。计数按已核对到明确论文用法的不同论文 ID 去重，每主题可附四条可打开的资料。候选上限、超时和未启动分别留证。目录数量与文献命中数量独立。运行时将这些事实投影到原研究轮的公开进度。[主题执行](../server/literature-topic-search.ts) · [工作台公开进度](架构与接口现状.md#原生-ag-ui)

### 确定性论文查询

`kind=oneearth.paper.query.v1` 在同一个 `POST /message:send` 接收 `input.operation`。网页仍使用运行时提供的相同 `/api/paper-records` 路径。以下操作读取发现域发布记录，主线可另配只读论文连接。打开归档回答时，当轮原材料仍来自运行时研究记录。

| operation | input 其余字段 | 返回的 value |
| --- | --- | --- |
| `records` | `ids`，1–20 个精确内容 ID | 按输入顺序返回找到的记录。未知 ID 不触发查找 |
| `list` | `view` 为 `full`、`catalog` 或 `map`，`cursor` 为字符串，`limit` 为 1–500 | `records`、`nextCursor`、`total`、`catalog` 和 `cached`。`catalog.revision` 是发现库持久的当前发布修订，供消费方校验分页 |
| `questions` | `id`、`cursor`，起始游标为空字符串 | `items` 和 `nextCursor` |
| `evidence` | `id` | `dataset` 和 `papers`。缺失 ID 返回 404，断言读取不可用返回相应错误 |
| `search` | 用户明确输入的 `query`，最长 240 字符 | 原名称/DOI 检索结果和渠道限制。沿用显式查询的发布行为 |

`evidence` 可返回数据集 DOI `datasetDoi` 和论文 DOI `papers[].doi`。例如 `datasetDoi` 可以是 `10.1000/dataset`。论文 DOI 取自发布目录内与该论文 ID、文内数据集 ID 同时匹配的唯一值。工作台在用户点击时通过 DOI 解析服务打开对应的数据集或论文原页。缺少 DOI、目录记录冲突或原页打开失败时，已保存的索引和证据按当前读者权限查看。

已知 ID 查询不要求模型可用，不创建受托任务。显式 `search` 可以查上游并更新发布目录，响应丢失无 Task 可查，不自动重发。空记录和错误不降级为搜索。以下请求在没有该内容 ID 时返回空数组。

```json
{
  "message": {
    "messageId": "5f1a50e7-d613-495e-b559-189296f07626",
    "role": "ROLE_USER",
    "parts": [{"data": {
      "kind": "oneearth.paper.query.v1",
      "input": {"operation": "records", "ids": ["earthnano:0000000000000000000000000000000000000000000000000000000000000000"]}
    }}]
  }
}
```

```json
{
  "message": {
    "messageId": "82e55883-259b-4bc4-9028-d8d7c436e8cd",
    "contextId": "c9125c51-a10e-490b-9c48-8cd2ebf93872",
    "role": "ROLE_AGENT",
    "parts": [{"data": {"kind": "oneearth.paper.result.v1", "operation": "records", "value": []}}]
  }
}
```

### V2.1 候选的当前发布核验

基线 `21e84cb7` 的 `records` 可以读取仍可见的历史内容 ID，返回项可能少于请求项。候选保留该阅读行为。新用途只由运行时在核对主体、工作区和用途后发起 `current`。本机发现服务接收 `A2A-Version: 1.0` 的直接 Message，沿用 `POST /message:send`，不创建模型任务，浏览器不得直连。

| 约束 | 当前发布查询 |
| --- | --- |
| 输入 | `oneearth.paper.query.v1` 内 `operation="current"`，`ids:string[]` 为 1–20 个互异的精确内容 ID。`expectedHead?:{generation:string,revision:string}` 首批可省，后续批和复核必须指定同一发布头。 |
| 输出 | `oneearth.paper.result.v1` 中 `operation="current"`，`value={head,records:PaperRecord[]}`。按输入等长同序逐项核对，拒绝旧数组、摘要记录、重复键及错头。`need.datasetId` 如存在须等于 `dsKey`，论文用法的文内 `datasetId` 单独核对。 |
| 异常 | 非法请求 400，非服务入口 403，缺项、撤销或非当前 ID 整批 404，换头 409，不可确认 503。`current` 单次总期限 12 秒，不自动重试，取消后停止。不能转 `records`、名称搜索或缓存。 |

**重试边界（B11，随版说明勘误）。** `queryPapers` 的 `current`、带 `expectedHead` 的 `questions/evidence`、`comparison-entry` 和 `search` 均不自动重试。`search` 总期限 35 秒，其余确定性查询 12 秒。只有其他允许重试的论文查询遇可重试故障，才可在同一总期限内最多追加两次，取消即停。分页、交付前规定的复读和用户另行发起的新意图须分开记录。

旧版两处选格的 `questions` 和 `evidence` 均曾返回 503。候选由发现服务按当前精确用法和修订核对问题分页及证据。纯元数据记录可以有空论文数组。其他记录只接受同版授权原文块或已获准上游的匹配结果，无可核依据时返回 503。题录和历史摘录不能补成新证据。查阅旧答复不触发新读取。见服务端用例（随版 `server/discovery-publication-access.test.ts`）和运行时拒绝用例（随版 `server/runtime-paper-publication.test.ts`）。

同一投影的 `page.entries[]` 可带 `publicMap?:true`。此资格只用于已核公开地图，要求当前可见版本、明确数据集 DOI 依据、定位信息和无冲突。不得从 `published`、标题、论文 DOI 或键形状推断。没有该字段的旧投影可供原许可用途读取，不能签发新地图资格。新库采用 `public_map_policy=1`；旧库须按原头单独核准升级，重取完整代。资格改变须能复验，不能靠复用不可变历史记录恢复。

#### 子查询与原轮资料的读取边界

应用 0.4.2 沿用 A2A 1.0 的 `oneearth.paper.query.v1` 与 `oneearth.paper.result.v1`。工作台向同源运行时发 `POST /api/paper-records/current`。本轮显式论文附件的 `submission.paperHead` 由运行时校验后作为发现查询的 `expectedHead` 约束。旧请求未带头时由运行时固定第一次当前读取的结果。仅运行时按服务身份发起本入口的发现查询，浏览器不直接访问 5475。

- `records` 按内容 ID 查历史批次，只支持原用途的可见内容回读。普通详情、草稿和新问使用 `current`，逐项核在版状态。历史版本仍存在不能消除撤销。
- `questions` 与 `evidence` 的发现消息继续使用原 ID 和原操作字段，新增可选 `expectedHead`。新入口要求带父项头。运行时自己核对 `dsKey`，不会把它作为发现端授予资格的参数。既有无头调用仍检查当前记录。首次读取、命中缓存和最终交付均要尊重当前发布状态，子项不能借父项其他版本的缓存完成。
- 头必须同时匹配代次和修订。撤下或缺项保留 404，错代或换版保留 409，无法核实按 503 处理。禁止以空数组掩盖不可核状态。上游普通检索与中间帧不能替代时空所需的完整发布批次或逐用法授权。

#### 对应版本的定向核对

下列命令在项目根目录使用既有测试预载。按原隔离要求提供同版依赖和经核准的输入，记录用例、退出和首错。受理路径依赖额外的原始输入，空源缺件时单列加载失败。使用受控替身的回执与原输入回执分开。

```sh
node --import ./scripts/test-legacy-executor.mjs --import @ag-ui/client --import tsx --test --test-concurrency=1 --test-reporter=tap server/discovery-child-head.test.ts server/runtime-current-paper.test.ts src/workbench/current-paper-workbench.test.ts src/workbench/prepared-chat.test.ts
node --import ./scripts/test-legacy-executor.mjs --import @ag-ui/client --import tsx --test --test-concurrency=1 --test-reporter=tap server/runtime-paper-admission.test.ts
node --import ./scripts/test-legacy-executor.mjs --import @ag-ui/client --import tsx --test --test-concurrency=4 --test-reporter=tap 'src/workbench/**/*.test.{ts,mjs,tsx}'
node --test scripts/testing/platform-acceptance.test.mjs
```

核验应覆盖同 ID 换代、分批末页冲突、父项与子项分别缺失、读取中撤权、原轮同网址错源、新问指纹与续接、保存期间改稿和丢回执。实际进程、原生数据库、浏览器刷新与生产切换各需单独证据。

### 02 题目索引专权

**B03 现状。** `b16f7911` 的公开 `list` 只允许 `full`、`catalog`、`map`。内部 `question-index` 在 `discovery-a2a-server.ts` 检查本机来源，分派后可读取题目绑定，尚无这项操作专属的调用者核验。不能据此认定浏览器已读到内部字段。

**拟修。** 只有运行时中的题目索引角色可向发现服务发 `POST /message:send`，直接消息 `oneearth.paper.query.v1` 的 `input` 为 `{operation:"list",view:"question-index",cursor,limit}`。按[服务凭据与兼容选版](模块边界与服务调用规范.md#服务凭据与兼容选版)，调用端以 `Authorization: Bearer <索引服务凭据>` 发起。发现端在查目录或缓存前核绑定的 `list` 操作、`question-index` 视图、索引只读用途和本次允许的发布范围，每页重核。普通检索、仅读头、地图、研究执行和私有观测凭据均不代授。无权按 A2A 的 403 拒绝，身份配置不可核按 503。错操作或非法分页参数按 400，拒绝不读绑定，也不退回公开视图伪装成功。

按 `oneearth.paper.result.v1` 的 `list` 结果核 `catalog.revision`、`total`、`records`、`nextCursor`。除组题所需的目录摘要、精确成员和用法依据，仅获准记录可附 `questionPublication={sourceVersion,authorizationRevision,sourceId,spatial}`，`spatial` 是绑定摘要数组。只在索引服务内拼接。公开列表、精确记录、错误、日志和供普通请求复用的缓存不得出现内部绑定。缓存按视图、授权范围和版本分隔。

先按 [04](#04-普通投影分权) 读头。首游标 `""`，索引调用每页 250，保留 `list` 的 1–500 上限。每页修订等于首头修订，页报总数等于 `publishedCount`，记录 ID 互异，非终页非空且游标前进。仅 `nextCursor=null` 且累计数吻合、末头双字段与许可依据再核相同，才发布索引。换代、缺页、撤销或无法核实时整次弃用，重新获准后从新头首游标开始。题录、题目锚点和详情取证仍分别核权。

### 03 论文发布头

**B08 现状。** `src/domain/current-paper.ts` 和 A2A 客户端按字段限 200。发现端 `discovery-material-operations.ts` 的 `current` 使用上限 1,200 的 `headToken`，有头子项另限 200。相同超长值可能在各跳得到不同分类。未证实存量有超长头。

**拟修。** 工作台、运行时与发现端对本组请求的 `expectedHead`、配对结果的 `head` 和新轮绑定的 `paperHead` 共用以下判据。

| 判定位置 | 输入和处理 |
| --- | --- |
| 格式 | 仅含两个自有字段 `generation`、`revision` 的对象。各自为 1–200 个 UTF-16 码元的字符串，按 JavaScript `String.length` 计数。不得有首尾空白、U+0000–U+001F 或 U+007F。缺一、加键、空串、非字符串、任一超限均拒绝，不裁剪、不规范化、不互借额度。 |
| 请求 | `current` 首批可省整个头，不能传 `null` 代替。复核和续批固定同头。新的 `questions`、`evidence` 在同源入口必须带父项头，运行时核 `id` 和 `dsKey` 后传递 `id`、原操作字段和 `expectedHead`，不新增发现端 `dsKey` 参数。旧无头子读保留当前可见性检查，不能用作新入口的带头证明。 |
| 分类与恢复 | 已核权请求先判格式，错为 400。格式正确而任一字段不等为 409，丢弃已拼内容，重新取得完整父项后再发起新读取。拒权 403、缺项或撤销 404、权威不可核 503 分列。收到畸形上游回包按无法核实处理，不归咎于用户输入。撤下已失效内容，禁止自动重发或退回历史查询。 |

本限制不修改其他操作的令牌、`cursor`、`dsKey`、`comparison-entry` 或投影字段。收紧前清点存量和调用端，超长头单列迁移与双端版本安排。未能建立可信映射时保留原记录并停止该新用途，不把旧字符串截成新身份。

### 内部题目索引

以下是 `ae8044c` 登记的组合流程。0.4.2 的内部视图与仅读头身份缺口分别见 [02](#02-题目索引专权) 和 [04](#04-普通投影分权)。工作台后端按以下顺序组合公开题目，浏览器仅访问[同源首页接口](工作台-AG-UI.md#候选首页查询)。

1. 先向发现查投影 `head`。再发 `oneearth.paper.query.v1`，输入例如 `{"operation":"list","view":"question-index","cursor":"","limit":250}`。沿普通 `list` 的分页结构返回目录摘要，受控项可带 `questionPublication` 的来源版本、授权修订、来源 ID 与空间绑定摘要。按页核目录修订、总数、唯一 ID 和游标，收齐后复核发布头及补充许可摘要。换版丢弃整次拼接。
2. 按题键、题版、题文摘要及具体用法和名称依据核准 `{dsKey,id}`。名称可显示不授予位置权。由工作台后端查时空健康水位，再按同版请求 `question-anchors`，返回后复核。缺少有效水位时可只显示有权公开的题录。[索引实现](../server/public-question-index.ts) · [成员依据](../server/question-publication-bindings.ts)
3. [网页列表](../server/runtime-paper-routes.ts)只选 `full/catalog/map`，[普通列表和精确记录](../server/paper-catalog-access.ts)移除内部绑定。[发现 A2A 分派](../server/discovery-material-operations.ts)接受内部视图，尚缺该视图的独立调用方授权。应限定题目索引服务身份、只读字段与用途，禁止向浏览器转发内部绑定。

公开题目详情另有[专用上游路径](../server/discovery-question-membership-curated-provider.ts)。工作台进程可按已核题目调用 EarthNano MCP `search_recipes`，限原 `paperId/rqId` 和获准名称，[客户端](../server/discovery-question-membership-ecs-sdk.ts)时限 15 秒。应按来源记录用途、期限和撤销，审计最小回执，后续收回发现服务管理。不得扩为任意工具入口。账号模式的[进程内查询](../server/chat-home-e1604-wiring.ts)默认关系映射不可用，不能从公开路径推定账号覆盖。

候选[默认断言读取器](../server/assertion-postgres.ts)不再提供直连。仅元数据记录可从已存字段返回 `evidence` 和空论文列表，`questions` 为空页。依赖实时读取的其他记录可返回 503。专用 MCP 查询不保证等价替代。[受控发布](部署与恢复.md#论文目录发布与回退)

### V2.1 候选的可见字段

`queryHighlight` 为保留用途字段，不接受从普通论文页、海纳缓存、客户端证据或历史资料带入。发现服务按可见字段处理（随版 `server/discovery-catalogue-visibility.ts`）清理嵌套值，不改原存储，正文中同名文字保留。公开地图资格和检索高亮资格分开，普通题录、DOI 和点位均不能证明研究中心关系或同版海纳格授权。见发现拒绝用例（随版 `server/discovery-query-highlight.test.ts`）。

### 独立空间用途投影

候选沿用 `oneearth.paper.projection.query.v1` 和原结果种类。普通投影头、分页和历史阅读不授予独立空间用途。普通投影拟按 [04](#04-普通投影分权) 核调用权。[受控发行](../server/controlled-paper-publication.ts)在核定原发布头后，把独立核准的 `spatialGrants` 与发布变更一同写入。仅有目录发布、题目、定位点、数据集 DOI 或 `publicMap` 都不能签发该用途。授权变更须使用新的授权修订，同一用途与来源不能复用旧修订。撤销后重新取得授权也要新发。

[消息契约](../server/paper-projection-contract.ts)限定直连时空角色。请求为 `{operation,purpose,source,head,cursor?,limit?}`，头含 `generation,revision`，必须与普通发布头一致。用途 `study-center-intensity` 只取 `paper`，用途 `query-highlight` 可取 `paper` 或 `haina`。先读 `head`，再用 `page` 和 1–250 的整数上限分页，首游标为空字符串，终页 `nextCursor=null`。末次复查头。用途头须与消息一致，浏览器或转发请求拒绝。

每次返回 `operation,head,purpose,source,sourceVersion,authorizationRevision,scopeId,audience,precision,complete,expiresAt,total,digest`。受众固定 `public`、精度固定 `h3-r2`、完整标记必须为真，截止时间为 UTC ISO 8601 字符串。海纳另有 `hainaRevision`。页另带 `rows,nextCursor`。除操作和分页字段外元数据须完全相同。总数为非负安全整数，合法空集也须有头、终页和空字节摘要。`b16f7911` 的提供方可回空终页，接收端尚缺零条时的分页核验，见[05 空投影终页](时空数据服务-接口.md#05-空投影终页)。

| 用途 | 有序行与依据 |
| --- | --- |
| 研究区中心强度 | `[sourceRef,assetId,dsKey,publicationYear,studyBounds]`。来源引用唯一。研究框按西、南、东、北排列，单位度。发布年 2000–2026。发现核同版用法、研究框及年份依据。 |
| 查询高亮 | `[assetId,datasetId,evidenceRef,basis,cells]`。身份对唯一。格号升序且互异。论文须有 `study-center` 中心格依据，海纳须有 `public-catalogue` 授权格、同代公开目录及逐项资料版本。 |

表中数组指定摘要顺序，线上行为具名对象。逐行按 `JSON.stringify` 后加一个 LF，以 UTF-8 顺序计算 SHA-256 小写十六进制。范围依据及逐项私有证明只留发现域。参数非法 400，拒权 403，错头 409，未发布、失效或缺证 503。见授权发布校验（随版 `server/spatial-grant-publication.ts`）及受控发行测试（随版 `server/spatial-grant-publication.test.ts`）。

#### D4 逐用法入口

后继仍用 `oneearth.paper.query.v1` 直接 Message，新增 `{operation:"comparison-entry",expectedHead,query,type,source,section:"clues"}`。独立回环 Bearer 和 `X-OneEarth-Map-Purpose: comparison-geo` 必须同用途。原词去首尾空白后 1–1000 个 JS 字符单位。来源为空或 paper，类型按已发分类精确匹配。按空白分词、去重、全词同时命中。只匹配完整独立授权的逐用法原文，不展开命中资产，不接受名单、页码、地理条件或高亮句柄。

返回 `oneearth.paper.result.v1` 同操作，value 为 `{head,purpose:"comparison-geo",complete:true,sourceVersion,authorizationRevision,scopeId,expiresAt,entryItems,entryDigest}`。entryItems 逐项为 assetId、dsKey、paperId、usageId，四元组精确去重，按各字段 UTF-8 字节升序。按此字段序 JSON 数组加 LF 求 SHA-256 小写十六进制。最多 10000 项且整包不超过 2 MiB。仅完整有权时空数组才是已证空。源版本、范围、授权修订、到期与时空投影一致。新入口的材料证明、原文和逐项名单不得送往浏览器。

原授权投影另支持 `comparison-geo` 的 paper 来源。摘要每行按 relationId、relationVersion、memberId、assetId、dsKey、paperId、usageId、sourceRef、cell、expandable、publicationYear 顺序，末项缺年用 null。研究格只能来自获准 H3 R2 格证，整组版本和扩展决定一致。只认发行方明确核准的组内对照和额外扩展许可。撤销和重授都需换头。

### 04 普通投影分权

**C02 现状。** `b16f7911` 的普通 `oneearth.paper.projection.query.v1` 走本机来源检查，尚未分配普通同步与首页只读头的不同身份。现有受控分支按 `input.purpose` 或地图用途头参与分派，已有的专用校验须保留。

**拟修。** 沿用 `POST /message:send` 的直接 Message 和 `oneearth.paper.projection.result.v1`。发现按可信角色、操作及实际输入逐次判定，命中缓存也须核对。下表各行互不授权。

| 发起方与用途 | 可请求的操作 | 返回范围及禁止项 |
| --- | --- | --- |
| 时空后台普通目录同步 | `head`、`page`，仅此角色可成套取普通头与页 | 只读已提交普通目录的版本、计数及同代条目。不得读独立授权行。 |
| 运行时首页、题目索引的版本核对 | 仅 `{operation:"head"}`，不得带游标、页长、基代或受控用途 | 只读 `generation,revision,publishedCount,versionCount` 及规定的信封。拒绝 `page`，不得借此获得 [02](#02-题目索引专权) 或锚点许可。 |
| 时空后台的独立投影 | 仅所获 `purpose + source + head` 的头与页 | 研究强度、查询高亮、双端对照各按自身用途和来源核准，禁止互换或回落到普通同步。 |

普通同步和仅读头分别使用[已登记兼容组合的服务 Bearer 凭据](模块边界与服务调用规范.md#服务凭据与兼容选版)。发现端核对真实 `head/page` 操作，仅读头身份取页或索引列表均拒绝。不得将普通许可放入 `X-OneEarth-Map-Purpose` 或受控 `purpose`。请求体、用途头或角色矛盾时拒绝，缺身份不得走匿名旧路。缺调用权或用途不符按 403，无法核实服务配置按 503，保留 A2A 错误信封及下节增量规则。许可失效时中止在途分页和新发布；获准后从可信首头重取，不能把中间页或旧缓存当作授权。

### 论文时空投影

时空服务后台调用 `kind=oneearth.paper.projection.query.v1`。同一 `POST /message:send` 返回带有效 `contextId` 的直接 Message，数据 part 的 kind 为 `oneearth.paper.projection.result.v1`。默认每轮结束 5 秒后再查，单次请求时限 12 秒。只读发现域已提交版本，不触发检索、模型、受托任务或同步反查几何。只有时空端写自己的投影和索引。

| input.operation | 输入与产物 |
| --- | --- |
| `head` | 无附加参数。返回 `revision`、`generation`、`publishedCount` 和 `versionCount`。发布修订指当前目录，只有历史版本增加时仅同步代推进。 |
| `page` | 必传目标 `generation`、游标 `cursor` 和 `limit`（1–250）。沿用上页 `nextCursor`，初始为 `""`。返回带相同元数据的 `entries` 和 `nextCursor`，`null` 表示末页。传 `baseGeneration` 读取相对于本地已提交代的增量，产物会回显它。省略时读取完整一代。 |

以下为使用已保存代的请求数据 part。两个代的标识由实际 head 回执提供。

```json
{
  "kind": "oneearth.paper.projection.query.v1",
  "input": {
    "operation": "page",
    "generation": "5652ce37-defb-43c6-b9a3-bd9d42f44307",
    "baseGeneration": "1ae586e3-3787-4c94-ba24-847acf20154b",
    "cursor": "",
    "limit": 250
  }
}
```

各条目有精确 `id`、`dsKey`、标题、类型、来源、坐标、覆盖范围和时段。换版本或撤下通过相应旧 ID 的 `published:false` 表示，这个标志不能单独区分正常换版与授权撤销。按 ID 仍可能读到历史版本，新计算须另核当前发布和用途，见[旧范围与当前计算](时空数据服务-接口.md#旧范围与当前计算)。时空服务检查分页、应用后总数和代标识，随后原子切换本地投影。目标代已变化返回 `CATALOG_GENERATION_CHANGED`，下一轮按新 head 重试。基准代超出可追溯历史返回 `CATALOG_BASE_UNAVAILABLE`，重新获取完整代。其余传输失败保留上一完整代，首次尚无完整投影时覆盖未知。

候选[发现存储](../server/postgres-paper-catalog.ts)在首个增量页增加 `deltaTotal`，其值是本次变更条目总数。例如增量只有两条，分页上限为一条时，首批的 `value` 含 `{"operation":"page","deltaTotal":2}` 及目标头、基代、一条记录和下一游标。主线不提供这个总数。

候选[投影接收端](../server/spatial-paper-sync.ts)按该总数检查完整性。旧服务缺此字段时弃掉整次增量及游标，固定目标代从头读全量。条目 ID 须递增，后续页若带总数须一致。缺页、重复、总数不符或末尾重读 `head` 发生变化时不切换。按预期基代提交后才激活。[同步测试](../server/spatial-paper-sync.test.ts) · [投影回归](../server/spatial-paper-projection-regression.test.ts)

反方向只登记候选的[论文几何规范化](时空数据服务-接口.md#内部空间操作)。主线在发现进程本地计算，候选[检索客户端](../server/earthnano.ts)批量提交原始 `spatial`。时空只算输入，不等待投影。非取消故障可返回资料和未知空间提示，[显式查找](../server/paper-catalog-access.ts)及[主题查找](../server/literature-topic-search.ts)遇 `spatialUnavailable` 跳过本次发布。首页锚点由工作台后端另行请求。

### 海纳目录分页

`kind=oneearth.haina.catalog.query.v1` 的输入为 `{"cursor":0,"limit":250}`。游标为上页返回的 `nextCursor`，`null` 表示末页。返回直接 Message，其数据 part 为 `kind=oneearth.haina.catalog.result.v1`，`value` 含发布快照时间 `synced`、条目及总数、端点和分区、下一页游标及可用性说明。运行时统一 API 保持网页原 `GET /api/haina/catalog` 的分页格式。

发现服务负责同步并发布完整目录。数据触达按同一快照加载，各次筛选复用现有投影。开放发现返回本轮命中海纳记录及实际状态，运行时用于回答和重开；旧研究仍读其原档。此契约只涉及目录及引用，原始文件沿既有获取路径。

### 指定集合的逐景查询

`kind=oneearth.scene.catalog.query.v1` 接收已知 Landsat C2 L2 或 Sentinel-2 L2A 的 `assetIds`、经纬度 `point`、起止年 `years` 和可选半开 UTC `utcWindow`。发现服务以这些原条件查询 Earth Search STAC，直接返回 `kind=oneearth.scene.catalog.result.v1`。每个已查集合在 `lookups` 保留匹配数、最多五条实际返回的影像元数据、采集时刻、云量和出处。服务不可用或来源响应异常列在 `failures`，运行时显示匹配数未知。来源确认没有匹配时，才以 `matched:0` 归档。地图覆盖、瓦片和已接入图层仍沿时空服务查询。

### 指定来源补读

在 `POST /message:send` 创建 `kind=oneearth.source.read.v1` 的新委托，提交 `input.question` 及 `input.targets` 中的 1–3 项明确来源。论文用精确内容 ID `{"kind":"paper","id":"earthnano:…"}`。网页与 PDF 用原地址和标题，可选 `discoveredBy` 为 `user` 或 `assistant`。查论文由发现服务执行。网页目标可通过语法校验，但实际读取须由运行时针对当前消息和指定 URL 签发 `runtimeWebToolGrant`，并在发现服务受理后绑定 Task。

网页目标可附 `locators`，每个目标接受 1–4 项不重复的 `{kind,value}`。支持 `section`、`table`、`figure`、`page`、`equation`，页码 `value` 使用正整数的字符串。运行时的证据决策每次定位一个获准网页身份。同一来源已实际取得时计文内定位额度，尚未取得的获准来源计新外取额度。定位不会扩大 URL 授权。工具回调会核对其 `operation.url` 与 `operation.hit.url` 都属于受权集合，定位时还要求两者是同一规范化 URL。提供定位时走原站或 PDF 路径。常规获准 URL 也可在没有 DeepSeek Fetch 时沿原站或 PDF 路径读取。[补读输入校验](../server/discovery-material-operations.ts) · [定位结构](../src/domain/source-read-locator.ts) · [取证预算](../server/research-evidence.ts) · [工具授权](../server/runtime-web-tool-store.ts)

以下是定向读取 PDF 第 2 页的委托示例。域名仅示意，须使用当前任务实际获准的 URL。运行时替换消息 ID，并填入绑定该消息及同一 URL 的实际授权。纸本专用委托可省略 `runtimeWebToolGrant`。

```json
{
  "message": {
    "messageId": "5a55e6ed-04e3-450f-a17c-836428dd17a9",
    "role": "ROLE_USER",
    "parts": [{"data": {
      "kind": "oneearth.source.read.v1",
      "input": {
        "question": "核对该报告第 2 页的观测方法。",
        "targets": [{
          "kind": "web",
          "url": "https://example.org/report.pdf",
          "title": "报告",
          "locators": [{"kind": "page", "value": "2"}]
        }],
        "deepseekFetch": false,
        "runtimeWebToolGrant": "<由运行时为本消息和该 URL 签发>"
      }
    }}]
  },
  "configuration": {"returnImmediately": true}
}
```

受理只确认已有 Task。终态成果位于保存事件中的 `sourceReadResult`，包含 `searches`、`papers` 和 `issues`，可附带具有实际读取时间的 `paperEvidence`。有定位请求时，`locatorResults` 跟随对应网页命中，按请求顺序返回 `found`、`partial`、`not_found` 或 `unsupported`，可附原文窗口。运行时分别保存新材料与旧档摘录。未取得新材料时保留实际失败。浏览器普通预览沿自己的读取入口。

### 公开网络工具的运行时执行

发现服务决定公开查找的搜索词、提供方、所选 URL、补读范围、替代和采纳。运行时按本轮渠道、工具开关及部署授权发放临时委托凭据，经内置适配层执行业务调用。运行时规划模型、发现规划模型与工具供应分别配置。DeepSeek Search 和 DeepSeek Fetch 的供应还要求相应本轮开关、部署开关及运行时有效凭据。限定海纳的委托不调用公开网络工具。指定来源补读的许可只覆盖给定 URL，不允许关键词搜索。

运行时在发出委托前建立能力记录，通过委托的内部字段 `runtimeWebToolGrant` 传递本轮临时凭据。收到有效 A2A 受理后绑定实际 Task。补查及确认续行使用本次消息自己的授权。凭据不进入规划输入、公开任务事件或研究引用。

工具入口与工作台共用端口，以 Mac mini 常驻配置为例，地址为 `127.0.0.1:5474` 上的 `POST /internal/discovery-web-tool/v1`。局域网或浏览器请求该路径返回 404。发现服务使用 `Authorization: Bearer <runtimeWebToolGrant>`，发送 JSON `{taskId,messageId,callId,operation}`。例如一笔关键词查找的 `operation` 是 `{"kind":"search","provider":"Bing","query":"NASA IMERG Final Run"}`。取回正文时，`operation` 使用 `kind:"fetch"`，带提供方、所选 `url` 和来源标识 `hit`。历史原生搜索保留 `kind:"native-search"` 和 `queries` 的回执识别；该能力尚未接入受控原生适配器，返回 `WEB_NATIVE_UNAVAILABLE`。Bing、DuckDuckGo、DataCite、DeepSeek Search 及 Fetch 继续通过运行时获准工具执行。

运行时先检查授权仍有效、父研究仍在运行，再按相同授权和原 `callId`、原输入读回结果。排队和回执由运行时 API 自己的执行队列管理。发现服务在 202、425 或部分网络中断时，使用同一授权和逐字相同的请求重试。已保存的调用复用原回执。执行中断且结果未知时，恢复同一调用可在授权有效期间读回失败回执，避免重复调用上游。

| 回调 HTTP 状态 | 含义 |
| --- | --- |
| 202 | 已排队或正在执行，返回 `{"state":"pending"}`。 |
| 200 | 终态回执。业务成功为 `{state:"complete",value}`，业务失败为 `{state:"failed",error}`。 |
| 400 | 调用身份或输入格式无效。 |
| 403 | 授权无效、无权、已撤销、到期或父研究已结束。既有回执也适用该授权校验。 |
| 409 | 同一 `callId` 已用于不同授权或输入。 |
| 425 | 已有有效授权，但尚未绑定发现 Task。 |
| 429 | 本轮调用预算或执行队列已满。 |
| 503 | 运行时工具通道暂不可用。 |

工具回调不得再委托原发现步骤或创建第二个研究任务。取消、到期和委托结束时停止可取消的工作。回执失败是业务结果，调用方仍须检查 200 响应内的 `state`。[回调路由](../server/runtime-web-tool-router.ts) · [运行时回执与授权](../server/runtime-web-tool-store.ts) · [发现调用与重试](../server/discovery-web-tools.ts)

### 最小委托示例

向隔离发现端发送 `POST /message:send`，请求头为 `A2A-Version: 1.0` 和 `Content-Type: application/a2a+json`。以下示例关闭该轮 DeepSeek Search/Fetch，模型选择来自发现进程配置。

```json
{
  "message": {
    "messageId": "0d11c988-cf74-4541-81f0-e7d1f4b0484c",
    "role": "ROLE_USER",
    "parts": [
      {
        "data": {
          "kind": "oneearth.discovery.request.v1",
          "input": {
            "query": "查找可用于湿地冻融研究的公开观测目录",
            "history": [],
            "references": [],
            "currentDatasets": [],
            "scope": {
              "filters": {"need": -1, "type": "", "source": "", "place": "", "period": null, "depth": null, "maxDem": null},
              "selection": null,
              "caseId": null,
              "citation": null
            },
            "deepseekTools": {"search": false, "fetch": false}
          }
        }
      }
    ]
  },
  "configuration": {"returnImmediately": true}
}
```

受理时返回 HTTP 200 和 `{task}`。订阅返回的首帧也用 `{task}`，后续产物更新使用相同 Task ID。已归档的初始事件示例如下。

```json
{
  "task": {
    "id": "b71c2c82-ff57-4122-8b71-3d6f777e91d2",
    "contextId": "b71c2c82-ff57-4122-8b71-3d6f777e91d2",
    "status": {"state": "TASK_STATE_SUBMITTED", "timestamp": "2026-11-22T07:10:16.635Z"},
    "artifacts": [{
      "artifactId": "b71c2c82-ff57-4122-8b71-3d6f777e91d2:1",
      "parts": [{"data": {
        "kind": "oneearth.discovery.event.v1",
        "event": {"taskId": "b71c2c82-ff57-4122-8b71-3d6f777e91d2", "seq": 1, "at": 1795331416635, "queued": true, "queuedAt": 1795331416635}
      }}]
    }]
  }
}
```

缺少发现模型配置时，新的开放发现委托返回 HTTP 503，正文例如 `{"error":{"code":503,"status":"UNAVAILABLE","message":"ONEEARTH_DISCOVERY_CHAT_MODEL 未配置。"}}`。确定性目录查询与精确补读按各自来源的可用性处理。已受理 Task 的读取、幂等、确认等待和终态竞态示例见[隔离 PostgreSQL 契约测试](../server/discovery-a2a.test.ts)及[客户端回归](../server/discovery-a2a-client.test.ts)。

受托 Task 的提交以 `messageId` 和业务指纹去重。相同身份和输入复用原 Task，复用消息 ID 却改变业务输入会返回 HTTP 409 `ALREADY_EXISTS`。发现服务另有内部作业 ID，用于实际执行。同一 Task 续答以新消息登记新作业，同时保留原 Task 和产物序列。直接 Message 查询每次执行查询逻辑，未纳入这套 Task 去重。显式论文 `search` 可更新目录，运行时在其响应不确定时停止自动重试。[直接查询与受托任务](../server/discovery-a2a-server.ts) · [论文查询重试](../server/discovery-a2a-client.ts)

浏览器刷新按工作台自己的运行 ID 读取状态。运行时进程重启时，持久研究通过已存步骤与发现受理身份恢复原 Task 和材料。运行中断且缺少持久检查点时，原任务以 `worker_interrupted` 结束。[工作台断线恢复](工作台-AG-UI.md#原任务恢复取消和追问) · [后台恢复](../server/postgres-task-store.ts)

发现结果需要研究者补充或确认时，对外状态为 `TASK_STATE_INPUT_REQUIRED`。明确的确认使用原 Task ID 和新的稳定消息 ID，并校验原提议、已确认范围和工具许可。服务将同一 Task 指向新的内部作业，重放保留旧确认记录，运行时通过事件水位读取本次进展。已经交付的受托任务保持完成状态，后续新缺口通过新消息创建有父关联的委托。一次受托任务的结束与整项研究的进度分别记录。

发现服务发出的普通澄清可以在原消息上选择「回复此问题」，在输入框补充或取消关联。运行时核对同会话的父记录和授权范围，从已保存的受理事件取 Task ID 和等待水位。A2A 续行携带 `continuedFrom` 与 `clarificationReply: {text, afterSeq}`，发现方对照当前等待阶段，从原受理请求恢复目的、范围和权限。旧水位或未经确认的目标变更无法推进原委托。普通下一句和运行时自行发出的澄清沿用各自的聊天路径。

隔离候选支持同一原消息上的人工追问弹框。有效发现计划保留原澄清文本，并可在结果中附 `clarificationOptions`（两至四个由服务端赋 ID 的选项，空数组表示只需输入文字）。运行时确认真实 Task 处于 `TASK_STATE_INPUT_REQUIRED` 后，才把这类问题投影成 `clarificationPrompt.kind = "research"`。旧记录和不带选项元数据的旧提供方仍可从原消息手动回复。观测执行器回执与其他机器等待不投影为人工弹框。

正式工作台按[原生 AG-UI 追问续答](工作台-AG-UI.md#原任务恢复取消和追问)提交同线程的新运行，绑定原问题及 `resume.interruptId`。运行时核实同会话归档和对应选项，再把实际文字续接到 A2A。A2A 请求为 `continuedFrom` 与 `clarificationReply: {text, afterSeq}`。本地校验发现答复不完整时，可在新的本地回复消息中重新提出问题，后续仍指向已经保存的原 Task 和等待水位。若用户改了原研究目标，沿用原有问题确认流程。

### 只读观测核对与机器续接

早期候选的 `POST /api/tasks` 已退役。显式核对通过 [AG-UI](工作台-AG-UI.md) 的 `forwardedProps.oneearth.submission.observationCheck` 提交。已有匿名观测资料不会自动获得账号工作区授权。[原候选的嵌套委托和续接样例](archive/观测委托.md)

启用时，运行时 API、worker 和发现服务从各自的部署环境取得同一 `ONEEARTH_SKILL_SERVICE_TOKEN`。注册表路径 `ONEEARTH_SKILL_REGISTRY` 只用于运行时 API 和 worker。配置中设置 `ONEEARTH_SKILL_MODE=suspend` 使用可让出的步骤。`retained` 启用保留父名额的路径，并按 `ONEEARTH_SKILL_CAPACITY`、`ONEEARTH_SKILL_CHILD_CAPACITY` 分配本地执行资源。首例是登记的固定只读方法，回执不包含本机路径、凭据或原始文件下载链接。执行器不在该委托中接受自由命令或供应商配置。

### 普通 Chat 的观测资料

工作台从同源 `GET /api/observation-materials` 获取获准材料及来源绑定。在已有研究的来源与依据面板中，只有来源网址匹配时才显示对应的观测文件卡。研究者可主动选入该版本，再按正常提问流程发送问题。Chat 输入框的全局观测资料下拉已移除。运行时依据操作者登记的 `modelVisible: true` 发布可供对话使用的版本，普通材料项只含文件身份、版本、显示名和变量名。附着范围只记录 `{kind:"observation",artifactId,version,title}`，材料与摘要由运行时从可信登记读取。[界面变更验收](../evidence/product/ACCEPTANCE.md#mac-mini-chat-观测资料入口静态发布)

运行时用受权 A2A `oneearth.observation.research.request.v1` 联系发现方。输入为 `{researchTaskId,question,materials,evidence}`。新会话首次提问时 `evidence` 为空。后续从同一会话的可信父任务取得仍获准的真实依据。运行时在受理检查点固定资料的 SHA-256。发现模型的规划输入仅含获准的资料身份、变量名、问题和已得事实。初始委托和复用规划均省去单列的授权摘要字段。通过验证的执行回执仍按原契约提交 SHA-256。

发现模型可选择请求读取、引用已得依据、澄清，或交回通用问答。读取需求引用一个获准资料版本和变量。报告实际单位、非空记录数及首尾日期时，需求使用 `purpose: "describe"`。对照已给标准时沿用明确的单位和起止日。两种需求使用相同只读执行链。运行时复核冻结的摘要与当前授权，并将结果交回同一个发现 Task。发现确认实际可用的证据，运行时据此保存可打开的版本引用。

已得依据支持本轮时，发现模型可以在一次规划中选择复用，运行时回引归档中的文件版本，文件读取次数为零。文件中的变量全部为空时，已读单位和零非空条数仍可复用。后续撤掉模型使用许可时，原回答及其依据仍可重开，新提问按当前授权使用可用材料。显式观测核对通过同源 `POST /api/ag-ui` 提交，核对字段为 `forwardedProps.oneearth.submission.observationCheck`。沿用上文的核对参数及版本权限。上文 `POST /api/tasks` 示例用于了解历史隔离候选。选择来源卡时先加入待发送的提问范围，实际取证随用户提交的研究任务执行。

### 从已保存来源读取已登记的 NetCDF 文件

操作者可给获准文件版本登记 `source`，包含发布方下载入口 `dataUrl`、发布目录 `catalogUrl`、发布方版本说明 `versionLabel` 和已验证的关联网址 `referenceUrls`。运行时在 `GET /api/observation-materials` 的可选 `sourceBindings` 中发布这些字段及文件身份。工作台以完整来源网址匹配当时可选的精确文件版本。研究者主动选择后，仍提交原有观测附件形状。旧研究里的元数据链接和保存摘录保留其原有身份。

以下响应示例中的两个数组以 `artifactId` 和 `version` 配对。撤权后，该条目及绑定从清单移除。

```json
{
  "materials": [{"artifactId":"coastal-station","version":"release-1","title":"海岸观测","variables":["TEMP"]}],
  "sourceBindings": [{
    "artifactId":"coastal-station",
    "version":"release-1",
    "dataUrl":"https://data.example.org/files/coastal.nc",
    "catalogUrl":"https://data.example.org/catalog/coastal",
    "versionLabel":"2026-10-27T02:00:56Z",
    "referenceUrls":["https://data.example.org/metadata/coastal"]
  }]
}
```

执行子进程可直接读取经典和 64 位偏移 NetCDF 的单值时间序列。文件必须在受权注册表中，实际完整文件的 SHA-256 须与受理版本一致。结果可带 `netcdf`，保存所查变量、单位、时间轴、首末原始时间值与 UTC 时刻、缺测标记、声明范围和计数口径。在同一文件中登记的其他变量可附上头部元数据。归档的 `artifactSource` 记录本次采用的发布入口及版本。发现规划使用公开版本 ID，初始请求省去单独的授权摘要字段、原文件路径和归档来源对象。若登记者选用内容寻址标识，公开版本 ID 本身可包含文件 SHA-256。已取得读据仍经原 Task 交回。归档详情可直接显示本次保存的依据，发布方链接可能提供更新版本。

当前直接执行上限为 256 MiB 和每变量 200 万样本。读取器支持一个时间维和其余长度均为一的维度，以及支持范围内的公历 CF 时间轴。遇到超限文件或未支持的布局、历法和 NetCDF 格式时，返回可辨识的失败读据状态。

## 部署与兼容

发现进程单独读取并校验 `ONEEARTH_DISCOVERY_CHAT_MODEL`，启动器只向发现角色传递此选择。当前开放发现模型使用部署端 DeepSeek Flash API 配置，部署使用自己的凭据来源。旧原生 CLI 模型配置返回不可用，待完成发现侧受控适配器后再开放。缺少有效配置时，新的开放发现委托返回 `UNAVAILABLE`。已保存任务、确定性论文查询及可用来源的精确补读继续各走原路径。运行时模型和执行器仍取其原有授权配置。参见[部署与恢复手册](部署与恢复.md)。

旧调用方可以继续使用 `/v1/discoveries` 的 HTTP+NDJSON 接口及发现端旧纸本路由。发现服务配置了有效模型时，v1 使用该模型。缺少配置或配置无效时，新的 v1 POST 返回 503，新的 A2A 开放发现返回 `UNAVAILABLE`；请求方不能提供模型配置代替部署授权。已保存任务读取和已核原身份的续行仍按持久事实处理，旧 CLI 调用无法安全执行时保存明确的失败回执。连接只提供旧接口的发现服务时，`ONEEARTH_DISCOVERY_PROTOCOL=v1` 仅用于开放发现。公开网络工具需要实际运行时委托授权，缺少授权或工具通道不可用时保留渠道失败与已得材料。当前论文查询和精确补读需要提供对应 A2A 操作的发现服务。研究记录保持原本的任务 ID 和引用。

A2A Task 的受理关系、消息去重和作业映射随发现 PostgreSQL 库保存，由停写产品备份包含。内部计划由发现服务产生，归档产物沿用的结果结构仍包含历史计划字段。

以上仅覆盖同机服务间委托与已列操作。开放发现的归档产物仍包含旧内部计划结构。论文目录的发布状态与稳定版本由发现 PostgreSQL 保管，时空消费其最小版本化投影并保存自己的本地索引。运行时经协议读取当前论文或使用自己的历史材料。机构身份、项目权限和跨主机授权另待验证。List Tasks 和推送通知尚未启用。

[同机 A2A 契约测试](../server/discovery-a2a.test.ts)包含版本、技能、同步查询、任务冲突和取消等场景。数据库场景依赖隔离 PostgreSQL，不能从跳过结果推定互通。

### 外接适配边界

外部 Data Harness 适配冻结，现有局部设计只涉及普通发现的分流。两份对照源码均未接入，不作为部署依赖。论文查询、投影、海纳目录、指定逐景、精确补读、私有观测及外部补答均不得据此开放。每项须单独登记服务身份、允许外发的字段、用途和路由。原任务只能沿原提供方查证、续接和取消。外接故障不得导致跨服务重发、转送受限资料或降级鉴权。外接的混合事件去重、取消确认与旧档恢复另验。

### 科研运行的渠道回执

资料发现与网页取证将实际执行过的渠道、状态、返回数和已知的失败阶段写入操作回执。工作台的归档与执行器读取同一原操作。某个搜索子请求因隔离出口被拒绝时，该渠道保留受限原因；只有渠道完成且返回零条才报告已查无结果。部分取得、供应方报错和旧回执信息不足各自保留。诊断从固定阶段及原因枚举中选择，路径、凭据和原始错误正文不作为公开字段。
