# GitHub 候选项目系统性评估报告

> 评估角色：技术调研与架构评估 Agent（按 `docs/ai/AGENT_ROLES.md`，本任务只调研与建议，不改正式代码）
> 评估日期：2026-10-24
> 评估对象：`docs/GitHub参考项目清单_v7.md` 全部 29 个仓库
> 依据基线：`docs/毕业设计选题报告_v7.docx`、`docs/毕业设计选题答辩提纲_v7.docx`、`docs/00-project-brief.md`、`AGENTS.md`
> 状态：调研结论，供项目负责人确认；确认后的架构决策应记入 `docs/decisions/`

## 0. 证据分级说明

本文所有结论按三级标注，避免把未验证内容当成事实：

- 【已验证】本次评估实际执行并通过验证（沙箱安装、运行、构建、克隆检查或 GitHub API / npm registry 实时查询），验证环境见附录 A。
- 【推断】基于仓库公开元数据、README、已知公开资料或代码结构的判断，未逐行复核。
- 【待确认】需要原型阶段实验、需要项目负责人决策、或依赖外部条件（如模型 API key）才能确认的问题。

## 1. 需求提取

### 1.1 核心功能需求（FR）

| 编号 | 需求 | 来源 |
| --- | --- | --- |
| R1 | 账号：注册、登录、退出、个人数据隔离 | 选题报告(4)-(1) |
| R2 | 目标管理：分类、优先级、截止时间、每周可投入时间、完成标准、筛选、目标详情 | 选题报告(4)-(1) |
| R3 | 阶段任务：阶段/子任务、状态（待办/进行中/受阻/完成）、期限、优先级、预计投入、完成条件 | 选题报告(4)-(2) |
| R4 | 执行记录：实际投入、完成内容、受阻原因；进度与投入差异随之更新 | 选题报告(4)-(2) |
| R5 | 智能体规划：读取最新状态，调用只读工具（任务查询、可用时间计算、排期检查），生成可预览、可编辑的结构化方案（新增/保留/修改 + 字段差异） | 选题报告(4)-(3) |
| R6 | 动态调整：受阻、延期或可用时间变化时提出重排建议 | 选题报告(4)-(3) |
| R7 | 确认与写入：后端重新校验（归属、状态、期限、每周时间、方案有效性）→ 原子写入 → 重查核对；未确认/工具失败/校验失败时数据不变 | 选题报告(4)-(3)、AGENTS.md |
| R8 | 多视图：列表、看板、日历基于同一任务数据源，变更后同步 | 选题报告(4)-(4) |
| R9 | 提醒：页面按期限与状态计算（即将到期、已逾期、受阻），不做后台推送 | project-brief §4.3 |
| R10 | 统计：完成率、状态分布、逾期数、计划 vs 实际投入 | 选题报告(4)-(5) |
| R11 | 历史追溯：计划生成、工具调用、用户确认、任务变更记录 | 选题报告(4)-(5) |
| R12 | 跨会话跟进：保存会话历史，新会话从最新业务状态继续 | 选题报告(4)-(4) |

### 1.2 非功能需求与技术约束（NFR/C）

| 编号 | 约束 |
| --- | --- |
| C1 | 前端：React + TypeScript + Vite + Ant Design；FullCalendar 日历；ECharts 统计 |
| C2 | 后端：Python + FastAPI + Pydantic + SQLAlchemy + Alembic + MySQL |
| C3 | Docker Compose 部署；pytest 覆盖关键流程 |
| C4 | 智能体：支持结构化输出与工具调用的大模型接口，供应商未定 |
| C5 | 智能体工具只读；一切写入必须经用户确认 + 后端校验，不得绕过后端 |
| C6 | 单用户个人系统、个人开发 + AI 辅助，复杂度预算有限，优先简单可维护 |
| C7 | 里程碑：2026-11-13 原型 / 2026-12-18 一期 / 2027-01-17 完整系统 |

