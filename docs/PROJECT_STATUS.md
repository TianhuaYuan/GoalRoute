# GoalRoute 项目状态

> 状态日期：2026-11-16（Asia/Shanghai）。汇总人：程序总负责人。
> 本页只记录当前仓库事实与已归档决策，不新增产品范围。细则与站立规则见 [`docs/ai/GOVERNANCE.md`](ai/GOVERNANCE.md)。交接注记见 §7。
> 当前任务与 PR 状态以 [`docs/ai/TASK_LEDGER.md`](ai/TASK_LEDGER.md) 为准；§1 的 `main` 快照是撰写时记录，接手时用 `git rev-parse HEAD` 对齐。

## 1. 当前阶段

**文档、ALLOW 骨架与本机开发阶段。** 文档重建点仍是 `244026e`。代码侧 `main` 为 `08b6479`（2026-11-14，#206 视觉收尾：方案历史/会话记录空态不再横贯分隔线；其前 `7d7b173` 为 #205 日历跨月对比度与列按钮可用性、`8268167` 为 #204 看板与任务表共用状态胶囊、`0079502` 为 #203 任务列宽与执行记录首屏、`efc2b30` 为 #199 模型配置热更新真环境验证、`2ed185d` 为 #194 模型配置页与运行期热更新、`09f12d4` 为 #193 决策登记、`8099ecb` 为 #190 空态分隔线清理、`b53e501` 为 #189 第五轮深色主题与证据入库、`ef6ab88` 为 #188 深色主题写入设计台账/论文/答辩材料；再前 `fe54ce9` 为 #182 文档口径全量对齐与 provider 口径修正、`c3668d0` 为 #181 快照与台账对齐、`a5e2792` 为 #180 评测集 v3 断言全量、10 轮分布、确定性对照、提示词 v2.3 与论文/治理同步 squash）；再此前为 `3072bc8`（#179 合入后对齐批）、`7c8ea90`（#178 真实 DeepSeek provider 接入、质量口径 v1、提示词 v2.1 与 R11/R12 前端两页 squash）、`aa35836`（2026-11-12，#177 前端基线改 Tailwind / Radix）与 `8e711a6`（2026-11-09，#175 A12 字号层级与 A13 空态失败态 squash）。再此前为 `28f9f13`（2026-11-08，#159 规划超时单调护栏 squash），其前为 `112b4ff`（2026-11-07，#94 论文 squash）。2026-11-07 按台账第 9 条顺序合入：#128 前端执行页时间窗修复（`3412fc3`）、#114 去卡片（`be0a9eb`）、#127 R12 智能体会话（`b18be03`）、#126 日期漂移稳定化（`235aac7`）、#109 单机可观测（`cf98c6f`）、#111 边缘与安全（`6bfc930`）、#113 备份恢复（`622cf3c`）、#115 运维手册（`3501104`）、#94 论文数字校正（`112b4ff`）。其中 #126 为内容零变化（其修复已在 #128 合并时先行带入）；#115 合入后基础设施堆叠链全部收口。2026-11-08 又合入 #157（超时用例受控时钟，`69be7f1`）、#158（任务标题行内编辑，`fec48c3`）、#159（规划超时进程内单调护栏，`28f9f13`）。后端 Alembic 修订 `0001_baseline` → `0009_model_settings_audit`（`main` head，单 head）。前端堆叠 PR #117/#118/#121/#123/#124 已全部合入，当前无开放 PR。本机开发环境（`D-2026-11-03-12`）已落地任务状态写入与执行记录写入（`D-2026-11-03-13`，仅本机）。

| 项 | 事实 |
| --- | --- |
| 仓库 | `TianhuaYuan/GoalRoute` |
| 文档基线 | `244026eeb2f696037c7bc14b9f18490b6af67dd6`（短哈希 `244026e`），说明为「重建 GoalRoute 文档基线并归档必要设计材料」，提交时间 2026-11-03 11:00 +0800 |
| `main` 快照 | `999612c`（2026-11-16 收尾交接；**其后仅有文档登记提交**：`999612c` 逐页点检 `GR-T-153`、`52e5997` 基线表述修正、`9871159` 基线对齐、`de091fc` #265 空态 CTA 实机复验、`6f19ea3` 冻结口径整批移动、`894c811` 为 #265 合入的文档记录；其前 `02c1b87`（#265 squash，2026-11-16 13:52：方案历史与会话记录空态不再出现两个同指向 CTA；其前 `8433059` 为当日文档基线推进、`ea3e830` 为运行源切回工作树并复验。当日自有六提交已推送并核验远端：`c06af04` TodayPage 日期漂移修复 → `ec36128` Q1 周容量校验拒绝 → `04f2735` 文档对齐与证据 → `d9e5fdc` 台账回填 → `856132c` 推送记录 → `ea3e830` 运行源切回工作树并复验；其前 `575568b`（PR #264 squash，2026-11-15：Card 组件阴影改用 `--gr-shadow-card`；其前为 2026-11-15 设计批 #238–#263 全链与 #216–#237 批，链条明细见 [`HANDOVER`](ai/HANDOVER.md) §0 基线行；再前 `08b6479` 为 #206、`2ed185d` 为 #194、`b53e501` 为 #189）。**冻结口径已于本批**整体移动**（后端 `214 → 224 passed`、前端 `29 文件 177 用例 → 30 文件 195 用例`、对外 `30 路径 36 操作 → 33 路径 40 操作`、覆盖率 `2836/169/94% → 3192/180/94%`；docx 页数按最近一次重生成实测）**；收尾复测 `main`=`999612c`：后端 **224 passed**（28 文件）、覆盖率 **3192/180/94%**、前端 **30 文件 / 195 用例**、对外契约 **33 路径 / 40 操作**；`ruff`/`mypy` 0 错，CI 全 success，开放 PR 0。生产与共享环境仍 **BLOCK** |
| 历史 | 本仓库 `main` 在 `244026e` 重新开始。决策日志里出现的更早哈希属于重建前工作区，不能在当前历史中 `git show` |
| 集成审查 | 决策日志记录独立详细设计集成审查为 **NOT READY**。该结论针对当时的设计证据，不是本提交已经实现的代码故障 |

2026-11-10 注记：#174 与 #175 已在 `main`。#174 只回填台账 GR-T-095；#175 合入 A12/A13。不改 2026-11-08 冻结数字，不解除生产/共享环境 BLOCK。当日核对开放 PR 为 0。

2026-11-14 注记（当日收尾）：`main` = `2ed185d`（#194；此前同日 `09f12d4` 为 #193、`8099ecb` 为 #190、`b53e501` 为 #189 深色主题、`ef6ab88` 为 #188 文档、`fe54ce9` 为 #182 文档口径对齐）。当日复核：#194 合并后后端 `214 passed`、前端 `25 文件 / 158 用例`（合并前后各自复测一致），此前一轮为 `201 passed` / `24 文件 / 151 用例`；`npm audit` 0 漏洞、8080 返回 200 且线上 `index-C0-kBLhq.js` 哈希与磁盘 `dist` 一致（`AAF513CF…B8B9EF`）；工作树 1 个、本地分支 1 个；旧 `temp_20261103_01` 仅剩 0 文件空壳；`docker ps -a` 已无已退出容器（10 个已清理，回收可写层约 65.5 MB）。复测证据归档于 [`docs/testing/evidence/2026-11-14/`](testing/evidence/2026-11-14/)（九页截图 + 三页 console 检查，三类计数全 0）；演示账号 `demo@goalroute.dev` 为 3 目标 / 17 任务 / 1 待审。仍保留：5 个 goalroute 悬空卷未删。三个真踩到的坑（工具会话写不进 `D:\Project`、`GH_TOKEN` 挡 `gh`、`DEMO_DATA_ENABLED` 与 reset 语义）见 [`HANDOVER`](ai/HANDOVER.md) §5。同日稍后 #203–#206 视觉收尾合入，`main` = `08b6479`；后端 `214 passed`、前端 `25 文件 / 158 用例`复测不变。改前/改后巡检证据见 [`docs/testing/evidence/2026-11-14/round6-audit/`](testing/evidence/2026-11-14/round6-audit/README.md)。

