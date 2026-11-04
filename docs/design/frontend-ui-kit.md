# 前端界面套件（UI Kit）

> 状态：**草案，待评审**。作者：GoalRoute 前端。日期：2026-11-03。
>
> 范围：2026-11-13 软件原型的界面套件。规定技术栈、Ant Design Pro 式页面骨架该如何用已批准组件落地、可复用组件、五条界面验收门，以及明确不要重造的部分。信息架构、路由清单和 Mock 约定见 [`frontend-ia.md`](frontend-ia.md)。
>
> 本稿不搭建 `frontend/`，不新增依赖，不修改 ADR、冻结契约或准入门。真实确认应用（Confirm Apply）、正式 Alembic 迁移、Proposal 持久化仍为 **BLOCK**。

## 1. 依据与边界

- 技术基线：React、TypeScript、Vite、Ant Design 6、FullCalendar 7、ECharts 6（`docs/00-project-brief.md` §5，ADR-0001 D2，`docs/architecture.md` §7）。评估 T5 已验证的组合是 Vite 7 + React 19 + TypeScript + antd 6 + `@fullcalendar/react` 7 + echarts 6。脚手架时再按当时 registry 锁定补丁版本，本稿不改版本基线。
- 页面模式：先对照 [ant-design-pro](https://github.com/ant-design/ant-design-pro) 的后台布局（侧栏、顶栏、内容区、列表页、表单页），再用 Ant Design 6 基础组件实现。下文若写 PageContainer、ProTable、ProForm、ProLayout，只是在指这些页面结构，不是安装目标。整仓 fork ant-design-pro、引入 Umi，都不在范围内。依据：[`docs/ai/GOVERNANCE.md`](../ai/GOVERNANCE.md) §5、ADR-0001 D2。
- **已批准的前端依赖只有 Ant Design 6 基础组件、FullCalendar 7、ECharts 6。** `@ant-design/pro-components` 不是已批准依赖。脚手架不安装该包，也不为了该包把 antd 降到 5。组件清单的「来源」列不写这个包名。
- 会话气泡可以参考 ProChat 的消息排列，用 antd 列表薄封装。不安装 `@ant-design/pro-chat`。聊天区只展示生成过程与说明文字，不承担确认应用，也不把模型原文当成正式任务。
- 方案预览、差异和确认条遵循冻结契约 [`01-proposal-and-apply-contract.md`](01-proposal-and-apply-contract.md) §7，以及 [`frontend-ia.md`](frontend-ia.md) 的 Mock 约定。
- 界面验收门借鉴 [plugin87/ux-ui-agent-skills](https://github.com/plugin87/ux-ui-agent-skills) 的不可协商检查，并改写成 Ant Design 令牌上的五条。该仓库自述一套客观门禁（公开说明里的条数约为 50；任务材料中亦有 52 的说法，本稿不把未在本仓库点收的条数写成已核对事实）。**当前不把该套件接入 CI。**

## 2. 应用壳

原型使用 Ant Design Pro 式应用壳，全部由 antd 6 组装：

| 区域 | antd 6 落点 | 行为 |
| --- | --- | --- |
| 侧栏 | `Layout.Sider` + `Menu` | 分组见信息架构文档。窄屏收成抽屉，不把菜单挤进内容区造成横向滚动。 |
| 顶栏 | `Layout.Header` | 当前演示用户、退出。不放第二套主导航。 |
| 内容 | `Layout.Content` 上的页容器 | 标题、面包屑、一个主操作、正文。页容器用 antd 薄封装，不复制 ant-design-pro 源码。 |
| 主题 | `ConfigProvider` | 只改 Ant Design 主题令牌。不平行维护第二套色板、间距或字号。 |

目标详情页的主视觉是一块进度摘要（见 §3 的 `GoalProgressSummary`），加上进入任务、执行或方案预览的入口。详情页不并列四张等权的统计英雄卡。统计图留在可选的 `/dashboard` 桩里。

## 3. 不要重造，以及允许的自研组件

布局、表格、表单、菜单、日期选择、图表、日历、聊天气泡都用下表中的现成能力。业务组件只做薄封装：字段、空态、校验文案和契约状态，不重写控件交互。

| 组件 | 来源 | 用途 |
| --- | --- | --- |
| 应用壳、侧栏、顶栏、菜单 | antd `Layout` / `Menu` | 全站导航与内容区，结构参考 ant-design-pro 侧栏布局 |
| 页容器、面包屑、页级主按钮 | antd `Breadcrumb` / `Button` / `Flex` | 标题、面包屑、每页一个主操作 |
| 目标列表、任务列表 | antd `Table` | 筛选、分页、工具栏与行内状态 |
| 新建目标、编辑任务、执行记录字段 | antd `Form` | 字段分组与底部提交条 |
| 主按钮、次按钮、危险按钮 | antd `Button` 的 primary / default / danger 语义 | 见 §4 门 1 |
| 日期与期限 | antd `DatePicker` | 目标截止日、任务 `dueDate` |
| 反馈 | antd `Alert` / `Modal` / `message` | 待审、冲突、模拟结果 |
| 会话消息 | antd 列表 | 生成状态与说明。不承担确认 |
| 日历 | `@fullcalendar/react` 7（按 ADR 从子路径引入插件，并带 `temporal-polyfill`） | 11-13 可只做只读薄桩 |
| 统计图 | echarts 6 | 可选仪表盘占位，不自绘图表库 |

允许新写的业务组件只有下面五个。它们组合 antd，不替换 antd 的按钮、表单或表格。

> **2026-11-04 口径裁定**：本稿「五个自研组件」上限由新规范 [`07-component-specifications.md`](07-component-specifications.md) 的 10 个组件规格取代（见 #101、#106 验收清单 A11–A13）；本稿其余约束（只用 antd 6 / FullCalendar 7 / ECharts 6，不引入 pro-components、Umi 或新依赖）不变。旧文保留不改，仅加本句指向。

| 组件 | 职责 |
| --- | --- |
| `PendingProposalBanner` | 在方案仍待审时固定显示「待审建议，尚未生效」。模拟确认或拒绝之后才按 [`frontend-ia.md`](frontend-ia.md) 收起。 |
| `ProposalDiffView` | 只渲染服务端形状的 `diffs`：`operation`、`before`、`after`、`fieldChanges`、`reason`。本地未重算的草稿不得画成差异。遗漏已有阶段或任务时显示结构错误，不静默补 `KEEP`。原型期不提供 `DELETE` 行操作。 |
| `ConfirmApplyBar` | 放置拒绝与「确认并应用（原型模拟）」。11-13 的确认只走 Mock 约定；组件接口预留禁用态，正式接入前不得调用确认 API。真实写入语义保持关闭，并在按钮旁写明仍为 BLOCK。 |
| `GoalProgressSummary` | 用同一份目标、任务和执行记录显示进度与投入对照。不单独维护一份进度副本。统计公式未批准时标注演示占位。 |
| `ExecutionLogForm` | 记录实际分钟、完成内容或受阻原因，以及记录时间。文案不得写成系统已验证现实学习成果。 |

## 4. 五条 11-13 界面验收门

每条都用 Ant Design 已有语义完成。检查方式在原型阶段是人工走查；将来若写脚本，也只覆盖这五条，不把上游 50 余条门禁原样接进 CI。通过标准针对 [`frontend-ia.md`](frontend-ia.md) 中的必做页。

### 门 1：意图与令牌

- **检查**：人工查看目标、任务、执行和规划页上的全部按钮与图标按钮。
- **通过**：破坏性动作（放弃方案、清空演示数据，以及将来若出现的删除）使用 danger，不用蓝色 primary。每个视口里承担「前进」的主按钮只有一个 primary，其余为 default 或文字按钮。颜色来自 `ConfigProvider` 令牌，页面不另写一套主色。

### 门 2：焦点层级

- **检查**：人工打开目标详情、规划页和新建目标页，先看折叠侧栏后的首屏。
- **通过**：每页有一个主标题对应的主动作或一块主摘要。详情页的进度摘要是主块；规划页的差异表是主块，确认条附着其上。页面上不出现四张等大、等色、等权重的英雄卡。

### 门 3：对比度与交互状态

- **检查**：人工在 resting、hover、focus、disabled 四种状态下看正文、按钮、表单和横幅。原型不要求自动化对比度脚本。
- **通过**：正文与按钮标签在默认主题下达到 WCAG 2.2 AA 的意图（普通文字对比度约 4.5:1，大字与图标约 3:1）。disabled 仍能读出标签，且与可点状态可区分。focus 使用组件库可见轮廓，样式表不得去掉 `outline`。

### 门 4：目标尺寸与键盘

- **检查**：人工用键盘从登录走到规划页的模拟确认，并用浏览器量度可点控件外框。
- **通过**：按钮、菜单项、日期选择和表格行内动作的可点区域不小于 24×24 CSS 像素。Tab 顺序跟随视觉顺序，焦点始终可见。规划页的横幅、差异表、编辑区和确认条都可以 Tab 进出；不把焦点困在聊天区或无关闭途径的浮层里。`Modal` 若打开，须能用 Esc 关闭并把焦点还回触发控件。

### 门 5：待审与正式可分，且窄屏可用

- **检查**：人工在约 320–375 CSS 像素宽打开必做页；在规划页同时看正式任务区与待审区。
- **通过**：待审方案页面上能直接读到「待审建议，尚未生效」，且该句在模拟确认前不会被正式进度区替代。正式任务区不把未确认的 `after` 显示成已生效。必做页不出现页面级横向滚动；表格若过宽，只在表格容器内滚动。侧栏在该宽度下改为抽屉。

## 5. 非目标

- 不实现真实 Confirm Apply，不调用 `POST /api/v1/proposals/{proposalId}/confirm`，不把本地模拟写成正式回读。
- 不 fork ant-design-pro 整仓，不引入 Umi，不安装 `@ant-design/pro-components` 或其他 `@ant-design/pro-*` 包。这些都不是已批准依赖。
- 不建立另一套设计系统、不引入平行 token 文件、不把上游技能包的 DTCG 令牌搬进仓库。
- 界面文案、空态、按钮和横幅不使用 emoji。
- 不把看板、提醒阈值、统计公式或外部日历同步提前做成 11-13 的交付承诺。

## 6. 评审如何核对本稿

- [ ] 状态头为草案、作者 GoalRoute 前端、日期 2026-11-03，且写明 Confirm Apply 仍为 BLOCK。
- [ ] 组件来源只有 antd 6、FullCalendar 7、ECharts 6 和 §3 列出的五个自研组件；没有把 Pro 包写成已批准依赖。
- [ ] 「不要重造」覆盖布局、表格、表单、菜单、聊天气泡、日期、图表、日历。
- [ ] 验收门恰好五条，每条有名称、人工检查方法和通过标准，并映射到 danger / primary / default 与 `ConfigProvider`。
- [ ] 方案区要求服务端形状的差异、待审文案，以及确认条的模拟与真实语义分离。
- [ ] 非目标包含：无真实确认写入、不整仓 fork、无第二套设计系统、界面无 emoji、BLOCK 保持。
- [ ] 信息架构与路由不在本稿另列一套，避免和 [`frontend-ia.md`](frontend-ia.md) 分叉。

## 7. 合并之后

本稿与信息架构文档合并后，下一步才是按两份文档搭建 `frontend/` 的 Mock 骨架。脚手架只用 ADR-0001 与 GOVERNANCE §5 已批准的 Ant Design 6 基础组件、FullCalendar 7 和 ECharts 6，并遵守决策日志里的 BLOCK：可以有本地模拟确认，不能有正式确认写入。
