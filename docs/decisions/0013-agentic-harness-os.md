# ADR-0013：以 Agentic Engineering OS 替代拟人化角色扮演多 Agent 协作

- **状态**：Accepted（取代 [ADR-0012](0012-multi-agent-collaboration.md)）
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

1. **分层上下文内核（Layer 0）**：根 `AGENTS.md`（≤ 80 行）+ 局部 `backend/AGENTS.md` / `frontend/AGENTS.md`（各 ≤ 50 行）+ `CLAUDE.md` 跨工具指针；严禁工程文档硬编码动态数字，实时快照统一由 `scripts/repo_facts.py` 计算。
2. **四模式执行路由（Layer 1）**：取消岗位拆分，按耦合度与风险选择 `Mode 0（直出补丁）`、`Mode 1（只读侦察 → 单线写入）`、`Mode 2（契约锁定 + 正交 Worktree）` 与 `Mode 3（干净上下文跨模型对抗式验收）`（详见 [`../ai/WORKFLOW.md`](../ai/WORKFLOW.md)）。
3. **零冲突临时执行态（Layer 2）**：废弃全局追加式台账与流水账；分支计划独占 `docs/active/<task-slug>.md` 并在 PR 合入时删除；暂停交接统一使用 7 字段 `docs/active/HANDOFF.json`。
4. **机械强制与垃圾回收（Layer 3）**：落地 `scripts/harness_check.py` 接入 CI，强制检查文档行数预算、零死链、禁库、单 Alembic head、宿主机路径防泄露、临时态卫生以及 `docs/thesis/PROTECTED_MANIFEST.txt`（183 个受论文引用证据文件）；历史冗余资产在打标签 `archive/pre-harness-2026-12` 后清理。
5. **物理运行时隔离**：参数化 `docker-compose.yml` 容器名（`${COMPOSE_PROJECT_NAME:-goalroute}-*`）与宿主机端口，保持默认单工作树 100% 向后兼容的同时支持多 worktree 并行；新增根 `Makefile` 统一 macOS/Linux 命令入口，原 `.ps1` 归类至 `scripts/windows/`。

## 后果

- **正面**：治理文档体积下降约 98%，并行分支治理文档冲突降至 0%，文档与代码漂移由 CI 机械拦截，学术论文引用链得到清单级强保护。
- **约束**：新增或修改工程文档时必须通过 `python3 scripts/harness_check.py`；任何长期决策统一以 `docs/decisions/NNNN-*.md` 形式记录。
