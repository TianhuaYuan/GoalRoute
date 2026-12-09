# GoalRoute Agent 交接手册

> 接手请先读 [2026-12-06 当前工作树与角色进度](../handoffs/2026-12-06-worktree-sync.md)。2026-12-09 起，该交接里的后端专项分支已并入助手线；§10.8 保留 2026-11-20 的分支记录。本手册下文其余部分保留 11 月的历史背景。

> 面向：从零接手本仓库的 agent 或人。先读本页，再按 §11 看专题文档，不要先翻历史聊天记录。
> 基线：`origin/main` = `74f9276`（完整 `74f927688dfb31779e530bd66d299644d5dc2e05`，2026-11-16，#268 squash）。`GR-T-155` 计划内页面已全部在 `main`：#266 `a88f660`（更安静的外壳、GitHub 式目标页头、登录与今天，浅色与深色）、#267 `fd0672d`（目标列表、新建目标、概览、任务与看板同一页签、执行；另有 390px 账户名、执行记录上下排列、目标页签可滚动、手写 `YYYY-MM-DD`）、#268 `74f9276`（合并前 head `c3cda2ccd60602c9d59fa1be3e53eb5cc4ccc098`；frontend 与 backend 的 GitHub Actions 均为 success。方案预览与确认写入保持不变，并重排方案历史、会话、目标日历（FullCalendar 7）、统计（ECharts 6）、模型配置。390px 下打开「方案历史」或「会话记录」时，该页签在首次绘制和路由变化时自动完整进入视野。演示条里一处小写 “api” 改为 “API”）。临时收口：不新开界面刷新切片，直到程序总负责人恢复。#268 后本机前端 `npm test` 为 31 文件 / 198 用例全过、`npx tsc -b` 通过。后端未在 #268 改动；上次实测仍是 `999612c` 的后端 **224 passed**、覆盖率 **3192/180/94%**、对外 **33 路径 / 40 操作**，本次未再复测，冻结口径不移动。本地检出可能落后于 `origin/main`，不要静默 pull，先用 `git rev-parse` 与 `git status` 核对。此前 `999612c`（2026-11-16 收尾交接：逐页点检 `GR-T-153` 入库后完成全量复核——后端 224 passed、前端 30 文件 195 用例、对外 33 路径 40 操作、运行栈服务 `index-ojc64Slb.js` 全部复验通过）。该提交当日自有六提交：`c06af04` TodayPage 日期漂移修复 → `ec36128` Q1 周容量校验拒绝（`D-2026-11-16-01`）→ `04f2735` 文档对齐与 2026-11-16 证据 → `d9e5fdc` 台账哈希回填 → `856132c` 推送结果记录 → `ea3e830` 运行源切回工作树并复验；其前 `575568b` 为 #264 Card 组件阴影改用 `--gr-shadow-card` 与 `.gr-card` 对齐。其前 2026-11-15 设计批余下链：`be62491` 为 #263 确认条上方留 73px、`983e41e` 为 #262 空态收敛到 `EmptyState`、`ae9f6b6` 为 #261 模型配置热更新 API 客户端测试、`d7468f2` 为 #260 确认条收到 57px 与差异保留项折叠分组、`6b4563a` 为 #259 页面层局部收口与统计页减重、`2a709c2` 为 #258 execution-logs 边界用例、`6dbb6c6` 为 #257 目标页 GitHub 仓库页式页头与六链接 tab、`4c2bd0c` 为 #256 受阻任务不再显示「记录受阻」、`0a35475` 为 #255 表格容器不设 12px 硬约束测试、`26d5499` 为 #254 表头字号回口径、`d5e3b63` 为 #253 全局一致性收口（边框/字号/控件/焦点环/术语）、`a83cfb3` 为 #252 行尾「⋯」菜单（延期到今天/打开任务/记录受阻）、`9a51af8` 为 #251 表体回到 13px、`a54825e` 为 #250「3 天内到期」上海日界、`fbbd20a` 为 #249 设计系统层对齐 Primer、`0297418` 为 #248 跨天提示刷新且列表不重排、`6babe0e` 为 #246 今天页状态句与今天已记汇总、`1522912` 为 #245 登录字段级 aria-invalid、`8bca6ff` 为 #244 答辩脚本按目标分工、`78c4aaf` 为 #243 按日执行记录查询接口、`348c59e` 为 #242 行内记一笔表单化、`32f4d08` 为 #241 按 `27f1176` 重拍 27 张截图、`04a5aef` 为 #240 统计页余下五类组件收敛、`6d40fbf` 为 #239 视图切换 roving tabindex、`819efeb` 为 #238 字号阶梯口径文档；再前 `27f1176` 为 #237 截图重拍清单与状态口径、`205ec79` 为 #233 区分「找不到」与「读取失败」、`17b3225` 为 #235 新增 `/today` 并作为默认落点、`8f76561` 为 #236 交接手册刷新、`ec246d2` 为 #234、`e703d20` 为 #232、`8be7bff` 为 #231、`b49ccd6` 为 #230；再前 `c8e8b52` 为 #226 交接文档刷新、`3bf0209` 为 #225 PR-C 第一批落地、`17e07e5` 为 #224 PR-D 清点、`80e0110` 为 #223 PR-B 文案、`16e4dc0` 为 #222、`27b25cb` 为 #221、`2372bb1` 为 #220 PR-B1 表格自适应、`61d5298` 为 #219、`cdba449` 为 #218、`5e77dd6` 为 #217、`783bcda` 为 #216 PR-A 字号阶梯与默认 6 列、`0845ffe` 为 #213 时区口径；再前 `08b6479` 为 #206 视觉收尾、`2ed185d` 为 #194 模型配置页与运行期热更新、`b53e501` 为 #189 第五轮深色主题与证据入库。本页所有状态都括注实测命令或文档出处；无出处的判断标「未验证」。
> 本页不复制其他文档正文，只给结论、命令和链接。

## 三十秒看完

| 问题 | 答案 |
| --- | --- |
| 这是什么 | 个人学习/个人项目的中长期目标规划与执行系统。模型只读业务数据、产出**待审方案**，用户确认后由后端原子写入 |
| 现在在哪 | `origin/main` = `74f9276`（完整 `74f927688dfb31779e530bd66d299644d5dc2e05`，#268）。`GR-T-155` 计划内页面已合入（#266 `a88f660`、#267 `fd0672d`、#268 `74f9276`），见 §10.7 与 [`ui-refresh.md`](../frontend/ui-refresh.md)。#268 后本机前端 31 文件 / 198 用例全过、`npx tsc -b` 通过；后端 **224 passed**、覆盖率 **3192/180/94%**、对外 **33 路径 / 40 操作** 保持 `999612c` 的上次实测，本次未再复测。栈不变：React 19 + Tailwind 4 + Radix/shadcn + FullCalendar 7 + ECharts 6，无 antd；本轮界面刷新不改后端 API、鉴权与确认写入。此前 `999612c`（2026-11-16 收尾交接：真实 provider UI 点检 9/9、逐页点检 13/13、冻结口径整批移动均已入库并复验；开放 PR 0、当日 CI 全 success；**运行源为工作树**，见 §4.1）。真实模型已接入（DeepSeek `deepseek-flash`，`D-2026-11-13-01`），评测集 v3（10 例六断言全量）+ 质量口径 v1 十轮分布落地，现行提示词 **v2.3**；方案历史页（R11/R5）与会话页（R12）、模型配置页 `/settings/model`（数据库优先于 `.env`，密钥只写不读，保存即时生效、不重启后端）均已上线；第五轮深色主题与语义色 token 已合入（#189，设计决定见 [doc 12](../design/12-visual-and-motion-references.md) §10）。2026-11-15 设计主线：PR-A 字号阶梯与任务表默认 6 列、PR-B1 表格自适应（1024 零横滚）、PR-B 文案、PR-C 第一批（#225 面包屑/圆角/按钮/进度条）与后续收敛（#240 统计页、#253 全局一致性、#262 空态 `EmptyState`、#264 Card 阴影）、PR-D1/D2（#231 焦点环 / #233 找不到≠读取失败）、PR-E1 `/today` 默认落点（#235）及其后续迭代（#242 行内表单、#246/#248 状态句与跨天提示、#252「⋯」菜单、#256 受阻口径）、#249 设计系统对齐 Primer、#257 目标页 GitHub 式页头、#243 后端按日执行记录接口均已合；截图已于 2026-11-15 按 `27f1176` 重拍 27 张（见 [`05-test-evidence-index.md`](../thesis/05-test-evidence-index.md) §3.1 与 §10.6）。2026-11-16 收尾实测（`main`=`999612c`）：后端 **224 passed**（28 文件）、覆盖率 **3192/180/94%**、前端 **30 文件 / 195 用例**、OpenAPI 对外 **33 路径 / 40 操作**；冻结口径已随 `D-2026-11-16-02` **整批移动**到上述实测值（docx 41 页 22103 字 19 表 5 图） |
| 能跑吗 | 能。2026-11-14 早实测 `docker ps`：db / backend / redis / grafana / frontend-app(8080) 5 个容器 Up 且 healthy，`/api/v1/ready` 返回 `{"status":"ok"}`、`http://localhost:8080/` 返回 200；两个 exporter 与 edge 未起。若容器停机：先启动 Docker Desktop，再 `docker compose --profile frontend run --rm frontend npm run build` 与 `docker compose up -d frontend-app`（`frontend` 是一次性构建容器，常驻服务是 `frontend-app`） |
| 主链路通吗 | 通。登录 → 目标 → 方案预览 → 确认写入 → 改任务状态 → 记执行 → 统计/日历 → 看板，2026-11-15 按 `27f1176` 重拍彩排截图（12 张，看板/执行/日历与方案/任务分目标执行）；真实 provider 生成 → 确认 → 追加调整全链 2026-11-13 已实机走通（`real-provider/confirm-chain.md`） |
| 最大的缺口 | ① 容量遵守（Q1）已升级为服务端校验拒绝（`D-2026-11-16-01`，已合入）：empty-goal 类物理冲突场景的模型违规被拒绝并回退确定性 planner，物理放不下时生成 502 带原因——**历史「系统性失败」缺口已闭合，剩余为消融/对比类研究性工作**；② 完整业务联调：接口级证据 + 真实 provider UI 点检（9/9）+ **逐页点检 13/13**（含深色抽检，[`ui-sweep`](../testing/evidence/2026-11-16/ui-sweep/ui-sweep.json)）均已落地，剩余为答辩前的真人走查；③ 消融与其他模型/温度对比未做（分布仅单一配置） |
| 下一步做什么 | 临时收口，停在 `74f9276`。不新开界面刷新切片，直到程序总负责人恢复。下一位程序总负责人从 §10.7 继续，派工只用角色标题（程序总负责人 / 产品文档 / 后端 / 前端 / 测试 / 项目赞助人）。页面范围已落地；余量是打磨与日后审阅。既有阻塞保持：生产与共享环境 BLOCK；真实模型密钥仍由项目赞助人提供；§10.4 两项演示数据仍待审阅。本地检出可能落后于 `origin/main`，不要静默 pull |
| 千万别做什么 | 把前端栈换回 antd；为测试方便关安全开关；随手改论文冻结数字；并行改同一文件 |

---

## 1. 项目是什么

一句话：**用户设定中长期学习目标，系统持久化阶段/任务/执行记录；模型只读最新业务状态，产出待审方案，用户确认后由后端在事务内原子写入。**

| 维度 | 事实 |
| --- | --- |
| 用户场景 | 个人学习、个人项目的中长期规划与执行跟踪。不是团队协作工具，不是通用 TODO，不做社交 |
| 核心链路 | 读取业务数据 → 只读工具查询 → 生成结构化建议 → 展示新增/保留/修改差异 → 后端重校验 → 用户确认 → 事务写入 → 回读核对 |
| 技术栈 | 前端 React 19 · TypeScript · Vite 7 · Tailwind 4 · Radix（shadcn 风格）· motion · FullCalendar 7 · ECharts 6；后端 FastAPI · Pydantic v2 · SQLAlchemy 2 · Alembic；PostgreSQL 16；Docker Compose |
| 不做什么 | 不接付费服务、不部署公网、不做多人协作、不让模型直接改库、不为不同视图存第二份任务数据 |
| 范围基线 | `docs/毕业设计选题报告_v7.docx`、`docs/毕业设计答辩提纲_v7.docx`；改范围必须先问用户 |

