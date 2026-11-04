# 视觉方向与 Design Token（antd 6 映射）

> 状态：**提案，待前端线与合并入口评审**。作者：UI/UX 设计 agent。日期：2026-11-04。
>
> 范围：全站视觉方向、浅色与深色色板、字体层级、间距刻度、圆角、描边、阴影、图表风格，以及映射到 antd 6 `ConfigProvider` 的 Token 表。页面规格见 [`06-page-specifications.md`](06-page-specifications.md)，组件规格见 [`07-component-specifications.md`](07-component-specifications.md)，动效见 [`08-motion-and-feedback.md`](08-motion-and-feedback.md)，验收见 [`09-frontend-acceptance-checklist.md`](09-frontend-acceptance-checklist.md)。
>
> 本稿只产出设计规范，不改 `frontend/src`、不改 `backend/`、不新增依赖。所有落地方式限定在 antd 6 基础组件、ECharts 6、FullCalendar 7 与现有 CSS 能力内；不引入 `@ant-design/pro-components`，不引入第三方主题库，不维护第二套平行色板文件。

## 0. 设计意图

**这个产品要传达什么：** GoalRoute 不是课程商城，也不是打卡游戏，而是一台「可核对的计划仪表」。它把模糊的学习目标拆成有容量上限的周计划，要求用户先看清差异、再确认生效。界面要让人相信三件事：数字是算出来的、待审的没有偷偷生效、每一步都能回看。

**给谁看：** 日常使用者是准备系统学习一项技能的学生，通常在晚上用笔记本或手机安排下一周；答辩场景下是评委，需要在几分钟内看懂「目标 → 方案 → 确认 → 任务 → 执行 → 反馈」这条链路。两类观者都怕噪音，都需要一眼找到「现在该做什么」。

**情感基调：** 冷静、可信、略有仪器感；不热血、不游戏化、不卖课。允许一点编辑式的锐利（大字标题、等宽数字、细分隔线），但不做戏剧化装饰。

**为什么这样排版：**

1. **数据先于容器。** 用户来这里是看「还剩多少、卡在哪、下一步点哪」，不是看卡片。默认用细分隔线与留白分组，只有差异块、确认条、登录卡这类需要「被当作一个整体判断」的内容才用容器。
2. **每屏一个信号。** 主色只出现在当前导航、进行中、主按钮和进度填充。待审、受阻、逾期各自用语义色，评审扫一眼就能分清「进行中」和「有风险」。颜色是状态，不是装饰。
3. **编辑式页头而不是仪表盘模板。** 小号等宽 kicker + 大标题 + 一行事实摘要，让每页先回答「我在看什么、范围多大」，再进入数据。标题不居中、不配副标题插画，避免每页长得一样。
4. **等宽数字承担记忆点。** 指标、日期、分钟数、版本号用等宽数字并与单位分层。答辩投影时数字对齐、可比较，比换一套花哨字体更有效；也避免了断网时网络字体回退导致的版式跳变。
5. **纸感底色降低长时间阅读疲劳。** 浅色用暖白纸底而非纯白，深色用暖墨而非纯黑；表格与表单仍是纯表面色，保证数据区对比度。
6. **运动只解释因果。** 页面切换、确认应用、状态流转三处才动，其余即时。用户需要感知「确认后状态真的变了」，不需要被动画取悦。

约束与取舍：

| 约束 | 对本稿的影响 |
| --- | --- |
| 答辩现场可能断网 | 不引入网络字体、不依赖外部图片；字体只用系统栈，差异化靠版式与等宽数字 |
| 必须在 antd 6 内实现 | 所有视觉规则映射为 `ConfigProvider` token（§7），不替换组件交互，不引入第三方主题库 |
| 不引入 `@ant-design/pro-components` | 页面骨架、筛选条、差异块、命令面板均用 antd 6 基础组件薄封装 |
| 深色模式要等价可用 | 同一结构、同一 token 键映射深色值，不另写布局；深色主色提亮以保持对比度 |
| 既有信息架构已冻结 | 页面清单沿用 `frontend-ia.md` 的 7 条必做路由；会话、设置只给目标形态，不承诺可用 |

**一句话记忆点：** 一眼能认出的是「大标题 + 等宽刻度 + 一条细线」，而不是「一堆圆角卡片」。

## 1. 设计方向

**一句话：把 GoalRoute 做成「刻度纸上的进度仪表」——编辑式信息密度、纸感底色、单一信号色，运动只用来解释状态变化。**

三条原则：

