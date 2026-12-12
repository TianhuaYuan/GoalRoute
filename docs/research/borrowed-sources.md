# 开源复用台账（borrowed-sources）

这份台账是可增补的唯一入口：论文「开源复用」一节直接引用本文件。

## 维护规则

1. 每搬入一个现成组件/动效，**先**在源文件头写清「来源仓库 / 原路径 / 许可证 / 改动」，**再**在本表追加一行。
2. 只登记已经在代码里跑的文件；计划项写在「未采纳 / 待核」区。
3. 许可证分三档：`MIT`（可复制，保留声明）、`未核实`（不得声称可复用，须注明来源与待核状态）、`仅对照`（不进入产品代码）。
4. 每行必须能落到「用了哪个仓库、什么许可证、抄了哪个文件」，禁止只写「参考大厂」。
5. 批次列用于回溯：`batch-1/2` 为层次修复，`batch-3` 为外壳与动效重做。

## 已落地

| 文件 | 来源仓库 | 原路径 | 许可证 | 改动 | 批次 |
| --- | --- | --- | --- | --- | --- |
| `frontend/src/components/ui/card.tsx` | [shadcn-ui/ui](https://github.com/shadcn-ui/ui) | `apps/www/registry/new-york-v4/ui/card.tsx` | MIT | 颜色改为 `--gr-*` 语义变量；修正生成代码里的 `from "cn"` 导入 | batch-2 |
| `frontend/src/components/ui/table.tsx` | shadcn-ui/ui | 同上 `ui/table.tsx` | MIT | 行高由内容撑开；任务列表另加 `h-11` | batch-2 |
| `frontend/src/components/ui/button.tsx` | shadcn-ui/ui | 同上 `ui/button.tsx` | MIT | 主按钮跟随 `--primary`；新增 `sm` 尺寸 | batch-2 |
| `frontend/src/components/ui/input.tsx` | shadcn-ui/ui | 同上 `ui/input.tsx` | MIT | 高度统一 32px（`h-8`） | batch-2 |
| `frontend/src/components/ui/badge.tsx` | shadcn-ui/ui | 同上 `ui/badge.tsx` | MIT | 逾期/临期用 `outline` + 语义色描边 | batch-2 |
| `frontend/src/components/ui/dialog.tsx` | shadcn-ui/ui | 同上 `ui/dialog.tsx` | MIT | 进出 150/100ms；遮罩 `rgb(0 0 0 / .5)`；保留 `onCloseAutoFocus` 透传 | batch-3 |
| `frontend/src/components/ui/command.tsx` | shadcn-ui/ui | 同上 `ui/command.tsx` | MIT | 行高 40px；选中态 `--hover`；页脚提示接入 G 连按 | batch-3 |
| `frontend/src/components/ui/skeleton.tsx` | shadcn-ui/ui | 同上 `ui/skeleton.tsx` | MIT | `animate-pulse` → `.gr-skeleton`（1.4s shimmer，reduced-motion 降级） | batch-3 |
| `frontend/src/components/ui/dropdown-menu.tsx` | shadcn-ui/ui | 同上 `ui/dropdown-menu.tsx` | MIT | 结构未改，仅跟随主题变量 | batch-2 |
| `frontend/src/components/ui/breadcrumb.tsx` | shadcn-ui/ui | 同上 `ui/breadcrumb.tsx` | MIT | 顶栏面包屑按本项目路由生成 | batch-3 |
| `frontend/src/components/ui/sheet.tsx` | shadcn-ui/ui | 同上 `ui/sheet.tsx` | MIT | 移动端侧栏；开 150 / 关 100ms | batch-3 |
| `frontend/src/components/ui/tooltip.tsx` | shadcn-ui/ui | 同上 `ui/tooltip.tsx` | MIT | 折叠态导航的悬浮标签 | batch-3 |
| `frontend/src/components/ui/alert.tsx` | shadcn-ui/ui | 同上 `ui/alert.tsx` | MIT | 新增 `tone`/`description`/`action`，替代 antd Alert | batch-3 |
| `frontend/src/components/ui/select.tsx` | shadcn-ui/ui | 同上 `ui/select.tsx` | MIT | Radix Select 封装，`ariaLabel` 透传；替代 antd Select | batch-3 |
| `frontend/src/components/ui/textarea.tsx` | shadcn-ui/ui | 同上 `ui/textarea.tsx` | MIT | 替代 antd TextArea | batch-3 |
| `frontend/src/components/ui/label.tsx` | shadcn-ui/ui | 同上 `ui/label.tsx` | MIT | 替代 antd Form label | batch-3 |
| `frontend/src/components/AppShell.tsx` | [satnaing/shadcn-admin](https://github.com/satnaing/shadcn-admin) | `src/components/layout/app-sidebar.tsx`、`header.tsx`、`command-menu.tsx` | MIT（Copyright Sat Naing 2024） | 合并为单文件；导航换成 GoalRoute 目标/视图；折叠用宽度过渡；暗色侧栏与画布同色；新增 G→B/D/T/P | batch-3 |
| `frontend/src/components/DataTable.tsx` | satnaing/shadcn-admin | `src/components/data-table/data-table.tsx` | MIT（Copyright Sat Naing 2024） | 改为受控列 API + 原生 table；行错峰与 emptyText | batch-3 |
| `frontend/src/components/ui/number-ticker.tsx` | [magicuicom/ui](https://github.com/magicuicomponents/magicui) | `apps/www/registry/magicui/number-ticker.tsx` | MIT | 去掉写死黑白；只进屏一次；reduced-motion 直接渲染终值 | batch-2 |
| `frontend/src/components/ui/border-beam.tsx` | magicuicom/ui | `apps/www/registry/magicui/border-beam.tsx` | MIT | 颜色改 `--gr-accent`；全站唯一；`motion-reduce:hidden` | batch-2 |
| `frontend/src/components/ui/animated-beam.tsx` | magicuicom/ui | `apps/www/registry/magicui/animated-beam.tsx` | MIT | 只画当前路段（`fromRef`/`toRef` 为相邻站点） | batch-3 |
| `frontend/src/components/ui/shimmer-button.tsx` | magicuicom/ui | `apps/www/registry/magicui/shimmer-button.tsx` | MIT | 扫光只跑一次；暗色改用深色扫光 | batch-3 |
| `frontend/src/components/ui/card-spotlight.tsx` | [Aceternity UI](https://ui.aceternity.com) | 公开示例 `Card Spotlight`（无官方公开仓库） | **未核实**（用户授权「可借鉴思路和代码」） | 增加 `disabled`/`contentClassName`；仅逾期卡启用，静态不可见；非逐行复制 | batch-3 |
| `motion`（原 framer-motion） | [motiondivision/motion](https://github.com/motiondivision/motion) | npm `motion/react` | MIT | 依赖使用：分段滑块、`layout`、`AnimatePresence`、`useReducedMotion` | batch-2 |
| `sonner` | [emilkowalski/sonner](https://github.com/emilkowalski/sonner) | npm `sonner` | MIT | 写操作成功/失败 Toast | batch-3 |
| `radix-ui`（Dialog/Select/Sheet/Tooltip/Dropdown） | [radix-ui/primitives](https://github.com/radix-ui/primitives) | npm | MIT | 作为 shadcn 底座，不直接改源码 | batch-2/3 |

## 未采纳 / 待核

| 条目 | 状态 | 原因 |
| --- | --- | --- |
| shadcn official blocks（dashboard-01 / sidebar-07） | 未安装 | 会整体换壳；外壳改为直接搬 shadcn-admin（同栈、MIT） |
| tweakcn 主题 preset | 未落地 | A–D 已固化 `--gr-*` 灰度与对比度；换 preset 会破坏既有层级，本批优先保对齐与三态 |
| Aceternity 其余组件（Spotlight / Meteors） | 未采纳 | 许可证未核实；`docs/design/12-visual-and-motion-references.md` 将 Aceternity 记为反例 |
| Magic UI marquee / meteors | 未采纳 | 与「不过度装饰」红线冲突；逾期卡改用 CardSpotlight 且静态不可见 |
| antd 组件与补丁 CSS | 已清除 | 依赖已 `npm uninstall antd`；`src` 仅剩注释提及，无 import、无 `.ant-*` 选择器 |

## 复核记录

- 2026-11-08：batch-3 收尾，新增 AppShell/DataTable/Command/Sheet/Alert/Select/Textarea/Label/Dialog/Skeleton/AnimatedBeam/ShimmerButton/CardSpotlight 共 13 条；antd 归零。
- Aceternity CardSpotlight 的许可证在论文引用前必须复核；若无法确认，论文中只写「按公开示例重写交互思路」，不写「复制源码」。
