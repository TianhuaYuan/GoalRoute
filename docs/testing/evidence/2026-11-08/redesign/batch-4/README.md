# 库优先（禁用自研）· 第 4 批

日期：2026-11-08　分支：`redesign/library-first`　基线：`main` @ `28f9f13` 之后

本批只做一件事：把「能装库就装库」落成可见结果——配色回到中性灰阶 + 单一强调色，
动效、数字、表格工具条全部换成现成组件，不再在 `index.css` 里复刻库能力。

## 1. 设计决定 → 用的哪个库 / 组件 → 文件

| 设计决定 | 库 / 组件 | 文件 |
| --- | --- | --- |
| 主题改为中性灰阶 + 单一强调色（蓝），深浅同源 | tweakcn 的 shadcn「neutral」预设 token | `frontend/src/index.css`（`--background`…`--accent-strong`） |
| 语义色不再自建色阶，`--gr-*` 只做别名 | shadcn 变量约定 | `frontend/src/index.css`（`--gr-*` 段落） |
| 路由进入/退出转场 180ms 位移 + 淡入 | `motion` 的 `AnimatePresence` + `motion.div` | `frontend/src/components/AppShell.tsx` |
| 列表行错峰 30ms（最多 8 行） | `motion` 的 `initial/animate/transition` | `frontend/src/components/DataTable.tsx` |
| 卡片悬停、看板落位 | `motion` 的 `whileHover` + `layout` | `frontend/src/pages/BoardPage.tsx` |
| 数字变化滚动 | Magic UI `number-ticker` | `frontend/src/components/MetricAnchor.tsx` |
| 数字/指标占位骨架 | shadcn `Skeleton`（`animate-pulse`） | `frontend/src/components/ui/skeleton.tsx`、`frontend/src/App.tsx` |
| 状态 / 优先级标签 | shadcn `Badge`（四态 + 三档） | `frontend/src/components/StatusTag.tsx` |
| 真实 API / 模式徽标 | shadcn `Badge` | `LoginPage.tsx`、`PlanningPage.tsx`、`ConfirmApplyBar.tsx` |
| 行选择复选框 | shadcn `Checkbox`（radix-ui） | `frontend/src/components/ui/checkbox.tsx`（新增） |
| 表格工具条：搜索 + 已选计数 + 列显隐 | shadcn-admin 的 DataTableToolbar 形态（Input / DropdownMenu） | `frontend/src/components/DataTable.tsx` |
| 任务表批量选择与「标记完成」 | shadcn-admin DataTable 选择列 | `frontend/src/pages/TasksPage.tsx` |
| 页面空态 / 失败态入场 | `motion` + 工具类（去掉 `.gr-empty` / `.gr-rise-in`） | `frontend/src/components/EmptyState.tsx` |
| 提示条（信息/警告/失败） | shadcn `Alert`，底色改中性，只用 2px 左色条 | `frontend/src/components/ui/alert.tsx` |
| 表格内文字操作 | shadcn `Button variant="link"` | `frontend/src/pages/TasksPage.tsx` |
| 操作列悬停显形 | Tailwind `group-hover` 替代 `.gr-table-actions` | `frontend/src/components/DataTable.tsx`、`frontend/src/pages/TasksPage.tsx` |
| 减少动效偏好 | `motion` 的 `useReducedMotion`（所有动效分支统一判断） | AppShell / DataTable / BoardPage / EmptyState |

保留自写 CSS 的两类：

1. 项目特有的信息可视化——路线脊柱 `spine__*`、统计锚点 `dash-*`、看板列 `board__*`、
   方案/执行页的 `planning-*`、`execution-*`、`detail-*`。
2. 少量容器约束——页面栅格、内容最大宽、表头行高。

删除的自写 CSS（都属于「库已有能力」的复刻）：

- `@keyframes` 与动画类：`gr-route-in`、`gr-row-in`、`gr-rise-in`、`gr-shimmer`、`gr-sheen`、`gr-land`
- 动效类：`gr-stagger`、`gr-interactive`、`gr-metric-flash`
- 组件类：`gr-status-tag*`、`gr-status-dot*`、`gr-priority*`、`gr-empty*`、`gr-link`、`gr-badge*`、
  `gr-skeleton*`、`gr-shimmer-bar`、`gr-table-actions`、`gr-shimmer-button__sheen`、`board__row--landed`

## 2. CSS 行数

| 指标 | 之前 | 之后 | 变化 |
| --- | --- | --- | --- |
| `index.css` 总行数 | 2477 | 1988 | **−489（−20%）** |
| 自写规则（主题 token 之后，`html,` 起算） | 2215 | 1728 | **−487（−22%）** |
| 顶层类选择器个数 | 310 | 238 | −72 |

统计口径：`(Get-Content path).Count`（`Measure-Object -Line` 不计空行，不采用）。

## 3. 验证

- `npm test`：**20 个测试文件 / 129 个用例，全绿**
- `$env:VITE_DATA_SOURCE="api"; npm run build`：`tsc -b` + `vite build` 通过
- 预览：`http://127.0.0.1:8080`（挂载 `frontend/dist`，重建即生效）

## 4. 截图

每页 1440 / 1280 / 暗色三张，共 27 张：

| 页面 | 文件前缀 |
| --- | --- |
| 登录 | `login-1440.png` / `login-1280.png` / `login-dark.png` |
| 统计 | `dashboard-*` |
| 目标列表 | `goals-*` |
| 目标详情 | `goal-detail-*` |
| 阶段任务 | `tasks-*` |
| 任务看板 | `board-*` |
| 方案预览 | `planning-*` |
| 执行记录 | `execution-*` |
| 日历 | `calendar-*` |

暗色通过 `localStorage['goalroute-theme'] = 'dark'` + 根节点 `data-theme` 生效；
1280 用同一套 token，仅收窄内容栅格。

## 5. 本批未改动

演示数据三个按钮仍收在「维护」折叠区（`details/summary`），未做任何调整。