## 2. 候选项目总览（元数据为 2026-10-24 GitHub API 实查【已验证】）

| 项目 | 主语言 | 许可证 | Stars | 最近推送 | 维护状态 |
| --- | --- | --- | --- | --- | --- |
| fastapi/full-stack-fastapi-template | TS | MIT | 46.1k | 2026-10-15 | 活跃，v0.12.0（2026-08-12） |
| Leantime/leantime | PHP | **AGPL-3.0** | 11.9k | 2026-10-21 | 活跃 |
| go-vikunja/vikunja | Go | **AGPL-3.0** | 5.8k | 2026-10-24 | 活跃 |
| super-productivity/super-productivity | TS | MIT | 23.1k | 2026-10-23 | 活跃 |
| pydantic/pydantic-ai | Python | MIT | 20.8k | 2026-10-24 | 活跃，v2.60.0（2026-10-23） |
| langchain-ai/langgraph | Python | MIT | 43.8k | 2026-10-24 | 活跃，v1.2.17 |
| ant-design/ant-design-pro | TS | MIT | 38.9k | 2026-10-22 | 活跃 |
| fullcalendar/fullcalendar | TS | MIT | 20.7k | 2026-10-16 | 活跃，v7.1.3 |
| ATaiIsHere/mochi-quest | TS | **无许可证** | 0 | 2026-07-07 | 个人项目 |
| niaz-syn/studypilot-ai-final | TS | **无许可证** | 0 | 2026-07-27 | 个人项目 |
| makeplane/plane | TS | **AGPL-3.0** | 61.3k | 2026-10-23 | 活跃 |
| opf/openproject | Ruby | **GPL-3.0** | 16.6k | 2026-10-24 | 活跃 |
| AppFlowy-IO/AppFlowy | Dart | **AGPL-3.0** | 77.7k | 2026-10-21 | 活跃 |
| plankanban/planka | JS | **PLANKA Community License（自定义）** | 12.6k | 2026-10-23 | 活跃 |
| wekan/wekan | JS | MIT | 21.1k | 2026-10-22 | 活跃（Meteor 老栈）【推断】 |
| kanboard/kanboard | PHP | MIT | 9.9k | 2026-10-24 | 清单标注维护模式 |
| HabitRPG/habitica | JS | **GPL-3.0（代码）+ CC-BY-SA（素材）** | 14.2k | 2026-10-21 | 活跃 |
| kimai/kimai | PHP | **AGPL-3.0** | 5.1k | 2026-10-22 | 活跃，v2.70.2 |
| ActivityWatch/activitywatch | Python | MPL-2.0 | 19.4k | 2026-10-22 | 活跃 |
| apache/echarts-examples | TS | Apache-2.0 | 0.4k | 2026-10-18 | 活跃（示例仓库） |
| langgenius/dify | Python | **Apache-2.0 附加条件（多租户/品牌限制）** | 159.4k | 2026-10-24 | 活跃 |
| windmill-labs/windmill | Rust | **AGPL-3.0 / Apache-2.0 双许可 + 商业条款** | 18.3k | 2026-10-24 | 活跃 |
| PrefectHQ/prefect | Python | Apache-2.0 | 24.1k | 2026-10-23 | 活跃 |
| temporalio/temporal | Go | MIT | 23.9k | 2026-10-24 | 活跃 |
| fastapi-users/fastapi-users | Python | MIT | 6.3k | 2026-08-17 | 低频维护，v15.0.5（2026-03-27） |
| google/or-tools | C++ | Apache-2.0 | 14.3k | 2026-10-23 | 活跃 |
| agronholm/apscheduler | Python | MIT | 7.7k | 2026-10-12 | 活跃，v3.11.3（2026-06-28） |
| sqlalchemy-continuum/sqlalchemy-continuum | Python | BSD-3-Clause | 0.6k | 2026-10-22 | 活跃，**v2.0.0（2026-10-14）** |
| aoci-spec/aoci-code | Go | **FSL-1.1-MIT** | 1.7k | 2026-10-16 | 活跃 |

