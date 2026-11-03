# 11-13 集成预演记录（2026-11-03）

> 依据：`docs/acceptance/prototype-demo-script-2026-11-13.md`、`docs/testing/cases/prototype-11-13.md`。
> 环境：`main` = `65226c0`；Docker 内执行；`VITE_DATA_SOURCE` 切换 mock / api 各一次。
> 基线：`goalroute-db` healthy；`alembic current` = `0003_goal_completion_criteria (head)`；`pytest -q` → `41 passed, 1 warning in 6.17s`。

## 1. Mock 模式（`VITE_DATA_SOURCE=mock`，dev server 重启生效）

登录页「进入演示」→ 顶栏显示 `Mock 演示`。演示状态只存在内存，**换页刷新会重置**，因此必须单次连续走查。

| 脚本步骤 | 结果 | 证据（页面观察） |
| --- | --- | --- |
| P-01 登录演示 | **PASS** | 点「进入演示」后 URL `/login → /goals` |
| P-02 新建目标 | **PASS** | 填「八周 Python 基础 / 学习 / 中 / 2026-12-31 / 360 / 完成标准」，提交后列表出现 |
| P-03 目标详情空起点 | **PASS** | 进度摘要显示「还没有已确认的任务」 |
| P-04 生成初始计划 | **PASS** | 点「生成初始计划（原型模拟）」后出现待审方案 |
| P-05 差异视图 | **PASS** | 表格「演示用服务端差异」含新增阶段与任务的 before/after |
| P-06 原型模拟确认 | **PASS** | 提示「原型模拟成功。真实确认应用仍为 BLOCK。」 |
| P-07 任务页 | **PASS** | 已确认任务列表与「记一笔」入口可见 |
| P-08 执行记录 | **未完成（本轮）** | 表单要求「记录时间」，未填即被拦截；第一轮走查在此耗尽步数预算 |
| P-09 调整并 KEEP 保护 | **沿用旧证据** | 见 `docs/testing/evidence/2026-11-13/`（`main`=`f6ca187`，26 张截图，含 `12-adjustment-preview.png`、`13-adjustment-diff-keep.png`）；本轮 mock 引擎未改动 |
| P-10 再次模拟确认 | **沿用旧证据** | 同上 `14-after-second-mock-confirm.png` |
| P-11 日历 / 看板 | **未完成（本轮）** | 状态重置后步数预算耗尽，未复跑 |

**结论**：Mock 模式在本轮新代码（数据源开关 + 双 Provider）下，前 7 步行为与旧证据一致；P-08～P-11 未在本轮复跑，**不得**记为已通过本轮验证。

### 已知工具限制（影响截图）

本轮浏览器自动化工具的步数预算在长流程中途耗尽，且 Mock 状态随新会话重置，无法在同一会话内完成 11 步。截图落盘能力在当前工具下不可用（尝试指定路径未成功）。因此本轮 Mock 证据为**页面文字观察 + 旧截图包**，未新增截图。

## 2. API 模式（`VITE_DATA_SOURCE=api`，真实后端 + 真库）

浏览器已验证：登录后顶栏显示 `真实 API`；目标列表出现真实目标；目标详情可达；方案页显示「生成调整建议（真实接口）」。

接口级证据以下列真实 HTTP 调用为准（经 Vite 代理 `http://localhost:5173/api/v1`，`curl`/`Invoke-WebRequest` + Cookie + `X-XSRF-TOKEN`）：

| 步骤 | 实际响应 |
| --- | --- |
| `GET /auth/csrf` | `204`（下发 `XSRF-TOKEN`） |
| `POST /auth/login` | `200`（登录后 CSRF 令牌轮换，需重取） |
| `POST /goals` | `201`，`goalId=01M6GNVH0GNFZSFTBEX3FG47G3`，`sourceVersion=sv-1` |
| `POST /goals/{id}/planning-attempts` | `201`，`proposalId=01M6GNVH3C238EC7W6T5M5R1JS` |
| `GET /proposals/{proposalId}` | `200`，`proposalRevision=1`、`status=PENDING_REVIEW`、`diffs=4`（1 CREATE STAGE + 3 CREATE TASK）、`sourceVersion=sv-1` |
| `POST /proposals/{id}/confirm`（首次） | `200` `state=APPLIED`、`currentVersion=sv-2`、`readback=1 阶段 / 3 任务` |
| `POST /proposals/{id}/confirm`（换幂等键重试） | `409` `{"error":{"code":"PROPOSAL_ALREADY_APPLIED","message":"The proposal was already applied.","requestId":"54676f55-02ba-46e4-89ed-d13a91426bc2"}}` |
| `GET /goals/{id}` | `200` `{"goal":{...,"sourceVersion":"sv-2"},"stages":[1],"tasks":[3]}` |

真库核对：

- `proposals.public_id=01M6GNVH3C238EC7W6T5M5R1JS` → `status = APPLIED`
- `confirmation_executions` → `SUCCEEDED`，`source_version 1 → current_version 2`
- `goal_audits` → 该目标 4 行

### 走查中发现的两点（非缺陷，属契约事实）

1. **命令必须与草稿逐字一致**。首次提交用「从 `diffs` 反推的命令」，服务端返回 `409 CONFIRMATION_CONTENT_MISMATCH`（原文：「The submitted summary or commands differ from the stored draft.」），原因是 `diffs` 的 `after` 不是草稿命令的完整形态。改为提交 `proposals.commands` 原文后 `200 APPLIED`。前端 `adapter.ts` 走的是同一路径，之前能成功是因为映射字段齐全；这条对前端是**约束**：不要从 `diffs` 自行裁剪字段。
2. **内容不匹配也会落审计**。两次 `CONFIRMATION_CONTENT_MISMATCH` 在 `confirmation_executions` 留下 `BUSINESS_FAILED` 行，说明失败路径同样有记录（未删数据，符合只增不改）。

### API 模式下预期为只读的部分

任务状态与执行记录在 API 模式**仍是只读**并标注「未对接」：

- 契约 `api-skeleton.md` §5.2.1 / §5.2.3 / §5.2.5 / §13 明确「本轮不注册 `POST/PATCH` 阶段或任务」「执行记录写入不在本轮」。
- 缺口与草案见 `docs/design/04-task-and-execution-log-writes.md`（草案，待裁定 DEC-01～DEC-07）。

因此 P-08（执行记录写入）与 P-07（任务状态变更）在 API 模式**不适用**，不记为通过。

## 3. 命令与输出（本轮）

```text
docker exec goalroute-backend alembic current
→ 0003_goal_completion_criteria (head)

docker exec goalroute-backend pytest -q
→ 41 passed, 1 warning in 6.17s

docker exec goalroute-frontend-dev-1 printenv VITE_DATA_SOURCE
→ mock（第一轮）/ api（第二轮）

curl http://localhost:5173/api/v1/health
→ {"status":"ok"}（200）
```

## 4. 结论与限制

| 模式 | 本轮实测 | 结论 |
| --- | --- | --- |
| Mock | 前 7 步 PASS；P-08～P-11 未复跑 | 主流程可用；未复跑项不得记为通过 |
| API | 登录/列表/详情/方案可见；接口级 201→200→409→200 全链路通过 | 真实写入链路可用；任务状态与执行记录仍受契约限制为只读 |

- 截图：本轮未新增；`docs/testing/evidence/2026-11-13/` 仍为 `f6ca187` 时点的 26 张截图，引用时需注明时点。
- 闸门不变：仅本机开发；生产与共享环境仍 BLOCK。未强推、未改历史、未删数据或卷。
