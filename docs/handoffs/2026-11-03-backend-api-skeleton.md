# Handoff: api-skeleton 设计稿

## 1. Task Information

- Task ID: backend-M0-api-skeleton
- Task Name: 起草 docs/design/api-skeleton.md + P1 后端阻塞清单
- Related Issue: 程序总负责人第一轮文档任务 / Notion「四个专项角色已创建并派第一轮文档任务」
- From Role: 后端
- To Role: 程序总负责人
- Date: 2026-11-03（Asia/Shanghai）

## 2. Git State

- Repository: https://github.com/TianhuaYuan/GoalRoute
- Branch: `cursor/api-skeleton-docs-54fa`
- PR: https://github.com/TianhuaYuan/GoalRoute/pull/2
- HEAD Commit: 含「写入程序总负责人 §10 裁定」的提交（本交接与 `api-skeleton.md` 同一提交）
- Working Tree: clean
- Remote Sync Status: 推送后与 `origin/cursor/api-skeleton-docs-54fa` 及 PR #2 同步

## 3. Task Objective

### Goal
文档-only：模块边界、目录建议、health 与账号/目标/任务只读 CRUD 骨架范围（ALLOW/CONDITIONAL），并列出 P1 对后端开工的阻塞项。

### Acceptance Criteria
- [x] 已读 architecture、ADR-0001～0005、Contract 01
- [x] 提交 `docs/design/api-skeleton.md`
- [x] 含 P1（I-01～I-09）后端阻塞清单
- [x] 程序总负责人已裁定 §10 三问（2026-11-03），已写入 §5.2 / §5.3 / §8 / §10

### Out of Scope
正式 Alembic、Proposal 持久化、Confirm Apply 实现；改业务代码。

## 4. Progress

### Completed
- 读仓内基线与决策日志准入
- 起草 api-skeleton.md
- 写入程序总负责人裁定：§5.2 为文档约定（实现前产品对照，未确认不写接口）；BLOCK 路径不注册、禁止 501 stub；ALLOW `backend/` 壳等待治理包合入 `main` 且程序总负责人发令

### Remaining
- 等治理包（GOVERNANCE 等）合入 `main` 后，由程序总负责人发令再开 ALLOW 壳 PR
- §5.2 实现前，产品文档对照 requirements/契约确认

## 5. Changes

### Modified Files
- `docs/design/api-skeleton.md`（新增，并写入程序总负责人 §10 裁定）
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
- §5.2 CRUD 路径已是文档约定，尚未经产品文档对照 requirements/契约确认，因此仍不写接口

## 8. Next Steps

1. 等治理包（GOVERNANCE 等）合入 `main`，再由程序总负责人发令开 ALLOW `backend/` 壳（仅 health/+可选 ready、目录骨架、Compose/MySQL、pytest health）
2. 产品文档对照 requirements/契约确认 §5.2 之后，才实现账号/目标/任务接口
3. Backend 补 U-13 Cookie/CSRF 参数提案（独立文档/PR）
4. 解 BLOCK 前不注册 Confirm、正式写入、正式 Alembic 依赖路径

## 9. Instructions for Next Agent

- 阅读 AGENTS.md 与本文件
- 遵守 ALLOW/CONDITIONAL/BLOCK，以及程序总负责人 2026-11-03 裁定（§10）
- 未得程序总负责人发令前不要开 `backend/` 壳 PR；未得产品文档确认前不要写 §5.2 接口
- BLOCK 路径不注册，禁止 501 stub
- 合并由程序总负责人决定
