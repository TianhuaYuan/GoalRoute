# PR-C 收口清单：重复实现清点与收敛方案

- 日期：2026-11-15
- 代码树：清点时 `main` = `61d5298`；PR-B1（`2372bb1`）先合入后，本文按 `main` = `27b25cb` 复核行号
- 行号漂移：PR-B1 只改了 `DataTable.tsx`（+8 行）与 `TasksPage.tsx`（+1 行），其余文件行号不变；下文已换成当前 main 的行号
- 范围：`frontend/src`（React 19 + Tailwind 4 + shadcn），只清点与给方案，**未改任何代码**
- 方法：`Grep` 全量匹配 + 逐文件核对；行号以当前工作区为准
- 旧数字来源：批评稿（基于更早的树）。本文件第 0 节先对账，不迁就旧值

## 0. 与批评稿对账

| 类别 | 批评稿 | 现在 | 结论 |
| --- | --- | --- | --- |
| 卡片 | 5 套 | **3 套**（`.gr-card` / shadcn `Card` / 手写 surface） | 旧数把同一 `.gr-card` 的不同内边距写法算成了多套 |
| 空态 | 4 套 | **1 个共享组件**（`EmptyState`，3 variant）+ **4 处手写三段式** | 旧数把每个手写空态当一套；组件侧已收敛 |
| 状态 | 6 套 | **1 个组件族**（`StatusTag.tsx` 5 个导出）+ **1 处颜色表复制** | 旧数把徽章/圆点/选择器分开计数 |
| 进度条 | 4 套 | **6 处**（5 处在用 + 1 处未被引用） | 旧数漏了 Dashboard 的两条迷你条与未使用的 `MetricAnchor` |
| 表格 | 4 套 | **4 套** | 数字一致，但四种语义各不相同（见 §7） |
| 圆角 | 6 种 | **9 个数值档**（1/2/3/4/5/6/8/10 + full） | 旧数只数了 token，没数 `rounded-[Npx]` 任意值 |
| 按钮 | 4 档 | 定义 **6 variant / 8 size**，实际用 **4 variant / 5 size** | 旧数按「实际用到」计数，定义层比旧数多一半 |
| 页头 | 3 种 | **2 种**（`PageContainer` + 登录页自绘）；AppShell 顶栏不算页头 | 旧数把全局顶栏也算成一种页头 |
| 面包屑 | 2 套 | **1 个原语 + 2 个渲染点**，且两处**同时渲染** | 数字一致，但性质是「真重复」，不是「两套实现」 |

## 1. 卡片

| 实现 | 位置 | 使用者 | 关键差异 |
| --- | --- | --- | --- |
| `.gr-card` | `index.css:442-450`；交互态 `452-461` | 5 处：DataTable(`DataTable.tsx:237`)、Dashboard(`DashboardPage.tsx:299`)、Execution(`ExecutionPage.tsx:262`)、Goals(`GoalsPage.tsx:334`)、Tasks(`TasksPage.tsx:508`) | 1px `--gr-card-border` + `--gr-shadow-card` + 150ms 过渡；**不含圆角与内边距**，由调用方各自补 |
| shadcn `Card` | `components/ui/card.tsx:4-15` | Login(`LoginPage.tsx:63`)、ModelSettings(`ModelSettingsPage.tsx:247,384`)、Dashboard(`DashboardPage.tsx:299`，与 `.gr-card` 叠加) | `rounded-xl` + `py-5` + `shadow-sm` + `gap-3`，带 Header/Content/Footer 语义槽 |
| 手写 surface | `components/GoalProgressSummary.tsx:64` | 目标详情、任务页共用进度摘要 | `rounded-lg border-[--gr-hairline] bg-[--gr-surface] p-5`，**无阴影**，与 `.gr-card` 视觉差一档 |

调用方各自补的圆角/内边距共 4 种组合：`rounded-lg p-5`、`rounded-xl py-0 p-0`、`p-5`、`p-3`。