许可证均经 GitHub API / LICENSE 文件实查【已验证】。要点：**AGPL/GPL 项目不得复制代码**进 GoalRoute（GoalRoute 未按 AGPL 发布，毕业设计分发同样触发义务）；**无许可证项目（mochi-quest、studypilot-ai-final）默认保留所有权利，连局部复制也不可以做**，只能阅读借鉴交互。

## 3. 重点项目详细评估

### 3.1 Full Stack FastAPI Template（fastapi/full-stack-fastapi-template）

- **技术栈**【已验证，浅克隆 v0.12.0 实查】：后端 FastAPI + **SQLModel** + Alembic + psycopg（**PostgreSQL 18**）+ PyJWT + pwdlib + sentry-sdk；`requires-python >=3.14`（与本机 Python 3.14 正好吻合）；前端 **React 19 + Vite + Radix UI + Tailwind + TanStack Router/Query/Table + react-hook-form（已不是 Ant Design）**；工具链 ruff + mypy(strict) + pytest + Playwright（经 bun 运行）+ pre-commit hooks；部署 compose.yml（traefik + postgres + adminer + backend）+ compose.deploy.yml。
- **架构**【已验证】：`backend/app`（api/routes：login、users、items；crud.py；models.py；core；alembic；email-templates），层少、可读性高，是个人项目规模的良好范本。
- **与基线差异**【已验证】：① 数据库 PostgreSQL，基线要求 MySQL（需换驱动与 compose 镜像，代价可控但需原型验证）；② ORM 用 SQLModel，基线文字为 SQLAlchemy + Pydantic（SQLModel 建立在 SQLAlchemy 之上，算不算符合基线需项目负责人裁定，见 §7 待确认 D1）；③ 前端 UI 层已换 Radix + Tailwind，与 AntD 基线冲突，前端只能参考其工程组织与 openapi-ts 客户端生成思路。
- **许可证/维护**：MIT，活跃。MIT 允许复制代码片段。
- **结论**：**局部复用 + 结构范本**。复制/改造其后端骨架（认证、配置、测试、compose 思路）是合法且划算的；整体作为起点不可行（数据库、ORM、前端三处偏差叠加改造成本超过自建）。

### 3.2 Pydantic AI（pydantic/pydantic-ai）

- **定位**：Python 智能体框架，类型化工具、结构化输出、多供应商模型接口。MIT。
- **验证结果**【已验证，T1】：Python 3.14 + v2.60.0 安装成功；用内置 TestModel（无需 API key）跑通「注册只读工具 → 模型调用工具 → 输出解析为 Pydantic 模型」，`result.output` 即类型化结构化结果，消息历史可取。这直接对应 R5 的三个只读工具与结构化方案需求。
- **依赖重量**【已验证】：完整包 `pydantic-ai` 带入 openai/anthropic/google-genai/logfire/opentelemetry/mcp 等约 100+ 传递依赖；**生产建议改装 `pydantic-ai-slim`**（同版本存在，按需选 provider extra）。
- **与 FastAPI/SQLAlchemy 共存**【已验证】：与 fastapi 0.162、SQLAlchemy 2.0.55 同环境安装无冲突。
- **待确认**：真实供应商模型下的多步工具调用稳定性（需 API key，原型期验证）；版本迭代快（v2.x 高频发版），需锁定版本。
- **结论**：**局部复用（实际依赖）**，智能体层的首选框架。见 §6 推荐。

### 3.3 LangGraph（langchain-ai/langgraph）

