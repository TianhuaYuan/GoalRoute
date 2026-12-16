# Frontend Agent 局部约束（`frontend/`）

> 仅在改动 `frontend/` 时加载。全局红线见根目录 [`AGENTS.md`](../AGENTS.md)；v2 架构决策见 [`ADR-0014`](../docs/decisions/0014-前端v2架构与多皮肤空间星图设计.md)。

## 1. 视觉与技术栈红线

- **技术栈**：React 19 · TypeScript · Vite 7 · Tailwind CSS 4 · Radix UI（shadcn）· `@tanstack/react-query` · `@xyflow/react` · ECharts 6 · `motion` · `cmdk` · `sonner` · `canvas-confetti` · FullCalendar 7 · Vitest。
- **禁用库**：严禁引入 `antd`、`@ant-design/*`、`ConfigProvider` 或 Umi（CI `harness_check.py` 直接拦截）。
- **设计语言（4 皮肤空间星图）**：遵循 [`PRODUCT.md`](../PRODUCT.md) 与 `src/shared/styles/tokens-v2.css`（统一管理 `深空极光` / `赛博量子` / `工程蓝图` / `晶透极昼` 4 套皮肤令牌）；严禁新增旧式手写大块 CSS。

## 2. 架构、反盲写与零残留约束

- **Feature-First 与命名**：新代码统一落入 `src/shared/` 与 `src/features/{auth,workspace,assistant,goals,planning,execution,learning,settings}/`；禁止继续往旧 `src/pages/` 或 `src/mock/` 堆砌新功能，严禁残留未引用组件、临时文件或 `tmp-*`/`*-old` 命名。
- **日期与时区**：跨天单测与日历计算**禁止硬编码绝对日期**；手写日期统一 `YYYY-MM-DD`，数字对齐强制 `tabular-nums`。
- **真机视觉闭环（严禁盲写）**：改动 UI 后除 `tsc -b` 与 `vitest` 外，必须用真实浏览器检查 `1440px` 多皮肤桌面端与 `390px` 窄屏渲染、交互与 0 Console Error。
- **完工清扫**：每次完成前端任务后必须在仓库根目录执行 `make clean`（清理 `.DS_Store`、构建产物、临时截图/脚本与无关残留）。

## 3. 验证命令（改动前端后必跑）

```bash
make test-fe        # vitest run（本机 Node 环境可直接 cd frontend && npm test）
make build-fe       # tsc -b && vite build
```

核心参考：[`PRODUCT.md`](../PRODUCT.md) · [`docs/decisions/0014-前端v2架构与多皮肤空间星图设计.md`](../docs/decisions/0014-前端v2架构与多皮肤空间星图设计.md) · [`docs/design/14-接口契约总表.md`](../docs/design/14-接口契约总表.md)
