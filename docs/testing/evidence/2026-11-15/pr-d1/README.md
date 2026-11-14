# PR-D1 取证：按钮焦点环、按下态、表单 aria-invalid

- 采集时间：2026-11-15 02:07（Asia/Shanghai）
- 采集对象：`http://127.0.0.1:8080`（api 数据源构建产物，`VITE_DATA_SOURCE=api npm run build` 后由 nginx 提供）
- 采集方式：原生 WebSocket CDP + headless Chrome，1440×900、`--force-device-scale-factor=1`；脚本 `measure-focus.mjs`，原始数据 `focus-probe.json`
- 键盘 modality：先发一次 `Tab`（`Input.dispatchKeyEvent`），再 `el.focus()`，实测 `matches(':focus-visible') === true`，与真实键盘 Tab 一致

## 0. 口径说明：变体数量

`button.tsx` 现有 **5 个 variant**（`default / destructive / outline / secondary / ghost`）与 **6 个 size**。
PR-C 已删除零引用的 `link` variant 与 `lg / icon` size，因此任务书里的「8 个变体」在当前代码里是 5 个 variant + 2 个有代表性的 size 组合（`icon-sm`、`sm`），下表的 8 个取证面覆盖了全部 variant 与两个特殊形态（Radix 触发器、分段控件）。

## 1. 焦点环实现

- 基础类：`outline-none`，获得焦点时叠加 `focus-visible:outline-2! focus-visible:outline-solid! focus-visible:outline-offset-2! focus-visible:outline-[var(--gr-focus-outline)]! focus-visible:shadow-[0_0_0_2px_var(--gr-focus-gap)]!`
- 两层结构：**2px 外环**（`--gr-focus-outline` = `--accent-strong`，浅 `#1f5fd8` / 深 `#5b9dff`）+ **2px 分隔带**（`--gr-focus-gap` = 画布色）
- 只用 `focus-visible`，代码里没有任何裸 `focus:`（单测断言）
- `!` 后缀是必需的：`index.css` 里全局 `:focus-visible` 是无 layer 规则，会盖过普通 utilities；且 Tailwind v4 的 `outline-2` 只写宽度不写 style，缺 `outline-solid!` 时 computed 是 `outline-style: none`（环不可见，这是首轮实测踩到的坑）
- 全局规则同步排除按钮：`:focus-visible:not([data-slot="button"])`，避免 1px 全局环叠在 2px 环上

为什么必须是两层：深色 `default` 按钮底色就是 `#5b9dff`，与焦点环同色，**没有任何单色能同时对该按钮底色和画布都 ≥3:1**。所以外环负责与页面拉开（≥5.4），分隔带负责与实心按钮底色拉开（≥4.7），两层合起来在任何底色下都分得开。

## 2. 焦点环实测（双主题 × 8 个面）

`ringVsPage` = 外环 vs 页面画布；`ringVsOwn` = 外环 vs 按钮自身底色；`gapVsOwn` = 分隔带 vs 按钮自身底色。判定口径：**外环与页面 ≥3:1，且（外环 vs 按钮底色）或（分隔带 vs 按钮底色）至少一层 ≥3:1**，这样焦点指示整体在任何底色上都可辨。

### 浅色

| 面 | 元素 | outline | 环色 | ringVsPage | ringVsOwn | gapVsOwn |
|---|---|---|---|---|---|---|
| default | 目标 · 新建目标 | 2px solid / offset 2px | `#1f5fd8` | 5.46 | 3.15 | 17.18 |
| ghost | 统计 · 重新读取 | 2px solid / offset 2px | `#1f5fd8` | 5.46 | 5.46 | 1.00 |
| outline | 统计 · 打开目标详情（`asChild` `<a>`） | 2px solid / offset 2px | `#1f5fd8` | 5.46 | 5.46 | 1.00 |
| secondary | 目标 · 全部 | 2px solid / offset 2px | `#1f5fd8` | 5.46 | 5.22 | 1.04 |
| ghost | 目标 · 进行中 | 2px solid / offset 2px | `#1f5fd8` | 5.46 | 5.46 | 1.00 |
| icon-sm（outline） | 任务 · 选择显示列 | 2px solid / offset 2px | `#1f5fd8` | 5.46 | 5.46 | 1.00 |
| destructive | 对话框 · 清空 | 2px solid / offset 2px | `#1f5fd8` | 5.46 | 1.19 | 4.57 |
| segmented（role=tab） | 任务 · 列表 | 1px solid / offset 0 + 2px shadow | `#171717` | 17.18 | 17.93 | 17.93 |

### 深色