1. **数据先于容器。** 页面主体是数字、任务与差异，不是卡片。除方案差异块、确认应用条和登录卡外，默认不把内容装进浮起卡片；用 1px 细分隔线与留白分组。
2. **一个视口一个信号。** 每个视口只有一个 `colorPrimary` 主动作；待审、受阻、逾期用语义色，不用主色抢注意力。状态色只表达状态，不做装饰。
3. **动效解释因果。** 只在「切换视图 / 确认应用 / 状态流转」三处动，时长不超过 320ms；其余交互用 hover、focus、即时状态即可。

明确不做（反模板清单）：

- 不做渐变紫蓝、玻璃拟态、发光边框、大面积阴影卡片墙。
- 不做四张等权统计英雄卡，不做环形进度加百分比大字铺满首屏。
- 不做 emoji 图标与插画式装饰；空态用几何线稿位，不引入图片资源。
- 不做跟随滚动的视差、进场大位移、逐字打字机效果。
- 不新造色板：页面只能引用 `token.*` 或本表定义的 CSS 变量，不得在组件里散落十六进制值。

视觉差异化落点（答辩时一眼能看出「不是默认 antd」）：

| 位置 | 具体做法 |
| --- | --- |
| 页面头 | 左对齐「小号等宽大写 kicker + 大号标题 + 一行事实摘要」，不用 antd 默认居中标题 |
| 数字 | 指标与日期用等宽数字（tabular-nums），行高更紧；指标字号大于标题字号 |
| 分隔 | 1px `colorBorderSecondary` 横线替代卡片阴影；分区标题上方加 1px 实线 |
| 侧栏 | 纸感底色，当前项用左侧 2px 信号色竖条 + 浅主色底，不用整块填充 |
| 差异块 | 变更前后双列，删除线/下划线只标字段级变化；`KEEP` 行整体降权而不隐藏 |
| 空态 | 32px 细线方框 + 一条水平刻度线，配一句「下一步做什么」 |

## 2. 色彩

浅色是主场景（答辩投影、教室环境），深色是同结构的等价映射，不做另一套布局。

使用规则：

- 主色只用于：主按钮、当前导航项、进行中状态、进度填充、链接与焦点环。
- 语义色只与状态绑定：待办=石墨灰、进行中=主色、受阻/即将到期=琥珀、逾期/破坏性=砖红、已完成=深石墨。
- 已完成状态不使用绿色勾填满整行——会与「成功提示」混淆；用石墨文字 + 12% 灰度底。
- 所有正文与控件文字达到 WCAG 2.2 AA：普通文字 ≥ 4.5:1，大字与图标 ≥ 3:1。本表对比度由 WCAG 相对亮度公式计算（2026-11-04，脚本按 `L = 0.2126R + 0.7152G + 0.0722B` 计算后取比值），不是目测。
- disabled 文字不适用 AA 豁免以外的要求，但仍保持 ≥ 3:1 可辨，且必须与可点态有底色差异。

浅色板（背景/表面/文字）：

| 名称 | 值 | 用途 |
| --- | --- | --- |
| 纸底 canvas | `#F5F2EC` | 应用背景、侧栏、页面空白区 |
| 表面 surface | `#FFFFFF` | 表格、表单、差异块、弹层内容 |
| 浮起 elevated | `#FFFFFF` | 下拉、Popover（靠阴影而非底色区分） |
| 墨色 ink | `#1C1F24` | 标题、正文、数字 |
| 次级 slate | `#5A6169` | 说明文字、表头、标签 |
| 三级 muted | `#616973` | 时间戳、辅助注释 |
| 线 hairline | `#E8E3D9` | 分隔线、表格边框 |
| 强线 rule | `#DCD6CB` | 分区标题下沿、输入框默认边框 |
| 信号 teal | `#0E6B5C` | 主色 |
| 琥珀 amber | `#A95708` | 受阻、即将到期、待审 |
| 砖红 brick | `#B3261E` | 逾期、错误、破坏性 |
| 靛蓝 indigo | `#2B5F9E` | 信息提示（非主色，避免与主色混淆） |

深色板：

| 名称 | 值 | 用途 |
| --- | --- | --- |
| canvas | `#121417` | 应用背景 |
| surface | `#1A1D21` | 内容表面 |
| elevated | `#22262B` | 弹层 |
| ink | `#E8E5DE` | 正文（保留暖调，不用纯白） |
| slate | `#A8B0BA` | 次级文字 |
| muted | `#8C97A3` | 三级文字 |
| hairline | `#282D33` | 分隔线 |
| rule | `#333941` | 输入框边框 |
| signal | `#5FC9B3` | 主色（提亮以在深底上达标） |
| amber | `#E8A45C` | 受阻、待审 |
| brick | `#FF8A7A` | 逾期、错误 |
| indigo | `#7FB0E6` | 信息提示 |

实测对比度（2026-11-04 计算值）：

