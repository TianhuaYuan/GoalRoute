# GoalRoute Agent 交接手册

> 面向：从零接手本仓库的 agent 或人。先读本页，再按 §11 看专题文档，不要先翻历史聊天记录。
> 基线：`origin/main` = `a5e2792`（#180 已合入评测集 v3 断言全量、10 轮分布、确定性对照、提示词 v2.3 与论文/治理同步；其前 `3072bc8` 为 #179 对齐批、`7c8ea90` 为 #178 真实 provider 批）。本页所有状态都括注实测命令或文档出处；无出处的判断标「未验证」。
> 本页不复制其他文档正文，只给结论、命令和链接。

## 三十秒看完

| 问题 | 答案 |
| --- | --- |
| 这是什么 | 个人学习/个人项目的中长期目标规划与执行系统。模型只读业务数据、产出**待审方案**，用户确认后由后端原子写入 |
| 现在在哪 | `origin/main` = `a5e2792`（#180）。真实模型已接入（DeepSeek `deepseek-flash`，`D-2026-11-13-01`），评测集 v3（10 例六断言全量）+ 质量口径 v1 十轮分布落地，现行提示词 **v2.3**；方案历史页（R11/R5）与会话页（R12）已上线。后端 201 passed / 前端 24 文件 149 用例 |
| 能跑吗 | 能。2026-11-14 早实测 `docker ps`：db / backend / redis / grafana / frontend-app(8080) 5 个容器 Up 且 healthy，`/api/v1/ready` 返回 `{"status":"ok"}`、`http://localhost:8080/` 返回 200；两个 exporter 与 edge 未起。若容器停机：先启动 Docker Desktop，再 `docker compose --profile frontend run --rm frontend npm run build` 与 `docker compose up -d frontend-app`（`frontend` 是一次性构建容器，常驻服务是 `frontend-app`） |
| 主链路通吗 | 通。登录 → 目标 → 方案预览 → 确认写入 → 改任务状态 → 记执行 → 统计/日历 → 看板，2026-11-08 实机彩排留了截图；真实 provider 生成 → 确认 → 追加调整全链 2026-11-13 已实机走通（`real-provider/confirm-chain.md`） |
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
| **必须能复现** | 后端 `165 passed`、前端 `20 文件 / 129 用例`、OpenAPI 对外 `30 路径 / 36 操作`、迁移单 head `0007` | 命令跑出上述数字；不一致即失败 | CI run `42471440108`；[coverage-baseline](../testing/coverage-baseline.md) |
| **论文口径** | docx `39 页 / 19 表 / 5 图`（2026-11-13 第三批手术后 Word 实测）；论文与答辩材料引用同一组数字 | 论文线确认后全仓一致，[PROJECT_STATUS](../PROJECT_STATUS.md) §1 | `docs/thesis/GoalRoute-毕业设计论文.docx` |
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
docker compose exec -T backend alembic current                    # 0007_agent_message_idempotency (head)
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
| `MODEL_PROVIDER` / `MODEL_API_KEY` 等 | 接真实模型时 | 留空 = 确定性 provider，无 key 也能跑通 |
| `GRAFANA_ADMIN_PASSWORD` | 仅 `--profile observability` | 其余场景留占位值 |
| `SESSION_COOKIE_SECURE` | 一般不动 | 默认 `true`；`localhost` 属安全上下文，不受影响 |

演示数据：`demo@goalroute.dev / DemoPass123!`；种子脚本写 1 目标/2 阶段/5 任务/1 待审方案，页面「填充演示数据」= `POST /api/v1/demo/seed` 另写 2 目标/12 任务/4 条执行记录，`reset` 只删 `演示 · ` 前缀。细节见 [docs/dev/docker.md](../dev/docker.md)。

**一台机器只保留一个活动工作树**：容器名固定 `goalroute-*`，多工作树会互相接管容器；切换前用 `docker compose config` 确认挂载路径。

## 5. 最容易踩的五个坑

| # | 坑 | 症状 | 原因 | 正确做法 |
| --- | --- | --- | --- | --- |
| 1 | 改 `.env` 后 `restart` | 变量改了但行为不变（演示接口仍 404、模型仍走 mock） | `restart` 复用原容器环境，不重读 `.env` | `docker compose up -d --force-recreate <service>`；改代码才用 `restart backend`（uvicorn 无热重载） |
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

## 6. 不可回退的边界

这些不是建议，是已经定过、付过代价的结论。要改先问用户，并说明为什么原结论失效。

