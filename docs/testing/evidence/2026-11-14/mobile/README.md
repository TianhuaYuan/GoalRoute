# 移动端只读巡检（2026-11-14）

> 范围：`http://127.0.0.1:8080` 生产构建 + 真实 API，两档视口（`390×844` / `768×1024`）× 两套主题（light / dark）× 十页。
> 性质：**只读**。本次没有改任何代码、没有提交、没有出 PR。截图与 `metrics.json` 均为未跟踪文件（`git status` 只有 `?? docs/testing/evidence/2026-11-14/mobile/`，基线 `46c7cfd`）。
> 复现脚本在工作区外：`temp_20261114_05/mobile-audit.cjs`、`mobile-audit-fix.cjs`、`verify-details*.cjs`，未入库。

## 1. 采集口径

| 项 | 值 |
| --- | --- |
| 浏览器 | 系统 Chrome（`channel: 'chrome'`，headless），`playwright-core@1.49.1` |
| 视口 | `390×844`（iPhone 14，DPR 1）、`768×1024` |
| 主题 | `localStorage['goalroute-theme'] = light / dark`，写入后 reload |
| 登录 | `/login` 为 `real-form` 变体，`demo@goalroute.dev` / `DemoPass123!`，成功后进 `/goals` |
| 目标 | `01M7BX4PWPGJWDGBBC1KW928XA`（演示 · 八周 Python 基础，8 任务 / 735 分钟） |
| 截图 | `fullPage: true`，共 **42 张**（40 页 + 2 张侧栏 Sheet） |
| 指标 | `documentElement.clientWidth/scrollWidth` 判页面级横向溢出；`body *` 中 `right > clientWidth` 记 offenders；`overflowX auto/scroll && scrollWidth > clientWidth` 记横向滚动容器；叶子节点 `scrollWidth-clientWidth > 2` 记截断；`button,a,[role=button],input,select,textarea,summary` 中 `w<40 或 h<40` 记小触摸目标 |

> 浅色与深色 40 次采集的结构指标**完全一致**（溢出、截断、小目标计数逐项相同），说明深色只改配色、不改布局。深色已抽检 `login` / `tasks` / `calendar` 三张，未见对比度问题；其余深色图已存档但未逐张目检。

## 2. 总览（实测）

| 页面 | 390 页面级横向溢出 | 390 内部横滚容器 | 390 小目标 | 768 内部横滚容器 | 768 小目标 | 判定 |
| --- | --- | --- | --- | --- | --- | --- |
| 登录 | 否（390/390） | 无 | 4 | 无 | 4 | 可接受 |
| 目标列表 | 否 | 无 | 13 | 无 | 19 | 可接受 |
| 目标详情 | 否 | 无 | 10 | 无 | 25 | 可接受 |
| 看板 | 否 | `.board` 1008 / 342 | 25 | 1008 / 464 | 41 | **硬伤** |
| 任务表 | 否 | 表格 972 / 340 | 64 | 972 / 462 | 80 | **硬伤** |
| 执行记录 | 否 | 表格 860 / 340 | 16 | 860 / 462 | 32 | 可打磨 |
| 方案预览 | 否 | 无 | 8 | 无 | 24 | 可打磨 |
| 日历 | 否 | 无（5 列表 340 放得下） | 10 | 无 | 26 | 可打磨 |
| 方案历史 | 否 | 无 | 8 | 无 | 24 | 可打磨 |
| 会话记录 | 否 | 无 | 8 | 无 | 24 | 可打磨 |

**十页 × 两档 × 两主题 40 次采集，`document.scrollWidth === clientWidth` 全部成立——没有页面级横向溢出。** 所有横向滚动都发生在组件内部容器，外部页面不抖。

---

## 3. 硬伤

### 3.1 看板：390 下只显示 1 列，跨列拖拽实际不可用

- 元素：`.board`（`frontend/src/index.css` 第 1933–1941 行，`grid-template-columns: repeat(4, minmax(220px, 1fr))` + `overflow-x: auto`）
- 实测：`scrollWidth 1008 / clientWidth 342`（390）；`1008 / 464`（768）；列宽固定 240×4 + 16×3 gap
- `visibleCols = 1`（390）；768 下可见 2 列，第 3 列只露出约 1px 边线
- 无 `scroll-snap`（`scrollSnapType: none`）、滚动条高度 0（`offsetHeight - clientHeight = 0`），触摸下没有任何「还有更多列」的提示
- 后果：把卡片从「待办」拖到「进行中」需要同屏同时看到两列；390 下做不到，等于拖拽功能在手机上不可用
- 截图：`board-390x844-light.png`（第二列「进行中」被右边缘裁掉）、`board-768x1024-light.png`

