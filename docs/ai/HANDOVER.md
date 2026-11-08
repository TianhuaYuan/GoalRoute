# GoalRoute Agent 交接手册

> 面向：从零接手本仓库的 agent 或人。先读本页，再按 §11 看专题文档，不要先翻历史聊天记录。
> 基线：`origin/main` = `b035edc`（2026-11-08）。本页所有状态都括注实测命令或文档出处；无出处的判断标「未验证」。
> 本页不复制其他文档正文，只给结论、命令和链接。

## 三十秒看完

| 问题 | 答案 |
| --- | --- |
| 这是什么 | 个人学习/个人项目的中长期目标规划与执行系统。模型只读业务数据、产出**待审方案**，用户确认后由后端原子写入 |
| 现在在哪 | `origin/main` = `b035edc`；最近一次是 #169（A11–A13 与 8 分钟彩排实机证据）；当前 0 个开放 PR |
| 能跑吗 | 能。本机 7 个容器 Up，`/api/v1/ready` 返回 `{"status":"ok"}`，8080 可登录（`demo@goalroute.dev` / `DemoPass123!`） |
| 主链路通吗 | 通。登录 → 目标 → 方案预览 → 确认写入 → 改任务状态 → 记执行 → 统计/日历 → 看板，2026-11-08 实机彩排留了截图 |
| 最大的两个缺口 | ① `/dashboard` 的 A11 视觉锚点**不通过**；② 真实模型未接（无 key，走确定性 mock） |
| 下一步做什么 | 修 A11（§10 第一行），或补前端缺失页（智能体会话/规划轨迹只有接口） |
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

| 类别 | 内容 | 判定标准 | 证据 |
| --- | --- | --- | --- |
| **必须能演示** | 8 分钟主链路：登录 → 三个演示目标 → 看板拖拽 → 执行记录保存 → 方案预览/确认 → 统计/日历 | 在 8080 上按 [defense-8min-script.md](../demo/defense-8min-script.md) 一次跑完，每步有截图或终端输出 | [evidence/2026-11-08/redesign/acceptance](../testing/evidence/2026-11-08/redesign/acceptance/README.md) §3 全通过 |
| **必须能复现** | 后端 `165 passed`、前端 `20 文件 / 129 用例`、OpenAPI 对外 `30 路径 / 36 操作`、迁移单 head `0007` | 命令跑出上述数字；不一致即失败 | CI run `42471440108`；[coverage-baseline](../testing/coverage-baseline.md) |
| **论文口径** | docx `36 页 / 18 表 / 5 图`；论文与答辩材料引用同一组数字 | 论文线确认后全仓一致，[PROJECT_STATUS](../PROJECT_STATUS.md) §1 | `docs/thesis/GoalRoute-毕业设计论文.docx` |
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
| 仪表盘 `/dashboard` | **B** | 功能与数据同源可用，但 **A11 不通过**：首屏 4 张等宽指标卡、28px 元素 6 个、无唯一锚点 | [acceptance README](../testing/evidence/2026-11-08/redesign/acceptance/README.md) §1 |
| 智能体会话 API（R12） | **B** | 建表 + 接口 + 测试齐，**无前端页面** | `test_agent_sessions.py`；`backend/app/api/routes/agent_sessions.py` |
| 规划轨迹 API（R5） | **B** | 只读六步轨迹，生成阶段零写入，**无前端页面** | `routes/planning.py`；`test_requirement_gaps.py` |
| 方案/拒绝历史 | **B** | 有 `GET /goals/{id}/proposals`，无独立历史页 | [delivery-checklist](../demo/delivery-checklist.md) §3 |
| 真实模型 provider | **B** | `OpenAICompatibleProvider` 已实现，**无 key、质量未验证** | `backend/app/services/providers.py` L210/L274 |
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
| 前端曾用 antd，后整套换掉 | 现在 `package.json` 无 `antd`、无 `@ant-design/*`，`from 'antd'` 引用为 0（本次实测）；`AGENTS.md` 的 Ant Design 6 段已过期，以 `package.json` 为准 |
| `demo@goalroute.local` 被拒 | 保留域名过不了请求校验，统一用 `demo@goalroute.dev`（`scripts/seed/seed_demo.py`） |
| 超时判定用墙钟 | 系统时钟回退会击穿超时；#159 改为进程内单调护栏并记录墙钟回退（`28f9f13`） |

## 6. 不可回退的边界

这些不是建议，是已经定过、付过代价的结论。要改先问用户，并说明为什么原结论失效。

