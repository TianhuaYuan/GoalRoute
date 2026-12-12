# 开源采纳矩阵（分线清单）

> 角色：开源与 GitHub 项目研究 agent
> 调研日期：2026-11-04
> star 快照：2026-11-04 07:22–07:35 +08:00（GitHub REST API 未认证请求，逐仓库实查）
> 基线提交：`origin/main` @ `ea65322`（已含 #91 tenacity 采纳）
> 约束：不替换 antd 6 / React 19 / FastAPI / SQLAlchemy 2 / PostgreSQL 16 基线；不引入 `@ant-design/pro-components`；生产与共享环境保持 BLOCK；不修改宿主机全局环境（工具一律走 Docker）。
> 说明：本文只给采纳建议与 PR 计划，不改代码；合并由对应实现线执行，关键决策仍升级给用户。

## 0. 口径

- **star 数**：括号内为获取日期（本次均为 2026-11-04）。未实查的库一律写「未核实」，不编造数字。
- **许可证**：GitHub API `license.spdx_id` 实查；标「未识别」者表示 GitHub 未识别，需以仓库 LICENSE 文件为准。
- **成熟度证据**：最近推送日期（API `pushed_at`）与已知最近 release；「最近推送」不等于每个功能都经过验证。
- **结论**：
  - **立即可用**：小改动、不动冻结契约、可独立回滚，一轮内可完成并验证。
  - **需改造**：需要契约/接口/多文件适配，或需要先补测试，不能直接接入。
  - **不适用**：与范围、约束或运行环境冲突，明确不引入。
  - **已采纳**：基线已在使用，仅登记，不重复引入。
- **成本**：低（≤1 个模块，不改对外契约）｜中（2–5 个模块或毗邻契约）｜高（跨层/运行时变化/需要新服务）。
- 与 `docs/ai/oss-reuse-audit.md` 的口径一致：条目字段为「ID / 分线 / 库 / 仓库 / stars / 许可证 / 结论 / 落点 / 成本 / 证据」。共享台账由合并入口汇总，本文只提供条目（见 §9）。

### 0.1 与既有台账的对齐

`docs/ai/oss-reuse-audit.md` 已在 `main` 上由主开发线建立，本矩阵不重复判定其已决事项，只做补充或差异标注：

| 既有台账条目（台账编号） | 既有结论 | 本矩阵对应与处理 |
| --- | --- | --- |
| B-01 tenacity | 已采纳（#91） | 对应本矩阵 **B-02**：标为「已采纳」，移出立即可用与 PR 计划 |
| B-02 structlog | 保持自研 | 对应本矩阵 **B-08**：标为「不适用」，理由一致 |
| B-03 slowapi | 建议采纳（下一批，先量测） | 对应本矩阵 **B-04**：标为「需改造」，纳入下一批 |
| B-05 pydantic-settings | 建议采纳（下一批） | 对应本矩阵 **B-03**：标为「立即可用」 |
| B-09 prometheus_client / 指标 | 保持自研（演示环境） | 对应本矩阵 **B-05、O-06**：不推荐 instrumentator，避免双指标端点 |
| F-01 TanStack Query | 建议采纳（前端 agent） | 对应本矩阵 **F-01**：标为「需改造」，答辩后由前端线启动 |
| F-03 zod | 建议采纳（前端 agent） | 对应本矩阵 **F-02**：标为「需改造」，仅 schema，不换 antd Form |
| F-06 axe-core | 建议采纳，但 `D-2026-11-04-19` 明确不引入 axe | 对应本矩阵 **F-07**：标为「需改造（决策前置）」 |

## 1. 后端线（backend）

