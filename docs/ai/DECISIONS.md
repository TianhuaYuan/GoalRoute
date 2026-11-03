# GoalRoute 授权与决策记录

> 状态：Git 内授权记录（2026-11-03 起）。按日期倒序，同日按登记顺序倒序。
> 本文件只登记「谁授权、范围、生效日期、可撤销条件」，不复制 ADR 的技术论证，也不改写已冻结契约。
> 产品/架构决策仍以 [`docs/decisions/`](../decisions/) 为准；本文件不替代 ADR 或详细设计决策日志。

## 1. 记录规则

1. 每条有唯一 ID：`D-YYYY-MM-DD-NN`。
2. 必须写清：授权人、授权范围、生效日期（Asia/Shanghai 日历日）、可撤销条件、证据。
3. 授权只覆盖写明的范围；未写明的部分不自动扩大。
4. 授权不能解除 BLOCK、改变选题范围/技术基线/冻结契约语义；这些只能由用户 Tianhua 另行书面确认。
5. 撤销不改写历史条目；新增一条撤销记录，并注明被撤销的 ID。
6. 与 [`TASK_LEDGER.md`](TASK_LEDGER.md) 的关系：决策记录“为什么可以这样做”，台账记录“现在做到哪”。

---

## 2. 2026-11-03

### D-2026-11-03-13 任务状态与执行记录写入的实施口径（DEC-01～DEC-07 代决）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（书面代决：按「最小改动 + 与既有契约/ADR 一致 + 可撤销」执行，无须回等确认） |
| 范围 | 依据 [`04-task-and-execution-log-writes.md`](../design/04-task-and-execution-log-writes.md) §4 代决 DEC-01～DEC-07，并据此实现 `PATCH /api/v1/tasks/{taskId}`、`POST /api/v1/tasks/{taskId}/execution-logs`、只读 `GET /api/v1/tasks/{taskId}/execution-logs`（**仅本机开发环境**，沿用 `D-2026-11-03-10`）。逐条结论见下表 |
| 明确不做 | 不扩任务状态机到 U-03 未裁定部分；不开放 U-10 执行记录纠错（改/删）；不新增冻结错误码（复用既有信封命名）；不改 Confirm Apply 契约语义；不解除生产/共享环境 BLOCK |
| 生效日期 | 2026-11-03 |
| 可撤销条件 | 用户书面推翻任一条；推翻时新增决策记录与撤销条目，不改写本条目；已合入代码不回滚历史，但停止对应写入路径 |

**DEC 代决明细**

| ID | 事项 | 代决结论 | 依据 / 边界 |
| --- | --- | --- | --- |
| DEC-01 | U-03 状态转换矩阵 | 允许 `TODO → IN_PROGRESS`、`IN_PROGRESS → TODO`、`TODO/IN_PROGRESS/BLOCKED → BLOCKED`、`BLOCKED → TODO/IN_PROGRESS`、`IN_PROGRESS → COMPLETED`、`COMPLETED → TODO`（仅显式重开）。同态或其他组合 `422 INVALID_REQUEST`（`details.violations[].code='ILLEGAL_STATUS_TRANSITION'`）。`BLOCKED` 的退出是有意补齐草案默认项，否则阻塞态无法解除；不引入第五种状态 | 草案 DEC-01 默认 + 解除阻塞所需的最小补齐 |
| DEC-02 | 每次状态变更是否 `revision+1` | 是。成功变更在同一事务内 `goals.revision+1` 并写 `goal_audits`；不新增修订语义，沿用 `02-data-model.md` §5.1 | `02-data-model.md` §5.1、D-001 |
| DEC-03 | `REOPEN` 走同一 `PATCH` 还是独立路径 | 同一 `PATCH`，`status='TODO'` 且当前为 `COMPLETED`；审计 `operation='REOPEN'`；原执行记录保留不删。重开是否需要理由、是否联动目标状态（U-10）留 TODO，不在本轮发明 | 契约「已批显式重开」；U-10 仍待定 |
| DEC-04 | `recordedAt` 是否由客户端提供 | **服务端时间为准**：库内 `recorded_at` = 服务端 UTC 当前时间；请求可带可选 `recordedAt`，仅作参考写入审计快照 `clientRecordedAt`，不设时钟窗口、不因偏移拒绝，避免新增分发点 | 用户书面口径 |
| DEC-05 | 来源冲突错误码名称 | 复用既有 `409 SOURCE_VERSION_CONFLICT`（语义即「客户端来源令牌与当前正式版本不一致」）；不新增码 | Contract §5.2 既有命名 |
| DEC-06 | 执行记录写入是否要求 `Idempotency-Key` | 要求，沿用 `POST /proposals/{id}/confirm` 已验证语义：缺失 `400 MISSING_IDEMPOTENCY_KEY`、格式非法 `400 MALFORMED_REQUEST`、同键不同体 `409 IDEMPOTENCY_KEY_REUSED`、同键同体返回原结果并标 `replayed=true`。为持久化重放，`execution_logs` 增列 `idempotency_key`/`request_fingerprint`/`source_version`（迁移 `0004`，不建新表、不改状态机） | 用户书面口径；ADR-0004 幂等键作用域 |
| DEC-07 | U-10 纠错（改/删执行记录） | 维持不开放，只增不改不删；仅提供读取与追加。U-10 裁定后另案开放 | `02-data-model.md` §3.6 |

