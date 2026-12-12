# GoalRoute 前端（`frontend/`）

基于 React 19 · TypeScript · Vite 7 · Tailwind CSS 4 · Radix UI（shadcn 组件层）· `motion` · FullCalendar 7 · ECharts 6 · Vitest。

> Agent 开发约束见 [`AGENTS.md`](AGENTS.md)；视觉定位与反模式见 [`PRODUCT.md`](../PRODUCT.md)；实时测试统计通过根目录 `python3 scripts/repo_facts.py` 查看。

## 双数据源模式（`VITE_DATA_SOURCE`）

- **`api`（默认联调与答辩模式）**：连接真实 FastAPI + PostgreSQL 后端，首页为对话工作区（`/assistant`），所有业务写入均经确认卡片或方案审阅页触发后端校验与原子落库。
- **`mock`（显式离线兜底模式）**：浏览器内存模拟数据，仅用于离线界面展示，刷新即回到初始种子，不作为正式业务证据。

## 已落地页面与能力（`src/pages/`）

- **对话与助手主入口**：通用助手工作区（`AssistantHomePage`）、目标内对话与历史记录（`AgentSessionsPage`）、草稿恢复与确认卡片
- **今日与目标管理**：今日视图（`TodayPage`）、目标列表（`GoalsPage`）、新建目标（`GoalNewPage`）、目标概览与字段编辑（`GoalDetailPage`）
- **多视图执行跟踪**：任务列表（`TasksPage`）、看板视图（`BoardPage`）、执行记录与 24h 内更正（`ExecutionPage`）、日历投影（`CalendarPage`，FullCalendar 7）、进度统计（`DashboardPage`，ECharts 6）
- **方案审阅与系统配置**：方案预览与差异确认（`PlanningPage`）、方案历史（`ProposalHistoryPage`）、运行期模型配置（`ModelSettingsPage`）、会话登录（`LoginPage`）
- **体验基线**：深浅色主题（`--gr-*` 语义令牌）、桌面 `1440px` 与移动端 `390px` 抽屉/底栏适配、键盘焦点与无障碍测试

## 常用命令

```bash
# 推荐在仓库根目录通过 Docker 统一运行
make test-fe        # 容器内运行全量 Vitest
make build-fe       # 容器内执行 tsc -b && vite build (VITE_DATA_SOURCE=api)

# 本机前端目录内直接运行（需已执行 npm ci）
npm run dev         # 开发服务器 http://127.0.0.1:5173
npm test            # vitest run
npm run build:api   # 构建真实后端静态包到 dist/（供 frontend-app 容器挂载）
```

> 为避免覆盖联调构建，更新 Docker `frontend-app` 静态包时请使用 `make build-fe` 或 `npm run build:api`。

## 参考文档

- 视觉方向与令牌：[`docs/design/05-视觉方向与设计令牌.md`](../docs/design/05-视觉方向与设计令牌.md)
- 页面与组件规格：[`docs/design/06-页面规格说明.md`](../docs/design/06-页面规格说明.md) · [`docs/design/07-组件规格说明.md`](../docs/design/07-组件规格说明.md)
- 界面刷新记录：[`docs/design/22-前端界面刷新记录.md`](../docs/design/22-前端界面刷新记录.md)
