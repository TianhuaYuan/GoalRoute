# 交付清单与演示脚本

> 用途：把「本机可复现的开发成果」按一份清单交付，评审方照着跑即可得到相同结果。
> 日期：2026-11-04（Asia/Shanghai）；2026-11-16 按最新实测刷新（后端 `224 passed`、前端 `30 文件 / 195 用例`、OpenAPI 对外契约 `33 路径 / 40 操作`、`main` = `894c811`）。口径：只列已经发生的事实；未做与 BLOCK 项单列，不充当完成项。
> 相关：`docs/PROJECT_STATUS.md`、`docs/ai/TASK_LEDGER.md`、`docs/ai/DECISIONS.md`、`docs/demo/end-to-end-demo.md`。

## 1. 交付物

| 类别 | 内容 | 位置 |
| --- | --- | --- |
| 代码 | FastAPI 后端（认证、目标、生成、提案、确认、任务、执行记录、统计、日历、诊断） | `backend/app/` |
| 代码 | React 前端（mock / api 双数据源，共用页面组件） | `frontend/src/` |
| 迁移 | Alembic `0001`～`0009`，`head` 16 张表（含 `alembic_version`，业务表 15 张） | `backend/alembic/versions/` |
| 编排 | Docker Compose：`db` / `backend` / `frontend`(profile) / `frontend-dev`(profile) | `docker-compose.yml` |
| 配置 | 环境变量样例；密钥可只在 `.env`（已 gitignore），也可在 `/settings/model` 写入加密列（只回显末四位） | `.env.example`、`docs/dev/docker.md`、`docs/design/model-settings.md` |
| 测试 | 后端 214 条（容器内/CI，真实 PostgreSQL，含契约、安全负向、常规边界、硬日历边界、315 任务规模、并发、目标/任务编辑、智能体会话、规划超时、provider、模型配置与质量断言）；前端 Vitest 158 条（25 文件，含页面级用例） + `tsc -b && vite build` | `backend/tests/`、`frontend/` |
| 质量门槛 | `ruff check app tests` 与 `mypy`（`app`，46 文件）均 `0` 错误 | `backend/pyproject.toml`、证据包 §23 |
| 契约 | OpenAPI 路由集合等值断言（对外契约 33 路径 / 40 操作，本机 `demo` 另 2 条为 35/42）+ 错误码总表 | `backend/tests/api/test_openapi_contract.py`、`docs/design/api-skeleton.md` §14 |
| 安全证据 | CSRF/会话/跨账号隔离用例；`pip-audit`、`npm audit` 输出 | `backend/tests/api/test_security_negative.py`、证据包 §12 |
| CI | GitHub Actions：后端测试 + ruff/mypy，前端单测 + 构建；不部署、不接付费服务 | `.github/workflows/ci.yml` |
| 演示 | 端到端可复跑脚本（含 U-10 更正与可观测性自检） | `docs/demo/end-to-end-demo.md` |
| 证据 | 单元/接口/真实 HTTP/自动化 UI 走查/覆盖率/迁移可逆 | `docs/testing/` |
| 论文素材 | 完整草稿 `00-thesis-draft.md` + 架构、数据模型、生成引擎、评测、测试证据索引 | `docs/thesis/` |
| 论文正式稿 | Word `.docx`（封面占位、中英文摘要、目录域、第 1–7 章、图表编号、参考文献、附录 A/B） | `docs/thesis/GoalRoute-毕业设计论文.docx` |
| 论文图表 | 图 4-1～4-4、图 6-1（PNG，已嵌入 Word） | `docs/thesis/figures/` |
| 学校模板清单 | 24 项待按学校模板调整事项 | `docs/thesis/school-template-checklist.md` |
| 答辩幻灯片 | 16 页自包含 HTML（P1–P13 正文 + P14–P16 补充页；16:9、键盘翻页、可打印 PDF） | `docs/demo/defense-slides.html` |
| 答辩讲稿 | 8 分钟要点（P1–P13 分段）+ 问答准备；P14–P16 为补充页；现场可照念照点版见 `defense-8min-script.md` | `docs/demo/defense-script-8min.md` |
| 决策 | 代决记录（含 U-08 阈值、U-10 纠错、可观测性、CI） | `docs/ai/DECISIONS.md` |