| 组合 | 比值 | 判定 |
| --- | --- | --- |
| `#1C1F24` / `#FFFFFF` | 16.52:1 | 通过 AA/AAA |
| `#5A6169` / `#FFFFFF` | 6.27:1 | 通过 AA |
| `#5A6169` / `#F5F2EC` | 5.61:1 | 通过 AA |
| `#616973` / `#FFFFFF` | 5.56:1 | 通过 AA |
| `#616973` / `#F5F2EC` | 4.98:1 | 通过 AA |
| `#A3A9B3` / `#FFFFFF`（disabled） | 2.36:1 | 不适用 AA；仅用于禁用标签，需底色区分 |
| `#FFFFFF` / `#0E6B5C`（主按钮） | 6.41:1 | 通过 AA |
| `#FFFFFF` / `#0B594D`（hover） | 8.23:1 | 通过 AA |
| `#0E6B5C` / `#FFFFFF`（链接） | 6.41:1 | 通过 AA |
| `#0E6B5C` / `#E7F2EF`（选中底） | 5.6:1 | 通过 AA |
| `#A95708` / `#FFFFFF` | 5.18:1 | 通过 AA |
| `#A95708` / `#F5F2EC` | 4.64:1 | 通过 AA |
| `#A95708` / `#FFF6E5`（警示底） | 4.83:1 | 通过 AA |
| `#B3261E` / `#FFFFFF` | 6.54:1 | 通过 AA |
| `#B3261E` / `#FDECEA` | 5.72:1 | 通过 AA |
| `#1F7A4D` / `#FFFFFF` | 5.32:1 | 通过 AA |
| `#1F7A4D` / `#E9F5EE` | 4.75:1 | 通过 AA |
| `#FFFFFF` / `#2B5F9E` | 6.49:1 | 通过 AA |
| `#E8E5DE` / `#121417`（深色） | 14.67:1 | 通过 AA/AAA |
| `#A8B0BA` / `#1A1D21` | 7.72:1 | 通过 AA |
| `#8C97A3` / `#1A1D21` | 5.69:1 | 通过 AA |
| `#5FC9B3` / `#1A1D21` | 8.45:1 | 通过 AA |
| `#0B1A17` / `#5FC9B3`（深色主按钮） | 8.93:1 | 通过 AA |

## 3. 字体层级

字体栈不引入网络字体，避免答辩现场断网时回退失败：

- 正文：`-apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`
- 等宽：`ui-monospace, "Cascadia Mono", "SFMono-Regular", Consolas, "Liberation Mono", monospace`
- 不使用衬线作正文；标题也不换字体族，只靠字重、字号和字距建立层级。

| 层级 | 字号/行高 | 字重 | 字距 | 用途 |
| --- | --- | --- | --- | --- |
| Display / 指标 | 34/40 | 500 | 0 | 单个关键数字（仅在统计卡与进度摘要中出现） |
| H1 页面标题 | 30/38 | 600 | -0.02em | 每页唯一 |
| H2 分区标题 | 24/32 | 600 | -0.01em | 详情页分区、空态标题 |
| H3 区块标题 | 20/28 | 600 | 0 | 差异块、表单分组 |
| H4 小节标题 | 16/24 | 600 | 0 | 卡片头、列表分组 |
| Body 正文 | 14/22 | 400 | 0 | 主体内容 |
| Body strong | 14/22 | 600 | 0 | 表格关键列、按钮标签 |
| Caption | 12/18 | 400 | 0 | 说明、时间戳、表头 |
| Kicker | 11/16 | 600 | 0.08em，大写 | 页头小标签（`GOAL · 08 WEEKS`、`PENDING PROPOSAL`） |

数字规则：所有指标、日期、分钟数、版本号使用 `font-variant-numeric: tabular-nums`；指标与单位之间留 4px，单位用 Caption 字号与次级色。

## 4. 间距与栅格

4px 基准刻度，页面内只允许使用这些值，禁止出现 10、15、18、26 等随意值。

| 变量 | 值 | 典型用途 |
| --- | --- | --- |
| `--gr-space-1` | 4 | 图标与文字、数字与单位 |
| `--gr-space-2` | 8 | 控件内部竖排、标签间距 |
| `--gr-space-3` | 12 | 表格单元格竖距、按钮组 |
| `--gr-space-4` | 16 | 卡片内边距窄屏、表单字段间距 |
| `--gr-space-5` | 24 | 页面左右边距、卡片内边距 |
| `--gr-space-6` | 32 | 页面分区之间 |
| `--gr-space-7` | 48 | 页面头与正文之间（大屏） |
| `--gr-space-8` | 64 | 登录页与空态页留白 |

栅格：