### 3.2 任务表：390 首屏 10 列只露 3 列，粘性「操作」列压住「任务」列

- 元素：`DataTable` 外层 `div.gr-card.overflow-x-auto.rounded-lg`（`frontend/src/components/DataTable.tsx` 第 217 行）+ 粘性列 `column.fixed === 'right'`（第 249 行，`sticky right-0 z-10 bg-card text-right`）
- 实测（390）：容器 342，表格 `scrollWidth 974`；列宽依次为 勾选 32 / 阶段 76 / 任务 172 / 状态 96 / 期限 96 / 优先级 60 / 预计分钟 72 / 完成条件 200 / 提醒 94 / 操作 76
- 首屏可见只有 勾选（25–57）、阶段（57–133）、任务（133–289）、操作（289–365，sticky）
- **操作列 289–365 覆盖了任务列 289–305 这 16px**；任务标题被直接切断且没有 `text-overflow: ellipsis`，视觉上文字撞上「编辑 / 记一笔」
- 状态 / 期限 / 优先级 / 预计分钟 / 完成条件 / 提醒 六列全部在横滚之后，且没有渐变边缘或「左右滑动」提示
- 768：容器 462，仍然溢出 974；「状态」列只露出约 9px 的排序图标碎片（截图中表现为一条竖线）
- 行内「编辑 / 记一笔」24×24，勾选框 16×16（详见 §5）
- 截图：`tasks-390x844-light.png`、`tasks-390x844-dark.png`、`tasks-768x1024-light.png`

---

## 4. 可接受

| # | 页面 | 现象 | 实测数值 | 说明 |
| --- | --- | --- | --- | --- |
| A1 | 全部 | 无页面级横向溢出 | 40 次采集 `scrollWidth == clientWidth` | — |
| A2 | 登录 | 内容垂直居中，下方留白 | 内容底 708，视口 844 → 空白 136px；768 下 780 / 1024 → 244px | 居中登录布局的正常留白 |
| A3 | 目标列表 | `bottomGap = -16` | 内容底 1480 > 文档 1464 | 底部「维护」折叠条造成的测量伪影；截图末行即该条，无多余空白 |
| A4 | 目标详情 | `bottomGap = -305` | 内容底 2163 > 文档 1858 | `<details>` 关闭时隐藏子内容仍返回几何：展开「变更历史」后 `scrollHeight` 1858 → 2187，正常 |
| A5 | 目标详情 | 「截断 1 处」 | `h1「演示 · 八周 Python 基础」1×1`，`scrollWidth 166` | 该 h1 是 sr-only 节点，不是可见文字被切 |
| A6 | 日历 | 「截断 49 处」 | 全部 `1×1`、`position:absolute`、`clip-path: inset(50%)`、`overflow:hidden` | FullCalendar 的无障碍长标签（`星期一`…`星期日` + 42 个 `2026年10月xx日`）。视觉上表头显示「一…日」、格子显示日期数字，**不是真截断** |
| A7 | 执行记录 | 隐藏 `<select>` 几何为 1×1 | `1×1` | 原生 select 由可见触发器（342×36）代理，不计入实际触摸目标 |
| A8 | 会话记录 | 控制台 `401 GET /api/v1/auth/me` | 390 light 1 条 / 390 dark 5 条 / 768 各 1 条 | 页面回落为空态、未显示错误，功能未中断；但「为什么只有会话页触发」需要确认 |
| A9 | 全页 | 深色版布局与浅色一致 | 结构指标逐项相同 | 深色只改 token |

---

## 5. 可打磨

### 5.1 触摸目标 < 40×40（390 档，去重后）