## 2. 一键复现（评审方按顺序执行）

```powershell
Copy-Item .env.example .env            # 把 POSTGRES_PASSWORD 改成自己的本地口令
docker compose up -d db backend
docker compose exec -T backend alembic upgrade head
docker compose exec -T backend alembic current          # 0009_model_settings_audit (head)
docker compose exec -T backend python -m pytest -q      # 224 passed
# 静态检查（CI 在 pip install -e ".[dev]" 后执行；本地镜像未内置这两个工具）
ruff check backend/app backend/tests                    # All checks passed!
mypy --config-file backend/pyproject.toml               # Success: no issues found
Invoke-RestMethod http://127.0.0.1:8000/api/v1/ready    # {"status":"ok"}

docker compose --profile frontend run --rm frontend npm ci
docker compose --profile frontend run --rm frontend npm test   # 25 files / 158 passed
docker compose --profile frontend run --rm frontend npm run build
```

端到端链路（注册 → 目标 → 生成 → 确认 → 改状态 → 记执行 → 更正 → 统计/日历 → 可观测性）：`docs/demo/end-to-end-demo.md`。
前端真实接口联调：

```powershell
$env:VITE_DATA_SOURCE = "api"
docker compose --profile frontend-dev up -d frontend-dev   # http://localhost:5173
```

## 3. 验收矩阵