| 边界 | 为什么定成这样 | 当初的代价 | 怎么自查 |
| --- | --- | --- | --- |
| **前端栈锁定**：React 19 + Vite 7 + Tailwind 4 + Radix + FullCalendar 7 + ECharts 6 | ADR-0001 D2；全部业务页与设计 token 都按这套实现 | 曾整套重写一次（`be64b2b`，主题/动效/组件全换现成方案）；再换一次等于重做前端 | `frontend/package.json` 依赖清单 |
| **antd / `@ant-design/pro-components` / Umi 不许回来** | 与 Tailwind + Radix 体系冲突，会同时存在两套样式与两套组件语义 | 已经付出一次全量替换成本；历史文档里的 antd 描述是残留，不是依据 | `Select-String -Path frontend/src/**/*.ts* -Pattern "from 'antd'"` 应为 0 |
| **字号只用 token 阶梯**：12 / 13 / 14 / 16 / 20 / 34，禁止 15 / 17 / 18 / 26 等中间值补层级 | 相邻层级差 ≥4px、全站最多四级；A11–A13 按这套阶梯度量，`acceptance-measure.json` 是对照基线 | tasks 页曾出现 2 个 10px 排序箭头被判不合格，改 12px 后才通过 | `frontend/src/index.css` 的 `--text-*`；[05-visual-direction](../design/05-visual-direction-and-tokens.md) §217；`acceptance-measure.json` |
| **不引入新的动画库、不引入网络字体** | `motion` + `tw-animate-css` 已够用；网络字体在离线答辩环境不可用，且有隐私与首屏成本 | 字体走系统栈（`theme.tsx` 的 `fontFamily` / `fontFamilyCode`）；换字体会让全部截图证据失真 | 新增依赖必须能对应明确需求；`index.css` 不应出现 `@import url(...)` |
| **安全默认不许为测试降级**：`SESSION_COOKIE_SECURE`、CSRF、账号隔离、`DEMO_DATA_ENABLED=false` | 这些是产品红线，不是环境变量便利项 | ① 测试曾被 Secure cookie 打红，正确修法是 conftest 固定策略；② CSRF 非 ASCII 曾 500，是真实漏洞修复 | `backend/tests/conftest.py`、`test_security_negative.py` |
| **已冻结数字不许随手改**：`165 passed`、`20 文件 / 129 用例`、`30 路径 / 36 操作`、docx `36 页 / 18 表 / 5 图` | 全仓多处引用，论文与答辩按同一口径 | 曾整轮统一刷新（#160/#161）；再改需论文线与工程线一起动 | `grep -r "165 passed\|129\|30 路径"` 应一致 |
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

采集时间 2026-11-08，采集环境：`GoalRoute-wt-handover`（基于 `origin/main`）。

| 项 | 值 | 实测来源 |
| --- | --- | --- |
| `origin/main` | `b035edc` | `git rev-parse --short origin/main` |
| 最近提交 | `b035edc` #169 / `68c6dec` #168 / `424e014` #167 / `6064f63` #166 / `cd70996` #165 / `e2df641` #164 | `git log --oneline -6` |
| 开放 PR | 0 | `gh pr list --state open` |
| CI（最近 6 次） | 全部 `success`，最新 run `42471440108`（main push，1m21s） | `gh run list --limit 6` |
| 运行容器 | 7 个：backend(8000) / frontend(8080) / db(5432) / redis(6379) / grafana(3000) / postgres-exporter(9187) / redis-exporter(9121) | `docker ps` |
| 后端测试 | `165 passed`（冻结值，来源 CI 与文档；**本次未复跑**） | run `42471440108`；[coverage-baseline](../testing/coverage-baseline.md) |
| 后端测试文件 | 24 个 `test_*.py` | `Get-ChildItem backend/tests -Recurse -Filter test_*.py` |
| 前端测试 | `20 文件 / 129 用例`（文件数本次实测 20；用例数取 CI/文档） | `frontend/src/**/*.test.tsx` 计数 |
| OpenAPI | 对外 `30 路径 / 36 操作`（本机含 demo 两条为 `32/38`） | [api-skeleton](../design/api-skeleton.md) §14 |
| 迁移 | 单 head `0007_agent_message_idempotency` | `alembic current`（文档/CI 记录） |
| 论文 docx | `36 页 / 18 表 / 5 图` | [PROJECT_STATUS](../PROJECT_STATUS.md) §1 |
| 本地分支 / 工作树 | 92 个分支；5 个工作树（`GoalRoute`、`wt-demo`、`wt-demo2`、`wt-test`、`wt-thesis`） | `git branch`、`git worktree list` |

## 10. 待办与遗留

| 项 | 现状 | 需要谁 | 证据 |
| --- | --- | --- | --- |
| `/dashboard` A11 视觉锚点 | **不通过**：4 张等宽指标卡平铺，28px 元素 6 个 | 前端可自修；改完补截图 + 更新台账 | [acceptance README](../testing/evidence/2026-11-08/redesign/acceptance/README.md) §1 |
| 真实模型 | 无 `MODEL_API_KEY`，走确定性 provider | 用户提供 key 与端点 | `.env.example`；[MODEL_PROVIDER_SETUP](MODEL_PROVIDER_SETUP.md) |
| 生产/共享环境 | **BLOCK** | 用户 | [PROJECT_STATUS](../PROJECT_STATUS.md) §2 |
| 浏览器 E2E 入 CI | 未做；只有一次性 CDP 证据 | 需外网/预装浏览器 + 隔离测试库授权 | [delivery-checklist](../demo/delivery-checklist.md) §3 |
| `wt-demo` 未提交改动 | 6 项：`M TasksPage.tsx`、`?? fault-fallback.md`、`?? evidence/2026-11-defense/`、`?? scripts/demo-*` | **用户决策**：提交 / 导出补丁 / 丢弃 | `git -C ../GoalRoute-wt-demo status --porcelain` |
| `wt-test` 未提交改动 | 5 项：两个测试文件、`coverage-baseline.md`、`pytest-full.txt`、`?? .wheels/` | **用户决策** | `git -C ../GoalRoute-wt-test status --porcelain` |
| squash 遗留分支 | 92 个本地分支多数已合并未删；`git branch --merged main` 会漏报 squash | 用户确认后删，不要自行批量 `-D` | `git branch`；[TASK_LEDGER](TASK_LEDGER.md) |
| 智能体会话 / 规划轨迹 / 方案历史 | 只有接口与测试，无前端页 | 需要新需求确认 | [delivery-checklist](../demo/delivery-checklist.md) §3 |
| 覆盖率 | 92%（2026-11-04）后未重测 | 可选 | [coverage-baseline](../testing/coverage-baseline.md) |
| `AGENTS.md` 技术栈段过期 | 仍写 Ant Design 6 | 前端确认后顺手改 | `AGENTS.md` vs `frontend/package.json` |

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