核心流程的产品定义见 [00-project-brief.md](../00-project-brief.md) §3–§4，接口定义见 [api-skeleton.md](../design/api-skeleton.md)。

## 2. 交付目标：必须的、论文口径的、加分的

> 本节数字取数时间：2026-11-08，`main` = `bce3121`；A11–A13 视觉验收证据在 [docs/testing/evidence/2026-11-08/redesign/acceptance/](../testing/evidence/2026-11-08/redesign/acceptance/README.md)。

| 类别 | 内容 | 判定标准 | 证据 |
| --- | --- | --- | --- |
| **必须能演示** | 8 分钟主链路：登录 → 三个演示目标 → 看板拖拽 → 执行记录保存 → 方案预览/确认 → 统计/日历 | 在 8080 上按 [defense-8min-script.md](../demo/defense-8min-script.md) 一次跑完，每步有截图或终端输出 | [evidence/2026-11-08/redesign/acceptance](../testing/evidence/2026-11-08/redesign/acceptance/README.md) §3 全通过 |
| **必须能复现** | 冻结口径（`D-2026-11-16-02`，上次整批移动；#266–#268 后未再移动）：后端 `224 passed`、前端 `30 文件 / 195 用例`、OpenAPI 对外 `33 路径 / 40 操作`、迁移单 head `0009`。#268 后本机前端另测为 `31 文件 / 198 用例` 全过、`npx tsc -b` 通过；后端数字未再复测 | 冻结口径以整批移动为准。#268 的前端计数是合入后本机复测，不改冻结口径 | CI run `43812790302`（#265，冻结移动前）；[coverage-baseline](../testing/coverage-baseline.md)。#268 的 frontend 与 backend GitHub Actions 均为 success（本次文档同步未记 run id） |
| **论文口径** | docx `41 页 / 22103 字 / 19 表 / 5 图`（2026-11-16 数字口径移动后 Word COM 重算统计并刷新域）；论文与答辩材料引用同一组数字 | 论文线确认后全仓一致，[PROJECT_STATUS](../PROJECT_STATUS.md) §1 | `docs/thesis/GoalRoute-毕业设计论文.docx` |
| **加分项（不作为验收门槛）** | 单机监控栈（Prometheus/Grafana/Loki + 4 条告警）、备份恢复演练（RTO 3.79 s）、边缘限流/安全头、性能基线、315 任务规模、8 条并发用例 | 有命令与真实输出即可，不承诺生产级 | [delivery-checklist](../demo/delivery-checklist.md) §3；[evidence 目录](../testing/evidence/) |
| **明确不承诺** | 生产可用性、真实模型生成质量、浏览器 E2E 自动化入 CI、A11 人工视觉复核（除已留证据页） | 一律按 `Not Verified` / `BLOCK` 写 | [delivery-checklist](../demo/delivery-checklist.md) §6 |

## 3. 开发进度（按功能域）

分级：**A** 已做完、有自动化测试 + 实机证据，能演示；**B** 有代码、未验收（缺 UI 或人工/视觉验收）；**C** 只有设计文档；**D** 明确没做。

| 功能域 | 级别 | 已到哪一步 | 证据指针 |
| --- | --- | --- | --- |
| 账号、会话、CSRF、按用户隔离 | **A** | 注册/登录/退出可用，跨账号返回 404 | `backend/tests/api/test_auth_goals.py`、`test_security_negative.py`；`rehearsal-00-login.png` |
| 目标创建/编辑/筛选/详情 + 变更审计 | **A** | 编辑带来源版本；审计时间线可读 | `test_auth_goals.py`；`GoalDetailPage.tsx` + `GoalDetailPage.test.tsx` |
| 阶段与任务、状态机、版本冲突、标题行内编辑 | **A** | 受控转换 + `sourceVersion`；#158 | `test_tasks_execution.py`；`TasksPage.tsx`、`test_tasks_execution.py` |
| 看板（四列，改状态不存第二份数据） | **A** | 拖拽后列内移动 + 成功提示 | `rehearsal-02/03*.png`；`BoardPage.test.tsx` |
| 执行记录 + 24h 限窗更正 + 审计 | **A** | 保存后表格 4→5 行 | `test_tasks_execution.py`；`rehearsal-04/05*.png` |
| 方案生成 → 差异预览 → 编辑/拒绝 → 确认原子写入 | **A** | 幂等、并发互斥、崩溃恢复收敛 | `test_planning_proposals.py`、`test_confirm.py`；`rehearsal-07/08*.png` |
| 统计、日历投影、提醒（逾期/临期） | **A** | 同一份任务数据派生；U-08 阈值 3 天 | `test_tasks_execution.py`；`rehearsal-06*.png` |
| 仪表盘 `/dashboard` | **A** | A11 已由 #170 修复：指标区改 5 列栅格，`总进度` 独占 2 列（448px）与全页唯一 28px，其余三项 20px/500 | `dashboard-1440-a11.png`；[acceptance README](../testing/evidence/2026-11-08/redesign/acceptance/README.md) §1 |
| 智能体会话 API（R12） | **A** | 建表 + 接口 + 测试齐；#178 已补前端页 `/goals/:goalId/sessions`（只读正文 + 追加消息） | `test_agent_sessions.py`；`backend/app/api/routes/agent_sessions.py` |
| 规划轨迹 API（R5） | **A** | 只读六步轨迹，生成阶段零写入；#178 已在方案历史页按需读取 | `routes/planning.py`；`test_requirement_gaps.py` |
| 方案/拒绝历史 | **A** | #178 已补独立历史页 `/goals/:goalId/proposals`（只读回看） | [delivery-checklist](../demo/delivery-checklist.md) §3 |
| 真实模型 provider | **A**（结构）/ **B**（质量分域） | **已接入**（DeepSeek `deepseek-flash`）：评测集 v3 全断言下三版提示词各 10 轮，结构合法 300/300、Q2/Q3 零违规、回退 ≤1%；确定性对照 10/10（结构上限/内容下限分工）。分域局限：empty-goal 类 Q1 系统性失败（9/10，提示词层修不掉）；消融与跨模型对比未做 | `backend/app/services/providers.py`；[real-provider 证据](../testing/evidence/2026-11-13/real-provider/README.md) §7 |
| 模型配置（页面 `/settings/model`，运行期热更新） | **A** | #194 上线：`GET/PUT /api/v1/model-settings`、`POST /api/v1/model-settings/test-connection`；逐字段「数据库非空值 > `.env` > 默认」，显式 `mock` 覆盖 `.env=openai`；密钥 Fernet 加密、只返回掩码与 `apiKeyState`，解不开时 `apiKeyState=undecryptable` 且生成回落确定性 planner；变更写 `model_settings_audits`；保存后下一次生成即生效，无进程缓存、在途请求用快照 | `test_model_settings.py`；[设计说明](../design/model-settings.md)；`ModelSettingsPage.tsx` + `ModelSettingsPage.test.tsx` |
| 监控栈（Prometheus/Grafana/Loki + 4 告警） | **B** | 本机单实例跑通，无长期存储与值班 | `docker-compose.yml` `observability` profile；`infra/prometheus/alerts.yml` |
| 边缘安全（限流、体积、安全头） | **B** | profile 可用，未压测、无容量基线 | `infra/nginx/`；[operations](../dev/operations.md) |
| 备份与恢复 | **A**（脚本级） | 每日 02:30 计划任务、保留 7 份、演练 RTO 3.79 s | `scripts/backup.ps1`、`restore.ps1`；[delivery-checklist](../demo/delivery-checklist.md) §3 |
| 浏览器 E2E 自动化入 CI | **C/D** | 只有一次性 Chrome headless + CDP 取证，CI 未接入 | acceptance README 开头测量方式 |
| 生产/共享部署 | **D（BLOCK）** | 缺主机、域名/TLS、密钥托管、容量评估 | [PROJECT_STATUS](../PROJECT_STATUS.md) §2 |
| 多人协作、移动端、消息推送 | **D** | 不在 v7 范围内 | [00-project-brief](../00-project-brief.md) §4.3 |

判断规则：只有「A + 证据链接」才算做完；`B` 不要写成“已完成”；`C` 不要据此排期。

## 4. 环境怎么起（clone → 8080）

前置：Docker Desktop 已启动；`8000`、`8080` 空闲；`5432` 被占用时改 `POSTGRES_HOST_PORT`。

```powershell
git clone https://github.com/TianhuaYuan/GoalRoute.git
Set-Location GoalRoute
Copy-Item .env.example .env
# 编辑 .env：POSTGRES_PASSWORD 改成自己的本地口令（必改）
docker compose up -d db backend
docker inspect --format '{{.State.Health.Status}}' goalroute-db   # healthy
docker compose exec -T backend alembic upgrade head
docker compose exec -T backend alembic current                    # 0009_model_settings_audit (head)
Invoke-RestMethod http://127.0.0.1:8000/api/v1/ready              # {"status":"ok"}

docker compose --profile frontend run --rm frontend npm ci
docker compose --profile frontend run --rm -e VITE_DATA_SOURCE=api frontend npm run build
docker compose up -d --force-recreate frontend-app                # 打开 http://127.0.0.1:8080/login
```

| `.env` 键 | 何时必须改 | 说明 |
| --- | --- | --- |
| `POSTGRES_PASSWORD` | **必改** | 数据卷已存在时必须与建卷时一致；换口令只能 `down -v`（会清库） |
| `POSTGRES_HOST_PORT` | `5432` 被占用改 `5433` | 容器内仍是 5432，`DATABASE_URL` 不用动 |
| `DEMO_DATA_ENABLED` | 需要演示数据时改 `true` | 打开后暴露两个**写**接口；公开环境必须 `false` |
| `MODEL_PROVIDER` / `MODEL_API_KEY` 等 | 接真实模型时 | 留空 = 确定性 provider，无 key 也能跑通；**优先在 `/settings/model` 页面配，保存即生效**，改 `.env` 才需要 `--force-recreate`；当前本机已配 DeepSeek key，诊断 `effective=openai`、`fallback=false` |
| `GRAFANA_ADMIN_PASSWORD` | 仅 `--profile observability` | 其余场景留占位值 |
| `SESSION_COOKIE_SECURE` | 一般不动 | 默认 `true`；`localhost` 属安全上下文，不受影响 |

演示数据：`demo@goalroute.dev / DemoPass123!`；种子脚本写 1 目标/2 阶段/5 任务/1 待审方案，页面「填充演示数据」= `POST /api/v1/demo/seed` 另写 2 目标/12 任务/4 条执行记录。`reset` 只删标题以 `演示 · ` 开头的目标；种子脚本那条是「演示：三个月掌握 Python 基础」（**全角冒号、不带 ` · ` 前缀，reset 不会删它**），所以 `reset` 后是 **1 目标 / 5 任务 / 1 待审**，`reset + seed` 后才是 **3 目标 / 17 任务 / 1 待审**。细节见 [docs/dev/docker.md](../dev/docker.md)。

**一台机器只保留一个活动工作树**：容器名固定 `goalroute-*`，多工作树会互相接管容器；切换前用 `docker compose config` 确认挂载路径。

### 4.1 运行源是哪一棵树（2026-11-16 更新）