| 项 | 状态 | 证据 |
| --- | --- | --- |
| 账号隔离（本人数据、跨账号 404） | 已实现 | `backend/tests/api/test_auth_goals.py`、`test_tasks_execution.py` |
| 生成 → 待审方案 → 编辑/拒绝 → 确认应用 | 已实现 | `test_planning_proposals.py`（12）、`test_confirm.py`（10） |
| 目标字段编辑（来源版本 + 审计） | 已实现 | `PATCH /api/v1/goals/{goalId}`；`test_auth_goals.py` 4 条；PR #81（`D-2026-11-04-31`） |
| 阶段任务提醒（逾期 / 即将到期 / 受阻） | 已实现 | `GET .../calendar` 派生；`TasksPage` 提醒列与汇总；PR #82（`D-2026-11-04-32`） |
| 变更历史（审计时间线） | 已实现 | `GET .../audits` + 目标详情页只读表；PR #83（`D-2026-11-04-33`） |
| 确认幂等、并发互斥、崩溃恢复收敛 | 已实现 | `test_confirm.py`（含锁终止用例） |
| 任务状态受控转换、版本冲突 | 已实现 | `test_tasks_execution.py` |
| 执行记录追加 + 24h 限窗更正 + 审计 | 已实现 | `test_tasks_execution.py`（U-10） |
| 统计（U-12）与日历投影（U-08 阈值 3 天，可配） | 已实现 | 同上；日历 `dueSoonDays`/`isDueSoon` |
| 前端 api 模式写入闭环 | 已实现 | PR #55；自动化 UI 走查 PASS（`D-2026-11-04-12`） |
| 前端单元测试（adapter / client / store / 降级） | 已实现 | `frontend/src/api/*.test.*`：3 文件 / 33 条，含 DTO 映射、错误信封、CSRF 与幂等键 |
| 前端页面级测试（渲染 / 空态 / 错误态 / 回调） | 已实现 | `frontend/src/pages/*.test.tsx`：PR #84 时为 6 个页面 / 19 条、合计 9 文件 / 52 条；现为 25 文件 / 158 条（`D-2026-11-04-34`） |
| 可观测性（JSON 日志 / `X-Request-ID` / 本地错误收件箱 / 安全头） | 已实现 | `test_observability.py`（10）；PR #57 |
| 最小指标端点（进程内计数，仅本地） | 已实现 | `test_observability.py`；`GET /api/v1/diagnostics/metrics`（`D-2026-11-04-15`） |
| 监控栈（Prometheus / Grafana / Loki + 4 条告警规则） | 已实现（单机自建） | `docker-compose.yml` 的 `observability` profile、`infra/prometheus/alerts.yml`；非生产级 SLO 体系，无长期存储与值班 |
| 边缘安全（限流 / 请求体积 / 安全响应头） | 已实现（profile） | `infra/nginx/`、`docs/dev/operations.md`；仅本机 profile，未做压测与容量基线 |
| 审计查询 + 账号隔离 | 已实现 | `GET /api/v1/goals/{goalId}/audits`；`test_tasks_execution.py`（`D-2026-11-04-16`） |
| 迁移可逆 | 已验证 | `docs/testing/migration-reversibility.md` |
| 备份与恢复演练 | 已验证（脚本化 + 计划任务） | `scripts/backup.ps1` / `scripts/restore.ps1`：每日 `02:30` 计划任务、保留 7 份、恢复演练 RTO `3.79 s`；备份 `67691` bytes / 归档 124 项；演练时点恢复 `tables=11`、`0004`（现 head `0009` / 16 表），不触碰开发库；**无异地副本、无增量**；证据 §16 |
| 发布与回滚流程 | 已文档化（仅本机） | `docs/dev/release-and-rollback.md`：发布前检查、代码/迁移/数据回滚、脚本契约与未验证项 |
| 性能基线（本机） | 已测量 | `backend/scripts/measure_latency.py`；证据 §17：login p95 `73.18ms` 最慢（Argon2），其余端点 p95 ≤ `35.15ms`，未发现 N+1/全表扫描 |
| 边界用例 | 已验证 | `test_boundary_cases.py`（跨周、10 年视界、跨时区、空目标、63 任务）；证据 §18 |
| 硬日历边界（DST / 闰日 / 跨年） | 已验证 | `test_hard_boundaries.py` 4 条；周归属与周负载真实数值见证据 §19；未改应用代码 |
| 规模（单目标 315 任务） | 已验证 | `test_scale_315_tasks_stats_and_calendar`；`stats 8.94/9.70/15.93ms`、`calendar 10.31/10.84/16.85ms`；315 事件 / 0 未排期；证据 §20 |
| 并发写入（单进程 ≤10 并发） | 已验证并修复 | `test_concurrency.py` 8 条；修复 `tasks.py::_lock_goal` 的 stale revision；含跨目标、过期租约接管、连续失败回滚；3 轮均 `8 passed`（`2.90/2.83/2.68s`）；证据 §21、§24；无 5xx / 死锁 / 重复应用 |
| 后端静态质量门槛 | 已验证 | `ruff` 2→0、`mypy` 36→0；修复仅类型收窄；CI backend job 已接入；证据 §23 |
| 浏览器端到端（登录 + 主链路） | **Not Verified** | 容器无外网无法装 Playwright；宿主 Chrome 可启动但完整链路未跑通，共享库写入被策略拒绝；解除需外网/预装浏览器 + 隔离测试库写入授权；证据 §22；不记通过 |
| 覆盖率基线（不设门槛） | 已记录 | `docs/testing/coverage-baseline.md`（2836 stmts / 169 miss / 94%，2026-11-13 深夜实测，201 条用例同批） |
| CI 绿 | 已验证 | PR #55 `41684823088`；PR #57 `41688478657`（backend 57s / frontend 36s）；PR #59 `41691008030`（backend 49s / frontend 44s）；PR #84（backend pass / frontend pass）；PR #159（backend pass 1m51s / frontend pass 52s）；#181 `43540852136`（backend 1m52s / frontend 1m7s） |
| **人工浏览器 UI 点检** | **未做** | 闸 4 以接口级证据条件关闭（`D-2026-11-04-01`）；自动化走查不等同人工确认 |
| **A11–A13 视觉验收** | **通过（CDP 实测）** | 真实浏览器 Chrome + CDP、1440×900，逐页测九个页面并留九页截图与 `acceptance-measure.json`；A11/A12/A13 逐页通过，五项专项（正文字号、行宽、六档字号、表格与看板对齐、折叠区焦点）全部通过；同一目录含讲稿彩排 `rehearsal-steps.json`（任务 5→8、统计 20 与预期一致）；证据 `docs/testing/evidence/2026-11-08/redesign/acceptance/` |
| **axe 扫描与键盘遍历** | **通过（机器可判定子集）** | axe-core 4.14.0 + headless Chrome 在 8080 真实数据扫十页 × 浅/深：违例合计 268 → 0（深 98 → 0、浅 170 → 0），`/goals/new`、`/settings/model` 补扫均 0；十页 Tab 无焦点陷阱、弹窗焦点不外泄、焦点环未被裁切；**读屏（NVDA/VoiceOver）未实测**，不等价于 WCAG AA 合规；证据 `docs/testing/evidence/2026-11-14/a11y/` |
| 任务看板页 | 已实现 | `/goals/:goalId/board` 四列；改状态复用 `PATCH` + `sourceVersion`；PR #99 |
| 仪表盘页 | 已实现 | `/dashboard` 接 stats 七字段，与目标详情同源；PR #112 / #116 |
| 智能体会话接口（R12） | 接口与只读页均已实现 | `0006`/`0007` 建表；`POST/GET /api/v1/agent-sessions`、`POST /{id}/messages`；消息幂等 + 服务端序号 + 按用户隔离；前端 `/goals/:goalId/sessions`（#178） |
| 规划轨迹接口（R5） | 接口已实现，**无前端页面** | `GET .../planning-attempts/{attemptId}/trace` 只读六步；生成阶段零写入 |
| 方案/拒绝历史 | 独立历史页已提供 | `GET /goals/{goalId}/proposals`；前端 `/goals/:goalId/proposals`（#178，只读）；目标详情仍有审计时间线「变更历史」 |
| 前端改造（时间脊柱 / 去卡片 / Token） | 已实现 | 目标详情时间脊柱（PR #123）、目标/仪表盘/方案预览去卡片（#116/#117/#121）、Token 主题体系（PR #108） |
| 方案差异左右对照 | 已实现 | PR #124（`dfa17a5`）左右对照、删除线与理由短句；jsdom 用例 + 九页截图中的方案预览/差异页；交互细节仍以用例为准 |
| 三个安全缺陷修复 | 已验证 | CSRF 非 ASCII 500、登录时序枚举、`load_proposal` 越权纵深；`docs/security/security-report.md`、`backend/tests/security/` |
| 真实模型 provider | 已接入（质量未系统评测） | `MODEL_PROVIDER=openai`、`MODEL_BASE_URL=https://api.deepseek.com`、`MODEL_NAME=deepseek-flash`、`MODEL_API_KEY` 已配置；运行时诊断 `effective=openai`、`fallback=false`；也可在 `/settings/model` 页面改；无 key 时仍回退 mock/确定性 |
| 模型配置页（运行期热更新） | 已上线（#194） | `/settings/model`：provider / Base URL / 模型名 / 密钥 / 超时；逐字段「数据库非空值 > `.env` > 默认」，显式 `mock` 可覆盖 `.env`；密钥 Fernet 加密、只回显末四位，解不开标记 `undecryptable` 并回落确定性 planner；变更写 `model_settings_audits`；保存后下一次生成生效，无需重启或重建容器 |
| 规划器评测（可复跑） | 已完成（基线为 mock） | `backend/scripts/evaluate_planner.py`；[评测报告](../testing/planner-eval-2026-11-04.md)；真实端点采样见 `docs/testing/evidence/2026-11-13/real-provider/` |
| **生产 / 共享环境** | **BLOCK** | 缺主机、域名/TLS、密钥管理方式与授权 |

