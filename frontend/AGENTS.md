# Frontend Agent 局部约束（`frontend/`）

> 仅在改动 `frontend/` 时加载。全局红线见根目录 [`AGENTS.md`](../AGENTS.md)；v2 架构决策见 [`ADR-0014`](../docs/decisions/0014-前端v2架构与暖纸设计系统.md)。

## 1. 视觉与技术栈红线

- **技术栈**：React 19 · TypeScript · Vite 7 · Tailwind CSS 4 · Radix UI（shadcn）· `@tanstack/react-query` · `motion` · FullCalendar 7 · ECharts 6 · Vitest。
- **禁用库**：严禁引入 `antd`、`@ant-design/*`、`ConfigProvider` 或 Umi（CI `harness_check.py` 直接拦截）。
- **设计语言（Claude 经典暖纸极简）**：遵循 [`PRODUCT.md`](../PRODUCT.md) 与 `src/shared/styles/tokens-v2.css`（≤ 180 行：浅色 `#FAF9F5` / `#C96442`，深色 `#1A1917` / `#DA7756`）；严禁新增旧式手写大块 CSS 或紫色渐变装饰。

## 2. 架构与反盲写约束

- **Feature-First 模块化**：新代码统一落入 `src/shared/` 与 `src/features/{auth,workspace,assistant,goals,planning,execution,settings}/`；禁止继续往旧 `src/pages/` 或 `src/mock/` 堆砌新功能。
- **日期与时区**：跨天单测与日历计算**禁止硬编码绝对日期**；手写日期统一 `YYYY-MM-DD`，数字对齐强制 `tabular-nums`。
- **真机视觉闭环（严禁盲写）**：改动 UI 后除 `tsc -b` 与 `vitest` 外，必须用真实浏览器检查 `1440px` 浅/深色与 `390px` 窄屏渲染、交互与 0 Console Error。

## 3. 验证命令（改动前端后必跑）

```bash
make test-fe        # vitest run（本机 Node 环境可直接 cd frontend && npm test）
make build-fe       # tsc -b && vite build
```

核心参考：[`PRODUCT.md`](../PRODUCT.md) · [`docs/decisions/0014-前端v2架构与暖纸设计系统.md`](../docs/decisions/0014-前端v2架构与暖纸设计系统.md) · [`docs/design/14-接口契约总表.md`](../docs/design/14-接口契约总表.md)
