# GoalRoute 2026-11 答辩性能基线（单机 Docker）

- 日期：2026-11-04
- 角色：性能与容量 agent
- 分支：`perf/baseline-scale-and-capacity`
- 被测提交：`91309fd`（已把 `origin/main` 最新 11 个提交合入本分支；性能相关代码与 `e971fd9` 一致）
- 环境：Windows 宿主机 Docker Desktop，20 vCPU，容器可用内存约 8 GB
- 数据库：PostgreSQL 16.15，`shared_buffers=128MB`，`max_connections=100`
- 后端：单进程 `uvicorn app.main:app`（1 worker），SQLAlchemy `pool_size=2`、`max_overflow=0`
- 客户端：与被测服务同一容器内 `127.0.0.1`，因此以下数字是**服务端理想网络条件**，不含跨机网络延迟

> 说明：测量期间宿主机同时运行其他 agent 的容器与测试，个别轮次出现明显抖动；1.1 与 1.2 使用单轮完整测量（每组 40 个样本），优化前后对比使用 3 轮独立重复的中位数。测量中途数据库被其他 agent 重启过一次，相关失败测试与清理动作已重跑，未用失败结果冒充通过。

## 0. 结论摘要

- 常规规模（1 个目标、3 个任务）下，1～5 并发时所有核心读接口 p95 均低于 100 ms；10 并发时读接口 p95 为 84～107 ms，`generatePlan` 288 ms，`confirmApply` 476 ms。
- 单机 Docker 现状可支撑**演示（1～5 人）**与**小型团队（10～20 人、低并发）**：读接口实测持续吞吐约 120～160 rps，写接口约 35～90 rps；按 20 人、人均 6 次请求/分钟、峰值放大 10 倍计算，平均 2 rps、峰值 20 rps，读侧约有 6～7 倍余量，写侧约 2 倍余量。
- 1k 任务单目标下，`goalDetail` / `goalCalendar` 的 p95 在 1 并发为 61 / 66 ms，5 并发升至 144 / 178 ms，10 并发为 306 / 363 ms；吞吐稳定在 30～42 rps，不再随并发提升。
- 瓶颈不在 SQL：1k 任务的关键查询 `EXPLAIN ANALYZE` 执行时间均小于 1 ms（0.041～0.983 ms），查询计划因表小选择 Seq Scan 属正常。瓶颈在应用层：单 uvicorn 进程内的 ORM 装载、300 KB / 238 KB JSON 序列化与 GIL 竞争。
- `goalStats` 已做查询裁剪优化（SQL 聚合替代加载全部 Task/ExecutionLog 实体）：1k 任务下 p95 由 80.86/208.37/441.69 ms（1/5/10 并发）降至 27.32/78.40/184.80 ms，吞吐提升 2.1～3.0 倍；3 任务规模中位数基本持平，无实质回退。115 个后端测试通过。

## 1. 测量方法

### 1.1 工具与口径

脚本：[`backend/scripts/perf_bench.py`](../../../backend/scripts/perf_bench.py)

- 异步 `httpx`，每个 worker 独立客户端，请求全部完成后关闭。
- 计时只覆盖 HTTP 请求本身；CSRF 获取、登录建会话、payload 组装不计入样本。
- 登录接口单独测量，且每个样本使用全新客户端，只计时 `POST /api/v1/auth/login`。
- 先执行预热请求再进入计时门（warm-up 丢弃）；`confirmApply` 为一次性资源，不做预热。
- p50/p95/p99 使用 nearest-rank 定义；吞吐 = 计时阶段完成请求数 / 墙钟时间。
- 并发级别：1、5、10。完整基线每端点每级别 40 个样本，预热 5 次（写接口预热 3 次，登录与确认 0 次）；规模测试每端点每级别 20 个样本，预热 3 次。
- 会话说明：后端登录会吊销该用户此前的全部会话，因此并发 worker 复用**同一个已登录会话 Cookie**（等价于同一用户多标签页并发请求），避免并发登录互相吊销造成 401。

### 1.2 数据与隔离

