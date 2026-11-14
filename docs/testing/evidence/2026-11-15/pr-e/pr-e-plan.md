# PR-E 设计提案：「今天」视图

> 对象：批评稿最根本那条根因——**产品按数据模型组织（目标 / 阶段 / 任务 / 方案 / 会话），用户打开后看不到「今天该做什么」**。
> 本文只写方案，不改代码。基线 `origin/main` = `4cddb62`（2026-11-15）。凡引用代码行号，均按该树核对。
> 约束：只用现有接口；缺的接口单列并标代价；一版之内不扩范围。

---

## 0. 结论先行

1. **首屏** = 一个新路由 `/today`：顶部一句状态 + 「今天要做」列表（逾期 > 今天到期 > 进行中）+ 「接下来三天」三行。不再是首屏先摆指标条。
2. **主路径** 从「4 次点击 + 1 次下拉选择」降到 **2 次点击**（点「记一笔」→ 保存），表单行内展开、分钟数预填。
3. **数据** 用现有 `GET /goals` + 每个目标 `GET /goals/{id}` 拼出任务，前端算今天/逾期；唯一缺的是「今天已记多少条/多少分钟」的跨目标按日查询，单列为 PR-E2 的新增接口，代价 1 路由 + 1 schema + 2 用例、无迁移。
4. **路由关系**：新增 `/today` 并置顶，**不替换**统计页；`/` 默认落到 `/today`。统计页保留在「视图」，顶部加一行「今天」导流。
5. 明确不做：全局任务列表、批量改期、提醒推送、智能推荐、周/月视图、离线缓存、快捷键。

---

## 1. 首屏放什么（信息结构 + 文字线框）

### 1.1 三块结构

| 区块 | 高度预算（1440×900） | 内容 | 可交互 |
| --- | --- | --- | --- |
| ① 今天状态 | ≤ 96px | 日期 + 一句话（件数 / 计划分钟 / 逾期数） | 「记一笔」主按钮（展开第一条未完成）、「全部任务」次按钮 |
| ② 今天要做 | 主体，最多 8 行 | 每个任务一行：状态点 + 标题 + 目标名 + 期限/分钟 + 行尾「记一笔」「完成」「更多」 | 行内展开记录表单；行点击进任务所在页 |
| ③ 接下来三天 | 3 行，固定高度 | 每天一行：日期 + 件数 + 分钟 + 前两个任务名 | 点击跳到该天（v1 只展开当天三行，不跳日历） |

### 1.2 文字线框（1440，浅色；深色同构）

```
┌─ 顶栏：面包屑「工作台 / 今天」 ──────────────── 主题 · 头像 ─┐
│                                                             │
│  今天 · 11 月 15 日 周六                                     │  ← 28px，与全站 H1 同档
│  3 件事，约 95 分钟；1 项已逾期                               │  ← 16px 正文，逾期数用 --gr-danger-fg
│  [ 记一笔 ]  [ 全部任务 ]                                     │  ← 主按钮 / 次按钮
│                                                             │
│  ── 今天要做 ───────────────────────────────  共 3 件 ────── │
│  ● 逾期 2 天 · 概率练习               三个月掌握 Python 基础   │
│    今天到期原为 11-13        [ 记一笔 ]  [ 完成 ]  [ ⋯ ]      │
│  ─────────────────────────────────────────────────────────  │
│  ○ 今天到期 · 列表与元组              三个月掌握 Python 基础   │
│    计划 45 分钟              [ 记一笔 ]  [ 完成 ]  [ ⋯ ]      │
│  ─────────────────────────────────────────────────────────  │
│  ◐ 进行中 · 函数入门                  三个月掌握 Python 基础   │
│    计划 30 分钟 · 已记 20 分钟  [ 记一笔 ]  [ 完成 ]  [ ⋯ ]   │
│                                                             │
│  ── 接下来三天 ────────────────────────────────────────────  │
│  11-16 周日 · 2 件 · 70 分钟   异常处理 · 文件读写            │
│  11-17 周一 · 1 件 · 30 分钟   模块与包                       │
│  11-18 周二 · 没有安排                                        │
└─────────────────────────────────────────────────────────────┘
```

### 1.3 排序规则（必须按此实现，不留解释空间）

先过滤：`status !== COMPLETED`。再分三组，组内排序如下，**组顺序即视觉顺序**：