**应保留**：`.gr-card` 作为数据卡片标准件。依据：使用面最广（5 处，含 DataTable 这一全站表格基座）、带 hover/focus 交互态、颜色全部走 `--gr-*` token、与 `index.css` 里「12 M5 修订」的 elevation 规则一致。
**收敛动作**：把 `ui/card.tsx` 的基类改为引用同一组 token（或直接 `@apply gr-card` 等价写法），统一圆角与内边距进 `.gr-card`；`CardHeader/Content/Footer` 保留给表单/登录。
**代价**：改 2 个文件（`index.css`、`ui/card.tsx`）+ 5 个调用点去掉重复的 `rounded-*`/`py-*`；净删约 12 行。**行为差异**：登录卡片与模型配置卡片会从 `rounded-xl` 变 `rounded-lg`，需视觉确认（属有意统一）。

## 2. 空态

| 实现 | 位置 | 规模 |
| --- | --- | --- |
| `EmptyState` | `components/EmptyState.tsx:28` 起（variant `no-data` / `no-result` / `error`，`size` `default` / `compact`，motion 180ms，`prefers-reduced-motion` 直出） | 生产调用 **24 处 / 10 页**：Goals 3、Board 3、Calendar 3、AgentSessions 3、Dashboard 2、Execution 2、GoalDetail 2、Planning 2、ProposalHistory 2、Tasks 2（另有 4 处测试） |
| 手写三段式 | `ExecutionPage.tsx:225`（最近一次投入）、`ExecutionPage.tsx:246`（表格 `locale.emptyText`）、`TasksPage.tsx:391`（空任务卡片）、`DetailSpine.tsx:128`（路线脊柱空态） | 4 处 / 3 文件，均带 `data-narrative="three-beat"` + `role="status"` |

手写处的文案结构与 `EmptyState` 的 `title/description/result` 完全同构，属于漏迁移而非新设计。

**应保留**：`EmptyState`。依据：覆盖面最大（10 页）、唯一带错误态 `role="alert"` 与减弱动效处理、`data-narrative` 契约集中在一处。
**收敛动作**：4 处改为 `<EmptyState size="compact" …/>`；`ExecutionPage.tsx:246` 传进 DataTable 的 `emptyText` 用 `bordered={false}`。
**代价**：改 3 个文件，删约 55 行、增约 18 行。**行为差异**：手写块没有图标框与入场动效，迁移后会多一个 16px 图标与 180ms 淡入；`DetailSpine` 空态在 `<ol>` 内，需要保留外层列表语义。

## 3. 状态徽章 / 状态点

| 实现 | 位置 | 使用者 |
| --- | --- | --- |
| `StatusTag` / `TaskStatusTag` / `TaskStatusSelect` / `StatusDot` / `PriorityTag` | `StatusTag.tsx:12,56`（tone 类型与映射）、`66`、`80`、`97`、`128`、`160` | Goals(`GoalsPage.tsx:342,345,347`)、Tasks(`TasksPage.tsx:279,312,344-346,542,546-549`)、Board(`BoardPage.tsx:354`)、Dashboard(`DashboardPage.tsx:565` `StatusDot`) |
| 第二份状态颜色表 | `GoalProgressSummary.tsx:22-27` `STATUS_FILL` | 目标详情/任务页的进度摘要小方块（`102` 行） |

页面里已无手写状态胶囊（`rounded-full` + 状态文字）；真正的重复是**同一组 `--gr-status-*` 变量在两个文件里各映射一次**。

**应保留**：`StatusTag.tsx`（5 个导出覆盖只读徽章、可编辑选择器、圆点、优先级）。
**收敛动作**：`GoalProgressSummary` 的 `STATUS_FILL` 改为从 `StatusTag.tsx` 导出（例如 `statusFillClass(status)`）。
**代价**：改 2 个文件，净删 4 行。**行为差异**：无。

## 4. 进度条

