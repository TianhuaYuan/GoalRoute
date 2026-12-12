# ADR-0013：以 Agentic Engineering OS 替代拟人化角色扮演多 Agent 协作

- **状态**：Accepted（取代 [ADR-0012](0012-多Agent并行协作旧规.md)）
- **日期**：2026-12-12
- **决策者**：项目负责人（用户）确认执行

## 背景

ADR-0012 及早期 `docs/ai/` 采用“虚拟公司角色扮演”（程序总负责人、产品文档、架构师、前端、后端、测试、文档总编）加中心化文档台账（`TASK_LEDGER.md`、`DECISIONS.md`、`HANDOVER.md`、`PROJECT_STATUS.md`）管理协作。经仓库实测（`HEAD e98f080`），该模式暴露四类结构性缺陷：

1. **上下文膨胀（Context Rot）**：仅 `docs/ai/` 就达 23 文件 / 616 KB（是后端源码 `backend/app` 358 KB 的 1.72 倍），启动即消耗大量上下文窗口。
2. **中心化写锁冲突**：2026-12-06 跨分支集成时，6 个冲突文件中有 5 个是中心化治理文档，而非业务代码。
3. **事实源漂移**：静态文档中硬编码的迁移号（`0009`）与测试数（`224`/`228`）在数十处过期，与实际代码（`0011`、~319 后端用例）严重脱节。
4. **物理与平台摩擦**：`docker-compose.yml` 硬编码 14 处固定 `container_name` 阻塞并行 worktree；运维脚本清一色为 Windows `.ps1`，缺少 macOS/Linux 统一入口。

## 决定

废除拟人化岗位角色扮演，升级为 4 层 **Agentic Engineering OS**：

1. **分层上下文内核与全平台 SOP 自动加载（Layer 0）**：根 `AGENTS.md`（含 Pre-Flight 与 Hard Stop Gate，≤ 100 行）+ 局部 `backend/AGENTS.md` / `frontend/AGENTS.md`（各 ≤ 60 行）+ `CLAUDE.md` / `.cursor/rules/00-goalroute-sop.mdc` / `.github/copilot-instructions.md` 全平台指针；严禁工程文档硬编码动态数字，实时快照统一由 `scripts/repo_facts.py` 计算。
2. **四模式执行路由与一键红队打包（Layer 1）**：取消岗位拆分，按耦合度与风险选择 `Mode 0（直出补丁）`、`Mode 1（只读侦察 → 单线写入）`、`Mode 2（契约锁定 + 正交 Worktree）` 与 `Mode 3（干净上下文跨模型对抗式验收）`（详见 [`01-协作SOP与执行模式.md`](../ai/01-协作SOP与执行模式.md) 与 [`02-红队审查剧本.md`](../ai/02-红队审查剧本.md)，配套 `make review-pack`）。
3. **零冲突临时执行态（Layer 2）**：废弃全局追加式台账与流水账；分支计划通过 `make new-task SLUG=<slug>` 独占 `docs/active/<slug>.md` 并在 PR 合入时删除；暂停交接统一使用 7 字段 `docs/active/HANDOFF.json`。
4. **9 项机械强制门禁、本地 Hook 与文档统一治理（Layer 3）**：落地 `scripts/harness_check.py`（9 项门禁）、`scripts/check_commit_msg.py`、`.githooks/`（`make hooks` 启用）与 `.editorconfig`/`.gitattributes`，并接入 `.github/workflows/ci.yml`（同时校验 Push 提交与 Squash PR 标题）；全仓 `docs/` 收口为 10 大分区并统一整齐中文编号命名，锁定 `docs/thesis/PROTECTED_MANIFEST.txt`（183 个受论文引用证据文件）；历史冗余资产在打标签 `archive/pre-harness-2026-12` 后清理。
5. **物理运行时隔离**：参数化 `docker-compose.yml` 容器名（`${COMPOSE_PROJECT_NAME:-goalroute}-*`）与宿主机端口，保持默认单工作树 100% 向后兼容的同时支持多 worktree 并行；新增根 `Makefile` 统一 macOS/Linux 命令入口，原 11 份 `.ps1` 归类至 `scripts/windows/`。

## 后果

- **正面**：治理文档体积下降约 96%，`docs/` 总体积从 58.91 MB 降至 ~11 MB，并行分支治理文档冲突降至 0%，全平台 Agent SOP、提交格式、死链与论文引用链全部由本地 Hook 与 CI 机械守护。
- **约束**：所有改动必须遵守 [`01-开发与提交规范.md`](../dev/01-开发与提交规范.md) 并通过 `make check`；新增长期决策统一以 `docs/decisions/NNNN-中文主题.md` 形式沉淀。
