# PR-B1 · 任务表 6 列自适应

## 问题

PR-A 把任务表最小宽写死成 976，并把「完成条件」定宽 436。实测结果与「减列就够了」的假设相反：

| 视口 | 表格宽 | 容器宽 | 溢出 |
|---|---|---|---|
| 1024 | 976 | 718 | 258（比十列的 256 还多 2） |
| 1180 | — | — | 102 |
| 1279 | — | — | 3 |

原因是省下来的列宽被「完成条件 436」吃回去了。

## 改动

1. `frontend/src/pages/TasksPage.tsx`：删掉 `width: 436`，改为 `minWidth: 172`；「完成条件」成为唯一自适应列，吃掉其余列的剩量，上限不设。
2. `frontend/src/components/DataTable.tsx`：新增列级 `minWidth`，并把表格 `min-width` 由写死的 `scroll.x` 改为按**当前可见列**实时计算：

   ```
   minTableWidth = (勾选列 32) + Σ(width ?? minWidth ?? 0)
   ```

   这样列显隐变化时最小宽跟着变：6 列 712、9 列 954，自适应列不会被压成 0。
3. `scroll={{ x: 976 }}` → 移除（最小宽由上面的公式按列算，单一事实来源）。

「完成条件」单元格本身已是 `line-clamp-2` + `title`（[TasksPage.tsx](../../../../frontend/src/pages/TasksPage.tsx) 的 `CriteriaCell`），超过两行截断，悬浮/`title` 看全文。

## 验收数字（headless Chrome + CDP，1440×900，真实 API 数据）

6 列（默认：阶段 / 预计分钟 / 提醒 收起）：

| 视口 | 表格宽 | 容器 clientWidth | 溢出 | 完成条件实宽 | 表格容器横滚 | 页面溢出 | 完成条件被截断行数 |
|---|---|---|---|---|---|---|---|
| 1024 | 718 | 718 | **0** | **178** | 否 | 0 | 0 / 8 |
| 1180 | 874 | 874 | **0** | 334 | 否 | 0 | 0 / 8 |
| 1279 | 973 | 973 | **0** | 433 | 否 | 0 | 0 / 8 |
| 1440 | 1118 | 1118 | **0** | 578 | 否 | 0 | 0 / 8 |

9 列（再打开 阶段 / 预计分钟 / 提醒）：

| 视口 | 表格宽 | 容器 clientWidth | 溢出 | 完成条件实宽 | 表格容器横滚 | 页面溢出 |
|---|---|---|---|---|---|---|
| 1024 | 954 | 718 | 236 | 172 | **是（只在表格容器内）** | **0** |
| 1279 | 973 | 973 | 0 | 191 | 否 | 0 |
| 1440 | 1118 | 1118 | 0 | 336 | 否 | 0 |

- 1024 零横滚：达成（6 列默认态，132→0）。
- 1279 的 3px 收掉：达成（973 对 973，无 1px 横滚条）。
- 展开 9 列时表格宽 954 > 容器 718，横向滚动只发生在表格容器内，`documentElement.scrollWidth` 仍等于 1024，页面不溢出；完成条件保持 172 宽，未被压成 0。
- 8 行示例数据在 172–178 宽下**没有一行**被两行截断（`criteriaClampedCount = 0/8`），因此不需要退化成卡片形态，也没有触发「1024 改卡片」的备选方案。
- `<768` 卡片态与 768–1023 的现有形态未改动（本轮只动表格列宽与表格最小宽）。

## 复现

```
cd frontend
$env:VITE_DATA_SOURCE="api"; npm run build
cd ../docs/testing/evidence/2026-11-15/pr-b1
node measure-table.mjs      # 产出 table-widths.json 与三张截图
```

截图：`tasks-6col-1024.png`、`tasks-6col-1440.png`、`tasks-9col-1024.png`（headless 启动时带 `--hide-scrollbars`，横滚是否存在以 `table-widths.json` 的 `containerHasHScroll` 为准，不看截图）。

## 双绿

- `npm test`：26 files / 163 tests passed
- `$env:VITE_DATA_SOURCE="api"; npm run build`：通过（含 `tsc`）