- **定位**：有状态图编排 + checkpoint + `interrupt()` 人工介入。MIT。
- **验证结果**【已验证，T3】：v1.2.17 在 Python 3.14 上跑通「节点提出方案 → `interrupt()` 暂停 → MemorySaver 保存状态 → `Command(resume=True)` 恢复」的完整确认流机制。
- **架构适配分析**【推断】：GoalRoute 的确认流是「生成方案 → 方案存库（pending）→ 用户可能数小时/数天后经 API 确认 → 后端校验写入」。这个"等待"天然是**应用层数据库状态**（R7、R12），而不是进程内图状态；用 LangGraph 表达需要持久化 checkpointer + 图状态与业务表双写，增加一层间接。Pydantic AI 单次运行即可完成"读数据+调工具+出方案"，确认循环放在应用层更简单。
- **结论**：**设计参考为主，暂不引入**。保留为后备：若后续智能体流程演化为多阶段图（生成→自检→修订→确认），且已验证其 interrupt 机制可用，再升级为局部复用。附带成本提示：引入它同时带入 langchain-core 依赖树。

### 3.4 FullCalendar（fullcalendar/fullcalendar）

- **v7 重大变化**【已验证，npm registry + 实装】：v7 重构为 headless 引擎（`@full-ui/headless-calendar`），**插件包（day-grid/time-grid/list 等）全部并入 `@fullcalendar/react` 子路径导入**（`@fullcalendar/react/daygrid`），v6 的 `@fullcalendar/core`、`@fullcalendar/day-grid`、`@fullcalendar/interaction` 独立包已不存在或不更新；新增**必需依赖 `temporal-polyfill`** 与 CSS 导入（skeleton.css + 主题）。
- **验证结果**【已验证，T5】：`@fullcalendar/react@7.1.3` + antd 6 + ECharts 6 + React 19 + Vite 7 + TS 5.9 组合通过 `tsc` 与生产构建。
- **风险与备选**【推断/待确认】：v7 属大版本切换初期，拖拽改期限、事件渲染等**运行时交互需原型期实测**；若遇坑可退 v6（v6.1.22 仍在 registry，包结构是旧的独立插件式）。基线只写"FullCalendar"未锁版本，二选一留给原型期定。
- **结论**：**局部复用（实际依赖）**，优先 v7，v6 为回退。

### 3.5 Ant Design Pro / antd 生态

- **关键发现**【已验证，npm registry】：antd 主包已到 **6.6.7**；**`@ant-design/pro-components@2.8.10` 的 peerDependencies 只允许 antd `^4.24.15 || ^5.11.2`，不兼容 antd 6**——两者不能同时用最新版。
- **Ant Design Pro 本体**：基于 Umi，与 Vite 基线不符（清单已注明只参考页面）。MIT。
- **结论**：**设计参考**。推荐直接用 antd 6 原生组件 + 自建布局（ProLayout 风格可手写），不引入 Umi；若非常想用 pro-components 则须降 antd 5，**二选一需项目负责人拍板**（见 D2）。

### 3.6 SQLAlchemy-Continuum

- **验证结果**【已验证，T2】：v2.0.0（2026-10-14 发布）+ SQLAlchemy 2.0.55 + Python 3.14 跑通行级版本快照：自动生成 `tasks_version` 与 `transaction` 表，insert/update 均留版本（操作码 0=插入、1=更新）。**集成要点：必须在 `declarative_base()` 前 `make_versioned()`，且 `create_all` 前调用 `configure_mappers()`**，否则 transaction 表不建（首跑必踩，已记录）。SQLite 验证通过；MySQL 属另一方言【待确认，原型期一并验证】。
- **需求适配分析**【推断】：R11 需要的是**语义化**历史（哪个方案、谁确认、为什么改、工具调用记录），Continuum 只给行级字段快照，语义部分无论如何要自建表。因此它最多替代"任务字段前后值"这一小段，收益有限。
- **结论**：**局部复用（可选增强）**。推荐主线自建 `变更记录表`（方案 + 前后快照 JSON + 确认人/时间），任务表是否叠加 Continuum 留给详细设计（D4）。

### 3.7 FastAPI Users

