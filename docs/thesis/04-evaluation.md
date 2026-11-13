# 实验与评测

> 素材草稿，待校方模板校准。事实来源：`docs/decisions/2026-11-03-u-parameters-finalization.md` §3、真实测试输出、`docs/testing/evidence/2026-11-13/real-provider/`。
> **重要口径（2026-11-13 更新）：真实 provider（DeepSeek `deepseek-flash`）已接入并实测，但样本量（评测集 v2：10 例 × 3 轮 = 30 次调用）只支撑「配置可用、链路打通、结构与语义校验全过」的工程结论；不得据此写「模型计划质量优于确定性 planner」之类的质量结论。**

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
| 输出合法率 | 通过形状与语义校验的生成次数 / 总生成次数 | mock 基线 3/3（`1.0`）；真实模型 v1 15/15、v2 30/30（[评测集 v2](../testing/evidence/2026-11-13/real-provider/eval-set-v2.md)） |
| 回退率 | 发生确定性回退的次数 / 总生成次数 | mock 基线 0/3（`0.0`）；真实模型 45 次调用 0 回退 |
| 命令最小集 | 空目标至少新建 3 个可执行任务（评测集断言） | 真实模型 10/10 例通过全部断言（`minCreateTasks` / 覆盖性 / 已完成任务 KEEP） |
| 首次响应时延 | `planning-attempt` 从请求到返回的耗时 | mock 纯函数均值 `0.09 ms`；真实模型评测口径平均 `2.80 s`（生成全段含网络，非接口全耗时） |
| 确认成功率 | `APPLIED` / 确认请求（不含幂等重放） | 真实模型方案确认链已验证（INITIAL 与 ADJUSTMENT 各一次，[确认链记录](../testing/evidence/2026-11-13/real-provider/confirm-chain.md)），未做统计汇总 |

## 3. 已获得的真实结果（工程验证）

| 项 | 结果 | 来源 |
| --- | --- | --- |
| 后端全量测试 | `200 passed`（2026-11-13 容器全量，真实 PostgreSQL 16）；2026-11-08 冻结口径为 `165 passed`，11-13 接入真实 provider、评测集扩充与质量口径 v1 后增至 200 | 容器内 `python -m pytest -q` |
| 覆盖率基线 | `2806 statements, 168 missed, 94%`（2026-11-13 实测，不设门槛） | `docs/testing/coverage-baseline.md` |
| 可观测性 | `X-Request-ID` 与错误信封 `requestId` 同值；404/405/500 均为契约信封；本地诊断与指标接口仅 `APP_ENV=local` 可达 | `backend/tests/api/test_observability.py`；[证据 §7](../testing/evidence/2026-11-03-gates/README.md) |
| 进度统计口径 | 完成率/差异/逾期/状态计数按 U-12；无任务与无执行记录分别为 `null` | `backend/tests/api/test_tasks_execution.py` |
| 审计与账号隔离 | 审计只读接口按目标/时间/实体类型可查；他人 detail/stats/calendar/proposals/audits 与任务写入一律 `404` | 同上；[证据 §8](../testing/evidence/2026-11-03-gates/README.md) |
| 日历投影 | 周一周边界、周负载排除已完成、容量 0 时 `loadRate=null`、非法时区 422 | 同上 |
| provider 专项 | `48 passed`（prompt v2 契约、JSON Output 请求约束、容错解析、重试语义、回退标签） | `backend/tests/test_planning_provider.py` |
| 规划器 Mock 基线 | 3/3 用例结构合法、3/3 达最少新建任务、回退 0、均值 `0.09 ms` / 最大 `0.18 ms`（**仅 mock**） | [评测报告](../testing/planner-eval-2026-11-04.md) |
| 真实 provider 评测 v1 | 3 例 × 5 轮 = 15 次调用：15/15 结构合法、0 回退、平均 `2.77 s`（可行性证据） | [real-provider/README.md](../testing/evidence/2026-11-13/real-provider/README.md) |
| 真实 provider 评测 v2 | 10 例 × 3 轮 = 30 次调用：30/30 结构合法、30/30 过全部断言（含覆盖性与已完成任务 KEEP）、0 回退、平均 `2.80 s`；同 prompt 计划规模在 6–13 任务间波动（采样非确定性，引用写「一次实测为 N」） | [eval-set-v2.md](../testing/evidence/2026-11-13/real-provider/eval-set-v2.md) |
| 真实 provider 评测 v2.1（质量口径 v1） | 同评测集再跑 3 轮：30/30 过全部断言（含新增质量断言）；29/30 由模型直接产出、1 次真实回退（no-op UPDATE，确定性兜底后该用例仍通过）；设计用例周负载三轮在容量内，无截止目标从「不封顶」变为按周摊开；非断言用例偶发周负载 1.5 倍 | [eval-set-v2.md](../testing/evidence/2026-11-13/real-provider/eval-set-v2.md) §8 |
| 真实方案确认应用链 | INITIAL（13 条命令）与 ADJUSTMENT（22 条命令 / 18 条 UPDATE）均确认 `APPLIED`；幂等重放与终态守卫在真实方案上验证；期间定位并修复 UPDATE 应用从未可执行的既有缺陷 | [confirm-chain.md](../testing/evidence/2026-11-13/real-provider/confirm-chain.md) |
| 已完成任务护栏 | 真实模型调整方案对唯一 `COMPLETED` 任务自发 `KEEP`（违规 0），确认写入后 `status`/`title` 均不变 | [completed-task-guard.md](../testing/evidence/2026-11-13/real-provider/completed-task-guard.md) |
| 提案生命周期 | `15 passed`（含终态守卫） | `backend/tests/api/test_planning_proposals.py` |
| 确认与恢复 | `11 passed` | `backend/tests/api/test_confirm.py` |
| 真实库约束负例 | `10 passed` | `backend/tests/db/test_schema_constraints.py` |
| 迁移可逆 | 2026-11-04 在 scratch 库完成 `0004 → base → 0004`（当时 `head` 11 表）；当前 `head` 为 `0007`，14 张表（业务表 13），CI 每轮空库 `upgrade head` | [迁移可逆复查](../testing/migration-reversibility.md) |
| 前端单元/页面测试 | 本机（2026-11-13）`24 files / 149 passed`；2026-11-08 冻结口径为 `20 files / 129 passed`，新增方案历史与智能体会话两页后增至 24/149 | `frontend/src/**/*.test.ts*`；[测试索引](../testing/README.md) |
| 前端构建 | 主包约 `777 kB`、样式包约 `94 kB`；日历页约 `250 kB`、统计页约 `18 kB` 按需加载；本机构建耗时约 `20 s` 量级；主包超 `500 kB` 有构建告警 | `npm run build`（`tsc -b && vite build`） |
| 最小 CI | PR 与 main 两次运行均 `success`；工作流 `ci.yml` 含后端 `ruff` + `pytest`、前端 `npm test` + `npm run build` | Actions `41675690318` / `41675718580`；`.github/workflows/ci.yml` |
| 端到端 API 链路 | `201 → 200 → 409 → 200`；`APPLIED currentVersion=sv-2`；读回 1 阶段/3 任务 | 11-13 集成预演（PR #41）/ 2026-11-04 复跑 |
| 任务/执行写入 | `200/201/200/409/400/422` 真实响应；统计 `rate=0.3333/planned=600/actual=90/diff=-110` | PR #42；[端到端演示](../demo/end-to-end-demo.md) |

