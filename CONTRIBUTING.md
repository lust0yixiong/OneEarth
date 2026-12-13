# 参与 OneEarth 开发

[文档导航](docs/README.md) · [架构与接口](docs/架构与接口现状.md) · [部署手册](docs/部署与恢复.md) · [版本与验证](docs/releases/README.md)

`main` 是集成分支。复现发布问题时先确认标签、提交或工作台实际版本。开发一律使用独立副本、端口、数据库、对象前缀和可写目录。原型 `oneearth-app`、5174 部署和论文断言库只读。

## 报告问题

先搜索[已有议题](https://github.com/lust0yixiong/OneEarth/issues)和[合入记录](https://github.com/lust0yixiong/OneEarth/pulls?q=is%3Apr+is%3Amerged)。说明要完成的操作、最小复现、预期与实际结果，附版本、环境及脱敏证据。界面问题补充浏览器和窗口宽度，数据问题补充可公开的来源、地区与时段。

公开内容不得含密钥、邀请码、会话凭据、私有研究记录、授权原件、数据库备份或运行目录。仅分享有分发权限的最小样例。

## 开发环境与验证

在空目录获取源码，按 [.node-version](.node-version) 使用 Node.js 26.0.0。以下检查可在没有产品 `.env` 的干净环境执行。

```sh
git clone https://github.com/lust0yixiong/OneEarth.git
cd OneEarth
npm ci
npm run check
node --test scripts/launch-isolation.test.mjs scripts/repository-boundaries.test.mjs
npm test
npm run build
```

[Core CI](.github/workflows/core-ci.yml) 在 PR 上记录检出提交和树、执行以上检查及隔离 PostgreSQL 回归，并上传结果。仓库边界测试按 Git 索引识别文件。送审前另核对未跟踪的新文档、标题锚点、图片及渲染。默认测试中的跳过项须单列。

### 数据库回归

准备带 PostGIS 的 PostgreSQL 工具，使用没有产品连接串的环境。[隔离测试入口](scripts/test-postgres.mjs)创建临时集群。将示例目录换成本机实际路径，输出使用仓库外尚不存在的目录。

```sh
export ONEEARTH_A2A_TEST_PG_BIN=/absolute/postgres/bin
npm run test:pg -- --output "/tmp/oneearth-pg-$(date +%s)"
```

### 核心 CI 和候选浏览器回归

在 macOS 的干净候选检出中完成 `npm ci`，沿用上面的数据库工具配置。另需 `sandbox-exec`、Garage、Chromium 和 Playwright WebKit。`ONEEARTH_GARAGE_BIN` 指向 Garage 可执行文件，Chromium 默认使用系统 Google Chrome，可用 `CHROME_PATH` 覆盖。确保本机 11904 至 11907 和 56578 空闲，环境中不要注入产品配置或上游凭据。

```sh
./node_modules/.bin/playwright-core install webkit
node scripts/test-candidate.mjs --output "/tmp/oneearth-candidate-$(date +%s)"
```

[候选入口](scripts/test-candidate.mjs)构建一次，验证两种浏览器的正常提交、断流恢复和 IMERG、C40、森林固定图层。可用 `--sha` 和 `--tree` 核对检出。查看输出中的 `report.json`、持久状态、场景和清理结果。其他浏览器脚本先核对目标 URL、所需数据与调用授权，实际联调按[首次隔离部署](docs/部署与恢复.md#首次隔离部署)准备。

## 维护分工

| 角色 | 职责 |
| --- | --- |
| 用户 | 决定研究方向、阶段目标、交付承诺和资源授权。涉及变更时由总体负责人提出选项、影响和建议。 |
| 总体负责人（总体审查方） | 在授权内决定架构、优先级和验收条件，制定系统规范与回归口径，管理主程和测试会话。只读审查具体版本，独立判定阶段验收。 |
| 主程 | 管理四个模块开发会话，协调依赖、隔离环境、集成和修复，组织起草接口与部署说明，向总体负责人报告进展、风险和待决事项。独自负责正式仓库写入、创建分支、提交、合并、推送、打标签及发布。 |
| 模块维护方 | 在各自的独立副本实现、测试并向主程交接。 |
| 测试会话 | 按总体负责人确定的优先级，和主程交接候选与复现材料，牵头端到端回归、问题复测、证据整理和约定结项。 |

| 模块 | 代码入口 | 联调重点 |
| --- | --- | --- |
| 网页工作台与球体 | [应用](src/App.tsx)、[组件](src/components)、[球体](src/globe)、[样式](src/styles) | 事件、图层、交互性能与真实浏览器对照 |
| 运行时 | [同源入口](server/index.ts)、[任务 API](server/runtime-api-service.ts)、[worker](server/runtime-worker.ts)、[执行器](server/research-executor.ts) | 账号归属、任务、租约、回执与恢复 |
| 数据发现 | [发现服务](server/discovery-service.ts) | A2A、渠道、取证决策和目录发布 |
| 时空数据 | [时空服务](server/spatial-service.ts)、[存储](server/spatial-store.ts)、[覆盖查询](server/coverage-router.ts) | 范围修订、论文投影、图层与缓存 |

## 从任务到合并

1. 写明目标、负责模块、接口和可观察的验收结果。主程协调共享路由、存储、执行器与发布脚本，记录提供方、消费方和集成负责人。
2. 在独立副本验证。交接工作树路径、基准提交、变更文件和具体差异、命令、结果、跳过项与缺口。真实性能证据注明样本、设备、浏览器和负载。系统题集记录标识、累计唯一任务数、版本与环境，跨版本沿用题集身份并保留各次重跑。
3. 涉及文档先按下节送审。主程将获批改动集成到候选，记录提交、配置引用及启动或恢复方法。测试会话回归并交付证据，总体审查方独立复核指定版本，主程归档结论和发布记录。

## 文档与规范送审

1. 所有文档、图和规范的增删改在 Git 提交及推送前交总体审查方审阅。包括 README、AGENTS.md、架构图、接口契约、部署与恢复说明、验收记录及其索引。
2. 直接在工作树起草。提供路径、基准提交、文件清单、可核对的具体内容或差异及验证结果。无需预先提交。
3. 总体审查方对具体版本明确表示「审查通过，可以提交」后，由主程核对待提交内容与获批版本一致，再提交和推送。修改后重新送审。

## 架构演进

总体负责人结合真实研究案例审查数据可用性、服务边界、故障恢复、延迟与部署迁移。模块方提供复现案例、测量和约束，主程反馈集成可行性，总体负责人决定采用、保持或暂缓，并复核结果。保留[原始设计基线](docs/spec/README.md)。

跨模块决定、依据、影响与验收项随同一 PR 更新，连同受影响的契约、图和验收记录一起送审。接口变更附请求与响应样例、事件与错误、标识与权限、兼容策略，以及提供方、调用方和至少一条契约或集成测试。新增跨服务状态时明确所有者、接口、迁移与恢复方法。共享存储和执行器由主程协调双方共同验证。
