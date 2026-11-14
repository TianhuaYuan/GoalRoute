# GoalRoute Agent 交接手册

> 面向：从零接手本仓库的 agent 或人。先读本页，再按 §11 看专题文档，不要先翻历史聊天记录。
> 基线：`origin/main` = `27f1176`（#237 截图重拍清单与状态口径；其前 `205ec79` 为 #233 区分「找不到」与「读取失败」、`17b3225` 为 #235 新增 `/today` 并作为默认落点、`8f76561` 为 #236 交接手册刷新、`ec246d2` 为 #234 论文焦点环口径刷新、`e703d20` 为 #232 PR-C 口径更正与两条 Tailwind v4 坑、`8be7bff` 为 #231 按钮焦点环 / 按下态 / 表单 aria-invalid、`b49ccd6` 为 #230 论文测试与迁移数字刷新；再前 `c8e8b52` 为 #226 交接文档刷新、`3bf0209` 为 #225 PR-C 第一批落地、`17e07e5` 为 #224 PR-D 清点、`80e0110` 为 #223 PR-B 文案、`16e4dc0` 为 #222 PR-C 复核、`27b25cb` 为 #221 PR-C 清点、`2372bb1` 为 #220 PR-B1 表格自适应、`61d5298` 为 #219 主角核验、`cdba449` 为 #218 深色回归、`5e77dd6` 为 #217 PR-A 后 6 列复核、`783bcda` 为 #216 PR-A 字号阶梯与默认 6 列、`0845ffe` 为 #213 时区口径；再前 `08b6479` 为 #206 视觉收尾、`2ed185d` 为 #194 模型配置页与运行期热更新、`b53e501` 为 #189 第五轮深色主题与证据入库）。本页所有状态都括注实测命令或文档出处；无出处的判断标「未验证」。
> 本页不复制其他文档正文，只给结论、命令和链接。

## 三十秒看完

| 问题 | 答案 |
| --- | --- |
| 这是什么 | 个人学习/个人项目的中长期目标规划与执行系统。模型只读业务数据、产出**待审方案**，用户确认后由后端原子写入 |
| 现在在哪 | `origin/main` = `27f1176`（#237；运行源见 §4.1）。真实模型已接入（DeepSeek `deepseek-flash`，`D-2026-11-13-01`），评测集 v3（10 例六断言全量）+ 质量口径 v1 十轮分布落地，现行提示词 **v2.3**；方案历史页（R11/R5）与会话页（R12）已上线；第五轮深色主题与语义色 token 已合入（#189，设计决定见 [doc 12](../design/12-visual-and-motion-references.md) §10）；模型配置页 `/settings/model` 已上线（数据库优先于 `.env`，密钥只写不读，保存即时生效、不重启后端，解密失败显示 `apiKeyState=undecryptable`）。2026-11-15 设计主线：PR-A 字号阶梯（正文 13px / H1 28px，2.15 倍）与任务表默认 6 列已合入，PR-B1 自适应后 1024 零横滚（718/718）；PR-B 文案、PR-C 实现（#225 第一批落地、#232 口径更正）、PR-D1 焦点环 / 按下态 / 表单 aria-invalid（#231）、PR-D2 区分「找不到」与「读取失败」（#233）、PR-E1 新增 `/today` 并作为默认落点（#235，`/` 现在跳 `/today`）均已合；截图已于 2026-11-15 按 `27f1176` 重拍 27 张（验收 13 + 彩排 12 + `/today` 2，旧图改名 `*-1108.png`；逐张像素尺寸、sha256 与 `/today` 三档实测见 [`05-test-evidence-index.md`](../thesis/05-test-evidence-index.md) §3.1 与 §10.6）。后端 214 passed（26 个测试文件）/ 前端 29 文件 177 用例（取自 PR #235 CI，run `43626679226`） |
| 能跑吗 | 能。2026-11-14 早实测 `docker ps`：db / backend / redis / grafana / frontend-app(8080) 5 个容器 Up 且 healthy，`/api/v1/ready` 返回 `{"status":"ok"}`、`http://localhost:8080/` 返回 200；两个 exporter 与 edge 未起。若容器停机：先启动 Docker Desktop，再 `docker compose --profile frontend run --rm frontend npm run build` 与 `docker compose up -d frontend-app`（`frontend` 是一次性构建容器，常驻服务是 `frontend-app`） |
| 主链路通吗 | 通。登录 → 目标 → 方案预览 → 确认写入 → 改任务状态 → 记执行 → 统计/日历 → 看板，2026-11-15 按 `27f1176` 重拍彩排截图（12 张，看板/执行/日历与方案/任务分目标执行）；真实 provider 生成 → 确认 → 追加调整全链 2026-11-13 已实机走通（`real-provider/confirm-chain.md`） |
| 最大的缺口 | ① 容量遵守（Q1）在「截止日期 × 目标体量」冲突场景系统性失败（empty-goal 类用例三版提示词均 7–9/10 败，max 1.6 倍周负载），提示词层修不掉——升级为校验拒绝需用户批准；② 完整业务联调仍是接口级证据，**人工 UI 点检未做**；③ 浏览器/UI 下真实 provider 路径未点检；④ 消融与其他模型/温度对比未做（分布仅单一配置） |
| 下一步做什么 | 按 §10 领下一项仍开放的台账；新增页面类需求先问范围 |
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
| **必须能复现** | 后端 `214 passed`、前端 `26 文件 / 163 用例`、OpenAPI 对外 `30 路径 / 36 操作`、迁移单 head `0009` | 命令跑出上述数字；不一致即失败 | CI run `43621982050`（#224）；[coverage-baseline](../testing/coverage-baseline.md) |
| **论文口径** | docx `40 页 / 22073 字 / 19 表 / 5 图`（2026-11-14 增补深色主题段与可访问性段后 Word COM 重生成实测）；论文与答辩材料引用同一组数字 | 论文线确认后全仓一致，[PROJECT_STATUS](../PROJECT_STATUS.md) §1 | `docs/thesis/GoalRoute-毕业设计论文.docx` |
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

