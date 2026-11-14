# PR-B · 全站文案改写

## 范围

按 `docs/testing/evidence/2026-11-14/design-critique/copy.md` 落地：12 个页面 + 共享组件。逐条对照见 [copy-map.md](./copy-map.md)（§2 改写前后 176 行、§3 删除 15 句、§4 12 组术语、§5 24 个空态）。

规则执行情况：

- 空态一律「标题（名词短语）+ 至多一个 ≤12 字动作」，删掉「描述 + 结果」三段式（24 处）。
- 删 15 句解释数据来源 / 口径 / 实现的句子（`服务端差异`、`Mock 模式不会请求后端`、`阈值 3 天`、`0.9×` 等）。
- 四组术语各定一套：状态 `待办`、到期 `3 天内到期 / 逾期 N 天`、方案状态 `待确认 / 已应用 / 已放弃`、时长 `x 小时 y 分`（`formatMinutes`）。理由见 copy-map §4。
- 方案预览空态：位置与文案一起改（见下）。

## 方案预览空态：间距从「屏幕中部」收回页头

改前（`EmptyState` 默认 `py-12` + 外层 `mt-6`，空态内容顶到 72px）：

| 量测（1440，`getBoundingClientRect`） | 改前 | 改后 |
|---|---|---|
| 页头 H1 底部 → 空态块顶部 | 24 | 24 |
| 页头 H1 底部 → 空态**首个可见内容**顶部 | **72** | **40** |

改法：`EmptyState` 默认尺寸由 `min-h-[240px] gap-3 py-12` 改为 `min-h-[240px] gap-3 pt-4 pb-12`（顶部只留 16px，底部保留节奏）。1280 下同值（目标 ≤48 达成）。数字来自 `probe-gap.mjs` 的 live 页面测量，截图不作为依据。

## 截图

`shots/1440/`、`shots/1280/`：12 页各一张（`dashboard` `goals` `goal-new` `goal-detail` `tasks` `board` `calendar` `execution` `planning` `proposals` `sessions` `model`），另 `shots/1440/login.png`。脚本 `shots.mjs` 同时扫描 `main` 内被容器横向裁掉的叶子文本，结果只剩 `sr-only`、任务标题的内联编辑按钮（其 `td` 带 `title`）、FullCalendar 的 `.fc-og` 隐藏标签，均为有意截断。

## 本轮顺手修掉的溢出

文案变长后目标卡片的「投入 / 计划」被卡片右边缘裁切（`whitespace-nowrap`），改为两行 `已投入 …` / `计划 …`。统计页「当前推进」里的 `计划分钟 375`、`实际分钟 0`、`每周 600 分钟`、`第 1 站` 一并改为 `计划 6 小时 15 分`、`已投入 0 分`、`每周 10 小时`、`第 1 阶段`。

## 双绿

- `npm test`：26 files / 163 tests passed
- `$env:VITE_DATA_SOURCE="api"; npm run build`：通过（含 `tsc`）

## 本轮不改（记入 PR-C）

1. **统计页板块标题**：`各目标完成率`、`目标明细` 仍为 24/600 深色，与 24% 主指标同量级，整页读成「三个并列板块」；PR-C 收敛组件时评估降到 20。
2. **展示层时区**：时间按浏览器本地时区渲染，未做显式转换（沿用 `2026-11-14/pr-a/TODO.md`）。
3. `PageContainer` 的「没有这个目标」、mock store 里的机制说明、会话页 toast 措辞。
