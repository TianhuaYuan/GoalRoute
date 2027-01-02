# GoalRoute — 极简开发与协作指南

> 本项目为个人毕业设计展示与 AI 原生个人目标助手（GoalRoute 2.0），追求**快速迭代、高产品体验与高演示表现力**，摒弃冗余官僚流程。

## 1. 快速上手

1. 开工前扫一眼 [`memory/STATE.md`](memory/STATE.md) 和 [`plans/ROADMAP.md`](plans/ROADMAP.md)（需要实时路由/迁移/测试数时运行 `python3 -B scripts/repo_facts.py`）。
2. 改 `backend/` 或 `frontend/` 前，按需看对应目录下的 `AGENTS.md`。
3. 阶段完成后按需刷新 [`memory/STATE.md`](memory/STATE.md) 和 [`plans/ROADMAP.md`](plans/ROADMAP.md)；跑受影响模块测试与 `make check`（密钥扫描 + 实时事实），如实说明未跑项。
4. 前后端并行重构时，由主协调先约定好共享契约（API / Schema / TS 类型）与文件边界，再分别派发前端和后端高效并行实现。

## 2. 四条硬底线（其余全放开）

1. **安全与隔离**：所有用户数据接口校验当前账号归属，越权返回 `404`；严禁提交密钥、`.env` 或真实个人数据；提交/推送/合并前征得项目负责人确认。
2. **智能体先审后写**：高影响的计划批量变更须经结构化 Proposal 预览 + 用户确认 + 后端重校验与幂等事务落库；同时尽量把后端推理、求解、校验与拦截过程可视化呈现在前端。
3. **技术栈边界**：后端 Python 3.12 / FastAPI / Pydantic v2 / SQLAlchemy 2 / Alembic / PostgreSQL 16（禁 `SQLModel`）；前端 React 19 / TS / Vite 7 / Tailwind 4 / Radix / `@tanstack/react-query` / `@xyflow/react` / ECharts 6 / FullCalendar 7 / `motion`（禁 `antd` / Umi）。
4. **不动冻结论文区**：`docs/thesis/`、`docs/demo/`、`docs/testing/evidence/`（183 项历史论文证据）只读保留，勿删改。

## 3. 常用命令

```bash
make up          # 启动 db + backend + 自动迁移 + frontend-app (:8080)
make down        # 停止容器（保留数据卷）
make lint-be     # 容器内 ruff + mypy
make test-be     # 隔离 PG 全量 pytest
make test-fe     # 前端 Vitest（本机也可 cd frontend && npm test）
make build-fe    # 前端构建（本机也可 cd frontend && npm run build:api）
make clean       # 清理缓存与 dist 残留
make check       # 明文密钥扫描 + 实时仓库统计
```

## 4. 目录索引

- 状态与记忆：[`memory/STATE.md`](memory/STATE.md) · [`memory/DECISIONS.md`](memory/DECISIONS.md) · [`memory/PITFALLS.md`](memory/PITFALLS.md) · [`memory/EXPERIMENTS.md`](memory/EXPERIMENTS.md)
- 路线图与调研：[`plans/ROADMAP.md`](plans/ROADMAP.md) · [`docs/research/15-PersonalAgent与前沿前端重构调研.md`](docs/research/15-PersonalAgent与前沿前端重构调研.md)
- 毕设基线与现状：[`docs/thesis/proposal/README.md`](docs/thesis/proposal/README.md) · [`docs/01-项目现状.md`](docs/01-项目现状.md) · [`PRODUCT.md`](PRODUCT.md)
- 核心契约与架构：[`docs/design/14-接口契约总表.md`](docs/design/14-接口契约总表.md) · [`docs/design/02-数据模型设计.md`](docs/design/02-数据模型设计.md) · [`docs/03-系统架构.md`](docs/03-系统架构.md)