| ID | 库 | 仓库 | ★（获取日期） | 许可证 | 成熟度证据 | 替代/增强的模块与路径 | 成本 | 结论 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| B-01 | pydantic-ai（slim） | pydantic/pydantic-ai | 21,016（2026-11-04） | MIT | 最近推送 2026-11-03；v2.65.0 | `app/services/providers.py` 的模型调用与结构化输出 | 中 | 需改造 |
| B-02 | tenacity | jd/tenacity | 8,818（2026-11-04） | Apache-2.0 | 最近推送 2026-11-01；**已合入 #91** | `app/services/providers.py` 的 HTTP 重试/退避（已实现） | 低 | 已采纳（2026-11-04，#91） |
| B-03 | pydantic-settings | pydantic/pydantic-settings | 1,496（2026-11-04） | MIT | 最近推送 2026-11-03 | `app/core/config.py` 的 `from_env` 与环境校验 | 低 | **立即可用** |
| B-04 | slowapi | laurentS/slowapi | 2,070（2026-11-04） | MIT | 最近推送 2026-11-03 | `app/main.py` / `app/api/routes/auth.py` 限流 | 中 | 需改造 |
| B-05 | prometheus-fastapi-instrumentator | trallnag/prometheus-fastapi-instrumentator | 1,490（2026-11-04） | ISC | 最近推送 2026-09-18 | `app/main.py`；`app/core/observability.py` 的 `RequestMetrics` | 低 | 不适用（既有台账保持自研指标，避免双端点） |
| B-06 | opentelemetry-python | open-telemetry/opentelemetry-python | 2,700（2026-11-04） | Apache-2.0 | 最近推送 2026-11-02 | `app/main.py`、`app/core/observability.py` 的请求追踪 | 中 | 需改造 |
| B-07 | sentry-python | getsentry/sentry-python | 2,218（2026-11-04） | MIT | 最近推送 2026-11-03 | `app/core/observability.py` 的异常上报 | 低 | 不适用（需外部服务，违反本地免费约束 D-2026-11-04-13） |
| B-08 | structlog | hynek/structlog | 4,987（2026-11-04） | 未识别（官方为 MIT/Apache-2.0 双许可，需核实） | 最近推送 2026-11-02 | `app/core/observability.py` 的 JSON formatter | 低 | 不适用（自研已满足，换库不减少代码） |
| B-09 | taskiq / celery / arq | taskiq-python/taskiq；celery/celery；python-arq/arq | 2,370 / 29,133 / 3,018（2026-11-04） | MIT / 未识别（BSD-3，需核实）/ MIT | 最近推送 2026-10-12 / 2026-11-03 / 2026-04-16 | 后台任务与定时提醒 | 高 | 不适用（R9 为页面计算，无后台任务范围） |
| B-10 | schemathesis | schemathesis/schemathesis | 3,739（2026-11-04） | MIT | 最近推送 2026-11-03 | `backend/tests/api/test_openapi_contract.py` 的契约属性测试 | 中 | 需改造 |
| B-11 | hypothesis | HypothesisWorks/hypothesis | 9,131（2026-11-04） | 未识别（MPL-2.0，需核实） | 最近推送 2026-11-03 | 方案校验/排期的属性测试（新增 `backend/tests/`） | 中 | 需改造 |
| B-12 | factory_boy | FactoryBoy/factory_boy | 3,811（2026-11-04） | MIT | 最近推送 2026-01-01 | `backend/tests/conftest.py` 的测试数据构造 | 低 | **立即可用** |
| B-13 | openapi-typescript | openapi-ts/openapi-typescript | 8,425（2026-11-04） | MIT | 最近推送 2026-09-25 | 后端 OpenAPI → 前端 `src/types.ts` / `src/api/adapter.ts` | 中 | 需改造 |

**补充**：`ruff`（50,418★，MIT）、`mypy`、`pytest`（14,664★，MIT）、`httpx`（15,743★，BSD-3）、`argon2-cffi`、`psycopg3` 已在基线使用，登记为「已采纳」，不再重复引入。`pydantic-ai` 的完整包依赖重，接入时必须用 `pydantic-ai-slim` + provider extra 并锁次版本。

## 2. 前端线（frontend）