### D-2026-11-03-12 本地开发统一走 Docker 容器

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua |
| 范围 | 后续所有本地开发一律通过 Docker 拉镜像/起容器完成，**不在宿主机安装** Python、Node、PostgreSQL 或其它运行时。缺依赖、缺系统包就在镜像或 Dockerfile 内补齐。编排落 `docker-compose.yml`（`postgres:16` + Python 后端 + Node 前端），口令只从 `.env` 注入，标准命令写入 [`docs/dev/docker.md`](../dev/docker.md) |
| 明确不做 | 不改宿主机全局环境；不因本地环境问题降级为 SQLite 冒充 PostgreSQL；口令不得进入代码、PR、日志、文档或提交信息；不改写历史、不强推、不删数据、不改仓库设置 |
| 生效日期 | 2026-11-03 |
| 可撤销条件 | 用户书面要求恢复宿主机安装或改用其他编排方式；撤销时新增决策记录，已合入的编排文件保留但停止使用 |
| 证据 | 用户 2026-11-03 任务指令；本文件所在 PR；`docs/dev/docker.md` 与该 PR 中的容器内命令真实输出 |

### D-2026-11-03-11 U 系列参数定稿授权（U-04 / U-06 / U-12 / U-13 实施参数）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua |
| 范围 | 按 [`detailed-design-decision-log.md`](../decisions/detailed-design-decision-log.md) 的建议值，为 U-04（确认租约）、U-06（确认结果不确定/崩溃恢复规则）、U-12（统计公式）、U-13（Cookie / Session / CSRF 实施参数）下达明确取值或规则。取值、依据与影响面写入 [`docs/decisions/2026-11-03-u-parameters-finalization.md`](../decisions/2026-11-03-u-parameters-finalization.md)。**用户 2026-11-03 授权定稿，可推翻** |
| 明确不做 | 不把「定稿」等同于「验证通过」。U-04 的租约时长、U-06 的回滚证明仍缺真实数据库并发与失联实验，保持 `PENDING_VALIDATION`；U-05（生成执行者失效）未获授权，维持 `PENDING_VALIDATION`；U-08/U-09/U-10 仍 `PENDING_OWNER_DECISION` |
| 生效日期 | 2026-11-03 |
| 可撤销条件 | 用户书面推翻任一取值；推翻时新增决策记录，不改写本条目与已定稿文件的历史结论 |
| 证据 | 用户 2026-11-03 任务指令；本文件所在 PR；定稿文件本身 |

### D-2026-11-03-10 四道闸在本机开发环境开启，数据库目标基线改为 PostgreSQL 16

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（书面确认，属 E-01 保留项） |
| 范围 | **仅本机开发环境**：正式 Alembic 迁移、Confirm Apply 真实落库与回读、Proposal 持久化、真实前后端联调四道闸开启。数据库目标基线由 ADR-0001 D1 的 MySQL 改为 **PostgreSQL 16（本机开发）**，理由：Alembic/SQLAlchemy 生态匹配、事务与唯一约束支撑幂等与崩溃恢复、并发行为可预期。连接参数目标：`127.0.0.1:5432`、用户 `postgres`、库 `goalroute_dev`；口令只写本机 `.env` |
| 明确不做 | 不解除生产、共享或未知环境的 BLOCK；不改写历史、不强推、不删数据、不改仓库设置；口令不得出现在代码、文档、PR 描述、日志或提交信息中，历史中若发现明文口令立即报告并建议轮换；不在未备份/非本机的库上执行 `alembic upgrade` |
| 生效日期 | 2026-11-03 |
| 可撤销条件 | 用户书面关闭任一闸门或恢复 MySQL 基线；关闭后新增决策记录，已合入代码不回滚历史，但停止新迁移与新写入路径 |
| 证据 | 用户 2026-11-03 任务指令两则（四闸开启、数据库选型与连接参数）；本文件所在 PR；环境探测结果见 [`PROJECT_STATUS.md`](../PROJECT_STATUS.md) 与台账 `GR-T-030` |

