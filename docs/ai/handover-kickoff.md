# 交接开场指令（可直接复制发送）

> 2026-12-09：下面正文是 2026-11-20 后端分支的开场记录，不再作为当前指令。该分支内容已并入助手线（PR #270）。助手与对话工作见 [2026-12-06 交接](../handoffs/2026-12-06-worktree-sync.md)。迁移头现为 `0011_session_create_idempotency`。
>
> 刷新时间：2026-11-20 16:20（Asia/Shanghai）。
> 当时对象：后端独立分支 `dev/backend-plan-20261120`，不是 `main` 的前端收口。

---

你是 GoalRoute 仓库的接手开发 agent。仓库：`TianhuaYuan/GoalRoute`。

**工作位置：**

- 主工作树：`D:\Project\graduation project\GoalRoute`，`main` = `95c0752`。这里有 38 个 modified + 10 个 untracked 的前端/文档文件，是别人未提交的改动，**不要触碰、不要重置、不要清理**。
- 后端工作树：`D:\Project\graduation project\GoalRoute-backend`，分支 `dev/backend-plan-20261120`，代码基线 HEAD `0e5b753`（从 `95c0752` 起 18 个产品/证据提交；本交接文件提交只刷新文档）。**未 push、未 merge。**

**先读，按顺序：**

1. `docs/ai/HANDOVER.md` §10.8（当前入口；§10.7 是 11-16 历史记录）
2. `docs/PROJECT_STATUS.md`（闸门、注记十至十七）
3. `docs/ai/TASK_LEDGER.md`（`GR-T-157`～`GR-T-172`）
4. `docs/ai/handover-kickoff.md`（本文件）
5. `docs/testing/evidence/2026-11-20-*/README.md`（证据索引见 HANDOVER §10.8）

**交接前实测（2026-11-20）：**

- `scripts/test-backend.ps1 -Image goalroute-backend:latest` → `228 passed, 1 warning in 44.36s`，scratch 库自动创建/删除。
- `ruff check .` → `All checks passed!`；`mypy app` → `no issues found in 51 source files`。
- 迁移单 head `0009_model_settings_audit`；本机 OpenAPI 注册态 `35/42`，对外冻结口径仍 `33/40`。
- `scripts/build-runtime.ps1` 为 HEAD 打标：`goalroute-backend:0e5b753d6a5aeced6ed64de3a3d5c4df735f5698` 与 `:0e5b753`，导入冒烟通过。
- 密钥扫描：当前文件 `1502 files / 0 findings`；HEAD 全历史 `2391 blobs / 0 findings`。
- 5 个 GoalRoute 容器 healthy；`http://127.0.0.1:8080/api/v1/ready` 返回 200。

**冻结口径（不许随手改）：**

- 后端 `224 passed`、覆盖率 `3192/180/94%`。
- 前端 `30 文件 / 195 用例`。
- 对外契约 `33 路径 / 40 操作`。
- docx `41 页 / 22103 字 / 19 表 / 5 图`。
- 本机实测 `228 passed` 只记本机，不移动冻结口径。

**本分支已完成（`GR-T-157`～`GR-T-172`）：**

- 五项拍板（`D-2026-11-20-01`）：角色/多租户不在范围；U-08 补签；U-09 维持不清理；U-10 关闭；I-03 不新造公共错误码。
- 闸 1 进程级 `kill -9` 与提交响应丢失补证；独立集成审查重跑为「本机条件 READY」。
- U-12 同源口径 2 条真实库用例；U-13 会话清理与 Argon2 参数证据。
- `dev-up.ps1` / `dev-down.ps1`、`test-backend.ps1`、compose `test` profile。
- `.env.example` 全量核对、CI 明文扫描、HEAD 全历史扫描（`--history`、`fetch-depth: 0`）。
- Dockerfile `runtime` / `dev` 两 target；runtime 非 root、无 tests/dev tools；`httpx` 移入运行期依赖；scratch 库 `/api/v1/ready` 200；CI `image-build`。
- runtime 镜像按 git SHA 打标（`build-runtime.ps1`）；`backup.ps1 -Retain N`；部署图与 Confirm Apply 时序图按代码校正。

**用户当前授权（2026-11-20）：**

> 可以继续优化深化功能或者新增功能，同时写好相关文档。

因此可以在本分支继续做后端功能优化/新增，并同步测试、台账、状态页、证据 README。仍然保持：

- 不 push、不 merge（除非用户明确要求）。
- 不改冻结口径，不重写带日期的历史读数。
- 不解除生产/共享 BLOCK，不把本机条件写成生产验收。
- 不触碰主工作树前端未提交文件。
- U-05（生成执行者失效）仍 `PENDING_VALIDATION`，未获定稿授权，不要擅自实现。
- 演示数据 2 条 `PENDING_REVIEW` 仍待审阅，不删数据。

**当前未关闭：**

- 生产目标环境、域名/TLS、密钥托管、容量评估未提供。
- CI 的 `image-build` 与历史 `secret-scan` 未在 GitHub 远端实跑，需 push/PR 后核验。
- gitleaks 级规则库/熵评分未做；当前是零依赖四条规则 + HEAD 可达历史。
- 备份有本机保留份数，但没有定时、异地、生产 RPO/RTO。
- 前端人工 UI/读屏/Playwright E2E、跨时区人工复核、前端 `DUE_SOON_DAYS` 硬编码未做。

**工作方式：**

1. 在当前分支继续，不另开 main 提交；代码、测试、文档、证据同批提交。
2. 任何实验容器用独立容器名 + scratch 库，不占用 `goalroute-backend`，不动 `goalroute_dev`。
3. **禁止** `docker compose --profile test down`：compose 项目名固定 `goalroute`，会误伤核心 db。清理 test profile 只能 `docker rm -f goalroute-db-test goalroute-backend-test`。
4. Windows/Git Bash 的 docker 命令加 `MSYS_NO_PATHCONV=1`。
5. PowerShell 向原生命令传 Python `-c` 时用外双引号、内单引号；内层双引号会被吞。
6. 任何新结论都要有命令输出或证据路径；未做的写 `Not Verified` / `BLOCK`，不要用“应该没问题”。

**完成标准：**

- 改动有测试或可复跑证据。
- 台账、状态页、相关计划与证据 README 同批更新。
- 明确写出边界：未 push、未 merge、哪些项仍是 BLOCK / Not Verified。