| 面 | 元素 | outline | 环色 | ringVsPage | ringVsOwn | gapVsOwn |
|---|---|---|---|---|---|---|
| default | 目标 · 新建目标 | 2px solid / offset 2px | `#5b9dff` | 7.15 | 1.00 | 7.15 |
| ghost | 统计 · 重新读取 | 2px solid / offset 2px | `#5b9dff` | 7.15 | 7.15 | 1.00 |
| outline | 统计 · 打开目标详情（`asChild` `<a>`） | 2px solid / offset 2px | `#5b9dff` | 7.15 | 5.30 | 1.35 |
| secondary | 目标 · 全部 | 2px solid / offset 2px | `#5b9dff` | 7.15 | 5.51 | 1.30 |
| ghost | 目标 · 进行中 | 2px solid / offset 2px | `#5b9dff` | 7.15 | 7.15 | 1.00 |
| icon-sm（outline） | 任务 · 选择显示列 | 2px solid / offset 2px | `#5b9dff` | 7.15 | 5.30 | 1.35 |
| destructive | 对话框 · 清空 | 2px solid / offset 2px | `#f2f4f7` | 17.66 | 7.11 | 2.48 |
| segmented（role=tab） | 任务 · 列表 | 1px solid / offset 0 + 2px shadow | `#5b9dff` | 7.15 | 5.99 | 5.99 |

**唯一改口径的一处**：深色 `destructive` 底色是 `bg-destructive/60` 压在近黑画布上（合成后 `#94462e`），蓝色外环对它只有 **2.88:1**、画布色分隔带 **2.48:1**，两层都不达标。因此该变体在深色下改用前景色外环（`dark:focus-visible:outline-[var(--gr-ink)]!`，对按钮 7.11、对页面 17.66），单测 `destructive 深色底上改用前景色外环` 守着。

其余每个面都至少一层 ≥3:1。`default` 深色外环 vs 自身 1.00 是同色，由 7.15 的分隔带承担；浅色 `destructive` 外环 vs 自身 1.19，由 4.57 的分隔带承担。

## 3. 截图

| 文件 | 内容 |
|---|---|
| `focus-default-light.png` | 浅色，Tab 到「新建目标」，2px 深蓝环 + 白分隔带 |
| `focus-default-dark.png` | 深色，同上，蓝色环 + 画布色分隔带 |
| `focus-outline-dark.png` | 深色，`asChild` 的链接按钮（outline，半透明底） |
| `focus-destructive-dark.png` | 深色对话框，「清空」用浅色外环，与红底明确分开 |
| `mouse-click-no-ring-light.png` | 鼠标点击「重新读取」后（无环） |

## 4. 按下态

基类统一 `active:translate-y-px`（1px 下沉，不改变布局，`translate` 属性独立于 `transform`，不影响键盘可用性），每个 variant 再叠一层明度变化。

实测方法：鼠标按下 → 读样式与 `getBoundingClientRect().top` → 移开指针再释放（不触发点击）。`restLum / pressedLum` 是按钮底色合成到页面后的相对亮度，`CR` 是按下前后底色的对比度。

| variant | active 类 | 浅色 rest→press（ΔLum / CR） | 深色 rest→press（ΔLum / CR） | 位移 |
|---|---|---|---|---|
| default | `active:bg-primary/80` | 0.009→0.058（+0.049 / 1.83） | 0.336→0.214（−0.122 / 1.46） | 1px |
| destructive | `active:bg-destructive/80` | 0.170→0.203（+0.033 / 1.15） | 0.084→0.145（+0.061 / 1.46） | 1px |
| outline | `active:bg-accent/70` | 0.956→0.930（−0.026 / 1.03） | 0.023→0.046（+0.023 / 1.32） | 1px |
| secondary | `active:bg-secondary/70` | 0.913→0.930（+0.017 / 1.02） | 0.020→0.013（−0.007 / 1.11） | 1px |
| ghost | `active:bg-accent/80` | 0.956→0.922（−0.034 / 1.03） | 0.004→0.018（+0.014 / 1.26） | 1px |

- 所有按钮按下时 `translate: 0px 1px`、`rect.top` 实增 1px（`focus-probe.json → active.pressedShiftY = 1`），底色同时变化，两者叠加构成明确反馈。
- `ghost` / `outline` 按下时不是变暗而是浮出 `--accent` 底，符合「按下=被压下去并显出底」的语义；`default` 浅色按下变浅（`/80` 叠在浅画布上），深色按下变深。
- 未测到的两处：`icon-sm`（「选择显示列」）按下瞬间 Radix DropdownMenu 打开并把焦点移入菜单，探针节点被替换，`matches(':active')` 为 false；它的 active 实现与 `outline` variant 同源（同一组类），由单测覆盖。`segmented` 是 `role="tab"` 的分段控件、不属于 Button，选中态由 `aria-selected` + 滑块表达。

