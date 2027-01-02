# STATE（最后更新 2027-01-02 14:00）

一句话全景：`T01`（`/v2` 真实模型联调与确认流 Mode 3 红队审查）已随 PR #275（`d8f1179`）合入 `main`，且已将开题报告 v3、12/7 导师检查记录与系形成性评价表同步入仓（`docs/thesis/proposal/`）；距 **2027-01-17 完整系统交付红线**仅 15 天，下一步聚焦稳态收尾（`T02` 评估、`:8080` 真机走查与 `T03`）。

## 入口

- 现行计划：[`../plans/2026-12_现行看板.md`](../plans/2026-12_现行看板.md)
- 现行裁决：[`PITFALLS.md`](PITFALLS.md) 顶部「现行裁决」
- 实时仓库事实：`python3 -B scripts/repo_facts.py`（动态测试数、路由数与迁移头严禁手抄进治理文档）
- 战略背景与冻结区：[`../docs/01-项目现状.md`](../docs/01-项目现状.md)
- 毕设官方范围与导师要求：[`../docs/thesis/proposal/README.md`](../docs/thesis/proposal/README.md)（开题 v3、12/7 导师检查、1/17 系交付红线）

## 身份与分工

- 项目负责人：方向拍板、推送/合并/部署/解除公网 `BLOCK` 授权、前端视觉与交互终验。
- 主协调 Agent：任务拆解、验收门禁、收口更新 `memory/` 与 `plans/` 看板。
- 外部执行 Agent：仅修改派单授权的文件边界，不直接改 `STATE.md` 与现行看板。

## 当前口径

- 协作治理采用 Agentic Engineering OS 四模式执行路由，已废除拟人化角色扮演（`D13`）。
- 记忆五件套与唯一现行看板分层落地，与 `docs/active/` 分支临时态互补共存（`D16`）。
- 用户归属强隔离（越权一律 `404`）与 Proposal 先审后写为不可逾越红线（`D02`、`D04`、`D06`）。
- 前端全站遵循 `porter-frontend-aesthetics` 单一高可读色板（默认浅色 + 暗色达标）、Feature-First、TanStack Query、API-Only 与零命中门禁（`D17`，部分取代 `D14`）。
- 开源模块直接复制并保留出处与许可证头，接入写路径前须经 Mode 3 审查（`D15`、`P-治理-03`）。
- 生产 / 共享 / 公网环境保持 **BLOCK**，未经书面授权不得部署（`D10`、`D11`）。
- 任务编号统一用 `Txx`，避开分期名 `P0–P3` 与坑编号 `P-<类>-<号>`（`P-治理-04`）。
- 毕设验收以开题 v3、12/7 导师要求（智能体控制层 + 多目标整合）与 2027-01-17 完整系统红线为准（`P-治理-05`）。

## 环境快照

- 基线分支与提交：基线 `main`（`d8f1179`），实时分支与 HEAD 以 `scripts/repo_facts.py` 为准。
- 数据库迁移：单头 `0011_session_create_idempotency`（复核以 `scripts/repo_facts.py` 为准）。
- 冻结学术资产：受保护论文证据 `183` 项（[`../docs/thesis/PROTECTED_MANIFEST.txt`](../docs/thesis/PROTECTED_MANIFEST.txt)）。
- 实测边界：本机 Docker 29.6.1 已实跑 `db` + `backend`、`ruff`/`mypy` 0 错、隔离 PG 16 全量 `pytest` 488/488 PASS、前端 Vitest 58/58（475/475）与 mock/api 双构建 PASS，及真实 `api.deepseek.com`/`deepseek-flash` `/v2` 端到端联调（`CH-001`）与 Mode 3 `VERDICT: PASS`；本机 Git 未启用 `.githooks`（`P-工程-02`）；`edge` TLS 代理与 `:8080` 浏览器直连为 `Not Verified`。
- 线上与部署：生产 / 共享环境 **BLOCK**；最小 GitHub Actions CI 仅测试、构建、门禁与密钥扫描（`D13`）。

## 紧接下一步

1. 评估并挂载 `agui` 生成式卡片（`T02`），同步补录 `docs/design/14-接口契约总表.md` WS 契约。
2. 启用本地 `make hooks`（`T03`）并按需推进独立服务包评估（`T05`）。
3. 生产 / 共享 / 公网环境维持 **BLOCK**（`T06`），多模型消融留待后续（`T07`）。