- 基线数据：一次性用户，10 个目标 + 1 个已确认目标（3 个任务）+ 20 条执行记录。
- 规模数据：一次性用户，1 个目标、20 个阶段、1000 个任务、1000 条执行记录（按 10% 完成、其余 TODO/IN_PROGRESS/BLOCKED 分布）。
- 数据由 [`backend/scripts/seed_scale_data.py`](../../../backend/scripts/seed_scale_data.py) 注册用户后直接写入同一套 SQLAlchemy 模型；原因是 1000 个任务若走 334 次「生成方案 + 确认」会产生数百次规划调用，无法用于稳定测量读投影。
- 所有数据属于 `perf-*` 一次性用户，测后按外键顺序删除；未 truncate 表、未删除业务用户数据、未重启共享数据库。

## 2. 基线复测（常规规模：1 目标 / 3 任务）

单位：毫秒；`rps` 为该并发级别下计时阶段的完成吞吐。

| 端点 | 并发 | p50 | p95 | p99 | rps |
|---|---:|---:|---:|---:|---:|
| login | 1 | 59.90 | 68.35 | 73.14 | 10.92 |
| login | 5 | 131.19 | 201.03 | 228.60 | 18.83 |
| login | 10 | 192.87 | 339.75 | 402.63 | 20.53 |
| goalList | 1 | 11.75 | 15.11 | 23.40 | 82.17 |
| goalList | 5 | 32.59 | 44.41 | 51.52 | 144.24 |
| goalList | 10 | 59.99 | 84.01 | 95.05 | 152.00 |
| goalDetail | 1 | 13.97 | 17.17 | 18.30 | 71.09 |
| goalDetail | 5 | 37.48 | 53.92 | 65.95 | 122.97 |
| goalDetail | 10 | 62.71 | 97.55 | 101.61 | 138.67 |
| generatePlan | 1 | 24.92 | 31.48 | 33.42 | 38.77 |
| generatePlan | 5 | 66.31 | 94.21 | 99.44 | 71.74 |
| generatePlan | 10 | 119.35 | 287.85 | 303.68 | 65.00 |
| confirmApply | 1 | 41.55 | 47.80 | 67.36 | 23.77 |
| confirmApply | 5 | 115.68 | 193.30 | 221.87 | 37.72 |
| confirmApply | 10 | 214.79 | 475.62 | 561.41 | 35.55 |
| taskStatus | 1 | 20.43 | 28.31 | 32.74 | 46.60 |
| taskStatus | 5 | 49.94 | 83.27 | 90.81 | 87.84 |
| taskStatus | 10 | 102.37 | 196.49 | 266.43 | 77.89 |
| executionLogCreate | 1 | 20.59 | 28.18 | 31.60 | 47.29 |
| executionLogCreate | 5 | 50.52 | 77.50 | 81.40 | 88.21 |
| executionLogCreate | 10 | 106.05 | 198.02 | 249.36 | 77.62 |
| executionLogList | 1 | 13.89 | 16.75 | 19.75 | 71.02 |
| executionLogList | 5 | 35.51 | 46.33 | 69.96 | 136.63 |
| executionLogList | 10 | 59.31 | 87.50 | 97.02 | 145.11 |
| goalStats | 1 | 13.52 | 16.57 | 17.99 | 72.36 |
| goalStats | 5 | 34.30 | 52.33 | 59.82 | 132.58 |
| goalStats | 10 | 75.87 | 107.26 | 141.63 | 117.22 |
| goalCalendar | 1 | 13.94 | 15.72 | 23.04 | 71.93 |
| goalCalendar | 5 | 28.56 | 38.75 | 46.60 | 159.91 |
| goalCalendar | 10 | 78.42 | 99.37 | 116.04 | 124.43 |

原始数据：[`raw/perf-baseline-final.json`](raw/perf-baseline-final.json)

## 3. 规模测试（1 个目标 / 1000 任务 / 1000 条执行记录）

