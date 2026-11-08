# 验收脚本（CDP 驱动）

2026-11-08 视觉验收与 8 分钟讲稿彩排实际使用的三个脚本。都通过 Chrome DevTools Protocol 驱动 headless Chrome，不依赖 Playwright。

| 脚本 | 作用 | 产出（写入 `OUT_DIR`） | 是否改动数据 |
| --- | --- | --- | --- |
| `acceptance.mjs` | 逐页量测九页：最小字号、通栏段落、卡片阴影、嵌套卡片、Tab 焦点顺序 | `<page>-1440.png` × 9、`acceptance-measure.json` | 只读 |
| `rehearsal.mjs` | 按 `docs/demo/defense-8min-script.md` 走一遍演示：登录 → 看板拖拽 → 执行记录 → 日历 → 方案确认 → 统计 | `rehearsal-00`～`rehearsal-09` PNG、`rehearsal.json` | **写入**：会确认待审方案（示例数据 17 → 20 个任务） |
| `a11.mjs` | 只测 A11：统计页与目标详情页的 ≥19px 文本、指标区栅格宽度 | `dashboard-1440-a11.png`、`goal-detail-1440-a11.png`、`a11.json` | 只读 |

## 前置条件

1. **Node ≥ 22**（脚本用全局 `fetch` 与 `WebSocket`；本次运行环境为 v24.16.0）。
2. **Chrome ≥ 114**（`--headless=new`）。默认取 Windows 安装路径，其它平台用 `CHROME_PATH` 指定。
3. **应用跑在 8080**：`VITE_DATA_SOURCE=api` 构建 + `frontend-app`（nginx），后端与数据库 healthy。步骤见 [仓库 README §快速开始](../../../../../../../README.md)。
4. **演示账号与数据**：`.env` 设 `DEMO_DATA_ENABLED=true` 并 `--force-recreate backend`，再跑 `scripts/seed/seed_demo.py`，然后点页面上的「填充演示数据」。`rehearsal.mjs` 要求 3 个目标齐全、八周目标（标题含「八周」）挂一条 `PENDING_REVIEW` 方案；`a11.mjs` 同样按「八周」定位目标。
5. 运行前关掉其它自动化/浏览器会话，否则待审方案可能被别人提前确认。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `BASE_URL` | `http://127.0.0.1:8080` | 被测站点 |
| `CHROME_PATH` | `C:\Program Files\Google\Chrome\Application\chrome.exe` | Chrome 可执行文件 |
| `CDP_PORT` | 9340 / 9342 / 9354 | 调试端口，三个脚本互不冲突 |
| `OUT_DIR` | 脚本上一级目录（即 `acceptance/`） | 截图与 JSON 落点 |
| `PROFILE_DIR` | 系统临时目录下 `goalroute-cdp-*` | Chrome profile，退出后自动删除 |
| `DEMO_EMAIL` / `DEMO_PASSWORD` | `demo@goalroute.dev` / `DemoPass123!` | 演示账号 |

## 运行

```bash
cd docs/testing/evidence/2026-11-08/redesign/acceptance/scripts
node acceptance.mjs      # 九页量测
node a11.mjs             # A11 单点复测
node rehearsal.mjs       # 演示彩排（会写数据）
```

PowerShell 需要非默认端口时：

```powershell
$env:CDP_PORT = "9400"; node acceptance.mjs
```

## 注意

- 三个脚本都会覆盖同名 PNG；重跑前先确认不需要保留当前证据，或设 `OUT_DIR` 指到临时目录。
- `rehearsal.mjs` 会真实确认提案。跑完按 [上级 README §3](../README.md) 的「数据还原」重置回 3 目标 / 17 任务 / 1 条待审方案。
- 脚本按页面文案与选择器定位元素，界面文案改动后需要同步；`a11.mjs` 依赖目标标题包含「八周」。