| # | 位置 | 形态 | ARIA |
| --- | --- | --- | --- |
| 1 | `GoalProgressSummary.tsx:71-81` | h-1.5、`rounded-[2px]`、`--gr-track` | 完整（`role`/`valuenow`/`min`/`max`） |
| 2 | `DashboardPage.tsx:332-344` | h-1.5、`rounded-full`、`--gr-neutral-bg` | 完整 |
| 3 | `DashboardPage.tsx:431-436` | h-2、`rounded-full`、`--gr-track` | 无 |
| 4 | `DashboardPage.tsx:520-524` | h-1 w-20、`rounded-[2px]` | 无 |
| 5 | `GoalsPage.tsx:356-358` | h-1、`rounded-[2px]` | 无 |
| 6 | `MetricAnchor.tsx:90-100`（`.dash-meter`） | 可选 `role="progressbar"` | 可选；**无任何页面引用**（只有测试与 CSS 注释） |

`DetailSpine.tsx:182-189` 的 `AnimatedBeam` + `<ol aria-label="路线进度">` 是阶段叙事，不是数值进度条，不计入。

**应保留**：新建 `ProgressBar` 原语（track/fill + 高度档 + `aria-label` 必填），把 1-5 收进去。
**依据**：同一结构重复 5 次，其中 3 处缺 `aria`，属可访问性缺口；高度/圆角/轨道色 4 种组合里只有 2 种是有意的（行内迷你 vs 卡片主体）。
**代价**：新增 1 个约 40 行组件，改 4 个文件、删约 45 行；`MetricAnchor` 若确认无计划使用，整文件删约 107 行。**行为差异**：3 处补上 `aria`；`rounded-[2px]` 与 `rounded-full` 需二选一（建议统一 `rounded-full`，迷你条也一致）。

## 5. 表格

| 实现 | 位置 | 用途 | 是否可合并 |
| --- | --- | --- | --- |
| `DataTable` | `components/DataTable.tsx:24-45`（契约）、`237-238`（卡壳 + 表体） | Tasks(`TasksPage.tsx:564`)、Execution(`ExecutionPage.tsx:238`)、Calendar(`CalendarPage.tsx:215`)、GoalDetail(`GoalDetailPage.tsx:368`) | 标准件：列定义 + 排序 + 行选择 + 空态 + 工具栏 + `gr-hscroll` 粘性列 |
| shadcn `Table` | `DashboardPage.tsx:467`（`ui/table.tsx`） | 统计页「状态分布」小表 | 保留：无排序/无选择，套 DataTable 会引入工具栏与分页噪音 |
| 原生 `<table>` | `ProposalHistoryPage.tsx:219` | 方案 diff 前后对照 | **不合并**：是差异展示，不是数据表 |
| 原生 `<table>` | `StyleGuidePage.tsx:54` | 字号/圆角规范示例 | **不合并**：文档示例，需要原始标签展示 |

**结论**：表格 4 套属实，但只有 `DataTable` 是「标准件」，其余三者语义不同，PR-C 不动表格。代价 0。

## 6. 圆角

实际取值（含 token 与任意值）：

| 值 | 出现次数 | 主要位置 |
| --- | --- | --- |
| 6px（`rounded-md`） | 34 / 18 文件 | 按钮、输入、浮层菜单 |
| full | 14 / 6 文件 | 徽章、圆点、进度条、头像 |
| 4px（`rounded-sm`） | 10 / 4 文件 | DataTable 行内链接、DelayedSkeleton、下拉项、Command |
| 8px（`rounded-lg`） | 7 / 7 文件 | 卡片、进度摘要、登录卡、规范页 |
| 10px（`rounded-xl`） | 4 / 4 文件 | Card、Dialog、DelayedSkeleton、Dashboard 卡 |
| `[2px]` | 4 | 3 条迷你进度条 + Tooltip 箭头 |
| `[1px]` | 2 | 进度图例小方块（GoalProgressSummary、GoalDetailPage） |
| `[3px]` | 1 | AppShell 折叠箭头 |
| `[5px]` | 2 | 分段切换滑块 |
| `[4px]` | 1 | Checkbox |
| `[10px]` | 1 | Command 面板 |
| `[inherit]` | 2 | BorderBeam、CardSpotlight |

