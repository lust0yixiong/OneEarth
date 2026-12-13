# 2026-12-05 安全候选隔离验收

本记录对应 `3b3ea28736a8de90f62cac73629f4eda44559f01` 之后、与本文件同一提交的候选。公开 `v0.3.1` 标签的 `1bdaa36` 与现网工作树不同，本轮按 `3b3ea28` 的实际代码修复。未更改包版本、GitHub main、标签或 Release。5474 仍运行 `v0.3.1-3b3ea28`。本记录不宣称已完成正式部署或科研回答质量复验。

## 边界与改动

| 主线 | 本轮落实的系统规则 |
| --- | --- |
| C1 原生隔离及控制面 | 原生默认拒绝，按会话和回环端口授权；监督器固定摘要与私有 CLI 副本；角色升级重施加控制面禁写，保护发布、启动、回退及 PG/Garage 输入与父路径。个人模型目录按 workbench 写、worker 读、其余角色拒绝。 |
| C2 模型出站 | 撤销旧模型服务、测试及列表入口；关闭生产默认执行器的 PATH CLI 兜底。新原生调用须取得受控适配器；官方 Flash 前后台走固定 API。个人回环配置重核当前部署端点授权。发现缺少有效配置时拒绝新任务，不采纳请求方模型。 |
| H1 父子控制 | stdin 心跳替代可被 child 影响的固定 lease 临时文件；监督器核原进程身份并回收。 |
| H2、H4 回执及工具授权 | JSON/SSE 有界解码、原始 Chat 工具完整性及合法碎片归一、转换后工具及文本校验、成功终态见证，失败不转发原始字节；澄清参数不能覆盖决定类型。 |
| H3 等待与恢复 | 首轮与后续阶段未知均进入同一持久等待，退避检查，120 秒有界收束，冷恢复沿原起点，原请求不重发。依赖终态唤醒与 5 秒兜底。 |
| 停机及长历史 | worker 停机保存原阶段本地停止回执，超时不推断供应商已取消；16 批授权快照优先保留必需原来源，超过容量返回可处理的 422。 |
| 入口与资源 | 首页共享设置限制本机直连；跨站写保护与安全头；PDF、连接探测、SSE、快照的并发／速率／期限／存储额度及取消、背压处理。 |

接口和兼容细节见[运行时契约](../../../docs/archive/执行器候选与试验.md#2026-12-05-安全修复契约)、[发现契约](../../../docs/发现服务-A2A.md#部署与兼容)和[部署与回退](../../../docs/archive/部署迁移.md#安全候选的升级与回退)。原生网页搜索当前返回 `WEB_NATIVE_UNAVAILABLE`，公开 Search/Fetch 工具独立保留。需要旧 PATH CLI 才能继续的旧任务明确失败，历史档案和已核原卡继续可读。

## 检查与证据

- `npm test` 共 1726 项，1646 通过、80 按环境跳过、0 失败。跳过项主要需要专用 PostgreSQL、观测输入或真实 CLI；不把它们记为通过。[机器汇总](checks.json)
- `npm run check`、`npm run build` 和 `git diff --check` 通过。构建仍报告既有大 chunk 提示。依赖未变，沿用与本锁文件一致的既有独立缓存，未重新执行 `npm ci`，未修改或重新解析锁文件。
- `ONEEARTH_TEST_NATIVE_CLIS=1 node --import tsx --test server/native-executors/*.test.ts server/user-model-profiles.test.ts`，无测试 preload，43/43、零跳过。实际固定 Codex、Claude 各完成两阶段原会话与原回执测试，模型上游全部是临时回环服务。[原生实测](native-cli.tap)
- `node --import tsx --test server/model-request-delivery.test.ts`，无 preload，6 通过、1 专用 PG 项跳过。默认工厂拒绝两种旧 CLI，缺 key 在前后台均为本地未发送。[默认工厂](default-executor.tap) 另由独立审查验证固定 Flash 前后台各一次本机回环 API 和旧 CLI 拒绝。[独立 API 实测](independent-default-api.log)
- 隔离工作台实际 HTTP：两种关闭／暂停配置均拒绝无受控适配器的新原生轮，旧模型入口 404，角色 `.env` 未加载、普通页面／health／工具设置查询正常、共享配置写被保护、停机退出 0；发现模型缺失时真实新 POST 返回 503。[入口实测](entry-http.log)
- 真实 PostgreSQL 加回环 HTTP，供应商收到首阶段请求后断线，按自然时钟 120.050 秒后唯一 RUN_ERROR，原请求、等待事件及模型账本均没有重复。[未知结果自然时钟](original-outcome.log)
- 物理 worker 与隔离 PostgreSQL：普通恢复 5/5、问题确认 5/5、取消 3/3、研究续接 1/1、发现 A2A／旧协议 2/2，共 16/16、无跳过。[普通恢复](runtime-ordinary-resume-pg.log) · [确认](ag-ui-question-check-pg.log) · [取消](ag-ui-cancellation-pg.log) · [续接](ag-ui-research-resume-pg.log) · [发现](discovery-a2a-pg.log)
- 结果快照并发总数额度、已有 ID 幂等与冲突、旧链接读取通过。[总数额度](snapshot-count.log) 独立 PG 验证恰等于 256 MiB 可新建，超额 507，原 ID 重交 200。[字节额度](independent-snapshot-bytes.json)

全套旧规划样本通过命令显式加载 `scripts/test-legacy-executor.mjs`，把测试依赖导向合成执行器工厂。它仅允许当前账号的临时文本脚本，隔离 HOME 和个人凭据；API 要求固定合成 key 及测试明确注入的 transport。生产启动器不加载该文件，默认工厂和实际入口另以无 preload 的命令验收。[测试夹具边界](test-fixture.log) 这些样本证明协议、恢复和业务逻辑，不证明科研回答有效性。

本轮真实供应商调用为 0，未使用科研 Flash 额度。主库、原型和 5174 未写入。临时 PostgreSQL 库及受控服务均已停止并清理。完整工作日志留在执行机器 `/private/tmp/oe-security-dec05/`，本目录仅归档筛选后的可核对证据；不归档凭据、备份和真实研究记录。

## 未计入本轮通过的事项

科研两组题从首问复测、真实供应商与个人网关端到端、5474 实际安装策略及上线行为尚未执行。当前数据库 `oneearth_app` 仍共同拥有三个逻辑库，本轮没有实现数据库账号互斥。owner capability 的浏览器存储、来源 iframe 沙箱、全面 URL 规范化和备份保留策略仍待专项处理；包清单的 `latest` 重建漂移仍是工程卫生项。独立审查的最终签认随候选交接，未由实施方自行判为正式发布通过。
