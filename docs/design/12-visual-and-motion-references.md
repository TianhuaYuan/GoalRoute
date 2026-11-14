# 视觉与动效参考包（外部设计系统 → 可落地参数）

> 状态：**参考包，供前端实现线直接取用**。整理：UI/UX 设计 agent。日期：2026-11-07。
> 基线：`main` @ `1e3837c`（含 #137 / #138）。本稿**只新增文档**，不改 `frontend/src`、不改 `backend/`、不新增依赖。
>
> 用途：用户反馈「动态效果不足、UI/UX 与组件不好看」，本稿给出外部来源的**许可证结论 + 问题定位 + 可抄数值**，并全部映射回既有 Token（[`05`](05-visual-direction-and-tokens.md) T01–T98、[`08`](08-motion-and-feedback.md) T67–T71），不制造第二套规范。
>
> 硬约束：与 [`09`](09-frontend-acceptance-checklist.md) A12「不靠阴影堆层级」一致；不引入动画库；不引入网络字体；不改 `frontend/src`（本稿只给参数与代码片段，落地由前端会话执行）。

## 0. 使用口径

| 项 | 规则 |
| --- | --- |
| 数值优先级 | 外部数值只作参考；落地一律用 `05` 的 T01–T98。外部值与 T 值冲突时，以 T 值为准 |
| 许可证 | 分三类：**可直接复制代码**（MIT/Apache-2.0 且与基线不冲突）、**只借鉴数值/模式**（专有或半开源）、**不采用**（无许可/无限装饰/与 A12 冲突） |
| 引用 | 每个来源记录仓库地址、许可证、star 快照日期；无法核实的一律写「未核实」，不编造 |
| 落地 | CSS 过渡/关键帧 + antd 6 `ConfigProvider` Token；不引入 `motion`、`framer-motion`、`GSAP` 或组件库 |
| 验收 | 每条动效必须能在 `prefers-reduced-motion: reduce` 下降级，且不得延迟数据出现 |

取证方式：GitHub REST API（`stars`、`license.spdx_id`、`pushed_at`）与仓库内 Token 文件（raw 内容）于 **2026-11-07** 逐项检索；star 为当日快照，后续会变。

## 1. 来源总表

| 编号 | 来源 | 仓库 / 地址 | 许可证（2026-11-07） | ★ 快照 | 我们怎么用 |
| --- | --- | --- | --- | --- | --- |
| REF-01 | Vercel Geist | https://github.com/vercel/geist-font ；https://vercel.com/geist | 字体 **OFL-1.1**；设计系统站点**专有** | 3,742 | 借鉴字距/字号/间距；**不下载字体** |
| REF-02 | Linear | https://linear.app | **专有**，无公开仓库 | — | 仅借鉴层级与密度，不复制 |
| REF-03 | Stripe Dashboard | https://dashboard.stripe.com | **专有**，无公开仓库 | — | 仅借鉴图表与语义色，不复制 |
| REF-04 | GitHub Primer | https://github.com/primer/react ；https://github.com/primer/primitives | **MIT / MIT** | 3,933 / 417 | 可复制代码与 Token；本稿只取数值 |
| REF-05 | IBM Carbon | https://github.com/carbon-design-system/carbon | **Apache-2.0** | 9,607 | 可复制代码；本稿只取动效与间距 |
| REF-06 | Radix Themes | https://github.com/radix-ui/themes | **MIT** | 8,822 | 可复制代码；本稿取刻度与状态色结构 |
| REF-07 | shadcn/ui | https://github.com/shadcn-ui/ui | **MIT** | 127,540 | 可复制代码；本稿取语义变量与圆角派生 |
| REF-08 | Magic UI | https://github.com/magicuidesign/magicui | **MIT** | 23,121 | 可复制代码；本稿只「改造」一个入场模式 |
| REF-09 | Aceternity UI | https://ui.aceternity.com | **未核实**（站点 copy-paste，另有 Pro 付费；2026-11-07 GitHub 搜索无官方公开仓库） | 未核实 | **不复制代码**，只作为反例 |
| REF-10 | Material 3 motion | https://m3.material.io/styles/motion ；实现参考 https://github.com/material-components/material-web | 规范文档（**非代码许可**）；参考实现 **Apache-2.0** | 11,415（material-web） | 借鉴 easing/时长分级，不复制实现 |
| REF-11 | Motion Primitives（补充） | https://github.com/ibelick/motion-primitives | **MIT** | 6,907 | 仅对照，不引入 |

## 2. 逐源拆解

### 2.1 Vercel Geist（REF-01）

**许可证与复用边界**

- 字体 `vercel/geist-font` 为 **OFL-1.1**，可以嵌入/自托管，但本项目**不引入**：答辩现场可能断网，且 Geist 无中文字形，回退会造成版式跳变（`05` §3 已明确只用系统栈）。
- Geist 设计系统站点与组件（vercel.com/geist）为**专有**，不能复制其代码或 Token 文件；`geist-org/geist-ui` 是另一套 MIT 项目，**不等于** Vercel Geist，不混用。
- 结论：**只借鉴数值与排版手法，不复制代码、不装字体**。

**它解决的具体问题**

- 标题「紧字距 + 大字号 + 短行高」带来的编辑感；同一套中性灰阶承载绝大多信息，只保留一个强调色。
- 用 1px 边框和底色差表达层级，浮层才用阴影；数字与代码用等宽字体，避免长短数字跳动。

**可直接落地的数值（公开页面抽样，非 Token 文件，未逐行核对）**

| 维度 | Geist 公开界面常见值 | 映射到本项目 |
| --- | --- | --- |
| 字号 | 12 / 14 / 16 / 20 / 24 / 32 / 40 | 取 12 / 14 / 16 / 20 / 24 / 30（H1）/ 34（Display），**不新增 28、40** |
| 标题字距 | 大标题约 `-0.02em ~ -0.04em` | H1 `-0.02em`，H2 `-0.01em`（T34/T35 已定），**不取 -0.04em** |
| 正文行高 | 14px / 1.5 ≈ 21px | 14/22（T31/T39），保持中文可读性 |
| 间距 | 4px 网格：4 / 8 / 12 / 16 / 24 / 32 | 与 T43–T48 完全一致，直接沿用 |
| 圆角 | 控件 6、容器 8–12 | 控件 6（T55）、容器 10（T56），**不新增 8/12** |
| 描边 | 1px 中性边框 | 1px（T59） |
| 阴影 | 卡片基本无阴影，浮层轻阴影 | 卡片 `none`（T60），浮层 T61，弹窗 T62 |
| 语义色 | 中性灰阶 + 单一强调色 + 红/黄/绿状态 | 主色 T01 + 状态 4 色（`--gr-status-*`），语义色只表状态 |
| 动效 | 以 150–200ms 的 hover/opacity 为主 | 映射 fast 120ms / mid 180ms；页面级用 slow 240ms |

