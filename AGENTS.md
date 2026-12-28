# GoalRoute — Agent 上下文内核与强制 SOP

> 本文件是所有 AI 编程助手（Antigravity / Codex / Claude Code / Cursor / Copilot / Gemini）的**唯一最高约束入口**（受 CI 硬限 ≤ 100 行）。**严禁硬编码易过期数字**，实时状态运行 `python3 -B scripts/repo_facts.py`。

## 0. 启动与收口强制协议（每个 Agent 必须 100% 遵守）

- **新会话启动（Pre-Flight，动任何文件前必做）**：
  1. 必读三份入口：[`memory/STATE.md`](memory/STATE.md)、[`plans/2026-12_现行看板.md`](plans/2026-12_现行看板.md)、[`memory/PITFALLS.md`](memory/PITFALLS.md) 顶部「现行裁决」。
  2. 运行 `python3 -B scripts/repo_facts.py` 与 `python3 -B scripts/memory_check.py`；记忆与仓库实际不符时以实际为准先修记忆，复述理解后再开工。
  3. 按 [`docs/ai/01-协作SOP与执行模式.md`](docs/ai/01-协作SOP与执行模式.md) 声明模式（`Mode 0 / 1 / 2 / 3`）与修改边界；`Mode 1/2` 须用 `make new-task SLUG=<slug>` 建分支独占计划（合入前删除）。
  4. 改动 `backend/` 或 `frontend/` 前，先阅读对应子目录的 `AGENTS.md`。
- **收口门禁（Hard Stop Gate，未通过禁止宣告完成）**：
  1. 若有进度/决策/坑/实验/里程碑变化，按第 2 节收口更新 `memory/` 与 `plans/`（无新进展不改文件、不打扰），写完交接后立即体检停手。
  2. 必须运行 `make clean && make check`（含 9 项机械门禁 + 记忆体检 + 密钥扫描）及受影响模块测试；未跑项一律标 `Not Verified`，严禁口头宣称通过。
  3. 提交说明严格遵循 `<type>(<scope>): <中文摘要>`（由 `.githooks/commit-msg` 与 CI 拦截）；合入 `main` 前清空 `docs/active/` 临时计划或 `HANDOFF.json`。
  4. 命名纪律：`docs/` 用编号/日期中文命名，`plans/` 用 `YYYY-MM_主题` 或 `YYYY-MM-DD_中文主题`，源码按 Feature-First 语义英文命名，严禁留存临时草稿、`dist/` 或无关缓存。
  5. 触碰鉴权隔离、Confirm Apply、数据库迁移、规划引擎或写路径接入等高风险改动时，必须 `make review-pack` 并执行 `Mode 3` 干净上下文红队审查。

## 1. 不可逾越红线、冻结区与覆盖边界

1. **用户归属强隔离**：所有用户数据查询与写接口必须校验当前会话归属权，越权一律 `404`。
2. **Proposal 先审后写**：智能体仅只读状态并产出待审方案；未确认/校验失败/工具失败时严禁改业务表；确认后经后端重校验、幂等锁与单事务落库并回读核对。
3. **技术栈锁定**：后端 Python 3.12 / FastAPI / Pydantic v2 / SQLAlchemy 2 / Alembic / PostgreSQL 16（禁 `SQLModel`）；前端 React 19 / TS / Vite 7 / Tailwind 4 / Radix / FullCalendar 7 / ECharts 6（禁 `antd` / `@ant-design/*` / Umi）。
4. **安全与环境底线**：严禁提交密钥、`.env`、真数据、宿主机绝对路径或脏数据；生产/共享部署保持 `BLOCK`；提交、推送、合并、部署与解除 `BLOCK` 须项目负责人明确同意。
5. **只读冻结区**：`docs/thesis/`、`docs/demo/`、`docs/testing/evidence/`（`PROTECTED_MANIFEST.txt` 所列 183 项受 CI 锁定）与 Git 标签 `archive/pre-harness-2026-12` 只读冻结，严禁误删或破坏引用。
6. **覆盖边界声明**：云端对话、即时通信群聊、本地 `.env` 与被忽略的 `.workbuddy/` 不在仓库记忆自动覆盖范围内，须由负责人或主协调 Agent 在里程碑收口时人工摘要入账。

## 2. 记忆唯一出处与维护（五条硬准则）