- **`D:\Project\graduation project\GoalRoute` 已于 2026-11-16 完成对齐**：工作区残留的模型配置草稿（已被 #194/#261 以演进版合入主干）经 `git stash push -u` 备份后丢弃，`git switch main` + `git merge --ff-only origin/main` 快进 82 个提交到 `575568b`，当日后续提交（含 #265 合入）继续快进到 `999612c`；工作树干净，本地仅 `main` 一个分支。陈旧分支 `feat/model-settings-hot-reload`（内容已由 #194 合入）与 `fix/pool-burst-headroom`（已 squash 合入为 #192 `f5558ed`，diff 逐字节一致）已删除。备份：仓库 `stash@{0}` + 工作区外 `D:\Project\graduation project\GoalRoute-backup-align-20261116\`（22 个未跟踪文件副本与补丁）。
- **容器运行源已于 2026-11-16 11:20 切回 `D:\` 树**（`docker inspect goalroute-backend` → `D:\Project\graduation project\GoalRoute\backend -> /app`；`goalroute-frontend` 挂 `...\GoalRoute\frontend\dist`），做法：`docker compose up -d --build backend` → `docker compose --profile frontend run --rm frontend npm run build` → `docker compose up -d frontend-app`。容器内 `app/services/planning.py` 含 `_validate_weekly_capacity`（Q1 已在运行栈生效）；`/api/v1/ready` 200、OpenAPI 35/42（含 demo，对外 33/40）。切换后真实 provider UI 点检重跑 **9/9**（证据 [`ui-check/post-switch/`](../testing/evidence/2026-11-16/ui-check/post-switch/ui-check.json)）；口径差异：确认成功文案在新包为「已应用确认：…」（旧包为「已确认」），脚本断言已随之更新。临时克隆 `C:\Users\Tianhua\Documents\Trae-CN\temp_20261114_05\GoalRoute-work`（`78c4aaf` #243）已不再被任何容器挂载，但其 1 个未提交改动（`backend/tests/api/test_execution_logs_range.py`）仍在——**可能有会话在用，不要动它**。
- **从 `D:\` 树跑验证**（2026-11-16 反复实测可行，不动运行栈）：后端 `docker compose run --rm --no-deps backend python -m pytest -q`（一次性容器，**224 passed**；加 `--cov=app --cov-report=term` 为 `3192/180/94%`，约 95s）；前端本机 `npm test`（`node_modules` 已装，**30 文件 / 195 用例**，约 21s）。`git fetch` 曾在本会话被沙箱拦截，但 15:2x 的收尾复核里 `git fetch` / `gh run list` 均正常；若再遇拦截，先在自己的终端 `git fetch origin` 核对。
- **给接手人**：跑 `docker compose up` / `restart` 前先想清楚容器接管问题（§5 坑 4）；运行实例已挂在 `D:\` 树，重建步骤同 §4.1 第二条（backend `--build`、前端一次性构建后重建 `frontend-app`）。切换前那棵树里的临时克隆会话若仍在，不要动它的工作区。

## 5. 最容易踩的坑（原五条 + 2026-11-14 新增三条 + 2026-11-15 新增五条）

| # | 坑 | 症状 | 原因 | 正确做法 |
| --- | --- | --- | --- | --- |
| 1 | 改 `.env` 后 `restart` | 变量改了但行为不变（演示接口仍 404、模型仍走 mock） | `restart` 复用原容器环境，不重读 `.env` | `docker compose up -d --force-recreate <service>`；改代码才用 `restart backend`（uvicorn 无热重载）。模型配置优先用页面 `/settings/model`（保存即生效），不必改 `.env` |
| 2 | 把 `VITE_DATA_SOURCE` 当运行期开关 | 只重启容器，页面仍连旧数据源 | 它是 **构建期**常量，已烘进 `dist` | 改完必须 `npm run build` 再重建 `frontend-app`；验证看登录页「数据源：真实 API」 |
| 3 | 测出认证用例大面积红就关安全开关 | 一堆 401/403，`SESSION_COOKIE_SECURE=false` 后“修好” | 测试客户端不是 HTTPS 上下文；不变量应在测试侧固定 | 在 `backend/tests/conftest.py` 固定策略，**不改**默认值；`localhost` 本来就不受影响 |
| 4 | 在多个工作树里起容器 | 改 A 工作树的代码，B 工作树的页面变了；或挂载路径指向别处 | compose 项目名与容器名固定，后起的覆盖先起的 | 一台机器只留一个活动工作树；切换前 `docker compose config` 核对挂载路径 |
| 5 | 把 nginx 上游写成变量 | `proxy_pass $backend` 后 502 / 解析失败 | nginx 在解析阶段不解析变量里的主机名 | 在 `infra/frontend/nginx.conf` 用静态上游名 `backend`，不要变量化 |

其他已付过代价的记录：

| 坑 | 事实 |
| --- | --- |
| 前端曾用 antd，后整套换掉 | 现在 `package.json` 无 `antd`、无 `@ant-design/*`，`from 'antd'` 引用为 0（本次实测）；`AGENTS.md` 当前技术基线已写成 Tailwind CSS 4 + Radix，与 `package.json` 一致。历史 ADR、台账和证据里的 antd 描述仍是当时记录 |
| `demo@goalroute.local` 被拒 | 保留域名过不了请求校验，统一用 `demo@goalroute.dev`（`scripts/seed/seed_demo.py`） |
| 超时判定用墙钟 | 系统时钟回退会击穿超时；#159 改为进程内单调护栏并记录墙钟回退（`28f9f13`） |
| 「今天」有两种口径 | 同一提交本机全绿、CI 在 UTC 16:00 之后必红（`overdueTasks=3`）：stats/calendar 按 `Asia/Shanghai` 取当天，dev planner 用的却是容器 `date.today()`（UTC）。已统一为 `datetime.now(ZoneInfo("Asia/Shanghai")).date()`（`D-2026-11-15-01`，PR #213 `0845ffe`）；该时段（上海 00:00–08:00）任何 PR 都可能被这条打红，先核对口径再怀疑业务逻辑 |

本轮（2026-11-14 收尾）实测新增的三条，现象 / 根因 / 规避：

| 坑 | 现象 | 根因 | 规避 |
| --- | --- | --- | --- |
| 工具会话写不进 `D:\Project` | 覆盖已有文件正常；**新建文件**在 `D:\Project`、`D:\`、甚至 `C:\Users\<用户>\Documents` 全部 `ACCESS DENIED`。于是 `git commit` / `git switch` / `git fetch` 失败（建不了 `.git/index.lock`、`refs/*`、pack），而 `git status` 正常（只刷新既有 `index`）；换 `Start-Process` 起子进程一样被拒 | 工具侧受限令牌的写白名单（只允许 `C:\Users\<用户>\Documents\Trae-CN\temp_*` 等目录新建文件），**与 ACL、杀毒、磁盘满、文件锁都无关**（`D:\Project` 的 ACL 为 `Authenticated Users: Modify`、无 Deny；Defender 受控文件夹访问为关） | 在白名单目录（如 `C:\Users\Tianhua\Documents\Trae-CN\temp_*`）建临时克隆，把改动复制过去提交推送；或把 `D:\Project` 加进工具可写目录。`git fetch` / `reset --hard` 在自己的终端执行 |
| `GH_TOKEN` 挡住 `gh` | `gh pr view/list` 对私有库 `TianhuaYuan/GoalRoute` 直接 404（或报 `Could not resolve to a Repository`），`gh auth status` 却显示已登录 | 会话环境变量里的 `GH_TOKEN` 是 `ghu_` 应用令牌，对该私有库无权限，且优先级高于 keyring | 先 `$env:GH_TOKEN=$null; $env:GITHUB_TOKEN=$null`，改用 keyring 里的 `gho_` 账号令牌（repo scope）再执行 `gh`；**每条命令都要清，shell 状态不跨命令保留** |
| `DEMO_DATA_ENABLED` 与一键还原 | 演示接口 404；改了 `.env` 行为不变；或 `reset` 后目标数是 1 不是 0 | 开关现为 `true`，`/api/v1/demo/reset`、`/api/v1/demo/seed` 才注册；`restart` 复用原容器环境不重读 `.env`；`reset` 只删 `演示 · ` 前缀，不删种子脚本的「演示：三个月掌握 Python 基础」（全角冒号、无前缀） | 改 `.env` 后 `docker compose up -d --force-recreate backend`（不是 `restart`）；口径：`reset` → **1 目标 / 5 任务 / 1 待审**，`reset + seed` → **3 目标 / 17 任务 / 1 待审** |

2026-11-15 设计批实测新增的两条，现象 / 根因 / 规避：

| 坑 | 现象 | 根因 | 规避 |
| --- | --- | --- | --- |
| squash 完不等于合并完 | `gh pr merge --squash` 返回 0、PR 显示 Merged，但本地 `main` 仍停在旧提交，后续提交基于旧基线；本次 #224 就踩到过一次 | `--delete-branch` 会切回 `main` 并尝试快进，但远端已变、本地引用也可能滞后；退出码 0 只代表 API 调用成功，不代表本地工作区已更新 | 合并后**双证**：`git ls-remote origin main`（远端 SHA）与 `gh pr view <n> --json state,mergeCommit`（PR 状态 + squash 后 SHA）互相印证，再 `git pull --ff-only`，最后用 `git rev-parse --short HEAD` 确认本地 HEAD 等于远端；只看到「Merged」不算收尾 |
| 表格最小宽写死会让减列白减 | PR-A 把默认列从 10 收到 6，但 1024 仍是表 976 / 容器 718（+258），减掉 4 列宽度几乎没变；用户看到「列少了反而更挤」 | 总宽被写死在调用侧（`scroll={{ x: 976 }}`），列显隐只影响渲染，不参与最小宽计算 | 总宽由**当前可见列**求和得出：`DataTable` 内部 `minTableWidth = 勾选列 + Σ(可见列 width ?? minWidth)`，自适应列只给 `minWidth: 172` 不写死宽（`DataTable.tsx:111-116`、`TasksPage.tsx:326-328`）。验收口径是 `containerScrollWidth === containerClientWidth`，不是「看起来还挤」 |

2026-11-15 D1（焦点环）踩出的两个 Tailwind v4 坑，现象 / 根因 / 规避：

| 坑 | 现象 | 根因 | 规避 |
| --- | --- | --- | --- |
| `outline-none` 配 `outline-2`：只写宽度不写 style | class 串里 `outline-2` 清清楚楚，DOM 上 `:focus-visible` 也命中了，但截图里没有环；computed 是 `outline-style: none`、`outline-width: 2px`，环等于不存在 | Tailwind v4 的 `outline-2` **只写 `outline-width`**，`outline-none` 又显式写 `outline-style: none`；宽度非 0 但样式为 none 时浏览器不渲染任何轮廓 | 宽度、样式、颜色三件套一起写（`outline-2 outline-solid outline-ring`）；验收只看 computed 的 `outline-style` 与 `outline-width` 两个值，别用「class 在不在」当证据 |
| 全局 `:focus-visible` 是无 layer 规则，会盖过 utilities | 焦点工具类加上去了却不生效，devtools 里被划掉；改宽度/颜色怎么调都没反应 | `index.css` 里的全局 `:focus-visible` 未放进 `@layer`，层叠优先级高于 `@layer utilities` 里的工具类 | 焦点工具类必须带 `!`（`outline-2! outline-ring!`），或把全局规则移进 `@layer base`；改完同样用 computed style 复核 |

2026-11-15 环境实测新增一条（下一个 agent 会踩）：

| 坑 | 现象 | 根因 | 规避 |
| --- | --- | --- | --- |
| git 全局代理 `127.0.0.1:7890` 不可用 | `git push` / `git fetch` 报 `Failed to connect to github.com port 443 via 127.0.0.1`（或 `Could not resolve proxy`），但同一台机器 `gh` 直连正常 | `git config --global http.proxy` 指向本机代理端口，代理进程当晚没起；git 只走配置的代理，失败就终止，不会自动回落直连（实测 7890 / 10809 均无监听，443 直连可达） | 单次绕过：`git -c http.proxy= -c https.proxy= push`（fetch 同理），或改走 SSH remote。**不要**为此改掉全局代理配置（代理恢复后还要用），也不要把 `-c` 写死进脚本 |

2026-11-15 新增一条文档纪律（不是代码坑，但当晚踩了两次，代价是论文与交接手册同时写错状态）：

| 问题 | 现象 | 根因 | 规避 |
| --- | --- | --- | --- |
| 状态类表述没有时间锚点 | 论文 5 处写「焦点环修复未合入」，而 #231 早已合入；交接手册刚写「PR-D2 / PR-E 未做」，几十分钟内 #233、#235 就合了。下一个 agent 无法判断这句话是否还有效 | 写的是「当前状态」却没写「截至哪天、依据哪个 PR」；状态变化后也没人回头改 | 凡是 `未做 / 待修复 / 未合入 / 未开始 / 待收口` 的段落，必须写成「截至 YYYY-MM-DD，…（依据 PR #nnn 或证据文件）」；状态变化时在**同段追加事后批注**、原文保留，不要只改数字或整段抹掉 |


## 6. 不可回退的边界

这些不是建议，是已经定过、付过代价的结论。要改先问用户，并说明为什么原结论失效。

| 边界 | 为什么定成这样 | 当初的代价 | 怎么自查 |
| --- | --- | --- | --- |
| **前端栈锁定**：React 19 + Vite 7 + Tailwind 4 + Radix + FullCalendar 7 + ECharts 6 | ADR-0001 D2；全部业务页与设计 token 都按这套实现 | 曾整套重写一次（`be64b2b`，主题/动效/组件全换现成方案）；再换一次等于重做前端 | `frontend/package.json` 依赖清单 |
| **antd / `@ant-design/pro-components` / Umi 不许回来** | 与 Tailwind + Radix 体系冲突，会同时存在两套样式与两套组件语义 | 已经付出一次全量替换成本；历史文档里的 antd 描述是残留，不是依据 | `Select-String -Path frontend/src/**/*.ts* -Pattern "from 'antd'"` 应为 0 |
| **字号只用 token 阶梯**：12 / 13 / 16 / 20 / 24 / 28（PR-A #216 后 14 档换成 24 档），禁止 15 / 17 / 18 / 26 等中间值，也不再补 34px 档 | #175 把 `--text-*` / `--gr-text-*` 定在六档；#216 保留六档、把 14px 换为 24px 并用于板块标题（`--text-3xl` 与 `.gr-metric` 都是 28px）。没有 antd，也没有 `ConfigProvider` | tasks 页曾出现 2 个 10px 排序箭头，改 12px 后才通过；看板列头由 13px/600 改为 16px/600，与 12px hint 拉开 | `frontend/src/index.css`；`frontend/src/theme.hierarchy.test.ts` 锁定阶梯，并断言不含 `ConfigProvider` / antd；[05-visual-direction](../design/05-visual-direction-and-tokens.md) |
| **不引入新的动画库、不引入网络字体** | `motion` + `tw-animate-css` 已够用；网络字体在离线答辩环境不可用，且有隐私与首屏成本 | 字体走系统栈（`theme.tsx` 的 `fontFamily` / `fontFamilyCode`）；换字体会让全部截图证据失真 | 新增依赖必须能对应明确需求；`index.css` 不应出现 `@import url(...)` |
| **安全默认不许为测试降级**：`SESSION_COOKIE_SECURE`、CSRF、账号隔离、`DEMO_DATA_ENABLED=false` | 这些是产品红线，不是环境变量便利项 | ① 测试曾被 Secure cookie 打红，正确修法是 conftest 固定策略；② CSRF 非 ASCII 曾 500，是真实漏洞修复 | `backend/tests/conftest.py`、`test_security_negative.py` |
| **已冻结数字不许随手改**：`224 passed`（2026-11-16 Q1 容量校验 +5；此前 214→201→200→197→165）、`3192 语句 / 180 missed / 94%`（此前 2836/169→2806/168→2177/197）、`30 文件 / 195 用例`（2026-11-16 本机与 CI 实测；此前 26/163→25/158→24/151→20/129；#268 合入后本机再测为 31 文件 / 198 用例，本次不移动冻结口径）、`33 路径 / 40 操作`（此前 30/36）、docx 页数与表图数按最近一次重生成实测（2026-11-16 为 `41 页 / 22103 字 / 19 表 / 5 图`；此前 40 页 / 22073 字） | 全仓多处引用，论文与答辩按同一口径；2026-11-13 经用户批准整体移动（论文 md 线同批），2026-11-14 因深色主题与空态用例把前端 149→151、模型配置 +7 到 158，2026-11-15 设计批（PR-A/B1）把前端 158→163（+1 文件 / +5 用例）；之后再改仍需论文线与工程线一起动 | 曾整轮统一刷新（#160/#161）；2026-11-13 第二、三次整体移动（接入真实 provider + 评测集 v2 + 质量口径 10 轮分布）；2026-11-14 收尾对齐与模型配置（#194）；2026-11-15 PR-A/B1/PR-C/PR-D（#216–#224） | `grep -r "201 passed\|158\|30 路径"` 应一致；历史时点记录保留原数字 |
| **单一任务数据源**：看板/日历/统计都从同一份任务表派生 | 需求 §4.1 明确“不得为不同视图维护互相矛盾的任务副本” | 看板改状态复用 `PATCH` + `sourceVersion`（#99），没有另存副本 | 新增视图时先问：数据从哪来，写回走哪个接口 |
| **模型不得直接改库；未确认/校验失败数据不变** | 核心流程就是“待审方案 + 用户确认” | 确认链路补了幂等、锁、崩溃恢复测试（`test_confirm.py`） | 涉及写入的 PR 必须覆盖失败路径用例 |
| **生产/共享环境保持 BLOCK** | 缺主机、TLS、密钥托管、容量评估 | 本机能跑 ≠ 可上线；越权宣布会造成交付事故 | 文档里出现“已上线/生产可用”即为错误 |

### 6.1 主题与语义色 token（2026-11-14 深色主题起）

| 问题 | 答案 |
| --- | --- |
| 在哪 | `frontend/src/index.css`：`:root` 是浅色，两段 `.dark` 分别是第一层 shadcn 语义变量与第二层 `--gr-*` 覆盖；切换逻辑 `frontend/src/theme.tsx`（`localStorage['goalroute-theme']`，首次访问读 `prefers-color-scheme`，写 `<html data-theme>` 与 `.dark`）；入口在 `AppShell.tsx` 顶栏图标与用户菜单 |
| 怎么改 | 先定职责（正文 / 次要 / 语义 / 轮廓 / 装饰）→ 套档位（7:1 / 4.5:1 / 4.5:1 / 3:1 / 1.5:1）→ 改 token。页面只用 `var(--gr-*)` 或语义类，不写 `bg-white`、`#fff`；语义色必须同时给文字、底色、边框三件套；底色用 `color-mix` 混卡片色，不写死十六进制 |
| 改完查什么 | ① `npm test`：`theme.test.tsx` 覆盖切换、持久化与首次跟随系统；② 硬编码扫描为 0；③ 在 `docs/testing/evidence/2026-11-14/round5-dark/` 跑 `node contrast.mjs`（应 26/26）与 `node capture.mjs` 出图；④ `git diff` 确认 `:root` 既有取值未改（只新增 token 定义），浅色仍对照 2026-11-08 acceptance 九页 |
| 不要做 | 不引主题库、不加第三主题、不在业务页散落开关、不用 `filter: invert` 自动反色、不为深色改布局 |