| 变量 | 值 | 说明 |
| --- | --- | --- |
| `--gr-content-max` | 1120px | 内容最大宽度，超出居中 |
| `--gr-reading-max` | 720px | 长文本、完成标准、说明段落 |
| `--gr-gutter` | 24px | 桌面页面边距 |
| `--gr-gutter-narrow` | 16px | < 768px 页面边距 |
| `--gr-sider` | 232px | 侧栏宽度（沿用现有实现） |
| `--gr-header` | 64px | 顶栏高度（沿用现有实现） |

断点（与现有侧栏抽屉逻辑一致，不新增断点）：

| 名称 | 宽度 | 行为 |
| --- | --- | --- |
| narrow | < 768px | 侧栏变抽屉；页面边距 16；多列降为单列；表格容器内横向滚动 |
| medium | 768–1199px | 侧栏展开；双列保留；差异块降为堆叠 |
| wide | ≥ 1200px | 内容居中 1120；差异块双列；统计条 4 列 |

## 5. 圆角、描边与阴影

| 项 | 值 | 说明 |
| --- | --- | --- |
| 控件圆角 | 6px | 按钮、输入、选择、标签按钮 |
| 容器圆角 | 10px | 差异块、统计卡、弹窗 |
| 小圆角 | 4px | Tag、状态点容器、热力格 |
| 全圆角 | 999px | 仅头像、计数气泡 |
| 描边 | 1px | 所有分隔与容器边界；不使用 2px 边框表达层级 |
| 卡片阴影 | 无 | 用 `colorBorderSecondary` 描边 + 底色区分 |
| 浮层阴影 | `0 8px 24px rgba(28, 31, 36, 0.08)` | 下拉、Popover、Tooltip 不用 |
| 弹窗阴影 | `0 16px 48px rgba(28, 31, 36, 0.16)` | Modal、Drawer |
| 焦点环 | `0 0 0 3px rgba(14, 107, 92, 0.18)` + 1px `colorPrimary` | 只在 `:focus-visible` 出现，不用 `outline: none` 抹掉 |

深色下浮层阴影改为 `0 8px 24px rgba(0, 0, 0, 0.48)` 与 `0 16px 48px rgba(0, 0, 0, 0.56)`；描边仍为 1px，但改用 `colorBorder`。

层级表达三通道（R1 补充，不改上表数值）：

| 通道 | 规则 | 边界 |
| --- | --- | --- |
| 字号 | 相邻层级差 ≥ 4px；全站最多四级（34 / 20 / 14 / 12），16px 仅用于列表主信息与看板列头 | 不用 15/17/18/26 等中间值补层级 |
| 字重 | 只用 400 / 500 / 600，相邻层级差 1 档 | 正文区域不用 700 以上；等宽数字按 T31 |
| 色彩 | 正文 / 次级 / 弱化三级（T03 / T05 / T06），同一区块最多两级 | 不用浅色底再加浅色字来「弱化」 |

边框只做分隔，阴影只用于浮层；不得用「阴影 + 边框 + 底色」三件套表达同一层级，任何分区内不再包一层带边框或阴影的容器（禁止卡片套卡片）。

## 6. 图表与日历风格

ECharts 6：

- 调色序列：`#0E6B5C`（主）、`#A95708`、`#5A6169`、`#2B5F9E`、`#6B4C7A`（深色对应提亮版本 T07/T09/T17/T12）。
- 网格线：仅水平 1px `colorBorderSecondary`，垂直不画；坐标轴文字 12px `colorTextSecondary`；不画外框。
- 柱：宽度 16–24px，`itemStyle.borderRadius: [2, 2, 0, 0]`，无渐变、无阴影；柱间 `barCategoryGap: '32%'`。
- 折线：线宽 2，无点标记；面积填充为主色 12% 透明度。
- Tooltip：底色 `#1C1F24`、文字 `#F5F2EC`、圆角 6、无阴影、单行紧凑；深色反之。
- 所有图表必须设置 `aria: { enabled: true }` 与可读的 `aria-label`，并在图旁给出一句文字结论，不只给图。
- 不使用饼图表达任务状态（4 类占比用堆叠条或热力更可读）。
- 空数据不画空坐标系：直接显示空态位。

FullCalendar 7：

- 通过 CSS 变量覆盖：边框 `colorBorderSecondary`、今天底色 `colorPrimaryBg`、事件条圆角 4、事件条高度 22、事件文字 12px、`dayGrid` 单元格竖线不画。
- 事件颜色映射：已完成 `#8C8C8C`/深色 `#6B747E`；逾期 `#B3261E`/`#FF8A7A`；即将到期 `#A95708`/`#E8A45C`；其余用 `colorPrimary` 浅底 + 主色文字。
- 日历只读：不提供拖拽改期，任何改期仍回到任务编辑。

周负载热力（WeekLoadHeatmap）5 阶：