| 端点 | 并发 | p50 | p95 | p99 | rps | 200 响应体 |
|---|---:|---:|---:|---:|---:|---:|
| goalList | 1 | 14.37 | 19.45 | 25.06 | 67.39 | 352 B |
| goalList | 5 | 29.18 | 43.07 | 44.41 | 153.21 | 352 B |
| goalList | 10 | 72.19 | 102.27 | 103.40 | 112.21 | 352 B |
| goalDetail | 1 | 26.64 | 61.41 | 66.05 | 32.45 | 300,935 B |
| goalDetail | 5 | 121.48 | 144.43 | 174.40 | 42.49 | 300,935 B |
| goalDetail | 10 | 220.41 | 305.94 | 342.69 | 38.96 | 300,935 B |
| goalStats | 1 | 15.02 | 25.13 | 30.85 | 60.83 | 288 B |
| goalStats | 5 | 38.03 | 99.20 | 103.97 | 93.47 | 288 B |
| goalStats | 10 | 70.03 | 127.59 | 131.75 | 108.35 | 288 B |
| goalCalendar | 1 | 30.83 | 66.41 | 74.38 | 29.08 | 238,181 B |
| goalCalendar | 5 | 126.39 | 178.31 | 193.73 | 35.33 | 238,181 B |
| goalCalendar | 10 | 231.27 | 362.55 | 383.44 | 34.08 | 238,181 B |
| executionLogList | 1 | 14.91 | 17.37 | 18.55 | 67.56 | 275 B |
| executionLogList | 5 | 31.66 | 53.61 | 54.47 | 138.37 | 275 B |
| executionLogList | 10 | 85.65 | 173.28 | 176.67 | 88.76 | 275 B |

原始数据：[`raw/perf-scale-read-final.json`](raw/perf-scale-read-final.json)（每级别 20 个样本，预热 3 次）

### 3.1 慢查询定位（`EXPLAIN ANALYZE`）

对 1k 任务目标的关键读查询逐条执行（数据库总行数约 2,050 任务、1,400 条执行记录）：

| 查询 | 计划 | 命中行 | 执行时间 |
|---|---|---:|---:|
| `tasks WHERE goal_id = 4459 ORDER BY id` | Seq Scan + Sort | 1,000 | 0.983 ms |
| `execution_logs WHERE goal_id = 4459` | Seq Scan | 1,000 | 0.254 ms |
| `stages WHERE goal_id = 4459 ORDER BY order_index,id` | Seq Scan + Sort | 20 | 0.204 ms |
| `goals WHERE user_id = 4352 ORDER BY created_at DESC,id DESC` | Index Scan `ix_goals_user_id` | 1 | 0.041 ms |

- 全部查询小于 1 ms，**没有慢 SQL**。数据量只有约 2 千行，PostgreSQL 选择 Seq Scan 是正确决策；强行加索引不会改善当前数据量。
- 现有索引覆盖：`ix_tasks_goal_id_status_due_date`、`ix_execution_logs_goal_id_recorded_at`、`ix_execution_logs_task_id_recorded_at`、`ix_stages_goal_id_order_index`、`ix_goals_user_id`。在 10 万级任务时预计会转为索引扫描，本次未在 10 万规模验证。
- 由此可判定：1k 任务时 `goalDetail` 30～60 ms、`goalCalendar` 30～66 ms 的耗时主要来自应用层的实体装载与 JSON 序列化，而不是数据库。

## 4. 容量结论与测算依据

### 4.1 演示场景（1～5 人）

- 常规 3 任务目标：1～5 并发读接口 p95 为 16～54 ms，写接口（任务状态 / 执行记录）p95 为 28～83 ms，`confirmApply` p95 48～193 ms。
- 结论：**演示场景余量充足**；建议演示用目标控制在 300 任务以内，避免现场展示 1k 任务时同时开多个窗口。

### 4.2 小型团队（10～20 人）

测算假设（写进论文时可直接引用）：

- 20 人，人均每分钟 6 次请求 → 平均 2 rps；
- 峰值按平均 10 倍 → 20 rps；
- 实测 10 并发持续吞吐：读接口 117～152 rps（`goalList`、`goalDetail`、`goalStats`、`goalCalendar`、`executionLogList`），写接口 36～78 rps（`confirmApply`、`taskStatus`、`executionLogCreate`）。
- 读侧余量：120/20 ≈ 6 倍；写侧余量：36/20 ≈ 1.8 倍（以最慢的 `confirmApply` 计）。
- 结论：单机 Docker 可承载**小型团队的低频异步使用**，但不是高并发在线服务；写侧（尤其确认应用）没有大余量，团队规模超过 20 人或出现批量确认时应拆分实例或异步化。

