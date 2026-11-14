# PR-E1：`/today` 页面与默认落点

关联方案：[pr-e-plan.md](./pr-e-plan.md)（§11 口径同源、§12 四种降级、§13 请求数）。

## 0. 结论

- `/` 已落到 `/today`；侧栏「工作台 › 今天」置顶且独立成组；面包屑「工作台 › 今天」；`G` 连按链首位加 `H`。
- 「逾期」「今天到期」只由 [due.ts](../../../../../frontend/src/utils/due.ts) 判定，与后端 `overdueTasks` 的 WHERE、与 `Asia/Shanghai` 日界同源；页面里没有第二套日期算法。
- 四种降级各有独立文案与组件，**接口失败不落空态**；`/` → `/today` 首屏不白屏（`HomeGate` 用 `LoadingBlock`，页面用 `DelayedSkeleton`）。
- `/today` 自身新增请求 **0**；默认落点的 hydrate 实测 25 个 `/api/v1` 请求、284.1ms 内结束，站内切回 `/today` 不产生新请求。

## 1. 改动文件

| 文件 | 性质 | 说明 |
| --- | --- | --- |
| `frontend/src/utils/due.ts` | 新增 | 唯一口径：`DUE_TIMEZONE`、`todayISO`、`isOverdueTask`、`isDueTodayTask`、`overdueDays`、`addDays`、`daysBetween` |
| `frontend/src/utils/due.test.ts` | 新增 | 跨 UTC 日界 + 后端 WHERE 四分支 |
| `frontend/src/pages/TodayPage.tsx` | 新增 | 日期头、今日清单（逾期 → 今天到期 → 进行中）、行内记一笔、接下来三天、四种降级 |
| `frontend/src/pages/TodayPage.test.tsx` | 新增 | 排序/计数、错误态、零目标、零任务、行内记一笔 |
| `frontend/src/App.tsx` | 修改 | `HomeGate` 落 `/today`；`/today` 路由（同步引入，避免首屏 Suspense 闪烁） |
| `frontend/src/components/AppShell.tsx` | 修改 | 侧栏「工作台 › 今天」置顶、Brand 指向 `/today`、面包屑、`G H` |
| `docs/testing/evidence/2026-11-15/pr-e/pr-e-plan.md` | 修改 | 追加 §11–§13 与实测回填 |
| `docs/testing/evidence/2026-11-15/pr-e/measure-requests.mjs` | 新增 | CDP 量测脚本（§13.4） |
| `docs/testing/evidence/2026-11-15/pr-e/requests.json` | 新增 | 原始量测数据 |
| `docs/testing/evidence/2026-11-15/pr-e/today-landing.png` | 新增 | 从 `/` 落到 `/today` 的首屏截图 |

## 2. 口径同源（§11）

- 后端：`due_date IS NOT NULL AND due_date < today AND status != 'COMPLETED'`，`today = datetime.now(ZoneInfo('Asia/Shanghai')).date()`。
- 前端：`todayISO()` 用 `Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' })` 取 `YYYY-MM-DD`，逾期判定做**日期字符串比较**，不比较时刻。
- 页面里搜索不到 `dayjs(...).diff`：`TodayPage` 全部经由 `due.ts`。
- 防漂移：`due.test.ts` 固定 `2026-11-14T15:59:00Z`（上海 23:59 → `11-14`）与 `16:00:00Z`（上海 00:00 → `11-15`）；后端 WHERE 的 null / 昨天 / 今天 / COMPLETED 四分支逐条断言；页面测试断言顶部计数 `2 项已逾期 · 1 项今天到期` 与 fixture 一致。
- 已知未统一：`GoalsPage` 的「3 天内到期」与 `relativeDueLabel` 仍用浏览器本地日界，不是逾期口径，本次不动，已记录在 §11.4。

## 3. 四种降级（§12）

渲染优先级写死为 `error → loading → empty → 正常`；错误态与空态均复用站内组件，没有手写新样式。