**应保留**：`index.css` 注释已写明的 2 / 4 / 6 / 10 四档（05 T55–T58；12 §3），但 token 实际还定义了 8（`--radius-lg`）与 12（`--radius-3xl`），与注释自相矛盾。
**收敛动作**：把 1/3/5px 并入 2px 或 4px；`rounded-lg` 的 7 处统一到 8px 或 10px；删除未使用的 12px 档（`--radius-3xl`）。
**代价**：改 `index.css` token 4 行 + 约 14 处类名；净删 0 行但去重 4 个档位。**行为差异**：1→2px、3→4px、5→6px 的视觉几乎不可辨；`rounded-lg`→`rounded-xl` 会让卡片边缘更圆，需与卡片收敛同批做。

## 7. 按钮

| 项 | 实际 |
| --- | --- |
| variant 定义 | `default` / `destructive` / `outline` / `secondary` / `ghost` / `link`（`ui/button.tsx:6-31`） |
| variant 在用 | `default`、`outline`、`ghost`、`destructive`（`GoalsPage.tsx:466`、`ConfirmApplyBar.tsx:53`）；`secondary`、`link` **0 处** |
| size 定义 | `default` / `xs` / `sm` / `lg` / `icon` / `icon-xs` / `icon-sm` / `icon-lg` |
| size 在用 | `default`（隐式）、`sm`、`xs`、`icon-sm`、`icon-lg`；`lg`、`icon`、`icon-xs` **0 处** |
| 特殊按钮 | `ShimmerButton`（`ui/shimmer-button.tsx`）仅 `ConfirmApplyBar.tsx:56` 一处，承担「确认并应用」主操作 |
| 裸 `<button>` | 生产代码 **0** 处；仅测试 `theme.test.tsx:31`、`EmptyState.test.tsx:13,41` |

**应保留**：`Button` + `buttonVariants`。依据：唯一被 19 个文件、73 处使用；`asChild` 已覆盖「链接当按钮」；原生 `<button>` 已清零。
**收敛动作**：删 `secondary`、`link` 两个 variant 与 `lg`、`icon`、`icon-xs` 三个 size（共约 14 行）；`ShimmerButton` 保留并在注释里锁定「全站唯一主确认」。
**代价**：1 个文件。**行为差异**：无（删除项零引用）。旧稿「4 档」指实际使用的 4 个 variant，与定义层不冲突。

## 8. 页头

| 实现 | 位置 | 使用者 |
| --- | --- | --- |
| `PageContainer` | `PageContainer.tsx:30-89` | 31 个调用点 / 13 页（含加载态、错误态、空目标的替身页头）；支持 `headingSize`、`srOnlyTitle`、`breadcrumb`、`extra` |
| 登录页自绘 | `LoginPage.tsx:46-61` | 仅 `/login`，左侧品牌字标 + 28px 主标语 + 右侧 420px `Card`，无侧栏 |

**应保留**：`PageContainer`。依据：覆盖 13/14 页、唯一处理 `srOnlyTitle` 与 24px 让位档、面包屑与右侧操作区集中。
**收敛动作**：无。登录页是独立版式（无侧栏、无面包屑），合并会引入不适用的分支。
**代价**：0 行。

## 9. 面包屑

| 渲染点 | 位置 | 数据来源 | 显示条件 |
| --- | --- | --- | --- |
| 全局顶栏 | `AppShell.tsx:299-318` | 路由派生（`useLocation` + 叶子映射） | `hidden md:block`，≥768 常显 |
| 页内页头 | `PageContainer.tsx:45-68` | 每页手传 `breadcrumb` 数组 | 传了才渲染 |

