# 可访问性闭环（2026-11-14）

## 环境与方法

- 被测环境：`http://127.0.0.1:8080`，nginx 容器 `goalroute-frontend` 挂载本工作区 `frontend/dist`，API 走真实 backend（SQLite/Postgres 真实数据，演示账号 `demo@goalroute.dev`）。
  - 说明：8080 原挂载点为另一个检出目录，本次已用本仓库 `docker-compose.yml` 重建该前端容器，使其提供本工作区构建产物；其余 4 个容器未动。
- 构建：`cd frontend && $env:VITE_DATA_SOURCE="api"; npm run build`
- 浏览器：headless Chrome（CDP，1440×900，`Emulation.setFocusEmulationEnabled`），未引入 Playwright/Puppeteer。
- 规则集：axe-core，标签 `wcag2a, wcag2aa, wcag21a, wcag21aa, best-practice`，同时输出 `violations` 与 `incomplete`。
- 依赖：`axe-core` 以 `devDependency` 精确版本加入 `frontend/package.json`（仅扫描脚本读取本地 `axe.min.js` 注入，不进入应用包）。

复跑：

```powershell
cd docs/testing/evidence/2026-11-14/a11y
$env:THEME="dark";  $env:OUT_DIR="$PWD\after"; node axe-scan.mjs
$env:THEME="light"; $env:OUT_DIR="$PWD\after"; node axe-scan.mjs
# 补充页（用户点名的表单页，不在十页矩阵内）
$env:THEME="dark"; $env:ONLY="goal-new,settings-model"; $env:OUT_DIR="$PWD\after-extra"; node axe-scan.mjs

$env:THEME="dark";  node keyboard-scan.mjs
$env:THEME="light"; node keyboard-scan.mjs
```

## 修复前后对比（violations 命中节点数）

十页 × 浅/深，两轮脚本、同一构建入口、同一真实数据。

| 页面 | 深色 前 → 后 | 浅色 前 → 后 |
| --- | --- | --- |
| 登录 `/login` | 7 → 0 | 8 → 0 |
| 目标列表 `/goals` | 4 → 0 | 11 → 0 |
| 目标详情 `/goals/:id` | 14 → 0 | 20 → 0 |
| 看板 `/goals/:id/board` | 7 → 0 | 23 → 0 |
| 任务表 `/goals/:id/tasks` | 16 → 0 | 28 → 0 |
| 执行记录 `/goals/:id/execution` | 8 → 0 | 14 → 0 |
| 方案预览 `/goals/:id/planning` | 7 → 0 | 13 → 0 |
| 日历 `/goals/:id/calendar` | 21 → 0 | 27 → 0 |
| 方案历史 `/goals/:id/proposals` | 7 → 0 | 13 → 0 |
| 会话记录 `/goals/:id/sessions` | 7 → 0 | 13 → 0 |
| **合计** | **98 → 0** | **170 → 0** |

补充页（仅修复后扫描）：`/goals/new`、`/settings/model` 深浅均 0。

规则维度（修复前）：

| 规则 | impact | 命中节点 | 处理 |
| --- | --- | --- | --- |
| `color-contrast` | serious | 浅色 78 个（看板 16、日历 19、任务 12 等） | 只微调 token 到刚过 4.5:1 |
| `label-content-name-mismatch` | serious | 深 18 / 浅 18 | 去掉与可见文字不一致的 `aria-label`，改用内容 + `sr-only` |
| `list` / `listitem` | serious | 每页 1 + 2~4 | 面包屑 `ol > li` 结构修正 |
| `landmark-unique` | moderate | 每页 1 | 两处面包屑导航、两处 `aside` 给唯一名称 |
| `landmark-one-main` / `region` | moderate | 登录页 1 + 6、内页 1 | 登录页补 `<main>`；命令面板 `DialogHeader` 移入 `DialogContent` |

## 具体修复

1. **表单 label 关联**：`/settings/model`、`/goals/new`、执行记录表单本来就是 `Label htmlFor` + `id` 配对，axe 无 `label` 违规；仅给目标列表搜索框补 `aria-label="按标题筛选目标"`（原来只有 placeholder）。模型配置页只加了一个 `aria-label`，未动交互逻辑。
2. **图标按钮 `aria-label`**：任务表操作列（编辑/取消）已有 `aria-label`，本轮把行复选框从 `选择 <uuid>` 改为 `选择<任务标题>`（`DataTable.rowSelection.rowLabel`）。
3. **排序与分页/筛选**：`DataTable` 表头 `th` 已输出 `aria-sort`，排序按钮、`显示列` 下拉、搜索框、分页按钮均有可访问名；本轮只把「选择要显示的列」改成「选择显示列」，消除 aria-label 与可见文字不一致。
4. **状态胶囊**：四态都有文字（待办/进行中/受阻/已完成），颜色不是唯一信息通道；未改语义，仅修对比度（见下）。
5. **焦点可见性**：全站 10 页 Tab 遍历，81 个（任务表）等所有 Tab 停靠点均 `:focus-visible` 且存在 outline/box-shadow，无一被 `overflow` 裁切；3 页截图见下。
6. **面包屑**：`ol` 的直接子节点由 `<span>` 包裹改成 `li` 平级（`Fragment`）；页内面包屑不再把分隔符 `li` 嵌进 `li`。
7. **登录页**：外层容器改为 `<main>`，同时消除 `landmark-one-main` 与 6 处 `region`。
8. **命令面板**：`DialogHeader`（`sr-only` 标题/描述）从 `DialogContent` 外移入内部，关闭时不再残留在无障碍树里。