| ID | 库 | 仓库 | ★（获取日期） | 许可证 | 成熟度证据 | 替代/增强的模块与路径 | 成本 | 结论 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-01 | TanStack Query | TanStack/query | 50,520（2026-11-04） | MIT | 最近推送 2026-11-03 | `src/api/store.tsx` 的请求缓存、失效与重试 | 中–高 | 需改造（前端 agent，答辩后启动，保持 StoreApi 形状） |
| F-02 | zod | colinhacks/zod | 44,253（2026-11-04） | MIT | 最近推送 2026-11-03 | `src/api/adapter.ts` 的运行时 DTO 校验 | 中 | 需改造（前端 agent，仅 schema，不换 antd Form） |
| F-03 | react-hook-form | react-hook-form/react-hook-form | 44,898（2026-11-04） | MIT | 最近推送 2026-11-03 | `src/pages/*` 表单 | 中 | 不适用（antd 6 Form 已覆盖） |
| F-04 | motion | motiondivision/motion | 34,854（2026-11-04） | MIT | 最近推送 2026-11-03 | `src/components/*` 少量过渡动效 | 低 | **立即可用（可选）** |
| F-05 | dnd-kit | clauderic/dnd-kit | 17,773（2026-11-04） | MIT | 最近推送 2026-10-31 | 看板拖拽改状态（需接 PATCH + 幂等键） | 中 | 需改造 |
| F-06 | msw | mswjs/msw | 18,330（2026-11-04） | MIT | 最近推送 2026-10-17 | `src/api/*.test.ts`、`src/pages/*.test.tsx` 的网络桩 | 低–中 | **立即可用** |
| F-07 | axe-core（vitest 集成） | dequelabs/axe-core | 7,747（2026-11-04） | MPL-2.0 | 最近推送 2026-11-03 | 页面级无障碍断言（`src/pages/*.test.tsx`） | 低 | 需改造（决策前置：`D-2026-11-04-19` 明确不引入 axe，需新决策覆盖） |
| F-08 | lucide | lucide-icons/lucide | 25,511（2026-11-04） | 未识别（ISC，需核实） | 最近推送 2026-11-03 | 图标 | 低 | 不适用（antd 图标已覆盖，避免双图标体系） |
| F-09 | sentry-javascript | getsentry/sentry-javascript | 8,770（2026-11-04） | 未识别（MIT，需核实） | 最近推送 2026-11-03 | 前端错误上报 | 低 | 不适用（需外部服务） |
| F-10 | dayjs / echarts / vitest / Testing Library | iamkun/dayjs；apache/echarts；vitest-dev/vitest；testing-library/react-testing-library | 48,655 / 67,675 / 17,329 / 19,678（2026-11-04） | MIT / Apache-2.0 / MIT / MIT | 最近推送 2026-09-15 / 2026-10-13 / 2026-11-03 / 2026-08-27 | 日期、图表、单测 | — | 已采纳 |
| F-11 | Playwright | microsoft/playwright | 99,213（2026-11-04） | Apache-2.0 | 最近推送 2026-11-03 | 前端 E2E | 中 | 不适用（容器无外网、浏览器写入被拒，E2E 保持 Not Verified） |

**说明**：`antd 6`、`@fullcalendar/react` 7、`temporal-polyfill` 为既有基线，不替换。F-01、F-02、F-05 都触及页面数据/交互层，必须等接口契约与测试补齐后再做，答辩前由前端线评估；F-07 需先有覆盖 `D-2026-11-04-19` 的新决策。

> **补注（2026-11-15）**：F-07 的决策前置已由 [`D-2026-11-14-02`](../archive/2026-11-governance-summary.md) 覆盖——axe-core 仅作测试期 `devDependencies`，生产运行时依赖为 0。这是把 `D-2026-11-04-19`「不引入 axe 等新依赖」**收窄**为「不引入生产运行时依赖」，不是推翻；上表 F-07、§0.1 与 T-05 的原文均未改动。

## 3. 数据线（data）