2026-11-16 注记（对齐批，本 PR）：本仓库工作树 `D:\Project\graduation project\GoalRoute` 完成对齐（残留模型配置草稿经 stash 备份后丢弃，快进到 `origin/main` = `575568b`；陈旧分支 `feat/model-settings-hot-reload`、`fix/pool-burst-headroom` 内容均已在主干，已删；备份为 stash + 工作区外目录，见 [`HANDOVER`](ai/HANDOVER.md) §4.1）。2026-11-15 设计批 #216–#264 全链已合入（明细与证据见 `HANDOVER` §10.6）。当日实测：后端 `219 passed`（一次性容器，较 214 净 +5 全来自 `test_execution_logs_range.py`：#243 +2、#258 +3）；前端 `30 文件 / 195 用例`，**main 原样 1 红**——`TodayPage.test.tsx` 跨天用例硬编码 `2026-11-15` 日期漂移（#248 引入，2026-11-16 起必红），已本地修复为相对构造（30/195 全绿），修复随本批或单独 PR 提交；对外契约 `33 路径 / 40 操作`（#243 `GET /api/v1/execution-logs` +1，`api-skeleton` §14.1 已同步）。容器运行源仍是临时克隆 `temp_20261114_05\GoalRoute-work`（`78c4aaf` #243，落后 main 约 20 提交，且有 1 个未提交测试改动，疑有会话在用）。开放 PR 与 CI 状态本会话未核验（无网络）。**本批不动闸门与验收标准**；冻结数字已于同日晚些时候按 `D-2026-11-16-02` 整批移动（见 §1 `main` 快照行与注记四）。生产与共享环境仍 **BLOCK**。

2026-11-16 注记二（Q1 升级 + UI 点检，本 PR）：① Q1（周容量）由评测观察指标升级为服务端校验拒绝（`D-2026-11-16-01`，用户批「全部继续」）：`evaluate_commands` 增 `weekly_capacity`（生成直出/回退/确认重校验三处传入，已超载周豁免至当前负载），违规 422 `INVALID_PROPOSAL`、模型直出违规回退、兜底也放不下时 502 带真实原因；实测全量 **224 passed**（+5）、`ruff`/`mypy` 0 错、真实 provider 10 例 10/10 过 / 1 回退 / 0 硬拒绝（证据 [`eval-v3-after-q1-enforcement.json`](testing/evidence/2026-11-16/capacity-rejection/eval-v3-after-q1-enforcement.json)）。② 浏览器 UI 点检真实 provider 路径（台账 `GR-T-149`）：CDP 9 步 **9/9 过**——真实生成（`provider=openai`、差异 10 条）→ 规划轨迹「提供方 openai · 真实模型」→ 确认应用 → 8 任务落库 → console error 0（证据 [`ui-check.json`](testing/evidence/2026-11-16/ui-check/ui-check.json) + 7 截图）；运行实例为 temp 克隆 `78c4aaf` 基线（后已切回工作树，见注记三），点检测试账号数据已级联清理。OpenAPI 33/40 未动（本批）；冻结口径见注记四。生产与共享仍 **BLOCK**。

2026-11-16 注记三（CI / PR 核验与 #265 合入）：`gh` 走 keyring 可用（环境无 `GH_TOKEN`），此前「对私有库无权限」的记录解除。当日 CI 全部核验：自有 6 次 push 与 #265 合入前 run `43812790302` 双 job 均 success。开放 PR 由 1 降为 **0**：#265（空态重复 CTA，2 文件 +14/−10）先 `gh pr update-branch` 同步最新 main、等 backend 2m0s / frontend 52s 双绿后 squash 合入 `02c1b87` 并删分支；合入后本地快进、前端重新构建（`index-ojc64Slb.js`）并重建 `frontend-app`，运行栈已含该修复；`npm test` → **30 文件 / 195 用例全绿**。运行源仍为工作树，生产与共享仍 **BLOCK**。同日另补 #265 实机复验（`empty-cta-check.mjs`，5/5）：空态方案历史「打开方案预览」=0、「生成方案」=1，空态会话记录「新建会话」=1，console error 0；测试账号已级联清理。

2026-11-16 注记四（冻结口径整批移动，`D-2026-11-16-02`）：按用户「一直做/不要停」授权，把 2026-11-14 冻结点整体移到当日实测——后端 `214 → 224 passed`（`26 → 28` 个测试文件）、覆盖率 `2836/169/94% → 3192/180/94%`、前端 `29 文件 177 用例 → 30 文件 195 用例`、对外契约 `30 路径 36 操作 → 33 路径 40 操作`（本机含 demo `35/42`）、docx `40 页 22073 字 → 41 页 22103 字`（`19` 表 / `5` 图不变，Word `ComputeStatistics` 重算并刷新目录与页码域）。改动面：论文 md 5 件、工程文档 13 件（HANDOVER / 本页 / TASK_LEDGER 规则 8 / README / testing 三件 / glossary / dev 两件 / production-readiness / handover-kickoff / demo 三件）、`coverage-baseline` 新增「第五次复测」与 docx。带日期的历史时点记录按规则保留原数字；闸门与生产/共享 BLOCK 不变。

2026-11-16 注记五（收尾交接复验，15:21–15:26）：在 `main`=`999612c` 上做全量复验，结论与冻结口径一致——后端 `224 passed, 1 warning in 95.22s`（`--cov=app` → `3192 statements / 180 missed / 94%`）、`ruff check app tests` → `All checks passed!`、`mypy app` → `Success: no issues found in 51 source files`、前端 `npm test` → `30 文件 / 195 用例`（21.14s）、对外契约 `33 路径 / 40 操作`（本机含 demo `35/42`）、迁移单 head `0009_model_settings_audit`、5 个 GoalRoute 容器 healthy 且 `frontend-app` 服务的 `index-ojc64Slb.js` 与 `frontend/dist` 一致、`/` 与 `/api/v1/ready` 均 200、开放 PR 0、最近 CI run `43821306394` success。工作树干净（`git status --short` 空），本地仅 `main` 一个分支。**两项留给用户拍板**：① 前端 UI/UX 重构的后续内页（第一刀已由程序总负责人授权并开工，见注记六）；② 演示数据 2 条待审方案是否保留（比文档口径多 1 条）。生产与共享环境仍 **BLOCK**。

2026-11-16 注记六（`GR-T-155` 第一刀）：外壳、今天页和登录页已合入。设计说明见 [`docs/frontend/ui-refresh.md`](frontend/ui-refresh.md)。

2026-11-16 注记七（`GR-T-155` 第二轮）：程序总负责人要求按产品语言重排目标列表、新建目标、概览、任务、看板和执行，并修正窄屏顶栏账户名截断。方案预览、方案历史、会话、日历内页、统计和模型配置留到后续 PR。生产与共享环境仍 **BLOCK**。

2026-11-16 注记八（`GR-T-155` 第三轮）：方案预览与确认差异、方案历史、会话记录、日历内页、统计和模型配置按同一套密度重排。统计图使用 ECharts 6，日历仍用 FullCalendar 7。窄屏的轨迹、每周负载和目标明细改为上下排列。编辑目标与方案期限用手写 `YYYY-MM-DD`。不改接口、鉴权与确认写入。本轮实测前端 `npm test` 为 31 文件 / 198 用例、`tsc -b` 通过；冻结口径不因此改写。生产与共享环境仍 **BLOCK**。