**本项目落地写法**

- 页头继续用 Kicker + H1 + 一行事实摘要（`PageContainer` 已实现）。
- 指标数字用等宽栈 + `tabular-nums`（`--gr-font-metric` 34px，`dash-anchor__value` 已实现）。
- 不新增 `letter-spacing: -0.04em` 这类极端值：中文与系统字体下会挤压。

### 2.2 Linear（REF-02）

**许可证**：专有产品，无公开源码/Token 文件。**只能借鉴，不复制**。

**它解决的具体问题**

- 高信息密度下仍能读出层级：侧栏用 2px 信号色竖条选中、列表行 36–44px、元数据 12px 降权、分区之间只用 hairline。
- 全站几乎不用卡片阴影；「浮起」只发生在拖拽与弹层。
- 动效极短：hover 150–200ms，视图切换只做淡入，不做位移大动画。

**可直接落地的数值（界面抽样，非官方 Token）**

| 维度 | Linear 常见值 | 映射到本项目 |
| --- | --- | --- |
| 正文 / 元数据 | 14px / 12px | 14/22（T31）、12/18（T32） |
| 菜单项高度 | 32–36px | 36（T74） |
| 列表行高 | 36–44px | 表格 `cellPaddingBlock: 10`（T84）→ 约 40px；看板行 56px |
| 圆角 | 6px | 6（T55）/ 容器 10（T56） |
| 描边 | 1px hairline | T59 + `colorBorderSecondary` |
| 选中态 | 左侧 2px 竖条 + 浅色底 | `.app-menu .ant-menu-item-selected { box-shadow: inset 2px 0 0 var(--gr-primary) }`（已实现） |
| 阴影 | 列表/卡片无阴影；浮层轻阴影 | T60 / T61 |
| 动效 | 150–200ms ease-out；无弹跳 | 120 / 180ms；`cubic-bezier(0.2,0,0,1)`（T70） |

**不照搬**：暗色大面积发光、渐变文字、背景 blur、命令面板的 scale/fade 组合、无限滚动的 logo 墙。

### 2.3 Stripe Dashboard（REF-03）

**许可证**：专有产品，无公开源码/Token 文件。**只能借鉴，不复制**。

**它解决的具体问题**

- 数据表格与图表在同一页共存时，用字号/字重/语义色分层，而不是加卡片壳。
- 图表颜色克制：同一视图只突出一个序列，其余降为灰阶或低饱和。
- 表单与表格用 1px 边框、6px 圆角、极轻阴影，保持「工具感」。

**可直接落地的数值（界面抽样）**

| 维度 | Stripe Dashboard 常见值 | 映射到本项目 |
| --- | --- | --- |
| 字号 | 12 / 14 / 16 / 20 / 24 | 同 T31–T35 |
| 间距 | 4 / 8 / 12 / 16 / 24 / 32 | T43–T48 |
| 圆角 | 6px（控件/卡片多为 6） | 控件 6、容器 10（本项目的容器稍大，保持既有） |
| 描边 | 1px | T59 |
| 阴影 | 仅弹层/浮层 | T61/T62 |
| 图表 | 水平网格、2px 折线、16–24px 柱、无渐变 | `05` §6 已定，直接沿用 |
| 语义色 | 主色 + 状态色成对（底/字） | T01 + `--gr-status-*`，底色用 `#E7F2EF` / `#FFF6E5` / `#FDECEA` |
| 动效 | 200ms 左右 ease-out；无弹跳、无视差 | 120/180/240ms |

**不照搬**：营销页渐变、插画英雄区、16px 以上大圆角、重阴影卡片、彩色渐变图表。

### 2.4 GitHub Primer（REF-04）

**许可证**：`primer/react` **MIT**、`primer/primitives` **MIT**（API 实查 2026-11-07）。**可直接复制代码**；本稿只取数值，避免引入第二套组件体系。

**它解决的具体问题**

- 表格密度：同一套表格通过 32px（紧凑）/ 40px（默认）两档行高覆盖代码列表与设置页。
- 语义色成对：`fg` / `bg` / `border` 各一组，状态色永远「文字 + 底色」成对出现，不做纯色块。
- 深色模式同结构：同一组语义键映射深色值，不重写布局。
- 焦点可见：`focus-visible` 有 2–3px 外环，不用 `outline: none`。

**可直接落地的数值（仓库 Token 实查）**

| 维度 | Primer 值（Token 文件） | 映射到本项目 |
| --- | --- | --- |
| 字号阶梯 | 12 / 14 / 16 / 20 / 32 / 40（`base.text.size` xs–2xl） | 12 / 14 / 16 / 20 / 30 / 34；**不取 32/40** |
| 行高 | 1.25 / 1.375 / 1.5 / 1.625 / 1.75 | 标题 1.27、正文 1.5714（T39/T40） |
| 间距刻度 | 2 / 4 / 6 / 8 / 12 / 16 / 20 / 24 …（`base.size` 以 4 为主并含 2/6） | 只取 4 / 8 / 12 / 16 / 24 / 32 / 48 / 64（T43–T50） |
| 描边 | 1px `solid`（`border.default`） | 1px（T59） |
| 表格密度 | 32px 紧凑 / 40px 默认 | `Table.cellPaddingBlock: 10`（T84）≈ 40px；紧凑表可到 8 |
| 动效时长 | 50 / 100 / 200 / 300 / 400 … ms（`base.duration`） | 取 120 / 180 / 240 / 320；**不用 ≥400ms** |
| 缓动 | `ease` `(0.25,0.1,0.25,1)` 用于 hover；`easeOut` `(0.3,0.8,0.6,1)` 用于进入；`easeInOut` `(0.6,0,0.2,1)` | 统一为 T70 `(0.2,0,0,1)` / T71 `(0.4,0,0.2,1)`，不引入第三组曲线 |
| 阴影 | 分层 `shadow-*`，卡片以边框为主 | 卡片 `none`；浮层 T61、弹窗 T62 |

**落地要点**

- 表格：40px 行 + 12px 表头 + 1px `colorBorderSecondary`；不做斑马纹。
- 状态：`受阻/逾期` 同时给文字 + 底色，不只靠颜色（对齐 B6）。
- 焦点：`box-shadow: var(--gr-focus-ring)` + 1px 主色，已实现于 `index.css`。

