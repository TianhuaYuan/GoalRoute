# 2026-11-08 视觉验收与 8 分钟讲稿实机彩排

- 仓库基线：`b035edc`（`origin/main`）；A11 修复在分支 `chore/dashboard-a11`
- 运行环境：`http://localhost:8080`（nginx → 本机 FastAPI + PostgreSQL 16，`api` 模式，非 mock）
- 构建核对：九页测量时页面引用 `index-BVGJRmBA.js` / `index-DKrEN8gU.css`；A11 修复后引用 `index-DgZFUMjf.js` / `index-DKGJm3vw.css`，与 `frontend/dist/assets` 逐项一致
- 演示账号：`demo@goalroute.dev / DemoPass123!`
- 测量方式：Chrome headless + CDP，1440×900，`getComputedStyle` 与 `getBoundingClientRect` 取真实值与计算样式；截图为本目录 PNG

> 说明：`*-1440.png`、`acceptance-measure.json` 是修复前采集；本次只做了两处最小样式修复（见文末），修复后已用 `tasks-1440-after-fix.png`、`planning-empty-after-fix.png` 复测。A11 指标区改动后另采 `dashboard-1440-a11.png`、`goal-detail-1440-a11.png`。
>
> **2026-11-15 重拍（事后批注，原文保留）**：本目录的 PNG 已全部替换为按 `origin/main` = `27f1176` 重新构建的当前界面（旧图统一改名 `*-1108.png` 留档，未删除）。拍摄机位仍为 Chrome headless + CDP、1440×900、DPR 1；逐张文件名、实测像素、sha256(12) 与 `/today` 三档实测见 [`05-test-evidence-index.md`](../../../thesis/05-test-evidence-index.md) §3.1。与本文下方 11-08 记录的差异有两处：① 第 1 节/第 3 节的执行记录为 **3→4 行**（本文记 4→5 行，因当前种子目标的执行记录基线是 3 条，非回归）；② 确认成功的落地按钮现为「查看任务」（本文记「查看阶段任务」）。彩排按 `defense-8min-script.md` 分目标执行：看板/执行/日历用「演示 · 八周 Python 基础」，方案/任务用种子目标；同一目标先拖任务再确认会命中 `SOURCE_VERSION_CONFLICT`（2026-11-15 实测）。

## 1. A11–A13 逐页判定

A11：唯一主锚点（≥30px 数字或标题级文本），不与同层元素等权；四张等宽指标卡平铺视为不通过。

| 页面 | A11 | A12 | A13 | 证据 | 备注 |
| --- | --- | --- | --- | --- | --- |
| 统计 `/dashboard` | 通过 | 通过 | 通过 | `dashboard-1440-a11.png`（修复前 `dashboard-1440.png`） | 指标区改为 5 列栅格：`总进度` 占 2 列（实宽 448px，其余各 224px）、28px/600 为全页唯一 28px；逾期 / 本周投入 / 已确认任务 20px/500。首屏不再出现四张等宽卡平铺；实测 ≥19px 文本 8 个，其中 28px 仅 1 个 |
| 目标列表 `/goals` | 通过 | 通过 | 通过 | `goals-1440.png` | H1 20px 为唯一标题级锚点；27 个 12px 为说明与元信息 |
| 新建目标 `/goals/new` | 通过 | 通过 | 通过 | `goal-new-1440.png` | H1 20px 唯一；无卡片阴影、无嵌套卡片 |
| 目标详情 `/goals/:id` | 通过 | 通过 | 通过 | `goal-detail-1440-a11.png`（修复前 `goal-detail-1440.png`） | 进度摘要 `完成率` 为全页唯一 28px/600；同层三列事实（计划分钟 / 实际分钟 / 逾期任务）为 14px/500，已在字号与字重上让位，无需再改 |
| 阶段任务 `/goals/:id/tasks` | 通过 | 通过 | 通过 | `tasks-1440.png`、`tasks-1440-after-fix.png` | H1 20px 唯一；修复前有 2 个 10px 排序箭头，已改 12px |
| 任务看板 `/goals/:id/board` | 通过 | 通过 | 通过 | `board-1440.png` | H1 20px 唯一；列头 16px 标题 + 12px hint |
| 方案预览 `/goals/:id/planning` | 通过 | 通过 | 通过 | `planning-1440.png`、`planning-empty-after-fix.png` | H1 20px 唯一；差异以分区卡呈现，页面无 `table` |
| 执行记录 `/goals/:id/execution` | 通过 | 通过 | 通过 | `execution-1440.png` | H1 20px 唯一；表单与结果表同宽 |
| 日历 `/goals/:id/calendar` | 通过 | 通过 | 通过 | `calendar-1440.png` | H1 20px 唯一；16px×58 为日历格内日期数字，属数据层 |

A12（无卡片阴影、无嵌套卡片）：九页 `boxShadow` 命中均为透明层或控件 inset ring（`.route-legend__mark`、`.spine__status`、输入/按钮 `shadow-xs`），可见卡片阴影 0，`nestedCards` 0，全部通过。