| ID | 库/工具 | 仓库/来源 | ★（获取日期） | 许可证 | 成熟度证据 | 替代/增强的模块与路径 | 成本 | 结论 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D-01 | SQLAlchemy 2 / Alembic | sqlalchemy/sqlalchemy；sqlalchemy/alembic | 12,275 / 4,464（2026-11-04） | MIT / MIT | 最近推送 2026-11-03 / 2026-10-30 | ORM 与迁移 | — | 已采纳 |
| D-02 | sqlalchemy-continuum | sqlalchemy-continuum/sqlalchemy-continuum | 646（2026-11-04） | BSD-3-Clause | 最近推送 2026-10-30；v2.0.0 | `app/models/entities.py` 的行级版本表（补充，不替代 `GoalAudit`） | 中 | 需改造（可选，暂不） |
| D-03 | Faker | joke2k/faker | 19,479（2026-11-04） | MIT | 最近推送 2026-10-28 | `backend/scripts/` 种子数据；测试数据 | 低 | **立即可用** |
| D-04 | pg_stat_statements | PostgreSQL 内置扩展 | 内置 | PostgreSQL License | 随 PostgreSQL 16 提供 | `docker-compose.yml` 本地库参数；SQL 性能分析 | 低 | **立即可用** |
| D-05 | pgBadger | darold/pgbadger | 4,072（2026-11-04） | PostgreSQL License | 最近推送 2026-11-03 | 本地日志分析（容器内运行） | 低 | **立即可用** |
| D-06 | testcontainers-python | testcontainers/testcontainers-python | 2,319（2026-11-04） | Apache-2.0 | 最近推送 2026-10-09 | `backend/tests/conftest.py` 的临时 PostgreSQL | 中 | 需改造 |
| D-07 | pgBackRest | pgbackrest/pgbackrest | 4,471（2026-11-04） | 未识别（MIT，需核实） | 最近推送 2026-11-03 | 备份（单机场景过重） | 高 | 不适用 |

**说明**：本轮已存在 `scripts/` 备份/恢复脚本与本地 Docker 口径（见 `docs/dev/release-and-rollback.md`），D-03～D-05 只增强本地开发与测试，不修改生产/共享环境。

## 4. 运维线（ops）

| ID | 库/工具 | 仓库 | ★（获取日期） | 许可证 | 成熟度证据 | 替代/增强的模块与路径 | 成本 | 结论 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-01 | restic | restic/restic | 36,984（2026-11-04） | BSD-2-Clause | 最近推送 2026-11-01 | 现有 `scripts/` 备份脚本的加密/增量备份 | 中 | 需改造（容器内运行，不装宿主） |
| O-02 | Caddy | caddyserver/caddy | 78,708（2026-11-04） | Apache-2.0 | 最近推送 2026-11-03 | `docker-compose.yml` 的可选 TLS 反代 profile | 中 | 需改造（生产 BLOCK，仅预留） |
| O-03 | Traefik | traefik/traefik | 65,452（2026-11-04） | MIT | 最近推送 2026-11-03 | 同上 | 高 | 不适用（单机 Caddy 更简单） |
| O-04 | Uptime Kuma | louislam/uptime-kuma | 93,224（2026-11-04） | MIT | 最近推送 2026-11-03 | 服务存活监控（新增容器/卷） | 中 | 需改造 |
| O-05 | Prometheus + Grafana | prometheus/prometheus；grafana/grafana | 未核实 / 77,669（2026-11-04） | Apache-2.0 / AGPL-3.0 | Grafana 最近推送 2026-11-03 | 监控栈 | 高 | 不适用（单机个人项目过重） |
| O-06 | prometheus/client_python | prometheus/client_python | 4,384（2026-11-04） | Apache-2.0 | 最近推送 2026-10-30 | 与 B-05 配套的指标导出 | 低 | 不适用（既有台账保持自研指标） |

**说明**：运维项一律不触碰生产/共享环境；任何 Compose/TLS 变更都需单独评审并升级，不能借「调研结论」自动放开 BLOCK。

## 5. 测试线（testing）