### 2.5 IBM Carbon（REF-05）

**许可证**：**Apache-2.0**（仓库实查 2026-11-07）。**可直接复制代码**；本稿只取动效分级与 2px 的细节用法。

**它解决的具体问题**

- 企业表单/表格的密度与对齐：2px 基准让图标、描边、行内元素像素对齐。
- 动效分「productive（效率场景，短）」与「expressive（表达场景，长）」两类，避免全站一个时长。
- 方形/低圆角保持工具感，不做营销式圆润。

**可直接落地的数值（Carbon v11 文档值，generated 文件路径已变更，未逐行核对）**

| 维度 | Carbon 值 | 映射到本项目 |
| --- | --- | --- |
| 间距 | 2 / 4 / 8 / 12 / 16 / 24 / 32 / 40 / 48 / 64 / 80 / 96 / 160 | 只取 4 / 8 / 12 / 16 / 24 / 32 / 48 / 64；**2px 仅用于描边与图标光学对齐，不用于布局节奏** |
| 字号/行高 | 12/16、14/18、16/22、20/26、24/30、32/40… | 12/18、14/22、16/24、20/28、24/32、30/38；行高按 T39/T40 |
| 动效时长 | fast-01 70ms、fast-02 110ms、moderate-01 150ms、moderate-02 240ms、slow-01 400ms、slow-02 700ms | fast 120、mid 180、slow 240；**400ms 以上不用** |
| 缓动 | productive `cubic-bezier(0.2,0,0.38,0.9)`；expressive `cubic-bezier(0.4,0.14,0.3,1)` | 统一 T70/T71；不新增曲线 |
| 圆角 | 多数组件 0–2px | **不用**；保留本项目 6/10/4 |
| 阴影 | 浮层阴影、卡片以边框为主 | T60/T61/T62 |

**不照搬**：0 圆角、2px 主间距节奏、700ms 的 slow-02、Carbon 组件 API。

### 2.6 Radix Themes（REF-06）

**许可证**：**MIT**（实查 2026-11-07）。**可直接复制代码**；本稿只取「刻度结构」，不引入 `@radix-ui/themes`。

**它解决的具体问题**

- 一套 9 级字号/间距刻度 + 6 级圆角 + 6 级阴影，组件只引用刻度，避免随手值。
- 12 步色阶把「背景 / 组件底 / 边框 / 实心 / 文字」分开，语义色不会用错层级。
- 通过 `--radius-factor` 在「无圆角 / 小 / 中 / 大 / 全圆」之间切换，同一组件适配不同品牌。

**可直接落地的数值（仓库 Token 实查）**

| 维度 | Radix 值 | 映射到本项目 |
| --- | --- | --- |
| 间距 | `--space-1..9` = 4 / 8 / 12 / 16 / 24 / 32 / 40 / 48 / 64 | 取 4 / 8 / 12 / 16 / 24 / 32 / **48** / 64；40 映射到 32 或 48 |
| 字号 | 12 / 14 / 16 / 18 / 20 / 24 / 28 / 35 / 60 | 12 / 14 / 16 / 20 / 24 / 30 / 34；**不用 18 / 28 / 35 / 60** |
| 行高 | 16 / 20 / 24 / 26 / 28 / 30 / 36 / 40 / 60 | 18 / 22 / 24 / 28 / 32 / 38 / 40；按 T31–T34 对齐 |
| 字距 | 12px 时 `+0.0025em`，60px 时 `-0.025em` | 只保留 H1 `-0.02em`、H2 `-0.01em`、Kicker `0.08em`（T34/T35） |
| 圆角 | 3 / 4 / 6 / 8 / 12 / 16 / full | 2 / 4 / 6 / 10（T55–T58）；3→4、8/12/16→10；999 仅头像/计数气泡（非 Token） |
| 阴影 | `shadow-1..6` 多层叠加（内描边 + 多层模糊） | **不采用**；只保留 T61 浮层、T62 弹窗 |
| 语义色 | 12 步色阶（1–2 背景、3–5 组件底、6–8 边框、9–10 实心、11–12 文字） | 收敛为 4 个状态色 + 3 级文字（T03/T05/T06） |

**不照搬**：12 步色阶 API、`radius-factor` 开关、多层阴影、60px 展示字号。

### 2.7 shadcn/ui 官方示例（REF-07）

**许可证**：**MIT**（实查 2026-11-07）。**可直接复制代码**；本稿只取语义变量与圆角派生方式，不引入 Tailwind/Radix 依赖。

**它解决的具体问题**

- 用 CSS 变量把「背景/前景/主色/边框/环/破坏性」语义化，组件不写裸色值。
- 用 `--radius` 一个值派生出 `sm/md/lg/xl`，避免逐个组件定圆角。
- 官方示例给出「默认/悬停/焦点/禁用/加载」的状态组合，可直接对照。

**可直接落地的数值（`apps/v4/app/globals.css` 实查）**

| 维度 | shadcn 当前默认 | 映射到本项目 |
| --- | --- | --- |
| 基础圆角 | `--radius: 0.625rem` = **10px**（v4 现值；旧版为 8px） | 容器 10（T56）已一致；**控件仍 6（T55），不改成 8** |
| 派生圆角 | `sm=0.6R(6px)`、`md=0.8R(8px)`、`lg=R(10px)`、`xl=1.4R(14px)`、`2xl=18px`、`3xl=22px`、`4xl=26px` | 只用 6 / 10 / 4 / 999；**不引入 14/18/22/26** |
| 间距 | Tailwind 4px 刻度 | T43–T50 |
| 语义变量 | `--background`、`--foreground`、`--primary`、`--muted`、`--border`、`--ring`、`--destructive` | 已对应 `theme.token` / `--gr-*`；不新建第二套变量名 |
| 状态动效 | `transition-colors` 150–200ms；弹层 `fade-in + zoom-in-95` 200ms | 只保留颜色 120ms；**去掉 zoom**；弹层用 antd 默认 + T67–T69 |

**不照搬**：`zoom-in-95`（缩放）、`slide-in-from-*` 大位移、Tailwind 的 `shadow-sm/md` 组合、oklch 色板。

### 2.8 Magic UI（REF-08）

**许可证**：**MIT**（实查 2026-11-07）。**可复制代码**，但本稿只「改造」一个入场模式，其余不采用。

**它解决的具体问题**

- 提供「轻量入场（BlurFade）」「数字滚动（NumberTicker）」「按钮微光（ShimmerButton）」等可复制的动效组件。

**可直接落地的数值（仓库源码实查）**

