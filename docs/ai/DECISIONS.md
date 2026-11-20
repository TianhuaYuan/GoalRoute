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

---


## 2. 2026-11-20

### D-2026-11-20-01 U 系列遗留与 I-03 五项拍板（用户批准）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-20 会话指令逐项拍板：「不在范围 / 补签 / 确认维持 / 关闭 / 不新造错误码」） |
| 执行签人 | 程序总负责人（登记入本文件、台账与状态页；本条只登记授权，不改产品代码与测试） |
| 范围① 角色与多租户 | **不在范围**：与 [`00-project-brief.md`](../00-project-brief.md) §2.2「当前课题只有个人用户角色，不设计团队协作流程」一致；完成计划 §1「权限与审计」行的「角色与多租户模型」缺口据此关闭，不再列为待办 |
| 范围② U-08「即将到期」阈值 | **补签**：确认 `DUE_SOON_DAYS` 默认 3 天（`D-2026-11-04-09`、`GR-T-060`、PR #55）为正式口径；状态 `PENDING_OWNER_DECISION` → `APPROVED`。不改实现、不新增配置项 |
| 范围③ U-09 过程记录保留 / 过期提案清理 | **确认维持** `D-2026-11-04-04`：不做物理清理、不删数据；过期仅表现为 `isStale=true` 与确认冲突；状态 → `APPROVED`（维持现状）。不新增清理任务或定时任务 |
| 范围④ U-10 目标状态 / 执行记录纠错范围 | **签关闭**：确认 PR #55 / `GR-T-061` 的「本人 / 24h 限窗 / 两字段 / 同事务审计」口径为最终；状态 → `CLOSED`。不扩大纠错字段与时限 |
| 范围⑤ I-03 来源漂移的公共错误表示 | **不新造公共错误码**：冻结契约错误码集合不变；来源漂移继续按既有「尝试失败、不产可确认 Proposal」行为，由既有错误码表达；不发起契约变更申请 |
| 依据 | 用户 2026-11-20 对上述五项逐项给出的明确结论；相关能力已落地并有测试（`GR-T-060`、`GR-T-061`、`test_requirement_gaps.py` 等） |
| 证据 | 本条决策记录；`TASK_LEDGER.md` §4 对应行状态更新；`PROJECT_STATUS.md` 注记十 |
| 边界 | 不改冻结契约语义、不新增公共错误码、不引入角色/多租户体系、不解除生产与共享 BLOCK；本条不改动产品代码与既有测试 |
| 可撤销条件 | 用户书面撤销或变更任一子项；撤销时新增一条记录并注明被撤销的本条 ID，不改写本条历史 |
| 生效日期 | 2026-11-20 |

---

### D-2026-11-20-02 本机独立集成审查重跑（程序总负责人执行）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-20 会话授权「你来替我决定即可」「非必要不询问我」，由程序总负责人推进计划内后端剩余项） |
| 执行签人 | 本机独立集成审查复核代理（只读核验；证据见 [`2026-11-20-integration-review`](../testing/evidence/2026-11-20-integration-review/README.md)） |
| 范围 | 按 `p1-closure-gaps.md` §5 门槛 4 在本机开发环境与设计基线内重跑独立集成审查；核验 A1–A5 证据、后端全量/专项测试、静态检查、迁移 head、契约集合、密钥扫描与文档一致性 |
| 结论 | **本机条件 READY**：全量 228 passed、专项 25 passed、`ruff`/`mypy` 0 错、单 head `0009_model_settings_audit`、本机 OpenAPI 35/42 精确匹配、secret scan 0 findings；复核提出的 4 项 Fail 已修正（A1 原始输出补齐、A5 数字订正、I-03 口径对齐、未 commit/push 表述更新） |
| 边界 | 不是外部验收；不等于 P1 对外关闭；不解除生产/共享/未知环境 BLOCK；闸 4 仍为「已签-条件关闭（替代证据）」，未做人工 UI 点检；人工 UI 点检、U-12 跨时区人工复核、`security-report.md` §7 残余、前端 `DUE_SOON_DAYS` 硬编码仍列为 Not Verified |
| 可撤销条件 | 用户书面撤销；或复核发现新的 Fail 且未补齐证据 |
| 生效日期 | 2026-11-20 |

---

## 3. 2026-11-16

### D-2026-11-16-01 Q1（周容量遵守）升级为服务端校验拒绝（用户批准）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-16 会话指令「全部继续」，批准执行 HANDOVER §10.4 与评测遗留中「Q1 升级为校验拒绝需用户批准」一项） |
| 执行签人 | 程序总负责人（合并入口） |
| 范围 | `backend/app/services/planning.py`：`evaluate_commands` 新增可选参数 `weekly_capacity`；传入时对**方案作用后的任务集**做周负载校验（周一为界，非 COMPLETED 且有 dueDate 的任务 `plannedMinutes` 求和，与 U-12/Q1 同口径）。调用方三处传入 `goal.weekly_available_minutes`：`providers.py` 模型直出路径、`_fallback_plan` 确定性回退路径、`confirm.py` 确认前重校验。违规报既有顶层码 `INVALID_PROPOSAL`（422，不新增公共错误码），消息含具体周起始日、分钟数与调整建议；生成阶段模型直出违规→回退确定性 planner，回退也违规（物理放不下）→ 生成失败（502 `MODEL_OUTPUT_INVALID`，消息带出真实原因与 violations）。 |
| 豁免规则 | 快照中**已超载的周**豁免至其当前负载：方案可以保持或降低既有超载（例如用户调低每周时间后重新规划），但不得加码。用户直接编辑任务不走本校验（与既有行为一致，本次不扩大范围）。 |
| 依据 | 评测集 v3 十轮分布结论：empty-goal 类「截止日期×目标体量」物理冲突场景提示词层修不掉（三版提示词均 7–9/10 败，`D-2026-11-13-09`）；`eval-set-v2.md` §9/§10 |
| 证据 | 本地全量 `pytest -q` → **224 passed**（219 + 新增 5：`test_evaluate_commands_enforces_weekly_capacity`、`test_generate_plan_falls_back_on_over_capacity_model_output`、`test_capacity_rejection.py` 3 条）；`ruff`/`mypy` 0 错；真实 provider 复测（10 例一次）：**10/10 过全部断言、1 次回退**——`empty-goal-with-deadline` 的真实模型 Q1 违规被拒绝并回退到确定性 planner（正是设计要拦的场景）、0 次硬拒绝；证据 [`eval-v3-after-q1-enforcement.json`](../testing/evidence/2026-11-16/capacity-rejection/eval-v3-after-q1-enforcement.json) |
| 行为变化 | ① `test_scale_315_tasks` 的目标改不设周容量（315×100 分钟物理上装不进 52×300，该用例本意是 stats/calendar 规模性能而非容量语义）；② 评测脚本把容量拒绝记为一等结局（`capacityRejected`）不再崩整轮，`structuralValidRate` 分母改为可交付行，新增 `capacityRejectionCount/Rate`；③ 生成失败的 502 消息由固定文案改为带出具体原因。**模型侧 Q1 违规此后表现为回退率而非质量观察**，历史十轮分布数据（2026-11-13）为 enforcement 前口径，引用时注明时点。 |
| 边界 | 不新增路由与公共错误码；不改 OpenAPI（`33/40` 不变）；不改任务直接编辑路径；生产/共享 BLOCK 不变；论文线引用 Q1 数字时需注明 enforcement 时点（本条生效后）。 |
| 可撤销条件 | 若产品决定允许超载方案进入待审（例如「先排满、由用户手动调整」），撤销本条并恢复仅观测口径；撤销时须同步评测脚本与论文表述。 |
| 生效日期 | 2026-11-16 |

### D-2026-11-16-02 冻结口径整批移动到 2026-11-16 实测值（用户批准）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-16 会话指令「一直做」「不要停」，承接既有约定「冻结数字再改需论文线与工程线一起动、经用户批准」） |
| 执行签人 | 程序总负责人 |
| 范围 | 论文线 `docs/thesis/` 5 件（`00-thesis-draft.md`、`04-evaluation.md`、`05-test-evidence-index.md`、`README.md`、docx）；工程线 13 件（`HANDOVER` §0/§6/§9/§10、`PROJECT_STATUS`、`TASK_LEDGER` 规则 8、`README.md`、`testing/README.md`、`testing/ACCEPTANCE_CHECKLIST.md`、`glossary.md`、`dev/docker.md`、`dev/release-and-rollback.md`、`design/production-readiness.md`、`ai/handover-kickoff.md`、demo 三件与 `testing/coverage-baseline.md`） |
| 口径变化 | 后端 `214 → 224 passed`（`26 → 28` 个测试文件）；覆盖率 `2836/169/94% → 3192/180/94%`；前端 `29 文件 177 用例 → 30 文件 195 用例`；对外契约 `30 路径 36 操作 → 33 路径 40 操作`（本机含 demo 为 `35/42`）；docx `40 页 22073 字 → 41 页 22103 字`（`19` 表 / `5` 图不变） |
| 依据 | 2026-11-16 实测：一次性容器 `python -m pytest -q` → `224 passed`；`--cov=app` → `3192 statements / 180 missed / 94%`；本机 `npm test` → `30 文件 / 195 用例`；`create_app().openapi()` → `35/42`（对外 `33/40`）；Word `ComputeStatistics` → `41 页 / 22103 字 / 19 表 / 5 图` |
| 证据 | [`coverage-baseline.md`](../testing/coverage-baseline.md) 「第五次复测」节；`HANDOVER` §9 当日快照行；`TASK_LEDGER` `GR-T-152` |
| 边界 | 带日期的历史时点记录保留原数字不改写（如 2026-11-14 的 214、2026-11-13 的 201）；闸门、验收标准与「生产/共享 BLOCK」不变；docx 只做数字替换与目录/页码域刷新，不改结构，替换前留存备份 |
| 生效日期 | 2026-11-16 |

---

## 4. 2026-11-15