| 组 | 判定 | 组内排序 | 视觉标记 |
| --- | --- | --- | --- |
| 逾期 | `dueDate < today` | 逾期天数降序 → `priority`（HIGH > MEDIUM > LOW）→ `plannedMinutes` 升序 | 左侧 8px 竖条 `--gr-danger-fg`，标题前的点实心红 |
| 今天到期 | `dueDate === today` | `priority` 降序 → `plannedMinutes` 升序 → 标题按 `localeCompare('zh')` | 点空心、描边主色 |
| 进行中 | `status === IN_PROGRESS` 且无 `dueDate` | 最近一次执行记录时间降序（无记录排后）→ `priority` | 点半填充 |

- `BLOCKED` 不单列组，留在它本来所属的组里，行尾加「受阻」胶囊（`--gr-warning-*`），并在「更多」里置顶「记录受阻原因」。
- 没有 `dueDate` 且 `status === TODO` 的任务**不进今天**（否则今天会变成全部待办的倾倒场）。
- 组内最多 8 行；超出在「今天要做」标题右侧显示「还有 N 件」，点开进入该目标的阶段任务页（带筛选），不在本页无限滚。

### 1.4 每行元素与状态

- 标题：13px / 21px，最多 1 行省略（`title` 属性给全称）。
- 副行：期限（「逾期 2 天」「今天到期」「进行中」）+ 计划分钟；若已有今天的记录，补「已记 X 分钟」。
- 行尾操作：`记一笔`（主）、`完成`（次）、`⋯`（延期到今天 / 打开任务 / 记录受阻）。hover 才显形，键盘 focus 时常显（对齐 PR-D 的「hover 只做背景变浅灰」结论）。
- 整行不是按钮：标题是链接，行尾是按钮，避免 `tr` 类不可聚焦元素承担点击（PR-D §2 已测过看板卡整卡不可聚焦的代价）。

---

## 2. 主路径几次点击

### 2.1 现在（基线，按代码核对）

