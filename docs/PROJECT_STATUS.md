# GoalRoute 项目现状快照

> 本页仅保留**战略级阶段、环境闸门与目录导航**（受 CI 行数门禁约束 ≤ 80 行）。
> 实时迁移头、测试数与路由规模禁止手抄，统一运行：`python3 scripts/repo_facts.py`。

## 1. 当前阶段

- **产品主干**：助手主入口与对话工作区、目标/阶段/任务持久化、Proposal 生成/编辑/拒绝/确认原子写入、任务状态与执行记录（24h 内本人更正与审计）、只读统计/日历/提醒、运行期模型配置热更新均已合入 `main`。
- **工程治理**：自 2026-12-12 起切换为 **Agentic Engineering OS**（[ADR-0013](decisions/0013-agentic-harness-os.md)），采用分层 `AGENTS.md`、4 模式执行路由、`docs/active/` 临时态与 `scripts/harness_check.py` 7 项机械 CI 门禁。

## 2. 环境与发布闸门

| 范围 | 当前状态 | 依据与边界 |
| --- | --- | --- |
| 本机 Docker 开发（迁移 / Proposal / Confirm Apply / 任务与执行写入） | **ALLOW（已落地）** | 见 [`archive/2026-11-governance-summary.md`](archive/2026-11-governance-summary.md) |
| 完整业务联调 | **条件关闭（接口级证据）** | 尚缺完整深色 + 窄屏人工/自动化 UI 走查复验 |
| 生产 / 共享 / 公网环境部署 | **BLOCK** | 缺主机、域名/TLS、密钥托管与容量评估；须用户书面解除 |

## 3. 资产分区与事实入口

- **工程协作入口**：[`AGENTS.md`](../AGENTS.md) · [`docs/ai/WORKFLOW.md`](ai/WORKFLOW.md) · [`docs/active/README.md`](active/README.md)
- **产品与技术契约**：[`PRODUCT.md`](../PRODUCT.md) · [`docs/requirements.md`](requirements.md) · [`docs/architecture.md`](architecture.md) · [`docs/design/api-skeleton.md`](design/api-skeleton.md) · [`docs/decisions/`](decisions/)
- **冻结学术交付区**：[`docs/thesis/README.md`](thesis/README.md) · [`docs/demo/README.md`](demo/README.md)（受 [`PROTECTED_MANIFEST.txt`](thesis/PROTECTED_MANIFEST.txt) 与 CI 保护）
- **历史全量归档**：[`docs/archive/README.md`](archive/README.md)（2026-12-12 重构前完整镜像永久保存于 Git 标签 `archive/pre-harness-2026-12`）
