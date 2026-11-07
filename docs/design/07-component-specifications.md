# 组件规格（10 个自研组件）

> 状态：**提案，待前端线评审**。作者：UI/UX 设计 agent。日期：2026-11-04。
>
> 范围：10 个自研业务组件的职责、结构、尺寸、状态矩阵（default / hover / focus / disabled / loading / danger）、无障碍与禁用事项。全部用 antd 6 基础组件薄封装，不替换按钮、表单、表格的交互实现，不引入新依赖。
>
> 与现有实现的对应：`ProposalDiffBlock` 升级现有 `ProposalDiffView`；`ConfirmApplyBar` 沿用现有组件并补状态；`StatCard`、`StatusFlowBar`、`WeekLoadHeatmap`、`StageProgress`、`Timeline`、`EmptyState`、`FilterBar`、`CommandPalette` 为新增。
>
> 组件白名单冲突见 [`05-visual-direction-and-tokens.md`](05-visual-direction-and-tokens.md) §9：`frontend-ui-kit.md` 现写「只允许五个自研组件」，本稿给出 10 个，需前端线修订后落地。

## 0. 通用约束

- 所有组件从 `theme.useToken()` 取色，不写裸十六进制；状态色走 `05` 的 T25–T28。
- 尺寸只取 4px 刻度（T43–T50）；圆角取 6 / 10 / 4（T55–T57）。
- 焦点：统一 `:focus-visible` + 3px 外环（T63/T64），禁止 `outline: none`。
- 动效只用于状态变化（见 [`08-motion-and-feedback.md`](08-motion-and-feedback.md)）。
- 任何组件都不承担 Confirm Apply 的真实写入；确认语义只在 `ConfirmApplyBar`。
- 文案不用 emoji，不用感叹号堆叠；禁止「已完成！」这类庆祝文案。

## 1. `ProposalDiffBlock` 差异对比块

职责：把服务端形状的 `diffs`（`operation` / `before` / `after` / `fieldChanges` / `reason`）画成可比较的三段结构，并让 `KEEP` 与真正变化在视觉上分层。不消费未重算的草稿。

结构：

```
┌ 差异摘要条：新增 3 · 修改 2 · 保留 6 · 无删除 ─────────────┐
├ 分组：阶段（2）──────────────────────────────────────────┤
│ [UPDATE] 阶段 · 第 2 周          期限 11-18 → 11-20        │
│   变更前  第 2 周 · 顺序 2        变更后  第 2 周 · 顺序 2  │
│   字段差异：期限 2026-11-18 → 2026-11-20                    │
│   原因：第二周容量不足，后移两天                              │
├ 分组：任务（9）──────────────────────────────────────────┤
│ [KEEP] …（整行降权，保留 1px 左侧灰条）                    │
└──────────────────────────────────────────────────────────┘
```

| 项 | 规格 |
| --- | --- |
| antd 组合 | `Card` + `Flex` + `Tag` + `Typography` + `Collapse`（窄屏字段详情）；表格语义用 `role="table"` 的原生结构，不套两层 `Table` |
| 尺寸 | 圆角 10；分组头高 40；行最小高 64（单字段 56）；左右内边距 20；列间距 24 |
| 分组 | 按 `entityType` 分组：阶段、任务；组头显示数量与「新增/修改/保留」小计 |
| 行内排序 | 阶段在前、任务在后；组内 CREATE → UPDATE → KEEP；不提供 DELETE 行 |
| 标识列 | 主名称 14px 600；`targetId` / `localRef` 12px 等宽三级色，换行显示 |
| 变化表达 | 字段级：`字段 旧值 → 新值`，旧值加删除线、新值加 2px 主色下划线；实体级（CREATE）：整块「新建」标签 + 变更后内容；UPDATE 且无字段差异时显示「无字段差异」而不是空白 |
| `KEEP` 降权 | 文字 `colorTextSecondary`，左侧 1px `colorBorderSecondary`；不隐藏、不折叠到默认收起，避免评审误以为漏项 |

状态矩阵：

