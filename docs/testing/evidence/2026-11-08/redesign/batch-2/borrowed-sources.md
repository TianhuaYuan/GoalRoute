# batch-2 借鉴来源清单

范围：A–D 层次修复批次实际搬进仓库的代码。只列「已经在代码里跑」的，不列计划项。

| 文件 | 来源仓库 | 原路径 | 许可证 | 改动 |
| --- | --- | --- | --- | --- |
| `src/components/ui/card.tsx` | [shadcn-ui/ui](https://github.com/shadcn-ui/ui) | `apps/www/registry/new-york-v4/ui/card.tsx` | MIT | 颜色改为 `--gr-*` 语义变量；修正 CLI 生成的 `from "cn"` 导入 |
| `src/components/ui/table.tsx` | shadcn-ui/ui | `.../new-york-v4/ui/table.tsx` | MIT | 同上；行高由内容撑开，列表页另加 `h-11` |
| `src/components/ui/button.tsx` | shadcn-ui/ui | `.../new-york-v4/ui/button.tsx` | MIT | 主按钮跟随 `--primary`（浅色墨黑 / 暗色白底黑字） |
| `src/components/ui/input.tsx` | shadcn-ui/ui | `.../new-york-v4/ui/input.tsx` | MIT | 高度统一 32px（`h-8`）由调用方传入 |
| `src/components/ui/badge.tsx` | shadcn-ui/ui | `.../new-york-v4/ui/badge.tsx` | MIT | 逾期/临期用 `outline` 变体 + 语义色描边 |
| `src/components/ui/dialog.tsx` | shadcn-ui/ui | `.../new-york-v4/ui/dialog.tsx` | MIT | 进出 150ms，`scale .98 → 1`；遮罩 `rgb(0 0 0 / .5)` |
| `src/components/ui/command.tsx` | shadcn-ui/ui | `.../new-york-v4/ui/command.tsx` | MIT | 行高 40px；组标题 12px/600；选中态 `--hover`（#f4f4f5） |
| `src/components/ui/skeleton.tsx` | shadcn-ui/ui | `.../new-york-v4/ui/skeleton.tsx` | MIT | `bg-muted`；脉冲周期 1.4s |
| `src/components/ui/dropdown-menu.tsx` | shadcn-ui/ui | `.../new-york-v4/ui/dropdown-menu.tsx` | MIT | 未改动结构，仅跟随主题变量 |
| `src/components/ui/number-ticker.tsx` | [magicuicom/ui](https://github.com/magicuicom/ui) | `apps/www/registry/magicui/number-ticker.tsx` | MIT | 去掉写死的黑/白与字距；`prefers-reduced-motion` 直接渲染终值 |
| `src/components/ui/border-beam.tsx` | magicuicom/ui | `apps/www/registry/magicui/border-beam.tsx` | MIT | 颜色改为传入 `--gr-accent`；全站只允许一处，调用方带 `motion-reduce:hidden` |
| `motion`（原 framer-motion） | [motiondivision/motion](https://github.com/motiondivision/motion) | npm `motion/react` | MIT | 未复制源码，作为依赖使用：列表错峰入场、`useReducedMotion` |
| 对照截图 `donor-linear.png` / `donor-stripe.png` / `donor-vercel.png` | linear.app / stripe.com / vercel.com | 官网首页 | 仅作视觉对照，不进入产品代码 | 1440×900 实拍，无裁剪 |

## 未采纳（诚实记录）

- **shadcn official blocks（dashboard-01 / sidebar-07）**：本批未安装。A–D 只要求修层次，blocks 会整体换壳，放到 batch-3。
- **Aceternity UI（card-spotlight / spotlight）**：本批未使用。许可证未核实，若 batch-3 使用会在文件头注明「许可证未核实，按授权借鉴思路与代码」。
- **Magic UI shimmer-button / marquee / meteors**：未安装，留给 batch-3 的主 CTA 与逾期卡。

## 组件来源判据

本批所有视觉元素要么来自上面列出的库，要么是 shadcn 变量的组合；没有新写装饰性 CSS 类。
`index.css` 里保留的自写样式只剩三段：路线脊柱（业务图形，没有现成库）、
`.dash-*` 旧仪表盘块（B 之后被 shadcn Table 取代，待 batch-3 清理）、
以及与 antd 共存所需的补丁。