- **验证结果**【已验证，T4（仅装配级）】：v15.0.5 + SQLAlchemy 适配器（fastapi-users-db-sqlalchemy 7.0.0）导入与装配通过；注意其适配器为 **async SQLAlchemy**（AsyncSession），且 pip 不会自动装任何异步数据库驱动（MySQL 需另配 aiomysql/asyncmy）【已验证，依赖清单实查】。
- **维护**【已验证】：2026-03 后低频更新，社区普遍视为维护模式。
- **结论**：**备选**。若整个后端走 async 路线可局部复用；否则（推荐同步 SQLAlchemy 起步）参考 fsft 的 JWT + pwdlib 认证实现自建更简单可控。默认设计参考。

### 3.8 业务系统类（Leantime、Vikunja、Plane、OpenProject、AppFlowy、PLANKA、WeKan、Kanboard、Habitica、Kimai、ActivityWatch、Super Productivity、mochi-quest、studypilot-ai-final）

这一组的共同结论：**许可证（AGPL/GPL/无许可证/自定义）与技术栈（PHP/Go/Dart/Meteor/Angular/Firebase）双重不匹配，全部只做设计参考，零代码复制**。各自的具体参考点【除标注外为推断，基于公开资料与 README】：

| 项目 | 值得看什么（对 R 编号） | 特别说明 |
| --- | --- | --- |
| Leantime | Goal→Milestone→Task 层级与目标详情页信息组织（R2、R3） | 概念与 GoalRoute 的 Goal→Stage→Task 最接近 |
| Vikunja | 任务字段（状态/期限/优先级/筛选）与列表、看板、日历共用同一任务数据（R3、R8） | 多视图同源设计是 R8 的直接参照 |
| Plane | 周期（Cycle）与工作项调整的界面表达（R6） | 体量大，仅看页面 |
| OpenProject | 工作包依赖与变更历史展示（R11） | 系统规模远超课题，浅看即可 |
| AppFlowy | 多视图切换布局（R8） | Dart/Flutter 栈参考价值低，优先级最低 |
| PLANKA / WeKan / Kanboard | 看板列（待办/进行中/受阻/完成）与拖拽交互（R3、R8） | Kanboard 最"小"，适合参考最小看板；PLANKA 自定义许可证限制更严 |
| Super Productivity | 预计 vs 实际投入、任务工作记录与统计反馈（R4、R10） | MIT 但 Angular 栈，代码不可直接用于 React |
| Kimai | 工时条目字段与汇总口径（R4、R10） | AGPL |
| ActivityWatch | 时间线呈现（R10） | 自动采集不在范围，仅呈现方式可看 |
| Habitica | 激励设计 | 游戏化不在范围，基本放弃 |
| mochi-quest | AI 目标拆解→周期计划→动态重排的**交互流程**（R5、R6） | **无许可证，禁止复制任何代码**；其"MCP server + 外部智能体"架构与 GoalRoute 内置智能体方向不同，仅看交互 |
| studypilot-ai-final | 学习场景页面组合与演示组织（R2） | **无许可证，禁止复制任何代码**；Firebase/本地存储架构不匹配，仅看演示叙事 |

### 3.9 平台/引擎类（Dify、Windmill、Prefect、Temporal）与工具类（OR-Tools、APScheduler、aoci-code）

| 项目 | 结论 | 理由 |
| --- | --- | --- |
| Dify | 设计参考（工具运行记录、错误展示、会话界面，R5/R11） | 平台体量远超课题；许可证附加多租户/品牌条件【已验证】 |
| Windmill / Prefect / Temporal | 放弃（概念参考） | 工作流引擎对本课题的单一确认流严重过重；Temporal 还需独立服务集群。清单本就列为次要/后备 |
| OR-Tools | 放弃（预留规则接口） | 重依赖；先用简单规则排期，规则不足时再评估【清单原意如此】 |
| APScheduler | 暂不引入（deferred） | R9 的页面提醒按期限+状态计算即可；若日后做服务器主动提醒再局部复用【已验证 v3.11.3 仍在维护】 |
| aoci-code | 暂缓评估 | 非业务功能；FSL 许可证有附加限制【已验证】；仓库代码量大时再说 |