| 情况 | 首屏 | 复用组件 | 测试 |
| --- | --- | --- | --- |
| 零目标 | 日期头 + 「还没有目标」+ 「新建目标」（api 模式）+「填充演示数据」（mock 模式）；「接下来三天」整块隐藏 | `EmptyState` | `TodayPage.test.tsx` ③ |
| 零任务（有目标、今天清单为空） | 日期头 + 「今天没有要做的事」+「查看全部目标」；「接下来三天」为空时只留一行「未来三天没有排期。」 | `EmptyState` | ④ |
| 接口 500 / 网络失败 | `EmptyState variant="error"`：标题「今天读取失败」+ 描述「任务没有读出来，这不代表今天没有安排。」+ 原样 `error` 一行 + 「重试」→ `refresh()`；**不出现任何空态文案** | `EmptyState variant="error"` | ②（同时断言 `今天没有要做的事` / `还没有目标` 为 null） |
| 登录过期（401） | `RequireSession` 重定向 `/login`（既有行为不改，本次未单独复测）；页面内刷新遇 401 由 store 写入 `error`，走上面的错误态，不白屏 | `RequireSession` + `EmptyState variant="error"` | 复用既有 `RequireSession` 用例；错误分支由 ② 覆盖 |

首屏不白屏：

- `HomeGate` 会话检查中用既有 `LoadingBlock`（「正在检查会话」）。
- `/today` 加载中用 `DelayedSkeleton`（`variant="table"`），日期头与页面骨架先出现。
- 实测：地址栏打开 `/` → 最终 URL `/today`，首屏有日期头「11 月 15 日 · 周日」、「今天 · 4 项已逾期 · 1 项今天到期」、5 行任务、侧栏置顶项高亮（见 `today-landing.png`）。

## 4. 请求数与耗时（§13）

口径：应用启动时 api store 一次 hydrate `1 + 2N + M`（`M` = 任务数，每个任务一条 `execution-logs`），各层 `Promise.all` 并行；`/today` 只读 `state`。

| 目标数 | 请求数（`1+2N+6N`） | 串行累加 | 分层并行 |
| --- | --- | --- | --- |
| 1 | 9 | 71ms | ~41ms |
| 3 | 25 | 185ms | 实测 284ms（含 `/auth/me`） |
| 10 | 81 | 584ms | ~135ms |

实测（`requests.json`，demo 数据 N=3、任务 17）：

- 总请求 25 = `/auth/me` 1 + `/goals` 1 + `/goals/{id}` 3 + `/goals/{id}/proposals` 3 + `/tasks/{id}/execution-logs` 17。
- `/api/v1/goals` 只出现 1 次（没有重复 `refresh`）。
- 最后一个 API 条目结束于 **284.1ms**（相对 navigationStart）；单条最慢 129.5ms，是并行尾部。
- `/goals` → `/today` 站内切换：**0 个 `/api/v1` 请求**。
- 结论：`/today` 没有新增网络负担；串行化会让 10 目标从 ~135ms 变成 584ms，因此保持分层并行是硬约束。聚合接口（`/today` 一次拿全）留到 PR-E2 之后，本 PR 不做。

## 5. 焦点与按钮

- `/today` 未定义任何自定义按钮样式：主按钮「记一笔」、行内「记一笔 / 完成 / 保存 / 取消」全部用站内 `Button`，直接继承 PR-D1 的 2px 焦点环 + 2px offset 与按下态。
- 主按钮禁用条件：所有未完成任务为空时禁用（`title` 说明先建任务）。

## 6. 验收命令与结果

```powershell
# 前端单测（29 文件 / 177 用例）
npm test
# api 模式构建
$env:VITE_DATA_SOURCE="api"; npm run build
# 量测
node docs/testing/evidence/2026-11-15/pr-e/measure-requests.mjs
```

- `npm test`：29 文件 / 177 用例通过。
- `npm run build`（api 模式）：`✓ built in 16.18s`。
- 量测：登录 200 → `landingPath=/today` → 25 个 API 请求 / 284.1ms。

## 7. 守住非目标（§6 的 10 条）

未做：跨目标全量任务页、批量延期/完成/拖拽、提醒/推送/订阅、「智能推荐」、周视图/月视图、多时区切换、离线缓存/乐观写入、`n`/`j/k` 快捷键、替换统计页、新主题/新圆角/新按钮变体。

## 8. 未做项与遗留

- 方案 §1.4 的行内「⋯」菜单（延期到今天 / 打开任务 / 受阻）未实现：本轮先保证排序与记一笔，"⋯" 里的单项延期要新的 `PATCH` 语义，不塞进 E1。
- `/tasks` 全局页不存在，所以页头「全部任务」指向 `/goals`。
- 跨天提示（§5.4 的「已跨天，点此刷新」）未实现：页面按打开时刻计算，不做列表自动重排；D2 统一空/错误态时一并评估。
- 登录页字段 `aria-invalid`、`segmented` 2px 双层焦点环按用户口径留在 D2。
- `GoalsPage` 的「3 天内到期」本地日界（§11.4）未改，留 D2。