| 阶 | 浅色 | 深色 | 含义 |
| --- | --- | --- | --- |
| 0 空 | `#EFEBE3` | `#22262B` | 无未完成计划 |
| 1 轻 | `#CFE3DD` | `#1F3B35` | 负载率 < 0.6 |
| 2 正常 | `#8FC7BA` | `#2E655B` | 0.6 ≤ 负载率 < 0.9 |
| 3 接近上限 | `#3E9C8A` | `#4FA694` | 0.9 ≤ 负载率 ≤ 1.0 |
| 4 超载 | `#A95708` | `#E8A45C` | > 1.0，必须同时给文字与图标，不只靠颜色 |

热力格上的文字（周序号）在 1–3 阶用 `#1C1F24`（深色用 `#E8E5DE`），第 4 阶用 `#FFFFFF`（深色用 `#0B1A17`），保证格内可读。

## 7. Design Token 总表（antd 6 `ConfigProvider` 映射）

编号用于前端引用与验收勾选。`antd 落点` 写成 `token.<name>` 表示 `theme.token`，`components.<Name>.<name>` 表示 `theme.components`；`--gr-*` 表示在 `index.css` 定义的 CSS 变量，由 `token` 派生或直接取自本表。

### 7.1 色彩（T01–T28）

| 编号 | Token / 变量 | 浅色 | 深色 | antd 6 落点 | 用途 |
| --- | --- | --- | --- | --- | --- |
| T01 | colorPrimary | `#0E6B5C` | `#5FC9B3` | `token.colorPrimary` | 主按钮、当前导航、进行中、进度 |
| T02 | colorPrimaryHover | `#0B594D` | `#7FD8C4` | `token.colorPrimaryHover` | 主按钮 hover |
| T03 | colorPrimaryActive | `#08443B` | `#3FAE99` | `token.colorPrimaryActive` | 主按钮按下 |
| T04 | colorPrimaryBg | `#E7F2EF` | `#17332D` | `token.colorPrimaryBg` | 选中行、今天、浅底 |
| T05 | colorPrimaryBorder | `#A9CFC6` | `#2E5D53` | `token.colorPrimaryBorder` | hover 边框、热力辅助线 |
| T06 | colorSuccess | `#1F7A4D` | `#6DD39B` | `token.colorSuccess` | 应用成功、已完成提示 |
| T07 | colorSuccessBg | `#E9F5EE` | `#162C22` | `token.colorSuccessBg` | 成功提示底 |
| T08 | colorWarning | `#A95708` | `#E8A45C` | `token.colorWarning` | 受阻、即将到期、待审 |
| T09 | colorWarningBg | `#FFF6E5` | `#33260F` | `token.colorWarningBg` | 待审横幅、提醒底 |
| T10 | colorError | `#B3261E` | `#FF8A7A` | `token.colorError` | 逾期、错误、破坏性 |
| T11 | colorErrorBg | `#FDECEA` | `#3A1D1B` | `token.colorErrorBg` | 错误提示底 |
| T12 | colorInfo | `#2B5F9E` | `#7FB0E6` | `token.colorInfo` | 中性信息、口径说明 |
| T13 | colorBgLayout | `#F5F2EC` | `#121417` | `token.colorBgLayout` | 页面与侧栏底色 |
| T14 | colorBgContainer | `#FFFFFF` | `#1A1D21` | `token.colorBgContainer` | 表格、表单、差异块 |
| T15 | colorBgElevated | `#FFFFFF` | `#22262B` | `token.colorBgElevated` | 下拉、Popover、Modal |
| T16 | colorText | `#1C1F24` | `#E8E5DE` | `token.colorText` | 标题与正文 |
| T17 | colorTextSecondary | `#5A6169` | `#A8B0BA` | `token.colorTextSecondary` | 说明、表头、标签 |
| T18 | colorTextTertiary | `#616973` | `#8C97A3` | `token.colorTextTertiary` | 时间戳、kicker |
| T19 | colorTextDisabled | `#A3A9B3` | `#6B747E` | `token.colorTextDisabled` | 禁用文字 |
| T20 | colorBorder | `#DCD6CB` | `#333941` | `token.colorBorder` | 输入框、强分隔 |
| T21 | colorBorderSecondary | `#E8E3D9` | `#282D33` | `token.colorBorderSecondary` | 表格线、卡片描边、页头下沿 |
| T22 | colorSplit | `#E8E3D9` | `#282D33` | `token.colorSplit` | 菜单分隔、列表分隔 |
| T23 | colorFillSecondary | `#EFEBE3` | `#262B31` | `token.colorFillSecondary` | hover 底、表头底 |
| T24 | colorFillTertiary | `#F5F2EC` | `#22262B` | `token.colorFillTertiary` | 只读块底、空态底 |
| T25 | statusTodo | `#5A6169` | `#A8B0BA` | 自定义 `--gr-status-todo` | 待办 |
| T26 | statusInProgress | `#0E6B5C` | `#5FC9B3` | 自定义 `--gr-status-in-progress` | 进行中 |
| T27 | statusBlocked | `#A95708` | `#E8A45C` | 自定义 `--gr-status-blocked` | 受阻、即将到期 |
| T28 | statusCompleted | `#3C4652` | `#93A0AE` | 自定义 `--gr-status-completed` | 已完成 |

