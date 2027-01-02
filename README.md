# GoalRoute

基于智能体的个人目标规划与执行管理系统（Personal Agent Workspace）：围绕个人中长期学习目标与个人项目，结合大模型语义拆解、约束排期与**先审后写控制层**，实现从自然语言目标设定、动态调整、执行追踪到多目标整合的完整闭环。

## 技术栈

| 层 | 选型 |
| --- | --- |
| 前端 | React 19 · TypeScript · Vite 7 · Tailwind CSS 4 · Radix UI · `@tanstack/react-query` · `@xyflow/react` · ECharts 6 · FullCalendar 7 · `motion` · `cmdk` · `sonner` · Vitest |
| 后端 | Python 3.12 · FastAPI · Pydantic v2 · SQLAlchemy 2 · Alembic · PostgreSQL 16 · `pydantic-ai-slim[openai]` · `ortools` |
| 运行 | Docker Compose（`db` / `backend` / `frontend-app` + 可选 `test` / `cache` / `edge` / `observability`） |

## 快速开始

前置：已启动 Docker（OrbStack / Docker Desktop），并复制 `.env.example` 为 `.env` 设置 `POSTGRES_PASSWORD`。

```bash
make up             # 启动 db + backend + 自动迁移 + frontend-app (http://localhost:8080)
make down           # 停止容器（保留数据卷）
make lint-be        # 容器内执行 ruff + mypy
make test-be        # 隔离 tmpfs PostgreSQL 运行全量 pytest
make test-fe        # 前端 Vitest（本机也可 cd frontend && npm test）
make build-fe       # 构建前端静态包（本机也可 cd frontend && npm run build:api）
make clean          # 清理缓存与 dist 残留
make check          # 明文密钥扫描 + 实时仓库统计
```

### 纯前端离线预览（无需 Docker）

```bash
cd frontend && npm ci
VITE_DATA_SOURCE=mock npm run dev   # http://127.0.0.1:5173
```

### 演示账号与种子数据（仅本机开发）

将 `.env` 中 `DEMO_DATA_ENABLED=true` 并重建 `backend` 容器后执行：

```bash
docker compose run --rm -v "${PWD}/scripts/seed:/seed" backend python /seed/seed_demo.py
```

演示账号：`demo@goalroute.dev / DemoPass123!`。

## 目录结构

```text
GoalRoute/
├── AGENTS.md           # 极简开发与协作指南（CLAUDE.md / GEMINI.md / .cursor 均指向此处）
├── PRODUCT.md          # 产品定位与 2.0 体验原则
├── Makefile            # 常用开发/测试/构建命令
├── docker-compose.yml  # 本地容器编排
├── backend/            # FastAPI + SQLAlchemy 2 + Alembic + pytest
├── frontend/           # React 19 + Vite 7 + Tailwind 4 + Vitest（唯一主工作台 /）
├── memory/             # 精简项目记忆（STATE / DECISIONS / PITFALLS / EXPERIMENTS）
├── plans/              # 唯一路线图（ROADMAP.md）
├── scripts/            # repo_facts / scan_secrets / seed / windows 开发脚本
├── infra/              # Nginx / Prometheus / Grafana / Loki 配置
└── docs/
    ├── 01-项目现状.md   # 当前状态与入口
    ├── 03-系统架构.md   # 系统架构说明
    ├── ai/             # 模型接入配置与提示词
    ├── decisions/      # 现行核心 ADR
    ├── design/         # 冻结契约、数据模型与 API 契约总表
    ├── dev/            # 本地 Docker 指南与模型回退机制
    ├── research/       # 源码借鉴台账与 2.0 前沿重构调研
    ├── testing/        # 测试文档与受保护历史证据
    ├── demo/           # 冻结答辩演示材料
    └── thesis/         # 冻结毕业论文与开题报告 v3 / 导师检查记录
```

## 阅读入口

- 状态与路线图：[`AGENTS.md`](AGENTS.md) · [`memory/STATE.md`](memory/STATE.md) · [`plans/ROADMAP.md`](plans/ROADMAP.md)
- 毕设基线与调研：[`docs/thesis/proposal/README.md`](docs/thesis/proposal/README.md) · [`docs/research/15-PersonalAgent与前沿前端重构调研.md`](docs/research/15-PersonalAgent与前沿前端重构调研.md)
- 接口与数据设计：[`docs/design/14-接口契约总表.md`](docs/design/14-接口契约总表.md) · [`docs/design/02-数据模型设计.md`](docs/design/02-数据模型设计.md) · [`backend/README.md`](backend/README.md) · [`frontend/README.md`](frontend/README.md)