## 4. 演示脚本（约 8 分钟）

| 顺序 | 动作 | 说什么 |
| --- | --- | --- |
| 1 | 打开 `/goals`（api 模式，页头「正式接口开发环境」） | 「同一套页面，两个数据源；默认走 api，mock 只在故障时兜底」 |
| 2 | 打开种子目标 `演示：三个月掌握 Python 基础` → 方案预览（已有待审方案） | 「模型只产出待审方案，不直接改库；种子目标已有 5 条已确认任务，待审方案尚未应用」 |
| 3 | 确认并应用（带 `Idempotency-Key`） | 「重放返回原结果 `replayed=true`，不会二次写入」 |
| 4 | （可选）编辑或拒绝方案 | 「终态守卫：拒绝/应用后不可再改，避免事后篡改」 |
| 5 | 任务列表改状态 | 「只做受控状态转换；必须带当前 `sourceVersion`」 |
| 6 | 执行页记一笔 → 24 小时内更正 | 「限窗限字段，写审计；越界 422」 |
| 7 | 目标详情统计 + 日历 | 「统计口径 U-12；日历 `Asia/Shanghai` 与即将到期阈值 3 天」 |
| 8 | `X-Request-ID` → 日志定位 | 「一次请求一条 JSON 日志；监控在本机 observability profile」 |
| 9 | 看板 `/goals/:id/board` | 「四列改状态复用 PATCH + sourceVersion，不存第二份任务」 |
| 10 | 仪表盘 `/dashboard` | 「stats 七字段投影，与目标详情同源」 |
| 11 | （可选）会话 / 方案历史页：`/goals/:goalId/sessions`、`/goals/:goalId/proposals`；轨迹仍用 HTTP 客户端调接口 | 「会话与历史页只读可点；轨迹只有接口与测试，不在 UI 假装点」 |