### 对比度只做「刚好达标」的 token 微调（浅色）

| token / 位置 | 原值 → 新值 | 实测 |
| --- | --- | --- |
| `--muted-foreground` | `#737373` → `#6b6b6b` | 进度条文字 `#efefef` 上 4.12 → 4.63；登录副标题 4.31 → 4.74 |
| 侧边栏分组标题 | `text-muted-foreground/80` → 100% | 3.23 → 4.74 |
| `--accent-strong` | `#2563eb` → `#1f5fd8` | 「进行中」胶囊 4.35 → 4.80；目标卡徽章 4.48 → 4.94 |
| `--gr-cal-outside-fg`（浅） | `#8b8b8b` → `#737373` | `#fafafa` 上 3.26 → 4.54 |
| `--gr-cal-outside-fg`（深） | `#6b7280` → `#757e8f` | `#0b0d10` 上 4.02 → 4.76 |
| 跨月事件 `opacity` | `0.45` → `0.85` | 浅 2.09 → 4.98，深 3.23 → 8.1 |

未重做配色，未改布局与交互。

## 全站键盘遍历（1440×900，浅深各一轮）

| 页面 | 可聚焦元素（静态计数） | 实际 Tab 停靠 | 焦点陷阱 | Esc 关命令面板 |
| --- | --- | --- | --- | --- |
| 登录 | 4 | 4 | 无 | 不适用（无浮层） |
| 目标列表 | 23 | 20 | 无 | 可关闭 |
| 目标详情 | 34 | 33 | 无 | 可关闭 |
| 看板 | 43 | 43 | 无 | 可关闭 |
| 任务表 | 81 | 81 | 无 | 可关闭 |
| 执行记录 | 33 | 37 | 无 | 可关闭 |
| 方案预览 | 25 | 25 | 无 | 可关闭 |
| 日历 | 27 | 27 | 无 | 可关闭 |
| 方案历史 | 25 | 25 | 无 | 可关闭 |
| 会话记录 | 25 | 25 | 无 | 可关闭 |

- 焦点顺序：跳转链接 → 侧边栏（折叠、搜索、导航分组）→ 顶栏面包屑/主题/账号 → 主内容（工具条 → 表格/卡片 → 分页）。
- 焦点陷阱：任务编辑弹窗内连续 Tab 12 次均停留在弹窗内；Esc 关闭后焦点回到触发按钮（`focusReturnedToTrigger: true`）。
- 无「只有焦点框不可见」的情况：所有停靠点 `outline` 或 `box-shadow` 至少一项存在；`clipped` 为 0。
- 静态计数与实际停靠数的差异（目标列表 23/20、执行记录 33/37）来自遍历过程中卡片重渲染/异步加载导致的节点增减，不是跳过或陷阱。

焦点可见取证（每页取第 34/36/24 个停靠点）：

- `focus-tasks-dark.png`：任务表「进行中」状态胶囊，焦点环完整，未被表格横向滚动容器裁切
- `focus-board-dark.png`：看板卡片标题行内编辑按钮，焦点环完整
- `focus-calendar-light.png`：日历「上月」按钮，焦点环完整

（对应浅色版本 `focus-tasks-light.png`、`focus-board-light.png`、`focus-calendar-light.png` 一并入库。）

## 未修复项与原因

- `incomplete` 中只剩 axe 无法自动判定的项目（如背景图上的文字、自定义控件角色推断），无 `violations`；未为消除 `incomplete` 而改结构。
- 目标列表静态可聚焦数（23）与实际 Tab 停靠（20）存在 3 个差值，已确认是遍历期间卡片异步重渲染造成，不是 `tabindex` 错误或焦点丢失。
- 未给表格横向滚动容器做额外的 `scroll-padding`：当前 1440/1280 下焦点环未被裁切，无证据表明需要。
- 未改任何视觉层级、间距或配色方案；未改 `/settings/model` 的交互逻辑。

## 产物

- `before/axe-dark.json`、`before/axe-light.json`
- `after/axe-dark.json`、`after/axe-light.json`
- `after-extra/axe-dark.json`、`after-extra/axe-light.json`
- `keyboard-dark.json`、`keyboard-light.json`
- `axe-scan.mjs`、`keyboard-scan.mjs`
- `focus-{tasks,board,calendar}-{dark,light}.png`