| 状态 | 触发 | 视觉 | 交互与提示 | 无障碍 |
| --- | --- | --- | --- | --- |
| default | 有已重算差异 | 白底、1px 描边、分组头纸色底 | 行不可点；字段差异纯文本 | `aria-label="方案差异，共 N 项"`；分组用 `role="group"` + `aria-labelledby` |
| hover | 指针移到行上 | 行底 `#FAF8F3`（深色 `#23272D`），不位移、不放大 | 显示「复制标识」图标按钮（可选） | hover 不改变语义；图标按钮需有 `aria-label` |
| focus | 键盘进入行或折叠头 | 3px 焦点环包住整行，行底不变 | Enter 展开/收起该行字段详情（仅窄屏） | `tabindex=0` 只给可展开行；不可展开行不停靠 |
| disabled | 命令已改但未重算 | 整块 60% 不透明度 + 顶部 warning 条「命令已修改，尚未重算」 | 点击无反应；确认按钮同步禁用 | `aria-disabled="true"`；warning 条 `role="status"` |
| loading | 首次拉取或重算中 | 保留旧差异 + 顶部 2px 主色 indeterminate 进度条；不显示骨架闪动 | 重算按钮 loading；旧差异标注「上一版差异」 | `aria-busy="true"`；进度条 `role="progressbar"` 无数字时用 `aria-valuetext="正在重算差异"` |
| danger | 结构错误（遗漏已有阶段/任务） | 顶部 error 条 + 缺失项行左侧 2px 砖红线、`Tag color="error"`「结构缺失」 | 不自动补 `KEEP`；提供「查看缺失项」锚点 | error 条 `role="alert"`；缺失项写入同一 `aria-describedby` |

禁止：把 `before`/`after` 两个 JSON 直接 `JSON.stringify` 铺在界面上；把未重算的表单值画成「变更后」；用绿色/红色背景整行填充（只用左侧细线和标签）。

## 2. `StatusFlowBar` 状态流转条

职责：展示任务或方案的当前阶段与可流转方向，用于详情、规划页顶部与看板列头。只做展示与「下一步」提示，不直接写入。

结构：四段等宽轨道 `待办 → 进行中 → 受阻 → 已完成`（任务），或 `生成中 → 待审 → 已应用 / 已拒绝`（方案）。当前段用实心点 + 主色文字，已完成段用石墨填充，未到达段用 `colorFillSecondary`。

| 项 | 规格 |
| --- | --- |
| antd 组合 | `Flex` + `Typography` + 自绘 2px 轨道；不用 `Steps`（Steps 的标题在上、连线厚重，与紧凑密度不符） |
| 尺寸 | 高 40；点 8px；轨道 2px；段间距 0（等宽）；文字 12px |
| 变体 | `task`（4 段）、`proposal`（3 段，末尾二选一） |
| 已完成语义 | 已完成的任务用石墨，不用绿色，避免与「操作成功」混淆 |

状态矩阵：

| 状态 | 触发 | 视觉 | 交互与提示 | 无障碍 |
| --- | --- | --- | --- | --- |
| default | 有数据 | 轨道 2px；当前点 8px 实心主色；当前段文字 600 | 悬停某段显示 `Tooltip`：该状态定义与计数 | `role="list"`；当前项 `aria-current="step"` |
| hover | 指针移到段上 | 段落文字变 `colorText`；点放大到 10px（`motionDurationFast`） | Tooltip 300ms 后出现；不改变选中 | Tooltip 同时可作为焦点提示 |
| focus | Tab 到某段 | 段内 3px 焦点环；显示同 hover 的 Tooltip | Enter 不跳转；只读组件，Enter 无动作 | 每段 `tabindex=0`，`aria-label="进行中，3 项"` |
| disabled | 目标无任务 / 无方案 | 轨道降到 40% 不透明度，文字 `colorTextDisabled` | 不显示 Tooltip | `aria-disabled="true"`；不进入 Tab 序列 |
| loading | 统计未回 | 轨道显示但计数位置为 8px 灰条；文字保留 | 不出现闪烁骨架 | `aria-busy="true"` |
| danger | 存在受阻或逾期 | 受阻段用琥珀、逾期段用砖红，段尾加 4px 圆点计数徽标 | 徽标 `Tooltip` 写「2 项受阻」 | 颜色之外必须有文字计数，`aria-label` 含「2 项受阻」 |

禁止：只靠颜色区分状态；做成大面积色块进度条；在流转条上放可点击的「推进状态」按钮（状态修改仍走任务表的 Select，避免误触）。

## 3. `WeekLoadHeatmap` 周负载热力

