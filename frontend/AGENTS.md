# Frontend 开发说明（`frontend/`）

- **技术栈**：React 19 · TypeScript · Vite 7 · Tailwind CSS 4 · Radix UI（shadcn）· `@tanstack/react-query` · `@xyflow/react` · ECharts 6 · `motion` · `cmdk` · `sonner` · FullCalendar 7 · Vitest（禁 `antd` / Umi）。
- **架构与设计自由度**：
  - 唯一根工作台 `/`（[`WorkspaceShell.tsx`](src/features/workspace/WorkspaceShell.tsx)），按 Feature-First 组织在 `src/features/{auth,workspace,assistant,goals,execution,learning,settings}/`、`src/components/ui/` 与 `src/shared/`。
  - **视觉与交互全面放开**：鼓励高表现力、前沿动效、玻璃态、光影材质、Generative UI 与后端智能体复杂度白盒可视化（见 [`PRODUCT.md`](../PRODUCT.md)），同时保持清晰的可读对比度、键盘可达与响应式适配。
  - 真实用户路径走 `src/api/client.ts` 与 TanStack Query；单测不硬编码绝对日期，数字列优先 `tabular-nums`。
- **验证命令**：
  ```bash
  cd frontend && npx tsc -b && npm test   # 类型检查 + Vitest
  cd frontend && npm run build:api        # 构建供 Docker frontend-app (:8080) 挂载的静态包
  ```
