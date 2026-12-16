# GoalRoute

基于智能体的个人目标规划与执行管理系统：用户设定中长期学习目标或个人项目，系统持久化阶段任务与执行记录；产品智能体只读最新业务状态，产出**待审结构化方案（Proposal）**，经用户审阅/编辑/拒绝或确认，并通过后端重校验与幂等事务原子写入。

通用对话与目标内对话均支持接入已配置的 OpenAI 兼容模型讨论目标与执行进展；对话不会绕过后端直接修改业务表，写入统一经确认卡片或方案审阅页触发。详见 [`docs/decisions/2026-11-28-目标内对话验证.md`](docs/decisions/2026-11-28-目标内对话验证.md)。

## 当前项目进度

- **产品主干（已合入 `main`）**：账号会话与数据强隔离、助手对话主入口（通用 + 目标内对话）、目标/阶段/任务持久化、Proposal 生成/编辑/拒绝/确认原子写入、任务列表/看板/日历（FullCalendar 7）/统计（ECharts 6）/执行记录（24h 纠错与审计）、到期提醒、运行期模型配置热更新、深浅色与窄屏适配。
- **工程治理与 AI 协作底座（2026-12-12 完成重构）**：采用 **Agentic Engineering OS**（[ADR-0013](docs/decisions/0013-Agent工程操作系统重构.md)）——分层 `AGENTS.md` + 全平台 SOP 自动加载入口（Claude Code / Cursor / Copilot）、4 模式执行路由、一键任务单与 Mode 3 红队审查打包、9 项机械 CI 门禁、本地极速 `.githooks/`、多 Worktree 容器隔离与统一中文编号文档体系。
- **开源模块直接复用（2026-12-16，[ADR-0015](docs/decisions/0015-开源模块直接复用与AG-UI流式对话.md)）**：复制 pydantic-ai-ws-agent 的 AG-UI 流式套件与 openaffectui 组件库；另复制排期（CP-SAT）、规划质量（OKR 检查）、多端接入、记忆、自动打卡（Webhook）与生成式界面模块，逐文件清单见 [`docs/research/07-源码借鉴清单.md`](docs/research/07-源码借鉴清单.md)。`/v2` 助手已走流式回复与「学习路线」页签。
- **环境闸门与未验证边界**：本机 Docker 开发闭环已落地；**生产 / 共享 / 公网部署保持 `BLOCK`**（须用户书面解除）；详细阶段与闸门见 [`docs/01-项目现状.md`](docs/01-项目现状.md)。

## 技术栈

| 层 | 选型 |
| --- | --- |
| 前端 | React 19 · TypeScript · Vite 7 · Tailwind CSS 4 · Radix UI（shadcn）· `motion` · FullCalendar 7 · ECharts 6 · Vitest |
| 后端 | Python 3.12 · FastAPI · Pydantic v2 · SQLAlchemy 2 · Alembic · `pydantic-ai-slim[openai]` |
| 数据库 | PostgreSQL 16 |
| 运行 | Docker Compose（`db` / `backend` / `frontend-app` + 可选 `test`/`cache`/`edge`/`observability`） |
| 门禁与 CI | GitHub Actions：后端 `ruff`/`mypy`/`pytest` + 前端 `vitest`/`vite build` + 9 项 `harness-check` + PR/提交格式校验 + `secret-scan` + `image-build` |
| 模型接入 | 可插拔 `PlanProvider`：`mock` / `deterministic` / OpenAI 兼容端点（支持 `/settings/model` 运行期热更新） |

## 实时快照与机械门禁

本项目**不在文档中硬编码易过期的迁移号与测试数**，实时状态直接通过脚本查询：

```bash
python3 -B scripts/repo_facts.py       # 实时查看 Git、Alembic 迁移头、路由与测试统计
python3 -B scripts/harness_check.py    # 9 项机械治理、SOP 与文档卫生门禁
python3 -B scripts/scan_secrets.py     # 明文密钥扫描（支持 --history 扫全历史）
```

## 快速开始（本机 Docker）