| 组件 | 源码默认值 | 我们的结论 |
| --- | --- | --- |
| `BlurFade` | `duration=0.4s`、`delay=0.04+delay`、`offset=6px`、`blur=6px`、`easeOut` | **改造**：保留「错峰 + 上移」思路，改为 `120–180ms`、`4px`、**去掉 blur**（filter 掉帧且 A12 去阴影后仍要有层级） |
| `NumberTicker` | `spring{ damping: 60, stiffness: 100 }` | **不用**：`08` §1 明确「数字变化不做滚动计数、不做数字翻牌」 |
| `ShimmerButton` / `Meteors` / `AnimatedGridPattern` | 无限循环背景/微光 | **明确不用**：无限装饰动画违反 `08` §9 |

**落地写法**：只把「错峰 + 4px 上移 + opacity」移植为 CSS class，不复制其 React/motion 依赖。

### 2.9 Aceternity UI（REF-09）

**许可证**：**未核实**。站点以 copy-paste 分发组件，另有 Pro 付费层；2026-11-07 用 GitHub 搜索未发现官方公开仓库（仅有第三方镜像/boilerplate，许可不明）。

**结论**：**不复制任何代码，不引入其依赖，不采用其视觉手法**。原因：

- 大量 3D 翻转、光斑、无限背景、滚动视差，与 `08` §9 禁止清单直接冲突。
- 许可不明时复制代码会污染项目许可记录（用户要求「所有借鉴记录在案」）。
- 其「好看」依赖大圆角、玻璃拟态、发光边框，与 A12「不靠阴影堆层级」及纸感方向相反。

**可保留的唯一思路**：入场时用「极小的位移 + 短时长」而不是大幅位移；本稿已在 §4 给出 4px/120–180ms 版本。

### 2.10 Material 3 motion（REF-10）

**许可证**：规范文档（非代码许可）；参考实现 `material-components/material-web` 为 **Apache-2.0**（实查 2026-11-07，11,415★）。**可复制实现代码，但本稿只取规范值**。

**它解决的具体问题**

- 把时长按「short / medium / long」分级，把缓动按「standard / emphasized / decelerate / accelerate」分级，组件按语义选，不随手写。
- 主转场用 emphasized 系列，进出用 decelerate/accelerate，避免「所有动画一个曲线」。

**可直接落地的数值（M3 规范）**

| 维度 | M3 值 | 映射到本项目 |
| --- | --- | --- |
| 时长 | short1–4 = 100 / 200 / 300 / 400ms；medium = 500–800ms；long = 900–1200ms | 只取 120 / 180 / 240 / 320；**500ms 以上不用**（`08` §9 上限 400ms） |
| emphasized | `cubic-bezier(0.2, 0, 0, 1)` | **与 T70 完全相同**，直接采用 |
| emphasized-decelerate | `cubic-bezier(0.05, 0.7, 0.1, 1)` | 进入可用 T70 替代，不新增曲线 |
| emphasized-accelerate | `cubic-bezier(0.3, 0, 0.8, 0.15)` | 退出可用 T71 替代，不新增曲线 |
| standard | `cubic-bezier(0.2, 0, 0, 1)` | 同 T70 |
| 水位/波纹 | ripple / state layer | **不用**：antd 6 已有点击态，叠加会双重反馈 |

**不照搬**：container transform、shared axis 这类需要布局测量的转场（当前无 FLIP 能力，也不为此引入库）；500ms+ 的时长。

## 3. 数值总映射（外部 → 本项目唯一值）

| 维度 | 外部常见值 | 本项目唯一值（Token） | 规则 |
| --- | --- | --- | --- |
| 字号 | 12/14/16/18/20/24/28/32/35/40/60 | 12 / 14 / 16 / 20 / 24 / 30 / 34（T31–T34、T42） | 不新增 18、28、32、35、40、60；相邻层级差 ≥4px |
| 行高 | 1.25–1.75 / 16–60px | 正文 22（14px）、标题 1.27（T39/T40） | 中文正文不压到 1.25 |
| 间距 | 2/4/6/8/12/16/20/24/32/40/48/64/80/96/160 | 4/8/12/16/24/32/48/64（T43–T50） | 不出现 10/15/18/26/40；2px 只用于描边对齐 |
| 圆角 | 0/2/3/4/6/8/10/12/16/18/22/26/full | 2 / 4 / 6 / 10（T55–T58）；999 仅头像 | 8/12/16 一律映射到 10；不新增 |
| 描边 | 0/1/2px | 1px（T59） | 不用 2px 表达层级 |
| 阴影 | 3–6 层叠加 / 卡片阴影 | 卡片 none；浮层 T61；弹窗 T62 | **卡片不加阴影**（A12） |
| 语义色 | 12 步色阶 / fg-bg-border 成对 | T01–T22 + `--gr-status-*` | 状态色必须「文字 + 底色」成对；不新增色阶 |
| 动效时长 | 70/100/110/150/160/200/240/300/320/400/500–1200 | 120 / 180 / 240（T67–T69）+ 320 仅确认对勾（`08` §3） | 超过 400ms 一律不用 |
| 缓动 | ease / easeOut / easeInOut / emphasized / productive / expressive | T70 `(0.2,0,0,1)`；T71 `(0.4,0,0.2,1)` | 只保留两条曲线 |

## 4. 动效模式清单（可直接照着写）

统一前提：

- 只使用 CSS `transition` / `@keyframes`，不引入动画库。
- 数据到达即呈现，动画只修饰呈现方式；不得用动画掩盖加载。
- 所有模式在 `prefers-reduced-motion: reduce` 下按「降级」列执行。
- 时长/曲线全部引用 T67–T71。

