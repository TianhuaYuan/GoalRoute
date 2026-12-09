# GoalRoute

基于智能体的个人目标规划与执行管理系统：用户设定中长期学习目标或个人项目，系统持久化阶段任务与执行记录；智能体只读最新业务状态，产出**待审结构化方案**，经用户编辑/拒绝/确认与后端校验后原子写入。

目标内的「智能体对话」可使用已配置的 OpenAI 兼容模型讨论目标与执行情况，并将最近一条用户消息带入方案页。对话不会直接修改任务；使用前需配置模型服务。验证记录见 [`docs/decisions/2026-11-28-goal-chat.md`](docs/decisions/2026-11-28-goal-chat.md)。

## 技术栈

| 层 | 选型 |
| --- | --- |
| 前端 | React 19 · TypeScript · Vite 7 · Tailwind CSS 4 · Radix UI（shadcn）· motion · Magic UI · FullCalendar 7 · ECharts 6 |
| 后端 | Python 3.12 · FastAPI · Pydantic v2 · SQLAlchemy 2 · Alembic |
| 数据库 | PostgreSQL 16 |
| 运行 | Docker Compose（`db` / `backend` / `frontend`），本机开发全部在容器内 |
| 测试 | pytest（后端），`tsc -b && vite build`（前端） |
| CI | GitHub Actions：后端 `pytest` + `alembic upgrade head`，前端 `npm ci && npm run build`（不部署） |
| 模型接入 | 可插拔 `PlanProvider`：`mock` / `deterministic` / OpenAI 兼容端点 |

## 阅读入口（6 条）