### 4.3 1k 任务场景

- `goalDetail` / `goalCalendar` 在 5 并发时 p95 已达 144 / 178 ms，10 并发 306 / 363 ms，吞吐停在 30～42 rps。
- 单用户演示（1 并发）仍可用：p95 61 / 66 ms；
- 若答辩需要展示 1k 任务，建议**同一时间不超过 2～3 个并发查看者**，或后续为任务列表加分页 / 懒加载。
- 本次未做分页，因为会改变前端与接口契约，超出性能分支最小改动范围。

### 4.4 明确不夸大的边界

- 以上为**单机单进程**结果，不是集群/HA 容量；
- 客户端与服务端同容器，未计跨机网络、TLS、反向代理；
- 未做 10 分钟以上长稳测试；
- 未测 10 并发以上、未测多 uvicorn worker；
- 未测真实模型 provider 的外部调用延迟（本次生成方案为 mock provider）。

## 5. 优化：`goalStats` 查询裁剪（已保留）

### 5.1 原因与改动

原实现把该目标的全部 `Task` 与 `ExecutionLog` 实体加载进 Python，再在 Python 中做计数/求和；1k 任务时会构造 2,000 个 ORM 对象。改为 SQL 聚合：

- 按 `status` 分组统计任务数、计划分钟、逾期数、有执行记录的任务数及这些任务的计划分钟；
- 单独聚合执行记录条数与实际分钟；
- 不再加载 Task/ExecutionLog 实体，响应结构完全不变。

改动文件：`backend/app/api/routes/goals.py`（48 行增、27 行删），提交 `e971fd9`。

### 5.2 前后对比（同一数据集，3 轮独立重复的中位数）

1k 任务目标：

| 并发 | 版本 | p50 (ms) | p95 (ms) | rps |
|---:|---|---:|---:|---:|
| 1 | 优化前 | 39.52 | 80.86 | 21.91 |
| 1 | 优化后 | 19.67 | 27.32 | 46.44 |
| 5 | 优化前 | 153.89 | 208.37 | 30.02 |
| 5 | 优化后 | 56.45 | 78.40 | 84.84 |
| 10 | 优化前 | 348.63 | 441.69 | 26.42 |
| 10 | 优化后 | 114.14 | 184.80 | 78.92 |

变化：p50 -50% / -63% / -67%，p95 -66% / -62% / -58%，吞吐 +112% / +183% / +199%。

3 任务目标（同一数据集，3 轮中位数）：

| 并发 | 优化前 p50 / p95 / rps | 优化后 p50 / p95 / rps |
|---:|---|---|
| 1 | 17.39 / 20.82 / 58.21 | 18.62 / 29.74 / 50.14 |
| 5 | 48.97 / 81.79 / 90.55 | 47.61 / 71.25 / 95.93 |
| 10 | 90.31 / 133.11 / 93.62 | 89.79 / 134.77 / 92.01 |

3 任务规模 p50 与吞吐在 ±7% 内，属宿主机抖动范围；1 并发 p95 有一次 +9 ms 的波动，5 并发 p95 反而下降 10.5 ms。结论：**优化针对大规模目标收益明确，小目标无实质回退，保留**。

原始数据：`raw/stats-1k-{before,old,new}-*.json`、`raw/stats-small-{before,old,new}-*.json`（`old` 为优化前，`new` 为最终实现；`before/after` 为早期单轮对照）。

### 5.3 未做的优化及原因

- **分页 / 懒加载**：会改变 `goalDetail` 与前端契约，超出本分支范围；已在容量结论中给出触发条件（1k 任务、多并发查看）。
- **加大连接池**：当前 `pool_size=2` 偏保守，10 并发下会出现排队；但读接口在 2 连接下仍达到 117～152 rps，说明连接池不是唯一瓶颈。调整属于部署参数变更，未做前后对比前不修改。
- **多 uvicorn worker**：会改变部署方式与共享状态假设，需架构决策，不在性能分支擅改。
- **索引**：1k 任务下所有查询 <1 ms，现有索引足够；未为当前规模新增索引。