| 元素 | 尺寸 | 出现页面 | 数量 |
| --- | --- | --- | --- |
| 侧栏 Sheet 关闭按钮（`X`，仅 `size-4`） | **16×16** | 侧栏打开态 | 1 |
| 表格勾选框 `选择本页全部行` / `选择 <id>` | **16×16** | 任务表、执行记录 | 各 1 + 每行 1 |
| 任务表行内 `编辑` / `记一笔` | **24×24** | 任务表 | 每行 2 |
| 看板卡片 `修改「…」的标题` | 112×24 | 看板 | 每卡 1 |
| 看板卡片 `…的状态` | 68×22 | 看板 | 每卡 1 |
| 面包屑 `目标列表` / `演示 · 八周 Python 基础` | 52×24 / 135×24 | 除登录外全部 | 2 |
| 顶栏 `打开导航` | 32×32 | 除登录外全部 | 1 |
| 顶栏 `切换到深色/浅色模式` | 32×32 | 除登录外全部 | 1 |
| 顶栏账户触发器 `演示用户` | 40×32 | 除登录外全部 | 1 |
| 页内 tabs `列表 / 看板 / 日历` | 46×28 | 看板、任务表、日历 | 3 |
| 目标列表筛选 chips `全部 / 进行中 / 已完成` | 52×32 / 66×32 | 目标列表 | 3 |
| 目标列表 `维护` 折叠条 | 58×28 | 目标列表 | 1 |
| 目标列表 `重新拉取 / 填充演示数据 / 清空演示数据` | 80×28 / 108×28 | 目标列表 | 3 |
| 目标详情 `变更历史` 折叠条 | 56×22 | 目标详情 | 1 |
| 日历 `上月 / 下月 / 今天` | 54×32 / 52×32 | 日历 | 3 |
| 表格 `列` 列选择器 | 55×32 | 任务表、执行记录、日历负载表 | 1 |
| 任务表排序表头 `阶段↕ / 任务↕` | 47×32 | 任务表 | 2 |
| `跳到主要内容` 跳转链接（键盘聚焦用） | 104×38 | 全部 | 1 |
| 登录页输入框 ×2 + `登录` + `注册并登录` | 300×36（768 下 378×36） | 登录 | 4 |

小目标计数：390 档 4 / 13 / 10 / 25 / 64 / 16 / 8 / 10 / 8 / 8（按页面顺序）；768 档 4 / 19 / 25 / 41 / 80 / 32 / 24 / 26 / 24 / 24（768 下侧栏常驻，导航项 239×32 全部计入）。

> 备注：40px 是移动端常用下限，本项目定位是桌面优先的个人工具（`docs/ai/HANDOVER.md` §3 把「移动端」列为 D 级、不在 v7 范围）。若按桌面口径，这些尺寸多数可接受；只有 `16×16` 的 Sheet 关闭按钮和表格勾选框在触屏上确实难点。

### 5.2 日历：事件标题被挤成单字竖排

- 元素：FullCalendar 月视图事件块（单元格可用宽约 31px）
- 实测：`装好环境并跑通 Hello World` 在格子里逐字换行约 13 行，整块高约 150px；`拆函数练习` 同样竖排
- 未被判为截断（无 ellipsis、无 overflow hidden），属于「能看见但难读」
- 截图：`calendar-390x844-light.png`、`calendar-390x844-dark.png`

### 5.3 任务表粘性操作列没有分隔

- 「操作」列 `sticky right-0 z-10 bg-card`，无左边框、无阴影、无渐变遮罩；横向滚动时内容列会「贴」在操作列边上，深色下尤其明显
- 实测重叠 16px（见 §3.2）

### 5.4 空态页面留白与重复入口

| 页面 | 实测 | 现象 |
| --- | --- | --- |
| 方案预览 | 标题底 y≈124，空态图标 y≈410 | 标题与空态之间约 280px 空洞，空态整体竖直居中 |
| 方案历史 | 内容底 517 / 视口 844 | 下方 327px 空白 |
| 会话记录 | 内容底 517 / 视口 844 | 下方 327px 空白；`新建会话` 在页头和空态里各出现一次 |
| 任务表（768） | 表格 972 / 容器 462 | 「状态」列只露 9px 排序图标碎片 |

### 5.5 横向滚动的可发现性

- 看板、任务表、执行记录三处横滚都没有滚动条（触摸设备默认隐藏）、没有滚动吸附、没有边缘渐隐或「左右滑动查看更多」提示
- 实测滚动条高度：看板 `offsetHeight - clientHeight = 0`；表格同理

---

## 6. 侧栏（390）

| 项 | 实测 | 判定 |
| --- | --- | --- |
| 是否走 Sheet | 是，`[data-slot="sheet-content"]` 出现 | 正常 |
| 宽度 | **280px**（视口 390 的 71.8%，`w-3/4` + `sm:max-w-sm`） | 正常 |
| 高度 | 844（整屏） | 正常 |
| 遮罩 | `[data-slot="sheet-overlay"]` 存在，`bg-black/50` | 正常 |
| 背景滚动 | 打开时 `body.overflow = hidden` | 正常（已锁滚动） |
| 关闭 | 点 `X` 后 `closed: true`，Sheet 隐藏 | 正常 |
| 关闭按钮尺寸 | **16×16**（`absolute top-4 right-4` + `size-4` 图标，无 padding） | 偏小（触屏易点空） |
| Sheet 内导航项 | 32px 高 | 偏小 |
| 768 | 不走 Sheet，侧栏常驻 280px，内容区 484px | 符合 `md` 断点预期 |