### 4.1 运行源是哪一棵树（2026-11-15 更新）

- **当前可用的运行源 = `C:\Users\Tianhua\Documents\Trae-CN\temp_20261114_05\GoalRoute-work`**（可写临时克隆）：本地 `main` 与 `origin/main` 同为 `17e07e5`（#224，2026-11-15 实测 `git status --short` 为空、`git ls-remote origin main` 同为 `17e07e5c9…`）；8080 页面、后端容器与 `frontend/dist` 都由这棵树构建。
- **`D:\Project\graduation project\GoalRoute` 曾长期半同步**：`HEAD` 停在 `c3668d0`（#181），本地 `origin/main` 引用停在 `d769e41`，40 余个文档/前端文件落后主干（例：论文 docx 与 `docs/testing/README.md` 停在 `400da1a` 时点）。2026-11-14 收尾已逐文件与 `origin/main` 比对，结论是**全部落后、没有主干缺失的新内容**，并已把补丁与未跟踪文件备份到工作区外；但受 §5「工具会话写不进 `D:\Project`」限制，这棵树**在本次收尾仍未完成对齐**。
- 在**自己的终端**补齐对齐：`git fetch origin` → `git switch main` → `git reset --hard origin/main`，然后确认 `git rev-parse HEAD` 为 `17e07e5` 且 `git status` 为空。
- **给接手人**：拉代码前先跑一次 `git status`；**不要拿半同步的树跑 `docker compose`**——容器名固定 `goalroute-*`，后起的实例会接管正在跑的那一套（§5 坑 4）。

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
| **已冻结数字不许随手改**：`214 passed`（2026-11-14 因模型配置新增 13 条；此前 165→197→200→201）、`2836 语句 / 169 missed / 94%`（此前 2806/168）、`26 文件 / 163 用例`（2026-11-15 CI `43621982050` 实测；此前 25/158→24/151→20/129）、`30 路径 / 36 操作`、docx `40 页 / 19 表 / 5 图`（2026-11-14 深色主题段增补后复测） | 全仓多处引用，论文与答辩按同一口径；2026-11-13 经用户批准整体移动（论文 md 线同批），2026-11-14 因深色主题与空态用例把前端 149→151、模型配置 +7 到 158，2026-11-15 设计批（PR-A/B1）把前端 158→163（+1 文件 / +5 用例）；之后再改仍需论文线与工程线一起动 | 曾整轮统一刷新（#160/#161）；2026-11-13 第二、三次整体移动（接入真实 provider + 评测集 v2 + 质量口径 10 轮分布）；2026-11-14 收尾对齐与模型配置（#194）；2026-11-15 PR-A/B1/PR-C/PR-D（#216–#224） | `grep -r "201 passed\|158\|30 路径"` 应一致；历史时点记录保留原数字 |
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
| 3 本地验证 | 后端全量 + 静态检查；前端单测 + 构建；必要时迁移/接口手测 | `pytest -q` → `214 passed`；`ruff`/`mypy` 0 错；`npm test` → `26/163`；`npm run build` 通过 |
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