```powershell
Get-ChildItem frontend/src -Recurse -Include *.ts,*.tsx,*.css |
  Select-String -Pattern "bg-white|text-black|bg-gray-|bg-neutral-|bg-slate-|#fff" |
  Where-Object { $_.Path -notmatch 'index\.css' }
```

设计依据与档位表见 [12-visual-and-motion-references](../design/12-visual-and-motion-references.md) §10。注意：`index.css` 顶部三层明度的注释还是旧值（`16191f` / `1f232b`），以 `.dark` 实际值 `1c2029` / `262b35` 为准。

## 7. 一次改动的完整生命周期

| 阶段 | 动作 | 命令 / 判据 |
| --- | --- | --- |
| 0 对齐 | 拉最新、确认工作区干净、确认基线 | `git fetch origin`；`git rev-parse --short origin/main`；`git status --short` |
| 1 开分支 | 从最新 `origin/main` 开短分支 | `git switch -c fix/<scope>-<short> origin/main` |
| 2 改 | 只改本任务相关文件；补成功与失败路径测试；同步受影响文档 | 不并行编辑同一文件；不动 `docs/thesis/`、`docs/demo/` 正文 |
| 3 本地验证 | 后端全量 + 静态检查；前端单测 + 构建；必要时迁移/接口手测 | 冻结口径仍是 `pytest -q` → `224 passed`、`npm test` → `30 文件 / 195 用例`（`999612c` 整批移动，#266–#268 后未再移动，后端未再复测）。#268 合入后本机前端复测为 `31 文件 / 198 用例` 全过、`npx tsc -b` 通过。`ruff`/`mypy` 的上次结果见 §9 `999612c` 行 |
| 4 提 PR | 说明“做了什么 / 怎么验证 / 未做什么 / 影响数字吗” | `gh pr create`；未跑的验证必须写出来 |
| 5 等 CI | `backend` 与 `frontend` 两个 job 都绿 | `gh pr checks --watch`；红了一律不合 |
| 6 合并 | squash 合并、删远端分支；**合并后双证**：远端 SHA 与 PR 状态互相印证 | `gh pr merge --squash --delete-branch` → `git ls-remote origin main` + `gh pr view <n> --json state,mergeCommit` → `git pull --ff-only`；退出码 0 与「Merged」都不等于本地已更新（§5 squash 坑） |
| 7 收尾 | 回填台账/状态页；新增证据放 `docs/testing/evidence/<日期>/`；数字变了同步全仓与论文线 | 见 §8 |

**当前位置的实例（本次交接包就是按这个流程做的）**：从 `origin/main`（`b035edc`）开 `docs/agent-handover`；只新增 `docs/ai/HANDOVER.md` 与 `docs/ai/handover-kickoff.md` 两个文件；本地不涉及代码与测试改动，因此验证项是“链接可达、命令可复制、数字与 §9 快照一致”；PR 说明写明“不改任何代码、不动论文与答辩材料”；CI 双绿后 squash 合并。

## 8. 什么样的产出算合格

| 要求 | 具体做法 | 不合格的样子 |
| --- | --- | --- |
| 文档与实现同步 | 改了接口/字段/启动方式，同一 PR 内更新对应文档 | 代码改了，文档仍写旧命令或旧字段 |
| 结论必须可验证 | 写“跑了什么命令、看到什么输出”，或给证据文件路径 | “已完成”“已优化”“应该没问题” |
| 验证要有证据 | 测试输出、截图、JSON 度量、CI run id，落到 `docs/testing/evidence/<日期>/` | 只在对话里说“测过了” |
| 会变的数字用近似值 | 构建体积、依赖数等写成“约 …，以实测为准”；冻结数字除外 | 写死一个当天碰巧测到的精确值 |
| 决策落盘 | 产品/架构/口径决策写进 [DECISIONS.md](DECISIONS.md)，不只留在对话 | 口头决定，下一个人不知道 |
| 失败与未做要单列 | 用 `Not Verified` / `BLOCK` / `未跑` 明确标注 | 把未验证项混进“已完成”列表 |
| 提交要聚焦 | 一个 PR 一个目的；说明里写清影响范围 | 顺手重构无关代码，PR 说明只说“优化” |

## 9. 现在停在哪（实测快照）

git / CI / 容器 / 分支 / 测试于 2026-11-14 收尾对照 `origin/main` = `08b6479`（#206）当场实测：后端 `pytest -q`、前端 `npm test`、工作树、分支、容器、卷、演示数据、磁盘均为当场读数。

**2026-11-16 临时收口（文档同步，未重跑后端、覆盖率、契约、docx 与容器）**：`origin/main` = `74f9276`（完整 `74f927688dfb31779e530bd66d299644d5dc2e05`）。#266 `a88f660`、#267 `fd0672d`、#268 `74f9276` 已 squash 合入。`GR-T-155` 计划内页面已全部在 `main`。#268 合并前 head `c3cda2ccd60602c9d59fa1be3e53eb5cc4ccc098`，frontend 与 backend 的 GitHub Actions 均为 success。#268 后本机前端 `npm test` 为 31 文件 / 198 用例全过，`npx tsc -b` 通过。后端 `224 passed`（28 文件）、覆盖率 `3192/180/94%`、对外 `33 路径 / 40 操作`、docx `41 页 / 22103 字 / 19 表 / 5 图` 保持 `999612c` 的上次实测，本次未再复测。开放 PR 数本次未核。下表「11-16 收尾」行仍是 `999612c` 的实测，沿用时注明未再复测。继续工作的入口是 §10.7。

**2026-11-16 收尾更新（15:2x 实测，网络与 `gh` 均可用）**：`origin/main` = `999612c`（当日从 `575568b` 起又推了 6 个自有提交 + #265 squash 合入；逐页点检 `GR-T-153` 为最后一个）。下表标「11-16」的行是本轮实测（来源为 `D:\Project\graduation project\GoalRoute` 树，`git status` 干净、本地与远端同点）；其余行保留旧读数，不要当成今天的状态引用。**开放 PR = 0；当日全部 `ci` run success（最近 `43821306394`，1m53s）**。冻结口径已**整体移动**为 `224 / 30 文件 195 用例 / 33 路径 40 操作 / 覆盖率 3192-180-94%`（`D-2026-11-16-02`，docx 41 页）；历史读数保留在下表带日期的行里。

