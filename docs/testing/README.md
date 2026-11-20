# 测试文档索引

> 状态：文档基线（2026-11-03）。依据 `main` `fd0ec5b` 上的需求、契约、ADR 与 Mock 骨架编写。**以下第 1 行为时间点历史快照，保留不改写。**
>
> 【历史快照 2026-11-03】**已执行的是工程健康检查**（后端 pytest 5 passed、前端 build 通过），不是业务用例。**没有任何 R/CA 用例 Pass。** Confirm Apply、正式 Alembic、Proposal 持久化仍为 BLOCK 时，确认相关项保持 Pending。
>
> 【最新状态 2026-11-16 校对】后端 `pytest -q` 实测 `224 passed`（真实 PostgreSQL 容器/CI，含契约、安全负向、边界、并发、目标/任务编辑、智能体会话、规划超时、provider 与质量断言、模型配置、周容量校验拒绝）；前端 `30 files / 195 passed`（本机与 CI 实测；较 11-14 的 25/158 增 5 文件 37 用例）。本机开发环境的正式 Alembic（`0001`→`0009`，`head` 为 `0009_model_settings_audit`）、Proposal 持久化、Confirm Apply 已按 `D-2026-11-03-16` 签关闭；闸 4 为条件关闭、**未做人工 UI 点检**（`D-2026-11-04-01`）；生产/共享环境仍 **BLOCK**。测试策略与进度细节以 [`STRATEGY.md`](STRATEGY.md) 与 [`docs/PROJECT_STATUS.md`](../PROJECT_STATUS.md) 为准。

| 文件 | 用途 |
| --- | --- |
| [`STRATEGY.md`](STRATEGY.md) | 测试策略：范围、分层、pytest 与前端计划大纲、四大不变量、环境、回归、证据与向程序总负责人的回报格式。 |
| [`ACCEPTANCE_CHECKLIST.md`](ACCEPTANCE_CHECKLIST.md) | 验收清单：未确认不改数、确认后多视图一致、归属隔离、写入与审计同事务，以及学校节点 2026-11-13 / 2026-12-18 / 2027-01-17。 |
| [`cases/R-core.md`](cases/R-core.md) | 补充用例明细（R1–R12）。步骤以该文件为准；能否标 Pass 以验收清单和策略中的证据规则为准。 |
| [`cases/prototype-11-13.md`](cases/prototype-11-13.md) | 11-13 原型走查脚本。只验页面可达、演示标识与「无正式写入」；Mock 证据标 Mock，事务类用例保持 Pending。 |
| [`evidence/2026-11-20-gates/`](evidence/2026-11-20-gates/) | 闸 1 残余风险补证：进程级 `kill -9` 与提交响应丢失两条独立复现链路、原始输出与可复跑脚本。 |
| [`evidence/2026-11-20-u13/`](evidence/2026-11-20-u13/) | U-13 参数补证（每小时 Session 清理、Argon2id 参数）与当前分支安全/全量回归原始输出；另有 U-12 同源口径补测说明见任务台账 `GR-T-159`。 |
| [`evidence/2026-11-20-a4/`](evidence/2026-11-20-a4/) | 单命令起停脚本验收：隔离 compose 项目内 up/重复 up/down/重复 down、迁移与 `/api/v1/ready` 门槛、数据卷保留的原始输出；共享运行栈未受影响。 |
| [`evidence/2026-11-20-a5/`](evidence/2026-11-20-a5/) | `.env.example` 覆盖检查与 CI 明文扫描证据：0 findings、假 token 负例失败、命中值不回显。 |
| [`evidence/2026-11-20-integration-review/`](evidence/2026-11-20-integration-review/) | 本机独立集成审查重跑：全量/专项/静态/迁移/契约/扫描读数、复核 Fail 修正记录与未验证项边界；结论为本机条件 READY，不代替外部验收。 |
| [`evidence/2026-11-20-lint/`](evidence/2026-11-20-lint/) | 全仓 `ruff check .` 口径收口：9 处 alembic import 排序修复、CI lint 命令统一、迁移/全量测试/静态检查原始输出。 |
| [`evidence/2026-11-20-test-script/`](evidence/2026-11-20-test-script/) | 单命令隔离库后端测试脚本验收：临时库创建/迁移/全量测试/清理，228 passed 且无 scratch 库残留。 |
| [`evidence/2026-11-20-test-profile/`](evidence/2026-11-20-test-profile/) | compose `test` profile 验收：tmpfs 测试库、跑完即退的 backend-test，以及误用 profile down 后恢复核心栈的纠偏记录。 |
| [`evidence/2026-11-15/`](evidence/2026-11-15/) | 2026-11-15 设计批（PR-A → PR-D）的证据：`mobile/` 为 PR-A 前平板基线、PR-A 后 6 列尺寸与深色回归；`hero/` 为 1440 首屏「一页一个主角」13 页核验；`pr-b/`、`pr-b1/` 分别为文案改写与任务表自适应的实测与复跑脚本；`pr-c/`、`pr-d/` 为只清点阶段的两份方案（九类重复实现、交互态/键盘/错误态）。各目录说明见其内 README 或 `*-plan.md`。 |
| [`evidence/2026-11-14/`](evidence/2026-11-14/) | 2026-11-14 环境收尾复测证据：九页截图与量测、三页（统计／看板／日历）console 与失败请求检查，全程只读。另含第六轮全站巡检（改前基线）与第七轮改后复测，说明与复跑命令见 [`evidence/2026-11-14/round6-audit/README.md`](evidence/2026-11-14/round6-audit/README.md)。 |

事实来源：`AGENTS.md`、`docs/00-project-brief.md`、`docs/requirements.md`、`docs/design/01-proposal-and-apply-contract.md`（Contract v0.1）、ADR-0004、ADR-0005、`docs/ai/WORKFLOW.md`。当前 BLOCK 见仓库 `README.md` 与 `docs/decisions/detailed-design-decision-log.md` §6。

向程序总负责人回报时复制 `STRATEGY.md` §12。结论只用 `Pass`、`Fail`、`Pending`、`Not Verified`。