**2026-11-15 更新**：`origin/main` 已前进到 `c8e8b52`（#226）。下表标「11-15」的行是本轮实测；其余行仍是 2026-11-14 读数（容器、卷、磁盘、论文 docx 未重测），不要当成今天的状态引用。本页补记（#227）合并后，`main` 只会比 `c8e8b52` 多一个纯文档提交，代码状态与下表一致；接手时以 `git ls-remote origin main` 为准，若多出的提交标题含 `docs(handover)` 即属本页自身。

| 项 | 值 | 实测来源 |
| --- | --- | --- |
| `origin/main`（11-15） | `c8e8b52`（#226；其前 `3bf0209` 为 #225、`17e07e5` 为 #224、`80e0110` 为 #223、`16e4dc0` 为 #222、`27b25cb` 为 #221、`2372bb1` 为 #220、`61d5298` 为 #219、`cdba449` 为 #218、`5e77dd6` 为 #217、`783bcda` 为 #216、`0845ffe` 为 #213） | `git ls-remote origin main` |
| 最近提交（11-15） | `c8e8b52` #226 / `3bf0209` #225 / `17e07e5` #224 / `80e0110` #223 / `16e4dc0` #222 / `27b25cb` #221 | `git log --oneline -6` |
| 开放 PR（11-15） | 0（#216–#226 已全部合入；PR-C 余下五类与 PR-D 实现尚未开分支） | `gh pr list --state open` |
| CI（11-15） | `c8e8b52`（#226）的 run `43622527970`：`backend` pass（1m54s）、`frontend` pass（1m15s）；#225 `3bf0209`、#224 `17e07e5`（run `43621982050`）、#222/#221/#220/#219 同批均双绿 | `gh pr checks`；`gh run view 43622527970` |
| 运行容器 | 9 个 Up：5 个 GoalRoute healthy（backend 8000 / db 5432 / redis 6379 / grafana 3000 / frontend 8080）+ 4 个 shiping-ragflow（es / mysql / redis / ragflow-cpu）；`docker ps -a` 中**已退出容器 0 个**（10 个已于当日清理，回收可写层约 65.5 MB）。`/api/v1/ready` 返回 `{"status":"ok"}`；`http://127.0.0.1:8080/` 返回 200，线上 `index-C0-kBLhq.js` 的 SHA256 与磁盘 `frontend/dist` 同名文件一致（`AAF513CF…B8B9EF`） | `docker ps -a`；`Invoke-WebRequest`；`Get-FileHash` |
| 热更新实测 | 后端容器 `StartedAt` = `2026-11-14T10:02:32.053252296Z`；在 `/settings/model` 里把 provider 由 mock 切到 openai 并各生成一次调整建议后，`StartedAt` **未变**、`RestartCount=0`：配置改动从数据库即时读取生效，不重启后端容器 | `docker inspect goalroute-backend`；[e2e-result.json](../testing/evidence/2026-11-14/model-settings/e2e-result.json) |
| 后端测试 | `214 passed`（2026-11-14 容器实测；26 个测试文件，`--collect-only` 合计 214；较上一版 +13，来自 `test_model_settings.py`）；覆盖率 `2836 / 169 / 94%` 沿用 2026-11-13 同批 | `docker exec goalroute-backend python -m pytest -q`；[coverage-baseline](../testing/coverage-baseline.md) |
| 后端测试文件 | 26 个 `test_*.py` | `pytest --collect-only -q` 按文件聚合 |
| 前端测试（11-15） | `26 文件 / 163 用例`（CI run `43621982050` 的 frontend job 实测 `Test Files 26 passed`、`Tests 163 passed`；较上一版 +1 文件 / +5 用例，来自 PR-A 与 PR-B1 的断点/列宽用例）。本机 `frontend/node_modules` 未装 vitest，未在本机复跑 | `gh run view 43621982050 --log --job 132529465357` |
| OpenAPI | 对外 `30 路径 / 36 操作`（本机含 demo 两条为 `32/38`） | [api-skeleton](../design/api-skeleton.md) §14 |
| 迁移 | 单 head `0009_model_settings_audit` | `alembic current`（文档/CI 记录） |
| 论文 docx | `40 页 / 22073 字 / 19 表 / 5 图`（2026-11-14 增补深色主题段与可访问性段后 Word COM 重生成实测；目录域与页码域已刷新） | Word `ComputeStatistics`；`docs/thesis/GoalRoute-毕业设计论文.docx` |
| 演示数据 | `demo@goalroute.dev`：**3 目标 / 17 任务 / 1 待审**；`reset` 后为 1 目标 / 5 任务，`reset + seed` 回到当前值 | `psql` 计数；[demo 路由](../../backend/app/api/routes/demo.py) |
| 深色主题 | 第五轮深色主题已合入（#189 实现与证据、#188 设计决定/论文/答辩材料）：双层 token、四组语义色三元组、26/26 对比度实测通过；浅色未重做。见 [doc 12](../design/12-visual-and-motion-references.md) §10 与 [`evidence/2026-11-14/round5-dark/`](../testing/evidence/2026-11-14/round5-dark/README.md)（23 张 PNG + 量测 JSON） | 目录内 `README.md`、`contrast-dark.json` |
| 本轮视觉收尾 | #203–#206（`08b6479`）：1280 列宽下任务表列宽策略与操作列常显；执行记录首屏容器化；看板与任务表共用状态胶囊、列内空态与列头副标题统一；日历跨月日期对比度、排序提示与列按钮可用性；方案历史/会话记录空态不再横贯分隔线。改前基线 `round6-audit/`、改后复测 `round7-audit/`，逐项对应见 [`evidence/2026-11-14/round6-audit/README.md`](../testing/evidence/2026-11-14/round6-audit/README.md) | 目录内 `README.md`、`measure-*.json` |
| 复测证据 | [`evidence/2026-11-14/`](../testing/evidence/2026-11-14/)：九页 1440×900 截图 + `acceptance-measure.json`；`console-check.json` 覆盖统计 / 看板 / 日历三页，console error 0、页面异常 0、≥400 响应 0 | 目录内 `README.md` |
| 磁盘 | C 约 30 GB / D 约 35 GB 可用（实测 29.8 / 35.4，不写死小数） | `Get-PSDrive C,D` |
| 悬空卷 | 保留 5 个 goalroute 前缀卷未删：`goalroute_frontend_node_modules`、`goalroute_frontend_node_modules_wt`、`goalroute_garage_data`、`goalroute_loki_data`、`goalroute_prometheus_data` | `docker volume ls -f dangling=true` |
| 本地分支 / 工作树（11-15） | 本地分支 4 个：`main`、`docs/consistency-notes-1115`、`docs/pr-a-before-baseline`、`fix/mobile-touch-and-affordances`（后三个是设计批的残留短分支，是否删由用户定）；工作树 **1 个** = 本临时克隆（`git worktree list` 只剩 `C:/Users/Tianhua/Documents/Trae-CN/temp_20261114_05/GoalRoute-work`），`D:\Project` 那棵树已不在 worktree 列表里 | `git worktree list`、`git branch --list` |
| 2026-11-15 设计批（11-15） | PR-A（#216）：字号阶梯上半段落地，正文 13px、H1 28px（28/13 = 2.15 倍），任务表默认 **6 列**；#217 6 列 × 768/1024/1180/1279 实测；#218 深色对比度四档回归；#219 1440 首屏「一页一个主角」13 页核验（12 页主角唯一，统计页 24/600 三处同级并列）；PR-B1（#220）：任务表按可见列求和算最小宽，1024 表 718 / 容器 718 零横滚，展开 9 列最小宽 954 只在表格容器内滚；PR-B（#223）全站文案改写；PR-C（#221/#222）九类重复实现清点、PR-D（#224）交互态/键盘/错误态清点。证据见 [`evidence/2026-11-15/`](../testing/evidence/2026-11-15/) | [pr-b1/README.md](../testing/evidence/2026-11-15/pr-b1/README.md)、[hero-1440.md](../testing/evidence/2026-11-15/hero/hero-1440.md)、[pr-c-plan.md](../testing/evidence/2026-11-15/pr-c/pr-c-plan.md)、[pr-d-plan.md](../testing/evidence/2026-11-15/pr-d/pr-d-plan.md) |
| 时区口径（2026-11-15 修） | 「今天」统一为 `Asia/Shanghai`：`backend/app/services/planning.py` 改 `datetime.now(USER_TIMEZONE).date()`，与 stats/calendar 同源；PR [#213](https://github.com/TianhuaYuan/GoalRoute/pull/213) `0845ffe` | [D-2026-11-15-01](DECISIONS.md)；`git log --oneline -3` |

## 10. 待办与遗留

> 10.1–10.5 已于 2026-11-14 收尾按 `origin/main` = `8099ecb` 全部复核重写；#194 合并后再按 `2ed185d` 复测 §9。**10.6 是 2026-11-15 设计批的进展与在办清单，接手先看它。** 2026-11-08 的工作树记录已失效，不要再去 `C:\Users\Tianhua\Documents\Trae-CN\temp_20261103_01` 或同级 `GoalRoute-wt-*` 目录找东西。每项都给复核命令；未决定的事不要自行处理。

### 10.1 工作树与未提交改动（已关闭）

2026-11-14 收尾实测：工作树只有 1 个（`D:/Project/graduation project/GoalRoute`），`git stash list` 为空，无未提交的业务/代码改动。`git status --short` 仍会列出文档差异：本地 `HEAD` 停在 `c3668d0`，而 #182 的 27 个文档文件、#188 的深色主题文档、#189/#190 的前端与证据都已合入 `main`，工作区仍停在 `400da1a` 时点、相对旧 `HEAD` 显示 28 个 modified；`docs/testing/evidence/2026-11-14/` 是 400da1a 时点的未跟踪副本，缺 `round5-dark/`。这是 §5 第一条写权限限制造成的，不是未完成的工作。此前记录的 `GoalRoute-wt-demo`（7 项）、`GoalRoute-wt-test`（5 项）目录在 `D:\Project` 与 `C:\Users\Tianhua\Documents`（深度 ≤5）下均不存在，无改动可找回，也无需再决定“提交 / 导出补丁 / 丢弃”。

复核命令：

```
git -C "D:\Project\graduation project\GoalRoute" status --short
git -C "D:\Project\graduation project\GoalRoute" stash list
git -C "D:\Project\graduation project\GoalRoute" worktree list
```

### 10.2 分支（已收敛）

2026-11-14 收尾实测：本地分支 **1 个**（`main`；本地 `HEAD` 停在 `c3668d0`，工作区内容停在 `400da1a` 时点、未含 #188/#189/#190 文档与 `round5-dark/` 证据），`git stash list` 为空，无 tag。旧记录里的 19 个本地残留分支已不存在，`git branch -D` 的批量删除注意事项随之失效。

2026-11-15 复测（覆盖上式）：本地 4 个分支、1 个工作树，见 §9 最后几行；`D:/Project` 那棵树已不在 worktree 列表里，10.1 的「唯一工作树」描述作废。

远端仍有 **84** 个 `origin/*` head（含 #174–#181 留下的 `cursor/*`、`docs/*`、`feat/*`）。squash 合并后这些 head 相对 `main` 仍显示 1–2 个提交属正常现象，不代表有未合入工作。是否清理远端分支需用户决定，本次不动。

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
| 真实模型 API key | **已接入并验证**（#178）：DeepSeek `deepseek-flash`，key 仅本机 `.env`；生成 → 确认 → 追加调整全链已实机走通。演示前确认 `docker compose up -d backend` 且 `/diagnostics/...` 显示 `effective=openai` | key 保管在用户本机 | `.env.example`；[MODEL_PROVIDER_SETUP](MODEL_PROVIDER_SETUP.md)；[real-provider 证据](../testing/evidence/2026-11-13/real-provider/README.md) |
| 生产/共享环境 | **BLOCK**：缺主机、域名/TLS、密钥托管、容量评估 | 用户 | [PROJECT_STATUS](../PROJECT_STATUS.md) §2 |
| 浏览器 E2E 入 CI | 未做；只有一次性 Chrome headless + CDP 证据 | 需外网/预装浏览器 + 隔离测试库授权 | [delivery-checklist](../demo/delivery-checklist.md) §3 |
| 浏览器/UI 点检真实 provider 路径 | 未做（真实链路证据目前都是接口级） | 可选，演示前建议做一次 | [PROJECT_STATUS](../PROJECT_STATUS.md) §2 闸门 4 注记 |
| 智能体会话 / 规划轨迹 / 方案历史 | **已补前端页**（#178：`/goals/:goalId/proposals`、`/goals/:goalId/sessions`），不再是开放缺口 | — | [delivery-checklist](../demo/delivery-checklist.md) §3 |
| 覆盖率 | 94%（2836 / 169，2026-11-13 深夜实测） | 已复测，本项关闭 | [coverage-baseline](../testing/coverage-baseline.md) |
| 质量口径 v1 扩展 | **已完成并合入 #180**（`GR-T-142`/`-143` 已回填台账）：断言全 10 例、10 轮分布（v2.1 88/100、v2.3 91/100）、确定性对照 10/10、提示词 v2.3 修复 tight 例。**新遗留**：empty-goal 类场景 Q1 系统性失败（9/10），升级为校验拒绝需用户批准 | 用户批准 | [eval-set-v2.md](../testing/evidence/2026-11-13/real-provider/eval-set-v2.md) §9/§10 |
| `AGENTS.md` 把 Ant Design 6 写成现行栈 | 已改。现行基线为 React 19 + Vite 7 + Tailwind CSS 4 + Radix；`docs/ai/` 里仍把 antd 当成现行栈的句子一并改了。历史 ADR、台账、证据不改。生产/共享环境仍 BLOCK | 程序总负责人代审 | `AGENTS.md`；`frontend/package.json` |
| 深色主题与语义色 token | **已合入**（#189 实现与证据、#188 设计决定/论文/答辩材料）：双层 token、四组语义色三元组、`--gr-track` / `--gr-row-line` / `--gr-shadow-card`、26/26 对比度实测、浅色未重做；`index.css` 顶部明度注释已由前端在 #189 校正为 `#1c2029` / `#262b35` | 无开放项；后续改色先读 [doc 12](../design/12-visual-and-motion-references.md) §10 | [round5-dark](../testing/evidence/2026-11-14/round5-dark/README.md) |

### 10.5 本轮遗留与本轮踩到的坑

| 项 | 事实 | 处理 |
| --- | --- | --- |
| 5 个悬空卷 | 见 10.3：`goalroute_frontend_node_modules`、`goalroute_frontend_node_modules_wt`、`goalroute_garage_data`、`goalroute_loki_data`、`goalroute_prometheus_data` | 保留；删除需用户点头（`docker volume rm`），删了下次 `up` 会重建 |
| 本地 `HEAD` 未同步 | `D:\...` 停在 `c3668d0`，工作区内容停在 `400da1a` 时点、落后 `main` 三个文档/前端提交（#188/#189/#190）；原因是 §5 第一条写权限限制 | 在用户自己的终端执行 `git fetch && git reset --hard origin/main`（不会删未跟踪文件） |
| `GH_TOKEN` 对私有库无权限 | 环境里的 `GH_TOKEN`（`ghu_`）访问 `TianhuaYuan/GoalRoute` 返回 404 | 见 §5 第二条：先清 `GH_TOKEN` / `GITHUB_TOKEN`，改用 keyring 的 `gho_` |
| 一次 `git fetch` 权限拒绝 | 2026-11-14 09:42 `git fetch --all --prune` 报 `.git/FETCH_HEAD: Permission denied`，紧接重试退出码 0；当时未查到 `git` 进程 | **原因已定位**：同 §5 第一条——fetch 需要在 `.git` 下新建临时/pack 文件，被写白名单拒绝；遇此改到白名单目录执行，不要删除或改写 `.git/FETCH_HEAD` |
| 远端分支 84 个 | 见 10.2 | 保留；是否清理需用户决定 |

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

**在办 / 未开始（不要替它们写结论）**

| 项 | 状态 | 输入 | 备注 |
| --- | --- | --- | --- |
| PR-C 实现（余下五类） | 部分已合：#225 已落地面包屑/圆角/按钮/进度条；仍在办：卡片、空态、状态、表格、页头五类 | [pr-c-plan.md](../testing/evidence/2026-11-15/pr-c/pr-c-plan.md) | 面包屑、圆角、按钮三处由用户拍板后已合；余下五类的范围以用户发话为准，本页不预判结果 |
| PR-D 实现 | D1 已合（#231）、D2 已合（#233）；其余按 `pr-d-plan.md` 的事后批注判读 | [pr-d-plan.md](../testing/evidence/2026-11-15/pr-d/pr-d-plan.md) | 必修 1（焦点环）与「`active:` 缺失」已由 #231 实现，实现方案与计划建议不同，见原文批注；未做项以用户派单为准 |
| PR-E | E1 已合（#235）：新增 `/today` 并作为默认落点，`/` 跳 `/today` | `frontend/src/pages/TodayPage.tsx` | 后续 E 项未开；论文截图重拍清单见 [`05-test-evidence-index.md`](../thesis/05-test-evidence-index.md) §3.1 |
| 死代码清理：`MetricAnchor` + `.dash-meter` | 未做，**前置已解除**（`/today` 已由 #235 合入），等派单 | 2026-11-15 独立复核：`MetricAnchor.tsx:99` 仍是手写进度条（`style={{ width: \`${meter.percent}%\` }}`），`index.css:567-580` 的 `.dash-meter` / `.dash-meter__fill` 与 `:755` 的覆盖规则仍在；页面上 `.dash-meter` 计数为 0（未挂载），只有它自己的测试引用 | 原延后原因（`/today` 可能同改 `index.css`）已消失；删除时**连它的测试一起删**——现在这份测试守的是一段没人用的代码，比没有测试更糟 |

**仍未关闭的数字/口径遗留**

- 统计页 24/600 三处同级并列（`hero-1440.md` §3）：已作为 PR-C 输入，未改代码。
- 深色主题下「·」分隔符 1.75:1：按装饰档保留，不改。
- 1024 零横滚已在 PR-B1 达成（718/718），9 列展开时容器内滚动属预期；复测命令见 `pr-b1/` 目录。

## 11. 读什么、按什么顺序

| 顺序 | 文件 | 用途 |
| --- | --- | --- |
| 1 | 本页 | 全貌、边界、流程 |
| 2 | [handover-kickoff.md](handover-kickoff.md) | 可直接发给下一个 agent 的开场指令 |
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