演示前检查：`docker compose ps` 三服务健康、`/api/v1/ready` 为 200、演示账号 `demo@goalroute.dev` 能登录、种子脚本已跑、填充完成（3 个目标 / 17 个任务）、`alembic current` 为 `0009`、后端已启动且读到最新路由（模型配置优先在 `/settings/model` 保存，下一次生成即生效；只有改 `.env` 这类启动期配置才用 `up -d --force-recreate backend`，`restart` 不重读 `.env`）。逐步命令与屏幕预期见 [`defense-8min-script.md`](defense-8min-script.md)。

## 5. 交付前检查清单

- [x] 容器内 `pytest -q` 全绿（224 passed）
- [x] `alembic current` = `0009_model_settings_audit (head)`
- [x] `ruff check app tests` 与 `mypy` 均 `0` 错误
- [x] 前端 `npm ci` + `npm test`（25 files / 158 passed）+ `npm run build` 通过（CI job `frontend` pass）
- [x] CI 最近一次 `main` 运行 `43581439332`（#194）的 `backend` / `frontend` 均为 `success`
- [x] 证据包含命令与真实输出，失败/未做项单独标注
- [x] 密钥只在 `.env` 或页面写入的加密列（`0008` / `0009`），仓库未含明文口令
- [x] 未强推、未改写历史、未删除数据
- [x] 台账与状态页已按合入事实回填
- [ ] 人工浏览器 UI 点检（由用户执行，完成后在证据 §6 追加「已人工复核 + 日期」）
- [ ] 生产/共享环境授权与目标环境信息（用户另行提供后才解除 BLOCK）

## 6. 不承诺项