| # | 场景 | 触发条件 | 时长 / 缓动 | 具体参数 | `prefers-reduced-motion` 降级 |
| --- | --- | --- | --- | --- | --- |
| M1 | 路由转场 | 侧栏/面包屑/页内跳转，`location.pathname` 变化 | 240ms / T70 | `opacity 0→1` + `translateY(4px)→0`；只作用于内容区，侧栏/顶栏不动；返回不做反向位移 | 去掉位移与淡入，即时替换（`animation: none`） |
| M2 | 列表错峰进入 | 页面**首次**加载完成；翻页/筛选/刷新不触发 | 单行 120ms / T70；错峰 30ms，最多前 8 行 | 第 9 行起 `delay: 0`；行高不变，避免整表跳动 | `animation-delay: 0`、`animation: none`，直接显示 |
| M3 | 悬停 / 按下 / 禁用 | `:hover`、`:active`、`:disabled` | 120ms / T70 | hover 只改 `background-color` / `border-color` / `color`；按下不改尺寸（**禁止 scale**）；disabled 直接切换，无过渡 | 保留颜色变化，时长归 0；不做位移/缩放 |
| M4 | 数字变化 | 指标、进度、计数在数据刷新后变化 | 120ms / T70 | **即时替换数字** + 背景从 `--gr-primary-bg` 淡回透明（`background-color` 过渡）；不做滚动/翻牌 | 只即时替换，无背景闪烁 |
| M5 | 拖拽拿起与落下 | 看板行 `dragstart` / `dragover` / `drop` | 拿起 120ms；落点 120ms；落下 180ms / T70 | 拿起：`translateY(-2px)` + 浮层阴影（仅拖拽态允许）；落点：列 `outline: 1px` 主色；落下：归位 180ms | 去掉位移与阴影，只保留落点 `outline` 与 `aria-busy` |
| M6 | 骨架屏微光 | 首次加载 / 局部刷新占位 | 1.4s 循环 / `linear` | 背景渐变 `#EFEBE3 → #F5F2EC`（深色 `#262B31 → #22262B`），`background-position` 移动；骨架与真实内容同高 | 静态底色 `#EFEBE3`（深色 `#262B31`），不闪 |
| M7 | 空态入场 | 空数据首次渲染 | 180ms / T70 | `opacity 0→1` + `translateY(4px)→0`；容器最小高度 240px，避免页面抖动 | 即时显示，无位移 |
| M8 | 错误态入场 | 请求失败 / 409 / 校验失败 | **0ms（不淡入）**；行内高亮 120ms | 错误 `Alert` 直接出现并把焦点移到标题；差异/数据区保持 100% 不透明 | 同左（本来就无动画） |
| M9 | Toast / 通知 | `message`、行内成功提示 | 进入 180ms / T70；退出 120ms | 进入 `opacity 0→1` + `translateY(-4px)→0`；`message` 停留 3s；行内成功 2s 后可关 | 只做即时显隐；停留时间不变 |
| M10 | 焦点环 | `:focus-visible` | 120ms / T70 | `box-shadow: var(--gr-focus-ring)` + 1px 主色；不使用 `outline: none` | 保留焦点环（它是状态，不是动效） |

### M1 路由转场（`AppShell.tsx`）

```tsx
// 在 AppShell 的 <Content> 内，用 pathname 作为 key 触发一次入场
import { useLocation } from 'react-router';

const location = useLocation();
// ...
<div key={location.pathname} className="gr-route-in">
  <Outlet />
</div>
```

```css
.gr-route-in {
  animation: gr-route-in 240ms cubic-bezier(0.2, 0, 0, 1) both;
}

@keyframes gr-route-in {
  from {
    opacity: 0;
    transform: translateY(4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .gr-route-in {
    animation: none;
  }
}
```

### M2 列表错峰（`TasksPage.tsx` / `GoalsPage.tsx`）

```css
.gr-stagger > tr,
.gr-stagger > li {
  animation: gr-row-in 120ms cubic-bezier(0.2, 0, 0, 1) both;
}

.gr-stagger > :nth-child(1) { animation-delay: 0ms; }
.gr-stagger > :nth-child(2) { animation-delay: 30ms; }
/* … 到第 8 行 */
.gr-stagger > :nth-child(8) { animation-delay: 210ms; }

@keyframes gr-row-in {
  from { opacity: 0; }
  to { opacity: 1; }
}

@media (prefers-reduced-motion: reduce) {
  .gr-stagger > * { animation: none; }
}
```

只在「首次加载完成」的渲染批次挂 `gr-stagger`；筛选/翻页/刷新使用普通渲染，避免每次跳都闪。

### M4 数字变化（`DashboardPage.tsx` / `GoalProgressSummary.tsx`）

```tsx
// 数字直接替换，不做 ticker；仅在变化时短暂加 class
const [flash, setFlash] = useState(false);
useEffect(() => {
  setFlash(true);
  const timer = window.setTimeout(() => setFlash(false), 140);
  return () => window.clearTimeout(timer);
}, [value]);

<span className={flash ? 'gr-metric-flash' : undefined}>{value}</span>
```

```css
.gr-metric-flash {
  background-color: var(--gr-primary-bg, #e7f2ef);
  transition: background-color 120ms cubic-bezier(0.2, 0, 0, 1);
}

@media (prefers-reduced-motion: reduce) {
  .gr-metric-flash { background: transparent; transition: none; }
}
```

### M6 骨架微光（`index.css`）

```css
.gr-skeleton {
  background-image: linear-gradient(
    90deg,
    var(--gr-hairline) 0%,
    var(--gr-canvas) 50%,
    var(--gr-hairline) 100%
  );
  background-size: 200% 100%;
  animation: gr-shimmer 1.4s linear infinite;
  border-radius: 2px;
}

@keyframes gr-shimmer {
  from { background-position: 200% 0; }
  to { background-position: -200% 0; }
}

@media (prefers-reduced-motion: reduce) {
  .gr-skeleton {
    background: var(--gr-hairline);
    animation: none;
  }
}
```

### M5 拖拽（`BoardPage.tsx` + `index.css`）

```css
.board__row {
  transition:
    background-color 120ms cubic-bezier(0.2, 0, 0, 1),
    box-shadow 120ms cubic-bezier(0.2, 0, 0, 1),
    transform 120ms cubic-bezier(0.2, 0, 0, 1);
}

.board__row--dragging {
  transform: translateY(-2px);
  box-shadow: 0 8px 24px rgba(28, 31, 36, 0.14); /* 仅拖拽态，浮起物 */
  opacity: 0.92;
}

.board__col--over {
  outline: 1px solid var(--gr-primary);
  outline-offset: -1px;
  transition: outline-color 120ms cubic-bezier(0.2, 0, 0, 1);
}

@media (prefers-reduced-motion: reduce) {
  .board__row { transition: none; }
  .board__row--dragging { transform: none; box-shadow: none; }
}
```

### M8/M9 空态、错误态与通知

```css
.gr-rise-in {
  animation: gr-rise-in 180ms cubic-bezier(0.2, 0, 0, 1) both;
}

@keyframes gr-rise-in {
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: translateY(0); }
}

/* 错误态不淡入：直接可见 */
.gr-error-in { animation: none; }

@media (prefers-reduced-motion: reduce) {
  .gr-rise-in { animation: none; }
}
```

`message` 配置：`message.config({ duration: 3 })`；成功行内提示停留 2s 且可关闭；失败必须保留不自动消失的 `Alert`（`08` §7）。

## 5. 前端会话落地清单（按文件）

> 以下只列改动点与验收方式；本稿不修改 `frontend/src`。