这些结果说明**工程链路可用与可复现**；真实模型相关的数字（30/30、2.80 s 等）只说明**输出能稳定通过校验与语义护栏**，不说明计划质量。

## 4. 待补实验

| 实验 | 阻塞条件 | 计划口径 |
| --- | --- | --- |
| 真实模型 vs 确定性 planner 的**质量**对比 | 已具备 key 与评测集（v2），但样本量不足以判质量；且两者结构合法率均为 100%，当前断言无法区分 | 先定义可判定的质量口径（容量遵守、任务粒度合理性、依赖正确性），再扩大轮次取分布 |
| 多 provider 对比（含本地 vLLM/Ollama） | 缺端点与硬件环境 | 固定 prompt 与温度，重复 N 次取分布 |
| 回退率与失败分类统计 | 真实端点已接，但 45 次调用未触发任何回退，无失败样本 | 长期运行累计；按 `missing_config / timeout / http_error / invalid_output` 分类 |
| 容量遵守通用化 | 口径 v1 已定义（`D-2026-11-13-07`：周负载按 U-12、无截止任务不计负载）且设计用例全过；但非设计用例偶发 1.5 倍，通用化需要更多轮次与更严断言 | 扩大断言覆盖到全部用例并跑 ≥10 轮，观察失败率后再定 |
| 并发确认与崩溃恢复压测 | 缺生产环境；进程级 kill 未单独复现 | 扩大并发、独立进程强杀、响应丢失注入 |
| 人工 UI 可用性点检 | 缺人工执行 | 登录 → 改状态 → 记执行 → 刷新仍在；记录耗时与错误 |

## 5. 论文写法建议

- 把「工程正确性」与「模型质量」分开两节；真实模型数字只放「结构与语义校验通过」这一层，不放质量层。
- 评测集、prompt、指标公式均给出仓库路径，保证可复现（`backend/tests/evals/plan_cases.json`、`docs/ai/prompts/planner-v2.md`）。
- 会随采样波动的数字（任务数、分钟数）一律写「一次实测为 N」，附波动区间；不写「系统固定产出 N 个任务」。
- 未完成实验如实写「受条件限制未开展」，并说明补齐方案。