1. 不承诺真实模型生成质量：已接入并在当前环境实际走真实端点，但未做系统化的质量/延迟评测；可复现的对比结论仍以确定性 mock 基线为准。
2. 不承诺生产可用性：无部署目标、TLS、密钥托管与容量评估，生产/共享保持 BLOCK。
3. 不把单机自建监控当生产级 SLO 体系：Prometheus / Grafana / Loki 与 4 条告警都在本机单实例，无长期存储、无值班、无异地与容量基线；进程内诊断端点只作趋势参考。
4. 不把自动化 UI 走查当人工验收：闸 4 仍为条件关闭。
5. 不把本机单用户性能数字当生产容量：样本 8–20、串行请求、数据量为默认种子方案；并发仅覆盖单进程 ≤10 线程，无 P99、无多实例、无长稳。
6. 不把浏览器端到端当已通过：本轮 `Not Verified`（容器无外网、宿主完整链路未跑通），不以截图或局部步骤替代；解除需同时满足：可访问外网或预装 Playwright、获准写入隔离测试库、完整链路跑通并留日志。
7. 不把 A11–A13 说成「全部验收通过」：本轮验的是视觉三轴与五项专项，方式是真实浏览器 CDP、1440 宽、九页截图（`docs/testing/evidence/2026-11-08/redesign/acceptance/`）；axe 扫描已另行完成（axe-core 4.14.0 十页双主题违例 268 → 0），读屏（NVDA/VoiceOver）走查仍未做。

## 7. 新主 Agent 30 分钟接手验证

> 目标：不读全部历史，也能在 30 分钟内确认「环境可跑、测试真实、边界清楚」。
> 开始前：Docker Desktop 已启动；仓库在 `main` 且 `git status` 干净。**不要**在演示现场改密钥（页面和 `.env` 都别改），不强推、不改历史、不删数据。

| 分钟 | 动作 | 通过标准 |
| --- | --- | --- |
| 0–5 | 依次读 `AGENTS.md`、`docs/PROJECT_STATUS.md` §7 最近 5 条、`docs/ai/DECISIONS.md` 最近 5 条、本清单 | 能说出「已实现 / BLOCK / 未验证」各一项 |
| 5–10 | `git log --oneline -3`、`git rev-parse HEAD`、`git rev-parse origin/main` | 三者与 GitHub `main` 一致；工作区干净 |
| 10–15 | `Copy-Item .env.example .env`（若无 `.env`）；`docker compose up -d db backend`；等 `docker inspect --format '{{.State.Health.Status}}' goalroute-db` 为 `healthy`；`alembic current` | 输出 `0009_model_settings_audit (head)`；`Invoke-RestMethod http://127.0.0.1:8000/api/v1/ready` 返回 `{"status":"ok"}` |
| 15–20 | `docker compose exec -T backend python -m pytest -q`；`docker compose exec -T backend python -m pytest -q tests/api/test_openapi_contract.py tests/api/test_security_negative.py` | 全量 `224 passed`；契约 `2 passed` + 安全 `3 passed` |
| 20–25 | 对照 `docs/design/api-skeleton.md` §14 数路径：`(Invoke-RestMethod http://localhost:8000/openapi.json).paths.PSObject.Properties.Count` | 对外契约 `30`（排除 `demo` 2 条；直接数为 `32`）；新增/删除路由必须同步 §14 与契约测试 |
| 25–30 | 按 `docs/demo/end-to-end-demo.md` 跑到「生成方案 → 确认」段；前端 `docker compose --profile frontend run --rm frontend npm ci` + `npm test` + `npm run build` | 方案确认返回 `APPLIED`；单测 `25 files / 158 passed`；构建退出码 `0` |

接手后必须知道的边界：

- **BLOCK**：生产/共享环境（缺主机、域名、TLS、密钥管理），不得声称可部署。
- **真实 provider**：已接入 DeepSeek（#178，key 在本机 `.env` 或 `/settings/model` 的加密列，只回显末四位）；运行时 `effective=openai` / `fallback=false`；mock 兜底仍有测试覆盖，`planner-eval` 的 mock 数字只证明链路可复跑。
- **Not Verified**：人工 UI 点检、读屏（NVDA/VoiceOver）；浏览器端到端（解除前置条件见 §6 第 6 条）。
- 后端改代码后必须 `docker compose restart backend`（容器内 uvicorn 不热重载）。
- 备份/恢复只走 `scripts/backup.ps1` / `scripts/restore.ps1`（只写新建临时库，拒绝覆盖开发库）；发布回滚口径见 `docs/dev/release-and-rollback.md`，不适用于生产。
- 密钥只在本机 `.env` 或页面写入的加密列；提交前确认 `git status` 不含 `.env`。