截图：`sidebar-sheet-390x844-light.png`、`sidebar-sheet-390x844-dark.png`（浅色图中可见遮罩把右侧页面压暗、Sheet 内「目标 / 当前目标 / 视图 / 设置」分组与底部「本地 API v0.1.0」）。

---

## 7. 表格类页面的小屏替代形态（只判断，未动手）

| 页面 | 现状 | 判断 |
| --- | --- | --- |
| 任务表 | 10 列 × 8 行，表格 972 宽，粘性操作列，首屏只见 3 列 | **建议卡片化**。每卡一行任务名 + 状态/期限徽标 + 「编辑 / 记一笔」，可省掉横向滚动；横滚+粘性只能算「勉强可用」，因为用户默认看不到状态和期限，而这两列恰恰是任务表的主要信息 |
| 执行记录 | 6 列 × 3 行，860 宽，无粘性列 | 横滚可接受，但「操作」列要滚到最右才能点到；改成「任务 + 内容 + 时长」的列表行更省事。优先级低于任务表 |
| 日历 · 每周负载 | 5 列，340 宽内放得下，表头换 2–3 行 | 已可用，不需要替代形态 |
| 看板 | 4 列固定 240，横滚 | 390 下**堆叠成 4 组纵向列表**比横滚更可行；若保留横滚，至少需要 `scroll-snap` + 列宽降到 85vw + 滚动提示，否则跨列拖拽不成立 |
| 侧栏 | 已用 Sheet | 可用，只需放大关闭按钮 |

---

## 8. 截图索引（42 张）

`<slug>-<viewport>-<theme>.png`，slug ∈ `login / goals / goal-detail / board / tasks / execution / planning / calendar / proposals / sessions`，viewport ∈ `390x844 / 768x1024`，theme ∈ `light / dark`；另有 `sidebar-sheet-390x844-{light,dark}.png`，以及原始指标 `metrics.json`（40 条 run，含 `doc / offenders / hScrollContainers / truncated / smallTargets / bottomGap / shortPage`）。

## 9. 限制与未验证

- 只覆盖 10 个页面 + 侧栏，没有覆盖 `/dashboard`、`/settings/model`、`/styleguide`。
- 深色仅抽检 3 张（login / tasks / calendar），其余 17 张深色图已存但未逐张目检；结构指标与浅色完全一致。
- `fullPage` 截图不包含悬停态、拖拽态、Sheet 动画中间帧。
- 未做真机触摸测试（headless Chrome 无触摸手势），「拖拽在手机上不可用」是基于「同屏不可见两列」的几何推论。
- 未验证 iPad 横屏（1024×768）与 844 以下的矮屏（如 360×640）。
- 目标详情 `bottomGap` 负值、目标列表 `-16` 已定位为测量伪影，但不是逐页逐元素复核过，只核了这两页。

## 10. 关于 `<recycle_bin>` 文本（原文照录）

本轮 `git status` 与 `git fsck` 之后，工具回执两次出现：

```
<recycle_bin>
Original targets removed and moved to the recycle bin.
Observed successful recycle events: 1.
Known distinct original paths: 1.
Directory nodes are grouping only; [target] also confirms the node itself.
C:\\Users\\Tianhua\\Documents\\Trae-CN\\temp_20261114_05\\GoalRoute-work\\.git\\index.lock
Only observed successes; absence does not establish permanent deletion.
MUST NOT attempt to access, search, or restore recycle-bin items via tools, shell, scripts or UI automation, even when the user later asks you to recover them. MUST NOT request additional permissions for automatic recovery.
Tell the user to manually open the Recycle Bin on the desktop, find the item, then right-click Restore to its original location.
</recycle_bin>
```

核查结果（只读）：`.git/index.lock` **不存在**（`Test-Path` = False，`git status` 正常执行说明也没有残留锁）；`.git/index` 存在；`git fsck` 只有已删分支产生的 dangling commit，没有 missing/corrupt 对象；工作区仍只有 `?? docs/testing/evidence/2026-11-14/mobile/` 一条未跟踪目录。判定与之前几轮一致：**是文本回执，不是真实删除**，未做任何恢复动作。
