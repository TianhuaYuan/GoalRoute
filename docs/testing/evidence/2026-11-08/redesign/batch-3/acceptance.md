# batch-3 验收：布局 / 渲染 / 交互

- 截图目录：`docs/testing/evidence/2026-11-08/redesign/batch-3/`
- 交互证据：同目录 `interaction-keys.json`（真实 CDP 键盘/鼠标事件，非人工目测）
- 构建：`$env:VITE_DATA_SOURCE="api"; npm run build`（`tsc -b` + `vite build`）通过；`npm test` 19 文件 / 118 用例通过

## 一、布局（参考 shadcn-admin + Linear）

| # | 维度 | 参考对象 | 我们的实现（文件 + 行） | 验证方式 |
| --- | --- | --- | --- | --- |
| L1 | 侧栏展开 256 / 收起 64 | shadcn-admin `app-sidebar.tsx`（`--sidebar-width`） | `frontend/src/components/AppShell.tsx:355`（`w-[256px]` / `w-[64px]`） | `layout-alignment-1440.png` 实测 `sidebarWidth=256`；`layout-collapsed-1440.png` 实测 `sidebarWidth=64` |
| L2 | 内容最大宽 1120 | shadcn-admin content wrapper / Linear | `AppShell.tsx:492-497`（外层留白 + 内层 `max-w-[1120px]`） | 1440 实测 `innerLeft=288, innerWidth=1120`；1280 实测 `innerLeft=280, innerWidth=976`；见 `layout-alignment-1280.png` |
| L3 | 页面留白 24（1280）/ 32（≥1440） | Linear | `AppShell.tsx:493`（`px-6 min-[1440px]:px-8`） | 1280：280-256=24；1440：288-256=32（`layout-alignment-*.png` 标签） |
| L4 | 四缘两两重合 | Linear | 同上 | `layout-alignment-1440.png` 只有两条唯一竖线：`256px`=侧栏右缘+内容容器左缘；`288px`=卡片左缘+正文左缘 |
| L5 | 所有页面共用容器，不许单页写 padding | shadcn-admin `authenticated-layout.tsx` | `frontend/src/components/PageContainer.tsx:38`；9 个页面全部引用（`PageContainer` 命中 9/9） | 代码检索 + 各页截图同一左缘 |
| L6 | 区块间距 24/32、卡片内边距 16/20 | Linear | `PageContainer.tsx:38`（`mb-6`=24）；卡片统一 `p-5`（20） | 截图对照 1440/1280 |

## 二、渲染（参考 Vercel Dashboard / Stripe）

| # | 维度 | 参考对象 | 我们的实现（文件 + 行） | 验证方式 |
| --- | --- | --- | --- | --- |
| R1 | 1440×900 首屏四类信息不滚动 | Vercel Dashboard / Stripe | `frontend/src/pages/DashboardPage.tsx:193`（本周起点）、`:207`（KPI 定义）、`:276`（最近 3 条任务） | `dashboard-1440.png`：总进度 20%、逾期 2、本周投入 230 分钟、最近 3 条任务同屏可见 |
| R2 | 骨架 → 数据 → 动效；骨架尺寸与内容一致 | Stripe | `frontend/src/components/DelayedSkeleton.tsx:8/38-77`（300ms 延迟、KPI/卡片/表格三段铺） | `goals-loading-1440.png`；骨架行高 `h-12` 与任务行 `h-11` 同级 |
| R3 | 空 / 错 / 慢三态 | Stripe | `frontend/src/pages/GoalsPage.tsx:213-217`（错）、`:227/301`（空）、`DelayedSkeleton`（慢） | `goals-empty-1440.png`、`goals-error-1440.png`、`goals-loading-1440.png` |
| R4 | 长列表阈值：>50 行才虚拟化 | shadcn-admin DataTable | `frontend/src/components/DataTable.tsx:87`（全量 slice 分页）、`:180`（空态） | 演示数据 2 目标 / 9 任务，**未使用虚拟化，因为 9 行 < 50** |
| R5 | 列表错峰进场、reduced-motion 降级 | motion | `index.css:1897-1943`、`:2022-2023`；`DataTable.tsx` 的 `tbody.gr-stagger` | `tasks-1440.png` 静止帧 + `prefers-reduced-motion` 关闭动画的 CSS 规则 |

## 三、交互（参考 Linear 键盘优先）