| ID | 库/工具 | 仓库 | ★（获取日期） | 许可证 | 成熟度证据 | 替代/增强的模块与路径 | 成本 | 结论 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| T-01 | pytest / pytest-cov | pytest-dev/pytest | 14,664（2026-11-04） | MIT | 最近推送 2026-11-02 | 后端测试基线 | — | 已采纳 |
| T-02 | schemathesis | schemathesis/schemathesis | 3,739（2026-11-04） | MIT | 最近推送 2026-11-03 | `backend/tests/api/test_openapi_contract.py` | 中 | 需改造（见 B-10） |
| T-03 | hypothesis | HypothesisWorks/hypothesis | 9,131（2026-11-04） | 未识别（MPL-2.0，需核实） | 最近推送 2026-11-03 | 属性测试 | 中 | 需改造（见 B-11） |
| T-04 | factory_boy / Faker | FactoryBoy/factory_boy；joke2k/faker | 3,811 / 19,479（2026-11-04） | MIT / MIT | 最近推送 2026-01-01 / 2026-10-28 | 测试数据工厂 | 低 | **立即可用**（见 B-12、D-03） |
| T-05 | msw / axe-core | mswjs/msw；dequelabs/axe-core | 18,330 / 7,747（2026-11-04） | MIT / MPL-2.0 | 最近推送 2026-10-17 / 2026-11-03 | 前端网络桩与无障碍断言 | 低–中 | msw 立即可用；axe 需决策前置（见 F-07） |
| T-06 | k6 | grafana/k6 | 32,117（2026-11-04） | AGPL-3.0 | 最近推送 2026-11-03 | 并发/负载压测（Docker 运行，不修改源码、不再分发） | 低 | **立即可用（工具使用）** |
| T-07 | Playwright | microsoft/playwright | 99,213（2026-11-04） | Apache-2.0 | 最近推送 2026-11-03 | E2E | 中 | 不适用（环境限制，Not Verified） |

**说明**：k6 为 AGPL-3.0，本项目只作为独立 CLI 工具在容器中运行，不分发、不修改其源码，因此不触发代码传染；该用途需在论文/文档中注明。

## 6. 文档工具链（docs）

| ID | 库/工具 | 仓库 | ★（获取日期） | 许可证 | 成熟度证据 | 替代/增强的模块与路径 | 成本 | 结论 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| C-01 | mkdocs-material | squidfunk/mkdocs-material | 27,595（2026-11-04） | MIT | 最近推送 2026-10-30 | `docs/` 静态站点（新增 `mkdocs.yml`） | 中 | 需改造 |
| C-02 | Mermaid | mermaid-js/mermaid | 90,998（2026-11-04） | MIT | 最近推送 2026-11-03 | `docs/architecture.md`、`docs/research/*` 的架构/流程/时序图 | 低 | **立即可用** |
| C-03 | pre-commit | pre-commit/pre-commit | 15,682（2026-11-04） | MIT | 最近推送 2026-11-02 | 新增 `.pre-commit-config.yaml`（ruff / 尾随空格 / 大文件） | 低 | **立即可用** |
| C-04 | markdownlint-cli2 | DavidAnson/markdownlint-cli2 | 972（2026-11-04） | MIT | 最近推送 2026-11-03 | `docs/**/*.md` 的格式检查（CI job） | 低 | **立即可用** |
| C-05 | Vale | vale-cli/vale | 6,323（2026-11-04） | MIT | 最近推送 2026-10-31 | 中文文档文风检查 | 中 | 需改造（中文规则有限） |
| C-06 | commitlint | conventional-changelog/commitlint | 18,797（2026-11-04） | MIT | 最近推送 2026-11-03 | 提交信息规范（CI job） | 低 | **立即可用** |
| C-07 | Prettier | prettier/prettier | 52,403（2026-11-04） | MIT | 最近推送 2026-11-03 | 前端格式化 | 中 | 需改造（全仓格式化会产生大 diff） |
| C-08 | ESLint | eslint/eslint | 27,604（2026-11-04） | MIT | 最近推送 2026-11-02 | 前端静态检查（当前只有 `tsc`） | 中 | 需改造 |

## 7. 立即可用项的 PR 计划（按依赖顺序）

> 每个 PR 只做一件事；改完即跑验证；失败即 `git revert` 单个提交，不涉及数据/历史重写。