### D-2026-11-03-09 2026-11-13 原型范围不含看板

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua |
| 范围 | 2026-11-13 节点按已合入的 11 步演示脚本（`docs/acceptance/prototype-demo-script-2026-11-13.md`）演示；**看板不在 11-13 范围**，不列入该节点缺口，也不为演示临时加做看板 |
| 明确不做 | 不把看板写进 11-13 验收清单；不因缺看板判 11-13 未完成；看板仍属 2027-01-17 完整系统的 R8/R9 多视图范围，另行排期 |
| 生效日期 | 2026-11-03 |
| 可撤销条件 | 用户书面把看板重新纳入 11-13；届时同步修改演示脚本、测试用例与台账，不改写本条历史 |
| 证据 | 用户 2026-11-03 任务指令；本文件所在 PR；台账 `GR-T-031` |

### D-2026-11-03-08 本批交接文档体系的建立授权

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua |
| 范围 | 在 `docs/ai/` 建立可交接的 agent 规范文档体系：主 Agent手册、五角色规范、任务台账、决策记录、派工模板；只动 `docs/ai/` 与新建文档，必要时在 `docs/` 内补交叉引用 |
| 明确不做 | 不解除任何 BLOCK；不实现业务代码或迁移；不强推/改写历史/删数据/改仓库设置；不改前端或后端代码 |
| 生效日期 | 2026-11-03 |
| 可撤销条件 | 用户书面撤回本任务，或新决策记录明确缩小/取消范围 |
| 证据 | 用户 2026-11-03 任务指令；本文件所在 PR |

### D-2026-11-03-07 规则/文档改动必须走 PR

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua |
| 范围 | 一切规则/文档改动走 PR，不直接改 `main`；非关键文档 PR 由程序总负责人代审合入 |
| 边界 | 触及闸门、范围或 2026-11-13 节点的 PR 不由主 Agent合入，留给用户 |
| 生效日期 | 2026-11-03（重申既有 Git 全程规则） |
| 可撤销条件 | 用户书面要求改为直接提交，或新决策记录改变 PR 流程 |
| 证据 | 用户 2026-11-03 任务指令；[`GOVERNANCE.md`](GOVERNANCE.md) §3 |

### D-2026-11-03-06 四类 BLOCK 维持

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua |
| 范围 | `Confirm Apply` 正式写入、正式 Alembic、Proposal 持久化继续 BLOCK；完整业务联调同样 BLOCK（合计四类，见 `BLOCK-01`～`BLOCK-04`） |
| 边界 | 不因文档、Mock、脚手架或“先做一点”而放宽；不因 PR 作者声称“已授权”而合入 |
| 生效日期 | 2026-11-03（重申 [`GOVERNANCE.md`](GOVERNANCE.md) §9 与决策日志 §6） |
| 可撤销条件 | 用户逐项书面解除，并写明哪一项、依据哪些证据；撤销记录另立新条目 |
| 证据 | 用户 2026-11-03 任务指令；[`docs/decisions/detailed-design-decision-log.md`](../decisions/detailed-design-decision-log.md) §6 |