## 5. 鼠标点击不出环（focus-visible 生效证明）

两主题均为：点击「重新读取」后 `document.activeElement` 是该按钮，`matches(':focus-visible') === false`，`outline-style: none`、`box-shadow: none`（`focus-probe.json → clickProof`）。`outline-width` 残留 3px 是 transition 结束前的宽度残值，style 为 none 即不可见；截图 `mouse-click-no-ring-light.png` 佐证。

## 6. aria-invalid 与 aria-describedby 覆盖

`Input` / `Textarea` 基础类都加了 `aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40`；`Select` 新增 `invalid` / `describedBy` / `id` 三个 props 透传到 Trigger（Radix Trigger 本身是 button，属性落到真实可聚焦元素上）。

| 页面 | 字段 | aria-invalid | 错误文案 id（role=alert） | aria-describedby |
|---|---|---|---|---|
| 目标新建 | 标题 | 有 | `goal-title-error` | 有 |
| 目标新建 | 分类 | 有 | `goal-category-error` | 有 |
| 目标新建 | 目标期限 | 有 | `goal-due-error` | 有 |
| 目标新建 | 每周可投入 | 有 | `goal-weekly-error` | 有 |
| 目标新建 | 完成标准 | 有 | `goal-criteria-error` | 有 |
| 任务编辑 | 完成标准 | 有 | `task-criteria-error` | 有 |
| 记一笔 | 任务（Select） | 有（Trigger） | `execution-task-error` | 有（Trigger） |
| 记一笔 | 完成内容/受阻原因 | 有 | `execution-note-error` | 有 |
| 记一笔 | 实际分钟 | 有 | `execution-minutes-error` | 有 |
| 方案确认 | 方案结构错误（Alert） | — | `planning-structure-error` | — |
| 方案确认 | 方案摘要 / 任务标题 / 完成标准 / 命令理由 | 有 | `planning-structure-error` | 有 |
| 方案确认 | 期限 / 预计分钟 / 优先级 | —（Select 无值可空） | `planning-structure-error` | 有 |
| 模型配置 | 接口地址 / 模型名 / API 密钥 / 超时 | 有（原有） | `model-*-error` | 有 |

目标新建从「一条汇总 error」改成 `fieldErrors` 一次性收集全部字段错误；任务编辑把原来的 toast 改成字段内错误；记一笔同样改为 `fieldErrors` 并删掉末尾的汇总错误块。模型配置删除了一处重复的 API 密钥错误行（重复导致 `getMultipleElementsFoundError`）。

## 7. 测试与构建

- `npm test`：**27 文件 / 167 用例全绿**（基线 163 → 166 → 167）。新增：
  - `frontend/src/components/ui/button.test.tsx`：焦点环类名与「无裸 `focus:`」、5 个 variant 的 `active:translate-y-px` + `active:bg-`、深色 destructive 前景色外环
  - `frontend/src/pages/ExecutionPage.test.tsx`：空表单提交后 3 个字段 `aria-invalid` 且 `aria-describedby` 指向的错误文案确实存在
- `$env:VITE_DATA_SOURCE="api"; npm run build`：13.11s 通过（用于本次取证刷新 `dist`）

## 8. 改动文件

```
frontend/src/components/ui/button.tsx       焦点环 + 5 个 active 态 + 深色 destructive 环色
frontend/src/components/ui/button.test.tsx  新增
frontend/src/index.css                      焦点 token、全局规则排除按钮
frontend/src/components/ui/textarea.tsx     aria-invalid 样式
frontend/src/components/ui/select.tsx       invalid / describedBy / id 透传
frontend/src/pages/GoalNewPage.tsx          字段级 errors + aria 关联
frontend/src/components/ExecutionLogForm.tsx 同上
frontend/src/pages/TasksPage.tsx            任务编辑完成标准错误内联 + aria
frontend/src/pages/PlanningPage.tsx         方案确认字段 aria + 结构错误 id
frontend/src/pages/ModelSettingsPage.tsx    aria-describedby + 去重复错误行
frontend/src/pages/ExecutionPage.test.tsx   新增 aria 断言
```

## 9. 明确未做 / 已知限制

- `segmented.tsx` 仍走全局 1px `:focus-visible` 环（浅 17.18 / 深 7.15，均 ≥3:1），没有并入按钮的 2px 双层方案，避免在分段滑块的紧凑高度上多做一层视觉噪声。如需统一，请在 PR-D2 一起定。
- 登录页的账号/密码字段没有接 `aria-invalid`：它属于未登录态的表单，本次范围只覆盖登录后的四个页面。若需要，另开一条。
- `icon-sm` 的按下态未能在浏览器里稳定取证（Radix 菜单抢焦点），见第 4 节说明。