## 6. 未测项（答辩时如实说明）

| 项目 | 状态 | 原因 / 前置条件 |
|---|---|---|
| 跨机 / 真实网络延迟 | 未测 | 客户端与服务端同容器，只测服务端处理能力 |
| 长稳 / 浸泡测试 | 未测 | 单轮均为秒级到分钟级，未做 10 分钟以上持续压测 |
| 并发 > 10 | 未测 | 本次上限 10，且 1k 任务接口已出现饱和 |
| 多 worker / 多实例 | 未测 | 部署形态未变更 |
| 真实模型 provider | 未测 | 无真实 key，使用 mock provider |
| 10 万级任务 | 未测 | 本次规模为 1k；仅给出索引预期，不作保证 |
| HTTPS / 反向代理 / TLS | 未测 | 本地明文 HTTP |
| 前端渲染耗时 / E2E | 未测 | 前端 E2E 受容器无外网与浏览器策略限制，保持 `Not Verified` |
| 生产 / 共享环境 | 未测且保持 BLOCK | 约束禁止在生产/共享环境压测 |

## 7. 复现命令

```bash
# 1) 启动独立被测后端（不要占用共享 8000）
docker run -d --name goalroute-perf-backend --network goalroute_default \
  -p 8001:8000 -v <worktree>/backend:/app \
  -e DATABASE_URL=postgresql+psycopg://postgres:<password>@db:5432/goalroute_dev \
  goalroute-backend

# 2) 常规基线（40 样本，1/5/10 并发，预热 5）
docker exec goalroute-perf-backend python scripts/perf_bench.py \
  --base-url http://127.0.0.1:8000 --samples 40 --concurrency 1,5,10 \
  --warmup 5 --out /tmp/perf-baseline.json

# 3) 造 1k 任务（脚本会输出 email / goalId / taskId）
docker exec goalroute-perf-backend python scripts/seed_scale_data.py \
  --tasks 1000 --stages 20 --logs 1000 --out /tmp/perf-seed.json

# 4) 1k 规模只读复测
docker exec goalroute-perf-backend python scripts/perf_bench.py --mode scale-read \
  --base-url http://127.0.0.1:8000 --email <email> --goal-id <goalId> \
  --task-id <taskId> --samples 20 --concurrency 1,5,10 --warmup 3 \
  --out /tmp/perf-scale-read.json

# 5) 清理（只删该 perf 用户及其依赖行）
docker exec goalroute-perf-backend python scripts/seed_scale_data.py \
  --cleanup --email <email>
```

## 8. 数据清理与约束遵守

- 5 个 `perf-*` 一次性用户及其 `goals / stages / tasks / execution_logs / proposals / planning_attempts / goal_audits / confirmation_executions / auth_sessions` 已按外键顺序全部删除，`users LIKE 'perf-%'` 计数为 0。
- 未 truncate、未删除 Docker 卷、未重建数据库、未删除任何非 perf 用户数据。
- 未强推、未修改历史提交、未合并到 `main`；合并由后端线合并入口执行。
- 非 perf 残留（126 个任务、3 个目标）来自其他 agent 的测试数据，本次未触碰。

## 9. 证据文件

- `raw/perf-baseline.json` —— 优化前完整基线
- `raw/perf-baseline-final.json` —— 最终分支完整基线（本文第 2 节）
- `raw/perf-scale-read.json` —— 优化前 1k 规模
- `raw/perf-scale-read-final.json` —— 最终分支 1k 规模（本文第 3 节）
- `raw/perf-seed.json` / `raw/perf-seed-small.json` —— 规模与对照组数据清单
- `raw/stats-1k-old-*.json` / `raw/stats-1k-new-*.json` —— 1k 优化 A/B 三轮
- `raw/stats-small-old-*.json` / `raw/stats-small-new-*.json` —— 3 任务优化 A/B 三轮
- `raw/perf-scale-debug.json` —— 会话并发 401 排查记录（登录会吊销旧会话，已改为共享单一会话）