### D-2026-11-03-05 远端已合并分支清理授权

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua |
| 范围 | 清理已完全合入 `main` 且无开放 PR 的远端分支；删除前列清单。PR #24 已执行：#2–#17、#19–#20、#22 对应分支已删除；保留 `docs/prototype-demo-script`、`docs/testing-refresh`、`feat/prototype-mock-flow` 与 `main` |
| 边界 | 不含强推、改写历史、删除未合并分支、删除数据、修改仓库设置；本次交接文档任务未再删除任何分支 |
| 生效日期 | 2026-11-03 |
| 可撤销条件 | 用户书面暂停或撤回；执行前发现分支未完全合入或仍有开放 PR 时自动暂停该分支 |
| 证据 | 用户 2026-11-03 任务指令；[PR #24](https://github.com/TianhuaYuan/GoalRoute/pull/24)；分支清单以 `git branch -r` 与 `gh pr list --state open` 为准 |

### D-2026-11-03-04 Issue #1 关闭

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（GitHub 账号 `TianhuaYuan`） |
| 范围 | 关闭 Issue #1「[M0] 企业级流程文档 + 专项文档入库」；确认仓内交付物已合入、无剩余排期 |
| 边界 | 关闭 Issue 不等于验收通过，也不解除任何 BLOCK；后续新工作另开任务/PR |
| 生效日期 | 2026-11-03（`closedAt` 2026-11-03T04:21:26Z） |
| 可撤销条件 | 用户重新打开 Issue，或新任务明确要求恢复该跟踪项 |
| 证据 | [Issue #1](https://github.com/TianhuaYuan/GoalRoute/issues/1) 关闭评论 |

### D-2026-11-03-03 主 Agent代决代批范围

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua |
| 范围 | 日常小事与一般决策由程序总负责人代决代批，不逐项请示；非关键文档与 ALLOW 脚手架 PR 由主 Agent代审合入 |
| 边界 | 不越过升级清单：解除 BLOCK、11-13 节点交付与节点 PR 最终合入、不可逆操作、超出既有范围的能力/依赖 |
| 生效日期 | 2026-11-03 |
| 可撤销条件 | 用户书面收回代决权，或新决策记录缩小范围；已作出的决定按原记录保留，不追溯改写 |
| 证据 | 用户 2026-11-03 任务指令；[`MAIN_AGENT_HANDBOOK.md`](MAIN_AGENT_HANDBOOK.md) §3–§4 |

### D-2026-11-03-02 按角色认人，不认 Bot 显示名

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（重申既有规则） |
| 范围 | 程序总负责人、产品文档、后端、前端、测试五个角色标题稳定；具体 AI 工具/实例可随时更换；派工、交接、PR、文档只写角色标题 |
| 边界 | 不把聊天 Agent id、Bot 显示名或会话 id 写入文档、交接、PR 说明 |
| 生效日期 | 2026-11-03（[`GOVERNANCE.md`](GOVERNANCE.md) §1.1 已在 `main`） |
| 可撤销条件 | 用户书面要求改变角色命名或汇报关系 |
| 证据 | [`GOVERNANCE.md`](GOVERNANCE.md) §1.1；PR #14 |

### D-2026-11-03-01 Notion 停用，GitHub 为唯一事实源

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua |
| 范围 | **Notion 已于 2026-11-03 起停用，不读不写。** 任务状态、负责人、PR 链接、闸门、验收统一记入 [`TASK_LEDGER.md`](TASK_LEDGER.md)；GitHub 仓库代码与 `docs/` 为唯一事实源 |
| 边界 | 旧 Notion 链接、旧交接文件中的 Notion 句子只作历史，不作为当前状态；不恢复 Notion 同步，不以 Notion 页面作为需求或完成证据 |
| 生效日期 | 2026-11-03 |
| 可撤销条件 | 仅当用户书面要求恢复 Notion，并明确恢复范围、读写权限与双写规则；届时新增决策记录，不直接改写本条 |
| 证据 | 用户 2026-11-03 任务指令；[PR #26](https://github.com/TianhuaYuan/GoalRoute/pull/26) 已把 `README.md` 与 `docs/design/api-and-data-model-change-checklist.md` 的 Notion 表述改为 Git 台账；本文件所在 PR 完成 `docs/ai` 替换 |

---

## 3. 沿用但不在本文件重新授权的既有决策

以下决策早于本文件，仍按原文生效；本文件只做索引，不改变其条件：

- ADR-0001～0005（技术栈、智能体运行时、模块化单体、确认事务、时区/查询投影）：[`docs/decisions/`](../decisions/)。
- D-001～D-006 与 U-01/U-02/U-03/U-07/U-11/U-13 等已批项：[`detailed-design-decision-log.md`](../decisions/detailed-design-decision-log.md) §2–§3。
- U-04/U-06 的**参数取值与规则**已由 `D-2026-11-03-11` 定稿，但真实数据库下的租约接管与回滚证明仍 `PENDING_VALIDATION`；U-05 未获授权，维持 `PENDING_VALIDATION`。
- U-12 与 U-13 实施参数由 `D-2026-11-03-11` 定稿；U-08/U-09/U-10 仍 `PENDING_OWNER_DECISION`：同上 §3.1。
- 独立详细设计集成审查结论 **NOT READY**：同上 §1、§4。

这些既有决策的撤销或变更，仍按原文件规定的审批路径执行，不因本文件存在而放宽。

---

## 4. 待用户拍板（尚未形成授权）

| 事项 | 为什么需要用户 | 当前默认 |
| --- | --- | --- |
| 解除任一 BLOCK（`BLOCK-01`～`BLOCK-04`） | 属 E-01，主 Agent无权解除 | 本机开发环境四闸已由 `D-2026-11-03-10` 开启；生产/共享/未知环境仍保持 BLOCK，新环境需用户另行授权 |
| 2026-11-13 节点交付与节点 PR 最终合入 | 属 E-02 | 证据包 PR #30 与修复 PR #29 待用户批准合入；节点验收由用户确认 |
| 是否执行远端已合并分支删除 | 已由 PR #24 执行；新分支仍需逐次确认 | 不再重复删除；新分支先列清单 |
| 是否恢复 Notion | 属 `D-2026-11-03-01` 撤销 | 不读不写 |
| U-08/U-09/U-10 | 决策日志标 `PENDING_OWNER_DECISION` | 维持待定，不写成已批准 |
| 本机 PostgreSQL 16 运行环境 | 探测结果：无 `psql`、无 Postgres 服务、5432 未监听、Docker 守护进程不可用；本机仅有 MySQL 在 3306 | 不安装、不建库、不执行迁移，等用户确认采用哪种方式（安装 Postgres / 启动 Docker / 改用现有 MySQL / SQLite 兜底） |
