# 2026-11-14 第四轮视觉打磨验收

- 视口：1440×900 与 1280×800（CDP `Emulation.setDeviceMetricsOverride`，light 主题）
- 数据：`VITE_DATA_SOURCE=api`，dev server（5173）代理本机 8000 后端，演示账号 `demo@goalroute.dev`；改造前后同一份数据
- 基线：`main` @ `b580e95`（#186 squash 后）；改造分支 `feat/frontend-visual-round4`
- 采集：同目录 `capture.mjs`，`TAG` 标记轮次、`ONLY` 限定页面；产物 `{page}-{width}-{TAG}.png` 与 `measure-{TAG}.json`
- 页面：`/dashboard`、`/goals`、`/goals/{八周 Python}/board`、`/goals/{八周 Python}/tasks`、`/goals/{八周 Python}`

## 范围

只做三件事：统计页「当前推进」卡重做、字号/行高基线抬一档、任务表「完成条件」截断处理。其余页面仅被动继承字号与行高。

## 对照图

| 页面 | 1440 改造前 | 1440 最终 | 1280 改造前 | 1280 最终 |
| --- | --- | --- | --- | --- |
| 统计 | `dashboard-1440-before.png` | `dashboard-1440-item3.png` | `dashboard-1280-before.png` | `dashboard-1280-item3.png` |
| 目标列表 | `goals-1440-before.png` | `goals-1440-item3.png` | `goals-1280-before.png` | `goals-1280-item3.png` |
| 任务看板 | `board-1440-before.png` | `board-1440-item3.png` | `board-1280-before.png` | `board-1280-item3.png` |
| 任务表 | `tasks-1440-before.png` | `tasks-1440-item3.png` | `tasks-1280-before.png` | `tasks-1280-item3.png` |
| 阶段任务 | `goal-detail-1440-before.png` | `goal-detail-1440-item3.png` | `goal-detail-1280-before.png` | `goal-detail-1280-item3.png` |

中间态：`dashboard-*-item1.png`（焦点卡重做）、`dashboard|board|tasks|goals|goal-detail-*-item2.png`（字号与行高）。量测原始值：`measure-before.json`、`measure-item1.json`、`measure-item2.json`、`measure-item3.json`。

## 三项判定

### 1. 统计页「当前推进」卡

- 结构：外层 `grid sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-8 p-6`。左栏为目标身份与进度叙事（标题 → 分类/截止/每周分钟 → 完成进度 + 进度条 → 当前阶段/3 天内到期）；右栏是逾期 / 任务 / 计划分钟 / 实际分钟四个同口径数值。
- 对齐实测（1440，`measure-item3.json` → `dashboard.focusBoxes`）：右栏四个 `dt` 全部 `y=317`（第二排 `y=387`），四个 `dd` 全部 `y=343`（第二排 `y=413`），`x` 两列固定 1016 / 1211，无错位；左栏 `dt y=483`、`dd y=509`，两列 `x=313` / `648`。标签 13px、数值 16px，标签在上、数值在下，左对齐。
- 逾期：数值本身用 `--gr-danger-fg`（浅色 `#b42318`），单位「项」保持 12px muted；顶部 KPI 的逾期数同样为红色（`NumberTicker` 传入 `text-[var(--gr-danger-fg)]`，避免其内置 `text-foreground` 覆盖）。卡内不再有孤立大号数字。
- 「打开目标详情」为 outline 次级按钮 + `ArrowRight` 图标，位于右栏底部与左栏网格同底。
- 卡内已删除 `anchorValue` / `anchorLabel` / `conclusion` 三处文案（含「先处理逾期再推进其余任务」），只剩标签与数值。

### 2. 字号与行高

卡片/表格/列表字号沿用 12 / 13 / 14 / 16 四档，本轮抬高的是行高与间距，实测（1440）：

| 位置 | 字号 / 行高 |
| --- | --- |
| 页面标题 `h1` | 20 / 28 |
| 正文、表格单元格 `table td`（任务表） | 14 / 21 |
| 表格表头 `th`（任务表） | 14 / 21 |
| 卡片标题、看板卡片标题 | 14 / 22 |
| 侧栏导航 | 14 / 22 |
| 卡片标签 `gr-label`、看板元信息 | 13 / 20–21 |
| 辅助信息（单位、计数、状态胶囊） | 12 / 20 |

- 行高：任务表行内边距 `py-2`（small）/ `py-2.5`；看板卡片 `padding: 10px 12px 12px`、行间 `gap: 10px`、标题与元信息之间 `gap: 8px`，红色日期行不再贴住标题。
- 看板列网格由 `minmax(240px,1fr)` 改为 `minmax(220px,1fr)`：1280 内容区 976 下四列（220×4 + 16×3 = 928）完整落在视口内，`board-1280-item3.png` 无横向溢出。
- 未出现新的截断：看板 8 张卡片标题 `truncated=false`（`measure-item3.json` → `board.titles`）；任务表 `fits=true`，九列不横向溢出。1280 任务表因「完成条件」两行显示，内容高 854（一屏 800，需滚动约 54px），属内容增高而非裁切。

### 3.「完成条件」截断

- 选择**两行折行**而不是 hover tooltip：任务表在 1280 下已有九列，hover 才能看到全文会让较长条件默认不可读；两行折行在 152px 列宽内可见约 18 个汉字，与表格整体密度更协调，也不引入悬停态差异。
- 实现：`CriteriaCell` 简化为 `<span className="line-clamp-2" title={text}>`，两行后仍溢出的极端文本由原生 `title` 兜底全文。
- 实测（`criteria` 探针，前 6 行，1440 / 1280 一致）：单元格高 63px（两行 42px）或 49px（一行 21px），`clipped=false`，六行 `title` 均带全文。截图见 `tasks-1440-item3.png` / `tasks-1280-item3.png`。

## 量测摘要（内容最低元素到视口底 / 页面内容高）

| 页面 | 1440 前 | 1440 后 | 1280 前 | 1280 后 |
| --- | --- | --- | --- | --- |
| 统计 | 0 / 1342 | 0 / 1351 | 0 / 1342 | 0 / 1351 |
| 目标列表 | 86 / 900 | 86 / 900 | 0 / 814 | 0 / 814 |
| 任务看板 | 20 / 900 | 20 / 900 | 20 / 800 | 20 / 800 |
| 任务表 | 147.61 / 900 | 45.61 / 900 | 47.61 / 800 | 0 / 854 |
| 阶段任务 | 0 / 1382 | 0 / 1382 | 0 / 1382 | 0 / 1382 |

统计页与阶段任务内容高度超过一屏，`bottomGap` 记 0；看板两档均为一屏内 20px 留白。

## 附带修正（同属看板卡片信息正确性）

已完成列此前仍显示「逾期 7 天」，与绿色「已完成」并排自相矛盾。现改为已完成任务元信息首段显示「已完成」，颜色为 muted；未改其他列的相对日期口径。

## 复现

```powershell
cd frontend
$env:VITE_DATA_SOURCE="api"; $env:VITE_API_PROXY_TARGET="http://127.0.0.1:8000"
npm run dev -- --port 5173 --strictPort

cd ..\docs\testing\evidence\2026-11-14\round4
$env:TAG="item3"; node capture.mjs
```

单页复采：`$env:ONLY="tasks"`（逗号分隔多个页面）。
