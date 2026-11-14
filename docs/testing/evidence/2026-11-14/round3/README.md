# 2026-11-14 第三轮视觉打磨验收

- 视口：1440×900 与 1280×800（CDP `Emulation.setDeviceMetricsOverride`，light 主题）
- 数据：`VITE_DATA_SOURCE=api`，dev server（5173）代理到本机 8000 后端，演示账号 `demo@goalroute.dev`
- 采集：同目录 `capture.mjs`；同一 dev server 上先切到 `main`（`11c3c5f`）跑 `TAG=before`，再切回 `chore/frontend-visual-round3` 跑 `TAG=after`，两版页面数据相同
- 页面：`/dashboard`、`/goals`、`/goals/{八周 Python}/board`、`/goals/{八周 Python}/tasks`、`/goals/{八周 Python}`（阶段任务详情）

## 对照图

| 页面 | 1440 改造前 | 1440 改造后 | 1280 改造前 | 1280 改造后 |
| --- | --- | --- | --- | --- |
| 统计 | `dashboard-1440-before.png` | `dashboard-1440-after.png` | `dashboard-1280-before.png` | `dashboard-1280-after.png` |
| 目标列表 | `goals-1440-before.png` | `goals-1440-after.png` | `goals-1280-before.png` | `goals-1280-after.png` |
| 任务看板 | `board-1440-before.png` | `board-1440-after.png` | `board-1280-before.png` | `board-1280-after.png` |
| 任务表 | `tasks-1440-before.png` | `tasks-1440-after.png` | `tasks-1280-before.png` | `tasks-1280-after.png` |
| 阶段任务 | `goal-detail-1440-before.png` | `goal-detail-1440-after.png` | `goal-detail-1280-before.png` | `goal-detail-1280-after.png` |

量测原始值见 `measure-before.json` 与 `measure-after.json`。

## 六项目标与实测判定

1. **卡片浮起**：页面底色 `pageBg` 由 `rgb(255,255,255)` 改为 `rgb(250,250,250)`，卡片维持 `#fff`；目标卡与统计卡 `boxShadow` 实测 `rgba(16,24,40,0.04) 0 1px 2px, rgba(16,24,40,0.06) 0 1px 3px`；看板卡片由 `boxShadow: none` 变为同一阴影。悬停态由 `.gr-card--interactive` / `.board__spotlight:hover` 提亮描边、阴影升一档并上移 1px（规则在 `frontend/src/index.css`，截图不含悬停）。
2. **语义色**：目标列表实测徽章 `overdue` 前景 `rgb(180,35,24)` / 底色 `oklab(0.948 0.016 0.009)` / 边框 `oklab(0.879 0.047 0.027)`；`due-soon` 前景 `rgb(147,55,13)` / 底色 `oklab(0.957 0.010 0.018)`；`progress` 前景 `rgb(37,99,235)`。三者色相分开，远看可区分。`StatusTag` 内部彩色小方块删除，`StatusDot` 改为 6px 语义色圆点。
3. **看板卡片**：状态胶囊实测 68×22，位于卡片右上角（`board.statusPillBox`）；卡片为 `title / status` + `meta` 三区网格，8 张标题 `truncated` 均为 `false`。
4. **分隔线收敛**：目标页指标条去上下边框、卡内 `dl` 去 `border-t`、最近执行去 `divide-y`、维护区去 `border-t`；统计页 KPI 去整块上下边框与格线、焦点卡右列去 `border-l`、最近任务列表去 `border-t/border-b`；改由 `gap` / `mt-*` 留白分组。
5. **侧栏**：12 个入口补齐 lucide 图标并按「目标 / 当前目标 / 概览 / 视图」分组，二级项图标 `opacity-65` 区分层级；「当前目标」组顶部增加目标标题与完成率上下文块；底部实测 `sidebarFooter` 由改造前的 `视图 / 统计`（整片空白）变为 `本地 API / v0.1.0`，折叠时退化为圆点 + tooltip。
6. **任务页提醒**：`alertText` 由「…不做后台主动推送；同一任务同时逾期和受阻时会在两处分别计入。」改为「先处理已逾期，再检查即将到期与受阻；在行尾改状态后这里会重新计数。」，实现口径移入标题右侧 Info 图标的 tooltip。

## 量测摘要（内容最低元素到视口底 / 页面内容高）

| 页面 | 1440 前 | 1440 后 | 1280 前 | 1280 后 |
| --- | --- | --- | --- | --- |
| 统计 | 0 / 1412 | 0 / 1342 | 0 / 1412 | 0 / 1342 |
| 目标列表 | 28 / 900 | 86 / 900 | 0 / 894 | 0 / 814 |
| 任务看板 | 20 / 900 | 20 / 900 | 0 / 873 | 20 / 800 |
| 任务表 | 125.22 / 900 | 147.61 / 900 | 25.22 / 800 | 47.61 / 800 |
| 阶段任务 | 0 / 1382 | 0 / 1382 | 0 / 1382 | 0 / 1382 |

底部留白全部在 150px 内；统计与阶段任务因内容高度超过一屏，`bottomGap` 记 0。看板 1280 由需要滚动（内容高 873）收敛到一屏（800）。

## 任务表列宽

1280 下表格容器内宽 976：改造前 `scroll.x=1100`、`fits=false`，九列横向溢出、提醒列被右侧固定操作列遮挡；改造后 `scroll.x=972`、表格实宽 974、`fits=true`。列宽 100/自适应/100/96/60/76/172/76/80，九列表头单行，完成条件列省略号截断，提醒胶囊完整可见（见 `tasks-1280-after.png`）。

## 范围说明

阶段任务详情页本轮未改版式，仍是时间线 + 语义色节点（不在本次五个重点页的改造项内）。

## 复现

```powershell
cd frontend
$env:VITE_DATA_SOURCE="api"; $env:VITE_API_PROXY_TARGET="http://127.0.0.1:8000"
npm run dev -- --port 5173 --strictPort

cd ..\docs\testing\evidence\2026-11-14\round3
$env:TAG="after"; node capture.mjs
```