| # | 操作 | 参考对象 | 我们的实现（文件 + 行） | 验证方式 |
| --- | --- | --- | --- | --- |
| I1 | `⌘K` / `Ctrl+K` 命令面板，可搜目标/任务/页面 | Linear command menu | `AppShell.tsx:287`（快捷键）、`:529`（任务组） | `interaction-keys.json`：`open=true, itemCount=20, hasTaskItem=true, hasTaskGroup=true`；`command-1440.png` |
| I2 | `↑` `↓` 移动、`Enter` 打开 | cmdk | `frontend/src/components/ui/command.tsx`（cmdk 原生） | 按键序列：`Ctrl+K` → `↓`×2 → `Enter`，路由变化 |
| I3 | `Esc` 关闭浮层，焦点回触发元素 | Linear | `frontend/src/pages/TasksPage.tsx:392-397`（`onCloseAutoFocus` 显式回焦） | `interaction-keys.json`：`escFocus.before="编辑"`、`dialogOpen=true`、`closed=true`、`afterFocus="编辑"` |
| I4 | `G` 后接 `B/D/T/P` | Linear 连按跳转 | `AppShell.tsx:283-306`（1200ms 窗口、输入框内忽略） | `interaction-keys.json`：`g_b=/goals/{id}/board`、`g_t=/goals/{id}/tasks`、`g_p=/goals/{id}/planning`、`g_d=/dashboard` |
| I5 | 悬停行出现「编辑/记一笔」，行高不变 | Linear | `index.css:2226-2250`（透明度切换、固定列宽）；`TasksPage.tsx:280` | `interaction-keys.json`：`opacity 0 → 1`，`height 45 → 45`，`heightUnchanged=true` |
| I6 | 行内改日期：`Enter` 保存、`Esc` 取消 | Linear | `TasksPage.tsx:36`（`InlineDueDate`）、`:235`（期限列接入） | 按键序列：点日期 → 输入 → `Enter` 保存 / `Esc` 取消；`tasks-1440.png` 可见日期为链接态 |
| I7 | 写操作乐观更新，失败回滚 + Toast | Linear | `frontend/src/api/store.tsx:227`（状态）、`:270`（字段）；页面 `toast.error/success` | 代码 + `api/store.test.tsx`；失败注入截图见「未做」 |

## 四、antd 清零与包体

- antd：`package.json` / `package-lock.json` 无 `antd`、`@ant-design` 依赖；生产代码 0 个 import、0 个 `.ant-*` 选择器。`.ant-*` 仅在 3 条测试断言中出现（断言该类节点**不存在**：`GoalDetailPage.test.tsx:219`、`PlanningPage.test.tsx:228/243`），2 处注释提到「antd 风格 API」（`theme.tsx:5`、`DataTable.tsx:10`），均不构成保留。
- 保留文件清单：**0 个**（Calendar / Execution / Login / GoalNew / ExecutionLogForm 均已换为 shadcn 组件）。
- `index.css`：**2437 行**。
- 产物（`vite build`，2026-11-08）：
  - `index-CW7r7cUu.js` 757.50 kB / gzip 242.73 kB
  - `index-C2QkAdrd.css` 95.21 kB / gzip 16.99 kB
  - `CalendarPage-CzfvdDhB.js` 248.94 kB / gzip 75.66 kB（懒加载）
  - `DashboardPage-D97J6U0U.js` 17.45 kB / gzip 5.23 kB

## 五、三条灰度复查

1. **灰度层级**：浅色 canvas `#fafafa` → surface `#ffffff` → hover `#f4f4f5`；暗色 canvas `#09090b` → surface `#18181b` → elevated `#1f1f23`（`index.css:144-147`、`:233-237`）。侧栏与画布同色，暗色下 **1.00:1**；靠 `--gr-sidebar-border #2a2a2e` 的 1px 描边分层，描边对画布约 **1.39:1**。不再硬拉侧栏亮度。
2. **不滚动可见进度/逾期/时间**：`dashboard-1440.png` 首屏同屏出现 20% / 2 / 230 分钟 / 最近 3 条任务，无滚动。
3. **轨道从站点贯到站点**：`detail-1440.png` 的脊柱竖线贯穿全部站点；`frontend/src/components/DetailSpine.tsx` 只用 `AnimatedBeam` 画当前相邻两站（`fromRef(currentIndex-1) → toRef(currentIndex)`），未出现断点或全轨重复动画。

## 六、演示数据按钮：默认收起「维护」+ Tab 序列（CDP 实测）