| 顺序 | 文件 | 改动 | 验收 |
| --- | --- | --- | --- |
| 1 | `frontend/src/components/AppShell.tsx` | `<Outlet />` 外包 `key={location.pathname}` + `.gr-route-in` | 切 8 条路由各一次，内容区 240ms 淡入上移 4px；侧栏不动 |
| 2 | `frontend/src/index.css` | 新增 `.gr-route-in`、`.gr-stagger`、`.gr-skeleton`、`.gr-rise-in`、`.gr-metric-flash` 与 reduced-motion 覆盖 | 打开系统「减少动效」后重跑，全部即时 |
| 3 | `frontend/src/pages/TasksPage.tsx`、`GoalsPage.tsx` | 首次加载的表格/列表挂 `.gr-stagger`；翻页/筛选不挂 | 首屏 8 行错峰；翻页无闪 |
| 4 | `frontend/src/pages/DashboardPage.tsx`、`components/GoalProgressSummary.tsx` | 指标用 `.gr-metric-flash`，数字直接替换；禁止 NumberTicker | 数字变化无滚动；120ms 背景提示 |
| 5 | `frontend/src/pages/BoardPage.tsx` | 拖拽行加 transition；落点列已有 `.board__col--over`，补 `outline-color` 过渡 | 拿起/落下 120–180ms；无缩放 |
| 6 | `frontend/src/components/` 的空态/错误态 | 空态挂 `.gr-rise-in`；错误 `Alert` 不淡入 | 空态 180ms；错误立即可见 |
| 7 | `frontend/src/main.tsx` | `message.config({ duration: 3 })`（若尚未配置） | 全局 message 3s 消失；失败不用 message 单独承载 |
| 8 | `frontend/src/theme.tsx` | 核对 T67–T71 已是 120/180/240 + 两条曲线（当前已实现，无需改） | `grep motionDuration` 输出 120/180/240 |

**禁止**：不要为了动效引入 `motion`、`framer-motion`、`@radix-ui/themes`、`@carbon/*`、Magic UI 组件；不要把 `zoom`、`blur()`、`scale()` 加进入场。

## 6. 取舍表（采用 / 改造 / 不用）

| 项 | 来源 | 结论 | 理由 |
| --- | --- | --- | --- |
| 4px 间距刻度 | Geist / Primer / Radix / shadcn | **采用** | 与 T43–T50 完全一致，零适配 |
| 12/14/16/20/24/30/34 字号层级 | Geist / Primer / Radix | **采用** | 与 T31–T34/T42 一致；不新增 18/28/32/35/60 |
| H1 `-0.02em` 字距、Kicker `0.08em` | Geist / Radix | **采用** | 已有实现；中文下仍可读 |
| 等宽数字 + `tabular-nums` | Geist / Stripe / Primer | **采用** | 已有 `--gr-font-metric`；投影可比较 |
| 1px 描边分组 + 卡片无阴影 | Linear / Primer / Stripe | **采用** | 对齐 A12；`02` 已如此 |
| 表格 40px 行 / 12px 表头 | Primer / Carbon / Linear | **采用** | T84 已定 `cellPaddingBlock: 10` |
| 状态色「文字 + 底色」成对 | Primer / Stripe | **采用** | 对齐 B6；避免只靠颜色 |
| 侧栏 2px 信号色选中 | Linear | **采用** | 已在 `index.css` 实现 |
| M3 emphasized 缓动 `(0.2,0,0,1)` | Material 3 | **采用** | 与 T70 完全相同 |
| shadcn 语义变量做法 | shadcn | **采用** | 已有 `theme.token`；只保留命名方式 |
| shadcn 容器圆角 10px | shadcn v4 | **采用** | 与 T56 一致 |
| Magic UI「错峰 + 上移」入场思路 | Magic UI | **改造** | 改为 120–180ms、4px、去掉 6px blur |
| Radix 9 级间距/字号结构 | Radix | **改造** | 只保留 4–64 与 12–34 子集 |
| Carbon productive/expressive 分级 | Carbon | **改造** | 只保留 120/180/240/320，去掉 70/400/700 |
| Carbon 2px 基准 | Carbon | **改造** | 仅用于描边/图标光学对齐，不用于布局节奏 |
| Radix 分层阴影 | Radix | **不用** | 与 A12 冲突；只保留 T61/T62 浮层阴影 |
| shadcn `zoom-in-95` / `slide-in` | shadcn | **不用** | 缩放/大位移违反 `08` §9 |
| Stripe 渐变/插画/大圆角 | Stripe | **不用** | 营销视觉，不是工具界面 |
| Aceternity 3D / 光斑 / 无限背景 | Aceternity | **不用** | 许可不明 + 无限装饰 + 与纸感相反 |
| Magic UI NumberTicker | Magic UI | **不用** | `08` §1 禁止数字滚动/翻牌 |
| Magic UI Shimmer/Meteors | Magic UI | **不用** | 无限循环装饰动画 |
| Material 3 ripple | Material 3 | **不用** | antd 已有反馈，双重点击态 |
| Material 3 500ms+ / container transform | Material 3 | **不用** | 超过 400ms 上限；无 FLIP 能力 |
| Carbon 0 圆角 | Carbon | **不用** | 与既有 6/10 方向冲突 |
| 玻璃拟态/发光边框 | Aceternity / Linear 营销 | **不用** | A10/A12；去色去阴影后无层级 |
| 重阴影堆层级 | Radix / shadcn / Stripe | **不用** | **A12 明确禁止** |
| 大圆角（≥14px）玻璃卡片 | shadcn 派生值 / Stripe | **不用** | 与 6/10 体系冲突 |
| 无限循环装饰动画 | Magic UI / Aceternity | **不用** | `08` §9；耗电、干扰阅读 |
| 视差 / 滚动大位移 | Aceternity / 营销站 | **不用** | `08` §9 |
| 弹窗 bounce/elastic | 多处 | **不用** | `08` §9 |
| 数字滚动 / 百分比跳动 | Magic UI | **不用** | `08` §1 |

## 7. 明确不要清单（与 A12 对齐）