两者共用 `ui/breadcrumb.tsx`，但**在 1440 下同时在页面顶部出现两条路径**（顶栏一条、页头一条）；本轮 1440 首屏核验时只量了 `nav[aria-label="breadcrumb"]`（顶栏那条），页内那条用的是 `aria-label="页面路径"`。

**应保留**：`ui/breadcrumb.tsx` 原语不动。
**收敛动作（需决策，不在 PR-C 自动执行）**：二选一——保留顶栏派生（零维护，但只到一级）或保留页内手传（可带业务上下文，如目标名）。建议保留页内那条、顶栏改显示当前页标题，避免两行重复路径。
**代价**：删 1 个渲染点约 20 行 + 路由叶子映射约 10 行；**行为差异**：属导航信息架构调整，必须产品确认。

## 10. 看着重复但不能合并

1. **状态徽章 vs 优先级徽章**：`TaskStatusTag` 与 `PriorityTag` 排版相同，但语义色族不同（状态用 `--gr-status-*`、优先级用 `--gr-warning/neutral`），合并会让优先级跟着状态变色，错误表达「受阻=高优先级」。
2. **空态 vs 加载态**：`EmptyState` 有 180ms 位移入场；`DelayedSkeleton` / `ConnectionBanner` 是加载，不能带入场动效，否则每次请求都「闪一下」。手写三段式里 `ExecutionPage:225` 是空态、`Styles` 无加载语义，迁移时不能顺手把骨架屏也换成 `EmptyState`。
3. **错误态 vs 空态**：`EmptyState` 的 `error` variant 不做入场（注释已写明「避免错误在动」），合并成同一动效会违背现有决策。
4. **表格 4 套**：§5 已述——`DataTable`（数据）、`ui/Table`（统计小结）、原生 diff 表、规范示例表，四种语义。
5. **`.gr-card` vs shadcn `Card`**：前者是数据卡片（有 hover/焦点态、支持 `overflow-hidden` 内嵌图表），后者是表单容器（Header/Content/Footer 槽）。可以统一视觉 token，但**不建议删掉 `Card` 的语义槽**，否则登录页/模型配置要手写三段结构。
6. **面包屑两条**：不是实现重复，是导航层级重复，属产品决策。
7. **登录页页头**：无侧栏、全屏分栏，套 `PageContainer` 会带上不属于登录页的面包屑与 `min-w-0` 布局约束。

## 11. 收敛顺序与总代价（建议）

| 顺序 | 项 | 改动文件 | 预计净删 | 风险 |
| --- | --- | --- | --- | --- |
| 1 | 状态颜色表去重 | 2 | ~4 行 | 极低 |
| 2 | 空态漏迁移 | 3 | ~37 行 | 低（多图标与动效） |
| 3 | 进度条原语 | 5 | ~5 行 + 1 新组件 | 中（补 aria 会改变可访问性树） |
| 4 | 按钮删未用枚举 | 1 | ~12 行 | 极低 |
| 5 | 卡片统一 token | 7 | ~12 行 | 中（登录页圆角变化） |
| 6 | 圆角档位收敛 | ~15 处 | 0 行 | 低（视觉微调） |
| 7 | 面包屑二选一 | 2 | ~30 行 | 高（需产品确认） |
| 8 | 表格 / 页头 | 0 | 0 | 不动 |
| — | 未使用的 `MetricAnchor` | 2（组件+测试） | ~107 行 | 需确认无计划使用 |

合计：约 12 个文件、净删 100–120 行（不含 `MetricAnchor`），无新增依赖。

## 12. 局限

- 只做静态清点，未跑视觉回归；圆角/内边距统一后的像素差需 1024/1180/1440 三档复核。
- 「使用页面」按 JSX 调用点统计，动态渲染（如 `render` 回调内）可能少计。
- `AGENTS.md` 里「字号阶梯 12/13/14/16/20/28」与 PR-A 后的代码（12/13/16/20/24/28）不一致，属文档漂移，未纳入本轮清点。
