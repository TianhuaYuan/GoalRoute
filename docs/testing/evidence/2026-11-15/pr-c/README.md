# PR-C 组件收敛 — 证据

日期：2026-11-15　分支：`feat/component-pr-c`　基线：`80e0110`

## 1. 范围（按拍板的四件事 + 两处文案）

| # | 项 | 做法 |
|---|---|---|
| 1 | 面包屑只留一条 | `PageContainer` 删除 `breadcrumb` 属性与渲染，10 个页面共 27 处调用一并删掉；顶栏 `AppShell` 的完整路径保留 |
| 2 | 圆角四档 | 4 / 8 / 12 / 999；清掉全部 `rounded-[Npx]`，并把 6px（md）与 2px（xs）两档合并掉 |
| 3 | 按钮瘦身 | 删零引用的 `link` variant 与 `lg` / `icon` size；`secondary` 与 `icon-xs` 有引用，保留（见 §4） |
| 4 | 进度条统一 | 新增 `ProgressBar`，5 处收敛为 1 个组件，补 3 处 aria |
| 5 | 逾期提示 | 「逾期 4 其中 4 项 3 天内到期」→「逾期 4　另有 4 项 3 天内到期」 |
| 6 | 目标卡投入/计划 | 窄卡两行改为标签左、数值右对齐的网格，长数值折行后不再参差 |

顺手修掉的两处 PR-B 遗留折行（同页、同类型缺陷）：统计页「本周投入 3 小时 50 分」在 1024 折成两行；当前推进卡「计划 6 小时 15 分」折行。数值加 `whitespace-nowrap`，四项统一 `text-base`。

## 2. 圆角收敛结果

类名层（`frontend/src`，含测试）：

| 类名 | 处数 | 实际值 | 用途 |
|---|---|---|---|
| `rounded-sm` | 34 | 4px | 输入框、菜单项、行内控件、骨架块 |
| `rounded-lg` | 18 | 8px | 卡片、按钮、提示条、面板 |
| `rounded-xl` | 6 | 12px | Dialog、下拉/选择浮层、Command 面板 |
| `rounded-full` | 12 | 999px | 胶囊徽章、圆点、进度条、开关 |
| `rounded-[inherit]` | 2 | 继承 | BorderBeam / CardSpotlight 的遮罩层，必须继承父级 |

CSS 声明层（`index.css`）：`999px ×7`、`var(--gr-radius-sm)=4px ×4`、`var(--gr-radius-xs)=4px ×3`、`var(--gr-radius-md)=8px ×1`、`var(--gr-radius-lg)=8px ×1`、`0 ×3`（图例方块、旋转菱形标记）、`50% ×7`（状态点、里程碑）。

token 改动：`--radius-xl` 10→12、`--radius-md` 6→8、`--radius-2xl` 10→12、`--gr-radius-md` 6→8、`--gr-radius-lg` 10→8、`--gr-radius-xs` 2→4。全站不再出现 2 / 6 / 10px 三个中间值。

`rounded-[Npx]` 清零，唯一残留的任意值是 `[inherit]`（非像素值，遮罩层必需）。

## 3. 面包屑去重

`frontend/src/pages` 下 `breadcrumb|Breadcrumb` 检索结果：**No matches found**。

四档视口实测（`measure-pages.mjs`）：24 个状态（6 页 × 4 档）中 `pageCrumbs>0` 为 **0**；`topBarCrumb` 每页都有值，例如：

```
工作台 目标列表 演示 · 八周 Python 基础 阶段任务
```

## 4. 按钮：先验证再删

按要求先搜 `variant={` / `size={` 与模板拼接，结论与清点文档不一致：

- `secondary` **有引用**：`GoalsPage.tsx:264` `variant={segment === key ? 'secondary' : 'ghost'}`，是三元表达式，不能删。
- `icon-xs` **有引用**：`TasksPage.tsx:362,375`（行内改期限/删除的小按钮），不能删。
- `link`：全站 0 处，删除。`index.css` 里描述它与 `:focus-visible` 的注释同步移除。
- `lg` / `icon`：全站 0 处，删除；`icon-sm` / `icon-lg` 有引用，保留。

结果：按 `buttonVariants` 的定义数算，**variant 6 → 5、size 8 → 6**（改动前 6 个 variant 含 `link`，8 个 size 含 `lg` / `icon`）。若只数 `default` 之外的显式档位，则是 variant 5 → 4、size 7 → 5；这个基准与定义数差 1，引用时必须写明按哪种口径数，否则下一个人会以为库里只剩 4 个 variant / 5 个 size（2026-11-15 复核更正，原写「5 → 4 / 6 → 5」两种口径都对不上）。没有 `variant={template}`、`size={template}` 的调用点。

## 5. 进度条

`frontend/src/components/ProgressBar.tsx`：`role="progressbar"` + `aria-label` / `aria-valuenow` / `aria-valuemin` / `aria-valuemax` 全部内置，`label` 必填；高度两档（`sm` 4px 行内 / `md` 6px 卡片），轨道两色，圆角胶囊。

| 原位置 | 处理 |
|---|---|
| `GoalProgressSummary` 完成率 | 换组件，原有 aria 保留 |
| 统计页「当前推进」 | 换组件，`track="neutral"` |
| 统计页「各目标完成率」 | 换组件，补 aria（每条带目标名与百分比） |
| 统计页「目标明细」迷你条 | 换组件，补 aria |
| 目标列表卡片迷你条 | 换组件，补 aria |