| 不要项 | 为什么 | 如何检查 | 替代做法 |
| --- | --- | --- | --- |
| 用阴影堆层级 | 去色去阴影后层级消失；A12 直接判不通过 | 检索 `boxShadow`；截图去色 | 字号差 ≥4px + 字重差 ≥1 档 + 1px hairline |
| 卡片套卡片 | 分区内再包边框/阴影容器，层级重复 | 抽查 8 页分区结构 | 分区用 1px 上边线 + 留白，不包壳 |
| 大圆角玻璃拟态 | 与纸感/仪器感冲突；对比度不稳 | 检索 `backdrop-filter`、`borderRadius ≥ 14` | 容器 10、控件 6、无 blur |
| 无限循环装饰动画 | 违反 `08` §9；答辩场景干扰阅读 | 检索 `animation: ... infinite`（骨架与进度条除外） | 只保留骨架 1.4s 与进度条 indeterminate |
| 数字滚动/翻牌 | `08` §1 明确禁止；会延迟结果阅读 | 检索 `NumberTicker` / `requestAnimationFrame` 数字 | 即时替换 + 120ms 背景提示 |
| 超过 400ms 的动画 | `08` §9 上限 | 检索 `duration` / `ms` | 最长 320ms（仅确认对勾） |
| 视差与滚动大位移 | `08` §9；窄屏易抖动 | 检索 `translate3d` / `scrollY` | 只允许 4px 入场位移 |

## 8. 许可证与借鉴台账（全部记录在案）

| 编号 | 来源 | 地址 | 许可证 | 核实日期 | 使用方式 | 是否复制代码 |
| --- | --- | --- | --- | --- | --- | --- |
| REF-01 | Vercel Geist（字体） | https://github.com/vercel/geist-font | OFL-1.1 | 2026-11-07 | 借鉴字距/字号/间距；不装字体 | 否 |
| REF-01b | Vercel Geist（设计系统） | https://vercel.com/geist | 专有（未核实具体条款） | 2026-11-07 | 仅看公开页面 | 否 |
| REF-02 | Linear | https://linear.app | 专有 | 2026-11-07 | 借鉴层级/密度 | 否 |
| REF-03 | Stripe Dashboard | https://dashboard.stripe.com | 专有 | 2026-11-07 | 借鉴图表/语义色 | 否 |
| REF-04 | Primer React | https://github.com/primer/react | MIT | 2026-11-07 | 数值参考（未逐行核对组件实现） | 否 |
| REF-04b | Primer Primitives | https://github.com/primer/primitives | MIT | 2026-11-07 | 读取 typography/size/motion/easing Token（已核对） | 否 |
| REF-05 | IBM Carbon | https://github.com/carbon-design-system/carbon | Apache-2.0 | 2026-11-07 | 借鉴动效分级/间距；未逐行核对全部数值 | 否 |
| REF-06 | Radix Themes | https://github.com/radix-ui/themes | MIT | 2026-11-07 | 读取 space/radius/typography/shadow Token（已核对） | 否 |
| REF-07 | shadcn/ui | https://github.com/shadcn-ui/ui | MIT | 2026-11-07 | 读取 `--radius` 与语义变量（已核对） | 否 |
| REF-08 | Magic UI | https://github.com/magicuidesign/magicui | MIT | 2026-11-07 | 读取 BlurFade/NumberTicker 默认值（已核对）；仅改造一个模式 | 否 |
| REF-09 | Aceternity UI | https://ui.aceternity.com | **未核实**（无官方公开仓库） | 2026-11-07 | 仅作反例 | 否 |
| REF-10 | Material 3 motion | https://m3.material.io/styles/motion | 规范文档（非代码许可） | 2026-11-07 | 借鉴 easing/时长分级（规范值） | 否 |
| REF-10b | Material Web（参考实现） | https://github.com/material-components/material-web | Apache-2.0 | 2026-11-07 | 未引用代码 | 否 |
| REF-11 | Motion Primitives | https://github.com/ibelick/motion-primitives | MIT | 2026-11-07 | 对照，不采用 | 否 |

> 说明：本稿不复制任何外部代码。所有片段是按本项目 Token 重写的实现，仅「模式」受上述来源启发。

## 9. 评审核对清单

- [ ] 8 个指定来源全部覆盖，且每个都给许可证 + 复用结论（可复制 / 只借鉴 / 不采用）。
- [ ] 每个来源至少有字号、行高、间距、圆角、描边、语义色、阴影、动效时长与缓动中的 6 项可落地数值。
- [ ] 外部数值全部映射到 T01–T98；文中不存在第二套字号/色板/圆角体系。
- [ ] §4 覆盖 M1–M9：路由、列表错峰、悬停/按下/禁用、数字变化、拖拽、骨架、空态、错误态、Toast。
- [ ] 每条动效都有 `prefers-reduced-motion` 降级，且没有「用动画延迟数据」。
- [ ] §6 取舍表含「采用 / 改造 / 不用」，且每条有理由。
- [ ] §7 明确禁止：重阴影堆层级、卡片套卡片、大圆角玻璃拟态、无限循环装饰、数字滚动、>400ms、视差。
- [ ] 所有引用写清仓库地址与许可证；无法核实的写「未核实」。
- [ ] 本稿未改 `frontend/src`；落地清单只给文件与验收方式。

## 10. 2026-11-14 增补：深色主题与语义色体系（已落地）

> 本节记录第五轮视觉迭代新增的深色主题，**已落地**在 `frontend/src/index.css` 与 `frontend/src/theme.tsx`。§0–§9 的取数时点仍是 2026-11-07，正文不改；本节数值取自落地后的 CSS 与浏览器实测，证据见 [`round5-dark/README.md`](../testing/evidence/2026-11-14/round5-dark/README.md)。

### 10.1 设计决定

| 项 | 决定 | 理由 |
| --- | --- | --- |
| 主题数量 | 浅色（默认）+ 深色两套；**浅色不重做** | `05` §2 已约定「深色模式要等价可用」；同一结构换值，不另写布局 |
| 切换方式 | 顶栏一个图标按钮 + 用户菜单一项（`AppShell`）；选择写 `localStorage['goalroute-theme']`；首次访问读 `prefers-color-scheme` | 入口固定、不散落；跟随系统是首次访问的默认，不额外做「跟随系统」第三态 |
| 落点 | `<html>` 同时写 `data-theme` 与 `.dark` 类；`.dark` 内声明 `color-scheme: dark` | `.dark` 给 shadcn 变量与 Tailwind `dark:`，`data-theme` 给自有选择器 |
| 层级手段 | 明度差 + 1px 描边；阴影不承担层级 | 与本稿 §7 禁止项「重阴影堆层级」一致 |

### 10.2 token 双层，页面不写裸色值

