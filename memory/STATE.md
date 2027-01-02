# STATE（更新：2027-01-02）

一句话现状：仓库已完成轻量化清理（`83895a1`）并汇齐两份 2.0 深度调研（`docs/research/{15,16}-*.md`），已锁定共享接口契约 [`docs/design/20-GoalRoute2.0共享契约.md`](../docs/design/20-GoalRoute2.0共享契约.md)，正式进入 **Wave 1 后端 + 前端并行重构**（Obsidian Precision 深色默认 + 亮色切换、神经符号 CP-SAT/MUS、红蓝 Critic、白盒驾驶舱）。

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

1. 启动 **Wave 1 后端并行开发**（严格按 `docs/design/20-GoalRoute2.0共享契约.md` 实施 `backend/`）。
2. 启动 **Wave 1 前端并行开发**（严格按 `docs/design/20-GoalRoute2.0共享契约.md` 与 `16-*` 规范实施 `frontend/`）。
3. Wave 1 合入联调跑通后，启动 **Wave 2 并行开发**（个人微信 iLink + 模拟抽屉 + 现实感应遥测雷达 + SM-2 记忆闭环）。