## 2. 闸门

来源：[`docs/decisions/detailed-design-decision-log.md`](decisions/detailed-design-decision-log.md) §6。设计 P1 关闭前保持如下，本页不能解除：

| 工作 | 闸门 |
| --- | --- |
| 过程文档；基础工程骨架；前端 Mock | **ALLOW**（Mock 不是正式业务证据；合入仍走程序总负责人代审） |
| 基础 CRUD、只读工具接口、模型适配层 | **CONDITIONAL** |
| ORM/Alembic 正式迁移与业务 ORM 写入路径 | **本机开发 ALLOW**（`D-2026-11-03-10` 开启；已落地 `0001`–`0009` 迁移）；生产与共享仍 **BLOCK** |
| 任务状态写入、执行记录写入 | **本机开发 ALLOW**（`D-2026-11-03-13`，PR #42）；生产与共享仍 **BLOCK** |
| Proposal 生成与持久化 | **本机开发已签关闭**（`D-2026-11-03-16`，PR #46/#47）；生产与共享仍 **BLOCK** |
| Confirm Apply 正式写入、幂等与崩溃恢复 | **本机开发已签关闭**（`D-2026-11-03-16`，PR #47）；非本机仍 **BLOCK** |
| 完整业务联调 | **本机开发已签-条件关闭**（`D-2026-11-04-01`，2026-11-04）：接受接口级证据替代 UI 走查；**未做人工 UI 点检**，不表述为完成 UI 联调；生产与共享仍 **BLOCK** |

Confirm Apply 在**非本机环境**保持 **BLOCK**。用户已于 2026-11-03 在本机开发环境书面开启四道闸（`D-2026-11-03-10`），并把数据库目标基线改为 PostgreSQL 16（本机开发）；生产、共享与未知环境仍需用户另行授权。本机闸 1～3 已按 `D-2026-11-03-16` 签为关闭，闸 4（完整业务联调）已按 `D-2026-11-04-01` 以接口级替代证据条件关闭（**未做人工 UI 点检**）；P1 单项复核见 [`p1-closure-gaps.md`](decisions/p1-closure-gaps.md) §10，整体 P1 因独立集成审查未重跑仍不对外宣布关闭。本机 PostgreSQL 16 已通过 Docker 容器就绪（PR #32），Alembic 已在容器内推进到 `0009_model_settings_audit (head)`；任务状态与执行记录写入按 `D-2026-11-03-13` 在本机开放（PR #42），非本机仍 BLOCK。

## 3. 里程碑

来源：[`docs/00-project-brief.md`](00-project-brief.md) §1、§4.2。日历日按 Asia/Shanghai 理解，没有另定钟点。**学校节点已按 `D-2026-11-03-14`（2026-11-03）解除排期约束**，下表仅保留为历史检查点，不再作为交付门槛；推进顺序改按 [`GRADUATION_COMPLETION_PLAN.md`](ai/GRADUATION_COMPLETION_PLAN.md) 的依赖关系。

| 日历日 | 交付 | 相对本页 |
| --- | --- | --- |
| 2026-11-13 | 软件原型（主流程页面与交互，可用 Mock） | **Mock 可直接上台**：2026-11-03 单次会话复跑 P-01～P-11 全 PASS，新增 11 张截图（`docs/testing/evidence/2026-11-13-rehearsal-2026-11-03/mock/`）；执行页「记录时间」已放宽。API 演示仅本机真实接口（写入链路 `200/201/409/400/422` 已实证）；浏览器端到端仍 **`Not Verified`**（容器无外网无法装 Playwright，宿主完整链路未跑通，见 `D-2026-11-04-29` 与证据 §22）。节点最终验收仍待用户确认；看板不在范围（`D-2026-11-03-09`） |
| 2026-12-18 | 一期产品（账号隔离、持久化、建议→确认→写入闭环） | 本机开发四闸已开启；PostgreSQL 16 容器就绪，Alembic 到 `0009`，业务表（goals/stages/tasks/proposals/execution_logs/audits/planning_traces/agent_sessions/agent_messages/model_settings/model_settings_audits）已落地，任务状态与执行记录写入在本机可用（#42）。P1 仍未关闭，账号隔离/路由/Agent 运行时的完整证据待补 |
| 2027-01-17 | 完整系统（多视图、提醒、统计、历史、部署与测试） | 范围不因阶段排序缩减 |
| 2027-02-26 | 论文完整初稿 | 材料随设计与测试文档积累 |

## 4. 已归档资产

已在 `244026e` 中：

- 选题报告与答辩提纲 v7、项目简述、R1–R12、架构正文。
- ADR-0001～0005、架构 A/B/C 历史摘要、详细设计决策日志。
- Contract v0.1 与 2026-10-24 冻结审查报告。
- `docs/ai/WORKFLOW.md`、`docs/handoffs/TEMPLATE.md`、两份研究笔记。

尚未入库、不要臆造的材料：`docs/GitHub参考项目清单_v7.md`、项目简述引用的学校评价表 xlsx、决策日志提到的数据库/Runtime 设计工作区文件。`docs/testing/` 已有策略与清单；本轮刷新与 11-13 走查脚本已由 PR #21 合入，本页不把它写成测试已通过。原基线中「无 backend/frontend、无测试命令」的过期表述由该 PR 修正为后端 pytest 5 passed 与前端 `npm run build` 通过。开源借鉴以 `docs/research/` 已提交笔记为准。

已知文档差异：`docs/architecture.md` §10 的“基线候选稿”旧句已由 PR #19 对齐文首正式基线，此项不再挂起。

## 5. 风险

| 风险 | 现状 |
| --- | --- |
| 本机 Git worktree 引用失效 | 已发生并已处理。README「仓库状态」写明：原本机 Git worktree 引用失效后，已在主目录重建干净 `main`。重建点是 `244026e`。后续以 GitHub 上的 `main` 为准（本页写入点 `148ffc7`），不再依赖失效的本地 worktree |
| Confirm Apply / 正式迁移提前实现 | 非本机环境仍为 BLOCK；本机开发环境已由用户 2026-11-03 开启，但 P1（I-01～I-09）仍无关闭证据，U-04/U-06 验证仍 `PENDING_VALIDATION`，见 [`docs/decisions/p1-closure-gaps.md`](decisions/p1-closure-gaps.md) §7 |
| 数据库环境未就绪 | 已解除：Docker Desktop 4.80.0 / Engine 29.6.1 可用，`postgres:16` 容器 `goalroute-db` healthcheck `healthy`，数据在命名卷；容器内 `alembic upgrade head`（至 `0004`）、`pytest`、前端 `npm ci` + `npm run build` 均已实际跑通（PR #32/#42）。本机开发统一走容器（`D-2026-11-03-12`） |
| 任务写入误开到非本机环境 | 写入接口只在本机开发按 `D-2026-11-03-13` 开放；生产与共享仍 BLOCK。若需外推，必须先由用户书面授权并补 P1 证据 |
| api 模式浏览器写入未验证 | `Not Verified`：会话 cookie 注入浏览器上下文被租户策略拒绝，未绕过。11-13 当天若演示 api 写入，需人工登录后现场操作，或改用 Mock 为主 |
| 凭据泄露 | 口令仅写入本机 `.env`（`.gitignore` 已覆盖）；已检索 `main` 历史与工作树，未发现明文口令；若后续发现需立即报告并建议轮换，不改写历史 |
| 多 Agent 并行覆盖 | 用 [`docs/ai/AGENT_ROLES.md`](ai/AGENT_ROLES.md) 的文件所有权约束。同一文件不并行编辑 |
| 里程碑密集、论文材料滞后 | 项目简述 §7 已列此风险。每个节点保留可演示成果和对应文档 |
| 模型供应商未定 | ADR-0001 D3 仍是可切换配置，不在实现里写死 |

