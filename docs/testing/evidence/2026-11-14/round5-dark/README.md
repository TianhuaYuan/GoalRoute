# 2026-11-14 第五轮：深色主题验收

- 视口：深色九页 1440×900；重点四页（统计、目标列表、看板、任务表）另加 1280×800；浅色各页 1440×900 作为对照
- 数据：`VITE_DATA_SOURCE=api`，dev server（5173）代理到本机 8000 后端，演示账号 `demo@goalroute.dev`
- 采集：同目录 `capture.mjs`，通过 CDP（headless Chrome）设置 `localStorage.goalroute-theme` 后逐页导航截图；`contrast.mjs` 读取浏览器解析后的实际颜色，按 WCAG 2.1 计算比值
- 主题切换：`ThemeModeProvider` 在 `<html>` 上同时写 `dataset.theme` 与 `.dark` 类；浅色 `:root` 本轮一行未改

## 深色 token 取值

三层明度：画布 `#0b0d10` < 看板列 `#12151a` < 卡片 `#1c2029` < 浮层 `#262b35`。
卡片比上一版提亮一档（`#16191f → #1c2029`），靠明度差浮起；描边维持 `#666e7c`，对卡片 3.17:1，不为了观感降到 3:1 以下。

| 用途 | token | 深色值 | 依据 |
| --- | --- | --- | --- |
| 页面底色 | `--background` | `#0b0d10` | 与卡片差 1.19:1，交给描边定轮廓 |
| 卡片 | `--card` | `#1c2029` | 正文 14.8:1、次要文字 7.08:1 |
| 浮层 | `--popover` | `#262b35` | 与卡片差 1.15:1 + 1px 亮边 |
| 浮层高亮/选中 | `--accent` | `color-mix(#5b9dff 18%, popover)` | 与浮层 1.32:1，避免"菜单点不到" |
| 行 hover | `--hover` | `#2a3040` | 与卡片 1.24:1 |
| 正文 | `--foreground` | `#f2f4f7` | 画布 17.66:1 |
| 次要文字 | `--muted-foreground` | `#a4abba` | 卡片 7.08:1、画布 8.44:1 |
| 主色 | `--accent-strong` | `#5b9dff` | 画布 7.15:1、卡片 5.99:1；按钮字 6.95:1 |
| 轮廓描边 | `--border` / `--gr-card-border` | `#666e7c` | 画布 3.79:1、卡片 3.17:1 |
| 表格行线 | `--gr-row-line` | `#3a4150` | 装饰档 1.59:1，密集行间不抢轮廓 |
| 进度轨道 | `--gr-track` | `#454d5b` | 卡片 1.91:1、对主色 3.13:1，两端都守 |
| 逾期 | `--gr-danger-*` | 文字 `#ff9a90`，底 16% `#f04438` + 卡片，边 46% | 文字/底 6.61:1 |
| 临期 | `--gr-warning-*` | 文字 `#ffc86b`，底 16% `#f79009` + 卡片，边 46% | 文字/底 8.21:1 |
| 受阻 | `--gr-caution-*` | 文字 `#ff9f6b`，底 15% `#ef6820` + 卡片，边 44% | 文字/底 6.63:1 |
| 完成 | `--gr-success-*` | 文字 `#63e6a4`，底 15% `#17b26a` + 卡片，边 44% | 文字/底 8.36:1 |

阴影不再承担层级：`--gr-shadow-card` 改为 `inset 0 1px 0 rgb(255 255 255 / .045)` + 极轻环境影；
卡片与浮层的分界由描边完成。

## 对比度实测（`contrast.mjs`，26/26 通过）

原始值见 `contrast-dark.json`，颜色取自浏览器 `getComputedStyle` 解析结果。

| 组合 | 实测 | 门槛 |
| --- | --- | --- |
| 正文 / 画布 | 17.66 | 7 |
| 正文 / 卡片 | 14.80 | 7 |
| 次要文字 / 卡片 | 7.08 | 4.5 |
| 次要文字 / 画布 | 8.44 | 4.5 |
| 链接与主色 / 画布 | 7.15 | 4.5 |
| 链接与主色 / 卡片 | 5.99 | 4.5 |
| 主按钮文字 / 主色 | 6.95 | 4.5 |
| 逾期文字 / 逾期底 | 6.61 | 4.5 |
| 临期文字 / 临期底 | 8.21 | 4.5 |
| 受阻文字 / 受阻底 | 6.63 | 4.5 |
| 完成文字 / 完成底 | 8.36 | 4.5 |
| 语义文字 / 卡片（四组） | 7.98 / 10.66 / 8.09 / 10.39 | 4.5 |
| 描边 / 画布 | 3.79 | 3 |
| 描边、卡片描边、输入描边 / 卡片 | 3.17 | 3 |
| 主色 / 进度轨道 | 3.13 | 3 |
| 进度轨道 / 卡片 | 1.91 | 1.5 |
| 状态点 / 卡片（待办/进行中/受阻/完成） | 7.08 / 5.99 / 8.99 / 4.44 | 3 |

不承担文字与轮廓职责的参考值：表格行线/卡片 1.59、分隔线/画布 1.45、看板列/画布 1.06、卡片/画布 1.19、
浮层/卡片 1.15、行 hover/卡片 1.24、浮层高亮/浮层 1.32。看板列只做分组底色，列与卡片的边界由列描边和卡片 3.17:1 描边承担。

## 本轮修正

