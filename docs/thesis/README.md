# 毕业设计论文素材索引

> 状态：素材草稿（2026-11-04）。依据 `D-2026-11-04-03`。
> 用途：先按通用工程论文结构沉淀可引用事实，待学校模板（章节、字数、引用格式、查重要求）到位后整体重排。
> 纪律：**只写已发生事实**（已合入代码、PR 号、测试名、真实命令输出）；设计意图与未完成能力必须显式标注；不编造实验数据。

## 1. 素材清单

| 文件 | 论文对应章节（通用结构） | 主要内容 | 状态 |
| --- | --- | --- | --- |
| [`00-thesis-draft.md`](00-thesis-draft.md) | 全文 | 摘要、绪论、相关工作、系统设计、关键机制、实现、评测、局限、结论、证据索引 | 完整草稿（2026-11-04），数字已逐条核对 |
| [`01-architecture.md`](01-architecture.md) | 第 3 章 系统设计 | 总体架构、技术选型、模块边界、部署形态 | 事实已核对 |
| [`02-data-model.md`](02-data-model.md) | 第 3/4 章 数据设计 | 实体、约束、迁移、幂等与审计 | 事实已核对 |
| [`03-generation-engine.md`](03-generation-engine.md) | 第 5 章 关键设计 | 生成引擎、provider 抽象、结构化校验、回退 | 事实已核对 |
| [`04-evaluation.md`](04-evaluation.md) | 第 6 章 实验与评测 | 指标口径、现有结果、待补实验 | 真实 provider 已接入（2026-11-13） |
| [`05-test-evidence-index.md`](05-test-evidence-index.md) | 第 7 章 测试与验证 | 测试清单、命令、真实输出、证据位置 | 事实已核对 |
| [`06-diagrams.md`](06-diagrams.md) | 第 3/5 章 图 | 部署拓扑、确认时序、数据模型、可观测链路（Mermaid 源码） | 待校方模板校准 |
| [`GoalRoute-毕业设计论文.docx`](GoalRoute-毕业设计论文.docx) | 全文 | **正式 Word 稿**：封面占位、中英文摘要、目录域、第 1–7 章、图表编号、参考文献、附录 A/B | 可用初稿（2026-11-04），数字待 md 定稿后统一在 docx 刷新 |
| [`figures/`](figures/) | 第 4/6 章 | 图 4-1～4-4、图 6-1（PNG，200 dpi） | 已嵌入 Word；图 4-1、4-2 已于 2026-11-15 按 `06-diagrams.md` 重绘（4-1 前端栈改 Tailwind CSS 4 + Radix UI、迁移改 `0001`–`0009`，并补 Alembic 节点；4-2 补 `model_settings`、`model_settings_audits`，head `0009`、15 张业务表），旧版待替换；4-3/4-4/6-1 未改 |
| [`school-template-checklist.md`](school-template-checklist.md) | 文末清单 | 学校规范对照与待调整事项 | 已读取学校规范，待逐项校准 |
| [`software-design-specification.md`](software-design-specification.md) | 软件设计说明书 | 模块职责、数据约束、确认与对话机制 | 2026-12-01 初稿 |
| [`software-user-guide.md`](software-user-guide.md) | 软件使用说明书 | 本机启动入口、目标、方案、执行与智能体对话操作 | 2026-12-01 初稿 |
| [`software-test-report.md`](software-test-report.md) | 测试分析报告 | 本轮测试范围、结果、问题及限制 | 2026-12-01 实测 |
| [`design-overview-draft.md`](design-overview-draft.md) | 设计总说明 | 按学校设计类模板准备的中文草稿 | 待核对选题、英文和最终表述 |
| [`../demo/defense-slides.html`](../demo/defense-slides.html) | 答辩 | 15 页自包含 HTML 幻灯片（16:9、键盘翻页、可打印 PDF） | 可投影 |
| [`../demo/defense-8min-script.md`](../demo/defense-8min-script.md) | 答辩 | 现场演示脚本（照念照点、含兜底）；[`../demo/defense-script-8min.md`](../demo/defense-script-8min.md) 为按 P1–P13 分段的讲稿要点（P14–P15 为补充页） | 可用 |
| [`../demo/end-to-end-demo.md`](../demo/end-to-end-demo.md) | 附录 可复现演示 | 从零跑通真实后端的命令与实测输出 | 事实已复跑 |

## 2. 已有可引用的工程事实

> 取数时点：2026-11-15 凌晨，`main` = `d8ecb4e`。提交链：PR-A #216 `783bcda`、#217–#219；PR-B1 #220 `2372bb1`；PR-C #221 `27b25cb` / #222 `16e4dc0` / #225 `3bf0209`；PR-B #223 `80e0110`；PR-D 清点 #224 `17e07e5`；交接 #226 `c8e8b52` / #227 `9fcebad` / #228 `4cddb62`；PR-E 设计提案 #229 `d8ecb4e`。测试与迁移数字以 CI run `43623828202` 为准。