职责：用 5 阶色块展示各周计划负载与容量比，替代现在的周负载表，用于日历页与仪表盘。数据来自 `/calendar` 的 `weeks`（`plannedMinutes`、`capacityMinutes`、`loadRate`）。

| 项 | 规格 |
| --- | --- |
| antd 组合 | CSS Grid + `Tooltip`；图例用 `Flex` + 4px 色块 + 12px 文字 |
| 尺寸 | 格 44×44（宽屏）/ 36×36（窄屏）；格间距 4；圆角 4；格内文字 11px 等宽（周序号） |
| 列数 | 按目标周数自动换行；超过 13 周第二个学期用分组标题「第 N–M 周」 |
| 阶 | 0 空 / 1 <0.6 / 2 0.6–0.9 / 3 0.9–1.0 / 4 >1.0（颜色取 `05` §6） |
| 缺容量 | `capacityMinutes === null` 时用斜线纹理（45° 1px 线）+ `Tooltip`「容量未设置」，不猜负载率 |
| 文字 | 第 4 阶与深色第 3 阶使用反色文字，保证 4.5:1 以上 |

状态矩阵：

| 状态 | 触发 | 视觉 | 交互与提示 | 无障碍 |
| --- | --- | --- | --- | --- |
| default | 有周数据 | 5 阶色块 + 图例 | 悬停显示「第 N 周：计划 240 / 容量 360 / 0.67×」 | 每格 `role="gridcell"` + `aria-label` 完整句 |
| hover | 指针进入格 | 格描边 1px `colorTextSecondary`，不缩放 | Tooltip 120ms 内出现，跟随指针偏移 8px | 焦点触发的 Tooltip 与 hover 内容一致 |
| focus | Tab 进入格 | 3px 焦点环；Tooltip 常显直到焦点离开 | 方向键在格间移动（roving tabindex），Enter 无动作 | 容器 `role="grid"`，行/列数写入 `aria-rowcount` / `aria-colcount` |
| disabled | 无容量或无周数据 | 全部格为 0 阶或纹理；图例灰化 | 不显示数值 Tooltip，只显示「容量未设置」 | `aria-disabled="true"` |
| loading | 日历未回 | 固定高度占位（行数按目标周期估算），格为 `#EFEBE3` | 不显示骨架波纹 | `aria-busy="true"` |
| danger | 负载率 > 1.0 | 琥珀格 + 格右上角 6px 三角标记 | Tooltip 末尾追加「超出容量 40 分钟」 | `aria-label` 必须含「超载」二字 |

禁止：热力格内写完整数字（44px 放不下，且会挤成模糊字）；用红绿渐变表达负载；把缺容量当成 0 负载。

## 4. `StatCard` 统计卡

职责：单个指标的最小展示单元。仪表盘四指标、详情摘要次级事实都用它，但**详情页首屏不得把四张 StatCard 并排成英雄卡**（这是 `05` 的反模板要求）。

| 项 | 规格 |
| --- | --- |
| antd 组合 | `Card`（`bordered` 或 1px 描边）+ `Typography` + 可选 `Tag` + 可选 `Progress` 细条 |
| 尺寸 | 圆角 10；内边距 20（窄屏 16）；最小高 104；指标 34/40 等宽；标签 12/18 次级色；脚注 12/18 三级色 |
| 变体 | `plain`（无描边，用于仪表盘一行四列）、`outlined`（详情次级事实）、`withDelta`（带计划/实际对比） |
| 数字格式 | 千分位不用于分钟（直接写 1240）；百分比保留整数；`—` 表示无数据，不写 0 |

状态矩阵：

| 状态 | 触发 | 视觉 | 交互与提示 | 无障碍 |
| --- | --- | --- | --- | --- |
| default | 有数据 | 纸底或白底 + 1px 描边；数字墨色 | 整卡不可点（除非传 `onClick` 才加 hover） | 数字与标签同在一个 `role="group"`，`aria-label="已完成 5 项"` |
| hover | 传了 `onClick` 且指针进入 | 描边变 `colorPrimaryBorder`，底不变 | 指针 `cursor: pointer`；无位移 | 可点卡用 `<button>` 或加 `tabindex=0` + Enter/Space |
| focus | 可点卡 Tab 进入 | 3px 焦点环包住卡 | Enter/Space 触发跳转 | `aria-label` 包含动作，例如「查看已完成任务」 |
| disabled | 指标不可用（如无任务时完成率） | 数字显示 `—`；整卡 60% 不透明 | 不显示统计口径 Tooltip | `aria-disabled="true"` |
| loading | 统计请求中 | 数字位置 12px 高灰条，固定高度不跳动 | 不显示 0 占位 | `aria-busy="true"` |
| danger | 指标含负面影响（逾期、超载） | 数字与脚注用砖红/琥珀；左上角 2px 色条 | 脚注写「2 项已逾期」，不只变红 | `aria-label` 含「逾期 2 项」 |

