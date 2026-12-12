# ADR-0001：技术栈形态与开源复用策略

- **状态**：已接受（项目负责人确认，2026-10-24）
- **决策人**：项目负责人；起草：技术调研与架构评估 Agent
- **关联**：`docs/research/github-evaluation.md`（调研与验证依据）、`docs/00-project-brief.md`（范围基线）、`docs/requirements.md`（R1–R12 归档）
- **说明**：本 ADR 只记录已确认的技术决策，不替代后续由项目负责人编写的系统架构设计文档。

## 背景

GitHub 候选项目评估（2026-10-24，见关联报告）完成后遗留五个待决策问题（报告 §8）。项目负责人于 2026-10-24 确认 D1–D4 按报告建议执行；D3 采用"原型期定版"策略。

## 决策

### D1 ORM：纯 SQLAlchemy 2.0 + Pydantic 分离模型

- 数据层用 SQLAlchemy 2.0 声明式模型，接口层用独立的 Pydantic 模型；**不引入 SQLModel**。
- 理由：与 v7 基线（FastAPI、Pydantic、SQLAlchemy）字面一致；智能体结构化方案、接口响应与表结构本就需要解耦；SQLModel 处于 0.0.x 版本。
- 验证支撑：SQLAlchemy 2.0.55 在 Python 3.14 环境验证可用（评估 T2/T4）。

### D2 前端组件：antd 6 原生组件

- 使用 antd 6 基础组件（Table、Form、Modal、Layout 等）自建页面与布局；**不引入 Umi，不引入 @ant-design/pro-components**（其实测仅兼容 antd ≤5）。
- 日历使用 `@fullcalendar/react` v7（插件从子路径导入、必需 `temporal-polyfill`；组合构建已验证，评估 T5），**v6 为回退方案**；统计使用 ECharts 6。

### D3 智能体模型供应商：暂不固定，按可切换设计

> **定版记录（2026-11-13）**：供应商已定为 DeepSeek，模型标识 `deepseek-flash`，OpenAI 兼容端点 `https://api.deepseek.com`（不带 `/v1`，代码追加 `/chat/completions`）。key 只写本机 `.env`，不入仓库。授权与边界见 [`2026-11 治理归档摘要`](../archive/2026-11-governance-summary.md) `D-2026-11-13-01`。下表原决策的「可切换设计」要求继续有效：换供应商仍只改环境变量，不改业务代码。

- 模型 provider、base_url、模型名全部经环境变量配置，优先 OpenAI 兼容接口；不得写死在业务代码中。
- 原型期用任一可用额度实测工具调用与结构化输出稳定性后定版；**定版后更新本 ADR**。

### D4 变更历史：自建语义化变更记录表

- 变更记录（实体类型与 ID、前后快照 JSON、来源=用户/智能体、关联方案 ID、操作人、时间、原因）与用户确认后的业务写入在**同一事务**中落库。
- **暂不引入 SQLAlchemy-Continuum**：行级快照无法表达语义追溯（R11 的核心是"哪个方案、谁确认、为什么改"）；若后续需要字段级审计再评估。

### 依赖复用清单（作为正式依赖引入）

- 后端：`pydantic-ai`（建议 `pydantic-ai-slim` + 所选 provider extra，锁定次版本）。
- 前端：`antd` 6、`@fullcalendar/react` 7、`echarts` 6（三者与 Vite 7 + React 19 + TS 的组合构建已验证，评估 T5）。
- 其余候选项目的复用级别以评估报告 §6 为准；**AGPL/GPL/无许可证项目（Leantime、Vikunja、Plane、OpenProject、AppFlowy、PLANKA、Kimai、mochi-quest、studypilot-ai-final 等）仅作设计参考，禁止复制代码**。

## 对后续开发 Agent 的约束

1. 不得在 antd 6 工程中引入 @ant-design/pro-components；不得以兼容理由降级 antd 至 5，除非项目负责人重新决策。
2. 智能体模型接入必须经过统一配置点（环境变量），供应商切换不允许修改业务代码。
3. 目标、任务的写入必须走后端受控流程，并与变更记录同事务提交（对应 `docs/requirements.md` 的 R7/R11）。
4. 借鉴开源项目前先查评估报告 §2 的许可证一栏；不确定的先向项目负责人确认。

## 复核触发点

- FullCalendar v7 运行时交互（拖拽改期限、事件渲染）在原型期实测；不通过则降级 v6 并更新本 ADR。
- MySQL 方言下的 SQLAlchemy 行为（含 Continuum 相关结论）在原型期随数据库搭建一并验证。
- D3 供应商定版时更新本文。

## 后果

- 正面：与 v7 基线零偏差；外部依赖面小且全部经过组合验证；论文叙事清晰（自研系统 + 明确的引用来源）。
- 代价：认证、页面布局需自行组装（可从 full-stack-fastapi-template（MIT）移植片段，见评估报告 §3.1）；表格类页面比 pro-components 方案手写量略大。
- 风险跟踪：见评估报告 §8。