前置：已安装并启动 Docker Desktop（Docker Engine ≥ 24、Compose v2.20+），并在根目录准备好 `.env`（复制 `.env.example` 并设置 `POSTGRES_PASSWORD`）。

### macOS / Linux（推荐，根 `Makefile`）

```bash
cp .env.example .env                # 至少修改 POSTGRES_PASSWORD
make hooks                          # 启用本地极速 Git Hook（9 项门禁 + 密钥扫描 + 提交格式）
make check                          # 一键运行本机机械门禁 + 密钥扫描 + 实时真相源
make new-task SLUG=<slug>           # 生成分支独占任务单 docs/active/<slug>.md
make review-pack                    # 生成 Mode 3 干净上下文跨模型红队审查包
make up                             # 启动 db + backend + 自动迁移 + frontend-app (:8080)
make down                           # 停止容器（保留数据卷）
make lint-be                        # 容器内运行 ruff + mypy
make test-be                        # 隔离 tmpfs PostgreSQL 运行全量 pytest
make test-fe                        # 容器内运行前端 Vitest
make build-fe                       # 容器内构建生产静态包 (VITE_DATA_SOURCE=api)
```

> **并行 Worktree 隔离**：`docker-compose.yml` 已支持按 `COMPOSE_PROJECT_NAME` 与宿主机端口参数隔离，不同工作树可独立运行而互不抢占容器：
> ```bash
> COMPOSE_PROJECT_NAME=goalroute-wt1 POSTGRES_HOST_PORT=5433 BACKEND_HOST_PORT=8001 FRONTEND_HOST_PORT=8081 make up
> ```