禁止：四张卡等权重占满首屏；卡内放折线图；用色块背景充当 KPI 卡；数字使用非等宽字体。

## 5. `StageProgress` 阶段进度

职责：按阶段展示「已完成 / 总数」与进度，用于目标详情与任务页顶部，让用户知道卡在哪一阶段。

| 项 | 规格 |
| --- | --- |
| antd 组合 | `Progress`（`showInfo=false`）+ `Flex` + `Typography` |
| 尺寸 | 每行高 36；阶段名 14/22 600，占 40%；进度条高 6、圆角 2；计数 12/18 等宽 |
| 排序 | 按 `stage.order` 升序；不按完成率排序，避免位置跳动 |
| 颜色 | 进行中阶段主色；已完成阶段石墨；当前阶段左侧 2px 主色条 |

状态矩阵：

| 状态 | 触发 | 视觉 | 交互与提示 | 无障碍 |
| --- | --- | --- | --- | --- |
| default | 有阶段 | 3–8 行列表；每行一条细进度 | 行不可点；阶段名可链接到该阶段任务筛选 | `role="list"`；每行 `aria-label="基础语法，4/6 完成"` |
| hover | 指针进入行 | 行底 `colorFillTertiary`；阶段名变主色 | 显示「查看该阶段任务」的箭头图标 | hover 不改变语义 |
| focus | 阶段名链接 Tab 进入 | 链接 3px 焦点环 | Enter 跳转 `tasks?stageId=` | 链接文本完整，不用「查看」单独作标签 |
| disabled | 无阶段 | 单行说明「还没有阶段」 | 不显示进度条 | 文本读屏可见 |
| loading | 任务未回 | 每行进度条位置灰条；阶段名保留 | 不显示 0/0 | `aria-busy="true"` |
| danger | 阶段内有逾期任务 | 该行右侧 `Tag`「2 逾期」（砖红描边） | Tooltip 列出最近逾期任务 | `aria-label` 包含逾期数 |

禁止：用大环形图表达单阶段；阶段行做高度动画导致列表跳动。

## 6. `Timeline` 时间线

职责：把变更历史与执行记录按时间倒序展示；宽屏可保留表格，窄屏（< 768px）替换表格，避免横向滚动。

| 项 | 规格 |
| --- | --- |
| antd 组合 | 自绘 1px 竖线 + 8px 圆点 + 内容块；数据条目复用 `Descriptions` 的键值排版 |
| 尺寸 | 左侧时间列 88（窄屏收到内容上方 12px）；圆点 8；竖线 1；条目间距 24 |
| 内容 | 时间（等宽，`YYYY-MM-DD HH:mm`）→ 对象与操作标签 → 字段变化（旧 → 新）→ 关联 ID（三级色、可复制） |
| 分组 | 按天分组，组头写「11 月 4 日 · 3 条」 |

状态矩阵：

| 状态 | 触发 | 视觉 | 交互与提示 | 无障碍 |
| --- | --- | --- | --- | --- |
| default | 有历史 | 竖线 + 圆点，最近一条圆点用主色 | 条目不可点；关联 ID 可选中复制 | `role="list"`；每组 `role="group"` + `aria-label` |
| hover | 指针进入条目 | 条目底色 `colorFillTertiary`，不位移 | 显示「复制关联 ID」图标按钮 | 图标按钮独立 `aria-label` |
| focus | 条目内链接/按钮 Tab | 3px 焦点环 | Enter 复制或跳转 | 焦点顺序与视觉顺序一致 |
| disabled | 审计不可写（只读） | 无水印式灰化；只显示只读说明一行 | 无编辑入口 | 说明文本 `id` 供区域 `aria-describedby` |
| loading | 历史上拉中 | 首屏 3 条骨架；已有条目保留 | 不遮挡 | `aria-busy="true"` |
| danger | 记录含拒绝 / 失败 | 圆点砖红空心，标签「已拒绝」 | 条目内说明失败原因 | `aria-label` 含「已拒绝」 |