## 4. 需求映射矩阵

「●」= 主要参考/复用来源，「○」= 次要参考。只列有实际映射价值的项目。

| 需求 | 主要来源（●） | 次要来源（○） |
| --- | --- | --- |
| R1 账号隔离 | Full Stack FastAPI Template（复用其认证代码思路） | FastAPI Users |
| R2 目标模型 | Leantime | Plane、studypilot（页面叙事） |
| R3 阶段任务 | Vikunja、Leantime | PLANKA/Kanboard（看板状态） |
| R4 执行记录 | Super Productivity | Kimai |
| R5 智能体方案 | **Pydantic AI（依赖）** | Dify（记录展示）、mochi-quest（交互） |
| R6 动态调整 | mochi-quest（交互） | Leantime、Plane |
| R7 确认与写入 | 自研（fsft 事务/测试模式参考） | LangGraph（概念） |
| R8 多视图同源 | Vikunja | FullCalendar（依赖）、PLANKA/WeKan |
| R9 提醒 | 自研（期限+状态计算） | APScheduler（若做后台提醒） |
| R10 统计 | **ECharts（依赖）+ echarts-examples（片段）** | Super Productivity、Kimai |
| R11 历史追溯 | 自建变更记录表 | SQLAlchemy-Continuum（可选）、OpenProject（展示） |
| R12 跨会话 | 自研（会话历史表） | LangGraph（概念） |
| 工程骨架 | **Full Stack FastAPI Template（结构+片段）** | Ant Design Pro（页面参考） |

## 5. 可行性验证结果

全部在仓库外临时沙箱 `%TEMP%\gr-eval`（独立 venv + 独立 npm 工程）完成，**未触碰 GoalRoute 仓库任何文件**；正式开发的环境由项目负责人自行安装。

| 编号 | 验证内容 | 结果 | 关键产出/发现 |
| --- | --- | --- | --- |
| T1 | pydantic-ai 2.60.0（Python 3.14）：安装、TestModel 类型化工具调用、结构化输出解析 | **通过** | 无需 API key 即可开发测试智能体逻辑；完整包依赖重，建议 `pydantic-ai-slim` |
| T2 | SQLAlchemy-Continuum 2.0.0 + SQLAlchemy 2.0.55：行级版本快照 | **通过（修正后）** | 必须先 `make_versioned()` 再建模型、`configure_mappers()` 后再 `create_all()`，否则 `transaction` 表缺失 |
| T3 | LangGraph 1.2.17：`interrupt()` 暂停 + MemorySaver 恢复 | **通过** | 确认流机制可用；但是否引入取决于架构决策（推荐暂不） |
| T4 | fastapi-users 15.0.5：装配级导入 | **通过（仅导入级）** | 异步适配器、不自动装 DB 驱动；运行时流程未验证 |
| T5 | 前端基线组合：Vite 7 + React 19 + TS 5.9 + antd 6.6.7 + @fullcalendar/react 7.1.3 + echarts 6.1.0 | **通过** | `tsc -b && vite build` 成功（2172 模块，15s）；FullCalendar v7 新 API/新包结构实测确认；antd6 与 pro-components 不兼容实测确认 |
| T6 | full-stack-fastapi-template 0.12：浅克隆结构检查 | **完成（未运行）** | 后端结构/认证/测试/compose 可借鉴；PostgreSQL+SQLModel+Radix 前端三处与基线偏差；**整套 compose 启动未验证** |

**未验证/待原型期验证**：真实大模型供应商下的 Pydantic AI 多步工具调用（需 key）；FullCalendar v7 运行时拖拽与事件渲染；Continuum 在 MySQL 方言下的行为；fsft 认证代码改造后在 MySQL 上的运行；Playwright E2E 在本机的可行性。

## 6. 复用策略结论（每项目一行）

复用级别定义：**依赖复用**（作为第三方依赖引入）＞ **局部复用**（复制/改造特定代码片段，须许可证允许）＞ **设计参考**（只看设计，零代码）＞ **放弃**。

