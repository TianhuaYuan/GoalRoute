# GoalRoute

基于智能体的个人目标规划与执行管理系统：用户设定中长期学习目标或个人项目，系统持久化阶段任务与执行记录；产品智能体只读最新业务状态，产出**待审结构化方案（Proposal）**，经用户审阅/编辑/拒绝或确认，并通过后端重校验与幂等事务原子写入。

通用对话与目标内对话均支持接入已配置的 OpenAI 兼容模型讨论目标与执行进展；对话不会绕过后端直接修改业务表，写入统一经确认卡片或方案审阅页触发。详见 [`docs/decisions/2026-11-28-goal-chat.md`](docs/decisions/2026-11-28-goal-chat.md)。

## 技术栈

| 层 | 选型 |
| --- | --- |
| 前端 | React 19 · TypeScript · Vite 7 · Tailwind CSS 4 · Radix UI（shadcn）· `motion` · FullCalendar 7 · ECharts 6 · Vitest |
| 后端 | Python 3.12 · FastAPI · Pydantic v2 · SQLAlchemy 2 · Alembic · `pydantic-ai-slim[openai]` |
| 数据库 | PostgreSQL 16 |
| 运行 | Docker Compose（`db` / `backend` / `frontend-app` + 可选 `test`/`cache`/`edge`/`observability`） |
| 门禁与 CI | GitHub Actions：后端 `ruff`/`mypy`/`pytest` + 前端 `vitest`/`vite build` + `harness-check` + `secret-scan` + `image-build` |
| 模型接入 | 可插拔 `PlanProvider`：`mock` / `deterministic` / OpenAI 兼容端点（支持 `/settings/model` 运行期热更新） |

## 实时快照与机械门禁

本项目**不在文档中硬编码易过期的迁移号与测试数**，实时状态直接通过脚本查询：

```bash
python3 scripts/repo_facts.py       # 实时查看 Git、Alembic 迁移头、路由与测试统计
python3 scripts/harness_check.py    # 7 项机械治理与文档卫生门禁
python3 scripts/scan_secrets.py     # 明文密钥扫描（支持 --history 扫全历史）
```

## 快速开始（本机 Docker）

前置：已安装并启动 Docker Desktop（Docker Engine ≥ 24、Compose v2.20+），并在根目录准备好 `.env`（复制 `.env.example` 并设置 `POSTGRES_PASSWORD`）。

### macOS / Linux（推荐，根 `Makefile`）

```bash
cp .env.example .env                # 至少修改 POSTGRES_PASSWORD
make hooks                          # 启用本地极速 Git Hook（harness + 密钥扫描 + 提交格式）
make up                             # 启动 db + backend + 自动迁移 + frontend-app (:8080)
make down                           # 停止容器（保留数据卷）
make lint-be                        # 容器内运行 ruff + mypy
make test-be                        # 隔离 tmpfs PostgreSQL 运行全量 pytest
make test-fe                        # 容器内运行前端 Vitest
make build-fe                       # 容器内构建生产静态包 (VITE_DATA_SOURCE=api)
make check                          # 本机运行 harness + secret-scan + repo_facts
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
- **错误信封与追踪**：统一返回 `{"error":{"code","message","requestId","details"?}}` 并附 `X-Request-ID` 及安全响应头；完整契约见 [`docs/design/api-skeleton.md`](docs/design/api-skeleton.md)。
- **诊断与监控**：`APP_ENV=local` 下暴露 `/api/v1/diagnostics/{errors,metrics}`；可选 `docker compose --profile observability up -d` 拉起 Prometheus / Grafana / Loki。

## 目录结构

```text
GoalRoute/
├── AGENTS.md                 # AI 编程助手全局上下文内核（跨工具统一入口）
├── CLAUDE.md                 # 跨工具指针 -> AGENTS.md
├── PRODUCT.md                # 产品定位与视觉反模式约束
├── Makefile                  # macOS / Linux / Docker 统一开发入口
├── docker-compose.yml        # 多工作树可隔离的本地容器编排
├── backend/                  # FastAPI + SQLAlchemy 2 + Alembic + pytest（含 backend/AGENTS.md）
├── frontend/                 # React 19 + Vite 7 + Tailwind 4 + Vitest（含 frontend/AGENTS.md）
├── infra/                    # Nginx / Prometheus / Grafana / Loki / Garage 配置
├── scripts/                  # repo_facts / harness_check / scan_secrets / seed / windows/*.ps1
└── docs/
    ├── PROJECT_STATUS.md     # 极简现状快照与环境闸门
    ├── 00-project-brief.md   # 项目简述与范围基线
    ├── architecture.md       # 系统架构基线
    ├── requirements.md       # R1–R12 需求基线
    ├── glossary.md           # 统一术语表
    ├── active/               # 分支独占临时计划与暂停交接包（用完即焚）
    ├── ai/                   # Agent 协作协议（WORKFLOW）、模型接入与提示词
    ├── archive/              # 冷归档历史里程碑与治理摘要
    ├── decisions/            # 架构决策记录（ADR-0001 起）
    ├── demo/                 # 答辩讲稿、演示脚本、幻灯片与端到端复现手册
    ├── design/               # 冻结契约、数据模型、API 骨架、视觉与页面规范
    ├── dev/                  # Docker、运维、发布回滚与模型回退指南
    ├── research/             # 开源调研、对比评估与来源清单
    ├── testing/              # 测试策略、用例、安全/性能报告与受保护论文证据
    └── thesis/               # 毕业论文草稿、终稿、图表、选题材料（proposal/）与保护清单
```

## 阅读入口

1. **Agent 协作与开发规范**：[`AGENTS.md`](AGENTS.md) · [`docs/ai/WORKFLOW.md`](docs/ai/WORKFLOW.md) · [`docs/dev/contributing.md`](docs/dev/contributing.md) · [`docs/decisions/0013-agentic-harness-os.md`](docs/decisions/0013-agentic-harness-os.md)
2. **现状与架构基线**：[`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md) · [`docs/architecture.md`](docs/architecture.md) · [`docs/requirements.md`](docs/requirements.md)
3. **契约与数据模型**：[`docs/design/01-proposal-and-apply-contract.md`](docs/design/01-proposal-and-apply-contract.md) · [`docs/design/02-data-model.md`](docs/design/02-data-model.md) · [`docs/design/api-skeleton.md`](docs/design/api-skeleton.md)
4. **运行与运维**：[`docs/dev/docker.md`](docs/dev/docker.md) · [`docs/dev/operations.md`](docs/dev/operations.md) · [`docs/ai/MODEL_PROVIDER_SETUP.md`](docs/ai/MODEL_PROVIDER_SETUP.md)
5. **测试、论文与答辩**：[`docs/testing/README.md`](docs/testing/README.md) · [`docs/thesis/README.md`](docs/thesis/README.md) · [`docs/demo/README.md`](docs/demo/README.md)
