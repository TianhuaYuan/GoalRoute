# STATE（更新：2027-01-02）

一句话现状：`T01`（真实模型联调 + 安全加固，PR #275）与毕设官方资料（开题 v3 / 12-7 导师检查 / 形成性评价表 v2）已合入 `main`（`1d1ffb8`）；本轮在 `chore/pre-refactor-cleanup` 完成了**单前端扶正、去空壳、删陈旧文档与流程极简减负**（`ADR-0018`），同时首批 2.0 前沿调研报告 [`docs/research/15-PersonalAgent与前沿前端重构调研.md`](../docs/research/15-PersonalAgent与前沿前端重构调研.md) 已落盘，准备进入 2.0 前后端并行重构。

## 关键入口

- 现行路线图：[`../plans/ROADMAP.md`](../plans/ROADMAP.md)
- 现行决策与避坑：[`DECISIONS.md`](DECISIONS.md) · [`PITFALLS.md`](PITFALLS.md) · [`EXPERIMENTS.md`](EXPERIMENTS.md)
- 毕设官方基线：[`../docs/thesis/proposal/README.md`](../docs/thesis/proposal/README.md)（**2027-01-17 完整系统交付**｜**2027-02-26 论文初稿**｜导师重点：智能体控制层 + 多目标整合）
- 实时统计：`python3 -B scripts/repo_facts.py`

## 本机环境实况

- 分支基线：`main` 已对齐 `origin/main`（`1d1ffb8`），当前清理分支 `chore/pre-refactor-cleanup` 待负责人确认提交/合并。
- 数据库迁移：单头 `0011_session_create_idempotency`。
- 本机运行：macOS 已就绪 Node 22 + OrbStack Docker `29.10.2`；本地 `db`（`:5432`）+ `backend`（`:8000`）+ `frontend-app`（`:8080`）可正常启动，支持本机完整 `make lint-be` / `make test-be` / `npm test` / `build`。
- 冻结学术区：[`../docs/thesis/PROTECTED_MANIFEST.txt`](../docs/thesis/PROTECTED_MANIFEST.txt) 锁定 183 项历史论文证据，只读不删。

## 最近进展

- **2027-01-02 仓库大扫除与轻量化减负（`chore/pre-refactor-cleanup`）**：
  - 删除旧版 v1 前端（84 文件）与零引用工具（5 文件），唯一工作台扶正至 `/` 并去掉 `V2` 过渡命名，迁移登录页与模型热更新面板；删除后端空壳 `backend/app/modules/`。
  - 删除 60+ 份陈旧/过重文档、空壳目录与官僚检查脚本；精简 CI、`pre-commit`（仅密钥扫描）、`Makefile`、`AGENTS.md`、`memory/` 与 `plans/ROADMAP.md`。
- **2027-01-02 `T01` 合入 `main`（PR #275 `d8f1179`）**：跑通真实 DeepSeek `deepseek-flash` `/v2` 全链路与 WS 安全/幂等加固（`CH-001`）。

## 下一步

1. 负责人确认后提交并合入 `chore/pre-refactor-cleanup` 至 `main`。
2. 汇总 `docs/research/15-PersonalAgent与前沿前端重构调研.md` 与第二份调研，拍板 GoalRoute 2.0 架构、演示亮点与共享契约。
3. 主协调分别输出**后端（Personal Agent / CP-SAT 求解 / 白盒控制流 / 微信与 MCP 追踪）**与**前端（前沿炫酷工作台与白盒可视化）**并行开发提示词，快速冲刺交付。