### Windows PowerShell（保留给答辩演示机）

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/windows/dev-up.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/windows/dev-down.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/windows/test-backend.ps1
```

> 改动后端代码后需 `docker compose restart backend`（单进程 uvicorn 不自动热重载）；修改 `.env` 后需 `docker compose up -d --force-recreate backend`。

### 演示账号与数据（仅本机开发）

将 `.env` 中 `DEMO_DATA_ENABLED=true` 并重建 `backend` 容器后，运行幂等种子脚本：

```bash
docker compose run --rm -v "${PWD}/scripts/seed:/seed" backend python /seed/seed_demo.py
```

演示账号：`demo@goalroute.dev / DemoPass123!`。公开或生产部署必须保持 `DEMO_DATA_ENABLED=false`（默认）。

### 生产形态 Runtime 镜像构建

```bash
docker build --target runtime -t goalroute-backend:runtime ./backend
docker run --rm goalroute-backend:runtime python -c "import app.main; print('runtime import ok')"
```

## 核心接口与可观测性

- **认证与隔离**：`GET /api/v1/auth/csrf`、`POST /api/v1/auth/{register,login,logout}`、`GET /api/v1/auth/me`（会话 Cookie + `XSRF-TOKEN`）。
- **业务闭环**：`/api/v1/goals`（含详情、字段级乐观锁更新、`stats`、`calendar`、`audits`）、`/planning-attempts`、`/proposals/{id}`（编辑/拒绝/带 `Idempotency-Key` 确认写入）、`/tasks/{id}`、`/execution-logs`（含 24h 内纠错）、`/agent-sessions`、`/assistant/*`、`/settings/model`。
- **错误信封与追踪**：统一返回 `{"error":{"code","message","requestId","details"?}}` 并附 `X-Request-ID` 及安全响应头；完整契约见 [`docs/design/14-接口契约总表.md`](docs/design/14-接口契约总表.md)。
- **诊断与监控**：`APP_ENV=local` 下暴露 `/api/v1/diagnostics/{errors,metrics}`；可选 `docker compose --profile observability up -d` 拉起 Prometheus / Grafana / Loki。

## 目录结构

```text
GoalRoute/
├── AGENTS.md                 # AI 编程助手全局上下文内核（强制 SOP 入口）
├── CLAUDE.md                 # Claude Code 自动加载指针 -> AGENTS.md
├── .cursor/rules/            # Cursor alwaysApply SOP 自动加载规则
├── .githooks/                # 本地极速 pre-commit + commit-msg 钩子
├── .github/                  # CI 工作流、密钥白名单与 Copilot SOP 指针
├── .editorconfig             # 跨平台统一缩进与 UTF-8 LF 编码规范
├── .gitattributes            # Git 行尾规则（源码 LF，Windows .ps1 CRLF）
├── PRODUCT.md                # 产品定位与视觉反模式约束
├── Makefile                  # macOS / Linux / Docker 统一开发入口
├── docker-compose.yml        # 多工作树可隔离的本地容器编排
├── backend/                  # FastAPI + SQLAlchemy 2 + Alembic + pytest（含 README & AGENTS.md）
├── frontend/                 # React 19 + Vite 7 + Tailwind 4 + Vitest（含 README & AGENTS.md）
├── infra/                    # Nginx / Prometheus / Grafana / Loki / Garage 配置
├── scripts/                  # repo_facts / harness_check / review_pack / check_commit_msg / scan_secrets / seed / windows/*.ps1
└── docs/
    ├── 00-项目简述.md        # 项目简述与范围基线
    ├── 01-项目现状.md        # 极简现状快照与环境闸门
    ├── 02-需求基线.md        # R1–R12 需求基线
    ├── 03-系统架构.md        # 系统架构基线
    ├── 04-术语表.md          # 统一术语表
    ├── active/               # 分支独占临时任务单与暂停交接包（用完即焚）
    ├── ai/                   # 协作 SOP（01）、红队审查剧本（02）、模型配置（03）与提示词
    ├── archive/              # 冷归档历史里程碑（YYYY-MM-DD-中文主题）
    ├── decisions/            # 架构决策记录（ADR-0001 起 + 日期专题决策）
    ├── demo/                 # 答辩演示脚本、PPT 讲稿、幻灯片与端到端复现（01–07）
    ├── design/               # 冻结契约、数据模型、API 契约与视觉页面规范（01–22）
    ├── dev/                  # 开发规范、Docker、运维、发布回滚与模型回退（01–05）
    ├── research/             # 开源调研、对比评估与来源清单（01–07）
    ├── testing/              # 测试策略、验收、安全/性能报告（01–07）与 183 个受保护论文证据
    └── thesis/               # 毕业论文草稿、终稿、图表、选题材料（proposal/）与保护清单
```

## 阅读入口

1. **Agent 协作与开发规范**：[`AGENTS.md`](AGENTS.md) · [`docs/ai/01-协作SOP与执行模式.md`](docs/ai/01-协作SOP与执行模式.md) · [`docs/ai/02-红队审查剧本.md`](docs/ai/02-红队审查剧本.md) · [`docs/dev/01-开发与提交规范.md`](docs/dev/01-开发与提交规范.md) · [`docs/decisions/0013-Agent工程操作系统重构.md`](docs/decisions/0013-Agent工程操作系统重构.md)
2. **现状与架构基线**：[`docs/01-项目现状.md`](docs/01-项目现状.md) · [`docs/03-系统架构.md`](docs/03-系统架构.md) · [`docs/02-需求基线.md`](docs/02-需求基线.md) · [`backend/README.md`](backend/README.md) · [`frontend/README.md`](frontend/README.md)
3. **契约与数据模型**：[`docs/design/01-方案与应用冻结契约.md`](docs/design/01-方案与应用冻结契约.md) · [`docs/design/02-数据模型设计.md`](docs/design/02-数据模型设计.md) · [`docs/design/14-接口契约总表.md`](docs/design/14-接口契约总表.md)
4. **运行与运维**：[`docs/dev/02-本地Docker开发指南.md`](docs/dev/02-本地Docker开发指南.md) · [`docs/dev/03-运维手册.md`](docs/dev/03-运维手册.md) · [`docs/ai/03-模型接入配置.md`](docs/ai/03-模型接入配置.md)
5. **测试、论文与答辩**：[`docs/testing/README.md`](docs/testing/README.md) · [`docs/thesis/README.md`](docs/thesis/README.md) · [`docs/demo/README.md`](docs/demo/README.md)