说明：`T25`–`T28` 不进 antd seed，因为 antd 没有「任务状态」语义 token；前端在 `labels.ts` 旁给一处映射函数 `statusStyle(status)`，组件不得各自写色值。

### 7.2 字体（T29–T42）

| 编号 | Token / 变量 | 值 | antd 6 落点 | 用途 |
| --- | --- | --- | --- | --- |
| T29 | fontFamily | 见 §3 正文栈 | `token.fontFamily` | 全站正文 |
| T30 | fontFamilyCode | 见 §3 等宽栈 | `token.fontFamilyCode` | 数字、ID、版本号 |
| T31 | fontSize | 14 | `token.fontSize` | 正文 |
| T32 | fontSizeSM | 12 | `token.fontSizeSM` | Caption |
| T33 | fontSizeLG | 16 | `token.fontSizeLG` | 表单大字段、列表主行 |
| T34 | fontSizeHeading1 | 30 | `token.fontSizeHeading1` | 页面标题 |
| T35 | fontSizeHeading2 | 24 | `token.fontSizeHeading2` | 分区标题 |
| T36 | fontSizeHeading3 | 20 | `token.fontSizeHeading3` | 区块标题 |
| T37 | fontSizeHeading4 | 16 | `token.fontSizeHeading4` | 小节标题 |
| T38 | fontSizeHeading5 | 14 | `token.fontSizeHeading5` | 表格内标题、紧凑分组 |
| T39 | lineHeight | 1.5714 | `token.lineHeight` | 22/14 正文行高 |
| T40 | lineHeightHeading | 1.27 | `theme.token` 派生：`lineHeightHeading1`–`5` 均取 1.27 | 标题统一行高 |
| T41 | fontWeightStrong | 600 | `token.fontWeightStrong` | 标题与关键列 |
| T42 | metric size | 34/40，tabular-nums | 自定义 `--gr-font-metric` | 统计卡与进度摘要数字 |

### 7.3 间距与栅格（T43–T54）

| 编号 | 变量 | 值 | 用途 |
| --- | --- | --- | --- |
| T43 | `--gr-space-1` | 4px | 图标与文字 |
| T44 | `--gr-space-2` | 8px | 控件内竖排 |
| T45 | `--gr-space-3` | 12px | 表格竖距、按钮组 |
| T46 | `--gr-space-4` | 16px | 字段间距、窄屏边距 |
| T47 | `--gr-space-5` | 24px | 页面边距、卡片内边距 |
| T48 | `--gr-space-6` | 32px | 分区之间 |
| T49 | `--gr-space-7` | 48px | 页头与正文 |
| T50 | `--gr-space-8` | 64px | 登录与空态页 |
| T51 | `--gr-content-max` | 1120px | 内容最大宽度 |
| T52 | `--gr-reading-max` | 720px | 长文本宽度 |
| T53 | `--gr-gutter` | 24px | 桌面边距 |
| T54 | `--gr-gutter-narrow` | 16px | 窄屏边距 |

### 7.4 圆角、描边、阴影与焦点（T55–T66）

| 编号 | Token / 变量 | 浅色/值 | 深色/值 | antd 6 落点 | 用途 |
| --- | --- | --- | --- | --- | --- |
| T55 | borderRadius | 6 | 6 | `token.borderRadius` | 控件 |
| T56 | borderRadiusLG | 10 | 10 | `token.borderRadiusLG` | 容器、弹窗 |
| T57 | borderRadiusSM | 4 | 4 | `token.borderRadiusSM` | Tag、热力格 |
| T58 | borderRadiusXS | 2 | 2 | `token.borderRadiusXS` | 进度条、柱 |
| T59 | lineWidth | 1 | 1 | `token.lineWidth` | 所有描边 |
| T60 | cardShadow | none | none | 自定义 `--gr-shadow-none` | 卡片默认 |
| T61 | popupShadow | `0 8px 24px rgba(28,31,36,.08)` | `0 8px 24px rgba(0,0,0,.48)` | `token.boxShadowSecondary` | 下拉、Popover |
| T62 | modalShadow | `0 16px 48px rgba(28,31,36,.16)` | `0 16px 48px rgba(0,0,0,.56)` | `token.boxShadow` | Modal、Drawer |
| T63 | focusRingColor | `rgba(14,107,92,.18)` | `rgba(95,201,179,.28)` | 自定义 `--gr-focus-ring` | `:focus-visible` 外环 |
| T64 | focusRingWidth | 3px | 3px | 自定义 `--gr-focus-width` | 外环宽度 |
| T65 | controlHeight | 32 | 32 | `token.controlHeight` | 默认控件 |
| T66 | controlHeightLG / SM | 40 / 24 | 40 / 24 | `token.controlHeightLG` / `controlHeightSM` | 主操作 / 行内操作 |

