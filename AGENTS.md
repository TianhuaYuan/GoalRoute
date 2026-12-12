# GoalRoute — Agent 上下文内核

> 本文件是所有 AI 编程助手（Antigravity / Codex / Claude Code / Cursor）的唯一根入口，严格控制在 80 行内。**禁止在本文硬编码易过期数字**，实时状态运行 `python3 scripts/repo_facts.py`。

## 1. 不可逾越的 5 条红线

1. **用户归属强隔离**：所有涉及用户数据的接口与查询必须校验当前会话用户归属权，越权一律返回 `404`（不泄露存在性）。
2. **Proposal 先审后写**：产品智能体只能只读查询状态并生成结构化待审方案；未确认、校验失败或工具失败时**严禁修改业务表**；确认后须经后端重校验、幂等锁与单事务原子落库并回读核对。
3. **技术栈与反模式锁定**：后端固定 Python 3.12 / FastAPI / Pydantic v2 / SQLAlchemy 2 / Alembic / PostgreSQL 16（禁 `SQLModel`）；前端固定 React 19 / TS / Vite 7 / Tailwind 4 / Radix / FullCalendar 7 / ECharts 6（禁 `antd` / `@ant-design/*` / Umi）。
4. **验证诚实与安全底线**：仅汇报实际执行过的命令与结果，未执行项一律标 `Not Verified`；禁止提交密钥、`.env`、宿主机绝对路径或测试脏数据；生产与共享环境部署保持 `BLOCK`（需用户书面解除）。
5. **学术资产只读隔离**：`docs/thesis/`、`docs/demo/` 及 `docs/thesis/PROTECTED_MANIFEST.txt` 列出的受保护证据属毕业论文冻结资产，日常工程改动不得误删或破坏其引用。

## 2. 常用命令（macOS / Linux / CI）

```bash
make hooks                          # 首次克隆启用 .githooks（pre-commit + commit-msg）
python3 scripts/repo_facts.py       # 查看实时迁移头、测试与路由快照
python3 scripts/harness_check.py    # 运行 7 项机械治理与文档卫生门禁
python3 scripts/scan_secrets.py     # 明文密钥扫描
make up / make test-be / make test-fe / make lint-be   # Docker 容器化启停与验证
```

> Windows 环境等效脚本收纳在 `scripts/windows/*.ps1`。

## 3. 按需阅读路由（Just-in-Time）

| 任务场景 | 必读文件 |
| --- | --- |
| 改动后端代码 / API / 迁移 | [`backend/AGENTS.md`](backend/AGENTS.md)、[`docs/design/api-skeleton.md`](docs/design/api-skeleton.md)、[`docs/design/02-data-model.md`](docs/design/02-data-model.md) |
| 改动前端页面 / 样式 / 状态 | [`frontend/AGENTS.md`](frontend/AGENTS.md)、[`PRODUCT.md`](PRODUCT.md)、[`docs/design/05-visual-direction-and-tokens.md`](docs/design/05-visual-direction-and-tokens.md) |
| 改动规划引擎 / Proposal / 确认流 | [`docs/design/01-proposal-and-apply-contract.md`](docs/design/01-proposal-and-apply-contract.md)、[`docs/design/03-agent-runtime.md`](docs/design/03-agent-runtime.md) |
| 多 Agent / 跨模型协作与交接 | [`docs/ai/WORKFLOW.md`](docs/ai/WORKFLOW.md)、[`docs/active/README.md`](docs/active/README.md) |
| 分支、提交、Hook 与编码规范 | [`docs/dev/contributing.md`](docs/dev/contributing.md)（Conventional Commits + 中文摘要） |
| 了解当前阶段与阻塞项 | [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md)、[`docs/architecture.md`](docs/architecture.md)、[`docs/requirements.md`](docs/requirements.md) |
| 架构历史决策（ADR） | [`docs/decisions/`](docs/decisions/)（新增决策一律写 `NNNN-*.md`） |

## 4. 协作原则速览（详规范见 `docs/ai/WORKFLOW.md`）

- **废除虚拟岗位扮演**：不按 PM/架构/前后端/QA 拆分串联交接；按耦合度选择 **Mode 0（直出补丁）/ Mode 1（只读侦察 → 单线写入）/ Mode 2（契约锁定 + 正交 Worktree）/ Mode 3（干净上下文对抗式验收）**。
- **零冲突临时态**：复杂任务计划写入分支独占的 `docs/active/<task-slug>.md`，PR 合入 `main` 时**随 PR 删除**；暂停跨会话交接仅写单一 `docs/active/HANDOFF.json`，接手完成后删除。
- **不维护手工流水账**：Git 提交历史是唯一执行记录，禁止新增全局追加式台账或日记。