| 事实 | 值 / 来源 |
| --- | --- |
| 后端 | FastAPI + SQLAlchemy + Alembic，Python 3.12 容器 |
| 数据库 | PostgreSQL 16（本机开发基线，`D-2026-11-03-10`） |
| 前端 | React + TypeScript + Vite + Tailwind CSS 4 / Radix UI（shadcn 组件层）+ `motion`（动效）+ Magic UI（组件源码复用）；已移除 antd，`VITE_DATA_SOURCE` 双数据源 |
| 迁移 | `0001`～`0009` 九级；`head` 16 张表（含 `alembic_version`，业务表 15 张；2026-11-15 CI run `43623828202` 复核 `alembic current` 仍为 `0009_model_settings_audit`，表数不变） |
| 全量测试 | 容器实测 `224 passed` / 28 个测试文件（2026-11-16；2026-11-14 为 `214 / 26`，2026-11-13 为 `201`，11-08 冻结口径为 `165`）；前端 `npm test` → `30 files / 195 passed`（2026-11-16 本机与 CI；此前 `26 / 163`、`25 / 158`、`24 / 151`、`20 / 129`）；`ruff`/`mypy` 均 `0` 错误 |
| 覆盖率基线 | `2836 statements / 169 missed / 94%`（2026-11-13 实测），不设门槛（`D-2026-11-04-08`） |
| 真实模型 | DeepSeek `deepseek-flash`（OpenAI 兼容端点，`D-2026-11-13-01`）；评测集 v3 六断言全量：十轮分布 9/10 用例全过、Q2/Q3 三版 300 次零违规、回退 ≤1%；提示词现行 v2.3（`D-2026-11-13-08`/`-09`）；空目标类用例容量超载为已量化局限；证据 [`testing/evidence/2026-11-13/real-provider/`](../testing/evidence/2026-11-13/real-provider/README.md) |
| 接口契约 | OpenAPI 实测 33 路径 / 40 操作（2026-11-16；此前 30/36），`test_openapi_contract.py` 等值断言（`D-2026-11-04-17`） |
| 安全验证 | CSRF 先于资源解析、Session 篡改/登出重放、跨账号 19 条路径 `404`（`D-2026-11-04-18`） |
| 依赖扫描 | `npm audit` 全量 337 依赖（prod 136 / dev 119 / optional 83）；开发依赖与生产依赖均为 0 告警（`vitest` 升至 `4.1.12`）；`pip-audit` 运行时依赖 0，仅基础镜像 `pip 25.0.1` 有告警 |
| 可观测性 | 单行 JSON 日志、`X-Request-ID` 追踪、进程内错误收件箱与最小指标端点（`D-2026-11-04-13`/`-15`） |
| 审计查询 | 只读 `GET /goals/{goalId}/audits?since=&until=&entityType=&limit=`（本人、新→旧、时间含边界，`D-2026-11-04-16`） |
| CI | GitHub Actions 仅测试与构建；最近一次 `main` 运行 `43623828202`（`d8ecb4e`）为 `success`（backend 1m49s / frontend 47s）；PR #229 运行 `43623612377` 为 `success`（早期基线：`43540852136`，PR #181） |
| 闸门 | 闸 1～3 已签关闭（本机开发）；闸 4 条件关闭（替代证据） |
| 真实模型 | 已接入 DeepSeek `deepseek-flash`（#178，key 仅本机 `.env`）；运行时 `effective=openai`、`fallback=false`；确定性 mock 回退路径保留并有测试覆盖 |

## 3. 写作约束

1. 引用代码与文档用仓库相对路径；引用 PR 用编号与仓库 `TianhuaYuan/GoalRoute`。
2. Mock / 确定性 planner 的结果**不得**表述为真实大模型效果。
3. 业务链路的人工 UI 点检未做，不得写成已完成（闸 4 口径见 `docs/ai/GATE_CLOSURE_ROADMAP.md` §7.1）；A11–A13 视觉验收已按 CDP 实测完成，范围与证据见 `docs/testing/evidence/2026-11-08/redesign/acceptance/`。
4. 图、表若要进入论文，须从本目录素材二次加工，并保留事实来源。
5. 学校模板到手后：先对齐章节映射，再补摘要、绪论、相关工作、结论与参考文献；本目录素材可整段迁移。

## 4. 明确缺口

- 真实模型已产出 10 轮分布（v2.1 88/100、v2.3 91/100，2026-11-13）；消融、其他模型/温度对比未做；浏览器/UI 下真实 provider 路径未点检。
- 生产/共享环境部署与性能数据（缺目标环境）。
- 业务链路的人工 UI 可用性点检、读屏（NVDA/VoiceOver）、用户研究数据（A11–A13 视觉三轴已按 CDP 实测通过；axe-core 4.14.0 已扫十页双主题、违例 268 → 0，但只覆盖机器可判定子集，不等于无障碍全量验收；2026-11-15 PR-D 复核另发现主按钮焦点环对比度修复前深 1.03:1、浅 1.00:1，该问题已由 PR #231（`8be7bff`）修复：外环对页面浅色 5.46:1、深色 7.15:1，深色 `destructive` 原 2.88:1（外环）/ 2.48:1（分隔带）不达标、改用前景色外环后 7.11:1，双主题下鼠标点击不出现焦点环（`focus-visible` 生效）；数据来源 PR #231 与 `docs/testing/evidence/2026-11-15/pr-d1/focus-probe.json`）。
- 参考文献与学术引用格式（待学校规范）。
