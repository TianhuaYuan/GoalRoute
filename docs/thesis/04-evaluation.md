# 实验与评测

> 素材草稿，待校方模板校准。事实来源：`docs/decisions/2026-11-03-u-parameters-finalization.md` §3、真实测试输出。
> **重要口径：当前没有真实大模型 provider 的 key，凡涉及模型效果的数字均未产出；不得把 mock/确定性结果写成模型质量结论。**

## 1. 评测指标口径（U-12 已定稿）

时间按用户时区（默认 `Asia/Shanghai`）；分钟为非负整数；所有视图同源于已确认的正式数据。

| 指标 | 公式 | 边界 |
| --- | --- | --- |
| 完成率 | 已完成任务数 / 已确认任务总数 | 分母为 0 显示「—」（`null`），不显示 `0%`；待审方案不计入 |
| 计划/实际差异 | `Σ actualMinutes − Σ plannedMinutes`（同一范围内已记录的执行记录） | 只统计有执行记录的部分；范围为 0 显示「—」 |
| 每周计划分钟 | 该周 `dueDate` 落在区间内的未完成任务 `plannedMinutes` 之和，周一为周起点 | 容量 = `weeklyAvailableMinutes` |
| 负载率 | 该周计划分钟 / 每周可用分钟 | 容量 > 0 才计算，保留一位小数；容量为 0 显示「未设置」 |
| 近期安排 | `[今天, 今天+7 天]` 内到期且非 `COMPLETED` 的任务，按 `dueDate` 升序 | 「即将到期」阈值属 U-08，未批，不写死 |

## 2. 生成引擎评测指标（设计口径）

| 指标 | 定义 | 现状 |
| --- | --- | --- |
| 输出合法率 | 通过形状与语义校验的生成次数 / 总生成次数 | mock 基线 3/3（`1.0`）；无真实模型数据 |
| 回退率 | 发生确定性回退的次数 / 总生成次数 | mock 基线 0/3（`0.0`）；真实端点未统计 |
| 命令最小集 | 空目标至少新建 3 个可执行任务（评测集断言） | 3/3 达标，[评测报告](../testing/planner-eval-2026-11-04.md) |
| 首次响应时延 | `planning-attempt` 从请求到返回的耗时 | mock 纯函数均值 `0.09 ms`；无生产环境数据 |
| 确认成功率 | `APPLIED` / 确认请求（不含幂等重放） | 已有真实库用例，未做统计汇总 |

## 3. 已获得的真实结果（工程验证，非模型评测）

| 项 | 结果 | 来源 |
| --- | --- | --- |
| 后端全量测试 | `165 passed`（2026-11-08 CI 全量回归）；2026-11-04 校对复跑时为 `110 passed`，更早记录为 `82 passed, 1 warning in 11.86s` | 容器内 `python -m pytest -q`（真实 PostgreSQL 16） |
| 覆盖率基线 | 最近记录 `2177 statements, 197 missed, 91%`（不设门槛）；后续新增用例未重跑 `--cov` | `docs/testing/coverage-baseline.md`（最新一次记录） |
| 可观测性 | `X-Request-ID` 与错误信封 `requestId` 同值；404/405/500 均为契约信封；本地诊断与指标接口仅 `APP_ENV=local` 可达 | `backend/tests/api/test_observability.py`；[证据 §7](../testing/evidence/2026-11-03-gates/README.md) |
| 进度统计口径 | 完成率/差异/逾期/状态计数按 U-12；无任务与无执行记录分别为 `null` | `backend/tests/api/test_tasks_execution.py` |
| 审计与账号隔离 | 审计只读接口按目标/时间/实体类型可查；他人 detail/stats/calendar/proposals/audits 与任务写入一律 `404` | 同上，2 条新用例；[证据 §8](../testing/evidence/2026-11-03-gates/README.md) |
| 日历投影 | 周一周边界、周负载排除已完成、容量 0 时 `loadRate=null`、非法时区 422 | 同上，2 条新用例 |
| provider 专项 | `23 passed` | `backend/tests/test_planning_provider.py` |
| 规划器 Mock 基线 | 3/3 用例结构合法、3/3 达最少新建任务、回退 0、均值 `0.09 ms` / 最大 `0.18 ms`（**仅 mock**） | [评测报告](../testing/planner-eval-2026-11-04.md) |
| 提案生命周期 | `15 passed`（含终态守卫；2026-11-04 该文件曾为 12 条） | `backend/tests/api/test_planning_proposals.py` |
| 确认与恢复 | `10 passed, 1 warning in 3.07s` | `backend/tests/api/test_confirm.py` |
| 真实库约束负例 | `10 passed`（2026-11-04 校对复跑；早期记录为 `6 passed`） | `backend/tests/db/test_schema_constraints.py` |
| 迁移可逆 | 2026-11-04 在 scratch 库完成 `0004 → base → 0004`（当时 `head` 11 表）；当前 `head` 为 `0007`，14 张表（业务表 13），CI 每轮空库 `upgrade head` | [迁移可逆复查](../testing/migration-reversibility.md) |
| 前端单元/页面测试 | CI（2026-11-08）`20 files / 129 passed` | `frontend/src/**/*.test.ts*`；[测试索引](../testing/README.md) |
| 前端构建 | 主包 `assets/index-CFH_DBkd.js` `774.35 kB`（gzip `247.04 kB`）、样式包 `assets/index-BSAoOKz7.css` `91.47 kB`（gzip `16.32 kB`）；日历页 `248.94 kB` + `15.55 kB` CSS、统计页 `17.45 kB` 按需加载；总 `19.64 s`（vite `13.19 s`）；主包超 `500 kB` 有构建告警 | `npm run build`（`tsc -b && vite build`） |
| 最小 CI | PR 与 main 两次运行均 `success`；工作流 `ci.yml` 含后端 `ruff` + `pytest`、前端 `npm test` + `npm run build` | Actions `41675690318` / `41675718580`；`.github/workflows/ci.yml` |
| 端到端 API 链路 | `201 → 200 → 409 → 200`；`APPLIED currentVersion=sv-2`；读回 1 阶段/3 任务 | 11-13 集成预演（PR #41）/ 2026-11-04 复跑 |
| 任务/执行写入 | `200/201/200/409/400/422` 真实响应；统计 `rate=0.3333/planned=600/actual=90/diff=-110` | PR #42；[端到端演示](../demo/end-to-end-demo.md) |

这些结果说明**工程链路可用与可复现**，不说明模型生成质量。

## 4. 待补实验（缺条件）

| 实验 | 阻塞条件 | 计划口径 |
| --- | --- | --- |
| 真实模型 vs 确定性 planner 对比 | 缺 `MODEL_API_KEY` | 同一评测集、同目标快照，比较合法率、最小任务数达标率、时延 |
| 多 provider 对比（含本地 vLLM/Ollama） | 缺端点与硬件环境 | 固定 prompt 与温度，重复 N 次取分布 |
| 回退率与失败分类统计 | 缺真实端点 | 按 `missing_config / timeout / http_error / invalid_output` 分类 |
| 并发确认与崩溃恢复压测 | 缺生产环境；进程级 kill 未单独复现 | 扩大并发、独立进程强杀、响应丢失注入 |
| 人工 UI 可用性点检 | 缺人工执行 | 登录 → 改状态 → 记执行 → 刷新仍在；记录耗时与错误 |

## 5. 论文写法建议

- 把「工程正确性」与「模型质量」分成两节，避免混淆。
- 评测集、prompt、指标公式均给出仓库路径，保证可复现。
- 未完成实验如实写「受条件限制未开展」，并说明补齐方案。