| 项目 | 级别 | 一句话理由 |
| --- | --- | --- |
| pydantic-ai | **依赖复用** | 智能体层核心，T1 已验证；用 slim 版减依赖 |
| @fullcalendar/react v7 | **依赖复用** | 日历唯一选择，T5 已验证；v6 作回退 |
| echarts / antd | 依赖复用 | 基线本身即依赖；v7 已验证组合构建 |
| Full Stack FastAPI Template | **局部复用 + 结构范本** | 后端骨架/认证/测试/compose 片段（MIT）；整体起点不可行 |
| SQLAlchemy-Continuum | 局部复用（可选） | 行快照可选增强；主线自建语义化变更表 |
| FastAPI Users | 备选 | 维护模式 + async 适配器；默认参考 fsft 自建认证 |
| APScheduler | 暂缓（deferred） | 页面计算提醒已够；后台提醒立项再评估 |
| LangGraph | 设计参考（后备依赖） | 确认流应在应用层；图编排过重但机制已验证 |
| Ant Design Pro | 设计参考 | Umi 与 Vite 基线不符；pro-components 与 antd6 冲突 |
| Leantime / Vikunja / Plane / OpenProject / Kimai / AppFlowy | 设计参考 | AGPL/GPL：只看设计，禁止复制代码 |
| PLANKA / WeKan / Kanboard | 设计参考 | 看板交互；PLANKA 自定义许可证更严 |
| Super Productivity / ActivityWatch | 设计参考 | 投入统计与时间呈现 |
| Habitica | 放弃 | 游戏化不在范围 |
| Dify / Windmill / Prefect / Temporal | 放弃（概念参考） | 平台体量与课题严重不匹配 |
| OR-Tools | 放弃（预留规则接口） | 简单规则优先 |
| mochi-quest / studypilot-ai-final | 设计参考（**无许可证，禁复制代码**） | 只借鉴交互流程与演示叙事 |
| aoci-code | 暂缓 | 非业务功能，FSL 限制 |

## 7. 整合策略比较与推荐

| 策略 | 描述 | 优点 | 缺点 | 结论 |
| --- | --- | --- | --- | --- |
| A. 自研骨架 + 依赖/片段级复用 | 按 v7 基线自建 monorepo 骨架；引入 pydantic-ai(-slim)、FullCalendar、ECharts、antd；从 fsft（MIT）移植认证/配置/测试/compose 片段；AGPL 项目只看设计 | 完全匹配基线与论文叙事（自研系统+明确引用）；复杂度可控；每一步可测试 | 认证、部署等需自己组装（有 fsft 片段兜底） | **推荐** |
| B. 以 fsft 为起点整体改造 | fork v0.12，换 MySQL、加业务模块、前端换回 AntD | 登录/部署/测试脚手架现成 | 三处基线偏差叠加改造（PostgreSQL→MySQL、SQLModel 取舍、前端 Radix→AntD 重写）；理解别人的代码 + 持续合并上游的隐性成本 | 不推荐整体；其价值已并入 A 的片段复用 |
| C. 二开现成管理系统（Leantime/Vikunja/Plane） | 在成熟系统上加智能体 | 功能全面现成 | 许可（AGPL）与技术栈（PHP/Go）双重不符；双数据源违背"智能体读同一业务数据"核心设定 | 放弃 |
| D. 平台化智能体（Dify/LangGraph 重用） | 用平台承载智能体流程 | 编排/监控现成 | 与"后端校验+事务写入+用户确认"的受控流程冲突；平台依赖重 | 放弃；LangGraph 留作后备 |

**推荐方案 A**，与清单"落地顺序"（先业务基础→多视图→智能体方案→确认写入→案例验证）一致。理由：课题的核心卖点（R5–R7、R11 受控智能体流程）本来就无现成开源实现可搬，必须自研；其余部分（认证、日历、图表、看板交互）用 A 的方式已获得足够的"已验证"支撑，风险最低、最适合个人毕业设计的可维护性要求。