| 顺序 | 项（ID） | 改动文件 | 验证方式 | 回滚方式 |
| --- | --- | --- | --- | --- |
| P0-1 | 文档图示（C-02） | `docs/research/oss-adoption-matrix.md`、`docs/architecture.md`（新增 Mermaid 小图） | 本地预览 Markdown；确认 GitHub 渲染正常 | 删除新增图段落即可 |
| P1-2 | 配置加载（B-03） | `backend/pyproject.toml`、`backend/app/core/config.py`、新增 `backend/tests/test_config.py` | 容器内 `docker compose exec -T backend python -m pytest tests/test_config.py -q`；校验默认值、非法 `DATABASE_URL`、`.env` 注入 | revert 该提交 |
| P1-3 | 测试数据工厂（B-12、D-03、T-04） | `backend/pyproject.toml`、`backend/tests/conftest.py`、新增 `backend/tests/factories.py` | 容器内全量 `pytest -q`；确认原有测试不因工厂改动而变化 | revert 该提交 |
| P2-4 | 前端网络桩（F-06、T-05） | `frontend/package.json`、`frontend/src/api/*.test.ts`、`frontend/src/pages/*.test.tsx`、新增 `frontend/src/test/msw.ts` | `cd frontend; npm test`（现有 52 条用例全绿）；确认不再依赖真实网络 | revert 该提交 |
| P2-5 | 仓库钩子与文档检查（C-03、C-04、C-06） | 新增 `.pre-commit-config.yaml`、`.markdownlint-cli2.jsonc`、`.commitlintrc.json`、`.github/workflows/ci.yml` | 本地 `pre-commit run --all-files`；CI 新增 job 通过；不改业务代码 | 删除新增配置文件与 CI job 段落 |
| P2-6 | 数据库诊断（D-04、D-05） | `docker-compose.yml`（仅本地 profile）、`docs/dev/release-and-rollback.md`、`scripts/` 新增诊断说明 | 本地容器启用 `pg_stat_statements` 后查询视图；pgBadger 在临时容器（镜像可用性需先核实）分析样例日志；不触碰生产/共享 | revert Compose 段落与文档 |
| P3-7 | 压测脚本（T-06） | 新增 `scripts/perf/k6-*.js`、`docs/testing/evidence/[日期]/` 结果 | 容器内 `k6 run` 对本地栈跑登录/创建目标/生成方案；记录 p95 与失败率 | 删除脚本与证据文件 |
| P3-8 | 轻量动效（F-04） | `frontend/package.json`、`src/components/PageContainer.tsx`（仅 1–2 处过渡） | `npm run build` + `npm test`；确认无布局抖动、`prefers-reduced-motion` 生效 | revert 该提交（可选，未采纳可不做） |

**依赖顺序说明**：P0 文档 → P1 后端（配置与测试数据互不依赖，可分两个 PR 并行）→ P2 前端与工具链 → P3 压测与动效。`tenacity`（B-02）已于 #91 合入，不再排期；`pydantic-ai`（B-01）、slowapi（B-04）、schemathesis（B-10）、TanStack Query（F-01）、zod（F-02）、dnd-kit（F-05）均属「需改造」，不在立即可用序列内，需单独立项并由对应实现线评估。

## 8. 只借鉴思路、不复制代码的项

