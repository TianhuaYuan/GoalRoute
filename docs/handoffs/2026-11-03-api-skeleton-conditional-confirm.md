# Handoff: API 骨架 §5.2 有条件确认

## 1. Task Information

- Task ID: backend-M0-api-skeleton-conditional-confirm
- Task Name: 按产品有条件确认修订 docs/design/api-skeleton.md §5.2
- Related Issue: 承接 `docs/handoffs/2026-11-03-backend-api-skeleton.md`（PR #2 已在 `main`）
- From Role: 后端
- To Role: 程序总负责人
- Date: 2026-11-03

## 2. Git State

- Repository: https://github.com/TianhuaYuan/GoalRoute
- Branch: `cursor/api-skeleton-conditional-confirm-7f94`
- Base: `main`（含治理包与上一版 api-skeleton）
- PR: https://github.com/TianhuaYuan/GoalRoute/pull/8
- HEAD Commit: 内容提交 `5228660687b87404c98574fbf92d08a9efe54d23`；本文件补记 PR URL 的提交在其之后，以分支 `git log -1` 为准
- Working Tree: 补记提交后 clean
- Remote Sync Status: 与 `origin/cursor/api-skeleton-conditional-confirm-7f94` 及 PR #8 同步

## 3. Task Objective

### Goal
把产品对路径骨架的**有条件确认**写入 `docs/design/api-skeleton.md`，并保持「可讨论 CONDITIONAL 实现准备、仍不注册路由」。

### Acceptance Criteria
- [x] §5.2 写入已确认路径、已批字段子集、阶段/执行记录只读面、待裁定项、写路径边界
- [x] §5.4 只列出认证失败码候选，未冻结为契约码
- [x] §2 / §7 / §8 / §10 与上述状态一致
- [x] Diff 只有文档与本交接；未改 `backend/`，未注册路由

### Out of Scope
ALLOW `backend/` 壳、任何路由注册、正式 Alembic、Proposal 持久化、Confirm Apply、R4 执行记录写入、U-13 参数定稿、§5.4 选项选定。

## 4. Progress

### Completed
- 产品有条件确认已写入 §5.2 与 §11
- 含糊的 `GET .../execution-logs` 已换成任务级路径，并可选目标级只读路径
- 阶段读面：`GET /api/v1/goals/{goalId}/stages`；任务列表用 `stageId` + `parentTaskId`，Stage 不是 Task
- 待裁定项已单列

### In Progress
- 无。本任务停在文档 PR，等待程序总负责人审阅。

### Remaining
- 程序总负责人审阅并决定是否代审合入
- 发令前不要开注册 §5.2 路由的代码 PR
- ALLOW 壳仍待程序总负责人另行发令（治理包已在 `main`，但本交接不代发令）

## 5. Changes

### Modified Files
- `docs/design/api-skeleton.md`：§5.2 按有条件确认重写；新增 §5.4 提案存根与 §11；§2、§3、§4 注释、§7、§8、§9、§10 补记对齐
- `docs/handoffs/2026-11-03-api-skeleton-conditional-confirm.md`：本交接

### Key Decisions
- 确认的是路径骨架与已批字段子集，不是 Contract 新增冻结，也不是路由注册许可
- `POST/PATCH /goals` 在确认范围内，但 `goals.revision` + 语义审计同事务仍 BLOCK；解禁前响应若来自内存仓储，须带 `X-GoalRoute-Store: memory`
- 认证失败码只作 §5.4 候选。Contract 里的 `401 AUTH_REQUIRED` 仍只属于规划/确认契约，不自动扩成登录/CSRF 的冻结码

## 6. Verification

### Commands Executed
- `git diff --stat`（确认只有 `docs/`）
- 对照决策日志 U-01 / U-03 / U-10 / U-11 / U-12 / U-13 与 Contract §3.1、§5、§9（阅读核对，未改这些文件）

### Results
- 文档修订与「不改 backend、不注册路由」一致

### Not Verified
- pytest、Compose、OpenAPI（文档-only，仓库仍无这些路由）

## 7. Known Issues

- §5.4 四行候选都未选定
- 待裁定：优先级枚举、其余状态矩阵、目标状态（U-10）、U-13 参数、U-12 公式
- `docs/architecture.md` 文首与 §10 的基线表述不一致，是既有问题，本任务未改

## 8. Next Steps

1. 程序总负责人审 https://github.com/TianhuaYuan/GoalRoute/pull/8（已确认 vs 待裁定见 api-skeleton §11）
2. 未得程序总负责人/产品文档发令前，不要在任何代码 PR 注册 §5.2 路由
3. ALLOW `backend/` 壳另开，且只在程序总负责人发令后；不要把 §5.2 塞进壳 PR
4. 认证失败码与 Cookie/CSRF 机制另案，选定前不要写进实现

## 9. Instructions for Next Agent

- 阅读 `AGENTS.md`、`docs/design/api-skeleton.md` §5.2–§5.4 与 §10–§11，以及本文件
- 角色若是后端：本交接只交付文档。不要创建 `backend/` 路由文件
- 待裁定项保持「待裁定」，不要补成已批枚举或公式
- BLOCK 路径不注册，禁止 501 stub
- 合并由程序总负责人决定