## 6. 下一步

同日已经合入的测试说明、前端 Mock 与健康检查壳，不在这里再派一遍，也不算功能完成。接手的程序总负责人按 [`docs/handoffs/2026-11-03-program-owner-transfer.md`](handoffs/2026-11-03-program-owner-transfer.md) 用角色标题重新分派。11-13 侧 Mock 走查与证据包已完成（#30/#42），只剩用户确认节点验收；看板不在该节点范围。本机开发环境已容器化（#32），业务表与写入路径已落地到任务/执行记录（#42）。下一批仍有证据缺口：账号隔离与 P1（I-01～I-09）、Agent 运行时、11-13 当天的 api 模式人工演示；P1 不得先标关闭。

## 7. 2026-11-03 交接注记

- 只用角色标题的治理已合入：PR #14（`2980b0c`）。程序总负责人交接快照已合入：PR #16（`d7814e8`）。
- 本轮文档与状态：PR #17（`fd0ec5b`）、#19（architecture §10 对齐）、#20（P1 缺口清单）、#22、#24（`3eaf71f`）、#26（`cb049ba`）、#25（`be51194`，主 Agent 交接手册、五角色规范、任务台账、决策记录、派工模板）、#18（11-13 演示脚本）、#21（测试刷新与走查）、#23（`2c25a40`，前端 Mock 主流程）已合入。无开放 PR。
- 主干验证（`main`=`2c25a40`）：后端 `python -m pytest -q` → `5 passed, 1 warning in 3.11s`；前端 `npm run build`（`tsc -b && vite build`）→ `2207 modules transformed`，`built in 31.49s`。仅有既有 chunk >500kB 告警（index 1,305.20 kB、DashboardPage 1,128.02 kB），不阻塞节点。
- #23 后续 minor（不阻塞 11-13）：日历入口标「可选桩」；三视图文案与「去执行记录记一笔」动作对齐；`ProposalDiffView` 的 columns 后置 `useMemo`。已记入 [`docs/ai/TASK_LEDGER.md`](ai/TASK_LEDGER.md)。
- Issue #1 已关闭：M0 文档交付物（#2–#9）均已在 `main`，无剩余工作。
- 已合入的远端与本地分支已全部清理（含 #18/#21/#23 及 #25/#27 对应分支）；远端现仅保留 `main`，没有开放 PR 分支。
- Notion 历史记录：Notion 已于 2026-11-03 停用；当前任务状态见 [`docs/ai/TASK_LEDGER.md`](ai/TASK_LEDGER.md)，本节不再表示 Notion 仍在用。
- 程序总负责人交接文件：[`docs/handoffs/2026-11-03-program-owner-transfer.md`](handoffs/2026-11-03-program-owner-transfer.md)。
- 2026-11-03 追加：11-13 原型走查已执行并留证据（PR #30，`docs/testing/evidence/2026-11-13/`）；D-01 时间显示修复另开 PR #29。新增决策 `D-2026-11-03-09`～`-11`（看板不在 11-13、本机开发四闸开启且数据库改 PostgreSQL 16、U-04/U-06/U-12/U-13 定稿）。P1 按证据核对仍 `NOT READY`，未提交关闭结论。
- 2026-11-03 追加（容器化）：用户确定本地开发统一走 Docker，新增 `D-2026-11-03-12`。PR #32 落地 `docker-compose.yml`（`postgres:16` + 后端 + 前端 profile）、后端驱动 MySQL→PostgreSQL、Alembic 环境与基线修订 `0001_baseline`、`docs/dev/docker.md`。容器内实际执行：`alembic upgrade head` → `0001_baseline`；`pytest` `6 passed`；`npm ci` 与 `npm run build` 通过；`/health` 与 `/api/v1/ready` 均 `{"status":"ok"}`。基线修订不建业务表，业务结构待 `02-data-model.md`。
- 2026-11-03 追加（任务写入，PR #42，`148ffc7`）：按 `D-2026-11-03-13` 落地 `PATCH /tasks/{id}` 与 `GET/POST /tasks/{id}/execution-logs`，迁移 `0004`。代审合入条件均已满足：只动契约允许范围、无 BLOCK 外推、无强推/改历史、测试真实通过（`pytest -q` → `43 passed`；`alembic current` → `0004 (head)`；真实 HTTP `200/201/200/409/400/422`；Mock 11 张新截图；`tsc -b && vite build` 通过）。自审中发现并随分支修复：执行记录 `GET` 误用 CSRF 依赖（前端只给写请求加头），改为 `require_user` 并补无 CSRF 头的读取断言。
- 2026-11-03 追加（探针清理）：删前 `SELECT` 列出 3 个 `probe-%` 用户（419/420/421）与目标 374–376，计数 `users/goals/tasks/stages/proposals/attempts/confirmations/logs/audits/sessions = 3/3/9/3/3/3/3/2/18/3`；同事务删除后 `DELETE` 计数逐一对应，`probe_users_left=0`，总量回到 `users=11 / goals=12 / tasks=21 / execution_logs=0`。另建过一次 `probe-ui-*` 临时用户，创建后即删（同样按用户级联）。未动其他数据、未删卷、未重建库。
- 2026-11-03 追加（未验证项）：api 模式浏览器内写入走查 `Not Verified`。尝试路径为「API 登录取会话/CSRF → 导出 `--state` → 注入浏览器」，在 `agent-browser --state` 一步被租户策略拒绝（禁止物化/复用含会话与 CSRF cookie 的浏览器状态）。未绕过、未以截图冒充；证据包已按 `Not Verified` 标注。
- 2026-11-03 追加（状态回填，PR #43，`1d775ec`）：台账 `GR-T-042`～`GR-T-046` 与状态页 §1/§2/§3/§5/§6/§7 已按 #42 合入事实回填；证据包写入 api 浏览器走查 `Not Verified` 的卡点与拒绝原文，以及探针清理的 SELECT/DELETE 计数。代码零改动，闸门未变。
- 2026-11-04 追加（闸 4 代决签与论文/模型文档）：新增 `D-2026-11-04-01`（闸 4 以接口级证据替代 UI 走查，条件关闭；**未做人工 UI 点检**，不表述为完成 UI 联调）、`-02`（模型 provider 接入说明，无 key 走 mock）、`-03`（论文素材按通用工程结构先起草）。新增 `docs/ai/MODEL_PROVIDER_SETUP.md` 与 `docs/thesis/`（README + 架构/数据模型/生成引擎/评测/测试证据索引）。生产/共享环境继续 BLOCK。
- 2026-11-04 追加（Proposal 生命周期收口，`D-2026-11-04-04`）：新增 `test_terminal_proposal_guards`（拒绝后编辑/确认 409、应用后编辑/拒绝 409）与 stale 读取 `isStale=true` 断言；容器内 `test_planning_proposals.py + test_confirm.py` → `22 passed, 1 warning in 5.53s`；全量 `62 passed, 1 warning in 8.63s`。过期不做物理清理（U-09 未定、不删数据）。
- 2026-11-04 追加（只读进度统计，`D-2026-11-04-05`）：新增 `GET /api/v1/goals/{goalId}/stats`（U-12 口径，只读）；`tests/api/test_tasks_execution.py` → `4 passed`；全量 `64 passed, 1 warning in 9.18s`；日历投影随后由 `D-2026-11-04-07` 补齐，U-08 阈值仍未做。
- 2026-11-04 追加（最小 CI，`D-2026-11-04-06`）：新增 `.github/workflows/ci.yml`，仅测试与构建，不部署、不接付费服务。本机等效命令：容器内 `alembic current` → `0004_execution_log_idempotency (head)`、`pytest -q` → `64 passed, 1 warning in 8.88s`；前端 `npm ci` 与 `npm run build` 通过（`dist/assets/index-VJQGPCin.js 1,313.12 kB`，仅有既有 chunk 告警）。CI 结果不作为闸门关闭证据，生产/共享仍 BLOCK。
- 2026-11-04 追加（只读日历投影，`D-2026-11-04-07`）：新增 `GET /api/v1/goals/{goalId}/calendar?timezone=<IANA>`，默认 `users.timezone`（`Asia/Shanghai`），非法时区 `422 INVALID_TIMEZONE`；`events` 只来自已确认任务，`weeks` 按 U-12 周一/周负载（排除已完成，容量 0 时 `loadRate=null`）。容器内 `pytest -q tests/api/test_tasks_execution.py` → `6 passed`；全量 `66 passed, 1 warning in 9.29s`。U-08 阈值未批，不做。
- 2026-11-04 追加（覆盖率基线，`D-2026-11-04-08`）：`backend` dev 依赖加 `pytest-cov`；容器内 `pytest -q --cov=app` → `66 passed`，`TOTAL 1898 statements, 184 missed, 90%`。**不设门槛、CI 不跑 `--cov`**；基线见 `docs/testing/coverage-baseline.md`。
- 2026-11-04 追加（迁移可逆复查）：一次性 `goalroute_migcheck` 库跑 `0004 → base → 0004`；降级后仅 `alembic_version` 1 表，升级后 11 表；开发库保持 `0004`；临时库已删除。记录见 `docs/testing/migration-reversibility.md`。
- 2026-11-04 追加（交付物可复现）：根 `README.md` 重写为 Docker 快速开始 + 真实接口 + 证据入口；新增 `docs/demo/end-to-end-demo.md`（真实后端全链路实跑：注册 201、目标 sv-1、方案 4 条 diff、确认 `APPLIED currentVersion=sv-2`、状态 `sv-3/sv-4`、执行记录 `sv-5`、统计 `0.3333/600/90/-110`、日历 3 事件/2 周）；`docs/dev/docker.md`、`backend/README.md`、`frontend/README.md`、`AGENTS.md` 的 MySQL/旧测试数/旧 BLOCK 表述同步；`docs/thesis/` 数字当时更新为 66 passed、覆盖率 90%、CI 两次 success（2026-11-04 复测已更新为 77 passed）。
- 2026-11-04 追加（前端真接口闭环，`D-2026-11-04-09`/`-10`/`-11`）：新增 `DUE_SOON_DAYS`（默认 3，日历响应 `dueSoonDays` + `isDueSoon`）；新增 `PATCH /tasks/{taskId}/execution-logs/{logId}`（仅本人、默认 24 小时、仅 `actualMinutes`+`content`、写 `goal_audits UPDATE`，越界 `422`）；新增只读 `GET /goals/{goalId}/proposals` 供前端发现方案，移除 `localStorage` `proposalId` 缓存。容器内 `pytest -q` → `69 passed, 1 warning in 12.59s`；前端 `npm run build` 通过（`2212 modules transformed`）。真实 HTTP 探针（注册→目标→生成→确认→列方案→改状态→建记录→更正→422×2→stats→calendar）全部符合预期，探针数据已清理（`probe_users_left=0`）。**人工点检仍未做**；已补一次 api 模式自动化浏览器 UI 走查（注册→建目标→生成→确认→改状态→建记录→更正→stats→calendar 全 PASS，`D-2026-11-04-12`），闸 4 仍为条件关闭。
- 2026-11-04 追加（可观测性与安全响应头，`D-2026-11-04-13`）：新增 `app/core/observability.py`（单行 JSON 日志、`sanitize_text` 脱敏 DSN/口令片段、`ErrorInbox` 环形缓冲）；每个响应带 `requestId`、`X-Request-ID`、`X-Content-Type-Options`、`X-Frame-Options`、`Referrer-Policy`、`Cache-Control`；未捕获异常与框架 404/405 统一为契约信封（`INTERNAL_ERROR` 为新增本地错误码，待契约评审对齐）；新增只读 `GET /api/v1/diagnostics/errors` 仅 `APP_ENV=local` 可达，缓冲上限由 `ERROR_BUFFER_SIZE` 配置。容器内 `pytest -q` → `77 passed, 1 warning in 10.87s`；专项 `tests/api/test_observability.py` → `8 passed, 1 warning in 0.46s`；真实 HTTP：`/api/v1/health` 200 + 追踪/安全头、`/api/v1/nope` 404 信封且 `requestId` 同值、`/api/v1/diagnostics/errors` 200；容器日志为单行 JSON。未接第三方/付费错误上报，未新增迁移，生产/共享仍 BLOCK。
- 2026-11-04 追加（交付收口，`D-2026-11-04-14`）：新增 [`docs/demo/delivery-checklist.md`](demo/delivery-checklist.md)（交付物清单、一键复现命令、验收矩阵、8 分钟演示脚本、交付前检查清单、不承诺项）；`docs/demo/end-to-end-demo.md` 补 U-10 更正、方案发现路径与可观测性自检，并把「多余字段 400」更正为 `422`；`docs/thesis/02-data-model.md` 按 U-10 现状更新。文档 only，不改代码、不改闸门；人工 UI 点检仍未做，生产/共享仍 BLOCK。
- 2026-11-04 追加（规划器评测脚本，Mock 基线）：新增 `backend/scripts/evaluate_planner.py`（读 `tests/evals/plan_cases.json`，输出 JSON：结构合法率/回退率/最少新建任务/耗时），新增 `tests/test_evaluate_planner.py` 守护。实跑：3 用例、合法率 `1.0`、回退 `0`、均值 `0.09 ms`、最大 `0.18 ms`（**仅 mock**，`modelProvider=mock(default)`）。容器内全量 `82 passed, 1 warning in 11.86s`，覆盖率维持 `2177 / 199 / 91%`。报告：[`docs/testing/planner-eval-2026-11-04.md`](testing/planner-eval-2026-11-04.md)。不接真实 key、不做质量对比。
- 2026-11-04 追加（备份与恢复演练）：`pg_dump -Fc` 导出开发库（`115112` bytes）→ 新建 scratch 库 `goalroute_restore_check` → `pg_restore --no-owner` → 11 张 `public` 表行数逐表比对一致（`Compare-Object` 空）→ 恢复库版本 `0004_execution_log_idempotency` → 删除 scratch 库与容器内 dump。开发库未被重命名/覆盖/删除，未删卷。证据：[`docs/testing/evidence/2026-11-03-gates/README.md`](testing/evidence/2026-11-03-gates/README.md) §9。
- 2026-11-04 追加（审计查询 + 账号隔离，`D-2026-11-04-16`）：新增只读 `GET /api/v1/goals/{goalId}/audits?since=&until=&entityType=&limit=`（本人该目标、新→旧、时间含边界、四类实体、`limit` 1–100）；新增两条用例，其中隔离用例覆盖他人 goal detail/stats/calendar/proposals/audits 读取与任务 `PATCH`、执行记录 `POST` 均 `404` 且版本不变。容器内 `pytest -q` → `81 passed, 1 warning in 11.72s`；覆盖率 `2177 statements / 199 missed / 91%`。不新增错误码/迁移，不解除生产/共享 BLOCK。
- 2026-11-04 追加（论文与交付同步，`D-2026-11-04-25`）：`docs/thesis/00-thesis-draft.md` 更新为 `92 passed` / `2177 statements / 198 missed / 91%`，§5.3 增脚本与发布回滚文档、§6.5 增脚本化备份实测（`67691` bytes、`tables=11`、`0004_execution_log_idempotency`），新增 §6.6 性能基线（8 端点 p50/p95，样本 8–20）与 §6.7 边界用例（5 类），原 §6.6/§6.7 顺延为 §6.8/§6.9，§6.9 增「数百任务/闰年/DST」「定时/跨机备份」「生产发布回滚」三条未验证；交付清单同步 92 条测试、四行新证据、覆盖率 198、性能不承诺项与脚本接手约束；`coverage-baseline.md` 追加复测。mock 标注与历史数字未改。
- 2026-11-04 追加（边界用例，`D-2026-11-04-24`）：新增 `backend/tests/api/test_boundary_cases.py`（5 条，真实 API + 真实库、自清理）：跨周排期（`+28` 天、300 分钟/周，周一/周日边界与负载率守恒）、10 年视界（任务全部 ≤ 截止日且升序）、跨时区日历（`Kiritimati`/`Pago_Pago` 的 `today` 对齐 `ZoneInfo`、事件一致、非法时区 422 `INVALID_TIMEZONE`）、空目标（统计全 0 且两个比率为 `null`、日历/详情为空）、63 任务（21 次确认，统计/日历完整一致，`stats 11.57ms`/`calendar 16.91ms`）；全量 `92 passed, 1 warning in 16.62s`；README/交付清单/`release-and-rollback.md` 测试期望同步为 `92 passed`。未验证跨年闰年与 DST 翻转日。
- 2026-11-04 追加（性能基线，`D-2026-11-04-23`）：新增 `backend/scripts/measure_latency.py`（串行 httpx 实打真实 API，样本 8–20，p50/p90/p95 最近秩）；证据包 §17 记录：login p95 `73.18ms`（Argon2 口令校验主导）、confirm p95 `35.15ms`、generatePlan `20.07ms`、execution log `18.87ms`、task status `17.87ms`、createGoal `10.56ms`、stats `10.94ms`、calendar `8.50ms`；读路径固定 2–4 条按 `goal_id`/`user_id` 过滤的查询且索引齐全，未发现 N+1/全表扫描，未改代码；perf 用户与目标已清理（剩余 perf 用户 0）。仅本机 Docker，不承诺生产容量。
- 2026-11-04 追加（运维化，`D-2026-11-04-22`）：新增 `scripts/backup.ps1`（daemon/容器/healthy 前置检查、`pg_dump -Fc`、`pg_restore --list` 校验、`docker cp` 字节数比对与 SHA-256、同名文件拒绝覆盖）与 `scripts/restore.ps1`（只恢复新建临时库、拒绝 `goalroute_dev` 与已存在库、`--exit-on-error`、校验 11 表与 `alembic_version` 后默认删库，失败保留现场）；`docs/dev/release-and-rollback.md` 写清发布前检查、发布、代码/迁移/数据回滚与脚本契约；`.gitignore` 加 `backups/`。本机实测：备份 `67691` bytes / 归档 124 项；恢复 `tables=11`、`alembicVersion=0004_execution_log_idempotency`、`liveDatabaseTouched=false`；三条拒绝路径退出码 1；容器内 `pytest -q` → `87 passed, 1 warning in 13.34s`。仅本机 Docker，不承诺生产。
- 2026-11-04 追加（交付收尾，`D-2026-11-04-21`）：`README.md` 测试期望改 `87 passed`、补审计路由与错误码表指针、复现证据补契约/安全/论文/接管步骤；`docs/demo/delivery-checklist.md` 新增 §7「新主 Agent 30 分钟接手验证」（逐段命令 + 通过标准 + BLOCK/待 key/`Not Verified` 边界）。仅文档，未改代码与依赖。
- 2026-11-04 追加（论文完整草稿，`D-2026-11-04-20`）：新增 `docs/thesis/00-thesis-draft.md`，按通用结构写满摘要→结论（背景、相关工作、系统设计、关键机制、实现、评测、局限），附录给证据索引；所有数字来自真实命令输出，mock 基线显式标注「不代表真实模型效果」，真实模型/生产/人工可用性列入未验证项；`docs/thesis/README.md` 事实表同步为 `87 passed` 并补契约/安全/扫描行。未编造任何实验数据。
- 2026-11-07 追加（固定合入链收口 + 论文数字校正 + 快照刷新）：按台账 §1 第 9 条完成 #128（`3412fc3`）、#114（`be0a9eb`）、#127（`b18be03`）、#126（`235aac7`，空 diff）、#109（`cf98c6f`）、#111（`6bfc930`）、#113（`622cf3c`）、#115（`3501104`）、#94（`112b4ff`）。每个 PR 合入前均先 merge 最新 `main`，CI `backend`/`frontend` 双 job 全绿后才 squash；测试红一律未合。#127 曾因 mypy（`row.goal_id: int | None` 传入 `dict[int, str].get`）红过一次，修好后重跑双绿。#111/#113/#115 的 `docker-compose.yml`/`docs/dev/docker.md` 冲突统一取 `main` 的单 worker、无 `storage`/`worker` 档事实并保留各条新增（edge 安全段、备份段、替换点）。#94 按实测校正论文与交付材料：后端 `154 passed, 1 warning in 43.94s`、迁移 `0007`、业务表 13 张、前端 `12 files / 65 passed`、OpenAPI `30 路径 / 32 操作`；历史演练记录（当时 11 表 / `0004`）保留并加注时点。基础设施堆叠链全部收口；剩余开放 PR 为前端线 #117/#118/#121/#123/#124（#117 `CONFLICTING`），未在本轮处理。
- 2026-11-04 追加（硬边界 / 规模 / 并发 / 前端 E2E，`D-2026-11-04-26`/`-27`/`-28`/`-29`）：新增 `test_hard_boundaries.py`（春季/秋季 DST、2028-02-29、跨年，4 条）与 `test_scale_315_tasks_stats_and_calendar`（315 任务，`stats 8.94/9.70/15.93ms`、`calendar 10.31/10.84/16.85ms`）；新增 `test_concurrency.py`（5 条）并修复 `tasks.py::_lock_goal` 锁后未刷新 `revision` 导致的同版本双成功；前端完整 E2E 未跑通，按用户指令标 `Not Verified`，未用截图冒充（容器 DNS/代理不可达；宿主 Chrome 可启动但 Chromium 下载不完整；一次尝试到达目标详情后在生成方案步骤失败），账号/目标已清理（`e2e.*` = 0）。容器内全量 `102 passed, 1 warning in 51.78s`，覆盖率 `2177 / 197 / 91%`。证据 §19–§22。
- 2026-11-04 追加（前端无障碍与失败重试，`D-2026-11-04-19`）：`AppShell` 加 skip link、`nav` 地标、`role="main"`/`aria-busy`，并把 store `error` 呈现为带「重试」的全局 `Alert`；`CalendarPage` 读取失败文案与重试；`DashboardPage` 图表补 `role="img"`+`aria-label`、无任务时补 `Empty`。未引入 `@ant-design/pro-components`，未新增前端依赖；`npm run build` 通过（2212 modules，19.55s）。读屏/Tab 顺序/axe 扫描仍 `Not Verified`。
- 2026-11-04 追加（安全负向用例与依赖扫描，`D-2026-11-04-18`）：修复 `GET /api/v1/auth/csrf` 在已带 Session Cookie 时因缺 `CSRF_COOKIE_NAME` 导入而 `500` 的真实缺陷；新增 `backend/tests/api/test_security_negative.py`（3 用例覆盖 CSRF 先于资源解析、Session 篡改与登出重放、跨账号 12 条路径隔离）；`pip-audit` 仅命中基础镜像 `pip 25.0.1`（6 个唯一告警，运行时依赖 0 漏洞）、`npm audit` 0 漏洞（198 依赖），均只报告未改版本。容器内 `pytest -q` → `87 passed, 1 warning in 13.47s`。生产/共享仍 BLOCK。
- 2026-11-04 追加（接口与文档一致性，`D-2026-11-04-17`）：新增 `backend/tests/api/test_openapi_contract.py`，对 `/openapi.json` 的 `(method, path)` 集合做等值断言并要求 `operationId` 唯一；`docs/design/api-skeleton.md` 新增 §14（实测 24 路径 / 31 操作的路由表、错误码总表、文档差异处理），并修正 §12.1「任务与执行记录路由仍未注册」与 §12.4 的过期表述。容器内 `pytest -q` → `84 passed, 1 warning in 10.96s`。实测发现运行中的 uvicorn 未随源码重载导致 `audits` 缺失，重启后一致。不新增路由、不改错误码取值、不解除生产/共享 BLOCK。
- 2026-11-04 追加（最小指标端点，`D-2026-11-04-15`）：新增 `RequestMetrics` 与只读 `GET /api/v1/diagnostics/metrics`（仅 `APP_ENV=local`），字段为总请求/状态码分布/5xx 数/耗时均值与最大值；容器内 `pytest -q` → `79 passed, 1 warning in 10.93s`；`test_observability.py` → `10 passed`；真实 HTTP 重启后 `totalRequests=0` → 请求 `/api/v1/health` 后 `totalRequests=2, statusCounts={"200":2}`；覆盖率 `2129 statements / 200 missed / 91%`。新增 `docs/thesis/06-diagrams.md`（部署/确认时序/数据模型/可观测链路 Mermaid 源文件）。不接指标存储、不做百分位、不解除生产/共享 BLOCK。
- 2026-11-04 追加（需求缺口审计 + 目标编辑 / 任务提醒 / 变更历史 / 页面级测试，`D-2026-11-04-31`～`-34`）：按 R1–R12、`requirements-gap.md`、`frontend-ia.md` 与实际实现逐条对照，缺口表落在 [`docs/ai/requirements-gap-audit.md`](ai/requirements-gap-audit.md)（R1/R2/R4/R6/R7/R9 已实现；R3/R5/R8/R10/R11 部分；R12 未实现；看板、导出、通知、多语言等明确不做/待裁定）。按核心闭环缺口逐个合入：PR #81 新增 `PATCH /goals/{goalId}`（来源版本冲突 409 + `GoalAudit(GOAL/UPDATE)`，4 条用例）；PR #82 任务页提醒列与汇总（逾期/即将到期/受阻，日历失败降级）；PR #83 目标详情页只读变更历史（`GET /goals/{goalId}/audits`）；PR #84 页面级 Vitest（6 个页面 / 19 条），前端合计 9 文件 / 52 条，CI 因默认 5s 超时失败后把 `testTimeout` 放宽到 20s，双 job 转绿。容器内全量 `109 passed, 1 warning in 31.52s`；OpenAPI 实测 **26 路径 / 31 操作**（§14 已补 PATCH 并更正旧计数），`main` 现为 `2a00562`。生产/共享仍 BLOCK；R12 会话、任务字段编辑、仪表盘真实统计未擅自动工。
- 2026-11-04 追加（前端单测 / 后端静态门槛 / 并发第二轮，`D-2026-11-04-30`）：前端引入 Vitest + jsdom + Testing Library（`devDependencies`），`frontend/src/api/{adapter,client,store}.test.*` 共 3 文件 / 33 条，`npm test` → `Tests 33 passed (33)`，约 `5.14s`；CI frontend job 在 `npm ci` 后增加 `npm test`，`npm run build` 仍通过（2212 模块）。后端 dev 依赖加 `ruff`/`mypy` 并写入 `pyproject.toml`，CI backend job 在迁移前运行：`ruff` 2 个未使用导入 → `All checks passed!`，`mypy` 36 错误（6 文件）→ `Success: no issues found in 42 source files`（仅类型收窄，未改业务语义）；全量 `105 passed, 1 warning in 27.58s`。`test_concurrency.py` 增至 8 条：跨目标 8 线程（每目标 1×200 + 3×409，均 `sv-3`）、过期租约接管（`FAILED_ROLLED_BACK`/`CONFIRMATION_INTERRUPTED` 后新键 `APPLIED`）、连续 3 次确认失败后第 4 次成功（`BUSINESS_FAILED=3`、`SUCCEEDED=1`、审计=4）；连续 3 轮 `8 passed`（`2.90/2.83/2.68s`）。浏览器 E2E 保持 `Not Verified` 并写明解除前置条件（外网/预装浏览器 + 隔离库写入授权）。证据 §23–§25。
- 2026-11-08 追加（数字冻结后一次性统一刷新）：冻结真值为后端 `165 passed`、前端 `20 文件 / 129 用例`、OpenAPI 对外契约 `30 路径 / 36 操作`（本机 `/openapi.json` 另含 `demo` 2 条，为 `32/38`）、`main` = `28f9f13`、论文 docx `36 页 / 18 表 / 5 图`（batch-4 后表 6-1 扩至 24 行重排；论文侧由论文线落库）。本 PR 只同步代码与工程文档：`README.md`、本页、`docs/ai/TASK_LEDGER.md`、`docs/testing/README.md`、`docs/testing/coverage-baseline.md`、`docs/demo/delivery-checklist.md`、`docs/design/api-skeleton.md` §14，以及 `docs/dev/` 与 `production-readiness.md` 的同口径数字。`docs/thesis/` 与 `docs/demo/` 的论文、幻灯片、讲稿、FAQ 不在本 PR 范围；带日期的历史时点记录保留原数字不改写。