**2026-11-20 后端分支增量（独立工作树 `dev/backend-plan-20261120`，未 push）**：本分支在 `95c0752` 之上继续收口本机后端与基础设施，完成 A1–A6、`GR-T-164`～`GR-T-173`。与交接快照直接相关的是 `GR-T-167`：`backend/Dockerfile` 拆为 `runtime` / `dev` 两 target，`runtime` 非 root、不含 tests/dev tools，`httpx` 因运行期顶层导入已从 `[dev]` extra 移入主依赖；本机构建后导入、`/health` 200、连 scratch 库时 `/api/v1/ready` 200、OpenAPI 35/42、scratch 库 `228 passed`、静态检查 0 错。CI 增加 runtime 构建/导入门禁；secret scan 新增 `--history` 扫 HEAD 可达全历史（当前 0 findings，不等于 gitleaks 级熵评分）。冻结口径（224 / 3192-180-94% / 30-195 / 33-40 / docx 41 页）不移动，`228 passed` 只记本机实测；镜像未推仓库/签名/扫描，生产/共享仍 BLOCK。主工作树 45 个前端未提交文件全程未触碰。证据见 [`2026-11-20-runtime-image`](../testing/evidence/2026-11-20-runtime-image/README.md)，完整进展见 [`PROJECT_STATUS`](../PROJECT_STATUS.md) 注记十二。