A13（现状 → 动作 → 结果）：九页结构三段可辨；动作后的结果落点已实测四类——看板拖拽（列内移动 + 成功提示）、执行记录保存（表格 4→5 行）、方案确认（差异任务写入 + 「查看阶段任务」）、统计「重新读取」（数值重算）。证据见第 2 节。

## 2. 五项专项复核

| 条目 | 判定 | 实测值 | 证据 | 备注 |
| --- | --- | --- | --- | --- |
| 正文字号未回到 11px | 通过 | 全站正文最小 12px；修复前 tasks 页 2 个 10px 排序箭头，改后为 12px；`small: []` | `tasks-1440-after-fix.png`、`recheck-after-fix.json` | 12/13/14/16/20/28 六档，无 11px |
| 正文行宽受限 | 通过 | 修复前 planning 空态 1120px / 76 字单行铺满；修复后 560px（40em）、2 行（高 48px / 行高 24px） | `planning-empty-after-fix.png`、`recheck-after-fix.json` | board 底部说明 1120px 容器但单行实占约 598px（46 字），非通栏换行；tasks 提示单行 32 字 |
| 字号层级有区分度 | 通过 | 全站仍是 12 / 13 / 14 / 16 / 20 / 28 六档，未新增字号；统计页指标区修复前 28px 出现 6 次，修复后仅 1 次（`总进度`），其余三项 20px/500 | `acceptance-measure.json`、`dashboard-1440-a11.png` | 概览（目标详情）页 28px 始终只有 `完成率` 1 处，无需改动 |
| 表格与看板对齐 | 通过 | dashboard：文本列左、`差` 列右；tasks：预计分钟右、操作右；calendar：数值右；board：列头 16px/400 标题与 12px hint 同基线 | `dashboard-1440.png`、`tasks-1440.png`、`board-1440.png` | execution 空态无数据行，按同组件样式判 |
| 折叠区收起时焦点被跳过 | 通过 | 7 个含 `details` 页面 × 22 步 Tab：折叠区内容命中 0；所有 `inClosedDetails` 命中均为 `<summary>` 本身 | `acceptance-measure.json` → `focus` | dashboard / goal-new 无 `details`，无需走查 |

## 3. 8 分钟讲稿彩排

开场检查与六分钟路径按 `docs/demo/defense-8min-script.md` 实跑。

| 步骤 | 预期 | 实测 | 判定 | 证据 |
| --- | --- | --- | --- | --- |
| §0.1 `docker compose ps` | db/backend/frontend Up，backend healthy | 6 容器 Up，backend/db/frontend healthy | 通过 | 终端输出 |
| §0.2 `/api/v1/ready` | 200 `{"status":"ok"}` | 200 `{"status":"ok"}` | 通过 | 终端输出 |
| §0.3 种子脚本 | `stages=2 tasks=5`、`proposal ... status=PENDING_REVIEW`、`[seed] done` | 完全一致 | 通过 | 终端输出 |
| §0.4 `frontend/dist` 为当天构建 | 存在且为当前构建 | `index-BVGJRmBA.js` / `index-DKrEN8gU.css` 与 8080 引用一致 | 通过 | 终端输出 |
| §0.5 登录页 | 写「数据源：真实 API」 | 一致 | 通过 | `rehearsal-00-login.png` |
| §0.6 `/goals` | 3 个演示目标 | 3 个齐全 | 通过 | `rehearsal-01-goals.png` |
| §0.7 概览 + 日历 | 首屏出数、无红色报错 | 一致 | 通过 | `rehearsal-01-goals.png`、`rehearsal-06-calendar.png` |
| §1 登录 | 进入 `/goals` | 一致 | 通过 | `rehearsal-00-login.png` |
| §1 看板四列 | 待办 / 进行中 / 受阻 / 已完成 | 一致（讲稿旧文案「尚未开始」已修正为「待办」） | 通过 | `rehearsal-02-board.png` |
| §1 拖拽一张待办到进行中 | 卡片移动 + 成功提示 | `data-status` TODO→IN_PROGRESS，出现成功提示 | 通过 | `rehearsal-03-board-moved.png` |
| §1 执行记录 | 保存后表格新增一行、最近一次记录更新 | 4→5 行，「最近一次记录」更新 | 通过 | `rehearsal-04-execution-form.png`、`rehearsal-05-execution-saved.png` |
| §1 日历 | 当月有标记，逾期红 / 临期黄，只读 | 8 个事件；时区口径在「只读投影说明」折叠区内，展开可见 | 通过 | `rehearsal-06-calendar.png` |
| §1 方案预览 | 待审横幅 + 确认并应用 | 「待审建议，尚未生效」+「拒绝方案 / 确认并应用」 | 通过 | `rehearsal-07-planning-pending.png` |
| §1 确认并应用 | 成功提示 +「查看阶段任务」 | 出现「已确认并应用」与「查看阶段任务」 | 通过 | `rehearsal-08-planning-confirmed.png` |
| §1 查看阶段任务 | 差异任务已写入 | 任务表 8 行（种子 5 → 8） | 通过 | `rehearsal-08b-tasks-after-confirm.png` |
| §1 统计 17→20 | 总任务 20 | DB `tasks=20`；页面「已确认任务 20」「4 / 20 已完成」「20 个已确认任务中 4 个完成」 | 通过 | `rehearsal-09-dashboard.png` |
| §1 3:30 生成调整建议（可选） | 出现新的待审方案 | 讲稿标注可选，本次未点 | 未执行 | — |
| §1 4:20 统计 | 3 个目标出现 | 3 个目标齐全 | 通过 | `rehearsal-09-dashboard.png` |
| §1 5:00–5:40 口播 | 不点 UI | 不涉及界面 | 通过 | — |
| §1 5:40 收尾 | 停在统计页 | 停在统计页 | 通过 | `rehearsal-09-dashboard.png` |

