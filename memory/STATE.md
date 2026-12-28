# STATE（最后更新 2026-12-28 16:40）

一句话全景：项目记忆体系已通过 PR #272 合入 `main`（`152e1ca`），跨周容量测试失败（`P-工程-04`）已修复；当前待完成 `/v2` 真实 OpenAI 兼容模型联调与高风险链路 Mode 3 红队审查。

## 入口

- 现行计划：[`../plans/2026-12_现行看板.md`](../plans/2026-12_现行看板.md)
- 现行裁决：[`PITFALLS.md`](PITFALLS.md) 顶部「现行裁决」
- 实时仓库事实：`python3 -B scripts/repo_facts.py`（动态测试数、路由数与迁移头严禁手抄进治理文档）
- 战略背景与冻结区：[`../docs/01-项目现状.md`](../docs/01-项目现状.md)

## 身份与分工

- 项目负责人：方向拍板、推送/合并/部署/解除公网 `BLOCK` 授权、前端视觉与交互终验。
- 主协调 Agent：任务拆解、验收门禁、收口更新 `memory/` 与 `plans/` 看板。
- 外部执行 Agent：仅修改派单授权的文件边界，不直接改 `STATE.md` 与现行看板。

## 当前口径

- 协作治理采用 Agentic Engineering OS 四模式执行路由，已废除拟人化角色扮演（`D13`）。
- 记忆五件套与唯一现行看板分层落地，与 `docs/active/` 分支临时态互补共存（`D16`）。
- 用户归属强隔离（越权一律 `404`）与 Proposal 先审后写为不可逾越红线（`D02`、`D04`、`D06`）。
- 前端 v2 走 Feature-First + 4 皮肤空间星图 + TanStack Query + API-Only（`D14`）。
- 开源模块直接复制并保留出处与许可证头，接入写路径前须经 Mode 3 审查（`D15`、`P-治理-03`）。
- 生产 / 共享 / 公网环境保持 **BLOCK**，未经书面授权不得部署（`D10`、`D11`）。
- 任务编号统一用 `Txx`，避开分期名 `P0–P3` 与坑编号 `P-<类>-<号>`（`P-治理-04`）。

## 环境快照

- 基线分支与提交：基线 `main`（`152e1ca`），实时分支与 HEAD 以 `scripts/repo_facts.py` 为准。
- 数据库迁移：单头 `0011_session_create_idempotency`（复核以 `scripts/repo_facts.py` 为准）。
- 冻结学术资产：受保护论文证据 `183` 项（[`../docs/thesis/PROTECTED_MANIFEST.txt`](../docs/thesis/PROTECTED_MANIFEST.txt)）。
- 实测边界：PR #272 CI 已实证 `harness-check` / `secret-scan` / `frontend` / `image-build` 全绿；本机未启动 Docker，`make up` 与本地 PG 集成测试为 `Not Verified`（由 CI PostgreSQL 16 实跑验证）；本机 Git 未启用 `.githooks`（`P-工程-02`）。
- 线上与部署：生产 / 共享环境 **BLOCK**；最小 GitHub Actions CI 仅测试、构建、门禁与密钥扫描（`D13`）。

## 紧接下一步

1. 在真实 OpenAI 兼容模型下联调 `/v2` 助手与确认链路，并执行 Mode 3 红队审查（`T01`）。
2. 评估并挂载 `agui` 生成式卡片（`PlanCard` / `GenerativeCards` / `sseParser` / `approvalResume`）（`T02`）。
3. 同步前后端依赖、启用 `make hooks` 并补跑全量容器测试与浏览器验收（`T03`）。