| 边界 | 为什么定成这样 | 当初的代价 | 怎么自查 |
| --- | --- | --- | --- |
| **前端栈锁定**：React 19 + Vite 7 + Tailwind 4 + Radix + FullCalendar 7 + ECharts 6 | ADR-0001 D2；全部业务页与设计 token 都按这套实现 | 曾整套重写一次（`be64b2b`，主题/动效/组件全换现成方案）；再换一次等于重做前端 | `frontend/package.json` 依赖清单 |
| **antd / `@ant-design/pro-components` / Umi 不许回来** | 与 Tailwind + Radix 体系冲突，会同时存在两套样式与两套组件语义 | 已经付出一次全量替换成本；历史文档里的 antd 描述是残留，不是依据 | `Select-String -Path frontend/src/**/*.ts* -Pattern "from 'antd'"` 应为 0 |
| **字号只用 token 阶梯**：12 / 13 / 14 / 16 / 20 / 28，禁止 15 / 17 / 18 / 26 等中间值，也不再补 34px 档 | #175 把 `--text-*` / `--gr-text-*` 定在这六档（`--text-3xl` 与 `.gr-metric` 都是 28px）。没有 antd，也没有 `ConfigProvider`。未加第七档 | tasks 页曾出现 2 个 10px 排序箭头，改 12px 后才通过；看板列头由 13px/600 改为 16px/600，与 12px hint 拉开 | `frontend/src/index.css`；`frontend/src/theme.hierarchy.test.ts` 锁定阶梯，并断言不含 `ConfigProvider` / antd；[05-visual-direction](../design/05-visual-direction-and-tokens.md) |
| **不引入新的动画库、不引入网络字体** | `motion` + `tw-animate-css` 已够用；网络字体在离线答辩环境不可用，且有隐私与首屏成本 | 字体走系统栈（`theme.tsx` 的 `fontFamily` / `fontFamilyCode`）；换字体会让全部截图证据失真 | 新增依赖必须能对应明确需求；`index.css` 不应出现 `@import url(...)` |
| **安全默认不许为测试降级**：`SESSION_COOKIE_SECURE`、CSRF、账号隔离、`DEMO_DATA_ENABLED=false` | 这些是产品红线，不是环境变量便利项 | ① 测试曾被 Secure cookie 打红，正确修法是 conftest 固定策略；② CSRF 非 ASCII 曾 500，是真实漏洞修复 | `backend/tests/conftest.py`、`test_security_negative.py` |
| **已冻结数字不许随手改**：`201 passed`（2026-11-13 起；此前 165→197→200→201 同日三批移动）、`2836 语句 / 169 missed / 94%`（此前 2806/168）、`24 文件 / 149 用例`（此前 20/129）、`30 路径 / 36 操作`、docx `39 页 / 19 表 / 5 图`（2026-11-13 第三批手术后复测） | 全仓多处引用，论文与答辩按同一口径；2026-11-13 经用户批准整体移动（论文 md 线同批），之后再改仍需论文线与工程线一起动 | 曾整轮统一刷新（#160/#161）；2026-11-13 第二、三次整体移动（接入真实 provider + 评测集 v2 + 质量口径 10 轮分布） | `grep -r "200 passed\|149\|30 路径"` 应一致；历史时点记录保留原数字 |
| **单一任务数据源**：看板/日历/统计都从同一份任务表派生 | 需求 §4.1 明确“不得为不同视图维护互相矛盾的任务副本” | 看板改状态复用 `PATCH` + `sourceVersion`（#99），没有另存副本 | 新增视图时先问：数据从哪来，写回走哪个接口 |
| **模型不得直接改库；未确认/校验失败数据不变** | 核心流程就是“待审方案 + 用户确认” | 确认链路补了幂等、锁、崩溃恢复测试（`test_confirm.py`） | 涉及写入的 PR 必须覆盖失败路径用例 |
| **生产/共享环境保持 BLOCK** | 缺主机、TLS、密钥托管、容量评估 | 本机能跑 ≠ 可上线；越权宣布会造成交付事故 | 文档里出现“已上线/生产可用”即为错误 |

## 7. 一次改动的完整生命周期