禁止：用 `Timeline` 组件默认的大号圆点与蓝色虚线；把审计做成可删除列表。

## 7. `ConfirmApplyBar` 确认应用条

职责：方案页唯一确认入口。延续现有实现，补齐「模拟 / 正式」语义与状态。

| 项 | 规格 |
| --- | --- |
| antd 组合 | `Flex` + `Tag` + `Button danger`（拒绝）+ `Button type="primary"`（确认）+ `Alert`（说明） |
| 尺寸 | 条高自适应；上内边距 16；按钮高 40（`controlHeightLG`）；按钮间距 12；窄屏按钮各占一行 |
| 文案 | mock：「确认并应用（原型模拟）」；api：「确认并应用（真实接口）」。拒绝按钮固定「拒绝方案」 |
| 说明区 | mock：warning Alert「原型模拟成功；真实确认应用仍为 BLOCK；未请求后端」；api：info Alert「已写入并读回，下方视图读取同一份已确认任务」 |
| 禁用原因 | 必须显示一行次级文字说明为什么不能点（未重算 / 结构错误 / 无有效变更） |

状态矩阵：

| 状态 | 触发 | 视觉 | 交互与提示 | 无障碍 |
| --- | --- | --- | --- | --- |
| default | 可确认 | 主按钮实心主色 + 白字；拒绝为 danger 描边 | 点击后进入 loading 态 | 说明区 `aria-describedby` 绑定到确认按钮 |
| hover | 指针进入 | 主按钮 hover 色 T02；拒绝描边加深 | 按钮文字不变 | 焦点环不受 hover 影响 |
| focus | Tab 到按钮 | 3px 焦点环 + 1px 主色描边 | Enter/Space 触发 | 禁用按钮仍可聚焦并读出原因 |
| disabled | 未重算 / 结构错误 / 无有效变更 | 主按钮禁用；原因行显示；拒绝按钮保持可用 | 不弹 `message` 解释禁用原因，原因常驻可见 | `aria-disabled="true"`；`aria-describedby` 指向原因文本 |
| loading | 点击确认或拒绝后 | 主按钮 `loading`；另一按钮同步禁用；条内出现 2px 顶部进度条 | 不可重复提交；文案保留 | `aria-busy="true"`；结果用 `role="status"` 播报 |
| danger | 确认失败 / 409 / 结构冲突 | 条上方 error Alert，含失败码与「重新读取」按钮 | 差异保留；不自动重试；不跳页 | `role="alert"`；焦点移到 Alert 标题 |

禁止：把确认按钮做成大面积渐变；在 mock 模式出现「HTTP 200」或「已同步」；确认成功后自动跳页（应先展示读回结果与下一步按钮组）。

## 8. `EmptyState` 空态插画位

职责：统一的空态结构。插画为 32px 细线几何图形（系统内置 SVG），不引入图片、不用 emoji。

结构：

```
┌ 32px 细线方框 + 水平刻度线 ─┐
       还没有已确认的任务
 先在方案预览确认一份计划，任务才会出现在这里。
   [去方案预览]  [新建目标]
```

| 项 | 规格 |
| --- | --- |
| antd 组合 | `Flex` + `Typography` + `Button`；插画为内联 SVG，`aria-hidden` |
| 尺寸 | 上内边距 48、下 48；插画 32；标题 20/28 600；说明 14/22 次级色，最大宽 420；按钮间距 8 |
| 变体 | `no-data`（无任务/无记录）、`no-result`（筛选无结果，带「清除筛选」）、`error`（带「重试」）、`no-permission`（带「返回」） |
| 层级 | 标题一句 + 说明一句（最多两句）+ 最多两个按钮；不写第三段解释 |

状态矩阵：