| 来源 | 借鉴内容 | 不复制的原因 | 本项目重写方式 |
| --- | --- | --- | --- |
| Leantime（AGPL-3.0） | 目标→里程碑→任务的信息架构、多视图、工时表口径 | AGPL 传染性义务，毕设送审与分发风险不可接受 | 按 Goal→Stage→Task 自建，字段与页面按本项目契约实现 |
| Vikunja（AGPL-3.0） | 单一任务源驱动多视图、提醒相对截止时间偏移 | 同上；且 Go/Vue 栈不匹配 | 视图只读同一 `tasks` 表；提醒按 `dueDate - now` 计算 |
| Plane（AGPL-3.0） | 周期（Cycle）作为重排边界、活动流展示 | 同上；平台体量远超课题 | 以目标截止日期 + 周容量表达周期，不引入 Cycle 表 |
| OpenProject（GPL-3.0） | journal 字段级变更、工作包关系、基线对比 | GPL 传染性义务 | 用 `GoalAudit` 记录事件 + 前后快照 JSON，自建展示 |
| Super Productivity（MIT） | 计划 vs 实际投入并列、日程时间线 | MIT 允许片段，但 Angular 栈改造大于自写 | 在统计页/目标详情自建 planned vs actual 视图 |
| LangGraph（MIT） | `interrupt()` 人工确认、checkpoint 恢复语义 | 不引入运行时；确认跨会话需数据库权威状态 | 现库内 Proposal + revision + Idempotency-Key + lease 已实现同等语义 |
| 无许可证的 study-planner 小仓库 | 仅交互流程 | 无许可证=保留所有权利，禁止复制 | 不采纳，不作为实现依据 |

## 9. 附：供合并入口汇总到 `docs/ai/oss-reuse-audit.md` 的条目

| 条目 ID | 分线 | 库/来源 | 结论 | 落点 | 成本 | 证据 |
| --- | --- | --- | --- | --- | --- | --- |
| OSS-018 | 后端 | tenacity（8,818★，Apache-2.0） | 已采纳（2026-11-04，#91） | `app/services/providers.py` | 低 | 2026-11-01 推送；已合入 |
| OSS-019 | 后端 | pydantic-settings（1,496★，MIT） | 立即可用 | `app/core/config.py` | 低 | 2026-11-03 推送 |
| OSS-020 | 后端 | prometheus-fastapi-instrumentator（1,490★，ISC） | 不适用（既有台账保持自研指标） | `app/main.py` | 低 | 2026-09-18 推送 |
| OSS-021 | 后端 | pydantic-ai slim（21,016★，MIT） | 需改造 | `app/services/providers.py` | 中 | v2.65.0，2026-11-03 推送 |
| OSS-022 | 后端 | slowapi（2,070★，MIT） | 需改造（下一批，先量测） | `app/api/routes/auth.py` | 中 | 2026-11-03 推送 |
| OSS-023 | 后端 | schemathesis（3,739★，MIT） | 需改造 | `backend/tests/api/test_openapi_contract.py` | 中 | 2026-11-03 推送 |
| OSS-024 | 前端 | msw（18,330★，MIT） | 立即可用 | `src/api/*.test.ts` | 低–中 | 2026-10-17 推送 |
| OSS-025 | 前端 | axe-core（7,747★，MPL-2.0） | 需改造（决策前置） | `src/pages/*.test.tsx` | 低 | 2026-11-03 推送；`D-2026-11-04-19` 需新决策覆盖 |
| OSS-026 | 前端 | motion（34,854★，MIT） | 立即可用（可选） | `src/components/PageContainer.tsx` | 低 | 2026-11-03 推送 |
| OSS-027 | 前端 | TanStack Query（50,520★，MIT） | 需改造（答辩后） | `src/api/store.tsx` | 中–高 | 2026-11-03 推送 |
| OSS-028 | 数据 | factory_boy（3,811★，MIT） | 立即可用 | `backend/tests/conftest.py` | 低 | 2026-01-01 推送 |
| OSS-029 | 数据 | Faker（19,479★，MIT） | 立即可用 | `backend/scripts/` | 低 | 2026-10-28 推送 |
| OSS-030 | 数据 | pg_stat_statements（内置） | 立即可用 | `docker-compose.yml`（本地） | 低 | PostgreSQL 16 内置 |
| OSS-031 | 数据 | pgBadger（4,072★，PostgreSQL License） | 立即可用 | 本地日志分析 | 低 | 2026-11-03 推送 |
| OSS-032 | 运维 | restic（36,984★，BSD-2） | 需改造 | `scripts/` 备份 | 中 | 2026-11-01 推送 |
| OSS-033 | 运维 | Caddy（78,708★，Apache-2.0） | 需改造（生产 BLOCK） | `docker-compose.yml` 可选 profile | 中 | 2026-11-03 推送 |
| OSS-034 | 测试 | k6（32,117★，AGPL-3.0） | 立即可用（工具使用） | `scripts/perf/` | 低 | 2026-11-03 推送 |
| OSS-035 | 文档 | Mermaid（90,998★，MIT） | 立即可用 | `docs/**/*.md` | 低 | 2026-11-03 推送 |
| OSS-036 | 文档 | pre-commit（15,682★，MIT） | 立即可用 | `.pre-commit-config.yaml` | 低 | 2026-11-02 推送 |
| OSS-037 | 文档 | markdownlint-cli2（972★，MIT） | 立即可用 | `.markdownlint-cli2.jsonc` + CI | 低 | 2026-11-03 推送 |
| OSS-038 | 文档 | commitlint（18,797★，MIT） | 立即可用 | `.commitlintrc.json` + CI | 低 | 2026-11-03 推送 |
| OSS-039 | 文档 | mkdocs-material（27,595★，MIT） | 需改造 | `docs/` 站点 | 中 | 2026-10-30 推送 |

