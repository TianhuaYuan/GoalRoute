# 任务单：前端 v2 Slice 0 — Claude 暖纸视觉样板与底座

> 模式：`Mode 1（只读侦察 → 单线写入）`，分支：`feat/frontend-v2`
> 生命周期：分支独占文件，**PR 合入 `main` 时必须在同一 PR 中删除本文件**。

## 1. 目标与非目标

- **目标**：落地 ADR-0014、安装 `@tanstack/react-query`、搭建 Claude 经典暖纸 Design System（≤ 180 行 CSS Token）与 Feature-First `workspace`/`assistant`/`planning`/`execution` v2 可交互视觉样板（挂载在 `/v2`），并用真实浏览器截 `1440px` 浅/深色 + `390px` 移动端图交用户视觉拍板。
- **明确不做（Non-Goals）**：本切片不删除既有 `src/pages/*`、`src/mock/*` 或旧 CSS，不改动后端接口（Slice 1 再接真接口与 SSE）。

## 2. 允许修改的文件边界（Write Scope）

- `docs/decisions/0014-前端v2架构与暖纸设计系统.md`
- `docs/active/frontend-v2.md`
- `frontend/AGENTS.md`
- `frontend/package.json`、`frontend/package-lock.json`
- `frontend/index.html`、`frontend/src/App.tsx`
- `frontend/src/shared/**`、`frontend/src/features/**`

## 3. 绝不能破坏的不变量（Hard Invariants）

- [x] 不引入 `antd` / `@ant-design/*` / Umi
- [x] 既有 40 个前端测试文件与 `tsc -b && vite build` 保持 100% 通过
- [x] `make check` 9 项机械门禁保持全部 PASS

## 4. 验收命令清单

- [x] `cd frontend && npx tsc -b && npm test && npm run build`（41 文件 / 372 用例全绿，`V2AppShell` chunk 21.35 kB gzip）
- [x] `make check`（9 项机械门禁 + 密钥扫描全部 PASS）
- [x] 真实 Chromium（`ego-browser`）打开 `/v2`，验证 Console Error = 0、横向溢出 = 0，完成两轮肉眼截图自审并修复 3 处细节（Markdown 渲染、390px 快捷词布局、深色禁用按钮对比度）