附带：原「各目标完成率」容器是 `role="img"` 包整张图，内部进度条对读屏不可见；改为 `<ul aria-label>`，逐条暴露名称与数值。`DashboardPage.test.tsx` 的断言随之从 `img` 改为 `list` + `progressbar` 数量。

高度只有两档：原 8px（`h-2`）的「各目标完成率」条降为 6px，与卡片主体一致；4px 只用于行内迷你条。

## 6. 四档零溢出复核

`measure-pages.mjs`：768 / 1024 / 1180 / 1440 × 6 页（目标列表、目标详情、任务、看板、方案预览、统计）= 24 个状态。

```
states=24 overflow=0 pageCrumbs>0=0
```

`page-overflow.json` 记录了每档的 `docScrollWidth`、`docClientWidth`、`pageOverflow`、`pageCrumbs`、`topBarCrumb`、`h1`，24 条全部 `pageOverflow=0`。

截图（1024）：`goals-1024.png`、`dashboard-1024.png`。

量测注意：`node measure-pages.mjs` 是硬刷新逐页导航，偶发一次落到落地页（demo 登录态在硬刷新时的启动竞态，与本 PR 无关）；重跑即恢复，本次数据取自全部命中目标页的一轮。

## 7. 双绿

- `npm test`：26 files / **163 tests passed**
- `$env:VITE_DATA_SOURCE="api"; npm run build`：**built in 10.26s**（含 tsc）

## 8. 改动量

`git diff --stat`（tracked）：**32 files changed, 140 insertions(+), 230 deletions(-)**；新增 `ProgressBar.tsx` 39 行、本目录 4 个文件。

## 9. 本轮未做（需你点头再做）

> 下列四项已在 §10 追补轮完成，本节原文保留，作为当时的口径记录。

- 统计页「各目标完成率」「目标明细」板块标题仍 24/600 深色。按上一轮「PR-C 收敛组件时一起评估」的口径做了评估：同页 H1 是 24/500 muted，指标 28/600，两处 24/600 深色确实与主指标同级。建议降到 20/600，但这不在本轮四件事里，未改。
- 清点文档 §2 空态迁移（`EmptyState` 加 icon + 180ms 入场）、§3 `STATUS_FILL` 去重（4 行）。前者是视觉变更，后者属纯去重；两者都未被列入本轮拍板范围，未动。
- `MetricAnchor.tsx`（107 行）仍未被引用，删除需你确认。
- 表格 `fontSize: 13`（清点 §2）未改，与 6 列宽度验收绑定，留到下一轮改宽度时一起看。

## 10. 追补轮（2026-11-15）：余下五类

| # | 项 | 改动 |
|---|---|---|
| 1 | 板块标题 24/600 → 20 | `DashboardPage.tsx` 三处 `text-h2` → `text-xl`：各目标完成率、目标明细，以及同级的「状态分布」。§9 只记了两处；实际同页第三个板块标题也是 24/600，只降两处会让「状态分布」比另两个板块更重，故三处一并降。 |
| 2 | 空态迁移 `EmptyState` | 4 处手写空态换 `EmptyState`（`size="compact"`、`bordered={false}`）：`ExecutionPage` 最近一次记录、全部记录表空态，`TasksPage` 空结果（表格与移动卡片共用），`DetailSpine` 路线空态。角色统一为 `role="status"`，图标与 180ms 入场由组件提供。 |
| 3 | `STATUS_FILL` 去重 | 映射表从 `GoalProgressSummary.tsx` 移到 `StatusTag.tsx`，导出 `statusFillClass(status)`；页面只留调用，`--gr-status-*` 的映射从两份变一份。 |
| 4 | 删 `MetricAnchor` | 删除 `MetricAnchor.tsx`、`MetricAnchor.test.tsx`；同步删 `.dash-meter` / `.dash-meter__fill` 与已成死规则的 `.detail-summary__anchor` 覆盖块。全仓检索 `MetricAnchor|dash-meter` = 0。 |
| 5 | 表格 13px 收 token | 核查结论：无需改动。`ui/table.tsx` 正文 `text-sm`、表头 `text-xs` 在 `@theme` 中都解析到 `--text-sm` / `--text-xs`（13px）；`frontend/src` 内 `fontSize` 字面量 0 处、`text-[13px]` 0 处。13px 已在 token 层，不存在裸值。 |

### 验证

- 测试：`npx vitest run --maxWorkers=1` → **28 files / 176 tests passed**（基线 29/177；删掉 `MetricAnchor.test.tsx` 的 1 文件 1 用例）。默认并行 `npm test` 在本机触发 worker OOM（每个 worker 的堆被环境压到 ~50MB，改动前同样存在），单 worker 全绿；CI 为 Node 22 正常内存，仍跑默认 `npm test`。
- 构建：`$env:VITE_DATA_SOURCE="api"; npm run build` → **built in 13.30s**（含 tsc；命令整体 20.17s）。
- 移动端断点、配色、`/settings/model` 未触碰；无新增组件。

## 11. 待办（跨 PR，不在本轮）

1. **hydrate 一次拉 17 次 `execution-logs`**：与 E2 的 `GET /execution-logs?from&to` 按日查询同一根因（当前按任务、无区间）。E2 落地后评估是否改为按需/按区间拉取。
2. **E1 遗留交互**：`/today` 行内「⋯」延期/受阻菜单、跨天提示（次日回看时「昨天」与「今天」的口径提示）。E1 未实现，留待后续 PR。

> 记录时间：2026-11-15；本轮改动接在 `205ec79` 之后。
