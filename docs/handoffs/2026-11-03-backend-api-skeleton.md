# Handoff: api-skeleton 设计稿

## 1. Task Information

- Task ID: backend-M0-api-skeleton
- Task Name: 起草 docs/design/api-skeleton.md + P1 后端阻塞清单
- Related Issue: Hua 第一轮文档任务 / Notion「四 Bot 已创建并派第一轮文档任务」
- Current Agent: GoalRoute 后端
- Date: 2026-11-03（Asia/Shanghai）

## 2. Git State

- Repository: https://github.com/TianhuaYuan/GoalRoute
- Branch: （本 PR 功能分支，见 PR）
- Working Tree: 以 PR diff 为准
- Remote Sync Status: 以 PR 为准

## 3. Task Objective

### Goal
文档-only：模块边界、目录建议、health 与账号/目标/任务只读 CRUD 骨架范围（ALLOW/CONDITIONAL），并列出 P1 对后端开工的阻塞项。

### Acceptance Criteria
- [x] 已读 architecture、ADR-0001～0005、Contract 01
- [x] 提交 `docs/design/api-skeleton.md`
- [x] 含 P1（I-01～I-09）后端阻塞清单
- [ ] Hua 审阅通过

### Out of Scope
正式 Alembic、Proposal 持久化、Confirm Apply 实现；改业务代码。

## 4. Progress

### Completed
- 读仓内基线与决策日志准入
- 起草 api-skeleton.md

### Remaining
- Hua 审；按裁定开 ALLOW `backend/` 骨架 PR

## 5. Changes

### Modified Files
- `docs/design/api-skeleton.md`（新增）
- `docs/handoffs/2026-11-03-backend-api-skeleton.md`（本交接）

## 6. Verification

### Commands Executed
- GitHub 只读拉取 architecture / ADR / contract / decision-log（无本地 clone 改代码）

### Results
- 文档对照完成

### Not Verified
- 无 pytest / Compose（文档-only）

## 7. Known Issues

- architecture 文首「正式基线」与 §10「候选稿」表述仍不一致（总览待确认项）
- CRUD REST 路径未单独冻结，§5.2 为建议

## 8. Next Steps

1. Hua 审 api-skeleton，裁定 §10 三问
2. 解 BLOCK 前仅开 ALLOW 工程骨架 PR
3. Backend 补 U-13 Cookie/CSRF 参数提案（独立文档/PR）

## 9. Instructions for Next Agent

- 阅读 AGENTS.md 与本文件
- 遵守 ALLOW/CONDITIONAL/BLOCK
- 合并由 Hua 决定
