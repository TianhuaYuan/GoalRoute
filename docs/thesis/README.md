# 毕业设计论文素材索引

> 状态：素材草稿（2026-11-04）。依据 `D-2026-11-04-03`。
> 用途：先按通用工程论文结构沉淀可引用事实，待学校模板（章节、字数、引用格式、查重要求）到位后整体重排。
> 纪律：**只写已发生事实**（已合入代码、PR 号、测试名、真实命令输出）；设计意图与未完成能力必须显式标注；不编造实验数据。

## 1. 素材清单

| 文件 | 论文对应章节（通用结构） | 主要内容 | 状态 |
| --- | --- | --- | --- |
| [`01-architecture.md`](01-architecture.md) | 第 3 章 系统设计 | 总体架构、技术选型、模块边界、部署形态 | 事实已核对 |
| [`02-data-model.md`](02-data-model.md) | 第 3/4 章 数据设计 | 实体、约束、迁移、幂等与审计 | 事实已核对 |
| [`03-generation-engine.md`](03-generation-engine.md) | 第 5 章 关键设计 | 生成引擎、provider 抽象、结构化校验、回退 | 事实已核对 |
| [`04-evaluation.md`](04-evaluation.md) | 第 6 章 实验与评测 | 指标口径、现有结果、待补实验 | 部分结果待 key |
| [`05-test-evidence-index.md`](05-test-evidence-index.md) | 第 7 章 测试与验证 | 测试清单、命令、真实输出、证据位置 | 事实已核对 |
| [`06-diagrams.md`](06-diagrams.md) | 第 3/5 章 图 | 部署拓扑、确认时序、数据模型、可观测链路（Mermaid 源码） | 待校方模板校准 |
| [`../demo/end-to-end-demo.md`](../demo/end-to-end-demo.md) | 附录 可复现演示 | 从零跑通真实后端的命令与实测输出 | 事实已复跑 |

## 2. 已有可引用的工程事实

| 事实 | 值 / 来源 |
| --- | --- |
| 后端 | FastAPI + SQLAlchemy + Alembic，Python 3.12 容器 |
| 数据库 | PostgreSQL 16（本机开发基线，`D-2026-11-03-10`） |
| 前端 | React + TypeScript + Vite + antd 6，`VITE_DATA_SOURCE` 双数据源 |
| 迁移 | `0001`～`0004` 四级；`head` 11 张表（含 `alembic_version`） |
| 全量测试 | 容器内 `81 passed, 1 warning in 11.72s`（2026-11-04） |
| 覆盖率基线 | `2177 statements / 199 missed / 91%`，不设门槛（`D-2026-11-04-08`） |
| 可观测性 | 单行 JSON 日志、`X-Request-ID` 追踪、进程内错误收件箱与最小指标端点（`D-2026-11-04-13`/`-15`） |
| 审计查询 | 只读 `GET /goals/{goalId}/audits?since=&until=&entityType=&limit=`（本人、新→旧、时间含边界，`D-2026-11-04-16`） |
| CI | GitHub Actions 仅测试与构建；最近一次 PR #59 运行 `41691008030` 为 `success`（backend 49s / frontend 44s） |
| 闸门 | 闸 1～3 已签关闭（本机开发）；闸 4 条件关闭（替代证据） |
| 真实模型 | 未接 key；provider 可插拔 + 确定性回退已实现 |

## 3. 写作约束

1. 引用代码与文档用仓库相对路径；引用 PR 用编号与仓库 `TianhuaYuan/GoalRoute`。
2. Mock / 确定性 planner 的结果**不得**表述为真实大模型效果。
3. 未做的人工 UI 点检不得写成已完成（闸 4 口径见 `docs/ai/GATE_CLOSURE_ROADMAP.md` §7.1）。
4. 图、表若要进入论文，须从本目录素材二次加工，并保留事实来源。
5. 学校模板到手后：先对齐章节映射，再补摘要、绪论、相关工作、结论与参考文献；本目录素材可整段迁移。

## 4. 明确缺口

- 真实模型 provider 的质量评测、对比与消融实验（缺 key）。
- 生产/共享环境部署与性能数据（缺目标环境）。
- 人工 UI 可用性点检与用户研究数据。
- 参考文献与学术引用格式（待学校规范）。
