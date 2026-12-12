# Frontend Agent 局部约束（`frontend/`）

> 仅在改动 `frontend/` 时加载。全局红线见根目录 [`AGENTS.md`](../AGENTS.md)。

## 1. 视觉与技术栈红线

- **技术栈**：React 19 · TypeScript · Vite 7 · Tailwind CSS 4 · Radix UI（shadcn）· `motion` · FullCalendar 7 · ECharts 6 · Vitest。
- **禁用库**：严禁引入 `antd`、`@ant-design/*`、`ConfigProvider` 或 Umi（CI `harness_check.py` 会直接拦截）。
- **设计语言**：严格遵循 [`PRODUCT.md`](../PRODUCT.md) 与 `--gr-*` CSS 令牌（字号阶梯 `12/13/16/20/24/28`）；禁止营销口号、紫色渐变装饰、大数字指标卡与无业务含义的胶囊标签。

## 2. 双数据源与交互约束

- **双模式一致性**：支持 `VITE_DATA_SOURCE=api`（答辩/联调默认）与 `mock`（离线兜底）。新增或变更业务字段时须同步维护 `src/types.ts`、`src/api/` 与 `src/mock/`，防止某一方静默漂移。
- **日期与时区**：跨天测试与日历计算**禁止硬编码绝对日期**（曾导致跨日单测漂移）；手动日期输入统一使用 `YYYY-MM-DD`。
- **响应与无障碍**：需同时兼顾桌面 `1440px`、窄屏 `390px` 与深/浅色主题；状态不可仅靠颜色区分；正文对比度 ≥ 4.5:1。

## 3. 验证命令（改动前端后必跑）

```bash
make test-fe        # vitest run
make build-fe       # tsc -b && vite build
```

核心参考：[`PRODUCT.md`](../PRODUCT.md) · [`docs/design/05-visual-direction-and-tokens.md`](../docs/design/05-visual-direction-and-tokens.md) · [`docs/design/frontend-ui-refresh.md`](../docs/design/frontend-ui-refresh.md)