脚本逐步判定明细见 `rehearsal-steps.json`。

`rehearsal-09-dashboard.png` 摄于数字滚动动画进行中（「已确认任务」显示 19，而同一屏「4 / 20」已为 20）；动画结束后复采 DOM，四处读数均为 20（`已确认任务 20`、`4 / 20`、`20 个已确认任务`、目标明细 1/8 等）。

数据还原：彩排后已按 `reset-demo.sql` → `scripts/seed/seed_demo.py` → `POST /api/v1/demo/seed` 还原，当前基线为 **3 个目标 / 17 个任务 / 1 个 PENDING_REVIEW 方案**。

### 过程说明（可复现性）

彩排窗口内检测到另有一个进程以 demo 账号访问并应用待审方案（后端日志可见早于本脚本点击的 confirm 请求，09:53 / 09:57 / 10:02 各一次），导致前两次脚本在规划页读到「当前没有待审方案」。确认非本脚本行为后，采用「重置 → 种子 → 填充 → 同一脚本内登录/确认」的连续链路重跑，取得上表结果。若答辩现场同时开着其他自动化或浏览器会话，建议先关闭，否则待审方案可能被提前应用。

## 4. 本次最小修复

| 文件 | 改动 | 原因 |
| --- | --- | --- |
| `frontend/src/pages/PlanningPage.tsx` | 空态说明加 `gr-measure` | 1120px 通栏正文改为 40em（560px） |
| `frontend/src/components/DataTable.tsx` | 排序箭头 `text-[10px]` → `text-2xs` | 消除 off-scale 字号，最小正文 12px |
| `docs/demo/defense-8min-script.md` | 页头文案、看板列名、按钮文案对齐当前 UI | 讲稿三处描述与界面不符 |
| `frontend/src/pages/DashboardPage.tsx` | 指标区 `grid-cols-4` 全等宽 → `sm:grid-cols-5`，`总进度` 占 2 列并保持 `.gr-metric`（28px/600）；其余三项改 `text-xl font-medium`（20px/500） | A11：用位置与留白立层级，不加 34px、不新增字号 |
| `frontend/src/pages/DashboardPage.tsx` | 「当前推进」卡的 `anchorValue` 与「本目标完成率」由 `.gr-metric` 降为 20px/500 | 保证统计页只有 `总进度` 一处 28px，锚点唯一 |

验证：`npm test -- --run` 20 文件 / 129 用例全绿；`VITE_DATA_SOURCE=api npm run build` 通过（`index-DgZFUMjf.js` / `index-DKGJm3vw.css`）；8080 已加载新构建。

## 5. A11 结论（已闭环）

统计页 A11 已修复，未采用「加第七档 34px」方案：字号阶梯保持 28/20/16/14/13/12 六档，层级改由位置与留白表达——`总进度` 在 5 列栅格中占 2 列（448px vs 224px）并用 28px/600，其余三项 20px/500。

概览（目标详情）页无需改动：`GoalProgressSummary` 的 `完成率` 已是全页唯一 28px/600，同层三列事实为 14px/500，本就在字号与字重上低于锚点；把三列抬到 20px 反而会削弱主次，因此保持原样。

修复后复测：统计页 ≥19px 文本 8 个，28px 仅 1 个；两页截图见 `dashboard-1440-a11.png`、`goal-detail-1440-a11.png`。

## 6. 空态与失败态三段（仓库测试，不改上面的数字）

§1–§5 的视口、字号分布、彩排计数和「20 文件 / 129 用例」都是 2026-11-08 的实测，保持原样。

其后补上的覆盖，不重写这些冻结数字：

- 空态与失败态的「现状 → 可执行动作 → 结果」由 `frontend/src/test/narrative.ts` 和页面测试断言。上面的 A13 只覆盖九页主路径和四类动作落点。
- 看板列头：`acceptance-measure.json` 的 `boardHead` 记成 16px/400，量的是外层 `span.flex` 的继承字号；当时 h2 `.board__col-title` 实际是 13px。现改为 16px/600，与 12px hint 拉开 4px。未加 34px，阶梯仍是 12 / 13 / 14 / 16 / 20 / 28。