## 8. 主要风险与待确认问题

**风险**（按影响排序）：

1. **FullCalendar v7 大版本切换期**：新 headless 引擎、新包结构、Temporal polyfill 均为近期变化【已验证】；构建已通过但运行时交互（拖拽改期限等）未测。缓解：原型期第一周实测；不行退 v6。
2. **antd 6 vs pro-components 二选一**【已验证冲突】：影响表格/表单开发效率。缓解：先用 antd 6 原生组件，多数毕设页面够用。
3. **pydantic-ai 高频迭代**：v2.x 周发版，API 可能变动。缓解：requirements 锁定次版本，升级单独提交。
4. **Python 3.14 较新**：本次核心库全兼容【已验证】，但 MySQL 驱动（pymysql 等）与个别工具需原型期确认。
5. **真实模型下多步工具调用稳定性**（对应 project-brief 风险表）：T1 只验证了机制；缓解：工具保持只读、方案结构化、失败路径进 pytest。
6. **许可证合规**：AGPL/GPL/无许可证项目零复制；论文中如实记录借鉴来源（清单"使用边界"要求）。
7. **双数据源反模式**：任何借鉴不得导致看板/日历维护任务副本（AGENTS.md 业务约束）——设计评审时盯住。

**待项目负责人决策**：

- D1：ORM 形态——纯 SQLAlchemy 2.0 + Pydantic 分离模型（贴基线字面、Continuum 友好）vs 跟随 fsft 用 SQLModel（少写一层，但基线表述偏差）。**建议前者**。
- D2：antd 6（原生组件）vs antd 5 + pro-components。**建议 antd 6**。
- D3：智能体模型供应商（C4 未定）——Pydantic AI 对主流供应商均适配，可在原型期用任一有额度的先跑通，正式阶段再定。
- D4：任务表是否叠加 SQLAlchemy-Continuum。**建议主线自建语义化变更表，Continuum 暂缓**。
- D5：本报告 §6/§7 的推荐若获认可，应在 `docs/decisions/` 建第一条 ADR（复用策略与依赖清单），并把上述"依赖复用"项写入正式依赖清单。

**决议（2026-10-24）**：D1–D4 已由项目负责人确认按上述建议执行（D1 纯 SQLAlchemy、D2 antd 6、D3 原型期定版+配置化接入、D4 自建变更记录表）；决策记录见 `docs/decisions/0001-stack-and-reuse-decisions.md`。系统架构设计文档由项目负责人另行编写。

## 附录 A：验证环境与命令

- 环境：Windows 10 (22631) / Git Bash；Python 3.14.0（系统级，沙箱内独立 venv）；Node v24.16.0 + npm 11.13.0；git 2.51.1；Docker 29.6.1（本次未动用）。
- 沙箱位置：`%TEMP%\gr-eval`（仓库外，用后可删；正式开发环境由项目负责人自行安装虚拟环境）。
- Python 侧：`pip install pydantic-ai sqlalchemy-continuum langgraph "fastapi-users[sqlalchemy]"` 后运行 4 个脚本（TestModel 智能体 / Continuum 版本快照 / LangGraph interrupt+resume / fastapi-users 导入装配）。
- 前端侧：手写最小 Vite+React+TS 工程 + `antd@6 @fullcalendar/react@7 echarts@6 temporal-polyfill`，`npm run build`（tsc 类型检查 + vite 构建）。
- 元数据：GitHub REST API（repos、license、readme、releases/latest）与 npm registry（version、peerDependencies）于 2026-10-24 实查。

## 附录 B：与清单（v7）的差异说明

本评估未推翻 `docs/GitHub参考项目清单_v7.md` 的任何定位，仅补充了实证：许可证核实、v7 生态版本现状（FullCalendar 7、antd 6、pro-components 冲突、fsft 前端栈迁移）、以及 6 项可行性验证。若后续清单更新版本，以实际仓库状态为准复核本文表格。