## 10. 统计与结论

- **矩阵记录**：52 条（含跨线引用条目；去重后的库/工具约 50 个）。
- **立即可用（去重）**：12 条——B-03、B-12、F-04、F-06、D-03、D-04、D-05、T-06、C-02、C-03、C-04、C-06（T-04 为 B-12/D-03 的跨线引用，不重复计数）。
- **需改造（去重）**：17 条——B-01、B-04、B-06、B-10、B-11、B-13、F-01、F-02、F-05、F-07、D-02、D-06、O-01、O-02、O-04、C-01、C-05、C-07、C-08（其中 B-10/B-11 与 T-02/T-03 为同一库，去重后 17 条）。
- **不适用（去重）**：11 条——B-05、B-07、B-08、B-09、F-03、F-08、F-09、F-11、D-07、O-03、O-05、O-06（F-11 与 T-07 为同一库，去重后 11 条）。
- **已采纳**：B-02 tenacity（#91）；基线 ruff/mypy/pytest/httpx/psycopg3、前端 antd 6/FullCalendar 7/ECharts/dayjs/Vitest/Testing Library、SQLAlchemy/Alembic。

**最高优先级 6 项（按依赖与收益排序）**：

1. **pydantic-settings**（B-03）——去掉手写 env 映射，减少配置漏配；低风险，先做。
2. **factory_boy + Faker**（B-12、D-03）——统一测试/种子数据构造，减少测试间互相污染。
3. **msw**（F-06）——让页面测试不再依赖真实网络，稳定 CI。
4. **pydantic-ai slim**（B-01）——把 provider 层的结构校验与无 key 测试标准化；收益最高但需改造。
5. **slowapi**（B-04）——按既有台账「下一批」结论，先量测再对登录/注册加宽松阈值。
6. **zod**（F-02）——由前端线在适配层补运行时 DTO 校验，不换 antd Form。

> 注：tenacity（原第 1 优先级）已于 #91 合入并验证，不再重复排期；axe-core 因 `D-2026-11-04-19` 明确不引入，未列入优先级，需新决策后才可做。

**明确不采用**：整仓二开 AGPL/GPL 项目、引入后台任务队列、引入 Sentry 等外部服务、用 Playwright 强行绕环境限制、未获新决策前引入 axe、用 Prettier 在答辩前全仓格式化。

## 11. 访问记录

- 元数据：`https://api.github.com/repos/{owner}/{repo}`（star、license、language、pushed_at），未认证请求。
- 访问时间：2026-11-04 07:22–07:35 +08:00。
- 未核实：Prometheus 主仓 star（本轮未查）；mkdocs/ESLint 等候选的实际安装与运行验证（本轮未安装）；各库在 Python 3.12 / React 19 / PostgreSQL 16 组合下的逐项兼容性（结论基于公开资料与代码规模判断）。
- 备注：`git fetch origin` 因本机 HTTPS 代理不通失败；工作树以本地 `origin/main`（`ea65322`，含 #91）为基线 rebase，未改写历史。GitHub API 数据为独立直连获取，不受影响。