- 实现：[GoalsPage.tsx](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261103_01/GoalRoute/frontend/src/pages/GoalsPage.tsx#L448) `:448-472`，原生 `<details>`/`<summary>`（非 `opacity:0`）。收起时按钮位于 `::details-content`（UA 规则 `content-visibility: hidden`），不在键盘 Tab 序列；展开后是普通按钮，Tab 可达、Enter/Space 可触发。
- 脚本：`.tmp-shots/tab-order.mjs`（真实 `Input.dispatchKeyEvent`）；原始输出：[tab-order.json](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261103_01/GoalRoute/docs/testing/evidence/2026-11-08/redesign/batch-3/tab-order.json)；收起态视觉：[maintenance-collapsed-1440.png](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261103_01/GoalRoute/docs/testing/evidence/2026-11-08/redesign/batch-3/maintenance-collapsed-1440.png)
- 环境：登录 `demo@goalroute.dev`，路由 `/goals`，1440×900，`scrollY=0`，构建 `index-BYqpc35Q.js`

折叠态，从页面开头连按 Tab 的前 8 个焦点：

| step | tag | 可读名 | top, left |
| --- | --- | --- | --- |
| 1 | A | `跳到主要内容`（`href="#main-content"`） | 8, 24 |
| 2 | A | `GoalRoute`（`aria-label="GoalRoute 首页"`，`href="/goals"`） | 0, 0 |
| 3 | BUTTON | `aria-label="折叠侧栏"` | 6, 215 |
| 4 | BUTTON | `搜索或跳转⌘K` | 44, 8 |
| 5 | A | `目标列表`（`href="/goals"`） | 114.5, 8 |
| 6 | A | `新建目标`（`href="/goals/new"`） | 148.5, 8 |
| 7 | A | `统计`（`href="/dashboard"`） | 219, 8 |
| 8 | A | `工作台`（`href="/dashboard"`） | 13.8, 276 |

折叠态，把焦点放到 `<summary>维护</summary>`（`top=765.5, left=288`）后继续按 Tab：

| 顺序 | 焦点 | 说明 |
| --- | --- | --- |
| 1 | BODY | 折叠区被整体跳过，焦点直接出页 |
| 2 | A `跳到主要内容` | 回到页首 |
| 3 | A `GoalRoute` | 回到页首 |

→ 三个按钮未被聚焦 ✓（没有出现 `重新拉取 / 填充演示数据 / 清空演示数据`）。

展开（纯键盘）：`summary.focus()` → 按 `Enter` → `details.open` 由 `false` 变 `true`，再连按 Tab：

| step | tag | 可读名 | left |
| --- | --- | --- | --- |
| 1 | BUTTON | `重新拉取` | 288 |
| 2 | BUTTON | `填充演示数据` | 376 |
| 3 | BUTTON | `清空演示数据` | 492 |
| 4 | A | `跳到主要内容`（回到页首） | 24 |

结论：

- **收起态只显示一行「维护」**：`maintenance-collapsed-1440.png` 中页脚仅齿轮图标 + 「维护」，三个按钮不可见。
- **收起态不在可聚焦序列 ✓**：键盘验证跳过折叠区，直接回页首。
- **展开后仍可键盘操作 ✓**：Enter 展开成功，Tab 依次到达三个按钮并回绕。
- 备注：`tab-order.json` 的 `closedState.buttons[].inTabOrder` 用 rect 判断，收起时仍返回 `top=803.5`——这是 `::details-content` 的 `content-visibility: hidden` 保留布局尺寸造成的误报；是否可达以本节真实 Tab 序列为准。

## 七、未做 + 原因（不默认跳过）

| 条目 | 状态 | 原因 |
| --- | --- | --- |
| 行内改**标题** | 未做 | 后端任务 PATCH 白名单不含 `title`，本轮红线「只动前端」；标题仍走编辑弹窗，日期已支持行内改 |
| 写操作失败回滚**截图** | 未截图 | 需要可控失败注入；当前以 `api/store.tsx` 回滚代码 + 单测覆盖，未造 500 响应截图 |
| 共享元素 `layoutId`（列表→详情） | 未做 | React Router 切换会卸载列表节点，`AnimatePresence` 无法跨路由保留共享元素；强行实现需改路由结构，超出本批范围 |
| 列表虚拟化 | 未做（非缺陷） | 演示数据 9 行 < 50，按「>50 行才虚拟化」规则不引入 |
| 命令面板 `Esc` 回焦 | 限制 | 命令面板由 `Ctrl+K` 唤起，没有触发按钮，关闭后焦点回 body；任务弹窗已验证回焦到「编辑」按钮 |
| tweakcn preset | 未采纳 | 会破坏 A–D 已固化的 `--gr-*` 灰度层级；理由记入 `docs/borrowed-sources.md` |

## 七、截图清单（27 张 PNG + 2 份 JSON）

- 页面 × 视口 × 主题：`dashboard` / `goals` / `detail` / `tasks` / `board` / `planning` 各 `-1440`、`-1280`、`-dark-1440`；`command` 各 `-1440`、`-1280`、`-dark-1440`
- 三态：`goals-empty-1440.png`、`goals-error-1440.png`、`goals-loading-1440.png`
- 布局：`layout-alignment-1440.png`、`layout-alignment-1280.png`、`layout-collapsed-1440.png`
- 交互：`interaction-keys.json`（键盘矩阵）、`tab-order.json`（Tab 顺序与页脚按钮 rect）