1. **现在做到哪**：[`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md) 与 [`docs/ai/TASK_LEDGER.md`](docs/ai/TASK_LEDGER.md)。
2. **能不能做 / 怎么协作**：[`docs/ai/GOVERNANCE.md`](docs/ai/GOVERNANCE.md)、[`docs/ai/MULTI_AGENT_ORG.md`](docs/ai/MULTI_AGENT_ORG.md)、[`AGENTS.md`](AGENTS.md)。
3. **产品与接口契约**：[`docs/00-project-brief.md`](docs/00-project-brief.md)、[`docs/design/api-skeleton.md`](docs/design/api-skeleton.md)、[`docs/design/02-data-model.md`](docs/design/02-data-model.md)。
4. **前端设计规范**：[`docs/design/05-visual-direction-and-tokens.md`](docs/design/05-visual-direction-and-tokens.md) 起至 [`09-frontend-acceptance-checklist.md`](docs/design/09-frontend-acceptance-checklist.md)。
5. **测试与证据**：[`docs/testing/README.md`](docs/testing/README.md)、[`docs/testing/coverage-baseline.md`](docs/testing/coverage-baseline.md)。
6. **论文与答辩**：[`docs/thesis/README.md`](docs/thesis/README.md)、[`docs/demo/`](docs/demo/)。未验证项一律标 `Not Verified`。

## 快速开始（本机 Docker）

前置：Docker Desktop 已启动（建议 Docker Engine ≥ 24、Docker Compose v2.20+，可用 `docker version` / `docker compose version` 自检）；端口 `8000` 可用。`5432` 被占用时，在 `.env` 写入 `POSTGRES_HOST_PORT=5433` 再启动（容器内仍是 5432，`DATABASE_URL` 不用改）。

一条命令起停（推荐；会等迁移完成并确认 `/api/v1/ready` 真查库通过）：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/dev-up.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/dev-down.ps1   # 不删数据卷
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/test-backend.ps1  # 隔离库跑全量后端测试，自动清理
```

也可使用 compose 的 `test` profile（**清理只能按容器名删，不能 `docker compose down`**）：

```powershell
docker compose --profile test up --no-build --abort-on-container-exit --exit-code-from backend-test backend-test
docker rm -f goalroute-db-test goalroute-backend-test
```

后端镜像分两档（2026-11-20）：默认 `docker compose build backend` 走 `dev` target，保留 pytest / ruff / mypy 与 tests；交付 / 生产形态用 `runtime` target，非 root、不含 tests/dev tools。构建与冒烟：

```powershell
docker build --target runtime -t goalroute-backend:runtime ./backend
docker run --rm goalroute-backend:runtime python -c "import app.main; print('runtime import ok')"
```

按当前 HEAD 自动打完整 SHA + 7 位短 SHA 两个标签，并做同一导入冒烟：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-runtime.ps1
```

CI 的 `secret-scan` job 会同时扫当前受跟踪文件和 HEAD 全历史（`fetch-depth: 0`）。本地复现需从普通 clone 根目录启动带 git 的容器；`git worktree` 的 `.git` 指向宿主机绝对路径，不能直接在 Linux 容器里复用：

```powershell
docker run --rm -v "${PWD}:/scan" -w /scan -e DEBIAN_FRONTEND=noninteractive python:3.12-slim sh -c "apt-get update -qq; apt-get install -y -qq git >/dev/null; python scripts/scan_secrets.py; python scripts/scan_secrets.py --history"
```

该扫描复用四条规则与 `.github/secret-scan-allowlist.txt`，只输出路径 / 行号 / 规则 ID，不回显命中值。它不是 gitleaks 级熵评分；边界见 [`2026-11-20-history-secret-scan`](docs/testing/evidence/2026-11-20-history-secret-scan/README.md)。

`dev-up.ps1` 默认同时构建并启动静态前端；只起后端可加 `-BackendOnly`。也可传 `-ComposeFile` / `-ProjectDirectory` / `-ProjectName` / `-ReadyUrl` 指向隔离 compose 项目，避免接管当前运行栈。下面保留分步命令，供排障与定制使用。

```powershell
# 1. 配置（口令只写在本机 .env，已被 .gitignore 忽略）
Copy-Item .env.example .env
#    编辑 .env：至少把 POSTGRES_PASSWORD 改成自己的本地口令。
#    若数据卷已存在（例如重新拉起旧环境），口令必须与创建该卷时一致，否则 backend 连不上数据库。
#    要换口令只能先 docker compose down -v 再重建——注意 -v 会删除数据卷并清空数据库。

# 2. 起数据库 + 后端
docker compose up -d db backend
docker compose ps
docker inspect --format '{{.State.Health.Status}}' goalroute-db   # 期望 healthy

# 3. 迁移（新库首次）
docker compose exec -T backend alembic upgrade head
docker compose exec -T backend alembic current                    # 0009_model_settings_audit (head)

# 4. 健康检查（真实查库）
Invoke-RestMethod http://127.0.0.1:8000/api/v1/ready              # {"status":"ok"}
```

前端有两种模式：

```powershell
# 首次（依赖卷为空时必须先装依赖，否则 dev server 起不来）
docker compose --profile frontend run --rm frontend npm ci

# 答辩演示默认走 api（真实前后端联调）；mock 仅作显式开关（离线兜底 / 只看界面）
docker compose --profile frontend run --rm -e VITE_DATA_SOURCE=api frontend npm ci
docker compose --profile frontend run --rm -e VITE_DATA_SOURCE=api frontend npm run build
docker compose up -d --force-recreate frontend-app                 # http://127.0.0.1:8080

# Mock 模式（显式指定）
docker compose --profile frontend-dev up frontend-dev             # http://localhost:5173
$env:VITE_DATA_SOURCE = "mock"
docker compose --profile frontend-dev up -d frontend-dev           # 重建容器才会读新变量
```

> 改动后端代码后需要 `docker compose restart backend`：容器内 uvicorn 不自动热重载，旧进程不会加载新路由。
>
> `SESSION_COOKIE_SECURE` 默认 `true`（安全默认，公开部署必须保持）：本机走 `http://localhost` / `http://127.0.0.1` 属浏览器安全上下文，`Secure` cookie 仍会正常设置与回传，无需改动；只有经公网 HTTP 访问时才需在 `.env` 显式设 `false`（不推荐）。测试侧已在 [conftest.py](backend/tests/conftest.py) 固定该策略，不再受部署环境变量影响。
>
> 容器名固定为 `goalroute-*`，重复的工作树会互相接管同一组容器。**一台机器只保留一个活动工作树**：切换前先在该工作树 `docker compose up -d`，并确认 `docker compose config` 里的挂载路径指向当前目录。

### 首次使用（演示账号与演示数据）

```powershell
# 1. 打开演示开关（.env 默认 false；该命令可重复执行，保留无 BOM 的 UTF-8）
[IO.File]::WriteAllText('.env', ([IO.File]::ReadAllText('.env') -replace '(?m)^DEMO_DATA_ENABLED=.*$','DEMO_DATA_ENABLED=true'))
# 2. 重建容器让后端读到新变量（restart 不会重读 .env）
docker compose up -d --force-recreate backend
# 3. 建固定演示账号并写入一套演示数据
docker compose run --rm -v "${PWD}/scripts/seed:/seed" backend python /seed/seed_demo.py
```

登录账号：`demo@goalroute.dev / DemoPass123!`（脚本幂等，重跑不会重复建行，也不会改已存在账号的口令）。页面上的“填充演示数据”按钮等价于 `POST /api/v1/demo/seed`：写入 2 个目标、12 个任务、4 条执行记录（含逾期与临期），标题统一以 `演示 · ` 前缀标记，`POST /api/v1/demo/reset` 只删这些前缀目标。

`scripts/seed/seed_demo.py` 本身只建 1 个目标 / 2 个阶段 / 5 个任务 / 1 个待审方案，不写执行记录；上面的“填充演示数据”按钮另写 2 个目标 / 12 个任务 / 4 条执行记录。两者叠加后，`demo@goalroute.dev` 名下是 3 个目标；`reset` 只删带 `演示 · ` 前缀的 2 个，不会动种子脚本建的“演示：三个月掌握 Python 基础”。

> **这个开关只用于本机开发与演示，公开部署必须保持关闭。** `DEMO_DATA_ENABLED=true` 会暴露 `/api/v1/demo/seed` 与 `/api/v1/demo/reset` 两个**写入**接口，任何已登录用户都能调用并改动自己的演示数据；它没有生产环境需要的鉴权、审计与限流。`.env.example` 默认 `false`，不要把打开后的 `.env` 或部署清单带到公开环境。

## 复现证据

```powershell
# 后端全量测试（真实 PostgreSQL）
docker compose exec -T backend python -m pytest -q
# 期望：224 passed（含契约、安全负向、常规边界、硬日历边界、315 任务规模、8 条并发、目标/任务编辑、智能体会话、规划超时、provider 与质量断言、模型配置用例）

# 覆盖率基线（只记录，不设门槛）
docker compose exec -T backend python -m pytest -q --cov=app --cov-report=term-missing
```

- 完整可照着跑的端到端演示（注册 → 目标 → 生成 → 确认 → 改状态 → 记执行 → 更正 → 统计/日历 → 可观测性）：[`docs/demo/end-to-end-demo.md`](docs/demo/end-to-end-demo.md)
- 交付清单与演示脚本（交付物、一键复现、验收矩阵、8 分钟流程、不承诺项、**新主 Agent 30 分钟接手验证**）：[`docs/demo/delivery-checklist.md`](docs/demo/delivery-checklist.md)
- 接口契约与错误码总表（对外契约 33 路径 / 40 操作；本机 `/openapi.json` 另含 `demo` 2 条，共 35/42；2026-11-16 核对）：[`docs/design/api-skeleton.md` §14](docs/design/api-skeleton.md)
- 安全负向用例与依赖扫描（CSRF / 会话 / 跨账号隔离；`pip-audit` / `npm audit`）：证据包 §12
- 论文完整草稿：[`docs/thesis/00-thesis-draft.md`](docs/thesis/00-thesis-draft.md)
- 测试证据索引：[`docs/thesis/05-test-evidence-index.md`](docs/thesis/05-test-evidence-index.md)
- 覆盖率基线：[`docs/testing/coverage-baseline.md`](docs/testing/coverage-baseline.md)
- 迁移可逆复查：[`docs/testing/migration-reversibility.md`](docs/testing/migration-reversibility.md)
- 闸门证据包：[`docs/testing/evidence/2026-11-03-gates/README.md`](docs/testing/evidence/2026-11-03-gates/README.md)
- CI：`.github/workflows/ci.yml`（合并后自动触发，结果见 GitHub Actions）

## 主要接口（本机开发）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v1/auth/csrf` | 取 CSRF Cookie |
| POST | `/api/v1/auth/register` / `login` / `logout` | 会话认证（`goalroute_session` + `XSRF-TOKEN`） |
| GET | `/api/v1/auth/me` | 当前用户（含 `timezone`） |
| POST/GET | `/api/v1/goals` | 创建 / 列表（按会话用户隔离） |
| GET | `/api/v1/goals/{goalId}` | 目标详情（阶段 + 任务） |
| PATCH | `/api/v1/goals/{goalId}` | 字段级更新（`sourceVersion` 必填；冲突 `409`）并写审计 |
| GET | `/api/v1/goals/{goalId}/stats` | U-12 只读统计（完成率、计划/实际、逾期） |
| GET | `/api/v1/goals/{goalId}/calendar?timezone=<IANA>` | 只读日历投影（周一/周负载，默认用户时区） |
| POST/GET | `/api/v1/goals/{goalId}/planning-attempts` | 生成尝试（幂等 `clientRequestId`） |
| GET/PUT | `/api/v1/proposals/{proposalId}` | 读取 / 编辑待审方案 |
| POST | `/api/v1/proposals/{proposalId}/reject` | 拒绝（终态） |
| POST | `/api/v1/proposals/{proposalId}/confirm` | 确认应用（必须带 `Idempotency-Key`） |
| PATCH | `/api/v1/tasks/{taskId}` | 受控任务状态转换 |
| GET/POST | `/api/v1/tasks/{taskId}/execution-logs` | 执行记录（只增不改不删） |
| PATCH | `/api/v1/tasks/{taskId}/execution-logs/{logId}` | 24 小时内更正 `actualMinutes` 与备注（写审计） |
| GET | `/api/v1/goals/{goalId}/audits?since=&until=&entityType=&limit=` | 只读审计（本人、新→旧、`limit` 1–100） |
| GET | `/api/v1/diagnostics/errors?limit=` | 最近 5xx（仅 `APP_ENV=local`，重启即清空） |
| GET | `/api/v1/diagnostics/metrics` | 进程内计数（请求数/状态码分布/5xx/耗时均值），仅 `APP_ENV=local` |

错误信封固定为 `{"error":{"code","message","requestId","details"?}}`，错误码总表见 [`docs/design/api-skeleton.md` §14.2](docs/design/api-skeleton.md)；接口细节见 [`docs/dev/docker.md`](docs/dev/docker.md)。

## 可观测性（本机开发，不接付费服务）

- **日志**：每行一条 JSON 到 stdout，`LOG_LEVEL` / `LOG_JSON` 可配。字段含 `requestId`、方法、路由模板（未匹配为 `<unmatched>`）、状态码、耗时、`userId`；不记录查询串、请求体、Cookie、口令或模型 key。查看：`docker compose logs -f backend`。
- **请求追踪**：每个响应带 `X-Request-ID`，错误信封的 `error.requestId` 与之同值；按该值在日志里定位一次请求。
- **错误上报**：进程内有界环形缓冲（`ERROR_BUFFER_SIZE`，默认 50）只存 5xx 的元数据，`GET /api/v1/diagnostics/errors` 仅在 `APP_ENV=local` 可读。重启清空、不落库、不外发（`D-2026-11-04-13`）。
- **指标**：`GET /api/v1/diagnostics/metrics` 返回进程内计数（总请求、状态码分布、5xx 数、耗时均值/最大值）；不做百分位、不落库（`D-2026-11-04-15`）。
- **监控栈（可选 profile）**：`docker compose --profile observability up -d` 起 Prometheus / Grafana / Loki（含 4 条告警规则与 postgres/redis exporter），Grafana 口令由 `.env` 的 `GRAFANA_ADMIN_PASSWORD` 提供。**单机自建，不是生产级 SLO 体系**：无长期存储、无值班、无异地副本；与上面两个进程内端点是两套东西，别混为一谈。
- **安全响应头**：所有响应带 `X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: no-referrer`、`Cache-Control: no-store`。
- 未捕获异常返回 `500 INTERNAL_ERROR` 信封（`details` 不含堆栈），框架 404/405 也走信封；证据见 [`docs/testing/evidence/2026-11-03-gates/README.md` §7](docs/testing/evidence/2026-11-03-gates/README.md)。

## 当前状态（2026-11-04）

- **已实现并可复现**：账号隔离、目标/阶段/任务持久化、目标字段编辑（来源版本 + 审计）、Proposal 生成/编辑/拒绝/确认、任务状态写入、任务到期提醒（逾期/临期/受阻）、执行记录（24 小时内本人纠错）、只读统计/日历/审计与变更历史、迁移可逆、最小 CI；OpenAPI 路由集合由契约测试锁定，CSRF/会话/跨账号隔离有负向用例；前端 6 个主要页面有 Vitest 页面级用例。
- **闸门**：正式 Alembic、Proposal 持久化、Confirm Apply 已在本机开发环境签关闭；闸 4「完整业务联调」为**条件关闭（替代证据）**，未做人工浏览器 UI 点检（`D-2026-11-04-01`）。
- **BLOCK**：生产/共享/未知环境（缺主机、域名、TLS、密钥管理方式）；不造环境、不假装可签。
- **模型**：已接入真实 provider（OpenAI 兼容，DeepSeek `deepseek-flash`）；本机 `.env` 或「设置 → 模型配置」页（`/settings/model`，保存即生效）配好 key 时走真实端点，未配 key 时回退 `mock`/`deterministic` 跑通全链路。接入说明见 [`docs/ai/MODEL_PROVIDER_SETUP.md`](docs/ai/MODEL_PROVIDER_SETUP.md)。

- **排期**：学校日期节点已解除，改为依赖驱动推进至毕业设计完成（`D-2026-11-03-14`）。

## 目录

```text
backend/
  app/            API 路由、业务模块、数据模型和服务
  alembic/        数据库迁移
  tests/          后端测试
frontend/
  src/pages/      页面
  src/components/ 共享组件
  src/api/        API 客户端与数据适配
  src/mock/       本地模拟数据
docs/
  design/         产品、接口与数据模型设计
  decisions/      决策记录
  frontend/       前端设计记录及已定稿的展示原型
  testing/        测试说明与证据
  thesis/         论文素材
  demo/           可复现的演示材料
  ai/             协作规则、任务台账和模型接入说明
infra/            基础设施配置
scripts/          本地运维、发布和演示数据脚本
.github/workflows/ CI 工作流
docker-compose.yml 本地服务编排
```

后端专项（隔离测试、runtime 镜像、备份保留份数与 2026-11-20 交接材料，`GR-T-157`～`GR-T-173`）已于 2026-12-09 并入本线。原同级 `GoalRoute-backend/` 检出目录已移除。当前本地 Docker 使用 `GoalRoute/`。

## 文档入口

- 协作与边界：[`AGENTS.md`](AGENTS.md)
- 当前状态：[`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md)
- 多 Agent 当前进度与接手入口：[当前开发交接](docs/handoffs/2026-12-06-worktree-sync.md)
- 授权与决策记录：[`docs/ai/DECISIONS.md`](docs/ai/DECISIONS.md)
- 任务台账：[`docs/ai/TASK_LEDGER.md`](docs/ai/TASK_LEDGER.md)
- 项目定义：[`docs/00-project-brief.md`](docs/00-project-brief.md)
- 架构基线：[`docs/architecture.md`](docs/architecture.md)
- ADR / 决策：[`docs/decisions/`](docs/decisions/)
- 冻结契约：[`docs/design/01-proposal-and-apply-contract.md`](docs/design/01-proposal-and-apply-contract.md)
- 论文素材：[`docs/thesis/README.md`](docs/thesis/README.md)
- 本地环境命令：[`docs/dev/docker.md`](docs/dev/docker.md)
- 前端说明：[`frontend/README.md`](frontend/README.md)

## 协作约定

- **唯一事实源**：本仓库 `main` 的代码与 `docs/`。
- 智能体不得绕过后端直接改业务数据；未确认、工具失败或校验失败时原数据不变。
- 密钥只在本机 `.env`；不强推、不改写历史、不删除业务数据，生产环境保持 BLOCK。