## 8. 2026-11-13 注记

- 本轮 `main` = `aa35836`（#177 把现行前端基线写为 Tailwind 4 + Radix）。本页 §1 的 `8e711a6` 快照落后两个提交，#176 已把交接、状态页与台账对齐到 `8e711a6`，#177 只改文档。
- **#178 已合入，`main` = `7c8ea90`**（2026-11-13 squash，CI run `43431729885` 双绿）：真实 DeepSeek provider 接入与修复、评测集 v2、质量口径 v1、提示词 v2.1、R11/R12 前端两页、评测证据、论文 md/docx 与冻结口径移动一次打包合入。`GR-T-127`～`GR-T-141` 共 15 行已回填「已合入 #178」（台账规则 4）；本页 §1 快照行与 `HANDOVER` §0/§9 同批对齐到 `7c8ea90`。历史时点记录保留原哈希不改写。
- 冻结口径已于 2026-11-13 经用户批准整体移动（见 §1 `main` 快照行）：后端 165 → **200 passed**（质量口径 v1 同批 +3 条用例）、前端 20/129 → **24 文件 / 149 用例**、覆盖率 91% → **94%**（2806/168），论文 md 线（`docs/thesis/00/03/04/05/README`）同批更新；docx 已同日重生成并核计为「37 页 / 19 表 / 5 图」（新增 §6.5 真实模型评测与表6-3，Word 实测页数、目录域已刷新）。
- 质量口径 v1 与提示词 v2.1（`GR-T-141`，`D-2026-11-13-07`）：`_quality_metrics` 三指标（Q1 周容量 / Q2 单任务粒度 / Q3 依赖顺序）落地 harness，tight / long-horizon 启用 Q1+Q2、parent-child / crowded 启用 Q3；提示词补入「子任务 dueDate ≥ 父任务」与「周容量」两规则（**订正**：深度 ≤2 与同阶段两条 v2 已写明，此前证据文档表述有误）。实测 v2.1 三轮：30/30 过全部断言；29/30 直接产出、run3 出现关 thinking 后**第一次真实回退**（crowded 上 1 条 no-op UPDATE，确定性兜底后该用例仍通过）；`fuzzy-goal` 从 v2 的不封顶变为按周摊开，规则起效；非断言用例偶发 1.5 倍周负载，如实记录为「设计用例内满足」。证据：[`eval-set-v2.md` §8](testing/evidence/2026-11-13/real-provider/eval-set-v2.md)。
- 模型供应商定版：DeepSeek `deepseek-flash`，`D-2026-11-13-01`；key 仅本机 `.env`，写入后由用户本人完成，仓库内不记录。**2026-11-13 已补实测**：provider 状态 `effective=openai`、`fallback=false`；`POST /goals/{id}/planning-attempts` 真实生成 `summary=Planner output via provider=openai.`、`diffs=14`、trace 六步齐全。
- 真实 provider 首轮验证暴露并修复两个缺陷（`D-2026-11-13-02`，`GR-T-131`～`GR-T-134`）：提示词与 `StageDraft`/`TaskDraft` 契约不一致导致 100% 回退（prompt 升 v2）；`planning_traces.provider` 超 32 字符使整条 trace 被回滚。另修评测脚本读不到环境（`Settings()` → `Settings.from_env()`）。
- 按官方 JSON Output 约束再收紧一轮（`D-2026-11-13-03`，`GR-T-135`）：官方 `response_format.type` 仅 `text`/`json_object`，`/chat/completions` 无 `json_schema`（`strict` 只在工具调用里），故按文档补 `max_tokens` 与「空/截断输出重试一次」。
- 把真实链路推进到「确认应用」（`D-2026-11-13-04`，`GR-T-136`/`GR-T-137`）：`max_tokens` 提到 16384、**关闭 thinking**（`reasoning_effort=none`）、`length` 改为快速失败；prompt 明确 UPDATE 语义；并修掉一个既有缺陷——`_apply_commands` 读不存在的 `command["before"]`，**UPDATE 命令此前从未被成功应用过**（确定性 planner 只产 KEEP/CREATE 把它遮住了），同时给确认失败的兜底 `except` 补了异常日志。
- 现状快照：后端 `pytest -q` → **197 passed**（评测集扩充后）；真实评测 v1（3 例 × 5 轮）**15/15 达标、0 回落、平均 2.77 s**；评测集 v2（10 例 × 3 轮，`D-2026-11-13-05`）**30/30 结构合法、30/30 过全部断言、0 回落、平均 2.80 s**；真实 ADJUSTMENT 方案（22 条命令 / 18 条 UPDATE）确认 `APPLIED`、`sv-5 → sv-6`、19 个任务 ID 全保留。覆盖率复测 `2806 / 167 / 94%`。
- 真实评测证据：[`docs/testing/evidence/2026-11-13/real-provider/`](testing/evidence/2026-11-13/real-provider/README.md)（v1 5 份 + v2 3 份原始报告、确认链记录、护栏验证、评测集 v2 口径与聚合）；**样本量只作可行性与语义护栏证据，不作质量结论**。
- 已完成任务护栏补测（`GR-T-138`）：真实模型 ADJUSTMENT 方案 13 条命令，唯一 `COMPLETED` 任务被 `KEEP`（模型自写理由）、`COMPLETED_TASK_MUST_KEEP` 违规 0、确认 `APPLIED`、回读 `statusKept`/`titleKept` 均真、`sv-4 → sv-5`。证据：[`completed-task-guard.md`](testing/evidence/2026-11-13/real-provider/completed-task-guard.md)。同页 `README.md` §5 两处与代码不符的表述（`max_tokens=4096`、`length` 也重试）已订正。
- 生产/共享环境 BLOCK 不变；本机开发四闸状态不变。
- 质量口径 v1 断言全量 + 10 轮分布 + 提示词 v2.3（`GR-T-142`/`-143`，`D-2026-11-13-08`/`-09`，用户批「继续做」）：评测集 v3 在全部 10 例启用 Q1/Q2/Q3；`design_plan` 容量感知修复兜底按构造违反 Q1 的缺陷（harness 不变量恢复）。10 轮分布（v2.1）：**88/100 行**、失败全为 Q1（empty-goal 9/10 max 1.60、tight 3/10 max 1.67）、Q2/Q3 零违规、回退 1/100；确定性对照 10/10 全过但 crowded 快照下不新增任何任务（结构上限/内容下限）。提示词 v2.2（周预算流程，tight 3 败→0 败但回退 6 次）→ **v2.3**（禁预算外溢字段，回退压回 1/100，tight 修复保持，**9/10 用例 10 轮全过**）；empty-goal 三版均 7–9/10 败，「截止日期×目标体量」物理冲突的行为局限，升级 Q1 为校验拒绝需用户批准。后端 **201 passed**、覆盖率 **2836/169/94%**，冻结口径随本批第三次整体移动（论文线同批，docx 第三批手术后 Word 实测 **39 页 / 19 表 / 5 图**）。证据：[`eval-set-v2.md` §9/§10](testing/evidence/2026-11-13/real-provider/eval-set-v2.md)。