### 7.5 运动（T67–T71）

| 编号 | Token / 变量 | 值 | antd 6 落点 | 用途 |
| --- | --- | --- | --- | --- |
| T67 | motionDurationFast | 120ms | `token.motionDurationFast` | hover、焦点、颜色 |
| T68 | motionDurationMid | 180ms | `token.motionDurationMid` | 状态流转、展开收起 |
| T69 | motionDurationSlow | 240ms | `token.motionDurationSlow` | 页面切换、确认条 |
| T70 | motionEaseOut | `cubic-bezier(0.2, 0, 0, 1)` | `token.motionEaseOut` | 进入与位移 |
| T71 | motionEaseInOut | `cubic-bezier(0.4, 0, 0.2, 1)` | `token.motionEaseInOut` | 位移互换、抽屉 |

### 7.6 组件级覆写（T72–T98）

| 编号 | antd 6 落点 | 值（浅色） | 值（深色） | 说明 |
| --- | --- | --- | --- | --- |
| T72 | `components.Layout.headerBg` | `#FFFFFF` | `#1A1D21` | 顶栏表面色 |
| T73 | `components.Layout.siderBg` / `bodyBg` | `#F5F2EC` | `#121417` | 侧栏纸感底 |
| T74 | `components.Menu.itemHeight` | 36 | 36 | 菜单项高度 |
| T75 | `components.Menu.itemBorderRadius` | 6 | 6 | 菜单项圆角 |
| T76 | `components.Menu.itemSelectedBg` | `#E7F2EF` | `#17332D` | 当前项底色 |
| T77 | `components.Menu.itemSelectedColor` | `#0E6B5C` | `#5FC9B3` | 当前项文字 |
| T78 | `components.Menu.itemHoverBg` | `#EFEBE3` | `#262B31` | 悬停底 |
| T79 | `components.Menu.groupTitleColor` | `#616973` | `#8C97A3` | 分组标题 |
| T80 | `components.Table.headerBg` | `#F5F2EC` | `#22262B` | 表头底 |
| T81 | `components.Table.headerColor` | `#5A6169` | `#A8B0BA` | 表头文字 |
| T82 | `components.Table.rowHoverBg` | `#FAF8F3` | `#23272D` | 行悬停 |
| T83 | `components.Table.borderColor` | `#E8E3D9` | `#282D33` | 表格线 |
| T84 | `components.Table.cellPaddingBlock` | 10 | 10 | 行密度 |
| T85 | `components.Card.bodyPadding` | 20 | 20 | 卡片内边距 |
| T86 | `components.Button.primaryShadow` | none | none | 去掉主按钮投影 |
| T87 | `components.Button.defaultShadow` | none | none | 去掉次按钮投影 |
| T88 | `components.Button.fontWeight` | 500 | 500 | 按钮字重 |
| T89 | `components.Tag.defaultBg` | `#F5F2EC` | `#22262B` | 中性标签底 |
| T90 | `components.Tag.defaultColor` | `#5A6169` | `#A8B0BA` | 中性标签字 |
| T91 | `components.Alert.defaultPadding` | `12px 14px` | 同左 | 提示密度 |
| T92 | `components.Alert.withDescriptionPadding` | `14px 16px` | 同左 | 带说明的提示 |
| T93 | `components.Progress.remainingColor` | `#EFEBE3` | `#262B31` | 未完成段 |
| T94 | `components.Descriptions.labelBg` | `#F5F2EC` | `#22262B` | 描述列表标签底 |
| T95 | `components.Input.activeShadow` | `0 0 0 3px rgba(14,107,92,.12)` | `0 0 0 3px rgba(95,201,179,.20)` | 输入聚焦 |
| T96 | `components.Segmented.trackBg` | `#EFEBE3` | `#262B31` | 分段控件轨道 |
| T97 | `components.Tooltip.colorBgSpotlight` | `#1C1F24` | `#E8E5DE` | Tooltip 底（深色反相） |
| T98 | `components.Typography.titleMarginBottom` | 12 | 12 | 标题下距 |

合计 98 条 token（T01–T98）。前端只需在 `ConfigProvider` 里维护一份，不允许页面再定义同义色值。