| 层 | 变量 | 浅色 | 深色 | 改动方式 |
| --- | --- | --- | --- | --- |
| 第一层：shadcn 语义 | `--background` `--foreground` `--card` `--popover` `--border` `--accent-strong` `--destructive` `--hover` 等 | `:root` | `.dark` 覆盖 | 只改这两块，组件自动跟随 |
| 第二层：业务别名 | `--gr-canvas` `--gr-surface` `--gr-hairline` `--gr-primary` `--gr-row-line` `--gr-track` `--gr-shadow-card` 与四组语义色 | 多数指回第一层 | 只重定**需要单独校准**的档位，其余继续指回第一层 | 页面只引别名，不直接写十六进制或 `bg-white` |

本轮新增的三个职责型 token（都是为了替换原来「借用邻近颜色」的写法）：

| token | 深色值 | 职责 | 为什么单独给 |
| --- | --- | --- | --- |
| `--gr-track` | `#454d5b` | 进度条轨道 | 复用 `--gr-hairline` 时只剩一截蓝线悬空；对卡片 1.91:1、对主色 3.13:1，两端都守住 |
| `--gr-row-line` | `#3a4150` | 表格行线 | 密集行间只做分隔，不抢轮廓；对卡片约 1.6:1，落在装饰档 |
| `--gr-shadow-card` | `inset 0 1px 0 rgb(255 255 255 / .045)` + 极轻环境影 | 卡片上沿提亮 | 阴影不背层级，只补一点「纸面」感；悬停与拖拽另有更强的同名变量 |

语义色永远是**三元组**，底色不做固定十六进制，而是把语义色按比例混进卡片色，换卡片明度时底色自动跟随：

| 语义 | 文字 | 底色 | 边框 | 文字/底实测 |
| --- | --- | --- | --- | --- |
| 逾期 `danger` | `#ff9a90` | `#f04438` 16% + `--card` | `#f04438` 46% + `--card` | 6.61:1 |
| 临期 `warning` | `#ffc86b` | `#f79009` 16% + `--card` | `#f79009` 46% + `--card` | 8.21:1 |
| 受阻 `caution` | `#ff9f6b` | `#ef6820` 15% + `--card` | `#ef6820` 44% + `--card` | 6.63:1 |
| 完成 `success` | `#63e6a4` | `#17b26a` 15% + `--card` | `#17b26a` 44% + `--card` | 8.36:1 |

### 10.3 先定对比度档位，再反推取值

配色不是凭感觉挑十六进制。每个颜色先回答「它承担什么职责」，再套对应门槛，最后才是取值：

| 职责 | 门槛 | 深色实测 | 说明 |
| --- | --- | --- | --- |
| 正文 / 画布、卡片 | ≥7:1 | 17.66 / 14.80 | 比 AA 的 4.5 更严，长文阅读用 AAA 档 |
| 次要文字 / 卡片、画布 | ≥4.5:1 | 7.08 / 8.44 | `--muted-foreground` |
| 主色、链接 / 画布、卡片 | ≥4.5:1 | 7.15 / 5.99 | `#5b9dff`；主按钮文字对主色 6.95:1 |
| 语义文字 / 语义底 | ≥4.5:1 | 6.61–8.36 | 四组见 10.2 |
| 语义文字 / 卡片 | ≥4.5:1 | 7.98 / 10.66 / 8.09 / 10.39 | 不做深底时直接落在卡片上 |
| 承担轮廓的描边 / 画布、卡片 | ≥3:1 | 3.79 / 3.17 | `#666e7c`，不为观感降到 3 以下 |
| 主色 / 进度轨道 | ≥3:1 | 3.13 | 轨道与主色两端都要看得见 |
| 状态点 / 卡片 | ≥3:1 | 7.08 / 5.99 / 8.99 / 4.44 | 待办 / 进行中 / 受阻 / 完成 |
| 纯装饰（表格行线 / 卡片） | ≥1.5:1 | 1.59 | 只做分组，不承担识别；列底、卡片、浮层、hover 的 1.06–1.32 仅记录，不设门槛 |

三层明度承担结构，不做「反色」：画布 `#0b0d10` < 看板列 `#12151a` < 卡片 `#1c2029` < 浮层 `#262b35`。卡片比上一版提亮一档（`#16191f → #1c2029`），靠明度差浮起；相邻层只有 1.06–1.19:1，边界仍交给描边。

### 10.4 参考来源（不新增来源）

| 来源 | 借了什么 | 边界 |
| --- | --- | --- |
| GitHub Primer（REF-04，§2.4） | 语义键同结构映射深色；状态色 `fg`/`bg`/`border` 成对 | 只借结构，不引组件 |
| Radix Themes（REF-06，§2.6） | 12 步色阶的职责分层，收敛成 4 组语义 + 3 级文字 | 不引 12 步色阶 API |
| shadcn/ui（REF-07，§2.7） | 语义变量命名；不新建第二套变量名 | 不用其 oklch 色板 |
| Stripe（REF-03，§2.3） | 语义色成对、图表克制 | 不照搬营销视觉 |
| Linear（REF-02，§2.2） | 深色只用明度与 hairline，不做大面积发光/模糊 | 明确不采用发光、渐变文字、背景 blur |

结论：**不复制任何外部代码，不新增来源**；深色取值是按上述档位在本项目 token 上重算的。

### 10.5 边界：浅色不重做

- **浅色原有取值未改**（`:root` 只新增 token 定义，不动既有值）；浅色侧只是新增对 `--gr-track`、`--gr-row-line`、`--gr-shadow-card` 的引用，视觉回归以 2026-11-08 acceptance 九页为基线。
- 深色**不是反色**，也不做 `filter: invert` 或自动生成：每个值按职责档位手校。
- 不改布局与组件结构；不引入主题库、不做第三主题；切换入口固定在顶栏图标与用户菜单，不在业务页加开关。
- 新增颜色先问职责（文字 / 轮廓 / 装饰），再按 10.3 的档位取值；不允许「看着还行」直接提交。
- 历史取数不改：2026-11-08 的九页量测仍是当时的浅色基线记录。

### 10.6 验收

```powershell
cd docs/testing/evidence/2026-11-14/round5-dark
$env:THEME="dark"; node capture.mjs     # 10 张深色 1440 + 4 张深色 1280
$env:THEME="light"; node capture.mjs    # 9 张浅色 1440 对照
node contrast.mjs                        # 26/26 通过，原始值写 contrast-dark.json
```

- 深色 26 组组合全部达标；不达标的组合不允许进截图清单。
- 硬编码扫描 `bg-white`、`#fff`、`text-black`、`bg-gray-*`、`bg-neutral-*`、`bg-slate-*` 在 `frontend/src` 为 0（`index.css` 的 token 定义除外）。
- 主题切换与持久化由 `frontend/src/theme.test.tsx` 覆盖；字号阶梯另由 `theme.hierarchy.test.ts` 锁定。