| 项 | 值 | 实测来源 |
| --- | --- | --- |
| `origin/main`（11-16 临时收口） | `74f9276`（#268 squash；完整 `74f927688dfb31779e530bd66d299644d5dc2e05`；其前 `fd0672d` #267、`a88f660` #266）。`GR-T-155` 页面范围已合入。本机前端 31 文件 / 198 用例全过、`npx tsc -b` 通过。后端、覆盖率、对外契约与 docx 未再复测，仍用下一行 `999612c` 的数字 | 本次文档同步所记的已核验合并事实。写入时 `git rev-parse HEAD` 等于 `74f927688dfb31779e530bd66d299644d5dc2e05` |
| `origin/main`（11-16 收尾） | `999612c`（2026-11-16 收尾交接实测，本地与远端同点、`git status` 干净；其前 `52e5997` 基线表述修正、`9871159` 基线对齐、`de091fc` #265 空态 CTA 实机复验、`6f19ea3` 冻结口径整批移动、`894c811` #265 合入的文档记录）。下行为当日自有提交链与 #265 前状态 | `git rev-parse origin/main`；`git ls-remote --heads origin main` 实测 |
| `origin/main`（11-16 自有链） | `02c1b87`（#265 squash，2026-11-16 13:52：方案历史与会话记录空态不再出现两个同指向 CTA；其前 `8433059` 为当日文档基线推进）；当日六提交链与 #265 前状态见下行 | `git rev-parse origin/main`；`git fetch` 实测 |
| `origin/main`（11-16 当日自有提交） | `ea3e830`（2026-11-16 当日六提交推送后，`git ls-remote` 已核验远端 head；其前 `d9e5fdc`/`856132c` 为推送与文档记录，再前 `575568b`（#264；其前 `be62491` #263、`983e41e` #262、`ae9f6b6` #261、`d7468f2` #260、`6b4563a` #259、`2a709c2` #258、`6dbb6c6` #257、`4c2bd0c` #256、`0a35475` #255、`26d5499` #254、`d5e3b63` #253、`a83cfb3` #252、`9a51af8` #251、`a54825e` #250、`fbbd20a` #249、`0297418` #248、`6babe0e` #246、`1522912` #245、`8bca6ff` #244、`78c4aaf` #243、`348c59e` #242、`32f4d08` #241、`04a5aef` #240、`6d40fbf` #239、`819efeb` #238、`27f1176` #237） | 本地 `git rev-parse origin/main`（上次 fetch 时点） |
| 最近提交（11-16） | `999612c` 逐页点检 `GR-T-153` / `52e5997` 基线表述 / `9871159` 基线对齐 / `de091fc` #265 复验 / `6f19ea3` 口径移动 / `894c811` #265 记录 | `git log --oneline -6` |
| 开放 PR（11-16） | **0 个**：`gh pr list --state open` 于 2026-11-16 15:21 实测为空输出（唯一开放的 #265 已于 13:52 squash 合入 `02c1b87` 并删分支） | `gh pr list --state open` |
| CI（11-16） | **已核验**：`gh` 走 keyring 可用（环境无 `GH_TOKEN`）。当日 9 次 push 的 `ci` run 全部 success，最近三条 `43821306394`（1m53s）/`43814858880`（2m11s）/`43814835788`（2m4s）；#265 合入前跑 `43812790302` 双 job 通过（backend 2m0s / frontend 52s） | `gh run list`；`gh pr checks` |
| 运行容器（11-16） | 5 个 GoalRoute 全 healthy（backend 8000 / db 5432 / redis 6379 / grafana 3000 / frontend-app 8080，`Up 4 hours`）；两个服务容器仍挂 `D:\Project\graduation project\GoalRoute` 树（backend `backend->/app`、frontend `frontend\dist`），容器内 `planning.py` 含 `_validate_weekly_capacity`；`/` 200、`/api/v1/ready` 200；服务中的包 `index-ojc64Slb.js` 与 `frontend/dist` 最新产物一致 | `docker ps`；`docker inspect`；`curl`；`docker exec goalroute-frontend grep index` |
| 后端测试（11-16 收尾） | `224 passed, 1 warning in 95.22s`（`main`=`999612c`，一次性容器 `docker compose run --rm --no-deps backend python -m pytest -q --cov=app --cov-report=term`；覆盖率 `3192 statements / 180 missed / 94%`；纯 `-q` 无覆盖率约 42s）；`ruff check app tests` → `All checks passed!`；`mypy app` → `Success: no issues found in 51 source files`。用例数由 214 经 219（#243/#258 +5）到 224（`D-2026-11-16-01` Q1 校验 +5） | 一次性容器实测（15:21–15:23） |
| 后端测试文件 | 28 个 `test_*.py`（224 用例，2026-11-16 实测；此前 27 个 / 219、26 个 / 214） | `pytest --collect-only -q` 与 `find tests -name 'test_*.py'` |
| 前端测试（11-16 收尾） | **30 文件 / 195 用例全绿**（`999612c`，本机 `npm test` 21.14s；#248 的日期漂移已由 `c06af04` 修掉，`main` 原样曾为 1 failed / 194 passed）；`npm run build` 通过，运行包 `index-ojc64Slb.js` | 本机 `npm test` 与 `npm run build` |
| OpenAPI（11-16） | 对外 `33 路径 / 40 操作`（GET 23 / POST 12 / PATCH 3 / PUT 2；本机含 `demo` 2 条为 `35/42`）。较 2026-11-14 的 32/39 增 1：#243 `GET /api/v1/execution-logs?from=&to=`；[api-skeleton](../design/api-skeleton.md) §14.1 已同步 | 一次性容器 `create_app().openapi()` 实数 |
| UI 点检（11-16） | 真实 provider 路径 CDP 9 步 **9/9 过**（台账 `GR-T-149`），两轮基线：① `78c4aaf` 旧包（`ui-check/ui-check.json`）；② 切回 `D:\` 树后的新包（`ui-check/post-switch/ui-check.json`）。另有**逐页点检 13/13**（台账 `GR-T-153`）：13 个路由 + 深色抽检 2 页 + 无控制台错误/失败请求，见 [`ui-sweep/ui-sweep.json`](../testing/evidence/2026-11-16/ui-sweep/ui-sweep.json)。测试账号均已级联清理 | [`ui-check/ui-check.json`](../testing/evidence/2026-11-16/ui-check/ui-check.json)、[`post-switch/`](../testing/evidence/2026-11-16/ui-check/post-switch/ui-check.json)、[`ui-sweep/`](../testing/evidence/2026-11-16/ui-sweep/ui-sweep.json) |
| 迁移 | 单 head `0009_model_settings_audit`（2026-11-16 未变） | `alembic current`（文档/CI 记录） |
| 论文 docx | `41 页 / 22103 字 / 19 表 / 5 图`（2026-11-16 数字口径移动后 Word COM 重算并刷新目录/页码域；正文测试与契约数字与 md 一致） | Word `ComputeStatistics`；`docs/thesis/GoalRoute-毕业设计论文.docx` |
| 演示数据 | `demo@goalroute.dev`：**3 目标 / 17 任务 / 2 待审方案**（2026-11-16 15:24 实测；「待审」按 `proposals.status='PENDING_REVIEW'` 计数——种子目标 1 条 + 跑步目标 1 条，比文档口径多 1 条，见 §10.4）；`reset` 后为 1 目标 / 5 任务 / 1 待审，`reset + seed` 回到 3 目标 / 17 任务 | `psql` 计数；[demo 路由](../../backend/app/api/routes/demo.py) |
| 深色主题 | 第五轮深色主题已合入（#189 实现与证据、#188 设计决定/论文/答辩材料）：双层 token、四组语义色三元组、26/26 对比度实测通过；浅色未重做。见 [doc 12](../design/12-visual-and-motion-references.md) §10 与 [`evidence/2026-11-14/round5-dark/`](../testing/evidence/2026-11-14/round5-dark/README.md)（23 张 PNG + 量测 JSON） | 目录内 `README.md`、`contrast-dark.json` |
| 本轮视觉收尾 | #203–#206（`08b6479`）：1280 列宽下任务表列宽策略与操作列常显；执行记录首屏容器化；看板与任务表共用状态胶囊、列内空态与列头副标题统一；日历跨月日期对比度、排序提示与列按钮可用性；方案历史/会话记录空态不再横贯分隔线。改前基线 `round6-audit/`、改后复测 `round7-audit/`，逐项对应见 [`evidence/2026-11-14/round6-audit/README.md`](../testing/evidence/2026-11-14/round6-audit/README.md) | 目录内 `README.md`、`measure-*.json` |
| 复测证据 | [`evidence/2026-11-14/`](../testing/evidence/2026-11-14/)：九页 1440×900 截图 + `acceptance-measure.json`；`console-check.json` 覆盖统计 / 看板 / 日历三页，console error 0、页面异常 0、≥400 响应 0 | 目录内 `README.md` |
| 磁盘 | C 约 30 GB / D 约 35 GB 可用（实测 29.8 / 35.4，不写死小数） | `Get-PSDrive C,D` |
| 悬空卷 | 保留 5 个 goalroute 前缀卷未删：`goalroute_frontend_node_modules`、`goalroute_frontend_node_modules_wt`、`goalroute_garage_data`、`goalroute_loki_data`、`goalroute_prometheus_data` | `docker volume ls -f dangling=true` |
| 本地分支 / 工作树（11-15） | 本地分支 4 个：`main`、`docs/consistency-notes-1115`、`docs/pr-a-before-baseline`、`fix/mobile-touch-and-affordances`（后三个是设计批的残留短分支，是否删由用户定）；工作树 **1 个** = 本临时克隆（`git worktree list` 只剩 `C:/Users/Tianhua/Documents/Trae-CN/temp_20261114_05/GoalRoute-work`），`D:\Project` 那棵树已不在 worktree 列表里 | `git worktree list`、`git branch --list` |
| 2026-11-15 设计批（11-15） | PR-A（#216）：字号阶梯上半段落地，正文 13px、H1 28px（28/13 = 2.15 倍），任务表默认 **6 列**；#217 6 列 × 768/1024/1180/1279 实测；#218 深色对比度四档回归；#219 1440 首屏「一页一个主角」13 页核验（12 页主角唯一，统计页 24/600 三处同级并列）；PR-B1（#220）：任务表按可见列求和算最小宽，1024 表 718 / 容器 718 零横滚，展开 9 列最小宽 954 只在表格容器内滚；PR-B（#223）全站文案改写；PR-C（#221/#222）九类重复实现清点、PR-D（#224）交互态/键盘/错误态清点。证据见 [`evidence/2026-11-15/`](../testing/evidence/2026-11-15/) | [pr-b1/README.md](../testing/evidence/2026-11-15/pr-b1/README.md)、[hero-1440.md](../testing/evidence/2026-11-15/hero/hero-1440.md)、[pr-c-plan.md](../testing/evidence/2026-11-15/pr-c/pr-c-plan.md)、[pr-d-plan.md](../testing/evidence/2026-11-15/pr-d/pr-d-plan.md) |
| 时区口径（2026-11-15 修） | 「今天」统一为 `Asia/Shanghai`：`backend/app/services/planning.py` 改 `datetime.now(USER_TIMEZONE).date()`，与 stats/calendar 同源；PR [#213](https://github.com/TianhuaYuan/GoalRoute/pull/213) `0845ffe` | [D-2026-11-15-01](DECISIONS.md)；`git log --oneline -3` |

## 10. 待办与遗留

> 10.1–10.5 已于 2026-11-14 收尾按 `origin/main` = `8099ecb` 全部复核重写；#194 合并后再按 `2ed185d` 复测 §9。**接手先看 §10.7（2026-11-16 临时收口，`main` = `74f9276`）。** §10.6 是 2026-11-15 设计批的进展与在办清单。2026-11-08 的工作树记录已失效，不要再去旧的临时克隆目录找东西。每项都给复核命令；未决定的事不要自行处理。

### 10.1 工作树与未提交改动（已关闭）

2026-11-14 收尾实测：工作树只有 1 个（`D:/Project/graduation project/GoalRoute`），`git stash list` 为空，无未提交的业务/代码改动。`git status --short` 仍会列出文档差异：本地 `HEAD` 停在 `c3668d0`，而 #182 的 27 个文档文件、#188 的深色主题文档、#189/#190 的前端与证据都已合入 `main`，工作区仍停在 `400da1a` 时点、相对旧 `HEAD` 显示 28 个 modified；`docs/testing/evidence/2026-11-14/` 是 400da1a 时点的未跟踪副本，缺 `round5-dark/`。这是 §5 第一条写权限限制造成的，不是未完成的工作。此前记录的 `GoalRoute-wt-demo`（7 项）、`GoalRoute-wt-test`（5 项）目录在 `D:\Project` 与 `C:\Users\Tianhua\Documents`（深度 ≤5）下均不存在，无改动可找回，也无需再决定“提交 / 导出补丁 / 丢弃”。

**2026-11-16 复测（对齐收口 + 收尾，覆盖上述半同步描述）**：`D:\Project` 树已按 §4.1 完成对齐——`HEAD` = `999612c`（对齐时是 `575568b`，当日后续提交继续快进），`git status --short` 为空；`git stash list` 仍 1 条（`align-backup-20261116`，即被 #194/#261 取代的模型配置草稿备份，确认无需恢复后可 `git stash drop`）。工作树 **1 个**（`git worktree list` 只剩 `D:\Project` 主树；`temp_20261114_05\GoalRoute-work` 已不在 worktree 列表里，其 1 个未提交测试改动随该目录保留，见 §4.1）。

复核命令：

```
git -C "D:\Project\graduation project\GoalRoute" status --short
git -C "D:\Project\graduation project\GoalRoute" stash list
git -C "D:\Project\graduation project\GoalRoute" worktree list
```

### 10.2 分支（已收敛）

2026-11-14 收尾实测：本地分支 **1 个**（`main`；本地 `HEAD` 停在 `c3668d0`，工作区内容停在 `400da1a` 时点、未含 #188/#189/#190 文档与 `round5-dark/` 证据），`git stash list` 为空，无 tag。旧记录里的 19 个本地残留分支已不存在，`git branch -D` 的批量删除注意事项随之失效。

2026-11-15 复测（覆盖上式）：本地 4 个分支、1 个工作树，见 §9 最后几行；`D:/Project` 那棵树已不在 worktree 列表里，10.1 的「唯一工作树」描述作废。

**2026-11-16 复测（覆盖上式）**：`D:\Project` 树本地分支 **1 个**（`main` = `999612c`，与 `origin/main` 同点）；陈旧的 `feat/model-settings-hot-reload`（tip `c3668d0` 是 `main` 祖先，内容已由 #194 合入）与 `fix/pool-burst-headroom`（`1c38e69`，已 squash 合入为 #192 `f5558ed`，`git diff` 逐字节一致）当日删除。无 tag。

远端仍有 **92** 个 `origin/*` head（含 #174–#181 留下的 `cursor/*`、`docs/*`、`feat/*`；2026-11-16 15:21 实测 `git for-each-ref` 计数，此前的 84 为旧读数）。squash 合并后这些 head 相对 `main` 仍显示 1–2 个提交属正常现象，不代表有未合入工作。是否清理远端分支需用户决定，本次不动。

复核命令：

```
git branch -vv
git for-each-ref --format="%(committerdate:short)|%(refname:short)" refs/remotes/origin | Sort-Object
```

### 10.3 容器与环境遗留

2026-11-14 收尾 `docker ps -a` 实测：运行中 9 个（5 个 GoalRoute healthy + 4 个 shiping-ragflow），**已退出容器 0 个**。

当日已清理的 10 个（逐个 `docker rm`，未动运行中的服务；回收可写层约 65.5 MB）：

| 容器 | 清理前状态 | 用途 |
| --- | --- | --- |
| `goalroute-backend-demo` | Exited (137)，6 天 | 后端演示实例 |
| `goalroute-edge` | Exited (127)，6 天 | edge 反代 |
| `goalroute-prometheus` | Exited (127)，6 天 | 可观测 |
| `goalroute-backend-metrics` | Exited (127)，6 天 | 可观测 |
| `goalroute-promtail` | Exited (127)，6 天 | 可观测 |
| `goalroute-loki` | Exited (127)，6 天 | 可观测 |
| `goalroute-frontend-dev-1` | Exited (254)，16 小时 | 前端 dev |
| `goalroute-postgres-exporter` | Exited (2)，42 小时 | 可观测 |
| `goalroute-redis-exporter` | Exited (0)，42 小时 | 可观测 |
| `goalroute-frontend-1` | Exited (0)，11 小时 | 前端静态服务 |

**仍保留未删的悬空卷 5 个**（无容器引用，删掉只会让下次 `up` 重建）：`goalroute_frontend_node_modules`、`goalroute_frontend_node_modules_wt`（旧工作树副本，无 compose 项目标签）、`goalroute_garage_data`、`goalroute_loki_data`、`goalroute_prometheus_data`。是否删除需用户决定。

**不要停、不要删除运行中的 backend/db/redis/grafana/frontend 与 shiping-ragflow 四件套**。

复核命令：`docker ps -a --format "{{.Names}}|{{.Status}}"`

### 10.4 其他待办

| 项 | 现状 | 需要谁 | 证据 |
| --- | --- | --- | --- |
| 台账 `GR-T-095` / `GR-T-096` / `GR-T-097`（A11–A13） | 均已合入。A11 由 #174 回填（#170，`bce3121`）；A12 与 A13 由 #175 合入（`8e711a6`）。A12 阶梯为 12 / 13 / 14 / 16 / 20 / 28，无 antd、无 `ConfigProvider`。A13 空态与失败态三段已写入台账。不再当作开放视觉缺口 | 不再作为第一件纯文档 PR | [TASK_LEDGER](TASK_LEDGER.md)；[acceptance README](../testing/evidence/2026-11-08/redesign/acceptance/README.md) §1、§5 |
| 真实模型 API key | **本机曾接入并验证**（#178）：DeepSeek `deepseek-flash`，key 曾只在本机 `.env`、不入库；生成 → 确认 → 追加调整全链已实机走通。真实模型密钥仍由项目赞助人提供。本次不重开为问题，不指派到具名个人 | 项目赞助人 | `.env.example`；[MODEL_PROVIDER_SETUP](MODEL_PROVIDER_SETUP.md)；[real-provider 证据](../testing/evidence/2026-11-13/real-provider/README.md) |
| 生产/共享环境 | **BLOCK**：缺主机、域名/TLS、密钥托管、容量评估。本次不重开为问题 | 项目赞助人 | [PROJECT_STATUS](../PROJECT_STATUS.md) §2 |
| 浏览器 E2E 入 CI | 未做；只有一次性 Chrome headless + CDP 证据 | 需外网/预装浏览器 + 隔离测试库授权 | [delivery-checklist](../demo/delivery-checklist.md) §3 |
| 浏览器/UI 点检真实 provider 路径 | **已完成并入库**（台账 `GR-T-149`）：CDP 9 步 9/9 过——真实 provider 生成（`provider=openai`、差异 10 条）→ 轨迹「提供方 openai · 真实模型」→ 确认应用 → 8 任务落库 → console error 0。两轮基线：旧包 `78c4aaf` 与切回 `D:\` 树后的新包；另有逐页点检 13/13（`GR-T-153`） | 收口归档即可 | [`ui-check/ui-check.json`](../testing/evidence/2026-11-16/ui-check/ui-check.json)、[`post-switch/`](../testing/evidence/2026-11-16/ui-check/post-switch/ui-check.json)、[`ui-sweep/`](../testing/evidence/2026-11-16/ui-sweep/ui-sweep.json) |
| 智能体会话 / 规划轨迹 / 方案历史 | **已补前端页**（#178：`/goals/:goalId/proposals`、`/goals/:goalId/sessions`），不再是开放缺口 | — | [delivery-checklist](../demo/delivery-checklist.md) §3 |
| 覆盖率 | 94%（**3192 statements / 180 missed**，2026-11-16 收尾复测；2836/169 为 2026-11-13 口径、2806/168 为 2026-11-08 口径） | 已复测，本项关闭 | [coverage-baseline](../testing/coverage-baseline.md)「第五次复测」 |
| 质量口径 v1 扩展 | **已完成并合入 #180**（`GR-T-142`/`-143` 已回填台账）：断言全 10 例、10 轮分布（v2.1 88/100、v2.3 91/100）、确定性对照 10/10、提示词 v2.3 修复 tight 例。**新遗留**：empty-goal 类场景 Q1 系统性失败（9/10），升级为校验拒绝需用户批准 | 用户批准 | [eval-set-v2.md](../testing/evidence/2026-11-13/real-provider/eval-set-v2.md) §9/§10 |
| `AGENTS.md` 把 Ant Design 6 写成现行栈 | 已改。现行基线为 React 19 + Vite 7 + Tailwind CSS 4 + Radix；`docs/ai/` 里仍把 antd 当成现行栈的句子一并改了。历史 ADR、台账、证据不改。生产/共享环境仍 BLOCK | 程序总负责人代审 | `AGENTS.md`；`frontend/package.json` |
| 深色主题与语义色 token | **已合入**（#189 实现与证据、#188 设计决定/论文/答辩材料）：双层 token、四组语义色三元组、`--gr-track` / `--gr-row-line` / `--gr-shadow-card`、26/26 对比度实测、浅色未重做；`index.css` 顶部明度注释已由前端在 #189 校正为 `#1c2029` / `#262b35` | 无开放项；后续改色先读 [doc 12](../design/12-visual-and-motion-references.md) §10 | [round5-dark](../testing/evidence/2026-11-14/round5-dark/README.md) |
| **前端 UI/UX 重构（GR-T-155，页面范围已合入）** | `main` = `74f9276`。计划内页面已落地：外壳、今天、登录（#266 `a88f660`）；目标列表、新建、概览、任务、看板、执行（#267 `fd0672d`）；方案预览（确认写入不变）、方案历史、会话、目标日历、统计、模型配置（#268 `74f9276`）。#268 后本机前端 31 文件 / 198 用例全过、`npx tsc -b` 通过；后端数字未再复测。不引入 antd；不改接口、鉴权与确认写入。说明见 [`ui-refresh.md`](../frontend/ui-refresh.md) 与 §10.7 | 页面范围已落地。余量是打磨与日后审阅，不是缺页，也不是合并门槛。不新开界面刷新切片，直到程序总负责人恢复。生产与共享仍 BLOCK | [ui-refresh.md](../frontend/ui-refresh.md) |
| 演示数据两项仍待审阅 | 2026-11-16 15:24 实测 `demo@goalroute.dev` 为 3 目标 / 17 任务 / **2 条 `PENDING_REVIEW`**（种子目标 1 条 + `演示 · 每周三次跑步` 1 条），而 `HANDOVER` §4 与答辩脚本记的是 1 条。这两项仍待审阅。本次不重开为问题，不删数据，不指派到具名个人 | 项目赞助人 | `psql -c \"SELECT status,count(*) FROM proposals WHERE user_id=(SELECT id FROM users WHERE email='demo@goalroute.dev') GROUP BY status\"` |

### 10.5 本轮遗留与本轮踩到的坑

| 项 | 事实 | 处理 |
| --- | --- | --- |
| 5 个悬空卷 | 见 10.3：`goalroute_frontend_node_modules`、`goalroute_frontend_node_modules_wt`、`goalroute_garage_data`、`goalroute_loki_data`、`goalroute_prometheus_data` | 保留；删除需用户点头（`docker volume rm`），删了下次 `up` 会重建 |
| 本地 `HEAD` 未同步 | **已关闭**（2026-11-16 15:21 实测）：`D:\Project\graduation project\GoalRoute` 的 `HEAD` = `origin/main` = `999612c`，`git status --short` 为空；旧记录「停在 `c3668d0` / 工作区停在 `400da1a`」为 §5 第一条写权限限制导致，已随对齐批消除。**2026-11-16 临时收口补充**：那次对齐记录停在 `999612c`，其后 `main` 已到 `74f9276`。另一处检出可能仍落后。不要静默 pull | 复核：`git rev-parse HEAD` 与 `git status --short`。由接手人自行决定是否把本地引用对齐到 `origin/main`，不要在未核对的情况下 pull |
| `GH_TOKEN` 对私有库无权限 | **已解除**（2026-11-16 13:49 实测）：本会话环境无 `GH_TOKEN` / `GITHUB_TOKEN`，`gh` 直接走 keyring 的 `gho_` 账号令牌，`gh pr list` / `pr checks` / `pr merge` 均正常。若再遇 404，按 §5 第二条清环境变量 | 同上 |
| 一次 `git fetch` 权限拒绝 | 2026-11-14 09:42 `git fetch --all --prune` 报 `.git/FETCH_HEAD: Permission denied`，紧接重试退出码 0；当时未查到 `git` 进程 | **原因已定位**：同 §5 第一条——fetch 需要在 `.git` 下新建临时/pack 文件，被写白名单拒绝；遇此改到白名单目录执行，不要删除或改写 `.git/FETCH_HEAD` |
| 远端分支 92 个 | 见 10.2 | 保留；是否清理需用户决定 |

### 10.6 2026-11-15 设计批：进展与在办（接手先看这节）

**已合入 `main`（`17e07e5`）**

| PR | 提交 | 做了什么 | 证据 |
| --- | --- | --- | --- |
| #216 | `783bcda` | PR-A：字号阶梯上半段落地（正文 13px / H1 28px / 2.15 倍）、任务表默认 6 列、「一页一个主角」三处毛边 | [`evidence/2026-11-15/mobile/pr-a-after-6col.md`](../testing/evidence/2026-11-15/mobile/pr-a-after-6col.md) |
| #217 | `5e77dd6` | PR-A 后 6 列 × 768/1024/1180/1279 尺寸复核（1024 仍 +258，判定仍需再收） | 同上 |
| #218 | `cdba449` | PR-A 后深色对比度四档回归与裁切复核（深色未引入新溢出） | [`pr-a-after-dark.md`](../testing/evidence/2026-11-15/mobile/pr-a-after-dark.md) |
| #219 | `61d5298` | 1440 首屏「一页一个主角」13 页核验：12 页主角唯一；统计页 28px 唯一但 24/600 三处同级并列 | [`hero-1440.md`](../testing/evidence/2026-11-15/hero/hero-1440.md) |
| #220 | `2372bb1` | PR-B1：任务表最小宽改为按可见列求和，自适应列只给 `minWidth: 172`；1024 表 718 / 容器 718 零横滚，9 列展开最小宽 954 只在表格容器内滚 | [`pr-b1/README.md`](../testing/evidence/2026-11-15/pr-b1/README.md) |
| #221 / #222 | `27b25cb` / `16e4dc0` | PR-C 清点：九类重复实现（卡片/空态/状态/进度条/表格/圆角/按钮/页头/面包屑）的使用点、标准件与收敛方案；#222 按 PR-B1 后的树复核行号 | [`pr-c-plan.md`](../testing/evidence/2026-11-15/pr-c/pr-c-plan.md) |
| #223 | `80e0110` | PR-B：全站文案改写（空态 / 术语 / 删除机制说明） | [`pr-b/README.md`](../testing/evidence/2026-11-15/pr-b/README.md) |
| #224 | `17e07e5` | PR-D 清点：18 类控件 × 7 态矩阵、每页 Tab 次数、逐页错误态、三档结论 | [`pr-d-plan.md`](../testing/evidence/2026-11-15/pr-d/pr-d-plan.md) |
| #225 | `3bf0209` | PR-C 第一批落地：面包屑只留顶栏（删 `PageContainer` 的 breadcrumb 属性与 10 页 27 处传参）、圆角收敛四档 4/8/12/999、按钮删零引用 `link`/`lg`/`icon`、新增 `ProgressBar` 统一 5 处、PR-B 两处文案补漏。`npm test` 26/163 全绿，768–1440 × 6 页 24 状态零溢出 | [`pr-c/`](../testing/evidence/2026-11-15/pr-c/) |
| #226 | `c8e8b52` | 交接文档刷新（本页主体） | — |
| #227 | `9fcebad` | 交接文档补记：更正「PR-C 实现未开始」为「部分已合（#225）」，同步 main 口径 | — |
| #228–#237 | `4cddb62`…`27f1176` | 交接刷新（#228）、PR-E「今天」页设计提案（#229）、论文测试/迁移数字与图 4-1/4-2（#230）、D1 焦点环/按下态/aria-invalid（#231，含两条 Tailwind v4 坑）、PR-C 口径更正（#232）、D2 找不到≠读取失败（#233）、论文焦点环口径（#234）、E1 `/today` 默认落点（#235）、交接刷新（#236）、按 `27f1176` 重拍 27 张截图与状态口径（#237） | [05-test-evidence-index.md](../thesis/05-test-evidence-index.md) §3.1/§10.6；[pr-d-plan.md](../testing/evidence/2026-11-15/pr-d/pr-d-plan.md) 事后批注 |
| #238–#264 | `819efeb`…`575568b` | 2026-11-15 设计批收尾（27 个 PR）：字号口径文档（#238）、视图切换 roving tabindex（#239）、统计页余下组件收敛（#240）、27 张截图重拍（#241）、行内记一笔表单化（#242）、**后端按日执行记录接口 `GET /api/v1/execution-logs?from=&to=`（#243，对外契约 32/39→33/40）**、答辩脚本按目标分工（#244）、登录 aria-invalid（#245）、今天页状态句与汇总（#246）、跨天提示（#248）、设计系统对齐 Primer（#249）、「3 天内到期」上海日界（#250）、表体 13px 口径（#251/#254）、行尾「⋯」菜单（#252）、全局一致性收口（#253）、表格 12px 硬约束测试（#255）、受阻口径（#256）、目标页 GitHub 式页头与六 tab（#257）、execution-logs 边界用例（#258）、统计页减重（#259）、确认条收口（#260）、模型配置热更新客户端测试（#261）、空态收敛 `EmptyState`（#262）、确认条 73px（#263）、Card 阴影 `--gr-shadow-card`（#264） | 各 PR 说明与 `git log 17e07e5..575568b`；2026-11-16 实测后端 224 passed / 前端 30 文件 195 用例（#248 的日期漂移已由 `c06af04` 修掉） |
| **#265 + 2026-11-16 收尾** | `02c1b87`…`999612c` | #265：方案历史与会话记录**空态不再出现两个同指向 CTA**（代审合入，`GR-T-151`），合入后重建前端包并实机复验 5/5（`empty-cta-check.mjs`）；同日：TodayPage 日期漂移修复（`c06af04`）、Q1 容量校验拒绝（`ec36128`，`D-2026-11-16-01`）、冻结口径整批移动（`6f19ea3`，`D-2026-11-16-02`）、逐页点检 13/13（`999612c`，`GR-T-153`）；收尾复验：后端 224 / 覆盖率 3192-180-94% / 前端 30-195 / 契约 33-40 / CI 全 success / 开放 PR 0 | `git log --oneline 575568b..999612c`；[`ui-sweep.json`](../testing/evidence/2026-11-16/ui-sweep/ui-sweep.json)；[`empty-cta-check.json`](../testing/evidence/2026-11-16/ui-check/empty-cta-check.json) |

**在办 / 未开始（不要替它们写结论）**

| 项 | 状态 | 输入 | 备注 |
| --- | --- | --- | --- |
| PR-C 实现 | **已关闭（2026-11-16 核实，截至 `575568b`）**：方案 §11 全部可动项已落地——面包屑/圆角/按钮/进度条（#225）、`MetricAnchor` 死代码连同测试删除（#240）、空态收敛 `EmptyState`（#262）、卡片阴影 `--gr-shadow-card`（#264）、状态颜色表去重（`statusFillClass` 已从 `StatusTag.tsx` 导出、`GoalProgressSummary` 已改用，方案 §3 的收敛动作已完成）；**表格/页头按方案 §5/§11 结论明确「不动」**（`DataTable` 之外三套表格语义不同；`PageContainer` 是唯一标准件，登录页自绘属 §10 例外）。依据：`pr-c-plan.md` §11 逐项对照当前代码 | [pr-c-plan.md](../testing/evidence/2026-11-15/pr-c/pr-c-plan.md) §11；`git grep statusFillClass -- frontend/src` |
| PR-D 实现 | D1 已合（#231）、D2 已合（#233）、登录字段级 aria-invalid（#245）、全局一致性收口含焦点环/术语（#253）；其余按 `pr-d-plan.md` 的事后批注判读 | [pr-d-plan.md](../testing/evidence/2026-11-15/pr-d/pr-d-plan.md) | 必修 1（焦点环）与「`active:` 缺失」已由 #231 实现，实现方案与计划建议不同，见原文批注；未做项以用户派单为准 |
| PR-E | E1 已合（#235）；后续迭代已合：#242 行内表单、#246/#248 状态句与跨天提示、#252「⋯」菜单、#256 受阻口径 | `frontend/src/pages/TodayPage.tsx` | 再后续 E 项未开；论文截图重拍清单见 [`05-test-evidence-index.md`](../thesis/05-test-evidence-index.md) §3.1 |
| 死代码清理：`MetricAnchor` + `.dash-meter` | **已关闭（2026-11-16 核实）**：#240（`04a5aef`）已把 `MetricAnchor.tsx`、`MetricAnchor.test.tsx` 与 `index.css` 的 `.dash-meter` 规则一并删除（`git grep -n "dash-meter\|MetricAnchor" -- frontend/src` 现为 0 命中）。本行 2026-11-15 所记「未做，等派单」在 #240 合入后即已过期，按 §5 文档纪律补时间锚点：截至 2026-11-16，依据 #240 | `git log --all --name-only -- "*MetricAnchor*"` | — |
| **#248 跨天测试日期漂移（2026-11-16 发现）** | `TodayPage.test.tsx`「跨过上海零点」用例把 fake 时钟硬编码为 `2026-11-15T15:59:58Z`，而 fixture 用真实当天 `addDays(today,…)`——2026-11-16 起 `main` 原样必红（本日实测 1 failed / 194 passed，CI 也会红）。**已修并入库 `c06af04`**（改为 `vi.setSystemTime(new Date(\`${today}T15:59:58Z\))`，相对构造，修后 30/195 全绿，收尾复跑仍全绿） | `frontend/src/pages/TodayPage.test.tsx` | 台账规则 9 明令的写法；修复属测试内部相对化，不动断言与产品代码 |
| **Q1 升级为服务端校验拒绝（2026-11-16）** | **已合入 `ec36128`**（`D-2026-11-16-01`，`GR-T-148`，用户批「全部继续」）：`evaluate_commands` 增 `weekly_capacity`，生成直出 / 确定性回退 / 确认重校验三处传入；已超载周豁免至当前负载（可保持或降低、不得加码）；模型直出违规→回退，回退也放不下→502 带真实原因。实测：全量 **224 passed**（+5）、`ruff`/`mypy` 0 错、真实 provider 10 例 10/10 过 / **1 回退（empty-goal 真实 Q1 违规被拦，正是评测定位的系统性场景）** / 0 硬拒绝 | [`D-2026-11-16-01`](DECISIONS.md)；[`eval-v3-after-q1-enforcement.json`](../testing/evidence/2026-11-16/capacity-rejection/eval-v3-after-q1-enforcement.json) | 模型侧 Q1 违规此后表现为**回退率**而非质量观察；2026-11-13 的十轮分布数据为 enforcement 前口径，引用注明时点；`test_scale_315_tasks` 目标改无周容量（该用例本意是规模性能） |
| 冻结口径整体移动 | **已完成**（2026-11-16，`D-2026-11-16-02`）：后端 `214 → 224 passed`（28 测试文件）、前端 `29/177 → 30 文件/195 用例`、对外 `30/36 → 33/40`、覆盖率 `2836-169-94% → 3192-180-94%`、docx `40 页 → 41 页`（22073 → 22103 字，19 表 / 5 图不变）；论文 md 5 件 + 工程文档 13 件 + docx 同批 | §9（11-16 行） | 历次移动均经用户批准（`D-2026-11-13-06` 等），本批经「一直做/不要停」授权 |

**仍未关闭的数字/口径遗留**

- 统计页 24/600 三处同级并列（`hero-1440.md` §3）：已作为 PR-C 输入，未改代码。
- 深色主题下「·」分隔符 1.75:1：按装饰档保留，不改。
- 1024 零横滚已在 PR-B1 达成（718/718），9 列展开时容器内滚动属预期；复测命令见 `pr-b1/` 目录。

### 10.7 2026-11-16 临时收口（历史记录，不是当前入口）

停在 `origin/main` = `74f9276`（完整 `74f927688dfb31779e530bd66d299644d5dc2e05`）。这是临时收口：不新开界面刷新切片，直到程序总负责人恢复。下一位程序总负责人按角色标题继续（程序总负责人 / 产品文档 / 后端 / 前端 / 测试 / 项目赞助人），不使用具名个人、机器人或会话显示名。

| 已合入 | 提交 | 页面范围 |
| --- | --- | --- |
| #266 | `a88f660` | 第一刀：更安静的外壳、GitHub 式目标页头、登录与今天（浅色与深色） |
| #267 | `fd0672d` | 目标列表、新建目标、概览、任务与看板同一页签、执行；390px 账户名、执行记录上下排列、目标页签可滚动、手写 `YYYY-MM-DD` |
| #268 | `74f9276` | 方案预览（确认写入不变）、方案历史、会话、目标日历（FullCalendar 7）、统计（ECharts 6）、模型配置。合并前 head `c3cda2ccd60602c9d59fa1be3e53eb5cc4ccc098`。frontend 与 backend 的 GitHub Actions 均为 success。390px 下打开「方案历史」或「会话记录」时，该页签在首次绘制和路由变化时自动完整进入视野。演示条里一处小写 “api” 改为 “API” |

`GR-T-155` 计划内页面已经落在 `main`。留下的是打磨与日后审阅，不是缺页，也不是合并门槛：

- 会话页与模型配置页在演示 / mock 模式仍只说明须切换到真实 API。这两页读写后端，属于既有能力。
- 统计文案例如「计划与实际差（合计）-750 分」偏生。
- 窄屏页头「查看待确认方案」视觉上偏响。

本轮授权的视觉余地仍然有效：不受旧 `AppShell` / `GoalShell` / 页面骨架约束；以大厂设计语言和成熟的 GitHub / 开源产品体验为主；Vikunja、Leantime、Super Productivity 只作信息架构参照，不复制 AGPL、GPL 或无许可证代码。栈不变：React 19 + Tailwind 4 + Radix/shadcn + FullCalendar 7 + ECharts 6，无 antd。本轮界面刷新不改后端 API、鉴权与确认写入。

数字：#268 后本机前端 `npm test` 为 31 文件 / 198 用例全过，`npx tsc -b` 通过。后端未在 #268 改动。后端 `224 passed`（28 文件）、覆盖率 `3192/180/94%`、对外 `33 路径 / 40 操作`、docx `41 页 / 22103 字 / 19 表 / 5 图` 保持 `999612c` 的上次实测，本次未再复测，冻结口径不移动。

继续时保持的阻塞（不重开为问题，不指派到具名个人）：

- 生产与共享环境仍 BLOCK：缺主机、域名/TLS、密钥托管、容量评估。
- 真实模型密钥仍由项目赞助人提供。
- §10.4 的两项演示数据仍待审阅：种子目标上的 1 条 `PENDING_REVIEW`，以及「演示 · 每周三次跑步」上的 1 条 `PENDING_REVIEW`。不删数据。
- 本地检出可能落后于 `origin/main`。不要静默 pull。继续前先看 `git rev-parse HEAD` 与 `git status`。

### 10.8 2026-11-20 后端分支交接（当时记录）

**2026-12-09**：本节记录的分支内容已并入助手分支（PR #270）。合入 `main` 之后，以该 PR 的合并提交为准。下面的 HEAD、`0009` 迁移头和「未 push」是 2026-11-20 的记录。并入后的迁移头是 `0011_session_create_idempotency`。

**先看本节了解后端专项做了什么。§10.7 是 2026-11-16 的前端临时收口记录。**

#### 位置与分支

| 项 | 值 |
| --- | --- |
| 主工作树 | `D:\Project\graduation project\GoalRoute`，`main` = `95c0752`；有 38 个 modified + 10 个 untracked 的前端/文档文件，不是本分支产物，**不要触碰** |
| 后端工作树 | `D:\Project\graduation project\GoalRoute-backend` |
| 分支 | `dev/backend-plan-20261120`，从 `95c0752` 起 18 个产品/证据提交 + 本交接提交 |
| 当前 HEAD | `0e5b753`（`feat: 本机备份支持保留份数`）；本交接文档提交只刷新文档，代码/测试基线仍以 `0e5b753` 为准 |
| 远端状态 | **未 push、未 merge**；`main` 未被本分支改写 |
| 运行栈 | `goalroute-db` / `goalroute-backend` / `goalroute-frontend` / `goalroute-redis` / `goalroute-grafana` 全 healthy；`http://127.0.0.1:8080/api/v1/ready` 返回 200 |

#### 交接前实测

| 检查 | 结果 |
| --- | --- |
| 后端全量测试 | `scripts/test-backend.ps1 -Image goalroute-backend:latest` → `228 passed, 1 warning in 44.36s`，scratch 库自动创建/删除 |
| 静态检查 | `ruff check .` → `All checks passed!`；`mypy app` → `no issues found in 51 source files` |
| 迁移 | 单 head `0009_model_settings_audit` |
| 契约 | 本机 OpenAPI 注册态 `35/42`；对外冻结口径仍 `33/40` |
| runtime 镜像 | `scripts/build-runtime.ps1` 为当前 HEAD 打标：`goalroute-backend:0e5b753d6a5aeced6ed64de3a3d5c4df735f5698` 与 `:0e5b753`；导入冒烟 `runtime import ok` |
| 密钥扫描 | 当前文件 `1502 files / 0 findings`；HEAD 全历史 `2391 blobs / 0 findings`（证据 `2026-11-20-history-secret-scan`） |
| 备份保留 | `backup.ps1 -Retain 2` 隔离验证通过，只删同前缀旧 dump，无关文件未动 |

#### 本分支做了什么（`GR-T-157`～`GR-T-172`）

- **决策与证据**：五项拍板（`D-2026-11-20-01`）、独立集成审查重跑（`D-2026-11-20-02`）、闸 1 进程级 `kill -9` 与提交响应丢失补证。
- **测试补齐**：U-12 同源口径 2 条真实库用例、U-13 会话清理与 Argon2 参数断言；本机全量从 224 到 `228 passed`，冻结口径不移动。
- **本机起停与隔离**：`dev-up.ps1` / `dev-down.ps1`、`scripts/test-backend.ps1`、compose `test` profile；所有实验用独立容器名与 scratch 库。
- **配置与安全**：`.env.example` 全量核对、CI 明文扫描、HEAD 全历史扫描（`--history`）、`fetch-depth: 0`。
- **可部署形态**：Dockerfile 拆 `runtime` / `dev`；runtime 非 root、无 tests/dev tools；`httpx` 移入运行期依赖；scratch 库 `/api/v1/ready` 200；CI 新增 `image-build`。
- **发布与运维**：runtime 镜像按 git SHA 打标；`backup.ps1 -Retain N`；部署图与 Confirm Apply 时序图按代码校正。

#### 接手命令

```powershell
# 位置
git -C "D:\Project\graduation project\GoalRoute-backend" status --short
git -C "D:\Project\graduation project\GoalRoute-backend" log --oneline -18

# 后端验证
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/test-backend.ps1 -Image goalroute-backend:latest
docker run --rm --network none --workdir /app `
  --volume "D:\Project\graduation project\GoalRoute-backend\backend:/app" `
  goalroute-backend:latest sh -c "ruff check . && mypy app"

# runtime 镜像
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-runtime.ps1

# 运行栈
docker ps --format "{{.Names}} {{.Status}}"
Invoke-RestMethod http://127.0.0.1:8080/api/v1/ready
```

#### 当前未关闭

- **生产/共享 BLOCK**：缺主机、域名/TLS、密钥托管、容量评估；runtime 镜像只是本机可连库就绪，不是生产验收。
- **CI 未远端实跑**：`image-build` 与历史 `secret-scan` 只在本地验证过，需 push/PR 后核验。
- **gitleaks 级规则库/熵评分**仍未落地；当前是零依赖四条规则 + HEAD 可达历史。
- **备份**已有本机保留份数，但没有定时、异地、生产 RPO/RTO。
- **前端/人工**：读屏、Playwright E2E、跨时区人工复核、`DUE_SOON_DAYS` 前端硬编码未做。
- **U-05 生成执行者失效**仍 `PENDING_VALIDATION`，未获定稿授权，不要擅自实现。
- 演示数据 2 条 `PENDING_REVIEW` 仍待审阅，不删数据。

#### 工作边界（2026-11-20 用户已扩权）

- 用户已明确：「可以继续优化深化功能或者新增功能，同时写好相关文档」。
- 仍保持：不 push/merge（除非用户明确要求）、不改冻结口径、不解除生产/共享 BLOCK、不触碰主工作树前端未提交文件、不在没有定稿的情况下做 U-05。
- 用户要求「非必要不询问我」：可自行做合理技术决策，但要把边界、代价与未验证项写进结果和文档。
- Windows/Git Bash 用 `MSYS_NO_PATHCONV=1`；PowerShell 向原生命令传 Python `-c` 用外双引号、内单引号。

#### 证据索引

- [`docs/testing/evidence/2026-11-20-runtime-image/`](../testing/evidence/2026-11-20-runtime-image/README.md)
- [`docs/testing/evidence/2026-11-20-history-secret-scan/`](../testing/evidence/2026-11-20-history-secret-scan/README.md)
- [`docs/testing/evidence/2026-11-20-image-tag/`](../testing/evidence/2026-11-20-image-tag/README.md)
- [`docs/testing/evidence/2026-11-20-backup-retention/`](../testing/evidence/2026-11-20-backup-retention/README.md)
- [`docs/testing/evidence/2026-11-20-gates/`](../testing/evidence/2026-11-20-gates/README.md)
- [`docs/testing/evidence/2026-11-20-integration-review/`](../testing/evidence/2026-11-20-integration-review/README.md)
- [`docs/testing/evidence/2026-11-20-a4/`](../testing/evidence/2026-11-20-a4/README.md)
- [`docs/testing/evidence/2026-11-20-a5/`](../testing/evidence/2026-11-20-a5/README.md)
- [`docs/testing/evidence/2026-11-20-test-script/`](../testing/evidence/2026-11-20-test-script/README.md)
- [`docs/testing/evidence/2026-11-20-test-profile/`](../testing/evidence/2026-11-20-test-profile/README.md)
- [`docs/testing/evidence/2026-11-20-lint/`](../testing/evidence/2026-11-20-lint/README.md)
- [`docs/testing/evidence/2026-11-20-u13/`](../testing/evidence/2026-11-20-u13/README.md)

## 11. 读什么、按什么顺序

| 顺序 | 文件 | 用途 |
| --- | --- | --- |
| 1 | 本页，先看 §10.8 | 当前分支入口、实测、未关闭项与证据索引；`dev/backend-plan-20261120` HEAD `0e5b753` |
| 2 | [handover-kickoff.md](handover-kickoff.md) | 开场指令。已按 2026-11-20 后端分支刷新，可直接复制发送 |
| 3 | [PROJECT_STATUS.md](../PROJECT_STATUS.md) | 闸门与阶段状态 |
| 4 | [TASK_LEDGER.md](TASK_LEDGER.md) | 任务台账（待办/在办/待审/已合入/阻塞） |
| 5 | [GOVERNANCE.md](GOVERNANCE.md) / [AGENT_ROLES.md](AGENT_ROLES.md) | 角色、所有权、升级规则 |
| 6 | [DECISIONS.md](DECISIONS.md) | 已定决策（超时、可观测、CI、冻结口径） |
| 7 | [api-skeleton.md](../design/api-skeleton.md) | 接口契约与路径/操作计数 |
| 8 | [09-frontend-acceptance-checklist.md](../design/09-frontend-acceptance-checklist.md) | A11–A13 验收口径 |
| 9 | [testing/README.md](../testing/README.md) | 测试策略与证据索引 |
| 10 | [thesis/README.md](../thesis/README.md) / [demo/](../demo/) | 论文与答辩材料 |
| 11 | [model-settings.md](../design/model-settings.md) | 模型配置：持久化与优先级、热更新、密钥只写不读、连接测试与审计 |

`MAIN_AGENT_HANDBOOK.md` 是旧的“主 agent”角色手册，部分内容已与当前状态不符；以本页和 `PROJECT_STATUS` 为准。
