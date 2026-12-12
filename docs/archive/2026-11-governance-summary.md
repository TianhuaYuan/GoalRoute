# 2026-11 治理期决策与台账归档摘要

> 本文件替代已归档的旧版追加式日志 `docs/ai/DECISIONS.md`（132 KB）与 `docs/ai/TASK_LEDGER.md`（138 KB），保留答辩与历史溯源所需的有效核心结论。完整原文永久保存在 Git 标签 `archive/pre-harness-2026-12`。

## 仍持续生效的关键历史授权（2026-11）

| 编号 | 生效裁定 | 说明 |
| --- | --- | --- |
| `D-2026-11-03-10` / `-12` | 本机开发采用 Docker + PostgreSQL 16；生产/共享环境保持 `BLOCK` | 正式迁移与写入仅限本机开发授权 |
| `D-2026-11-03-11` / `D-2026-11-20-01` | U 参数定稿：个人单用户（无多租户）、`DUE_SOON_DAYS=3`、执行记录 24h 内本人更正两字段并写审计、提案过期不物理删除 | 详规格见 [`../decisions/2026-11-03-u-parameters-finalization.md`](../decisions/2026-11-03-u-parameters-finalization.md) |
| `D-2026-11-03-14` | 学校日期节点不再作为工程交付排期门槛，改为依赖驱动推进 | 论文与答辩资产冻结独立维护 |
| `D-2026-11-03-16` / `D-2026-11-04-01` | 本机开发闸 1–3 关闭；闸 4（完整业务联调）以接口级证据条件关闭 | 生产/共享环境仍 `BLOCK` |
| `D-2026-11-04-06` | 建立最小 GitHub Actions CI（仅测试、构建与密钥扫描，不部署） | 配置见 `.github/workflows/ci.yml` |
| `D-2026-11-12` / `D-2026-11-14-02` | 前端基线切换为 Tailwind CSS 4 + Radix UI + FullCalendar 7 + ECharts 6，禁用 `antd`；`axe-core` 仅作测试期 `devDependencies` | 已纳入机械架构检查 |
| `D-2026-11-13-01` | 默认模型供应商配置支持 OpenAI 兼容端点（DeepSeek 等），保持可插拔与无密钥回退 | 配置见 [`../ai/MODEL_PROVIDER_SETUP.md`](../ai/MODEL_PROVIDER_SETUP.md) |
| `D-2026-11-16-01` | 周容量约束升级为服务端 422 校验拒绝 | 已落地 `evaluate_commands` |

## 新一代协作治理

自 2026-12-12 起，项目正式切换至 **Agentic Engineering OS**，新架构决策一律沉淀在 [`../decisions/`](../decisions/)（从 [`0013-agentic-harness-os.md`](../decisions/0013-agentic-harness-os.md) 起），执行进度由 Git 提交与 [`../active/`](../active/) 临时态承载。