| 状态 | 触发 | 视觉 | 交互与提示 | 无障碍 |
| --- | --- | --- | --- | --- |
| default | 无数据 | 插画三级色描边；标题墨色；说明次级色 | 主按钮一个 primary，次按钮 default | `role="status"`；标题 `role="heading"` `aria-level=2` |
| hover | 指针进入按钮 | 按钮按 antd 规则 | 不改变插画 | 无额外 |
| focus | Tab 到按钮 | 3px 焦点环 | Enter 触发 | 焦点环不被裁切 |
| disabled | 无可用动作（如无权限且不可返回） | 不渲染按钮区 | 只留说明 | 文本仍可达 |
| loading | 数据仍在加载 | 不显示空态（改用骨架），避免「空 → 有」闪跳 | — | `aria-busy` 由父容器提供 |
| danger | 空态因错误导致 | 插画与标题用砖红描边与文字；按钮为「重试」 | 错误原因写在说明句 | `role="alert"` 取代 `status` |

禁止：空态用大插画占满首屏；用「暂无数据」四个字作为唯一文案（必须写下一步）。

## 9. `FilterBar` 筛选条

职责：目标列表、任务列表的筛选容器。统一键盘顺序、清除逻辑与窄屏堆叠。

| 项 | 规格 |
| --- | --- |
| antd 组合 | `Flex wrap` + `Input` + `Select` + `Segmented` + `Button type="text"`（清除） |
| 尺寸 | 控件高 32；间距 8；搜索宽 240（窄屏 100%）；选择宽 160；底部距表格 16 |
| 行为 | 三个筛选之间为「与」关系；有关键字时显示「清除筛选」；筛选结果计数写在表格上方一行（`共 N 项`） |
| 输入 | 关键字 300ms 防抖，输入中不显示 loading 遮罩，避免闪烁 |

状态矩阵：

| 状态 | 触发 | 视觉 | 交互与提示 | 无障碍 |
| --- | --- | --- | --- | --- |
| default | 无筛选 | 控件默认边框；「清除筛选」不渲染 | 占位符说明筛选维度 | 每个控件有可见标签或 `aria-label` |
| hover | 指针进入 | 输入框边框 `colorPrimaryBorder` | 不改变值 | — |
| focus | Tab 进入 | `activeShadow` 3px 环（T95） | 输入框内光标可见 | 焦点顺序：搜索 → 分类 → 优先级 → 清除 → 表格 |
| disabled | 数据加载中 | 控件保留可操作（允许提前筛选），提交类按钮禁用 | 不显示「加载中」文字 | `aria-busy` 由表格提供，不重复 |
| loading | 筛选请求中 | 表格区顶部 2px 进度条；筛选条本身不变 | 输入不被锁死 | 结果区 `aria-busy="true"` |
| danger | 无匹配结果 | 筛选条保持；表格空态为 `no-result` 变体 + 清除按钮 | 不清空用户已输入关键字 | 空态 `role="status"` |

禁止：筛选条塞进卡片造成双层边框；每次按键都请求服务端；把「清除筛选」做成 primary。

## 10. `CommandPalette` 命令面板

职责：键盘优先的页面跳转与常用动作入口（`Ctrl/⌘ + K`）。只做导航与无风险的只读动作，不做确认、删除、清空数据。

| 项 | 规格 |
| --- | --- |
| antd 组合 | `Modal`（`footer=null`，`closable=false`）+ `Input`（前缀搜索图标）+ `List`；结果按分组显示 |
| 尺寸 | 宽 560（窄屏 100% - 32）；顶部距视口 96；列表最大高 60vh，可滚动；行高 44 |
| 命令范围 | 页面：目标列表、新建目标、当前目标概览/阶段任务/执行记录/方案预览/日历；动作：生成初始计划、生成调整建议、记录执行（均跳转，不直接写入） |
| 匹配 | 中文标签子串 + 拼音首字母不实现（避免引入库）；`↑/↓` 选择、`Enter` 执行、`Esc` 关闭 |
| 空结果 | 一行「没有匹配的命令」+ 提示可搜「目标 / 任务 / 方案」 |

状态矩阵：

| 状态 | 触发 | 视觉 | 交互与提示 | 无障碍 |
| --- | --- | --- | --- | --- |
| default | 打开 | 遮罩 32% 墨色；面板 elevated + 弹窗阴影；首行高亮 | 输入框自动聚焦 | `role="dialog"` `aria-modal="true"` `aria-label="命令面板"`；焦点困在面板内 |
| hover | 指针进入行 | 行底 `colorPrimaryBg`；箭头图标出现 | 单击即执行 | hover 与键盘高亮使用同一底色 |
| focus | ↑/↓ 移动 | 高亮行有 `aria-selected`；滚动到可视区 | Enter 执行；执行后关闭并聚焦目标页首元素 | 列表 `role="listbox"`，行 `role="option"` |
| disabled | 无目标时打开 | 仅显示全局命令；目标相关命令置灰并注明「先进入一个目标」 | 置灰行不参与键盘选择 | `aria-disabled="true"` |
| loading | 目标上下文尚未加载 | 目标分组显示 3 行骨架，全局命令可用 | 不阻塞输入 | `aria-busy="true"` |
| danger | 不适用 | — | 面板内不提供任何 danger 命令；破坏性动作只在其原页面做二次确认 | — |