## 9. 2026-11-14 注记

- `#188`（`ef6ab88`，深色主题与语义色体系写入设计台账、论文与答辩材料）、`#189`（`b53e501`，第五轮深色主题与 `docs/testing/evidence/2026-11-14/round5-dark/` 证据）、`#190`（`8099ecb`，空态分隔线清理）均已 squash 合入，`main` 上 CI run `43569497801` 双绿。本页 §1 快照、`HANDOVER` §0/§6/§9/§10、`TASK_LEDGER`、`handover-kickoff`、`delivery-checklist` 的基线哈希统一到 `8099ecb`；测试计数按 2026-11-14 实测对齐为后端 `201 passed`（25 个测试文件）、前端 `24 文件 / 151 用例`，docx 因增补深色主题段重生成后为 `40 页 / 21629 字 / 19 表 / 5 图`；历史时点记录保留原数字不改写。
- `#179`（`3072bc8`，把交接手册与台账对齐到 #178）与 `#180`（`a5e2792`，质量断言全量 + 10 轮分布 + 确定性对照 + 提示词 v2.3 + 论文/治理同步）均已 squash 合入，CI run `43434906581` / `43445967610` 双绿。本页 §1 两处 `main` 快照、`HANDOVER` §0/§9 与台账 `GR-T-142`/`-143` 由本 PR 对齐到 `a5e2792`；历史时点记录保留原哈希不改写。
- 环境实测（2026-11-14 早）：Docker Desktop 引擎恢复后 5 个 GoalRoute 容器 `Up ... (healthy)`——backend(8000)、db(5432)、redis(6379)、grafana(3000)、frontend-app(8080，容器名 `goalroute-frontend`)；`/api/v1/ready` 返回 `{"status":"ok"}`、`http://localhost:8080/` 返回 200；postgres-exporter / redis-exporter / edge 未起。**前端常驻服务是 `frontend-app`**，`frontend` 只是 `--profile frontend` 下的一次性构建容器。
- 本 PR 为纯治理对齐：只改状态、PR 列与快照事实，不动验收口径、闸门与冻结数字（201 passed / 2836/169/94% / 24 文件 149 用例 / docx 39 页 / 30 路径 36 操作）；生产与共享环境仍 **BLOCK**。
