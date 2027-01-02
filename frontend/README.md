# GoalRoute 前端（`frontend/`）

基于 React 19 · TypeScript · Vite 7 · Tailwind CSS 4 · Radix UI · `@tanstack/react-query` · `@xyflow/react` · ECharts 6 · `motion` · `cmdk` · `sonner` · FullCalendar 7 · Vitest。开发说明见 [`AGENTS.md`](AGENTS.md)。

## 目录结构（Feature-First，唯一工作台 `/`）

- `src/features/workspace/`：主工作台壳 `WorkspaceShell.tsx`、`CommandPalette.tsx`（`⌘K`）、数据源与状态管理
- `src/features/assistant/`：流式对话工作区 `AssistantChatWorkspace.tsx`、`agui/` WebSocket 与生成式卡片模块
- `src/features/goals/`：路线图、时间轴、复盘分析、学习路线、今日聚焦与设置视图
- `src/features/execution/`：任务执行侧滑抽屉 `TaskExecutionDrawer.tsx`
- `src/features/learning/`：学习路线画布、DAG、热力图与 SM-2 复习组件
- `src/features/auth/`：登录与演示入口 `LoginPage.tsx`
- `src/features/settings/`：运行期模型配置面板 `ModelSettingsPanel.tsx`
- `src/components/ui/` & `src/shared/`：Radix 原子组件层、Query 客户端与统一令牌 `tokens.css`

## 常用命令

```bash
cd frontend && npm run dev          # 本地开发 (http://127.0.0.1:5173)
cd frontend && npx tsc -b && npm test
cd frontend && npm run build:api    # 构建供 Docker frontend-app (:8080) 挂载的静态包
```

参考文档：[`PRODUCT.md`](../PRODUCT.md) · [`docs/decisions/0018-轻量化迭代与2.0重构基线.md`](../docs/decisions/0018-轻量化迭代与2.0重构基线.md) · [`docs/design/14-接口契约总表.md`](../docs/design/14-接口契约总表.md)