1. **目标卡进度行**：`items-baseline` 改成 `items-center`，进度条与百分比同一行垂直居中；百分比加 `leading-none`，不再被行高推低。
2. **进度轨道**：新增 `--gr-track`，深色 `#454d5b`。卡片、看板列、统计页目标条、侧栏当前目标条统一引用，不再直接复用 `--gr-hairline`。
3. **卡片明度**：`--card` 提到 `#1c2029`，描边继续 3:1；浮层、muted、hover 同步上调一档。
4. **浮层选中态**：命令面板、下拉菜单、选择器的高亮从 `--hover`/`--accent` 统一到蓝染 18%，与浮层底 1.32:1。
5. **细节覆盖**：表格行线与页脚改 `--gr-row-line`；Skeleton 提亮到 `#343b47`；Toast（sonner）的 normal/success/error/warning/info 变量映射到本主题 token。
6. **硬编码扫描**：`bg-white`、`#fff`、`text-black`、`bg-gray-*`、`bg-neutral-*`、`bg-slate-*` 在 `frontend/src` 无命中（仅 `index.css` 的浅色 token 定义与一处注释）。
7. **任务表列宽**：`任务` 列由自适应改为 220，`完成条件` 去掉固定 152、改吃剩余空间；1440 下条件列约 368px，20 字以内单行读完；1280 下约 208px，回落为两行折行，无横向溢出。`阶段` 由 100 收到 96。
8. **提醒条文案**：描述只保留「先处理已逾期，再检查即将到期与受阻。」，「在行尾改状态后这里会重新计数」删除。
9. **受阻空列**：四句拖拽说明改为一句「暂无受阻任务」，操作说明收进 `title`（按住卡片拖到这一列，或在任务表行尾改状态）。
10. **登录页**：删掉「数据源 / 会话 Cookie / 口令不写本地存储」等技术说明与「真实 API」徽章；改为左品牌、右表单分栏（窄屏自动上下堆叠），左侧只保留产品名、一句定位和一句价值说明；按钮从并排等宽改为「登录」通栏主按钮 +「注册并登录」ghost 次按钮。
11. **方案预览空态**：四行说明收到一句标题 + 一句说明，图标位沿用 EmptyState；主操作「生成初始计划 / 生成调整建议」移进空态；「已完成任务保留 / 原执行记录不删」收进「说明」tooltip，正文不再出现。页头重复按钮删除。空态外层按内容区可用高度（`100vh − 顶栏 48 − 上下留白 48 − 页头 84 = 720`）垂直居中；1440×900 实测空态 388–644，上下各留 232px，页面 `scrollHeight` 回到 900，不再有贴顶和整屏空黑。整页居中的空态不再使用 `EmptyState` 默认的顶部 `border-t`（`bordered={false}`），去掉横贯内容区的多余细线；1280×800 复核同样无该线。
12. **日历**：事件块从实底高饱和改为「语义色浅底 + 3px 左侧色条 + 同色系文字」；四类颜色固定映射 `完成 → success`、`逾期 → danger`、`临期 → warning`、`按计划 → 中性`，文字/底色组合与 StatusTag 胶囊一致（深色 6.61–8.36:1，浅色沿用既有 4.5:1 以上搭配）。「按计划」使用中性灰（`--gr-neutral-bg` 底、`--gr-slate` 字、`--border` 边、`--gr-muted` 左条），绿色只留给「已完成」，图例与事件片远看也能分开。图例四项，色块与事件片共用同一组 `--gr-cal-*` 变量。跨月日期（10/26–31、12/1–6）用 `data-date` 与视图锚点月份比对，日期数字降到专用 `--gr-cal-outside-fg`（浅色 `#a1a1a1`、深色 `#6b7280`），事件片不透明度 0.62 → 0.45。今天改为日期数字上的强调色胶囊（浅色蓝底白字、深色蓝底深墨），不再依赖主题自带的浅色底。

## 截图清单

| 页面 | 深色 1440 | 深色 1280 | 浅色 1440 |
| --- | --- | --- | --- |
| 登录 | `login-1440-dark.png` | — | `login-1440-light.png` |
| 统计 | `dashboard-1440-dark.png` | `dashboard-1280-dark.png` | `dashboard-1440-light.png` |
| 目标列表 | `goals-1440-dark.png` | `goals-1280-dark.png` | `goals-1440-light.png` |
| 目标详情 | `goal-detail-1440-dark.png` | — | `goal-detail-1440-light.png` |
| 任务表 | `tasks-1440-dark.png` | `tasks-1280-dark.png` | `tasks-1440-light.png` |
| 任务看板 | `board-1440-dark.png` | `board-1280-dark.png` | `board-1440-light.png` |
| 执行记录 | `execution-1440-dark.png` | — | `execution-1440-light.png` |
| 方案预览 | `planning-1440-dark.png` | — | `planning-1440-light.png` |
| 日历 | `calendar-1440-dark.png` | — | `calendar-1440-light.png` |
| 命令面板 | `command-1440-dark.png` | — | — |

## 复跑

```powershell
cd frontend
$env:VITE_DATA_SOURCE="api"; $env:VITE_API_PROXY_TARGET="http://127.0.0.1:8000"
npm run dev -- --port 5173 --strictPort

cd ..\docs\testing\evidence\2026-11-14\round5-dark
$env:THEME="dark"; Remove-Item Env:ONLY -ErrorAction SilentlyContinue; node capture.mjs
node contrast.mjs

$env:THEME="light"; node capture.mjs          # 浅色对照
$env:THEME="dark"; $env:ONLY="dashboard"; $env:SHOT_COMMAND="1"; node capture.mjs   # 命令面板
```