默认落地 `/goals`（[App.tsx:43-47](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261114_05/GoalRoute-work/frontend/src/App.tsx#L43-L47)），执行记录页是 `/goals/:goalId/execution`（[App.tsx:70](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261114_05/GoalRoute-work/frontend/src/App.tsx#L70)）：

| # | 动作 | 结果 |
| --- | --- | --- |
| 0 | 地址栏输入站点 | 落到 `/goals` 目标列表 |
| 1 | 点目标卡 | `/goals/:id` 概览 |
| 2 | 点主按钮「记录执行」（[GoalDetailPage.tsx:171](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261114_05/GoalRoute-work/frontend/src/pages/GoalDetailPage.tsx#L171)） | `/goals/:id/execution` |
| 3 | 在表单里选任务（下拉） | 选中任务 |
| 4 | 填分钟数、备注 → 点「保存」 | 写入 |

= **4 次点击 + 1 次下拉选择 + 2 个字段**。若从阶段任务页进入：目标 → 阶段任务 → 「记录执行」→ 选任务 → 保存，同样 4 次点击。若从任务行「记一笔」带 `taskId` 进入（[ExecutionPage.tsx:37](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261114_05/GoalRoute-work/frontend/src/pages/ExecutionPage.tsx#L37)），省掉第 3 步，仍要 4 次点击（多一次从目标到任务页的跳转）。

### 2.2 提案

| # | 动作 | 结果 |
| --- | --- | --- |
| 0 | 打开站点 | 直接落 `/today`（`/` 改指向） |
| 1 | 点目标行的「记一笔」 | 该行下方展开记录面板：分钟数已预填 `plannedMinutes` 且全选、备注一行、受阻开关默认关 |
| 2 | 点「保存」 | 行内变为「已记 30 分钟」，顶部状态句同步 +1 件已记 |

= **2 次点击**（键盘：`Enter` 展开 → `Tab` 到分钟 → 输入 → `Tab`→`Tab`→`Enter` 保存）。勾选「保存后自动标记完成」时，完成与记录一次做完，仍是 2 次。

### 2.3 完成一件、延后一件的路径

| 目标动作 | 现在 | 提案 |
| --- | --- | --- |
| 把任务标完成 | 目标 → 阶段任务 → 行内菜单 → 改状态（3–4 次） | 行尾「完成」1 次（`PATCH /tasks/{id}`，带 `sourceVersion`） |
| 把逾期任务挪到今天 | 目标 → 阶段任务 → 编辑 → 改日期 → 保存（5+ 次） | 「⋯」→「延期到今天」2 次 |

---

## 3. 数据从哪来

### 3.1 逐项映射（只用现有接口）

| 页面元素 | 接口 | 字段 / 用法 | 备注 |
| --- | --- | --- | --- |
| 目标清单（分组标题、行内「目标名」） | `GET /goals`（[client.ts:153](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261114_05/GoalRoute-work/frontend/src/api/client.ts#L153)） | `goalId`、`title`、`dueDate`、`priority` | 1 次请求；**返回值没有任务数与进度**（[adapter.ts:20-31](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261114_05/GoalRoute-work/frontend/src/api/adapter.ts#L20-L31)），不能只看它 |
| 任务（标题、状态、`dueDate`、`priority`、`plannedMinutes`） | `GET /goals/{goalId}`（[client.ts:157](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261114_05/GoalRoute-work/frontend/src/api/client.ts#L157)） | `GoalDetail.tasks[]`（[adapter.ts:53](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261114_05/GoalRoute-work/frontend/src/api/adapter.ts#L53) 与 `TaskDto` `:40`） | **N 次请求**（N = 目标数）。与统计页同一套写法：`listGoals` 后 `Promise.all`（[DashboardPage.tsx:79-95](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261114_05/GoalRoute-work/frontend/src/pages/DashboardPage.tsx#L79-L95)） |
| 逾期数 | 前端按 `dueDate < today && status !== COMPLETED` 计算 | 同上 | **不调** `/stats.overdueTasks`：统计口径是逐目标的，调它会把请求数从 N 翻到 2N；且 `overdueTasks` 不含「逾期几天」的长尾信息 |
| 今天到期 / 接下来三天 | 同上，按 `dueDate` 分组 | 同上 | 三天窗口 = `today+1 … today+3`，日期字符串直接比较（ISO `YYYY-MM-DD`） |
| 「今天」是哪天 | 前端 `Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' })` | 输出 `YYYY-MM-DD` | 与后端 #213 的 `USER_TIMEZONE` 口径一致；不逐目标调 `/calendar` 取 `today`（那会再多 N 次请求） |
| 已有记录（「已记 X 分钟」） | `GET /tasks/{taskId}/execution-logs`（[client.ts:294](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261114_05/GoalRoute-work/frontend/src/api/client.ts#L294)） | `actualMinutes`、`recordedAt` | v1 **只对「已在本页展开过记录面板的行」懒加载**，不预取（否则 M 个任务 M 次请求） |
| 写入记录 | `POST /tasks/{taskId}/execution-logs` + `Idempotency-Key`（[client.ts:298-313](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261114_05/GoalRoute-work/frontend/src/api/client.ts#L298-L313)） | `actualMinutes`、`content`、`blockedReason`、`recordedAt` | 复用现有 `newIdempotencyKey()`；成功后本地更新行，不重拉全页 |
| 标记完成 | `PATCH /tasks/{taskId}`（[client.ts:284](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261114_05/GoalRoute-work/frontend/src/api/client.ts#L284)） | `{ status: 'COMPLETED', sourceVersion }` | 失败 409 时提示「已被改动，刷新后重试」 |
| 延期到今天 | 同上 | `{ dueDate: today, sourceVersion }` | 只做单条；批量不做（见 §6） |

请求数：`1 + N`（N ≤ 8 时为 9 次以内），全部并行，与统计页同量级。**没有引入任何新接口即可上线第一版**，代价是顶部不能显示「今天已记多少分钟」——见下。

### 3.2 需要新增（单列，标代价）

| 缺什么 | 为什么现有接口不够 | 建议接口 | 代价 |
| --- | --- | --- | --- |
| 今天已记录的条数与分钟（跨目标） | 记录只能按 `taskId` 查（`/tasks/{id}/execution-logs`），跨目标跨任务要 M 次请求；`/stats` 的 `actualMinutes` 是**全时累计**，没有日期维度（[adapter.ts:178-189](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261114_05/GoalRoute-work/frontend/src/api/adapter.ts#L178-L189)） | `GET /api/v1/execution-logs?from=YYYY-MM-DD&to=YYYY-MM-DD`，返回 `{ items:[{taskId, goalId, actualMinutes, recordedAt}], totalMinutes, count }` | 后端 1 个路由 + 1 个 schema + 2 个用例（跨用户隔离、日期边界）；**无迁移**——`execution_logs` 已有 `recorded_at` 与索引 `ix_execution_logs_goal_id_recorded_at`（[entities.py:218,240](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261114_05/GoalRoute-work/backend/app/models/entities.py#L218-L240)）。前端 1 个函数 + 顶部一行文案。约半天 |
| 一键聚合（可选，性能优化） | `1+N` 在目标多时会抖 | `GET /api/v1/today` 一次返回三组任务 + 今日记录汇总 | 后端 1 路由 + 1 schema + 3 用例，复用同一批查询；**不推荐放进 PR-E**，等目标数真的到 10+ 再做 |

**决定**：PR-E1 用现有接口上线（顶部只写「3 件事，约 95 分钟；1 项已逾期」，不写「已记」）；PR-E2 再做执行记录按日查询，把「已记 X 分钟」补上。这样第一版没有后端依赖，也不会因为一个聚合接口把 PR 拖成两周。

---

## 4. 和现有页面的关系

### 4.1 两个方案

**方案 A：新增 `/today`，侧栏置顶，`/` 默认跳 `/today`**

- 利：首屏语义干净，只回答一个问题；统计页继续承担「回溯/目标间比较」，两者互不挤压；可以独立灰度（保留 `/goals` 作为老入口）；PR-D 清点出的键盘/错误态问题可以只在新页面按新标准做，不被迫一次改完九个老页面。
- 弊：侧栏多一项，导航总长度 +1；「今天」和「目标列表」都要读同一批任务，两页各自拉一次 `1+N`；用户可能仍在两个入口之间往返。

**方案 B：把 `/dashboard` 改成「今天」，统计并入底部**

- 利：不新增路由，侧栏项数不变；统计的「目标进度」与今天的任务同屏，上下文连续。
- 弊：统计页现在是「指标条（`sm:grid-cols-5`）+ 目标夹 + 失败提示」（[DashboardPage.tsx:217-330](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261114_05/GoalRoute-work/frontend/src/pages/DashboardPage.tsx#L217-L330)），指标条一占就是首屏上半屏；「今天该做什么」需要滚动才能看到，等于没解决根因；`/dashboard` 是既有深链（顶栏面包屑「工作台 / 统计」、侧栏「视图」），替换会让回看场景失去落点。

### 4.2 建议：方案 A

理由按重要性排序：

1. **根因是组织维度，不是页面数量**。统计页回答「做得怎么样」，今天页回答「现在做什么」，把两者压在一屏，默认视线仍会落在数字上——这正是现在的毛病。
2. **可验收**。方案 A 可以用「首屏第一屏内出现第一件可执行任务」「2 次点击完成一次记录」硬指标验收；方案 B 的验收会被「统计卡占多高」这种审美争论拖住。
3. **风险小**。新路由不动老页面，出问题只需把 `/` 的跳转改回 `/goals`；替换统计页则要同时迁移深链、面包屑、指标条与目标夹、以及 `DashboardPage` 的测试。

具体落地：

- 路由：`/today`，与 `/dashboard` 同级，位于 `RequireSession` 内（[App.tsx:96-103](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261114_05/GoalRoute-work/frontend/src/App.tsx#L96-L103) 旁）。
- `/` 与 `*` 的 `HomeGate` 目标从 `/goals` 改为 `/today`（[App.tsx:46](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261114_05/GoalRoute-work/frontend/src/App.tsx#L46)）；登录成功后的跳转同改。
- 侧栏：在「目标」组之前新增一组 `{ label: '工作台', items: [{ label: '今天', to: '/today', icon: CalendarCheck }] }`（[AppShell.tsx:90-119](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261114_05/GoalRoute-work/frontend/src/components/AppShell.tsx#L90-L119)）；面包屑加 `/today → 工作台 / 今天`（[AppShell.tsx:275-281](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261114_05/GoalRoute-work/frontend/src/components/AppShell.tsx#L275-L281)）。
- 统计页顶部加一行导流：「今天还有 3 件事 → 去今天」（一行文字 + 链接），不重排指标条与目标夹。

---

## 5. 四种边界情况

### 5.1 今天没事可做（有目标、无今日任务）

```
今天 · 11 月 15 日 周六
今天没有安排；接下来三天有 2 件。
[ 记一笔 ]  [ 全部任务 ]

── 今天要做 ──────────────────────────────  空
  ┌────────────────────────────────────┐
  │ 今天空着。                            │
  │ 接下来三天有 2 件，最早 11-16。        │
  │ [ 看看 11-16 ]   [ 去目标里加任务 ]    │
  └────────────────────────────────────┘
── 接下来三天 ──（照常三行）
```

- 顶部**不写**「0 件」，写「今天没有安排」，并立刻给出口，避免空屏死路。
- 「记一笔」需要任务：若无任何未完成任务则禁用，`title` 说明「先创建任务」。
- 空态卡用 PR-C 收敛后的标准 `EmptyState`，不新造样式。

### 5.2 全部逾期（≥1 件，且今天到期为 0）

```
今天 · 11 月 15 日 周六
7 件事全部逾期；最久的逾期 9 天。
[ 先处理最久的 ]  [ 全部任务 ]

── 今天要做 ──────────────────────────────  共 7 件 · 全部逾期
  ● 逾期 9 天 · 复盘第三阶段      [ 记一笔 ] [ 完成 ] [ ⋯ ]
  ● 逾期 8 天 · 字典与集合        [ 记一笔 ] [ 完成 ] [ ⋯ ]
  …（最多 8 行，标题右侧「还有 N 件」）
── 接下来三天 ──
  11-16 周日 · 没有安排
```

- 顶部句用 `--gr-danger-fg`，但**不加红色大底**：全屏红会让人关掉页面。
- 「先处理最久的」= 滚动并聚焦第一行（不自动打开记录面板，避免误触）。
- 明确不做「全部顺延到今天」按钮（§6），只在「⋯」里保留单条延期。

### 5.3 新用户零数据（无目标）

```
今天 · 11 月 15 日 周六
还没有目标，先定一个想做成的事。
[ 创建第一个目标 ]

── 今天要做 ──────────────────────────────  空
  ┌────────────────────────────────────┐
  │ 还没有目标，所以今天没有任务。         │
  │ 创建目标后，系统会生成阶段和任务，      │
  │ 这里就会出现「今天该做什么」。          │
  │ [ 创建目标 ]                          │
  └────────────────────────────────────┘
── 接下来三天 ──  隐藏（无数据不占位）
```

- 关键区别：**5.1 说「今天没有安排」，5.3 说「还没有目标」**。零数据时若也写「今天没有安排」，用户会以为系统已经帮他规划过。
- 「接下来三天」在零数据时整块隐藏，不渲染三行「没有安排」。

### 5.4 深夜打开 / 日期已跨天

- 口径：**以页面打开时刻的 `Asia/Shanghai` 日期为准**；`dueDate` 当天 23:59 前不算逾期（按日期字符串比较，不比较时刻）。
- 页面已打开、跨过 00:00 时，**不自动重排整个列表**（避免正在输入时行跳动）。行为：
  1. 顶部日期旁出现一条 12px 提示「已跨天，点此刷新」；
  2. 若用户此刻在记录面板里，保存仍写入**当前面板所属任务**，`recordedAt` 用真实时刻，保存成功后顶部提示变为「已记入 11-16」；
  3. 用户点提示、重新聚焦窗口（`visibilitychange`）或手动刷新时，整页按新日期重算。
- 定时器只做一件事：算出到下一个零点的毫秒数，`setTimeout` 一次；页面隐藏时清除（避免后台唤醒误差）。
- 跨月/跨年由日期字符串比较天然覆盖，不做特判。

---

## 6. 明确不做什么（这一版）

| 不做 | 原因 |
| --- | --- |
| 跨目标「全部任务」页 | 今天页只回答 24 小时与 3 天窗口；全量列表是另一个信息架构问题，会把今天页变成第二个月看板 |
| 批量延期 / 批量完成 / 拖拽排序 | 与「1–2 次点击做一件事」相悖；批量操作需要确认与撤销设计，PR-D 还没清完 |
| 提醒 / 推送 / 邮件 / 日历订阅 | 需要后端定时任务与通知通道，成本远超本版 |
| 「智能推荐今天做什么」 | 会引入 LLM 与不可解释的排序；本版的排序规则必须可被用户预测（§1.3） |
| 周视图 / 月视图 | 已有 `/goals/:id/calendar`，不重复造 |
| 多时区切换 | 固定 `Asia/Shanghai`，与 #213 一致；切换会影响逾期口径，需单独立项 |
| 离线缓存 / 乐观写入 | 记录写入必须落库成功才更新行；原样保留 `Idempotency-Key` |
| 键盘快捷键（`n`、`j/k`） | 首版先保证 Tab 路径 ≤ 4 次即可，快捷键需要独立的冲突设计 |
| 替换统计页 | 见 §4.2 |
| 新主题 / 新圆角 / 新按钮变体 | 一律用现有 token 与 PR-C 收敛后的标准件 |

---

## 7. 与 PR-D 结论的对齐（开工前必须知道）

新页面**不能把已确认的问题复制一遍**（[pr-d-plan.md](./pr-d-plan.md)）：

- 焦点：`<Button>` 的焦点环实测失效（深 1.03:1 / 浅 1.00:1），今天页的「记一笔 / 完成 / 保存」会直接命中这个问题。PR-E 开工前应先落 PR-D 必修 1，否则新页面的主操作键盘不可见。
- 错误态：401 与 500 要分开（PR-D 必修 2）；上游失败时今天页**不能**显示「今天没有安排」——必须是「读取失败 + 重试」（PR-D 必修 3），这是本页最容易犯的错，因为空态和失败态长得一样。
- 不要把响应体原文上屏（PR-D 必修 4），记录保存失败只给中文一句 + `requestId`。
- Tab 次数目标：地址栏 → 第一行「记一笔」≤ 4 次（PR-D 实测目标内页平均 22 次）。侧栏置顶后跳转一次即可到本页。

## 8. 验收口径（可照此写测试）

1. `/` 落到 `/today`；侧栏「今天」在首位；面包屑为「工作台 / 今天」。
2. 首屏 1440×900 内可见第一件可执行任务（1 件时可见全部 3 件中至少 2 件）。
3. 排序：构造 1 条逾期 2 天 / 1 条今天到期 / 1 条进行中无日期，断言 DOM 顺序为 逾期 → 今天 → 进行中；把逾期那条改成已完成，断言其消失且不占位。
4. 点击：从 `/today` 点「记一笔」→ 分钟预填 = `plannedMinutes` → 点保存 → 行内文案变「已记 X 分钟」，请求只发 1 次 `POST /tasks/{id}/execution-logs`；重复点保存不产生第二条（幂等键不变）。
5. 请求数：3 个目标时页面加载 = 4 次请求（1 次 `/goals` + 3 次 `/goals/{id}`），无 `/stats`、无 `/calendar`、无 `/execution-logs` 预取。
6. 空态三分支：零目标 / 有目标无今日任务 / 全部逾期，文案各自不同且不含「今天没有安排」的误用。
7. 失败态：整页 500 时显示「读取失败」+ 重试，**不显示空态**；401 跳登录并保留回跳地址。
8. 跨天：把 `today` 注入为 23:59，推进到次日，断言顶部出现「已跨天」提示且列表不重排。

## 9. 实施切分

| 批次 | 内容 | 依赖 |
| --- | --- | --- |
| PR-E0 | 先落 PR-D 必修 1（按钮焦点环）与必修 2/3（失败态与空态区分） | 无 |
| PR-E1 | `/today` 路由 + 侧栏置顶 + 首屏三块 + 行内记一笔 + 排序规则 + 四种边界 | PR-E0 |
| PR-E2 | `GET /execution-logs?from&to` + 顶部「今天已记 X 条 / Y 分钟」 | 后端 1 路由 |
| 可选 | 统计页顶部导流一行、`/stats` 请求合并 | PR-E1 上线后看数据 |

## 10. 局限（这份提案没验证的部分）

- 未实测：`/today` 尚不存在，第 8 节的 Tab 次数、首屏可见件数、请求数均为**设计目标**，需 PR-E1 用现有 `prd-probe` 同类脚本实测后回填。
- 未定：行内面板 vs 弹层。本提案选行内（少一次点击、不丢上下文），若实现时发现行高抖动明显，可退化为弹层，点击序列 +1。
- 未定：目标数 > 8 时的截断策略。提案只写「最多 8 行 + 还有 N 件」，超过 10 个目标是否需要改成「按最近活跃取前 N 个目标」需用户拍板。

---

## 11. 开工前补充①：口径同源

### 11.1 统计页的逾期到底怎么算

统计页（`/dashboard`）的「逾期」不是前端算的，是逐目标调 `GET /goals/{id}/stats` 拿 `overdueTasks` 累加。后端定义（[goals.py:320-324](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261103_01/gr-visual-r2/backend/app/api/routes/goals.py#L320-L324)）：

```sql
due_date IS NOT NULL AND due_date < today AND status != 'COMPLETED'
```

`today` 取 `datetime.now(ZoneInfo(USER_TIMEZONE)).date()`，`USER_TIMEZONE` 默认 `Asia/Shanghai`。

### 11.2 `/today` 必须复用同一判定，不能各算各的

`/today` 不调 `/stats`（会把请求数从 N 翻到 2N，且拿不到「逾期几天」），所以**共用的不是响应，是判定与日期基准**。为此新增唯一口径文件 `frontend/src/utils/due.ts`：

| 导出 | 定义 | 对应后端 |
| --- | --- | --- |
| `DUE_TIMEZONE` | `'Asia/Shanghai'` | `USER_TIMEZONE` 默认值 |
| `todayISO(now?)` | `Intl.DateTimeFormat('en-CA', { timeZone: DUE_TIMEZONE })` → `YYYY-MM-DD` | `datetime.now(ZoneInfo(...)).date()` |
| `isOverdueTask(task, today)` | `status !== 'COMPLETED' && dueDate != null && dueDate < today` | `overdueTasks` 的 WHERE |
| `isDueTodayTask(task, today)` | `status !== 'COMPLETED' && dueDate === today` | 本页新增语义，日期基准同上 |
| `overdueDays(task, today)` | 两个 `YYYY-MM-DD` 字符串的日历日差 | 仅展示用 |

**写死的共用点**：`/today` 只允许通过这三个函数判定，不允许在页面里直接写 `dayjs(task.dueDate).diff(...)`。日期字符串比较而非 `dayjs` 时刻比较，避免「今天 23:59 算不算逾期」的分歧。

### 11.3 防漂移

- `utils/due.test.ts` 覆盖后端 WHERE 的四个分支：`dueDate=null`（不算）、`today-1`（算）、`today`（不算）、`COMPLETED`（不算）。
- 跨 UTC 日界：固定时刻 `2026-11-14T15:59:00Z`（上海 23:59 → 11-14）与 `16:00:00Z`（上海 00:00 → 11-15），断言 `todayISO` 的结果，证明不跟浏览器本地时区漂。
- 与统计页的一致性不靠肉眼：同一份 fixture 分别用 `isOverdueTask` 计数和 `stats.overdueTasks` 的构造值比对，两者必须相等（页面测试里断言顶部「N 项已逾期」等于 fixture 的统计值）。

### 11.4 已知未统一处

`GoalsPage` 的「3 天内到期」用本地 `dayjs()` 算，`relativeDueLabel` 也用浏览器本地日界；它们不是逾期口径，本次不动。若浏览器时区不是 `Asia/Shanghai`，这些辅助标签可能与逾期的判定差一天——记录在案，D2 统一时一起处理。

## 12. 开工前补充②：四种降级形态

渲染优先级写死为 **`error` → `loading` → `empty` → 正常**。接口失败**不得**落到空态：空态文案「今天没有安排」会把「读取失败」误报成「没有任务」，这是本 PR 的红线。

| 情况 | 判据 | 首屏长什么样 | 复用组件 |
| --- | --- | --- | --- |
| 零目标 | `!error && !loading && goals.length === 0` | 日期头保留；`EmptyState`：「还没有目标，先建一个」+ 说明「建好后，逾期和今天到期的任务会自动出现在这里」+ 主按钮「新建目标」+ 次按钮「填充演示数据」（demo 模式才显示） | `EmptyState`（默认 info 变体） |
| 零任务（有目标，没有今天/逾期/进行中） | `tasks.filter(未完成).length === 0`，或今天清单为空 | 日期头 + 一句话「今天没有到期任务」；`EmptyState` 文案「今天没有要做的事」+ 说明「可以去目标里给阶段加任务」+ 「查看全部目标」；下方「接下来三天」若也为空，显示「未来三天也没有排期」 | `EmptyState` |
| 接口 500 / 网络失败 | `error !== null && !loading` | `EmptyState variant="error"`：标题「今天读取失败」，描述「任务没有读出来，这不代表今天没有安排。」+ 原样展示 `error` 一行（小字）+ 主按钮「重试」（调 `store.refresh`）；**不渲染任何 0 件 / 空列表文案** | `EmptyState variant="error"`（与 `GoalsPage` 失败态同一组件同一写法） |
| 登录过期 | API 返回 401，会话层判定失效 | 由 `RequireSession` 重定向到 `/login?next=/today`（既有行为，不改）；若在页面内刷新时遇到 401，`store.error` 有值即走上面的错误态，不白屏 | `RequireSession` + `EmptyState variant="error"` |

`/` 默认落到 `/today` 之后的首屏：

- `HomeGate`：会话检查中 → 既有的 `LoadingBlock`（不是空白）；已进入 → `/today`；未进入 → `/login`。
- `/today` 本身用 `DelayedSkeleton`（`active={loading}`，`variant="table"`）兜住 200ms 内的骨架，**不会出现白屏或空壳**。
- 首屏内容高度由「日期头 + 今日清单」承担，不依赖「接下来三天」；后者为空时只留一行提示，不塌成空白。

## 13. 开工前补充③：请求数与耗时

### 13.1 先纠正一个前提

提案第 3 条写「`GET /goals` + 每个目标 `GET /goals/{id}`」，实测发现**这件事外壳已经做了**：api 模式的 store 在应用启动时 `refresh()` 一次拉全量（[api/store.tsx:61-88](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261103_01/gr-visual-r2/frontend/src/api/store.tsx#L61-L88)）：

```
1  GET /goals
N  GET /goals/{id}                （Promise.all，并行）
N  GET /goals/{id}/proposals      （Promise.all，并行）
M  GET /goals/{id}/tasks/{tid}/logs（按任务，Promise.all，单个失败不整页失败）
```

所以 **`/today` 页面自身新增请求数 = 0**：它只读 `state.goals / state.tasks / state.logs`，切到该路由不会额外发请求，也不会重复 `refresh`。真正要估的是「首次进入应用（现在默认落到 `/today`）」这一次 hydrate 的代价。

### 13.2 单请求实测（本机 nginx→uvicorn 回环，10 次取样）

| 接口 | p50 | max |
| --- | --- | --- |
| `GET /goals` | 14ms | 32ms |
| `GET /goals/{id}` | 11ms | 35ms |
| `GET /goals/{id}/proposals` | 10ms | 29ms |
| `GET /goals/{id}/tasks/{tid}/logs` | 6ms | 8ms |

demo 数据实测：3 个目标、17 个任务，即 `M ≈ 5.7N`。下表按 `M = 6N` 估（比 4N 更接近实测，不美化）。

### 13.3 1 / 3 / 10 个目标

| 目标数 | 请求数 `1+2N+6N` | 串行累加（完全不并行） | 分层并行（浏览器 6 连接/域） |
| --- | --- | --- | --- |
| 1 | 9 | 14 + 11 + 10 + 6×6 = **71ms** | 14 + 11 + 10 + 6 ≈ **41ms** |
| 3 | 25 | 14 + 33 + 30 + 18×6 = **185ms** | 实测 **284ms**（含 `/auth/me`，见 13.4） |
| 10 | 81 | 14 + 110 + 100 + 60×6 = **584ms** | 14 + 2波×11 + 2波×10 + 10波×9 ≈ **135ms** |

结论：

- 现有实现是**分层并行**（每层 `Promise.all`）：10 个目标仍是 4 层，百毫秒级；同样 81 个请求若串行发，p50 584ms，抖动下可到秒级，所以「保持并行、不引入串行」是硬约束。
- 代价不在 `/today`，而在应用启动 hydrate；这与现在进入 `/dashboard` 完全一样，没有新增负担。
- 真正的优化点（把 N+M 个请求合并成一个 `/today` 聚合接口）留到 PR-E2 之后，本 PR 不做。

### 13.4 实测回填（CDP，`measure-requests.mjs`）

`node docs/testing/evidence/2026-11-15/pr-e/measure-requests.mjs`（headless Chrome，1440×900，本机 nginx→uvicorn），原始数据 `requests.json`：

| 观察点 | 实测 |
| --- | --- |
| 地址栏打开 `/` 的最终落点 | `/today`（`landingPath`） |
| hydrate 期间 `/api/v1` 请求总数 | **25**：`/auth/me` 1 + `/goals` 1 + `/goals/{id}` 3 + `/goals/{id}/proposals` 3 + `/tasks/{id}/execution-logs` 17 |
| `/api/v1/goals` 出现次数 | **1**（没有重复 refresh） |
| 最后一个 API 条目结束时刻 | **284.1ms**（相对 navigationStart，含登录态检查与 17 条日志并行） |
| 单条最慢 | `execution-logs` 129.5ms（并行尾部，不是串行累加） |
| `/goals` → `/today` 站内切换 | **0 个 `/api/v1` 请求**，切换后 5 行任务仍在（读 store） |
| 首屏任务行数 | 5（`rowsAfterSwitch` 与 `taskRows` 一致） |

即：`/today` 自身新增请求 0，默认落点的开销 = 原本进入任何页面都要付的 hydrate；实测 25 个请求在 284ms 内跑完，没有串行。截图 `today-landing.png`。
