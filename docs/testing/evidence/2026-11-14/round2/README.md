# 2026-11-14 第二轮视觉验收

- 视口：1440×900（CDP `Emulation.setDeviceMetricsOverride`，light 主题）
- 数据：`VITE_DATA_SOURCE=api`，dev server（5173）代理到本机 8000 后端，演示账号 `demo@goalroute.dev`
- 采集：同目录 `capture.mjs`，同一脚本分别以 `TAG=before` / `TAG=final3` 运行
- 页面：`/dashboard`、`/goals`、`/goals/{八周 Python}/board`、`/goals/{八周 Python}/tasks`

## 四张对照图

| 页面 | 改造前 | 改造后 |
| --- | --- | --- |
| 统计 | `dashboard-before.png` | `dashboard-final3.png` |
| 目标列表 | `goals-before.png` | `goals-final3.png` |
| 任务看板 | `board-before.png` | `board-final3.png` |
| 阶段任务 | `tasks-before.png` | `tasks-final3.png` |

量测原始值见 `measure-before.json` 与 `measure-final3.json`。

## 验收线对照

1. **UI 无解释性文案**：`PageContainer` 移除 `summary` 入口，13 处页面级设计批注全部删除；看板/任务/日历/执行/方案/会话 6 处「…与接口约定」折叠区删除；统计页口径脚注删除。量测里每页 `summary` 均为 `null`。
2. **看板卡片形态**：量测 `board.colStyle` = 背景 `rgb(245,245,245)` / 1px 描边 / 10px 圆角；`board.surfaceStyle` = `rgb(255,255,255)` / 1px 描边 / 6px 圆角，悬停由 motion 上移 1px + 描边提亮；8 张卡片标题 `truncated` 全部为 `false`。
3. **底部空白 ≤150px**（1440×900，内容最低可见元素到视口底）：统计 0（页面滚动，内容高 1412）、目标 28、看板 20、任务 125。
4. **字号与数字**：未新增字号档位，仍为 28/20/16/14/13/12；金额、日期、计数继续用 `tabular-nums`。

## 复现

```powershell
cd frontend
$env:VITE_DATA_SOURCE="api"; $env:VITE_API_PROXY_TARGET="http://127.0.0.1:8000"
npm run dev -- --port 5173 --strictPort

cd ..\docs\testing\evidence\2026-11-14\round2
$env:TAG="final3"; node capture.mjs
```