| 阶段 | 动作 | 命令 / 判据 |
| --- | --- | --- |
| 0 对齐 | 拉最新、确认工作区干净、确认基线 | `git fetch origin`；`git rev-parse --short origin/main`；`git status --short` |
| 1 开分支 | 从最新 `origin/main` 开短分支 | `git switch -c fix/<scope>-<short> origin/main` |
| 2 改 | 只改本任务相关文件；补成功与失败路径测试；同步受影响文档 | 不并行编辑同一文件；不动 `docs/thesis/`、`docs/demo/` 正文 |
| 3 本地验证 | 后端全量 + 静态检查；前端单测 + 构建；必要时迁移/接口手测 | `pytest -q` → `165 passed`；`ruff`/`mypy` 0 错；`npm test` → `20/129`；`npm run build` 通过 |
| 4 提 PR | 说明“做了什么 / 怎么验证 / 未做什么 / 影响数字吗” | `gh pr create`；未跑的验证必须写出来 |
| 5 等 CI | `backend` 与 `frontend` 两个 job 都绿 | `gh pr checks --watch`；红了一律不合 |
| 6 合并 | squash 合并、删远端分支 | `gh pr merge --squash --delete-branch` |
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

git / CI 于 2026-11-14 早对照 `origin/main` = `a5e2792`（#180）复核。容器、分支、CI 与工作树为当场实测；测试计数、覆盖率、OpenAPI 与论文数字沿用 2026-11-13 已归档实测（[coverage-baseline](../testing/coverage-baseline.md)、[PROJECT_STATUS](../PROJECT_STATUS.md) §1），本次未复跑。

| 项 | 值 | 实测来源 |
| --- | --- | --- |
| `origin/main` | `a5e2792`（#180 评测集 v3 断言全量、10 轮分布、提示词 v2.3 squash；其前 `3072bc8` 为 #179 对齐批、`7c8ea90` 为 #178） | `git rev-parse --short origin/main` |
| 最近提交 | `a5e2792` #180 / `3072bc8` #179 / `7c8ea90` #178 / `aa35836` #177 / `5e5a758` #176 / `8e711a6` #175 | `git log --oneline -6` |
| 开放 PR | 0（本对齐 PR 之外无其他开放 PR） | `gh pr list --state open` |
| CI | #180 的 run `43445967610`：`backend` success（1m36s）、`frontend` success（1m10s）；#179 的 run `43434906581` 亦双绿 | `gh pr checks 180` / `gh pr checks 179` |
| 运行容器 | 5 个 healthy：backend(8000) / db(5432) / redis(6379) / grafana(3000) / frontend-app(8080，容器名 `goalroute-frontend`)；postgres-exporter / redis-exporter / edge 未起。`/api/v1/ready` 返回 `{"status":"ok"}`、`http://localhost:8080/` 返回 200 | `docker ps`；`curl localhost:8000/api/v1/ready`；`curl -o /dev/null -w %{http_code} localhost:8080/` |
| 后端测试 | `201 passed`（2026-11-13 深夜容器实测，评测集 v3 + 提示词 v2.3 后；覆盖率 `2836 / 169 / 94%`） | `docker compose exec -T backend python -m pytest -q`；[coverage-baseline](../testing/coverage-baseline.md) |
| 后端测试文件 | 25 个 `test_*.py` | `Get-ChildItem backend/tests -Recurse -Filter test_*.py` |
| 前端测试 | `24 文件 / 149 用例`（2026-11-13 本机实测；新页：方案历史 / 智能体会话） | `npm test`（本机）；`frontend/src/**/*.test.tsx` 计数 |
| OpenAPI | 对外 `30 路径 / 36 操作`（本机含 demo 两条为 `32/38`） | [api-skeleton](../design/api-skeleton.md) §14 |
| 迁移 | 单 head `0007_agent_message_idempotency` | `alembic current`（文档/CI 记录） |
| 论文 docx | `39 页 / 19 表 / 5 图`（2026-11-13 第三批手术后 Word 实测、目录域刷新：新增十轮分布与提示词迭代两段、表6-3 重写为 v3 口径） | [PROJECT_STATUS](../PROJECT_STATUS.md) §1 |
| 本地分支 / 工作树 | 本工作树仅 `main` 一个本地分支；工作树 1 个（`GoalRoute`，`a5e2792 [main]`）；远端分支 88 个（`git branch -r` 实测，`git branch -a` 计 89 行） | `git branch`、`git worktree list` |

## 10. 待办与遗留

> 10.1–10.3 仍是 2026-11-08、`main` = `bce3121` 的工作树记录，本次未复测。10.4 于 2026-11-14 按 `origin/main` = `a5e2792` 对齐（#180 后）。每项都给复核命令；未决定的事不要自行处理。