禁止：在面板内放「清空演示数据」「确认应用」「删除」；用命令面板替代侧栏主导航（侧栏仍是主入口）。

## 11. 组件清点

| 序号 | 组件 | 对应现有实现 | 是否新增 | 状态矩阵完整 |
| --- | --- | --- | --- | --- |
| 1 | `ProposalDiffBlock` | `ProposalDiffView` | 升级 | 6/6 |
| 2 | `StatusFlowBar` | 无 | 新增 | 6/6 |
| 3 | `WeekLoadHeatmap` | 日历周负载表 | 新增 | 6/6 |
| 4 | `StatCard` | 摘要内联数字 | 新增 | 6/6 |
| 5 | `StageProgress` | 无 | 新增 | 6/6 |
| 6 | `Timeline` | 详情审计表（窄屏替代） | 新增 | 6/6 |
| 7 | `ConfirmApplyBar` | `ConfirmApplyBar` | 沿用并补态 | 6/6 |
| 8 | `EmptyState` | 各处零散空文案 | 新增 | 6/6 |
| 9 | `FilterBar` | 目标列表筛选区 | 提取 | 6/6 |
| 10 | `CommandPalette` | 无 | 新增 | 6/6（danger 不适用） |

## 12. 评审如何核对本稿

- [ ] 10 个组件均写明职责、antd 组合、尺寸与禁止事项。
- [ ] 每个组件都有 6 个状态（default / hover / focus / disabled / loading / danger），不适用项写明原因。
- [ ] 每个组件的读屏与键盘行为可验证（`aria-label`、roving tabindex、焦点归还）。
- [ ] 差异块、确认条、空态的关键文案与 Mock 约定一致，未出现「已同步 / HTTP 200」。
- [ ] 没有组件绕过 antd 重写按钮、表格、表单核心交互，也没有新增第三方依赖。
- [ ] 组件清单与 `05` §9 的白名单冲突说明一致。

## 13. 批次②落地（2026-11-07）

| 设计项 | 代码落点 | 说明 |
| --- | --- | --- |
| 状态标签 | `frontend/src/components/StatusTag.tsx` | 六态：待办 / 进行中 / 受阻 / 已完成 / 已逾期 / 即将到期；文字 + 底色成对，颜色不作为唯一信息 |
| 逾期 × 临期 | 同上 | 逾期 = 砖红实底 + 实线边框；临期 = 透明底 + 琥珀虚线边框；受阻 = 琥珀浅底 + 实线边框。三者在同列并排时可区分 |
| 优先级 | 同上 `PriorityTag` | 中性灰阶：高 = 墨色实底、中 = 描边、低 = 纯文字；不复用任何语义色 |
| 表格 | `frontend/src/components/DataTable.tsx` | 统一 `gr-table` 表头/行分割线与数字对齐，首屏行错峰 `gr-stagger` |
| 统计锚点 | `frontend/src/components/MetricAnchor.tsx` | 结论 → 指标名 → 数字 → 事实 → 进度条；danger 档只加左侧 2px 砖红条，不加阴影 |
| 空态 / 失败态 | `frontend/src/components/EmptyState.tsx` | `no-data` / `no-result` / `error` 三档；错误态 `role="alert"`、换砖红、不做淡入 |
| 时间脊柱 | `frontend/src/components/DetailSpine.tsx` | 从目标详情页抽出；阶段节点 + 任务行，逾期下沉、已完成收拢 |
| 骨架 | `DelayedSkeleton` 新增 `variant=table` | 行高 40px，与真实表格对齐；>300ms 才出现 |
| 拖拽落位 | `index.css` `.board__row--landed` | 180ms 淡入 + 4px 归位；`prefers-reduced-motion` 下关闭 |

所有颜色来自 `--gr-*` 变量；本批未新增依赖、未引入新阴影层级。