### D-2026-11-15-01 「今天」口径统一：统计/日历与 dev planner 都按 `Asia/Shanghai` 取当天

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-15：「把今天修的时区口径问题记进 `docs/ai/DECISIONS.md`」；并要求写清根因、改法、影响面与可撤销条件） |
| 执行签人 | 程序总负责人（合并入口） |
| 范围 | `backend/app/services/planning.py`：dev planner 的「今天」由服务器本地 `date.today()` 改为 `datetime.now(USER_TIMEZONE).date()`（`USER_TIMEZONE = ZoneInfo("Asia/Shanghai")`），与 `app/api/routes/goals.py` 的统计/日历同源。随 PR [#213](https://github.com/TianhuaYuan/GoalRoute/pull/213) 合入 `main`（`0845ffe`）；不改冻结契约。 |
| 现象 | CI 的 backend job 在 2026-11-14T16:02Z 及之后连续两次失败：`test_scale_315_tasks_stats_and_calendar` 报 `overdueTasks=3`；同一提交在本机全绿。 |
| 根因 | 同一份任务被两种「今天」判定。`/stats`、`/calendar` 用 `datetime.now(ZoneInfo("Asia/Shanghai")).date()` 取用户时区的当天；dev planner 生成任务时用容器里的 `date.today()`（UTC）。UTC 16:00–24:00 这 8 小时内，上海已是次日而服务器仍是前一日：planner 按 UTC「今天」排出的当天任务，在统计口径下早于上海当天，于是被判逾期。 |
| 依据 | CI 时间 16:02Z = 上海 00:02（11-15）；stats 的 today 为 11-15，planner 的 today 为 11-14，首批 3 个「今天」任务被计为逾期，断言 `overdueTasks=3` 直接命中。 |
| 证据 | 修复后 PR #213 的 CI 双绿（backend 1m54s、frontend 59s）；本地在独立库 `goalroute_test`（`alembic upgrade head` 后）跑完整后端套件 **214 passed**。 |
| 影响面 | **任何在 UTC 16:00–24:00（上海 00:00–08:00）窗口内跑到 planner 相关断言的 PR 都会失败**，与改动内容无关；白天运行与本地时区环境不会复现。接手人若在该时段看到 `overdueTasks` 类红，先按本条核对「今天」口径，不要先怀疑业务逻辑。 |
| 边界 | 只统一 planner 的日期口径。不改 `goals.py` 既有 stats/calendar 逻辑；不改 `providers.py` 提示词里的 `date.today()`（其口径由 `test_planning_provider.py` 断言，扩大修改会改变 provider 测试口径）；不改公共错误码、冻结契约与测试断言。 |
| 可撤销条件 | 若「今天」改为由请求显式传入时区（所有接口统一 `timezone` 参数），或部署改用用户时区容器，本条的单点修正被更大的统一口径取代，可整体回退。若产品决定以 UTC 作为唯一业务时区，须同时改 stats/calendar 与测试断言，届时另立记录。 |
| 生效日期 | 2026-11-15 |

---

## 5. 2026-11-14

### D-2026-11-14-01 并发请求的连接池假超时：墙钟跳变叠加 2 连接上限，`max_overflow` 0 → 8

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-14：「批准合入 #192」；并要求把根因按本文件体例留档） |
| 执行签人 | 程序总负责人（合并入口） |
| 范围 | `backend/app/core/db.py`：`pool_size=2` 不变，`max_overflow=0` → `8`；PR [#192](https://github.com/TianhuaYuan/GoalRoute/pull/192) 已合入 `main`（`f5558ed`）。本条只登记取值与复核条件，不改冻结契约。 |
| 现象 | 本机全量 `pytest -q` 在负载下偶发 1 条失败：`test_concurrency_rounds` 的并发 PATCH 返回 500；单跑、紧接着复跑全量、以及 CI 均通过，收集数 201 不变。 |
| 根因 | 8 个并发请求每个按 `require_user` → `require_csrf` → handler 顺序取 3 次 session，`pool_size=2`、`max_overflow=0` 时必然排队。SQLAlchemy 2.0 的 `sqlalchemy.util.queue._time` 就是 `time.time`（非单调钟），连接池超时用墙钟计算 elapsed；容器 `CLOCK_REALTIME` 在负载下跳变时，几十毫秒的等待会被判成超过 `pool_timeout=3s`，抛 `TimeoutError` 后由全局异常处理变成 500。与规划超时属同一类坑：超时判断依赖墙钟而非单调钟（规划链路已用墙钟回退告警兜底，连接池侧没有）。 |
| 依据 | 失败日志：`QueuePool limit of size 2 overflow 0 reached, connection timed out, timeout 3.00`，抛在 `require_user` 取 session 处；同一条 500 的 `durationMs=32.4`（真实耗时 32ms），同轮还打印 `planning wall clock regressed by 2040 ms`。取值依据：8 个并发请求各占 1 条连接，`2 + 8 = 10` 即可不再排队；`pool_size=2` 保持既有单 worker 稳态，不增加常驻连接；PostgreSQL `max_connections=100`，10 条仍在安全范围。 |
| 证据 | 修复前：后端容器内加 10 个 CPU 燃尽进程，连跑 `test_concurrency_rounds.py`，25 次中第 7 次复现失败。修复后：同样 10 个燃尽进程连跑 25 次，均 3 passed（0 失败）；同负载全量 `pytest -q` → **201 passed**；无负载该文件连跑 20 次全过；3 个全量套件并发也全过。另用探针令 SQLAlchemy 两次读钟之间前进 10s，真实等待 0.1ms 即抛 `connection timed out, timeout 3.00`。 |
| 边界 | 不改测试断言（仍是 8 并发里恰好 1 个 200、其余 409 `SOURCE_VERSION_CONFLICT`）；不改 CI；不改公共错误码、冻结契约与状态机；不引入新依赖或配置键；不调整 `pool_timeout=3s`。 |
| 可撤销条件 | ① 若将来把 `pool_size` 提高到不小于预期并发（如 5 或 10），需重新核算 `pool_size + max_overflow` 是否仍要 8，并复跑「10 燃尽进程 × 25 次 + 全量 201」；② 若更换连接池实现（改用单调钟计算超时、或改 async 池、或前置 pgbouncer），本条「墙钟假超时」前提消失，可回退 `max_overflow=0` 后复测；③ 若生产 `max_connections` 预算收紧，先核算 10 条连接的占用上限再决定是否保留。 |
| 生效日期 | 2026-11-14 |

---

### D-2026-11-14-02 axe-core 作为测试期 devDependency 引入（不进入生产构建）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-14：「补那条决策，把口径对齐」） |
| 执行签人 | 程序总负责人（合并入口） |
| 范围 | `frontend/package.json` 的 `devDependencies` 新增 `axe-core@4.14.0`；扫描脚本 `docs/testing/evidence/2026-11-14/a11y/axe-scan.mjs`、`keyboard-scan.mjs` 随证据目录入库。`dependencies` 不变，生产构建配置与产物不含 axe。 |
| 现象 | 可访问性缺陷无法靠人工逐页判断：本轮十页 × 浅/深双主题实测扫出 268 条违例（深色 98、浅色 170），其中 `list/listitem` 嵌套、`label-content-name-mismatch`（`aria-label` 与可见文字不一致）、重复 landmark 等，此前 A11–A13 人工视觉验收未逐条识别。 |
| 决定 | 允许 `axe-core` 作为**测试期 devDependency** 引入，用于自动化可访问性扫描；不进入应用运行时依赖，不改变生产构建产物。 |
| 与旧决策的关系 | `D-2026-11-04-19`「不引入 axe 等新依赖」的适用边界收窄为「生产运行时依赖」，测试依赖不受该条约束；旧条目原文不改写。该条「可撤销条件：用户要求接入 axe-core」已由本条触发。 |
| 依据 | 扫出 268 条并清零（深色 98 → 0、浅色 170 → 0），`/goals/new`、`/settings/model` 补扫亦为 0；人工逐页判断无法覆盖该数量级的规则检查，工具不可替代。 |
| 证据 | `frontend/package.json` 的 `devDependencies` 含 `"axe-core": "4.14.0"`（`dependencies` 无该项）；`npm run build`（`tsc -b && vite build`）通过、`built in 15.99s`，产物 `dist/assets/*` 中 `axe-core` / `axecore` / `AxeBuilder` / `axe.min` 特征串 0 命中（仅 FullCalendar 的 `a11yText` 与 react-router 文案含 `a11y` 字样）；扫描结果见 `docs/testing/evidence/2026-11-14/a11y/README.md`。 |
| 边界 | axe 只覆盖机器可判定子集，不构成 WCAG AA 认证；读屏（NVDA/VoiceOver）仍未实测；扫描未接入 CI 门禁，按需手动复跑；不新增 `dependencies`、不改构建配置与产物体积基线。 |
| 可撤销条件 | 若引入 axe 导致 CI 时长或依赖体积不可接受，可降级为手动本地运行（`node axe-scan.mjs` 可复跑）并从 `devDependencies` 移除；撤销另立记录。 |
| 生效日期 | 2026-11-14 |

---

## 6. 2026-11-13

### D-2026-11-13-01 模型供应商定版：DeepSeek `deepseek-flash`（用户授权）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-13：「我用的是 https://api-docs.deepseek.com/zh-cn/ 模型 deepseek-flash，key 我去 env 填写」） |
| 执行签人 | 程序总负责人（合并入口） |
| 范围 | 按 ADR-0001 D3「原型期定版」把 `MODEL_PROVIDER=openai`、`MODEL_BASE_URL=https://api.deepseek.com`、`MODEL_NAME=deepseek-flash` 写入本机 `.env`；`MODEL_API_KEY` 由用户本人填写，任何 Agent 不读取、不转述、不提交该值。端点与模型标识以官方文档为准：base_url 不带 `/v1`，代码 `provider.base_url.rstrip('/') + '/chat/completions'` 与之匹配。 |
| 边界 | 不改 `providers.py` 的调用与回退逻辑；不改冻结契约、错误码与状态机；key 只存本机 `.env`（`.gitignore` 已覆盖），不入代码、文档、日志、提案摘要与截图；无 key 时仍回退确定性 planner；生产/共享环境 BLOCK 不变。 |
| 依据 | `docs/ai/MODEL_PROVIDER_SETUP.md` §2–§4；ADR-0001 D3 复核触发点；`backend/app/services/providers.py` L218–L224 |
| 证据 | 官方文档 base_url 与 model 取值（2026-11-13 读取 `https://api-docs.deepseek.com/zh-cn/`）；`docker compose up -d --force-recreate backend` 后 `/api/v1/ready` = `{"status":"ok"}`；真实生成与评测结果待 key 到位后另行记录，未跑前标 `Not Verified` |
| 生效日期 | 2026-11-13 |

---

### D-2026-11-13-02 真实 provider 可用性修复：提示词与 draft 契约对齐、intent 透传、trace 标签限长（用户授权范围调整）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-13：填好 key 后「继续」） |
| 执行签人 | 程序总负责人（合并入口） |
| 范围 | 在 `D-2026-11-13-01` 的「不改 `providers.py` 调用与回退逻辑」边界上做**收窄解除**，仅限四项：① 重写 `SYSTEM_PROMPT` 与 `build_user_prompt`，使其与 `StageDraft` / `TaskDraft` 逐字段一致，并把「今天」与请求 `intent` 送进 prompt；② `PlanProvider.plan` 增加带默认值的 `intent` 形参（向后兼容，不改变 HTTP 契约）；③ `planning_traces.provider` 落库前拆成「provider 名 + `detail.fallbackReason`」并硬限 32 字符；④ `evaluate_planner.py` 改用 `Settings.from_env()`，并让 JSON 提取容忍代码围栏与前后散文。 |
| 边界 | **不改**：回退到确定性 planner 的机制与触发条件；`provider=mock|deterministic|openai` 三个名字；提案 `summary` 的 `deterministic(fallback=...)` 文案；数据库结构（因此不加宽 `provider` 列，只在写入边界归一化）；公共错误码；冻结契约与闸门。key 仍只在本机 `.env`，本轮验证未读取、未回显、未落盘。 |
| 依据 | 实测：`deepseek-flash` 对 v1 提示词返回的 STAGE 带 `status`/`startDate`/`endDate`/`objective`、TASK 缺 `stageRef`，被 `extra="forbid"` 整份判废并 100% 回落；`ck_planning_traces_provider_length` 使复合标签写入抛 `CheckViolation`，且整批 commit 导致 trace 一条不落地；`evaluate_planner.py` 的 `Settings()` 恒为默认值，`.env` 配好了也只跑 mock |
| 证据 | `pytest -q` → **181 passed**（新增 16 条：`test_planning_provider.py` 11 条、`test_planning_trace_labels.py` 5 条）；真实链路 `POST /goals/{id}/planning-attempts` → `201`，`summary=Planner output via provider=openai.`，`diffs=14`，trace 六步 `provider="openai"`、`fallbackReason=null`；`evaluate_planner.py` 连跑两次均 `providerLabels=["openai"]`、3/3 用例达 `minCreateTasks`、`fallbackCount=0`（n=3，不足以下质量结论） |
| 可撤销条件 | 用户提出异议即整体回退本轮提交；回退后 `D-2026-11-13-01` 的原始边界自动恢复 |
| 生效日期 | 2026-11-13 |

---

### D-2026-11-13-03 按官方 JSON Output 约束收紧模型调用：显式 `max_tokens` + 空输出重试一次（用户提示）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-13：「deepseek 有专门的请求头严格限制输出格式的，你可以用来限制不合法的 json」） |
| 执行签人 | 程序总负责人（合并入口） |
| 范围 | 在 `providers.py` 的 `OpenAICompatibleProvider` 内：① 请求体显式带 `max_tokens=4096`；② 新增 `RetryableOutputError`，对「空 / 纯空格输出」「非法 JSON」「`finish_reason ∈ {length, insufficient_system_resource, aborted}`」重试一次（`OUTPUT_MAX_ATTEMPTS=2`）后再回退；③ 记录每次重试的 warning。 |
| 事实核对 | 官方 Chat Completions 参考（2026-11-13 读取 `https://api-docs.deepseek.com/api/create-chat-completion`）写明 `response_format.type` **只有 `text` 与 `json_object`**；`strict` 只存在于 `tools[].function.strict`（Beta）。因此**不能**用 OpenAI 式 `json_schema` 强约束，用户所指的「严格限制输出格式」在本端点等价于 JSON Output。官方 JSON Output 指南（`/zh-cn/guides/json_mode`）另有三条硬要求：提示词须含 `json` 字样与样例、须设 `max_tokens` 防截断、输出无法识别为 JSON 时 API 会把非 JSON 内容替换成空格且 `finish_reason` 仍为 `stop`（官方建议对空内容做重试兜底）。 |
| 边界 | 不改 `response_format` 形态（仍是 `json_object`，不引入 `json_schema`）；不改校验分层与回退目标；不改公共错误码；重试次数上限为 1 次，总耗时仍受 `PLANNING_DEADLINE_SECONDS=120` 约束；不新增依赖与配置键。 |
| 依据 | 修复前实测：约 9 次真实调用中出现 1 次 `provider output is not valid JSON` 回落，形态与官方描述的「非 JSON 内容被替换为空格、`finish_reason` 仍为 `stop`」一致 |
| 证据 | `pytest -q` → **188 passed**（新增 6 条：空输出重试成功、重试预算耗尽、三种 `finish_reason` 触发重试、请求体含 `response_format`/`max_tokens`/`json` 与样例）；`ruff`/`mypy` 0 错；真实评测 5 轮 × 3 用例 = **15 次调用，0 回落**，14/15 达到用例期望，平均 5.75 s（见 [`docs/testing/evidence/2026-11-13/real-provider/`](../testing/evidence/2026-11-13/real-provider/README.md)；n=15，不作为质量结论） |
| 可撤销条件 | 用户要求改回「不重试、直接回退」即撤销本条；`max_tokens` 取值可按用户指定调整 |
| 生效日期 | 2026-11-13 |

---

### D-2026-11-13-04 规划调用关闭 thinking、放宽输出预算；修复 UPDATE 命令从未可应用的既有缺陷

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-13：「持续进行和执行，不要停止」） |
| 执行签人 | 程序总负责人（合并入口） |
| 范围 | ① `providers.py`：`OUTPUT_MAX_TOKENS` 4096 → **16384**（`D-2026-11-13-03` 的取值修正）；新增 `reasoning_effort="none"`，即规划请求关闭 thinking；`finish_reason=length` 由「重试」改为**直接失败**（同预算重试不可能变好）。② `confirm.py`：`_apply_commands` 的 UPDATE 分支不再读不存在的 `command["before"]`，改从本次事务起始的 `capture_source` 快照取 before；`run_confirmation` 的兜底 `except Exception` 补 `logger.exception`。③ prompt v2 增补「UPDATE 至少改动一个字段 / 不改用 KEEP / 禁止原样重述」与「没把握就用 KEEP」。 |
| 事实依据 | 同一目标（3 阶段 / 13 任务）连续三次失败：`max_tokens=4096` 撞 `finish_reason=length`（66.5 s）；`reasoning_effort=high` 撞 `MODEL_TIMEOUT_SECONDS=30`，transport 重试放大到 122.6 s；模型用 no-op UPDATE 触发 `UPDATE must change at least one field`。第四次方案生成成功但确认返回无因 `503 CONFIRMATION_FAILED`，补日志后拿到 `KeyError: 'before'`——`proposal.commands` 只存 `normalize_commands` 的 6 个键，从不含 `before`；确定性 planner 只产 KEEP/CREATE，所以该分支从未被执行过。 |
| 边界 | 不改冻结契约、错误码语义、状态机、数据库结构；不改 JSON Output 形态（仍 `json_object`）；不引入新依赖与配置键；`reasoning_effort` 以模块常量暴露，可改回 `low`/`high` 复测；确认链的幂等与终态守卫行为不变。 |
| 证据 | `pytest -q` → **189 passed**（新增 `test_confirm_applies_update_commands`、`test_openai_provider_fails_fast_when_the_token_budget_is_exceeded`）；`ruff`/`mypy` 0 错；真实评测 5 轮 × 3 用例 15 次调用 **15/15 达标、0 回落、平均 2.77 s**（关 thinking 前为 14/15、5.75 s）；ADJUSTMENT 真实方案 22 条命令（18 条 UPDATE/TASK）确认 `APPLIED`、`sv-5 → sv-6`、19 个任务 ID 全部保留、同 Key 重放与换 Key 重试均被正确处置 |
| 可撤销条件 | 用户要求保留 thinking 或调整 `max_tokens` 取值即按新值复测并追加决策；UPDATE 修复属缺陷修复，回退会导致 UPDATE 命令不可应用 |
| 生效日期 | 2026-11-13 |

---

### D-2026-11-13-05 评测集扩充到 10 例；判定口径升级为三断言；`plannedMinutesSum` 口径修正

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-13 评审问答中选定「扩到 8–10 例」与「论文线 md + docx 一起刷新」） |
| 执行签人 | 程序总负责人（合并入口） |
| 范围 | ① `tests/evals/plan_cases.json` 3 → **10 例**（`version: 2`），新增：已完成任务冻结、受阻任务覆盖、小容量、模糊目标、长周期、12 任务大快照、父子链；**删除 `existing-plan-is-kept-once` 的 `minCreateTasks=3` 断言**——该断言是确定性 planner「总是补 3 任务」的行为残留，对既有计划场景不成立。② `scripts/evaluate_planner.py` 判定升级为三断言：`minCreateTasks` / `coversExistingTasks`（每个既有任务恰好一次 KEEP 或 UPDATE）/ `completedKept`（COMPLETED 任务不得以非 KEEP 出现）；行级新增 `plannedMinutesSum`，且**改从 diff 统计**（KEEP 命令 `after=None`，diff 才带全量字段）。③ 断言设计保证确定性回退天然全过，失败行只度量真实模型。 |
| 事实依据 | v1 只有 3 例、结构断言，`README.md` §7 自认「样本不足以支撑判断」；用户批准扩充。设计过程中初版数据被系统自身校验打回两次（三层父子链违反 `Task depth is limited to a task plus one subtask level.`；跨阶段父子违反 `A subtask must stay in the same stage as its parent task.`），反向确认了 `evaluate_commands` 的有效性，也暴露出这两条规则未写入 prompt v2 的隐性契约。 |
| 边界 | 不改 provider、确认链、数据库、错误码；容量遵守只记录不判定（尚无可靠断言口径）；阶段数不设断言（确定性回退只建 1 阶段，硬断言会把回退误判为失败）；`existing-plan-is-kept-once` 改为只断覆盖性后，不再要求任何新建。 |
| 证据 | `pytest -q` → **197 passed**（`test_evaluate_planner.py` 1 → 2 条，`test_deterministic_plan_satisfies_eval_contract` 参数化 3 → 10）；`ruff`/`mypy` 0 错；真实 provider 3 轮 × 10 例 = **30 次调用：30/30 结构合法、30/30 通过全部断言、0 回退、平均 2.80 s**；`crowded-existing-plan` 三轮 `plannedMinutesSum` 恒为 1380（= 既有 12 任务分钟总和），覆盖性获数值级证据。见 [`eval-set-v2.md`](../testing/evidence/2026-11-13/real-provider/eval-set-v2.md) 与 `eval-v2-run1..3.json` |
| 可撤销条件 | 用户要求增删用例或改断言口径，即以新 `version` 号追加并复跑；v1 数据保留作历史基线不删 |
| 生效日期 | 2026-11-13 |

---

### D-2026-11-13-06 冻结口径整体移动：后端 165→197、前端 20/129→24/149、覆盖率 91%→94%，论文 md 线同批同步

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-13 评审问答中选定「md + docx 一起刷新」） |
| 执行签人 | 程序总负责人（合并入口） |
| 范围 | 按 `HANDOVER` §6「论文线与工程线一起动」规则，把 2026-11-08 冻结口径整体移动到 2026-11-13 实测值：后端 `165 passed` → **`197 passed`**（容器实测）、前端 `20 文件 / 129 用例` → **`24 文件 / 149 用例`**（本机实测）、覆盖率 `2177/197/91%` → **`2806/167/94%`**、真实模型口径从「无 key 未评测」改为「已接入并实测，30 次调用结构与语义断言全过、零回退，样本量不足以判质量」。论文线同步 `docs/thesis/00-thesis-draft.md`（摘要、§4.1、§6.1、§6.4a 新增、§6.10、§7、§8、附录 A）、`03-generation-engine.md`、`04-evaluation.md`、`05-test-evidence-index.md`、`README.md`；工程线同步 `PROJECT_STATUS.md` §1/§8、`HANDOVER.md` §6/§9、`TASK_LEDGER.md` §1 规则 8。docx 已于同日外科手术式更新（非重排重写）：中英文摘要、本文工作、§6.2/§6.4 尾段、§6.9、表3-1、表6-7（原表6-6）、§7.3/§7.4、附注逐处改写，插入 §6.5 真实模型评测（含表6-3），原 6.5–6.11 顺移为 6.6–6.12、表6-3..6-6 顺移为 6-4..6-7；Word 实测 **`37 页 / 19 表 / 5 图`**，目录域已刷新。 |
| 事实依据 | `HANDOVER` §6 明文「已冻结数字不许随手改……再改需论文线与工程线一起动」；`04-evaluation.md` 开头「当前没有真实大模型 provider 的 key」在 2026-11-13 已成事实错误。用户在评审问答中批准整体移动。 |
| 边界 | `30 路径 / 36 操作` 与 Alembic `0007` 不变；带日期的历史时点记录保留原数字不改写；docx 在重生成完成前仍按 2026-11-04 版本标注；生产/共享环境 BLOCK 不变；真实模型数字的新口径继续受 `D-2026-11-13-05` 的结论边界约束（不作质量结论）。 |
| 证据 | `pytest -q` → **197 passed**（`2806 / 167 / 94%`）；前端 `npm test` → **24 files / 149 passed**；真实评测 v2 30/30（`eval-set-v2.md`）；本次 PR 的论文与治理文档 diff |
| 可撤销条件 | 下一次数字整体移动同样需用户显式批准；单侧改写任一冻结数字即为违规 |
| 生效日期 | 2026-11-13 |

---

### D-2026-11-13-07 质量口径 v1 定义并落地；提示词 v2 → v2.1；后端计数 197 → 200

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-13 晚：「补入。定义」——批准把评测集 v2 暴露的隐性规则补进提示词、并定义模型质量口径） |
| 执行签人 | 程序总负责人（合并入口） |
| 范围 | ① **质量口径 v1**（三指标 + 三可选断言，`scripts/evaluate_planner.py::_quality_metrics`）：Q1 容量遵守——按 U-12 同口径计算每个日历周（周一为界）非 COMPLETED 且当周到期任务的 `plannedMinutes` 之和 ≤ `weeklyAvailableMinutes`，无截止日期任务不计负载、单列 `unscheduledTasks`；Q2 单任务粒度——CREATE 任务的 `plannedMinutes` ≤ 一周容量；Q3 依赖顺序——子任务 `dueDate` ≥ 父任务。三项均**由 diff 统计**（KEEP 命令 `after=None`，命令视图会让保留任务从负载中消失，与 `plannedMinutesSum` 是同一个坑第二次踩中）；违规只计为质量观察，不判方案无效（区分「无效」与「不好」）。② **提示词 v2 → v2.1**：`parentTaskRef` 追加「子任务 dueDate 不得早于父任务」；新增规则 7（周容量摊排）与规则 8（单任务不超过一周容量）。订正：深度 ≤2 与子任务同阶段两条在 v2 的 `parentTaskRef` 键描述里**已写明**，`eval-set-v2.md` §2 初稿「未写入提示词」的表述有误。③ 断言启用：tight / long-horizon 启用 Q1+Q2，parent-child / crowded 启用 Q3；确定性回退天然满足全部质量断言。④ 冻结口径随本批再移一格：后端 `197 → 200 passed`（+3：提示词质量规则契约 1、harness 质量记录 1、`_quality_metrics` 单元 1）、覆盖率 `167 → 168 missed`（仍 94%）；与 `D-2026-11-13-06` 同属用户当日批准的论文线+工程线联动，一并生效。 |
| 事实依据 | v2 实测中 `fuzzy-goal`（无截止、120 分钟/周）产出 900–960 分钟不封顶——模型不知道容量是约束；「质量」此前没有任何可判定口径。v2.1 实测 3 轮 × 10 例：30/30 过全部断言；29/30 由模型直接产出、run3 出现关 thinking 后**第一次真实回退**（crowded 上 1 条 no-op UPDATE → `INVALID_PROPOSAL`），确定性兜底后该用例仍通过——回退目标「主链路不断」首次被真实触发验证；`fuzzy-goal` 的 maxRatio 降至 0.83–1.0（模型自行按周摊开），规则起效的直接证据；非断言用例 `empty-goal-with-deadline` maxRatio 最高 1.5，容量遵守记录为「设计用例内满足」，不是普遍能力。 |
| 边界 | Q1/Q2/Q3 不进 `evaluate_commands`（校验层继续只管「无效」，质量留给 harness 观察）；质量断言只对设计用例启用，其余用例只记录；样本仍 30 次调用，质量结论需 ≥10 轮分布；不引入新依赖与配置。 |
| 证据 | `pytest -q` → **200 passed**；`ruff`/`mypy` 0 错；覆盖率 `2806 / 168 / 94%`；v2.1 三轮报告 `eval-v2.1-run1..3.json`；回退日志 `docker compose logs backend`（`UPDATE must change at least one field`）；[`eval-set-v2.md`](../testing/evidence/2026-11-13/real-provider/eval-set-v2.md) §8；[`planner-v2.md`](prompts/planner-v2.md) |
| 可撤销条件 | 质量口径要改定义（如跨周任务分摊、粒度阈值）即以新版本号追加并复跑；提示词回退到 v2 需同步删掉质量断言，否则断言会系统性失败 |
| 生效日期 | 2026-11-13 |

---

### D-2026-11-13-08 质量断言扩展到全部用例（评测集 v3）；兜底 planner 容量感知；≥10 轮分布与确定性对照

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-13 深夜：遗留待办经列出后指示「继续做」——含 HANDOVER §10.4「把质量口径 v1 的断言扩展到全部评测用例并跑至少 10 轮给出分布，再与确定性 planner 做质量对比」） |
| 执行签人 | 程序总负责人（合并入口） |
| 范围 | ① **评测集 v2 → v3**：Q1/Q2/Q3 在全部 10 例启用（v2.1 只在 4 例断言）。② **`design_plan` 容量感知**：断言全量后，确定性兜底在 `parent-child-chain` 上按构造违反 Q1（W50 既有负载 300 = 容量，比例落点再塞 100）；新增落周先查周头寸、满周先后向（截止为界）再向前（今天为界）扫描的放置逻辑，恢复「兜底按构造满足全部断言」的 harness 不变量。③ **10 轮分布**（cases v3 × prompt v2.1，`eval-v3-run1..10.json`）与 **确定性对照**（`eval-deterministic.json`，同 10 例同断言，本地计算）。④ 新增日期无关单测 `test_dev_planner_moves_new_tasks_out_of_a_saturated_week`；后端 `200 → 201 passed`、覆盖率 `2806/168 → 2836/169`（仍 94%）——冻结口径随本批整体移动（论文线+工程线一起动）。 |
| 事实依据 | v2.1 的 3 轮样本无法回答「容量遵守是不是普遍能力」；10 轮给出分域答案：其余 9 例 90/90 全过、tight 7/10、empty-goal-with-deadline 1/10；Q2/Q3 三版共 300 次调用零违规；12 次 Q1 失败全部是「把超额分钟塞进截止周」。确定性对照：10/10 全过但方案千篇一律（crowded 快照下 creates=0，不新增任何任务）——结构正确性上限、内容质量下限，与真实模型是「主链路+兜底」分工而非竞争。 |
| 边界 | Q1/Q2/Q3 仍不进校验层（违规不判方案无效；把 Q1 升级为校验拒绝会改变方案可用性语义，需用户另行批准）；兜底放置在「所有周都放不下」时保持原位（已记录的局限，评测集不可达）；分布数据仅 `deepseek-flash` / `temperature=0.2` / `reasoning_effort=none` 单一配置，不外推其他模型。 |
| 证据 | `pytest -q` → **201 passed**、`ruff`/`mypy` 0 错、覆盖率 `2836 / 169 / 94%`；[`eval-set-v2.md`](../testing/evidence/2026-11-13/real-provider/eval-set-v2.md) §9（分布与对照全表）；`eval-v3-run1..10.json`、`eval-deterministic.json` |
| 可撤销条件 | 评测集改用例或改断言需同步检查兜底不变量（兜底必须按构造满足全部断言，否则失败行度量的是 harness 不是模型）；回退 `design_plan` 改动会使 `parent-child-chain` 的 mock 基线测试变红 |
| 生效日期 | 2026-11-13 |

---

### D-2026-11-13-09 提示词 v2.1 → v2.3：周预算流程（v2.2）+ 预算字段禁令（v2.3），采用 v2.3

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-13 深夜「继续做」——D-08 的 10 轮分布暴露的提示词缺口按既有「发现→修→复测」惯例处理） |
| 执行签人 | 程序总负责人（合并入口） |
| 范围 | 规则 7 改写。**v2.2**：v2.1 的「放不下就缩或挪」在「没有更晚的周可挪」时失效（模型用加任务代替缩分钟），改为显式周预算流程（按周一为界切周、逐周装任务、装满跳周）+「截止临近宁可缩分钟/减任务也绝不超载」。**v2.3**：v2.2 的「预算」字样诱发模型往 `after` 塞 `weeklyBudget` 类额外键（10 轮 6 次整份回退），追加「预算只是思考过程，绝不能在 after 字段之外添加额外字段」。每次迭代各 10 轮真实复测后**采用 v2.3**。 |
| 事实依据 | 三版各 100 次调用的对照（[`eval-set-v2.md`](../testing/evidence/2026-11-13/real-provider/eval-set-v2.md) §10）：v2.1 失败 12/100、回退 1/100；v2.2 失败 7/100、**回退 6/100**（`Extra inputs are not permitted`）；v2.3 失败 **9/100**、回退 **1/100**。tight-weekly-capacity 由 3 败 → v2.2/v2.3 均 **0 败**（max 1.67 → 1.00），修复归因于周预算流程；empty-goal-with-deadline 三版均 7–9/10 败（max 1.60），为「截止日期 × 目标体量」物理冲突场景的**提示词层修不掉的行为局限**，如实记录。 |
| 边界 | 不改校验层、不改用例数据、不改请求参数（`max_tokens`/`reasoning_effort`/`temperature` 不动）；`empty-goal` 例的失败不是回归（v2.1 基线同样 9/10 败），但不因此从评测集移除——它是已知局限的量化载体；单测断言同步补 v2.2/v2.3 两句（不加新测试，计数仍 201）。 |
| 证据 | 三批报告 `eval-v3-run1..10.json`（v2.1）/ `eval-v2.2-run1..10.json` / `eval-v2.3-run1..10.json`；回退日志 `docker compose logs backend`；[`eval-set-v2.md`](../testing/evidence/2026-11-13/real-provider/eval-set-v2.md) §10 对照表；[`planner-v2.md`](prompts/planner-v2.md) v2.3 版本注 |
| 可撤销条件 | 回退到 v2.1 需接受 tight 例 3/10 败的回归；后续若把 Q1 升级为校验拒绝（需用户批准），规则 7 的措辞需再评估 |
| 生效日期 | 2026-11-13 |

---

## 7. 2026-11-08

### D-2026-11-08-01 任务标题行内编辑（用户授权）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-08：「给 `PATCH /tasks/{taskId}` 的字段白名单加 `title`，让前端能做行内改标题」） |
| 执行签人 | 程序总负责人（合并入口） |
| 范围 | 在现有 `PATCH /api/v1/tasks/{taskId}` 字段白名单加入 `title`：去首尾空白后非空、1–200 字符（与目标/阶段写接口一致）；沿用 `sourceVersion` 乐观锁、`goal_audits` 与 `goals.revision+1`；跨账号仍 404。 |
| 边界 | 不新增路由、不改状态转换矩阵、不新增错误码（纯空白/显式 `null` 走 `422 INVALID_VALUE`，超长 `422`）；不改前端代码；生产/共享 BLOCK 不变。 |
| 依据 | `docs/design/04-task-and-execution-log-writes.md` §8.1/§8.2；`backend/tests/api/test_tasks_execution.py` |
| 证据 | 本决策随附提交：`docker compose exec -T backend python -m pytest -q` 全量通过（条数见提交说明） |
| 生效日期 | 2026-11-08 |

### D-2026-11-08-02 规划超时改用进程内单调护栏（用户裁定方案 A）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-08：「裁定 `P-2026-11-08-01`：**采用方案 A**，另加一行回退日志」） |
| 执行签人 | 程序总负责人（合并入口） |
| 范围 | ① `create_attempt` 进入生成前记 `time.monotonic()`，生成返回后若单调耗时 ≥ `planning_deadline_seconds`，不再写 `PENDING_REVIEW`，改走既有 `_converge` → `504 GENERATION_TIMED_OUT`；② `_converge` 新增仅关键字参数 `deadline_passed`（默认 `False`），跨进程收敛仍只用持久化的 `deadline_at`；③ 检测到 `now < attempts.started_at` 时记一条 WARNING，内容含 `startedAt`、`now` 与回退毫秒数。 |
| 边界 | 不改超时阈值；不改状态机与错误码；不改 OpenAPI；不新增指标；取消、租约接管、生成失败等 `PENDING_REVIEW` 之外的路径行为不变；生产/共享 BLOCK 不变。 |
| 依据 | `backend/app/api/routes/planning.py`（`_converge`、`create_attempt`）；`backend/tests/api/test_error_inventory.py`（`test_generation_timeout_returns_504_when_wall_clock_regresses`） |
| 证据 | 复现：连跑该文件 10 次，第 2 次失败，`startedAt=2026-11-08T06:33:48.100409Z`、`finishedAt=2026-11-08T06:33:48.096326Z`，而同一请求 `durationMs=1348.3`（墙钟回退约 1.33 s，越过 1 s deadline 仍返回 201）。反向验证：临时把 `monotonic_overrun` 固定为 `False`，新用例返回 201 并失败；恢复后返回 504。全量连跑 3 轮均为 `165 passed`。 |
| 生效日期 | 2026-11-08 |
| 可撤销条件 | 若后续统一改造时钟源（全链路单调 + 持久化相对时长），以新决策覆盖本条目 |

## 8. 2026-11-04

### D-2026-11-04-46 R12 最小会话接口（用户授权）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04：「R12 按最小可用做，别做大」「创建会话、列表、详情含消息、追加消息」「智能体回复本轮只做确定性桩」） |
| 执行签人 | 程序总负责人（合并入口） |
| 范围 | ① 新增 `POST/GET /api/v1/agent-sessions` 与 `GET /api/v1/agent-sessions/{id}`、`POST /api/v1/agent-sessions/{id}/messages`；② `sequence_no` 由服务端在会话行锁内自增，客户端不得指定；③ 追加消息要求 `Idempotency-Key`，同键重放、同键异体 409；④ 跨账号一律 404；⑤ 新增 `0007_agent_message_idempotency`（仅两列 + 部分唯一索引，可回滚）。 |
| 边界 | 不做流式对话、不做会话关闭端点、不接新模型调用路径；`ASSISTANT`/`TOOL` 消息由调用方以确定性文本写入；生产/共享 BLOCK 不变。 |
| 依据 | `docs/design/11-agent-sessions-api.md`；`docs/design/02-data-dictionary.md` §14；`backend/tests/api/test_agent_sessions.py` |
| 证据 | 本决策随附提交：`pytest tests/api/test_agent_sessions.py -q` → 6 passed；`alembic upgrade head` → `0007_agent_message_idempotency` |
| 生效日期 | 2026-11-04 |

### D-2026-11-04-45 基础设施做减法：单 worker、无 worker 档、无对象存储（用户授权）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04：「个人项目、企业级生产实践即可，不必追求完全生产级」「2 worker 的指标精确性问题：直接改回单 worker」「worker 队列消费者：不做」「Garage S3：不做」「基础设施到此为止，不要再往上加组件」） |
| 执行签人 | 程序总负责人（合并入口） |
| 范围 | ① `backend` 固定单进程启动，进程内指标与缓存即准确，不再引入 `prometheus_client` 多进程模式；② 从 `docker-compose.yml` 删除 `worker` 与 `storage`（Garage）两档及对应镜像/卷，文档同步删除并写清替换点；③ Redis 保留为可选档（`cache`），只用于限流计数与轻缓存，**关闭时行为不变**；④ 不再新增中间件（多机、异地、队列）。 |
| 边界 | 单机形态；不承诺高可用；生产/共享 BLOCK 不变；删除只针对「从未接入应用」的空壳，不动任何业务表与数据。 |
| 依据 | `docker-compose.yml`（默认 profile 仅 `db`/`backend`/`frontend-app`）；`docs/dev/docker.md` §0「替换点」；`docs/architecture.md` 能力矩阵中「生成异步化」「对象存储」「Redis」三行 |
| 证据 | 本决策随附提交：`docker compose config --services` 输出默认 3 个服务；Redis 档仍可单独启用 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 若以后确需异步消费者或对象存储，先补队列协议/租约/失败重试的决策记录，再从 core 拆出独立进程，不得先建空壳容器 |

### D-2026-11-04-44 生产标准优先，不因外部条件阻塞（用户授权）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04：「按生产标准开发，不要阻塞」「不等外部条件，先在本机按生产标准做出来」「停止把未验证当交付」） |
| 执行签人 | 程序总负责人（合并入口） |
| 范围 | 解除此前「缺目标环境就不动生产」的自我限制。① 缺 key/域名/学校模板的项改为「配置就绪即可启用」，接入路径、错误处理、超时、重试、评测脚本必须做全；② 单机生产级在本机落地即验收（nginx TLS、2 worker + 连接池、`/metrics` 与日志落盘、5xx 告警、每日备份 7 份 + 恢复演练、脚本化发布回滚）；③ 能在本机验证的一律验证，确实只能外部验证的实现到位并标 `Not Verified` + 给验证脚本。 |
| 边界 | 仅承诺本机单机形态，**不承诺高可用**；生产与共享环境的 BLOCK 不因本条解除；不删业务数据、不强推、不改写历史。 |
| 依据 | `docs/ai/GOVERNANCE.md` §「生产标准与验证口径」；`docs/dev/operations.md` 换证书与回滚步骤 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 若用户另行裁定回到「环境具备才开工」，以新决策覆盖并同步 `GOVERNANCE.md` |

### D-2026-11-04-43 迁移编号唯一归属与 ADR 所有权

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04：「迁移编号冲突（0005 撞号）必须指定唯一归属，否则下轮会真的撞车」；「ADR-0012 所有权同步」） |
| 执行签人 | 程序总负责人（合并入口） |
| 范围 | **`0005_planning_trace` 归属后端 R5**（已随 #105 合入 `main`，`a2d0d5a`）；**`0006_agent_sessions` 归属数据模型线**，`down_revision = 0005_planning_trace`，随 #110 合入；其余任何线不得再占用 `0005`/`0006`，新迁移从 `0007` 起。`docs/decisions/**`（含 ADR-0012「基础设施与可观测性」）归**架构线**维护，合并入口复核；`docs/ai/DECISIONS.md` 只登记授权，不复制 ADR 论证。 |
| 依据 | [`MULTI_AGENT_ORG.md`](MULTI_AGENT_ORG.md) §7 X-01/X-02；数据线实测 `0006` 依赖 `0005` 的三趟迁移验证 |
| 明确不做 | 不重排已合入 `main` 的迁移编号（`0001`–`0005` 不动）；不 force push、不改历史；不代解他线冲突 |
| 证据 | `backend/alembic/versions/0005_planning_trace.py`（main）；`0006_agent_sessions.py`（#110）；台账 `GR-T-098`、`GR-T-101` |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 若某线确需在 `0006` 之前合入，必须先改挂 `0005_planning_trace` 并同步全链路 revision，另开决策记录 |

### D-2026-11-04-42 设计文档 05 编号撞号处置（05 → 10）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 治理线并入事项：「13 条所有权冲突…必须指定唯一归属」） |
| 执行签人 | 程序总负责人（合并入口） |
| 范围 | `docs/design/05-planning-trace.md` 改名 `docs/design/10-planning-trace.md`；`05-visual-direction-and-tokens.md` 保留设计线编号。同步更新 `DECISIONS.md`、`TASK_LEDGER.md`、`MULTI_AGENT_ORG.md`、`AGENT_WORKLOG.md` 引用；历史条目保留原文并追加改名说明。 |
| 依据 | `MULTI_AGENT_ORG.md` §7 X-01；`docs/design/` 现有编号序列 |
| 明确不做 | 不改 `0005` 迁移编号；不改其他设计文档编号；不删历史记录 |
| 证据 | `docs/design/10-planning-trace.md`；4 处引用已更新 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 若后续统一重排设计文档编号，以新决策覆盖 |

### D-2026-11-04-41 R5 规划轨迹（用户授权，功能不许删减）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04：「不许删减任何功能，R1–R12 全部要做」「R5 规划轨迹：记录 agent 规划过程（步骤、输入摘要、耗时、使用的 provider、失败回退原因），提供只读查询接口」） |
| 执行签人 | 程序总负责人（合并入口） |
| 范围 | 新增只追加表 `planning_traces` 与迁移 `0005_planning_trace`；在 `POST /goals/{goalId}/planning-attempts` 内记录 `SNAPSHOT / PROVIDER_SELECT / PROVIDER_PLAN / VALIDATE_COMMANDS / EVALUATE_DIFFS / PERSIST_PROPOSAL` 六步的耗时、provider 标签、计数摘要与回退原因；新增只读接口 `GET /goals/{goalId}/planning-attempts/{attemptId}/trace`。 |
| 依据 | `docs/design/10-planning-trace.md`（原 `05-planning-trace.md`，2026-11-04 改名以避开 #101 已占用的 `05-visual-direction-and-tokens.md`）；错误码与权限沿用既有（404 `RESOURCE_NOT_FOUND`）；轨迹写入失败不阻断已成功的生成（可观测性非业务前置）。 |
| 明确不做 | 不记录系统提示词、模型原始输出或思维链；不做轨迹编辑/删除/导出；不新增公共错误码；不改确认事务与幂等主链路。 |
| 证据 | `backend/alembic/versions/0005_planning_trace.py`；`backend/app/api/routes/planning.py`；`backend/tests/test_planning_provider.py`、`backend/tests/api/test_planning_proposals.py`；隔离库 `alembic upgrade head` + `120 passed`（2026-11-04） |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 若 R12 的 `agent_sessions` 迁移先合入，按线性历史把本迁移顺延并同步 revision；轨迹字段变更需新决策覆盖 |

### D-2026-11-04-40 开源复用审计与首批采纳（用户授权）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04：「凡是高星、成熟的开源项目都可以借鉴采用，关键是记录到文档里」；「用好了 GitHub = 用好开源项目、不重复造轮子，要落到实际代码」） |
| 执行签人 | 程序总负责人（合并入口） |
| 范围 | 新增 `docs/ai/oss-reuse-audit.md`，逐项登记后端/前端候选库（星数、许可证、最近推送、替换位置、结论）；首批采纳 `tenacity`（Apache-2.0）用于外部模型请求的 3 次退避重试。前端条目（TanStack Query / zod / axe-core 等）标为「前端 agent 负责」，由主开发线合并。 |
| 依据 | 用户放宽口径：采纳门槛为「高星 + 维护活跃 + 许可证清晰」，不以迁移风险否决；不破坏 antd 6、禁 `@ant-design/pro-components`、错误信封、迁移可逆、Docker 内运行。 |
| 明确不做 | 不改错误信封/幂等/锁/CSRF 主链路（审计表 §5 记录原因）；不升破坏性大版本；不引入自带 UI 体系或要求换框架的库；不在本轮改 compose 文件（基础设施线负责）。 |
| 证据 | `backend/app/services/providers.py`（`_post_chat` 重试）、`backend/tests/test_planning_provider.py`（3 条重试用例）、容器内 `113 passed`、`ruff`/`mypy` 通过 |
| 生效日期 | 2026-11-04 |

### D-2026-11-04-36 任务字段编辑（R3，用户代决）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 批次指令第 1 项：扩展 `PATCH /tasks/{taskId}`，支持 `dueDate`、`priority`、`plannedMinutes`、`completionCriteria`） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | 在既有状态写入路径上扩展字段级部分更新；`status` 改为可选；沿用 `sourceVersion` 乐观锁、同事务 `goals.revision+1`、`goal_audits`、既有错误码；前端任务页增加编辑弹窗（antd 6 原生组件）。 |
| 依据 | `docs/design/04-task-and-execution-log-writes.md` 新增 §8（字段、可空性、约束、审计快照）；`DEC-01` 状态矩阵不变；`D-2026-11-03-13` 路径与响应形状不变。 |
| 明确不做 | 不新增写路径、不新增错误码、不改状态转换矩阵；不支持编辑 `title`/`stageId`/`goalId`；不删除任务；不解除生产/共享 BLOCK。 |
| 证据 | `backend/app/api/routes/tasks.py`、`backend/app/schemas/tasks.py`、`backend/tests/api/test_tasks_execution.py`（字段持久化 + 审计 + 409/422 负例） |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 若后续裁定任务字段集合或错误码变化，以新决策覆盖本条目并在台账登记 |

### D-2026-11-04-35 文档数字回填与接口计数更正

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 批次指令第 4 项：数字回填论文与交付清单，缺口表进 `docs/ai/`） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | 以实测值更新 `docs/thesis/00-thesis-draft.md`、`docs/thesis/README.md`、`docs/demo/delivery-checklist.md`、`docs/testing/coverage-baseline.md`、`docs/testing/evidence/2026-11-03-gates/README.md`（新增 §26）、`docs/PROJECT_STATUS.md`、`docs/ai/TASK_LEDGER.md`、`docs/ai/GRADUATION_COMPLETION_PLAN.md`：后端 `109 passed`、前端 `9 files / 52 passed`、PR #81–#84。 |
| 依据 | 容器内 `pytest -q` -> `109 passed, 1 warning in 31.52s`；宿主 `npm test` -> `Test Files 9 passed (9) / Tests 52 passed (52)`；重启 backend 后 `/openapi.json` 实测 **26 paths / 31 operations**。 |
| 更正 | `api-skeleton.md` §14 此前记「24 路径 / 31 操作」与实际不符：现补 `PATCH /goals/{goalId}` 行并改为 26/31；同时把 `README.md`、`thesis/README.md`、证据包复现命令的路径计数同步为 26。旧记录不删除，按本条目说明更正。 |
| 明确不做 | 不重测覆盖率（仍标 `2177 / 197 / 91%`）；不改代码、不改闸门；不把页面级用例写成人工 UI 点检；不解除生产/共享 BLOCK。 |
| 证据 | `docs/ai/requirements-gap-audit.md`（R1–R12 四态表）；证据包 §26；PR 记录 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 若后续重跑覆盖率或路由集合变化，以新实测值覆盖本条目数字并在台账登记 |

### D-2026-11-04-34 前端页面级测试补齐

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 批次指令第 3 项：主要页面组件加 Vitest + Testing Library 用例，渲染、空态、错误态、交互回调） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | 新增页面级用例：`TasksPage`（提醒/降级/空态/状态回调）、`GoalDetailPage`（字段与审计/编辑回调/审计失败/不存在）、`GoalsPage`（列表/筛选/空筛选/导航/错误）、`ExecutionPage`（空任务/记录与更正回调/taskId 警示）、`LoginPage`（演示入口/离开）、`PlanningPage`（空起点生成回调/待审横幅/目标不存在）。全部通过现有 `npm test` 与 CI frontend job，不新增依赖。 |
| 依据 | `npm test` -> 9 files / 52 passed；`npx tsc -b && npx vite build` 通过；CI 首轮 `frontend` 因页面用例超出默认 5s 超时失败，`vitest.config.ts` 设 `testTimeout: 20000`（只放宽超时，不改断言）后 `backend` / `frontend` 双 job 通过（PR #84，`2a00562`）。 |
| 明确不做 | 不引入 `@testing-library/jest-dom`/`user-event` 等新依赖；不写只跑 mock adapter 的占位用例；不改变页面业务行为。 |
| 证据 | `frontend/src/pages/*.test.tsx`；PR 记录 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 页面重构导致用例只测实现细节时，重写为可观察行为断言；若 CI 环境缺少 jsdom 能力，按实际运行环境调整 |

### D-2026-11-04-33 R11 目标变更历史只读展示

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 批次指令：实现 ALLOW 核心缺口） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | 目标详情页新增「变更历史」只读表，消费既有 `GET /api/v1/goals/{goalId}/audits`：时间、对象类型、操作、before/after 字段差异、关联 proposal/confirmation；append-only，不提供删除或改写；mock 模式明确说明不持久化审计。 |
| 依据 | `frontend/src/pages/GoalDetailPage.test.tsx` 3 条用例通过（字段与历史渲染、审计失败降级、目标不存在）；全套 `npm test` 40 passed；`tsc -b && vite build` 通过。 |
| 明确不做 | 不新增审计写接口；不展示工具调用轨迹（R5 缺口）；不补方案/拒绝历史界面（仍列待办）；不改审计保留期限（U-09 未批）。 |
| 证据 | `docs/ai/requirements-gap-audit.md` R11 行；`frontend/src/pages/GoalDetailPage.tsx`；PR 记录 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 审计 DTO 字段变更或 U-09 保留期限裁定后，按新契约调整展示；若要求审计可编辑，需另立决策 |

### D-2026-11-04-32 R9 任务页到期与受阻提醒（只读展示）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 批次指令：实现 ALLOW 核心缺口） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | 任务列表新增「提醒」列与页面内汇总：已逾期、即将到期（沿用 U-08 的 3 天与日历投影 `dueSoonDays`）、受阻；数据只读自 `GET /goals/{goalId}/calendar`，不在前端另算阈值；日历读取失败时显示「提醒读取失败」并保留任务表，不补造标记；不做后台主动推送。 |
| 依据 | `frontend/src/pages/TasksPage.test.tsx` 4 条用例通过（提醒渲染与汇总、日历失败降级、空态、状态回调）；全套 `npm test` 37 passed；`tsc -b && vite build` 通过。 |
| 明确不做 | 不做浏览器通知/邮件/后台推送；不新增服务端提醒接口；不改任务写路径与冻结契约。 |
| 证据 | `docs/ai/requirements-gap-audit.md` R9 行；`frontend/src/pages/TasksPage.tsx`；PR 记录 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | U-08 阈值被重新裁定或日历投影字段变更时，同步改本展示；出现跨时区口径争议时回到日历投影单一口径 |

### D-2026-11-04-31 R2 目标编辑（`PATCH /goals/{goalId}`）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 指令「从表里挑 ALLOW 范围内、且属于核心价值（学习目标→计划→确认→执行→反馈闭环）的缺口，按依赖顺序逐个实现，每个缺口一个 PR」） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | 新增用户自有目标的局部更新接口 `PATCH /api/v1/goals/{goalId}`：可改 `title`/`description`/`category`/`priority`/`dueDate`/`weeklyAvailableMinutes`/`completionCriteria`；`sourceVersion` 乐观锁（`sv-<revision>`），冲突 `409 SOURCE_VERSION_CONFLICT`；成功同事务写 `GOAL`/`UPDATE` 审计并递增 revision；前端目标详情页增加「编辑目标」弹窗，mock/api 两种数据源都走同一 `updateGoal` 接口。未提交字段保持不变；`title`/`priority` 不允许显式置空；空更新或值与库内一致时 `422 INVALID_REQUEST`。 |
| 依据 | 后端新增 5 条用例（持久化与审计、`sv-1` 重放冲突、空/无变化/置空拒绝、跨账号 404、列表隔离）在 `test_auth_goals.py` 全部通过；`ruff`/`mypy` 与全量 pytest 结果见本 PR 证据；前端 `tsc -b && vite build` 通过。 |
| 明确不做 | 不下移目标筛选到服务端；不开放任务期限/优先级/预计投入/完成条件写路径（仍受 `D-2026-11-03-13` 限制）；不解除生产/共享 BLOCK；不改冻结 Contract 语义。 |
| 证据 | `docs/ai/requirements-gap-audit.md` R2 行；`backend/tests/api/test_auth_goals.py`；PR 记录 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 若目标字段进入冻结 API 契约或需要共享环境，先申请契约变更再继续；出现字段语义争议时按 `docs/requirements.md` R2 原文回退本接口 |

### D-2026-11-04-30 前端单测、后端静态门槛与并发第二轮

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 指令「前端单元测试落地…接进 CI 的 frontend job；后端质量门槛…只修真实问题，不改业务语义；再压一轮并发…有数字就写」） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | ① 前端引入 Vitest + jsdom + Testing Library（仅 `devDependencies`），3 个文件 / 33 条用例，覆盖 adapter 映射、错误信封、CSRF/幂等键、store 生成/重算/确认/拒绝、统计/日历降级；CI frontend job 增加 `npm test`。② 后端 dev 依赖加 `ruff`/`mypy` 并写入 `pyproject.toml`，CI backend job 在迁移前运行；修复 2 个未使用导入与 36 个类型错误（仅 `cast` 与一处 `assert`，不改业务语义）。③ `test_concurrency.py` 新增跨目标并发、过期租约接管、连续确认失败回滚 3 条。 |
| 依据 | 前端：`Test Files 3 passed / Tests 33 passed / Duration 5.14s`；`npm run build` 通过（2212 模块）。后端：`ruff` 2→0、`mypy` 36→0（42 个文件）；全量 `105 passed, 1 warning in 27.58s`。并发：该文件连续 3 轮 `8 passed`（`2.90 / 2.83 / 2.68s`）；跨目标每目标 1 次 200 + 3 次 409；过期租约收敛为 `FAILED_ROLLED_BACK`/`CONFIRMATION_INTERRUPTED`，新键随后 `APPLIED`；连续 3 次失败后目标仍 `sv-1`/0 任务，第 4 次成功且审计 = `appliedEntities`。 |
| 明确不做 | 不引入 Playwright/浏览器端到端；不改生产/共享 BLOCK；不引入格式化大改（`ruff` 不强制 E501）；不改业务语义或接口契约；不做多实例并发。 |
| 证据 | 证据包 §23（静态门槛）、§24（并发第二轮）、§25（前端单测）；`docs/thesis/00-thesis-draft.md` §6.1/§6.8/§6.9/§6.11；`docs/demo/delivery-checklist.md` 验收矩阵 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 前端测试框架或 CI 结构变更时重审；如需行宽统一格式化另行决策 |

### D-2026-11-04-29 浏览器端到端标 `Not Verified`，不用截图或局部步骤替代

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 指令「若可在容器内装 Playwright（Chromium 需能下载）就跑真实登录+主链路，否则如实标 `Not Verified`，不要用截图冒充」） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | 只记录本轮前端端到端状态；不在容器内绕过网络限制，不在宿主以间接方式绕过共享库写入策略，不把截图或部分步骤写成通过。 |
| 依据 | 容器内：`host.docker.internal` 不可解析、直连 `registry.npmjs.org` 为 `EAI_AGAIN`、宿主网关 `172.18.0.1:7180` 为 `ENETUNREACH`，无法安装 Playwright 或下载 Chromium。宿主：`npm ping` 经 `127.0.0.1:7180` 得到 `PONG 633ms`，`playwright@1.47.2` 安装成功；`cli.js install chromium` 下载不完整（仅 `chrome.dll 252333289` bytes，缺 `chrome.exe`）；系统 Chrome `156.0.8078.80` 可启动（`LAUNCH_OK`）。一次更早尝试完成「注册并登录 → 新建目标」并到达目标详情（`/goals/2591`、`stats sv-1`）后，在生成方案步骤失败；完整链路重跑时对共享开发库的写入被运行环境策略拒绝。 |
| 明确不做 | 不装额外浏览器依赖到仓库；不改 `.env` 以放行写入；不提交截图作为通过证据；不把“页面可达 200”当作端到端通过。 |
| 清理 | 尝试账号 `id=2765` 与目标 `2591` 按序删除，复查 `e2e.*` 用户为 `0`；删除未提交的三张截图；停止并删除占用 5173 的旧 mock 容器，`frontend-dev` 停止后恢复原状态。 |
| 证据 | 证据包 §22；`docs/thesis/00-thesis-draft.md` §6.9–§6.10；`docs/demo/delivery-checklist.md` 验收矩阵与不承诺项 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 容器获得外网可下载 Chromium，或用户明确授权在隔离库/本机开发库执行完整写入链路并允许清理时，重跑后新增记录，不改写本条 |

### D-2026-11-04-28 并发写入：修复锁后未刷新 revision 导致的“双成功”

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 指令「并发压测：同一目标并发任务状态写入、同一 proposal 并发 confirm、并发创建目标，记录是否出现版本冲突误判、死锁或重复应用；发现问题就修」） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | 新增 `backend/tests/api/test_concurrency.py` 5 条（真实 API + 真实 PostgreSQL，`ThreadPoolExecutor`）：① 8 线程对同一任务写 `IN_PROGRESS`（同一 `sv-1`）；② 9 线程写同一目标的 3 个任务（同一 `sv-1`）；③ 6 线程对同一 proposal 用不同幂等键 confirm；④ 8 线程用同一幂等键 confirm；⑤ 10 线程并发创建目标。修复 `backend/app/api/routes/tasks.py::_lock_goal`：锁查询加 `.execution_options(populate_existing=True)`。 |
| 依据 | 修复前：① 出现 **2 个 200**（`sv-2`、`sv-3` 各一次），即同一 `sv-1` 被两次接受，属丢失更新。根因是 `_owned_task` 已把 `Goal` 放进 SQLAlchemy identity map，随后 `SELECT ... FOR UPDATE` 返回同一实例但不刷新属性，锁等待结束后 `goal.revision` 仍是旧值。修复后：① `1×200 + 7×409 SOURCE_VERSION_CONFLICT`、目标 `sv-3`；② `1×200 + 8×409`、`sv-3`；③ `1×200 + 1×409 CONFIRMATION_IN_PROGRESS + 4×409 PROPOSAL_ALREADY_APPLIED`，任务数仍为 3；④ `1×200 APPLIED + 6×200 replayed + 1×202 RESULT_PENDING_CHECK`，任务数仍为 3；⑤ `10×201`，10 个不同 `goalId`，列表可查回 10 条。全程无 5xx、无死锁超时。 |
| 明确不做 | 不改 confirm 的 advisory lock/lease 设计；不改幂等键格式（必须为 UUID）；不引入压测框架；不做多进程/多实例压测；不调整数据库隔离级别 |
| 证据 | 证据包 §21；`backend/tests/api/test_concurrency.py` 可复跑 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 任务状态写入改为单语句条件更新或更换 ORM 会话策略时重审 |

### D-2026-11-04-27 规模验证：315 任务只测真实响应，不做猜测性优化

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 指令「规模：单目标 300+ 任务下 stats/calendar 的响应与正确性；只报实测，不猜」） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | 在 `backend/tests/api/test_boundary_cases.py` 增加 1 条 315 任务用例：105 次「生成方案 + 确认」→ 315 任务；核对 `totalTasks`/`completionRate`/状态计数/`plannedMinutes`/`overdueTasks`/事件数/未排期数/周合计；对 `stats` 与 `calendar` 各连续采样 5 次并输出 min/median/max。 |
| 依据 | 容器内实测 `1 passed`；`scale315 tasks=315 statsMs[min/med/max]=8.94/9.70/15.93 calendarMs[min/med/max]=10.31/10.84/16.85`；全量 `97 passed, 1 warning in 26.31s`。对照 3 任务基线与 63 任务结果均无数量级差异。 |
| 明确不做 | 未改应用代码、索引或查询；不把本机 315 任务延迟当生产容量；不引入压测工具或依赖；未测前端渲染 |
| 证据 | 证据包 §20；`backend/tests/api/test_boundary_cases.py` 可复跑 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 统计/日历实现或数据规模假设变化时重测并另立记录 |

### D-2026-11-04-26 硬日历边界：DST、闰日与跨年只按日历日期归属

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 指令「硬边界：DST 翻转日（America/New_York 春季 3 月与秋季 11 月各一天）、闰年 2 月 29 日、跨年（12 月 31 日 → 1 月 1 日）下日历与'本周负载'的归属是否正确；有错就修，写出真实数值」） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | 新增 `backend/tests/api/test_hard_boundaries.py` 4 条，全部经真实路由 + 真实 PostgreSQL；到期日通过 `PUT /proposals/{id}` 改写后再 `confirm`，不直接写库。覆盖：① 春季 DST（2026-03-07/08/09，`America/New_York`）；② 秋季 DST（2026-11-01/02/06，含 `dueSoon` 截止日）；③ 闰日（2028-02-28/29/03-01，并验证 COMPLETED 任务从周负载剔除但仍在事件列表）；④ 跨年（2026-12-31、2027-01-01、2027-01-04）。 |
| 依据 | 容器内实测：4 条用例 → `4 passed`；全量 → `96 passed, 1 warning in 17.00s`。真实值：春季周 `2026-03-02..03-08`（150 分钟，0.5）与 `03-09..03-15`（120，0.4）；秋季周 `2026-10-26..11-01`（60，0.2）与 `11-02..11-08`（210，0.7）；闰日周 `2028-02-28..03-05`（270，0.9，完成后 180，0.6）；跨年周 `2026-12-28..2027-01-03`（150，0.5）与 `2027-01-04..01-10`（120，0.4）。纽约 `today=2026-11-03`，上海 `today=2026-11-04`（同一 UTC 时刻）。`dueSoon` 截止是当日纽约 `today + dueSoonDays` 的实测（`2026-11-06`），不是永久固定日期。 |
| 明确不做 | 未发现周归属/闰日/跨年错误，故不改应用代码；不引入前端日历库；不把 `dueSoon` 的“按目标时区计算今天”改写为 UTC；不覆盖南半球 DST 或非整点偏移时区 |
| 证据 | `backend/tests/api/test_hard_boundaries.py`；证据包 §19 用例表与真实数值 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 日历语义（周起始、负载口径、时区解析）变更时重写用例并另立记录 |

### D-2026-11-04-25 论文与交付同步：只补真实数字，保留 mock 与未验证标注

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 指令「论文与交付同步：把上面的真实数字补进 `docs/thesis/00-thesis-draft.md` 与交付清单，保留 mock 标注与未验证清单」） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | ① 论文：§5.3 增加备份/恢复脚本与发布回滚文档；§6.1 更新为 `92 passed` / `2177 statements / 198 missed / 91%`；§6.5 保留早期演练并追加脚本化实测（`67691` bytes、`124` 归档项、`tables=11`、`0004_execution_log_idempotency`、三条拒绝路径退出码 1）；新增 §6.6 性能基线（方法、样本量、8 端点 p50/p95 表）与 §6.7 边界用例（5 类）；原 §6.6/§6.7 顺延为 §6.8/§6.9；§6.9 增补「数百任务/闰年/DST」「定时/跨机备份」「生产发布回滚」三条未验证；附录 A 证据范围改 §1–§18 并加发布回滚与性能脚本入口。② 交付清单：测试数 92；备份/发布/性能/边界四行证据；覆盖率 198；交付检查 `92 passed`；不承诺项增性能口径；接手边界增脚本约束。③ `coverage-baseline.md` 追加本轮复测。 |
| 依据 | 证据包 §16/§17/§18 与容器内 `pytest -q --cov` 实测；规划器 §6.4 的 mock 标注与 3 用例/1.0/0.09ms/0.18ms 保持不动 |
| 明确不做 | 不修改历史数字（`115112` bytes 演练、`2177/199/91%` 旧复测、`2212` modules/`19.55s` 构建）；不把 mock 写成真实效果；不把本机性能当生产容量；不新增代码或依赖 |
| 证据 | `docs/thesis/00-thesis-draft.md` §5.3/§6.1/§6.5/§6.6/§6.7/§6.9/附录 A；`delivery-checklist.md` §1/§3/§5/§6/§7；`coverage-baseline.md` 新条目 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 后续测得新基线或环境口径变化时追加新条目，不回改旧数字 |

### D-2026-11-04-24 边界用例：只测既有行为，不造新能力

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 指令「边界用例：跨周排期、超长目标周期、跨时区日历、空目标、极多任务下的统计与日历降级行为；只用真实接口」） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | 新增 `backend/tests/api/test_boundary_cases.py` 5 条，全部经 FastAPI 真实路由 + 真实 PostgreSQL，夹具按序自清理。覆盖：① 跨周排期（`dueDate=今天+28`、300 分钟/周，3 任务跨周，周一/周日边界、周容量、负载率、合计守恒）；② 超长周期（`+3650` 天，任务日期升序且不越过截止）；③ 跨时区日历（`Pacific/Kiritimati`、`Pacific/Pago_Pago` 的 `today` 对齐 `ZoneInfo`，事件一致，非法时区 422 `INVALID_TIMEZONE`）；④ 空目标（统计全 0、`completionRate`/`plannedActualDifference` 为 `null`、日历与详情为空）；⑤ 63 任务（21 次确认，统计/日历完整一致，耗时护栏 < 1s）。同步 README/交付清单/`release-and-rollback.md` 的测试期望为 `92 passed`。 |
| 依据 | 容器内实测：`test_boundary_cases.py` → `5 passed`；全量 → `92 passed, 1 warning in 16.62s`；63 任务时 `stats 11.57ms`、`calendar 16.91ms`（3 任务 p95 基线 `10.94`/`8.50ms`）；非法时区返回 `error.code=INVALID_REQUEST` / `violations[0].code=INVALID_TIMEZONE` |
| 明确不做 | 不改应用代码/索引/依赖；不造“跨年闰年”或 DST 翻转日专项用例（仅记录未验证）；不把 63 任务护栏当生产 SLO；不扩大 OpenAPI 路径面 |
| 证据 | 证据包 §18 用例表与真实结果；`backend/tests/api/test_boundary_cases.py` 可复跑 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 日历/统计语义变更或新增时间维度参数时，重写对应用例并另立记录 |

### D-2026-11-04-23 性能基线：先测量、不凭感觉优化

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 指令「性能基线：对关键端点（登录、创建目标、生成方案、确认、任务状态、执行记录、stats、calendar）测本机真实延迟与最慢项，写进证据包；发现明显 N+1 或全表扫描就修，并写清测量方法与样本量」） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | ① `backend/scripts/measure_latency.py`：串行 `httpx` 实打真实 API/真实 PostgreSQL，`perf_counter` 计时，样本 8–20，p50/p90/p95 最近秩；② 结果写入证据包 §17；③ 读路径查询形态核对（`stats`/`calendar`/`goals/{id}` 固定 2–4 条按 `goal_id`/`user_id` 过滤的查询，索引齐全，无按行循环查询）。 |
| 依据 | 本机实测：login p95 `73.18ms`（Argon2 口令校验主导）、confirm p95 `35.15ms`、generatePlan p95 `20.07ms`、execution log p95 `18.87ms`、task status p95 `17.87ms`、createGoal p95 `10.56ms`、stats p95 `10.94ms`、calendar p95 `8.50ms`；未发现 N+1/全表扫描 |
| 明确不做 | 本轮不改查询与索引（无可证实的慢点）；不做并发压测、P99、长时间漂移、前端端到端时延；不把本机数字外推为生产容量；大任务量放大行为留给边界用例批次 |
| 证据 | 证据包 §17（方法、样本量、完整分位表、清理记录）；`backend/scripts/measure_latency.py` 可复跑 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 数据量级变化或出现可复现的慢请求时重新测量并另立记录 |

### D-2026-11-04-22 运维化：备份/恢复脚本化与本机发布回滚流程

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 指令「运维化：把一次性演练变成脚本——`scripts/` 下备份与恢复（带安全检查、不覆盖现有库、失败即退出），发布与回滚流程写成 `docs/dev/release-and-rollback.md`（本机 Docker 口径，不承诺生产）」） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | ① `scripts/backup.ps1`：daemon/容器/healthy 前置检查；容器内 `pg_dump -Fc` + `pg_restore --list` 校验 + `docker cp` + 字节数比对 + SHA-256；目标文件已存在即失败。② `scripts/restore.ps1`：只恢复到新建临时库；拒绝 `goalroute_dev`、拒绝已存在库、库名白名单正则；`pg_restore --exit-on-error`；校验 `public` 表数 ≥ 10 与 `alembic_version`；默认删库，失败保留现场。③ `docs/dev/release-and-rollback.md`：发布前检查、发布步骤、代码/迁移/数据回滚、脚本契约与未验证清单。④ `.gitignore` 加 `backups/`；`docs/dev/docker.md` §10 指针。 |
| 依据 | 用户本轮第一批「运维化」；均为本机真实执行：备份 `67691` bytes / 归档 124 项 / SHA-256；恢复 `tables=11`、`alembicVersion=0004_execution_log_idempotency`、临时库已删、`liveDatabaseTouched=false`；拒绝开发库、缺失文件、已存在库三条路径均退出码 1；容器内 `pytest -q` → `87 passed` |
| 明确不做 | 不做定时/增量备份、异地存放、保留策略；不提供覆盖开发库的恢复开关；不做跨机恢复验证；不承诺生产 RPO/RTO、零停机或灰度；不新增应用代码与依赖 |
| 证据 | 两个脚本、`docs/dev/release-and-rollback.md` §3/§5/§6 的实测输出；证据包 §16 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 备份目标或目录约定变更、改用外部备份工具；撤销另立记录 |

### D-2026-11-04-21 交付收尾：README 校准 + 30 分钟接手验证

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 指令「交付收尾：最终 README + 交付清单 + 「新主 Agent 30 分钟接手验证」步骤，确保照文档能跑起来」） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | ① `README.md`：测试期望 `82 → 87`；补审计路由行；接口说明改指 `api-skeleton.md` §14（错误码总表）；`INTERNAL_ERROR` 去掉「待契约评审对齐」；复现证据补契约/安全/接手验证/论文草稿；「当前状态」补契约测试与负向用例。② `docs/demo/delivery-checklist.md`：交付物表补契约测试与安全证据、测试数改 `87`、论文行指向完整草稿；新增 §7「新主 Agent 30 分钟接手验证」（5 个 5 分钟段、命令与通过标准、四条边界）。 |
| 依据 | 用户本轮第五批「交付收尾」；所有命令与期望值均在本机实际执行过（`87 passed`、契约 `2 passed`、安全 `3 passed`、`24` 路径、`APPLIED`） |
| 明确不做 | 不复述未发生的验证；不承诺生产部署；不改代码逻辑与接口；不新增依赖 |
| 证据 | 本 PR 的 `README.md` 与 `delivery-checklist.md` §7；证据包 §15 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 移交流程或验收矩阵调整；撤销另立记录 |

### D-2026-11-04-20 论文完整草稿（真实证据、mock 显式标注）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 指令「论文正文：在 docs/thesis/ 按通用工程论文结构写完整草稿（背景、相关工作、系统设计、关键机制、实现、评测、局限），数字全部引用已有真实证据，mock 结果必须标注为 mock，不得虚构真实模型效果」） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | 新增 [`docs/thesis/00-thesis-draft.md`](../thesis/00-thesis-draft.md)：摘要/关键词、1 绪论、2 相关工作、3 系统设计（架构/数据模型/接口）、4 关键机制（结构化方案、确认事务、任务状态与执行记录、反馈投影、安全与可观测性）、5 实现、6 评测与验证、7 局限与未来工作、8 结论、附录 A 证据索引。同步更新 `docs/thesis/README.md` 素材清单与事实表（全量测试改 `87 passed`、补契约/安全/依赖扫描行、CI 改 PR #65 运行 `41699668741`）。 |
| 依据 | 用户本轮第四批「论文正文」；数字来源：容器内 `pytest -q --cov=app`（`87 passed`、`2177/199/91%`）、OpenAPI `24/31`、`npm run build`（`2212 modules / 19.55s`）、`planner-eval`（mock：3 用例 / 合法率 1.0 / 回退 0 / 均值 0.09ms / 最大 0.18ms）、备份恢复 11 表一致、`npm audit`/`pip-audit` 输出 |
| 明确不做 | 不编造真实模型质量、延迟、消融或用户研究数据；不把自动化浏览器探针写成人工可用性结论；不按未确定的学校模板排版；不改动 01–06 分册内容（仅 README 状态同步） |
| 证据 | 文件本身 + 附录 A；`docs/testing/evidence/2026-11-03-gates/README.md` §14 记录成稿与核对方式 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 学校模板/字数要求到位后需重排或改写；撤销另立记录 |

### D-2026-11-04-19 前端无障碍与失败重试（antd 6，不引入 pro-components）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 指令「前端质量：antd 6 无障碍与键盘可用性、错误态/空态文案、加载失败重试；不吃 @ant-design/pro-components」） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | ① `AppShell`：新增「跳到主要内容」skip link（仅在聚焦时可见）、`<nav aria-label="主导航">` 与移动端 `<nav aria-label="移动端导航">`、内容区改为 `role="main"` + `id="main-content"` + `tabIndex={-1}` + `aria-busy={loading}`；全局加载失败 `Alert`（`role="alert"`）带「重试」按钮，直接调用 store `refresh`。② `CalendarPage`：读取失败改为「日历读取失败」+ 失败文案 + 「重试」按钮（`reloadKey` 触发重新拉取）；读取中/失败/成功的说明文案分开。③ `DashboardPage`：图表容器 `role="img"` + 汇总 `aria-label`（状态与计数），无任务时补 `Empty` 空态文案。④ 确认 `package.json` 无 `@ant-design/pro-components`（未引入、未新增）。 |
| 依据 | 用户本轮第三批「前端质量」；现有页面只有 `Spin` 与英文默认空态，store 已暴露 `error`/`refresh` 但未呈现；图表对读屏不可见 |
| 明确不做 | 不引入 axe-core / 浏览器自动化依赖与测试框架（前端仍无 jest/vitest）；不改 UI 信息架构、配色与业务文案；不做人工视觉走查（留 `Not Verified`）；移动端抽屉保持 antd 默认焦点管理 |
| 证据 | `npm run build`（`tsc -b && vite build`）通过，`2212 modules transformed`，`built in 19.55s`；`grep '@ant-design/pro-components'` 无命中；生产/共享仍 BLOCK |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 用户要求接入 axe-core 或前端测试框架；或改回无 skip link 的结构；撤销另立记录 |

### D-2026-11-04-18 安全负向用例 + 依赖扫描（只报告，不改依赖版本）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 指令「安全：依赖漏洞扫描（pip-audit / npm audit，只报告不改依赖到不兼容版本）、会话与 CSRF 负向用例、越权访问单一账号隔离用例」） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | ① **修真实缺陷**：`GET /api/v1/auth/csrf` 在请求已带 Session Cookie 时抛 `NameError: CSRF_COOKIE_NAME` → 500；`auth.py` 补导入常量，CSRF 轮换分支恢复可用（此前后端测试只在无 Cookie 时调用该端点，未覆盖）。② 新增 `backend/tests/api/test_security_negative.py`：CSRF 先于资源解析（9 条写路径 + 一条错误令牌值）、Session Cookie 属性（Session HttpOnly / CSRF 可读 / SameSite=Lax / 本地无 Secure）、篡改与登出后重放 Session 一律 `401`、跨账号读与写一律 `404 RESOURCE_NOT_FOUND`（12 条路径，含 tasks 状态、执行记录读写、方案 GET/PUT/reject、目标 stats/calendar/proposals/audits）。③ 依赖扫描仅记录，不升级任何运行时依赖。 |
| 依据 | 用户本轮第二批「安全」；扫描结果：`pip-audit` 对应用依赖 0 漏洞，唯一命中的是基础镜像的 `pip 25.0.1`（12 条告警 / 6 个唯一 ID，修复版 25.3–26.2）；`npm audit` 0 漏洞（prod 83 / dev 116 / 合计 198）。 |
| 明确不做 | 不把 `pip` 升到 26.x（会改动基础镜像构建链，且 `pip` 不是应用运行时依赖，仅报告）；不改动任何 `pyproject.toml` / `package.json` 版本约束；不做渗透测试、不接付费扫描服务；生产/共享仍 BLOCK。 |
| 证据 | 容器内 `pytest -q` → `87 passed, 1 warning in 13.47s`；新文件单独跑 → `3 passed`；证据包 §12 记录扫描命令与输出。 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 用户要求升级基础镜像 `pip`（如重建 Dockerfile）或引入 CI 依赖扫描门禁；撤销另立记录 |

### D-2026-11-04-17 OpenAPI 路由集合断言与错误码总表（文档 + 测试）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 指令「接口与文档一致性：生成的 OpenAPI 与 docs/design/ 契约逐条核对，缺的补文档、错的修代码；错误码清单整理成一张表」） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | ① 新增 `backend/tests/api/test_openapi_contract.py`：对 `/openapi.json` 的 `(method, path)` 集合做等值断言，并校验 `operationId` 唯一；② `docs/design/api-skeleton.md` 新增 §14：实测路由表（24 路径 / 31 操作）、错误码总表（含 `details.violations[].code`）、差异处理；③ 修正 §12.1 过期句与 §12.4 任务写入描述 |
| 依据 | 用户本轮第一批「接口与文档一致性」；此前路由文档分散在 §12、§13、§13.5，无单一可机检清单 |
| 明确不做 | 不为 `GET /goals/{goalId}/tasks`、`GET /goals/{goalId}/stages`、`GET /tasks/{taskId}`、`PATCH /goals/{goalId}` 新增路由（读取已由目标详情内嵌提供）；不改错误码取值、不改写路径语义；不新增迁移；不解除生产/共享 BLOCK |
| 证据 | 容器内 `pytest -q` → `84 passed, 1 warning`；`test_openapi_contract.py` → `2 passed`；`/openapi.json` 实测 24 路径 / 31 操作，与 §14.1 一致 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 用户要求改为「契约快照文件」方式（如生成并提交 `openapi.json` 基线）或调整错误码清单口径；撤销另立记录 |

### D-2026-11-04-16 审计查询接口（只读、按目标与时间范围）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（既有授权「小事代我决定」；本项属 `GRADUATION_COMPLETION_PLAN` §1「权限与审计」补齐项） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | 新增只读 `GET /api/v1/goals/{goalId}/audits`：本人该目标的 `goal_audits` 行，按 `created_at` 新→旧；`since`/`until`（含边界，缺省不限）；`entityType` 仅 `GOAL/STAGE/TASK/EXECUTION_LOG`；`limit` 1–100（默认 20）。响应 `{goalId, sourceVersion, items[{auditId, entityType, entityId, operation, actor, sourceVersionBefore, sourceVersionAfter, reason, beforeSnapshot, afterSnapshot, proposalId, confirmationId, createdAt}]}`，`proposalId`/`confirmationId` 输出公开 ID |
| 依据 | 完成判据「审计可按目标与时间范围查询」；数据已由既有写路径同事务写入，本项只增加读取面 |
| 明确不做 | 不新增审计写入路径、不改既有写语义与版本推进规则；不做分页游标/导出；不暴露内部自增 ID、`user_id` 或跨用户数据；不新增错误码（非法类型/时间倒置用 `422 INVALID_REQUEST` + `violations`），不新增迁移，不解除生产/共享 BLOCK |
| 证据 | `tests/api/test_tasks_execution.py` 新增 `test_goal_audits_list_confirmation_and_task_writes`、`test_goal_audits_time_range_and_account_isolation`；容器内全量 `81 passed, 1 warning`；隔离测试同时覆盖 detail/stats/calendar/proposals/audits 读取与他人任务 `PATCH`/执行记录 `POST` 一律 `404`，且被拒写入不推进版本 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 用户要求改为全局审计中心、增加分页游标或对外导出；撤销另立记录 |

### D-2026-11-04-15 最小运行指标端点（进程内计数，仅本地）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04「安全与可观测性（日志、请求追踪、错误上报不接付费服务）」的同一授权范围） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | 新增 `RequestMetrics`（进程内计数：总数、按状态码计数、5xx 数、耗时和/最大值）与只读 `GET /api/v1/diagnostics/metrics`，仅在 `APP_ENV=local` 可达，其他环境 `404`。中间件在每次请求结束时记录；重启清零 |
| 依据 | 完成 `docs/ai/GRADUATION_COMPLETION_PLAN.md` §3 的「最小指标端点」，不引入 Prometheus/付费 APM |
| 明确不做 | 不做百分位/直方图（需指标存储）；不暴露 `userId` 或路径明细；不落库、不外发；不新增迁移；不解除生产/共享 BLOCK |
| 证据 | 容器内 `pytest -q` → `79 passed, 1 warning`；`test_observability.py` → `10 passed`；真实 HTTP：重启后首次 `GET /api/v1/diagnostics/metrics` → `totalRequests=0`，再 `GET /api/v1/health` 后同一接口 → `totalRequests=2, statusCounts={"200":2}, averageDurationMs=27.1, maxDurationMs=34.2`；覆盖率 `2129/200/91%` |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 用户要求改用标准指标协议或接入外部存储；撤销另立记录 |

### D-2026-11-04-14 交付收口：演示脚本、交付清单与论文素材（文档 only）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 指令「最终演示与交付清单」，并在此前授权「`docs/thesis/` 补到可读」） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | ① `docs/demo/end-to-end-demo.md` 补 U-10 更正步骤、方案发现路径、可观测性自检；修正「多余字段 400」为 `422`。② 新增 `docs/demo/delivery-checklist.md`（交付物清单、一键复现命令、验收矩阵、8 分钟演示脚本、交付前检查清单、不承诺项）。③ `docs/thesis/02` 按 U-10 现状更新（更正窗口与审计、可观测性不落库）。④ 台账/状态页/README 回填本轮事实 |
| 依据 | 用户要求「外人能照着跑起来并复现证据」。文档只引用已发生的命令输出与合入事实；不新增产品范围、不改代码、不改闸门 |
| 明确不做 | 不改代码与迁移；不宣称人工 UI 点检完成；不解除生产/共享 BLOCK；不把自动化走查写成人工验收；不补写未发生过的实验数据 |
| 证据 | 文档内命令与输出与 PR #55、#57 的 CI 运行（`41684823088`、`41688478657`）及容器内 `77 passed` 一致；验收矩阵逐项标注已实现/未做/BLOCK |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 用户要求调整交付口径或论文结构；撤销另立记录，不改写已归档证据 |

### D-2026-11-04-13 可观测性：结构化日志、请求追踪与本地错误收件箱（不接付费服务）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 指令「安全与可观测性（日志、请求追踪、错误上报不接付费服务）」） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | ① 日志：每行一条 JSON 到 stdout（`LOG_LEVEL`、`LOG_JSON` 可配），字段 `ts/level/logger/message/event/requestId/method/path/statusCode/durationMs/userId`；`path` 用路由模板（未匹配为 `<unmatched>`），**不记录查询串、请求体、Cookie、口令或模型 key**。② 请求追踪：入口生成 `requestId`，写入响应头 `X-Request-ID`（CORS 已暴露该头）与错误信封 `error.requestId`，与日志行同值。③ 错误上报：进程内有界环形缓冲 `ErrorInbox`（`ERROR_BUFFER_SIZE` 默认 50），只保存 5xx 的 requestId/方法/模板路径/状态码/错误码/异常类型/公共文案；重启即清空，不落库、不外发。④ 新增只读 `GET /api/v1/diagnostics/errors?limit=`，仅在 `APP_ENV=local` 返回缓冲内容，其他环境一律 `404 RESOURCE_NOT_FOUND`。⑤ 未捕获异常统一返回 `500 INTERNAL_ERROR` 信封（替换框架默认纯文本 500）；框架 `404`/`405` 也改为信封（`RESOURCE_NOT_FOUND` / `METHOD_NOT_ALLOWED`）。⑥ 安全加固：所有响应加 `X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: no-referrer`、`Cache-Control: no-store`；日志文案先经 `sanitize_text` 去掉 DSN 与 `password=/api_key=/token=` 片段 |
| 依据 | 用户明确要求；只用标准库与进程内缓冲，不引入 Sentry 等第三方错误上报或付费 APM。`INTERNAL_ERROR` 是本轮新增的本地开发错误码，尚未进入冻结契约 §3.1，需在契约评审时对齐；不修改任何既有错误码语义 |
| 明确不做 | 不接入第三方/付费错误上报；不把日志或错误事件写进业务库；不记录请求体、查询串、Cookie、口令、模型 key；不对 4xx 业务错误做自动上报；不新增数据库迁移；不把本地 diagnostics 当作生产监控；不解除生产/共享 BLOCK |
| 证据 | 容器内 `pytest -q` → `77 passed, 1 warning`；`tests/api/test_observability.py` 8 条用例（成功响应头/404 信封/405 信封/500 信封与收件箱/日志携带模板路径与状态/diagnostics 仅本地/环形缓冲/脱敏）；真实 HTTP：`GET /api/v1/health` → `200` + `X-Request-ID` + 四个安全头；`GET /api/v1/nope` → `404` 信封且 `requestId` 与响应头同值；`GET /api/v1/diagnostics/errors` → `200 {"capacity":50,"count":0}`；容器日志为单行 JSON（`path=/health`、`path=<unmatched>`）。证据节见 [`evidence/2026-11-03-gates/README.md` §7](../testing/evidence/2026-11-03-gates/README.md) |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 用户或契约评审调整日志字段、错误码或诊断接口；撤销另立记录，不改写已产生的日志与证据 |

### D-2026-11-04-12 api 模式自动化浏览器 UI 走查通过（仍非人工点检）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 指令「接口证据之外，尽量用可自动化的方式跑一遍 UI 主链路」） |
| 执行签人 | 程序总负责人（执行自动化走查） |
| 范围 | 在 `http://localhost:5174`（前端 dev 容器，`VITE_DATA_SOURCE=api`，代理本机后端）用浏览器自动化走：注册登录 → 新建目标 → 生成方案 → 确认应用 → 任务状态改「进行中」→ 新增执行记录 → 24 小时内更正为 60 分钟/新备注 → 读取 `/goals/{goalId}/stats` 与 `/goals/{goalId}/calendar`。不使用 `--state` 注入，不绕过租户策略 |
| 证据 | 全部步骤 PASS；详情显示 `执行记录合计 60 分钟`、`来源版本 sv-5`、`逾期任务 0 项`；日历显示 `Asia/Shanghai（来源：用户设置）`、`今天 2026-11-04`、`即将到期阈值 3 天`、3 行周负载；证据表见 [`evidence/2026-11-03-gates/README.md` §6.1](../testing/evidence/2026-11-03-gates/README.md)；探针数据已清理（`ui_probe_users_left=0`，各表计数见证据节） |
| 口径 | 这是**自动化驱动的浏览器走查**，不是人工点检。`D-2026-11-04-01` 的「未做人工 UI 点检」原结论不变；闸 4 仍是条件关闭（替代证据 + 自动化走查） |
| 明确不做 | 不把自动化走查写成人工验收；不解除生产/共享 BLOCK；不保留探针账号与业务数据 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 用户人工点检后另立追加记录；撤销不改写本节历史 |

### D-2026-11-04-11 读路径补齐：方案发现与前端真接口闭环

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 指令「把前端从只读演示推到真接口全闭环；去掉 localStorage proposalId 缓存这类临时手法，按契约走」） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | ① 新增只读 `GET /api/v1/goals/{goalId}/proposals?status=&limit=`，按 `created_at` 倒序返回本人该目标的最近方案（默认 5 条）。② 前端 api 模式改用该只读列表发现方案，删除 `localStorage` 的 `goalroute.api.proposal.<goalId>` 缓存；确认幂等键改为页面会话内 `Map`（重载后若重复确认，服务端以方案终态拒绝，不会二次写入）。③ 前端 api 模式接上 `PATCH /tasks/{taskId}`、`POST/GET /tasks/{taskId}/execution-logs`、`GET /goals/{goalId}/stats`、`GET /goals/{goalId}/calendar`、方案拒绝/`PUT` 编辑；mock 模式行为与演示口径不变 |
| 依据 | 冻结契约的写语义未被修改；方案发现只是读取用户已有的行，不新增状态机、不新增公共错误码。前端需要跨刷新重新发现方案，原 `localStorage` 缓存属于临时手法 |
| 明确不做 | 不新增写路径或公共错误码；不把该列表当作分页/搜索 API（后续需要时另立）；不解除生产/共享 BLOCK；不把 mock 结果写成真实后端结果 |
| 证据 | 真实 HTTP 探针（注册 → 目标 → 生成 → 确认 → 列方案 → 改状态 → 建记录 → 更正 → 422 两例 → stats → calendar）全部返回预期状态码（输出见本轮 PR 描述与 `TASK_LEDGER.md` `GR-T-062`）；探针用户与数据已按计数清理，删后 `probe_users_left=0` |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 用户或契约评审要求删除该读路径；撤销新增记录，已合入代码保持历史 |

### D-2026-11-04-10 U-10 执行记录纠错范围（代决）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 指令「U-10 执行记录纠错我也代决：仅本人、创建后 24 小时内、只允许改 `actualMinutes` 与备注，必须写审计，越界走 `409/422`」） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | 新增 `PATCH /api/v1/tasks/{taskId}/execution-logs/{logId}`：① 仅记录本人可用，非本人的记录按 `404 RESOURCE_NOT_FOUND` 处理；② 创建后 `EXECUTION_LOG_EDIT_WINDOW_HOURS`（默认 24，可用 env 调整）内可改；越界返回 `422 INVALID_REQUEST`，`details.violations[].code=EDIT_WINDOW_EXPIRED`；③ 请求体 `extra="forbid"`，只接受 `actualMinutes` 与 `content`，多余字段（如 `blockedReason`）走 `422`；无变化返回 `422 NO_CHANGE`；④ 每次成功更正推进 `goals.revision` 并在同一事务写 `goal_audits`（`operation=UPDATE`、`entity_type=EXECUTION_LOG`、前后快照与来源版本）；失败请求不写审计、不推进版本 |
| 依据 | 用户明确代决；沿用既有错误信封，不新增公共错误码（窗口越界用 `422 INVALID_REQUEST` + 违规码表达）；与 `D-2026-11-03-13` 的同事务审计范式一致 |
| 明确不做 | 不开放删除执行记录；不开放改 `recordedAt`、`blockedReason`、`outcome`、`taskId` 等字段；不做管理员/他人代改；不新增迁移（审计与来源版本复用现有列）；不解除生产/共享 BLOCK |
| 证据 | `backend/tests/api/test_tasks_execution.py::test_execution_log_correction_window_and_audit`（200 更正 / 422 多余字段 / 422 NO_CHANGE / 回填 25 小时后 422 EDIT_WINDOW_EXPIRED / 审计 `LOG, UPDATE` / 版本 `sv-4`）；真实 HTTP：`correct log -> 200 minutes=60 sv=sv-4`、`extra field -> 422`、`no change -> 422 NO_CHANGE` |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 用户或契约评审调整窗口/字段范围；撤销新增记录，已写入的审计保持不可变 |

### D-2026-11-04-09 U-08「即将到期」阈值（代决）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 指令「U-08 阈值我代决：默认 3 天，写成可配置项（env 或 settings），在 `DECISIONS.md` 记一条，注明可改」） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | ① 新增 settings 字段 `due_soon_days`，env `DUE_SOON_DAYS`，默认 **3**，范围 0–30；② `GET /api/v1/goals/{goalId}/calendar` 响应新增 `dueSoonDays`，事件新增 `isDueSoon`（`today <= dueDate <= today + dueSoonDays` 且非 `COMPLETED`）；③ 逾期口径不变（`dueDate < today` 且非 `COMPLETED`），二者互斥；④ 前端日历页读取该字段并展示阈值 |
| 依据 | 用户明确代决；U-08 只影响投影标记，不新增状态、不改任务数据 |
| 明确不做 | 不实现后台提醒/通知；不在数据库写死阈值；不改动任务状态或期限；不新增错误码；不解除生产/共享 BLOCK |
| 证据 | `test_goal_calendar_applies_due_soon_window`（默认 `dueSoonDays=3`，逐条校验 `isDueSoon`）；真实 HTTP `calendar -> 200 dueSoonDays=3` |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 用户改阈值或口径时改 env 即可，无需改代码；如需改公式另立记录 |

### D-2026-11-04-08 覆盖率只记录基线，不设门槛

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 指令「覆盖率基线（先测现状写进文档，不设虚高门槛）」） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | 在 `backend` 的 `dev` 依赖中加入 `pytest-cov`；实测并记录 `backend/app` 覆盖率基线到 [`coverage-baseline.md`](../testing/coverage-baseline.md)。**CI 不跑 `--cov`、不设覆盖率阈值、不因覆盖下降自动失败**；基线只用于人工回归对比 |
| 依据 | 用户明确要求「先测现状、不设虚高门槛」；当前真实 provider 路径无 key 不可覆盖，强设阈值会诱导无断言测试 |
| 明确不做 | 不添加 `--cov-fail-under`、不在 CI 增加覆盖率卡点、不为提升数字补无断言测试、不把覆盖率高写成质量结论 |
| 证据 | 容器内 `pytest -q --cov=app --cov-report=term-missing` → `66 passed`；`TOTAL 1898 statements, 184 missed, 90%` |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 用户要求设定门槛时另立条目；撤销新增记录，不修改已记录基线 |

### D-2026-11-04-07 只读日历投影接口（U-12 时间口径）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 指令「按既定顺序：日历数据接口与跨时区投影」；依既有「继续做」「小事代我决定」授权） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | 新增只读 `GET /api/v1/goals/{goalId}/calendar?timezone=<IANA>`。① 时区来源：查询参数优先，其次用户 `users.timezone`（默认 `Asia/Shanghai`），`timezoneSource` 回写 `query`/`user`/`default`；非法时区 `422 INVALID_REQUEST`，`details.violations[].code=INVALID_TIMEZONE`；② `today` 按解析后的时区计算，`dueDate` 是日历日期、不因时区改变；③ `events` 来自已确认任务（含已完成，带 `isCompleted`/`isOverdue`），`isOverdue = dueDate < today 且非 COMPLETED`；④ `weeks` 按 U-12：周一为一周起点，只汇总未完成任务的 `plannedMinutes`，`capacityMinutes = weeklyAvailableMinutes`，容量为 0 或未设置时 `loadRate=null`（不显示 0%）；⑤ `unscheduledTaskCount` 统计无期限任务；`sourceVersion` 与详情/统计同源 |
| 依据 | `2026-11-03-u-parameters-finalization.md` §3（每周排期、负载率、时区口径已定稿）；列表/详情/日历/统计同源要求 |
| 明确不做 | 不实现 U-08「即将到期」阈值（未批，不写死）；不新增写路径、不做日历副本、不新增错误码；不把待审方案计入；不改前端 `CalendarPage` 的 mock 演示口径；不解除生产/共享 BLOCK |
| 证据 | 容器内 `pytest -q tests/api/test_tasks_execution.py` → `6 passed, 1 warning in 1.80s`（新增 2 条日历用例：周一/周负载/完成排除/跨时区 `today` 差异/空目标/非法时区/404）；全量 `66 passed, 1 warning in 9.29s` |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | U-08 批准或时区口径变更时另立条目；撤销时停止该读路径，不回写历史 |

### D-2026-11-04-06 最小 GitHub Actions CI：只跑测试与构建

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 指令「CI 我代决授权」，依既有「一直做到完成」「小事代我决定」授权） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | 新增 `.github/workflows/ci.yml`：`pull_request` 与 `push` 到 `main` 时运行。① **backend**：`ubuntu-latest` 免费托管 runner + `postgres:16` 服务容器（一次性 CI 口令，仅存在于 workflow 内），`pip install -e ".[dev]"` → `alembic upgrade head` → `alembic current` → `python -m pytest -q`；② **frontend**：`ubuntu-latest` + Node 22，`npm ci` → `npm run build`（`tsc -b && vite build`）。只读权限 `contents: read` |
| 依据 | 用户书面授权；CI 只验证测试与构建，不改变产品行为、不写生产数据 |
| 明确不做 | **不部署、不发布镜像/包、不接任何付费服务或第三方 SaaS**、不写入任何真实密钥（CI 用的 PostgreSQL 口令是临时服务容器占位）、不解除生产/共享 BLOCK、不把 CI 通过当作闸门关闭证据（闸门仍以本机开发环境实测为准） |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 用户书面要求删除或替换 CI；撤销时新增条目并移除 workflow，不回写历史 |
| 证据位置 | `.github/workflows/ci.yml`；`TASK_LEDGER.md` `GR-T-055`；首次 Actions 运行结果（若无远端运行，则仅记录 workflow 语法与本机等效命令输出） |

### D-2026-11-04-05 只读进度统计接口（U-12 口径）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（同一「继续做，不要停下来等」授权） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | 新增只读 `GET /api/v1/goals/{goalId}/stats`（本机开发），按 U-12 公式输出：`completionRate`（无任务为 `null`）、`plannedMinutes`、`actualMinutes`、`plannedActualDifference`（只统计有执行记录的任务，无记录为 `null`）、`overdueTasks`（`dueDate < 今天` 且非 `COMPLETED`，按 `Asia/Shanghai`）、`statusCounts`、`sourceVersion`。只读投影，不新增写路径 |
| 依据 | `docs/decisions/2026-11-03-u-parameters-finalization.md` §3（U-12 公式已定稿）；统计必须与详情/列表同源；只读接口不属于冻结 Contract 的写语义 |
| 证据 | `test_goal_stats_follow_confirmed_tasks_and_logs`、`test_goal_stats_empty_goal_returns_null_rate`；容器内 `tests/api/test_tasks_execution.py` → `4 passed`；全量 `64 passed, 1 warning in 9.18s` |
| 明确不做 | 不实现日历投影、周负载视图与「即将到期」阈值（U-08 未批）；不新增错误码；不把待审提案计入统计；不解除生产/共享 BLOCK |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 用户或契约评审改为其它统计口径；撤销时新增条目并停止该读路径 |
| 证据位置 | `backend/app/api/routes/goals.py`、`backend/app/schemas/goals.py`；`TASK_LEDGER.md` `GR-T-054` |

### D-2026-11-04-04 Proposal 生命周期口径：终态守卫与「过期不物理清理」

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（同一「继续做，不要停下来等」授权） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | ① 口径澄清：契约只有 `INITIAL` / `ADJUSTMENT` 两种生成 mode；用户所说的 **「UPDATE」对应 `PUT` 编辑**（`proposalRevision+1`），**「REOPEN」对应任务状态重开**（`PATCH /tasks/{id}`，`COMPLETED → TODO`，PR #42），**都不是第三种 proposal mode**；② `REJECTED` / `APPLIED` 为终态：不可再编辑、不可再拒绝、不可再确认；拒绝后可新建 attempt 重新生成；③ 过期**不新增终态、不做物理删除**：读取仍返回 `PENDING_REVIEW` + `isStale=true` + 原差异，确认返回 `409 SOURCE_VERSION_CONFLICT` |
| 依据 | 冻结契约 §3.3 明确「过期不需要额外持久状态」，过期终态「留待数据模型评审」；U-09 保留期未决；用户约束「不删数据」 |
| 证据 | 新增 `test_terminal_proposal_guards`（拒绝后编辑/确认 409、应用后编辑/拒绝 409、GET 终态）；`test_stale_confirm_fails_and_replays_the_saved_error` 增补 `isStale=true` 与差异可读断言；容器内 `pytest -q tests/api/test_planning_proposals.py tests/api/test_confirm.py` → `22 passed, 1 warning in 5.53s`；全量 `62 passed, 1 warning in 8.63s` |
| 明确不做 | 不新增公共状态或错误码；不实现定时清理任务/删除脚本；不改写已拒绝或已应用的提案历史；不解除生产/共享 BLOCK |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | U-09 或契约变更明确保留期与过期终态后，另立条目并实现清理；本条目保留历史 |
| 证据位置 | `backend/tests/api/test_planning_proposals.py`、`backend/tests/api/test_confirm.py`；`TASK_LEDGER.md` `GR-T-053` |

### D-2026-11-04-01 闸 4 以接口级证据替代浏览器 UI 走查（条件关闭）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-04 指令「继续做，不要停下来等；模型 key、生产环境、论文要求、闸 4 口径都别等他」；据此授权代决） |
| 执行签人 | 程序总负责人（代审） |
| 签字范围 | **闸 4「完整业务联调」在本机开发环境签为「条件关闭（替代证据）」**。接受接口级证据替代浏览器 UI 走查，依据：真实 HTTP 链路 `201 → 200 → 409 → 200`、`APPLIED sv-2`、读回 1 阶段/3 任务；任务状态与执行记录写入的真实响应 `200/201/200/409/400/422`；前端 api 模式的 `PATCH /tasks/{id}` 与 `POST /tasks/{id}/execution-logs` 已接线并通过 `tsc -b && vite build` |
| 显式限制 | **这是替代证据，不是 UI 联调。未做人工浏览器 UI 点检**；api 模式浏览器内写入仍为 `Not Verified`（会话注入被租户策略拒绝）。闸记录、证据包、状态页与台账均不得表述为「已完成 UI 联调」 |
| 追加复核规则 | 用户以后做人工浏览器点检（登录 → 改任务状态 → 记一条执行记录 → 刷新仍在）后，在同一闸记录追加「已人工复核 + 日期」；未追加前保持「替代证据」口径 |
| 不签边界 | 生产、共享、未知环境继续 **BLOCK**：缺目标环境、域名/TLS、数据库与密钥管理方式，不造环境、不假装可签 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 用户书面要求回到「待证据」或完成人工 UI 点检；撤销/复核均新增记录，不改写本条历史 |
| 证据 | `GATE_CLOSURE_ROADMAP.md` §4/§7；`docs/testing/evidence/2026-11-03-gates/README.md` §6；`PROJECT_STATUS.md` §2/§7；`TASK_LEDGER.md` `GR-T-050` |

### D-2026-11-04-02 模型 provider 接入口径：无 key 走 mock，key 到即跑

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（同一「继续做，不要停下来等」授权） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | 真实生成引擎继续以**可插拔 provider + mock/确定性回退**跑通全链路；接入参数与操作步骤写入 [`MODEL_PROVIDER_SETUP.md`](MODEL_PROVIDER_SETUP.md)：`MODEL_PROVIDER`、`MODEL_BASE_URL`、`MODEL_NAME`、`MODEL_API_KEY`、`MODEL_TIMEOUT_SECONDS`，OpenAI 兼容端点，key 只进本机 `.env` |
| 明确不做 | 不把 mock/确定性输出写成真实模型质量结论；不在代码、文档、PR、日志或提交信息中写入任何 key 值；无 key 时不接外部网络调用；评测集可复跑，但真实 provider 的质量评测与对比报告等 key 到位后再产出 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 用户指定其它供应商或关闭真实 provider 路径；撤销新增记录，已合入代码保留但停止对应配置 |
| 证据 | PR #46 `app/services/providers.py`；`docs/ai/prompts/planner-v1.md`；`backend/tests/evals/plan_cases.json`；`TASK_LEDGER.md` `GR-T-051` |

### D-2026-11-04-03 论文素材按通用工程论文结构先起草

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（同一「继续做，不要停下来等」授权） |
| 执行签人 | 程序总负责人（代决） |
| 范围 | 在 [`docs/thesis/`](../thesis/README.md) 先按通用工程论文结构准备素材：架构、数据模型、生成引擎设计、评测指标与结果、测试证据索引。**只引用已发生事实**（已合入代码、PR 号、测试名、真实命令输出），不编造结果、不预写未完成的评测 |
| 明确不做 | 不替代学校模板；所有章节标注「待校方模板校准」；不把设计意图写成已实现；不把 mock 结果写成真实模型评测 |
| 生效日期 | 2026-11-04 |
| 可撤销条件 | 学校模板与字数/引用规范到手后按模板重排；重排新增记录，不改写素材中已记录的事实 |
| 证据 | `docs/thesis/README.md` 与同目录五份素材；`TASK_LEDGER.md` `GR-T-052` |

## 9. 2026-11-03

### D-2026-11-03-16 四道闸与 P1 单项的代审签字（本机开发 / 设计基线）

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（依据 `D-2026-11-03-15` 全权代审；2026-11-03） |
| 执行签人 | 程序总负责人（代审） |
| 签字范围 | ① **正式 Alembic / 业务迁移**：已签关闭（本机开发）；② **Proposal 持久化**：已签关闭（本机开发）；③ **Confirm Apply**：已签关闭（本机开发）；④ **完整业务联调**：不签，待证据 |
| 依据证据 | PR #46：`test_planning_provider.py` 14 passed、全量 57 passed；PR #47：`test_planning_proposals.py` 11 passed、`test_confirm.py` 10 passed、并发/恢复专项 5 passed；scratch 库 `0001→0004→0001→0004` 可逆、`0001` 仅 `alembic_version`、`head` 11 表；`pg_dump` 144171 bytes；提案摘要 `provider=mock` |
| P1 单项 | I-01/I-02/I-04/I-05/I-06/I-08/I-09 已关闭（本机开发/设计基线）；I-03/I-07 需拍板；U-04/U-06 已有实验证据；U-12/U-13 待证据。详见 [`p1-closure-gaps.md`](../decisions/p1-closure-gaps.md) §10 |
| 残余风险 | 进程级 `kill -9` 与提交响应丢失未单独复现（用终止数据库后端连接等效）；独立集成审查未重跑；真实模型 provider 缺 key |
| 不签边界 | 生产、共享、未知环境一律不签——缺目标环境与密钥管理方式；api 浏览器写入 `Not Verified`，故完整业务联调不签 |
| 生效日期 | 2026-11-03 |
| 可撤销条件 | 用户书面推翻，并在本文件新增撤销条目；不直接改写已签条目 |

### D-2026-11-03-15 P1 关闭与四道闸签字的全权代审授权

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua（2026-11-03 书面全权代审："所有审批（含闸门签字）由我全权代审，不必再逐项问他"） |
| 执行签人 | 程序总负责人（代审），签字条目必须写明依据的具体证据（测试名 / 命令输出 / PR 号） |
| 范围 | P1（I-01～I-09、U-04/U-06/U-12/U-13）的关闭结论，以及四道闸（Confirm Apply / 正式 Alembic / Proposal 持久化 / 完整业务联调）在**本机开发环境与设计基线**内的关闭签字 |
| 边界 | 证据不达标不得签，照实写「未通过 / 待证据」；生产、共享、未知环境**在用户给出目标环境与密钥管理方式之前不签**——不是权限问题，是无对象可签 |
| 生效日期 | 2026-11-03 |
| 可撤销条件 | 用户书面推翻，并在本文件新增撤销条目；不直接改写已签条目 |
| 证据 | 用户 2026-11-03 消息「我全都同意」「所有审批（含闸门签字）由我全权代审」；签字结果记入 [`p1-closure-gaps.md`](../decisions/p1-closure-gaps.md)、[`PROJECT_STATUS.md`](../PROJECT_STATUS.md)、[`TASK_LEDGER.md`](TASK_LEDGER.md)、[`GATE_CLOSURE_ROADMAP.md`](GATE_CLOSURE_ROADMAP.md) |

### D-2026-11-03-14 解除学校节点约束，改为依赖驱动至毕业设计完成

| 字段 | 内容 |
| --- | --- |
| 授权人 | 用户 Tianhua |
| 范围 | `docs/00-project-brief.md` §4.2 的学校节点（2026-11-13 原型、12-18 一期、01-17 完整系统、02-26 论文初稿）**不再作为排期约束**；里程碑改为按依赖顺序推进到毕业设计完成。差距盘点与依赖顺序见 [`GRADUATION_COMPLETION_PLAN.md`](GRADUATION_COMPLETION_PLAN.md) |
| 边界 | 不降低验收标准（证据、闸门、测试要求不变）；节点演示可作为自愿检查点保留，但逾期不视为失败；生产与共享环境仍待目标环境 |
| 生效日期 | 2026-11-03 |
| 可撤销条件 | 用户书面对外恢复任一日期节点，并在本文件新增条目 |
| 证据 | 用户 2026-11-03 任务指令「不再按学校节点排期……改为依赖驱动」；本文件所在 PR |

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

## 10. 沿用但不在本文件重新授权的既有决策

以下决策早于本文件，仍按原文生效；本文件只做索引，不改变其条件：

- ADR-0001～0005（技术栈、智能体运行时、模块化单体、确认事务、时区/查询投影）：[`docs/decisions/`](../decisions/)。
- D-001～D-006 与 U-01/U-02/U-03/U-07/U-11/U-13 等已批项：[`detailed-design-decision-log.md`](../decisions/detailed-design-decision-log.md) §2–§3。
- U-04/U-06 的**参数取值与规则**已由 `D-2026-11-03-11` 定稿，但真实数据库下的租约接管与回滚证明仍 `PENDING_VALIDATION`；U-05 未获授权，维持 `PENDING_VALIDATION`。
- U-12 与 U-13 实施参数由 `D-2026-11-03-11` 定稿；U-08/U-09/U-10 仍 `PENDING_OWNER_DECISION`：同上 §3.1。
- 独立详细设计集成审查结论 **NOT READY**：同上 §1、§4。

这些既有决策的撤销或变更，仍按原文件规定的审批路径执行，不因本文件存在而放宽。

---

## 11. 待用户拍板（尚未形成授权）

| 事项 | 为什么需要用户 | 当前默认 |
| --- | --- | --- |
| 解除任一 BLOCK（`BLOCK-01`～`BLOCK-04`） | 属 E-01，主 Agent无权解除 | 本机开发环境四闸已由 `D-2026-11-03-10` 开启；生产/共享/未知环境仍保持 BLOCK，新环境需用户另行授权 |
| 毕业设计最终验收 | 属 E-02，学校节点已按 `D-2026-11-03-14` 解除排期约束 | 按依赖驱动推进，验收标准不降 |
| 是否执行远端已合并分支删除 | 已由 PR #24 执行；新分支仍需逐次确认 | 不再重复删除；新分支先列清单 |
| 是否恢复 Notion | 属 `D-2026-11-03-01` 撤销 | 不读不写 |
| U-08/U-09/U-10 | 决策日志标 `PENDING_OWNER_DECISION` | 维持待定，不写成已批准 |
| 生产/共享部署目标 | 用户需给出主机、域名、TLS、数据库、密钥管理方式 | 仅维护 Docker 本机开发档位；生产与共享不签 |