### 10.1 需用户决策：两个工作树的未提交改动

`GoalRoute-wt-demo`：**7 项**（`git -C ../GoalRoute-wt-demo status --porcelain`）

| 文件 | 类型 | 内容 |
| --- | --- | --- |
| `frontend/src/pages/TasksPage.tsx` | 已修改 | `+12 / −11`，任务页行内调整 |
| `docs/demo/fault-fallback.md` | 新增 | 演示故障兜底说明 |
| `docs/testing/evidence/2026-11-defense/` | 新增目录 | 答辩彩排证据 |
| `scripts/demo-seed.ps1` | 新增 | 写入演示种子数据 |
| `scripts/demo-seed-data.json` | 新增 | 种子数据文件 |
| `scripts/demo-reset.ps1` | 新增 | 重置 `演示 · ` 前缀数据 |
| `scripts/demo-up.ps1` | 新增 | 一键起演示环境 |

`GoalRoute-wt-test`：**5 项**（`git -C ../GoalRoute-wt-test status --porcelain`），合计 4 个已修改文件 `+31 / −18`，另 1 个未跟踪目录

| 文件 | 类型 | 内容 |
| --- | --- | --- |
| `backend/tests/api/test_concurrency_rounds.py` | 已修改 | 并发轮次用例调整 |
| `backend/tests/api/test_requirement_gaps.py` | 已修改 | 需求缺口用例调整 |
| `docs/testing/coverage-baseline.md` | 已修改 | 覆盖率基线数字更新 |
| `docs/testing/evidence/2026-11-defense/pytest-full.txt` | 已修改 | 全量 pytest 输出 |
| `.wheels/` | 新增目录 | 离线 wheel 缓存 |

三个选项：**提交成新 PR** / **`git diff` 导出补丁后丢弃** / **直接丢弃**。未决定前不要 `worktree remove`（git 会以 dirty 拒绝，且改动会丢）。

### 10.2 已 squash 合并、分支仍存在的 19 个

清理工作树时只删了目录，分支一个没删。对应关系如下（`git -C ../GoalRoute branch` 可逐个核对）：

```
docs/architecture-defense                  # PR #98
feat/backend-agent-sessions                # PR #127
data/model-docs-and-missing-entities       # PR #110
docs/ui-visual-system-r1                   # PR #106
docs/frontend-visual-motion-refs           # PR #143
docs/editorial-consistency                 # PR #104
fix/frontend-execution-time                # PR #128
feat/frontend-audit-fixes                  # PR #150
docs/org-multi-agent-governance            # PR #108
infra/stack-edge-security                  # PR #111
infra/stack-backup                         # PR #113
feat/frontend-ui-decard                    # PR #114
infra/stack-ops                            # PR #115
cursor-hard-boundaries                     # PR #126（内容零变化）
docs/oss-research-2026-11                  # PR #100
perf/baseline-scale-and-capacity           # PR #112
docs/product-faq                           # PR #97
security/hardening-audit                   # PR #102
docs/status-snapshot-20261107              # PR #129
```

**必须用 `git branch -D` 而不是 `-d`**：squash 合并把整条分支压成 `main` 的一个新提交，原分支提交不在 `main` 的祖先链上，`-d` 的 ancestry 检查会判“未合并”并拒绝。删前逐个确认对应 PR 已合并，不要批量无差别 `-D`。

### 10.3 容器与环境遗留

| 项 | 事实 | 处理方式 |
| --- | --- | --- |
| `GoalRoute-wt-demo2` 上的容器 | `goalroute-frontend-dev-1`，`Exited (1) 29 小时前`，镜像 `node:22-slim`，挂载 `GoalRoute-wt-demo2/frontend` 与卷 `goalroute_frontend_node_modules` | 删该工作树**之前**先 `docker rm goalroute-frontend-dev-1`，否则目录仍被引用 |
| 已删除的 19 个工作树 | 文件被系统移入**回收站**，磁盘未立即释放（删除前后 `Get-PSDrive C` 差值 `0.00 GB`） | 清空回收站后才真正回收；不要用脚本/工具去清，需用户手动操作 |
| 运行中容器 | 7 个仍指向 `GoalRoute` 与 `GoalRoute-wt-infra` | 不要停、不要 `docker rm`，它们服务于当前演示环境 |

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

`MAIN_AGENT_HANDBOOK.md` 是旧的“主 agent”角色手册，部分内容已与当前状态不符；以本页和 `PROJECT_STATUS` 为准。
