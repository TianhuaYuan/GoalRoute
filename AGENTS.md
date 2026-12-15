# GoalRoute — Agent 上下文内核与强制 SOP

> 本文件是所有 AI 编程助手（Antigravity / Codex / Claude Code / Cursor / Copilot）的**唯一最高约束入口**（受 CI 硬限 ≤ 100 行）。**严禁硬编码易过期数字**，实时状态运行 `python3 scripts/repo_facts.py`。

## 0. 强制执行协议（每个 Agent 必须 100% 遵守）

- **开工前（Pre-Flight，动任何文件前必做）**：
  1. 运行 `python3 scripts/repo_facts.py` 核对分支、HEAD、迁移头与脏文件状态。
  2. 按 [`docs/ai/01-协作SOP与执行模式.md`](docs/ai/01-协作SOP与执行模式.md) 声明模式（`Mode 0 / 1 / 2 / 3`）与修改边界；`Mode 1/2` 须先用 `make new-task SLUG=<slug>` 创建分支独占计划。
  3. 改动 `backend/` 或 `frontend/` 前，必须先阅读对应子目录的 `AGENTS.md`。
- **完工前（Hard Stop Gate，未通过禁止宣告完成）**：
  1. 必须运行 `make clean && make check`（清理无关临时残留 + 9 项机械门禁 + 密钥扫描）及受影响模块的真实测试；未跑项一律标 `Not Verified`，严禁口头宣称通过。
  2. 提交说明严格遵循 `<type>(<scope>): <中文摘要>`（由 `.githooks/commit-msg` 与 CI 强制拦截）；合入 `main` 前必须清理 `docs/active/` 下的临时计划或 `HANDOFF.json`。
  3. 保留文件必须规范命名：`docs/` 统一采用编号或日期中文命名（如 `NN-中文主题.md` / `YYYY-MM-DD-中文主题.md`），源码按 Feature-First 语义英文命名，严禁留存临时草稿、散乱命名、`dist/` 或无关缓存。
  4. 触碰鉴权隔离、Confirm Apply、数据库迁移、规划引擎等高风险改动时，必须通过 `make review-pack` 打包并执行一次 `Mode 3` 干净上下文红队审查。

## 1. 不可逾越的 5 条红线

1. **用户归属强隔离**：所有用户数据查询与写接口必须校验当前会话归属权，越权一律 `404`。
2. **Proposal 先审后写**：产品智能体仅只读状态并产出待审方案；未确认/校验失败/工具失败时严禁改业务表；确认后经后端重校验、幂等锁与单事务落库并回读核对。
3. **技术栈锁定**：后端 Python 3.12 / FastAPI / Pydantic v2 / SQLAlchemy 2 / Alembic / PostgreSQL 16（禁 `SQLModel`）；前端 React 19 / TS / Vite 7 / Tailwind 4 / Radix / FullCalendar 7 / ECharts 6（禁 `antd` / `@ant-design/*` / Umi）。
4. **安全与环境底线**：严禁提交密钥、`.env`、宿主机绝对路径或脏数据；生产与共享部署保持 `BLOCK`。
5. **学术资产保护**：`docs/thesis/`、`docs/demo/` 及 `docs/thesis/PROTECTED_MANIFEST.txt` 所列 183 个证据文件受 CI 锁定，严禁误删或破坏引用。

## 2. 常用命令（macOS / Linux / CI）

```bash
make hooks                          # 首次克隆启用 .githooks（pre-commit + commit-msg）
make clean && make check             # 清理无关残留 + 运行 9 项机械门禁 + 密钥扫描
make new-task SLUG=<NN-中文主题>      # 生成 docs/active/<NN-中文主题>.md 分支独占任务单
make review-pack                    # 生成 Mode 3 干净上下文跨模型红队审查包
make up / make lint-be / make test-be / make test-fe / make build-fe
```

> Windows 演示机等效脚本收纳在 `scripts/windows/*.ps1`。

## 3. 按需阅读路由（Just-in-Time）

| 任务场景 | 必读文档 |
| --- | --- |
| 改动后端代码 / API / 迁移 | [`backend/AGENTS.md`](backend/AGENTS.md)、[`docs/design/14-接口契约总表.md`](docs/design/14-接口契约总表.md)、[`docs/design/02-数据模型设计.md`](docs/design/02-数据模型设计.md) |
| 改动前端页面 / 样式 / 状态 | [`frontend/AGENTS.md`](frontend/AGENTS.md)、[`PRODUCT.md`](PRODUCT.md)、[`docs/design/05-视觉方向与设计令牌.md`](docs/design/05-视觉方向与设计令牌.md) |
| 改动规划引擎 / Proposal / 确认流 | [`docs/design/01-方案与应用冻结契约.md`](docs/design/01-方案与应用冻结契约.md)、[`docs/design/03-智能体运行时设计.md`](docs/design/03-智能体运行时设计.md) |
| 多 Agent 协作 / 红队审查 / 交接 | [`docs/ai/01-协作SOP与执行模式.md`](docs/ai/01-协作SOP与执行模式.md)、[`docs/ai/02-红队审查剧本.md`](docs/ai/02-红队审查剧本.md)、[`docs/active/README.md`](docs/active/README.md) |
| 分支、提交、Hook 与编码规范 | [`docs/dev/01-开发与提交规范.md`](docs/dev/01-开发与提交规范.md) |
| 现状、架构、需求与决策（ADR） | [`docs/01-项目现状.md`](docs/01-项目现状.md)、[`docs/03-系统架构.md`](docs/03-系统架构.md)、[`docs/02-需求基线.md`](docs/02-需求基线.md)、[`docs/decisions/`](docs/decisions/) |