| 内容 | 唯一出处 | 触发动作 |
| --- | --- | --- |
| 当前状态、环境、下一步 | [`memory/STATE.md`](memory/STATE.md) | 进度/环境变化时原地覆盖（≤ 120 行） |
| 拍板决策 | [`memory/DECISIONS.md`](memory/DECISIONS.md) | 拍板时追加（`Dxx` 递增，推翻须回标 `Superseded`） |
| 坑与现行裁决 | [`memory/PITFALLS.md`](memory/PITFALLS.md) | 踩坑时追加（`P-<类>-<号>`），同轮更新顶部裁决页 |
| 实验与通道探针 | [`memory/EXPERIMENTS.md`](memory/EXPERIMENTS.md) | 实验完追加一行（`EXP-xxx`/`CH-xxx`，指标必带分母） |
| 跨会话里程碑交接 | [`memory/HANDOFF_LOG.md`](memory/HANDOFF_LOG.md) | 里程碑结束顶部追加（留近 10 条，溢出归 `memory/archive/`） |
| 现行计划看板 | [`plans/2026-12_现行看板.md`](plans/2026-12_现行看板.md) | 排期/插队/完成时更新（冲刺 WIP ≤ 2，`Txx` 编号） |

> 硬准则：同一事实只写一处；口径变更同轮全仓同步（冲突顺序：**现行裁决页 > 现行看板 > 台账正文 > 历史归档**）；只记可复现事实；主协调收口记忆、外部执行 Agent 不直接改 `STATE.md` 与看板；收口即体检。

## 3. 常用命令（macOS / Linux / CI；Windows 等效脚本在 `scripts/windows/*.ps1`）

```bash
make hooks                          # 首次克隆启用 .githooks（pre-commit + commit-msg）
make clean && make check            # 清理残留 + 9 项机械门禁 + 记忆体检 + 密钥扫描
make memory-check / make facts      # 只读记忆体检 / 实时仓库事实
make new-task SLUG=<NN-中文主题>      # 生成 docs/active/<NN-中文主题>.md 分支独占任务单
make review-pack                    # 生成 Mode 3 干净上下文跨模型红队审查包
make up / make lint-be / make test-be / make test-fe / make build-fe
```

## 4. 资产地图与按需阅读路由（五层分离）

| 层级 / 场景 | 必读入口 |
| --- | --- |
| 规则层（别名指针） | `CLAUDE.md`、`GEMINI.md`、`.cursor/rules/00-goalroute-sop.mdc`、`.github/copilot-instructions.md` |
| 记忆层 / 计划层 | `memory/`（五件套 + `archive/`）、[`plans/README.md`](plans/README.md)（看板、交付物与三类历史归档） |
| 后端 / API / 迁移 | [`backend/AGENTS.md`](backend/AGENTS.md)、[`docs/design/14-接口契约总表.md`](docs/design/14-接口契约总表.md)、[`docs/design/02-数据模型设计.md`](docs/design/02-数据模型设计.md) |
| 前端 / 样式 / 状态 | [`frontend/AGENTS.md`](frontend/AGENTS.md)、[`PRODUCT.md`](PRODUCT.md)、[`docs/design/05-视觉方向与设计令牌.md`](docs/design/05-视觉方向与设计令牌.md) |
| 规划引擎 / Proposal | [`docs/design/01-方案与应用冻结契约.md`](docs/design/01-方案与应用冻结契约.md)、[`docs/design/03-智能体运行时设计.md`](docs/design/03-智能体运行时设计.md) |
| 协作 / 审查 / 规范 | [`docs/ai/01-协作SOP与执行模式.md`](docs/ai/01-协作SOP与执行模式.md)、[`docs/ai/02-红队审查剧本.md`](docs/ai/02-红队审查剧本.md)、[`docs/dev/01-开发与提交规范.md`](docs/dev/01-开发与提交规范.md)、[`docs/active/README.md`](docs/active/README.md) |
| 现状 / 架构 / ADR / 冻结区 | [`docs/01-项目现状.md`](docs/01-项目现状.md)、[`docs/02-需求基线.md`](docs/02-需求基线.md)、[`docs/03-系统架构.md`](docs/03-系统架构.md)、[`docs/decisions/`](docs/decisions/)、[`docs/thesis/README.md`](docs/thesis/README.md) |