## 8. 落地骨架（只作映射示例，不在本稿改代码）

```tsx
// main.tsx 中的主题入口示意
const lightTheme = {
  cssVar: true, // antd 6 CSS 变量模式；若项目显式关闭需在此开启
  token: {
    colorPrimary: '#0E6B5C',
    colorPrimaryHover: '#0B594D',
    colorPrimaryActive: '#08443B',
    colorPrimaryBg: '#E7F2EF',
    colorSuccess: '#1F7A4D',
    colorWarning: '#A95708',
    colorError: '#B3261E',
    colorInfo: '#2B5F9E',
    colorBgLayout: '#F5F2EC',
    colorBgContainer: '#FFFFFF',
    colorText: '#1C1F24',
    colorTextSecondary: '#5A6169',
    colorBorder: '#DCD6CB',
    colorBorderSecondary: '#E8E3D9',
    borderRadius: 6,
    borderRadiusLG: 10,
    borderRadiusSM: 4,
    fontFamily: '/* 见 T29 */',
    fontFamilyCode: '/* 见 T30 */',
    fontSize: 14,
    controlHeight: 32,
    wireframe: false,
    motionDurationFast: '120ms',
    motionDurationMid: '180ms',
    motionDurationSlow: '240ms',
  },
  components: {
    Layout: { headerBg: '#FFFFFF', siderBg: '#F5F2EC', bodyBg: '#F5F2EC' },
    Menu: { itemHeight: 36, itemBorderRadius: 6, itemSelectedBg: '#E7F2EF', itemSelectedColor: '#0E6B5C' },
    Table: { headerBg: '#F5F2EC', headerColor: '#5A6169', rowHoverBg: '#FAF8F3', cellPaddingBlock: 10 },
    Card: { bodyPadding: 20 },
    Button: { primaryShadow: 'none', defaultShadow: 'none', fontWeight: 500 },
    Progress: { remainingColor: '#EFEBE3' },
  },
};

// 深色：theme.darkAlgorithm + 同一组键的深色值（见 §7 表右列）
```

落地要求：

- 页面与组件通过 `theme.useToken()` 或 CSS 变量取色，`frontend/src` 里不得新增裸十六进制色值（本表 T25–T28、T63 的少数派生变量除外，统一在 `index.css` 声明一次）。
- 深色模式用 `theme.darkAlgorithm` 叠加同一份 token 覆盖；不允许为深色写第二套布局或第二套组件。
- 不引入 `@ant-design/pro-components`、不引入第三方主题包；若未来要换主题，只改 `ConfigProvider` 与 `index.css` 变量。

## 9. 与既有文档的关系与冲突（需前端线确认）

| 项 | 既有文档 | 本稿主张 | 处理建议 |
| --- | --- | --- | --- |
| 自研组件数量 | [`frontend-ui-kit.md`](frontend-ui-kit.md) §3 写「允许新写的业务组件只有五个」 | 本稿按答辩视觉要求给出 10 个组件的规格（见 `07`） | 建议前端线修订 §3 白名单，把 10 个组件纳入；本稿不自行改该文件 |
| 组件来源 | 仅 antd 6、FullCalendar 7、ECharts 6 | 一致，不新增依赖 | 无冲突 |
| 主题实现 | `ConfigProvider` 只改 antd 令牌，不建第二套设计系统 | 一致；本表即 `ConfigProvider` 映射 | 落地时以本表为准，`frontend-ui-kit.md` §2 的「主题」一行可补链接到本稿 |
| 页面范围 | 会话、设置页不在 11-13 必做路由 | 本稿给这两页「目标形态」规格，标注未实现 | 答辩演示以现有 7 条必做路由为准，会话/设置不承诺可用 |

## 10. 评审如何核对本稿

- [ ] 有「设计意图」一节，回答产品要传达什么、给谁看、为什么这样排版、约束如何取舍。
- [ ] 方向为一句话，且三条原则与反模板清单可直接判断「像不像」。
- [ ] 浅色与深色色板同结构，主色、语义色、背景、文字、描边的用途明确。
- [ ] 对比度给的是计算值并写明计算方法，不是「看起来够深」。
- [ ] 字体层级只有 9 级，且不引入网络字体；数字使用等宽数字。
- [ ] 间距只用 4px 刻度，断点与现有 768px 抽屉逻辑一致。
- [ ] Token 表有编号（T01–T98），每行写明 antd 6 落点，前端可直接抄进 `ConfigProvider`。
- [ ] 明确：不引入 pro-components、不引入第三方主题库、深色不另写布局。
- [ ] 与 `frontend-ui-kit.md` 的组件数量冲突已列出，处理方式为「建议修订、不自行改」。
