# Agent 工作日志

> 2026-12-06 程序总负责人完成目录清理并移除闲置的后端检出。分支、测试证据和各角色待办见[当前开发交接](../handoffs/2026-12-06-worktree-sync.md)。

> 状态：工作日志规范 + 已发生事实时间线（2026-11-04 建立）。
>
> 事实源：`git log`（`main` = `06b4b4b`，2026-11-04 07:56）、`docs/ai/TASK_LEDGER.md`、`docs/PROJECT_STATUS.md`、`docs/testing/coverage-baseline.md`、`docs/demo/delivery-checklist.md` 与各线工作树的 `git status` / `git log`。
>
> 本文件只记录事实，不评价代码质量，不替测试下结论。验证列优先引用仓库里已有的真实输出；本次治理记录**没有复跑**既有测试，因此没有 V1 条目。凡仓库未记录命令输出的，一律标 V3，不写“通过”。

## 1. 记录字段

| 字段 | 名称 | 必填 | 写法 |
| --- | --- | --- | --- |
| F1 | 时间 | 是 | `Asia/Shanghai`，`YYYY-MM-DD HH:mm`；跨时段写起止。 |
| F2 | 线 | 是 | 使用 `MULTI_AGENT_ORG.md` §2 的线名。 |
| F3 | 任务 | 是 | 台账 ID + 一句话；无 ID 时写“无 ID（待合并入口补）”，不自行造 ID。 |
| F4 | 改动文件 | 是 | 精确路径；同 owner 的目录可用通配符；跨 owner 必须分行写。 |
| F5 | 验证命令与真实输出 | 是 | 命令、环境、退出码/通过数/状态码原样记录；并标证据等级。 |
| F6 | PR 编号 | 是 | `#编号` + 短 SHA；未合入写分支 + HEAD；不得写“待合入”冒充已合入。 |
| F7 | 遗留问题 | 是 | 下一步动作 + owner；没有写“无”，不省略。 |

### 1.1 证据等级

| 等级 | 定义 | 允许的表述 |
| --- | --- | --- |
| V1 | 本次实际运行，有命令与输出 | “实测通过”，可贴输出 |
| V2 | 仓库已有真实记录，本次未复跑 | “仓库记录为 …；本次未复跑” |
| V3 | 未验证或仓库无命令输出 | `Not Verified` / “未记录命令输出” |
| V4 | 工作树/分支在办，未提交或未合入 | “WIP，未验证、未合入” |

### 1.2 状态用词

只使用台账五词：**待办 / 在办 / 待审 / 已合入 / 阻塞**。日志不新增状态词；V3/V4 是证据等级，不是任务状态。

## 2. 可复制模板

```markdown
### [编号] [时间] [线] [任务]

- F1 时间：
- F2 线：
- F3 任务（台账 ID + 一句话）：
- F4 改动文件：
- F5 验证命令与真实输出：
  - 命令：
  - 环境：
  - 输出：
  - 证据等级：V1 / V2 / V3 / V4
- F6 PR 编号 / 分支 + HEAD：
- F7 遗留问题：

> 备注（可选）：只写与事实有关的上下文；不写“应该没问题”等判断。
```

## 3. 时间线

> 说明：早期 PR #2–#16 比较密集，按同一任务合并为少量条目；每个条目仍保留 7 个字段。时间取提交时间（`Asia/Shanghai`）。`main` 当前 `06b4b4b`。W-64 起为 07:34–07:56 的新事实；工作树仍在被其他线改动，W-72～W-81 是带时间戳的在办快照。

| 编号 | 时间 | 线 | 任务 | 改动文件 | 验证命令与真实输出 | PR | 遗留问题 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| W-01 | 2026-11-03 11:00–11:08 | 合并入口 / 后端 | 重建文档基线、API 骨架与 API 变更模板（GR-T-002） | `docs/**` 基线文档、`docs/design/api-skeleton.md`、`docs/design/api-and-data-model-change-checklist.md` | 文档-only；仓库未记录命令输出（V3） | #2、#3（`244026e`、`39e21a8`、`1fccd2a`） | 后续 #19 修正 architecture 状态句；Confirm/Alembic 仍 BLOCK |
| W-02 | 2026-11-03 11:06–11:09 | 合并入口 / 测试 / 前端 | 治理流程、测试策略、前端 IA 基线（GR-T-001/004/005） | `docs/ai/GOVERNANCE.md`、`ENGINEERING_FLOW.md`、`AGENT_ROLES.md`、`DOC_SET.md`；`docs/testing/**`；`docs/design/frontend-ia.md` | 文档-only；仓库未记录命令输出（V3） | #5、#6、#7（`bbdbf4c`、`9751dc2`、`5bdd3f7`） | 五角色规范后续由 #25 细化；前端 Mock 仍非业务证据 |
| W-03 | 2026-11-03 11:15–11:20 | 后端 | 有条件确认 API §5.2、FastAPI 工程壳、依赖修正（GR-T-002/006） | `docs/design/api-skeleton.md` §5.2、`backend/app/main.py`、`backend/pyproject.toml` | 台账记录 `pytest` 5 passed；无业务路由。本次未复跑（V2） | #8、#9、#10（`e1dd4ef`、`5cfd4f5`、`d8d1c76`） | 仅 `/health`、`/api/v1/health`、`/api/v1/ready`；无正式 Alembic |
| W-04 | 2026-11-03 11:53–12:05 | 前端 / 合并入口 | 前端 Mock 骨架、antd 6 修正、角色标题稳定化（GR-T-007/008） | `frontend/**`；`docs/ai/**` 角色标题；`docs/handoffs/**` 快照 | Mock 可构建；仓库未记录构建输出（V3） | #11、#14、#15、#16（`4e02f78`、`f8d1714`、`2980b0c`、`305317f`、`b9cd326`、`d7814e8`） | 后续 #23 才补构建与演示证据；Mock 不能当正式业务证据 |
| W-05 | 2026-11-03 12:12 | 合并入口 | 刷新 main 快照与已入库资产（GR-T-009） | `docs/PROJECT_STATUS.md` | 文档-only；未记录命令输出（V3） | #17（`fd0ec5b`） | 状态页此后多次回填，仍未追到 #90 |
| W-06 | 2026-11-03 12:34–12:48 | 文档总编 / 合并入口 | 架构 §10 对齐、P1 缺口汇总、状态与分支事实更新（GR-T-017/018/019/023） | `docs/architecture.md`、`docs/design/p1-closure-gaps.md`、`docs/PROJECT_STATUS.md` | 文档-only；未记录命令输出（V3） | #19、#20、#22、#24（`dc237ef`、`4fdae78`、`bf08ce5`、`3eaf71f`） | 只删已合并且无开放 PR 的分支；未合并分支保留 |
| W-07 | 2026-11-03 13:03–13:06 | 合并入口 | 主 Agent 交接手册、五角色规范、Git 台账；Notion 轨道废止 | `docs/ai/MAIN_AGENT_HANDBOOK.md`、`docs/ai/AGENT_ROLES.md`、`docs/ai/TASK_LEDGER.md`、`README.md`、`docs/design/api-and-data-model-change-checklist.md` | 文档-only；未记录命令输出（V3） | #25、#26、#27（`be51194`、`cb049ba`、`367304e`） | `AGENT_ROLES` 仍是五角色，后续需补并行线指针 |
| W-08 | 2026-11-03 13:06–13:07 | 产品 / 测试 / 前端 | 11-13 演示脚本、测试基线刷新、Mock 主流程打磨（GR-T-010/020/021） | `docs/acceptance/prototype-demo-script-2026-11-13.md`、`docs/testing/**`、`frontend/src/**` | 仓库记录：`pytest` 5 passed；`npm run build` 2207 modules，31.49s（V2） | #18、#21、#23（`1f88c61`、`0f3269d`、`2c25a40`） | Mock 演示不等同正式确认；后续 #24 待办项仍开 |
| W-09 | 2026-11-03 13:11 | 合并入口 | 回填 #18/#21/#23 合入状态与主干验证（GR-T-026） | `docs/PROJECT_STATUS.md` | 文档-only；未记录命令输出（V3） | #28（`f6ca187`） | 状态页快照再次滞后，后续 #43/#44 继续回填 |
| W-10 | 2026-11-03 14:31–14:34 | 前端 / 测试 / 合并入口 | 执行记录时间格式修复、11-13 走查证据、范围与闸门决策（GR-T-027/030/031） | `frontend/src/pages/**`、`docs/testing/evidence/**`、`docs/ai/DECISIONS.md` | 台账记录 #29 `npm run build` 通过；走查证据已入库（V2） | #29、#30、#31（`5bd1bbc`、`8f59f0a`、`240f676`） | U 参数定稿但部分仍 PENDING_VALIDATION；生产仍 BLOCK |
| W-11 | 2026-11-03 15:00–15:18 | 后端 / 合并入口 | 本机 Docker 编排改 PostgreSQL 16；数据模型与运行时设计补齐（GR-T-030） | `docker-compose.yml`、`.env.example`、`docs/dev/docker.md`、`docs/design/02-data-model.md`、`docs/design/03-agent-runtime.md` | 台账记录：`postgres:16` healthy；`alembic upgrade head` → `0001_baseline`；`pytest` 6 passed（V2） | #32、#33（`2172cf4`、`eea9fe0`） | MySQL 口径仍残留在旧文档；生产/共享 BLOCK |
| W-12 | 2026-11-03 17:58 | 后端 | 首个业务迁移 `0002_business_schema` 与 ORM（GR-T-034） | `backend/alembic/versions/0002_business_schema.py`、`backend/app/models/**` | 台账记录迁移 0002 生效、测试通过；具体通过数未单列（V2） | #34（`1ece613`） | 迁移可逆性在 #53 才补证据 |
| W-13 | 2026-11-03 18:24 | 后端 | 服务端 Session/CSRF 与目标接口（GR-T-035） | `backend/app/api/routes/auth.py`、`backend/app/api/routes/goals.py`、`backend/app/core/security.py`、`backend/tests/**` | 台账在 #36 后记录全量 41 passed；#35 单项无输出（V2） | #35（`5b71d4a`） | 参数时限/清理仍待验证；跨账号 404 收敛已留证 |
| W-14 | 2026-11-03 18:53 | 后端 | 生成尝试、Proposal 持久化与 Confirm Apply（GR-T-038） | `backend/app/services/planning.py`、`confirm.py`、`backend/app/api/routes/planning.py`、`backend/alembic/versions/0003_*` | 台账记录：`test_confirm.py` 9 passed；容器内全量 41 passed；60s 租约不续租（V2） | #36（`d040f2f`） | 生产/共享 BLOCK；崩溃恢复在 #47 补证据 |
| W-15 | 2026-11-03 19:40 | 前端 | 数据源开关与真实 API 接入（GR-T-039） | `frontend/src/api/**`、`frontend/src/pages/**`、`frontend/.env*` | 台账记录：mock/api 两模式 build 通过；真实 Proposal DTO 4 条命令 → confirm 200 APPLIED、重放 `replayed=true`、读回 1 阶段/3 任务（V2） | #37（`4d04a54`） | api 模式浏览器走查后因会话注入被策略拒绝，转 Not Verified |
| W-16 | 2026-11-03 19:56–20:03 | 合并入口 / 后端 | 台账更正、浏览器走查证据、任务写入契约缺口草案（GR-T-040/041） | `docs/ai/TASK_LEDGER.md`、`docs/testing/evidence/**`、`docs/design/04-task-and-execution-log-writes.md` | 文档/台账-only；未记录命令输出（V3） | #38、#39、#40（`af8c56a`、`2742d0c`、`65226c0`） | DEC-01～DEC-07 待裁定；未裁定项保持不实现 |
| W-17 | 2026-11-03 20:30 | 测试 / 前端 | 11-13 集成预演（mock/api）证据包（GR-T-042） | `docs/testing/evidence/**` | 仓库记录：Mock 7 步 PASS；API 链路 `201→200→409→200`，`APPLIED sv-2`，读回 1 阶段/3 任务（V2） | #41（`6ae5f95`） | P-08～P-11 首轮未复跑，已如实标注 |
| W-18 | 2026-11-03 21:40 | 后端 / 前端 / 合并入口 | 任务状态与执行记录写入（DEC-01～07 代决）（GR-T-043/044） | `backend/app/api/routes/tasks.py`、`backend/app/schemas/tasks.py`、`backend/alembic/versions/0004_*`、`frontend/src/pages/**` | 仓库记录：真库 `pytest` 43 passed；迁移 0004；真实响应 `200/201/200/409/400/422`（V2） | #42（`148ffc7`） | 执行记录 GET 的 CSRF 依赖由自审修复；前端 Mock 截图 11 张 |
| W-19 | 2026-11-03 21:53–22:39 | 合并入口 | 状态页/台账回填、毕业设计完成计划（GR-T-045） | `docs/PROJECT_STATUS.md`、`docs/ai/TASK_LEDGER.md`、`docs/ai/GRADUATION_COMPLETION_PLAN.md` | 文档-only；未记录命令输出（V3） | #43、#44、#45（`1d775ec`、`598200e`、`dc3d967`） | 完成计划解除学校节点约束；生产仍 BLOCK |
| W-20 | 2026-11-03 22:48 | 后端 | 可插拔 plan provider、结构化校验、确定性回退（GR-T-047） | `backend/app/services/providers.py`、`planning.py`、`backend/app/schemas/**`、`docs/ai/prompts/**` | 仓库记录：`pytest tests/test_planning_provider.py -q` → 14 passed；全量 57 passed；无 key 回退 deterministic（V2） | #46（`4a34324`） | 真实模型质量待 key；key 只存 `.env` |
| W-21 | 2026-11-03 23:00 | 测试 / 后端 | 生成生命周期与确认恢复证据（GR-T-048） | `backend/tests/api/test_planning_proposals.py`、`test_confirm.py` | 仓库记录：proposals 11 passed；confirm 10 passed；专项 5 passed（V2） | #47（`a32aeb5`） | 生产/共享 BLOCK；P1 未整体关闭 |
| W-22 | 2026-11-04 00:14 | 合并入口 | 闸 4 条件关闭、模型接入说明、论文素材（GR-T-050/051/052） | `docs/ai/GATE_CLOSURE_ROADMAP.md`、`docs/ai/MODEL_PROVIDER_SETUP.md`、`docs/thesis/**`、`docs/ai/DECISIONS.md` | 文档-only；未记录命令输出（V3） | #48（`e9b59bd`） | 闸 4 是接口级替代证据，未做人工 UI 点检 |
| W-23 | 2026-11-04 00:19 | 测试 / 后端 | Proposal 终态守卫与过期读取（GR-T-053） | `backend/app/services/planning.py`、`backend/app/api/routes/proposals.py`、`backend/tests/api/test_planning_proposals.py` | 仓库记录：专项 22 passed；全量 62 passed（V2） | #49（`cc06694`） | 过期只读、不物理删除；生产 BLOCK |
| W-24 | 2026-11-04 00:24 | 后端 | 只读进度统计 `GET /goals/{goalId}/stats`（GR-T-054） | `backend/app/api/routes/goals.py`、`backend/app/schemas/goals.py`、`backend/tests/api/**` | 仓库记录：全量 64 passed；真实库用例 2 条；无任务完成率为 `null`（V2） | #50（`2c6dcc6`） | 不做日历/U-08；不新增错误码 |
| W-25 | 2026-11-04 00:35 | 合并入口 | 最小 GitHub Actions：后端测试与前端构建 | `.github/workflows/ci.yml` | 仓库记录：本地 64 passed；workflow 已入库；CI 运行记录在 GitHub 页面（V2） | #51（`465ce83`） | 仓库内无 CI 日志；本地命令仍是主要证据 |
| W-26 | 2026-11-04 00:41 | 后端 | 只读目标日历投影与时区支持 | `backend/app/api/routes/goals.py`、`backend/app/schemas/goals.py`、`backend/tests/api/**` | 仓库记录：全量测试通过（V2） | #52（`508fb18`） | 时区边界在 #70/#72 补测 |
| W-27 | 2026-11-04 00:44 | 测试 | 覆盖率基线、迁移可逆性检查 | `docs/testing/coverage-baseline.md`、`docs/testing/evidence/**` | 仓库记录：66 passed；覆盖率 90%；迁移可逆通过（V2） | #53（`c4b5b7e`） | 覆盖率分母仍限定后端 `backend/app`；前端单独计 |
| W-28 | 2026-11-04 00:57 | 文档总编 / 合并入口 | README、演示、论文材料可复现 | `README.md`、`docs/demo/**`、`docs/thesis/**` | 文档-only；未记录命令输出（V3） | #54（`12c9fe9`） | 真实模型结论仍为空；后续 #66 扩写论文 |
| W-29 | 2026-11-04 01:31 | 前端 / 后端 | 前端真实 API 闭环、执行记录更正 | `frontend/src/**`、`backend/app/api/routes/tasks.py`、`backend/tests/**` | 仓库记录：全量 69 passed；`npm run build` 2212 modules；API 链路闭环（V2） | #55（`13c7e07`） | 浏览器 UI 写入仍受会话注入限制 |
| W-30 | 2026-11-04 01:54 | 后端 / 测试 | 结构化日志、请求追踪、本地错误收件箱 | `backend/app/core/**`、`backend/app/api/**`、`docs/ai/**` | 仓库记录：全量 77 passed（V2） | #56、#57（`376c48c`） | 不接外部日志平台；仅本机可查 |
| W-31 | 2026-11-04 02:00 | 合并入口 | 交付清单、演示刷新、论文对齐 | `docs/demo/delivery-checklist.md`、`docs/thesis/**`、`docs/ai/**` | 文档-only；未记录命令输出（V3） | #58（`6c0cd84`） | 数字在 #71/#75 再次回填 |
| W-32 | 2026-11-04 02:10 | 后端 | 最小运行指标端点与交付文档 | `backend/app/core/metrics.py`、`backend/app/api/**`、`docs/**` | 仓库记录：全量 79 passed；覆盖率 91%（V2） | #59（`953342d`） | 指标只读；不接监控平台 |
| W-33 | 2026-11-04 02:24 | 后端 / 测试 | 只读目标审计查询与账号隔离 | `backend/app/api/routes/goals.py`、`backend/tests/api/**` | 仓库记录：81 passed；覆盖率 2177/199/91%（V2） | #60（`0ba3ca7`） | 审计 append-only；不做物理删除 |
| W-34 | 2026-11-04 02:30 | 后端 / 测试 | 备份/恢复演练证据与计划状态刷新 | `scripts/backup.ps1`、`scripts/restore.ps1`、`docs/testing/evidence/**` | 仓库记录：备份 115112 bytes；恢复 11 张表（V2） | #61（`8138476`） | 演练只在本机临时库；不证明生产可恢复 |
| W-35 | 2026-11-04 02:37 | 测试 | 可重跑 planner 评测与 mock 基线 | `backend/scripts/evaluate_planner.py`、`docs/testing/planner-eval-2026-11-04.md` | 仓库记录：82 passed；3 个 case 均 1.0；平均 0.09ms（V2） | #62（`e3dc4fa`） | 这是 mock/确定性基线，不是真实模型质量 |
| W-36 | 2026-11-04 02:49 | 测试 / 后端 | OpenAPI 路由集锁定与错误码表 | `backend/tests/test_openapi_contract.py`、`docs/design/api-skeleton.md` | 仓库记录：84 passed（V2） | #63（`68b8131`） | 路由集变化需同步更新测试与文档 |
| W-37 | 2026-11-04 02:59 | 后端 / 安全 | 修复 CSRF 常量导入、补安全负向测试 | `backend/app/core/security.py`、`backend/tests/api/test_security_negative.py` | 仓库记录：87 passed；`pip-audit` / `npm audit` 已跑（V2） | #64（`b336bc4`） | 安全审计仍非完整渗透；只做负向接口用例 |
| W-38 | 2026-11-04 03:04 | 前端 | 可访问性地标、空态/错误文案与重试 | `frontend/src/**` | 仓库记录：`npm run build` 2212 modules，19.55s（V2） | #65（`2660183`） | 未做屏幕阅读器人工走查 |
| W-39 | 2026-11-04 03:10 | 论文答辩 | 工程论文初稿与数字出处 | `docs/thesis/**` | 仓库记录：87 passed（V2） | #66（`e124a96`） | 待校方模板校准；真实模型章节留空 |
| W-40 | 2026-11-04 03:14 | 合并入口 | README 对齐与 30 分钟交接验证 | `README.md`、`docs/handoffs/**` | 文档-only；未记录命令输出（V3） | #67（`f4ccb9c`） | 交接验证是文档步骤，不是新人实跑记录 |
| W-41 | 2026-11-04 03:26 | 后端 / 测试 | 备份/恢复脚本与发布回滚 runbook | `scripts/backup.ps1`、`scripts/restore.ps1`、`docs/dev/release-and-rollback.md` | 仓库记录：87 passed；备份 67691 bytes / 124 项；恢复 11 张表（V2） | #68（`4cd4deb`） | 不覆盖现有库；失败即退出；未做生产演练 |
| W-42 | 2026-11-04 03:34 | 性能容量 | 本机关键端点延迟基线 | `backend/scripts/measure_latency.py`、`docs/testing/evidence/**` | 仓库记录：登录/创建目标/生成方案 p95 等已记录；未发现明显 N+1（V2） | #69（`2b195ff`） | 只本机单实例；不外推生产容量 |
| W-43 | 2026-11-04 03:41 | 测试 | 跨周、超长周期、跨时区、空目标、多任务边界 | `backend/tests/api/**` | 仓库记录：92 passed（V2） | #70（`2bad7d2`） | 边界覆盖不等于全组合；真实 UI 未走查 |
| W-44 | 2026-11-04 03:47 | 论文答辩 / 合并入口 | 论文与交付清单回填真实测试/延迟/边界数字 | `docs/thesis/**`、`docs/demo/delivery-checklist.md` | 文档-only；未记录命令输出（V3） | #71（`f43ac44`） | 后续 #75/#79 又补数字，需以最新为准 |
| W-45 | 2026-11-04 03:57 | 测试 | DST、闰日、跨年日历周用例 | `backend/tests/api/**` | 仓库记录：专项通过；全量在 #75 后为 102 passed（V2） | #72（`d6f52ba`） | 未发现代码问题；未新增索引 |
| W-46 | 2026-11-04 04:02 | 测试 | 单目标 315 任务的 stats/calendar 规模验证 | `backend/tests/api/**` | 仓库记录：stats 与 calendar 响应正常、数据一致；未改代码（V2） | #73（`3dc0d53`） | 315 是测试规模，不是生产容量承诺 |
| W-47 | 2026-11-04 04:11 | 后端 / 测试 | 并发重复确认丢失更新修复（`populate_existing=True`） | `backend/app/services/confirm.py` 或相关查询、`backend/tests/api/test_concurrency.py` | 仓库记录：并发用例通过；3 轮无重复应用（V2） | #74（`6a83ccb`） | 需在 #78 再压一轮跨目标/租约接管 |
| W-48 | 2026-11-04 04:48 | 合并入口 / 测试 | 边界、规模、并发证据与 E2E 状态回填 | `docs/testing/evidence/**`、`docs/ai/TASK_LEDGER.md`、`docs/thesis/**` | 仓库记录：102 passed；覆盖率 2177/197/91%；E2E 标 Not Verified（V2） | #75（`9ca1720`） | E2E 因容器无外网/Chromium 不完整保持 Not Verified |
| W-49 | 2026-11-04 05:24 | 前端 / 测试 | Vitest 单测：api client、adapter、store | `frontend/src/**/*.test.ts(x)`、`frontend/package.json`、`frontend/vitest.config.*` | 仓库记录：33 passed（V2） | #76（`3745809`） | 页面级覆盖在 #84 补齐 |
| W-50 | 2026-11-04 05:24 | 后端 / 合并入口 | ruff 与 mypy 质量门，仅类型修复 | `backend/pyproject.toml`、`backend/app/**` | 仓库记录：ruff/mypy 0 问题；全量 105 passed（V2） | #77（`9cdea69`） | 仅清真实问题；未改业务语义 |
| W-51 | 2026-11-04 05:27 | 测试 | 跨目标并发、租约过期接管、连续确认失败回滚 | `backend/tests/api/test_concurrency.py`、`_support.py` | 仓库记录：8 条用例 × 3 轮均 passed；2.90s / 2.83s / 2.68s（V2） | #78（`840eb34`） | 无死锁；生产/共享仍 BLOCK |
| W-52 | 2026-11-04 05:36 | 合并入口 | 前端测试、静态门、并发第二轮数字回填 | `docs/ai/TASK_LEDGER.md`、`docs/testing/coverage-baseline.md`、`docs/PROJECT_STATUS.md` | 文档-only；未记录命令输出（V3） | #79（`e2fc057`） | 状态页快照仍未追到 #90 |
| W-53 | 2026-11-04 05:40 | 测试 / 合并入口 | 修正 per-file Vitest 计数与测试策略状态 | `docs/testing/**`、`docs/ai/TASK_LEDGER.md` | 文档-only；未记录命令输出（V3） | #80（`7e38d86`） | 后续 #84 页面测试又增加计数 |
| W-54 | 2026-11-04 05:55 | 后端 / 前端 | R2 目标编辑接口与详情页编辑弹窗 | `backend/app/api/routes/goals.py`、`backend/app/schemas/goals.py`、`frontend/src/pages/GoalDetailPage.tsx`、`backend/tests/api/**` | 仓库记录：全量 109 passed（V2） | #81（`ecde4ff`） | 服务端目标筛选仍低优先待办 |
| W-55 | 2026-11-04 06:05 | 后端 / 前端 | 任务列表逾期/临期/受阻提醒 | `backend/app/api/routes/goals.py`、`backend/app/schemas/goals.py`、`frontend/src/pages/TasksPage.tsx`、`backend/tests/api/**` | 仓库记录：全量 109 passed（V2） | #82（`aa8058e`） | 后台主动推送属明确非目标，未做 |
| W-56 | 2026-11-04 06:12 | 后端 / 前端 | 目标详情只读审计变更历史 | `backend/app/api/routes/goals.py`、`frontend/src/pages/GoalDetailPage.tsx`、`backend/tests/api/**` | 仓库记录：全量 109 passed（V2） | #83（`de30899`） | 方案历史/拒绝历史界面仍未落地 |
| W-57 | 2026-11-04 06:25 | 前端 / 测试 | 6 个页面、19 条 Vitest + Testing Library 用例 | `frontend/src/pages/**/*.test.tsx`、`frontend/vitest.config.*` | 仓库记录：新增 19 条；前端总 52 passed；CI 通过（V2） | #84（`2a00562`） | `testTimeout` 调至 20s；页面交互仍未人工 UI 走查 |
| W-58 | 2026-11-04 06:39 | 产品 / 合并入口 | R1–R12 缺口对照表与数字回填 | `docs/ai/requirements-gap-audit.md`、`docs/ai/TASK_LEDGER.md`、`docs/PROJECT_STATUS.md` | 文档-only；未记录命令输出（V3） | #85（`1b49f3b`） | 仪表盘/看板/方案历史/会话仍进行中 |
| W-59 | 2026-11-04 07:04 | 后端 / 前端 | 任务字段级编辑（期限/优先级/预计/完成条件） | `backend/app/api/routes/tasks.py`、`backend/app/schemas/tasks.py`、`frontend/src/pages/TasksPage.tsx`、`backend/tests/api/test_tasks_execution.py` | 仓库未记录全量命令输出；契约见 `D-2026-11-04-36`（V3） | #86（`5dfe79e`） | 需补真实命令输出；不编辑 `title/stageId/goalId`、不删除任务 |
| W-60 | 2026-11-04 07:13 | 产品 | 用户需求追溯与文档漂移登记 | `docs/ai/USER_REQUIREMENTS_REGISTER.md` | 文档-only；未记录命令输出（V3） | #87（`3daa694`） | B-07/A-03 已登记 pro-components 与多 Agent 形式化问题 |
| W-61 | 2026-11-04 07:31 | 产品 | R1–R12 全部改为范围内并标注负责线 | `docs/ai/requirements-gap-audit.md` | 文档-only；未记录命令输出（V3） | #88（`67a537b`） | 引用 `acceptance-criteria.md`，但该文件仍未合入 |
| W-62 | 2026-11-04 07:31 | 测试 | 核心闭环防御端到端 API 测试 | `backend/tests/api/_support.py`、`backend/tests/api/test_core_loop_defense.py` | 新增 501 行测试；仓库未记录运行输出（V3） | #89（`12b0abd`） | 需补 CI/本地执行输出；测试 PR 未附通过数 |
| W-63 | 2026-11-04 07:31 | 产品 | 答辩一页纸产品叙事与 R1–R12 功能地图 | `docs/acceptance/defense-product-narrative.md` | 文档-only；未记录命令输出（V3） | #90（`0caf6b0`） | 答辩数字需与 #75/#79 最新回填对齐 |
| W-64 | 2026-11-04 07:34 | 后端 / 开源研究 / 合并入口 | OSS 复用审计入库、provider `tenacity` 重试与测试 | `docs/ai/oss-reuse-audit.md`、`backend/app/services/providers.py`、`backend/pyproject.toml`、`backend/tests/test_planning_provider.py`、`docs/ai/DECISIONS.md`、`docs/ai/TASK_LEDGER.md` | 合入提交未附命令输出；仓库仅记录变更（V3） | #91（`ea65322`） | `tenacity` 许可证与必要性需在台账补说明；审计正文由合并入口写入，开源线不再走建议稿 |
| W-65 | 2026-11-04 07:41 | 前端 | 仪表盘读取真实 per-goal stats | `frontend/src/pages/DashboardPage.tsx`、`DashboardPage.test.tsx` | 无 `npm test` / build 输出（V3） | #92（`1e37ccb`） | 需补前端测试与构建输出；与 R10 完成判据逐条对照 |
| W-66 | 2026-11-04 07:41 | 文档总编（架构） | 真实架构图、边界不变式、ADR-0006～0012、单机生产级设计 | `docs/architecture.md`、`docs/decisions/0006`～`0012`、`docs/design/architecture-consistency-audit.md`、`docs/design/production-readiness.md` | 文档-only；无命令输出（V3） | #98（`0fdb733`） | ADR 范围未同步到 `AGENT_ROLES.md`/台账；生产/共享仍 BLOCK |
| W-67 | 2026-11-04 07:42 | 产品 | R1–R12 可验收口径与非目标替代方案 | `docs/acceptance/acceptance-criteria.md` | 文档-only；无命令输出（V3） | #93（`bf003de`） | `docs/product-acceptance` 分支仍保留同内容提交 `cd3c267`，需确认后清理 |
| W-68 | 2026-11-04 07:42 | 演示验收 | 8 分钟演示脚本（Mock 与真实接口两版） | `docs/demo/defense-8min-script.md` | 文档-only；无命令输出（V3） | #95（`6fdb9c2`） | 脚本内命令与当前接口需在答辩前复跑 |
| W-69 | 2026-11-04 07:42 | 演示验收 | 答辩 15 问 FAQ 与风险回答 | `docs/demo/defense-faq.md` | 文档-only；无命令输出（V3） | #97（`d673bbb`） | FAQ 数字需与 #75/#79 最新回填一致 |
| W-70 | 2026-11-04 07:43 | 前端（设计子流） | 视觉方向、antd 6 Token、8 页规格、10 组件规格、验收清单 | `docs/design/05-visual-direction-and-tokens.md`、`06-page-specifications.md`、`07-component-specifications.md`、`08-motion-and-feedback.md`、`09-frontend-acceptance-checklist.md`、`docs/design/ui-preview/index.html` | 文档-only；无命令输出（V3） | #101（`5cb47c9`） | `docs/ui-visual-system` 分支同内容提交 `b1c3193` 仍在；工作树有 1 项未提交修改 |
| W-71 | 2026-11-04 07:44 | 开源研究 | OSS 研究、采用矩阵、架构对比、依赖替换 | `docs/research/architecture-comparison.md`、`dependency-replacement.md`、`oss-adoption-matrix.md`、`similar-projects.md` | 文档-only；无命令输出（V3） | #100（`06b4b4b`） | `reference-projects-2026-11.md` 的 pro-components 候选仍与前端禁令冲突 |
| W-72 | 2026-11-04 07:56（在办） | 后端 / 合并入口 | R5 规划轨迹：planning、entities、迁移 0005、设计文档与 4 个测试文件 | `backend/app/api/routes/planning.py`、`entities.py`、`schemas/proposals.py`、`services/providers.py`、`tests/api/test_health.py`、`test_openapi_contract.py`、`test_planning_proposals.py`、`tests/test_planning_provider.py`、`docs/design/api-skeleton.md`、新增 `alembic/versions/0005_planning_trace.py`、`docs/design/05-planning-trace.md`（2026-11-04 改名 `10-planning-trace.md`） | 未提交/未合入；未提供测试输出（V4） | 工作树 `feat/backend-r5-planning-trace`，HEAD `ea65322`，11 项未提交 | 与数据线 `entities.py`/迁移编号冲突；测试文件需测试线授权；`05-*` 编号与 #101 冲突 |
| W-73 | 2026-11-04 07:56（在办） | 前端 | 主题 Token、深色模式与编辑式布局 | `frontend/src/components/AppShell.tsx`、`PageContainer.tsx`、`frontend/src/index.css`、`theme.tsx`、`theme.test.tsx` | 未提交/未合入；未提供 `npm test` / build 输出（V4） | 工作树 `feat/frontend-theme`，HEAD `c4f8c07`（含合并 `main`），5 项未提交 | 需补测试与构建输出；与 D-08 文档保持一致 |
| W-74 | 2026-11-04 07:56（在办） | 后端（基础设施子流） | 单机编排分档 core/cache/edge/storage/worker 与可观测性栈 | `docker-compose.yml`、`infra/grafana/**`、`infra/loki/**`、`infra/prometheus/**`、`infra/promtail/**` | 未提交/未合入；未验证（V4） | 工作树 `infra/stack-single-host`，HEAD `50715fe`，4 项未提交；另有同 SHA 分支 `infra/stack-observability` | 合并入口需确认唯一分支名；不写生产地址；不删卷 |
| W-75 | 2026-11-04 07:56（在办） | 数据模型 / 后端 | 会话/轨迹表设计、ORM、迁移与约束测试 | `docs/design/02-data-model.md`、`backend/app/models/entities.py`、`backend/tests/db/test_schema_constraints.py`、`backend/tests/api/test_health.py`、删除 `0005_agent_sessions_traces.py`、新增 `0006_agent_sessions.py` | 未提交/未合入；未验证（V4） | 工作树 `data/model-docs-and-missing-entities`，HEAD `fb4e35d`，3 个提交 + 6 项未提交 | 只保留设计文档；ORM/迁移交后端；迁移编号与后端 R5 冲突；已提交的 `scripts/seed/seed_demo.py` 属 C-09 |
| W-76 | 2026-11-04 07:56（在办） | 安全合规 / 后端 | 鉴权/CSRF 加固、提案路由加固、安全负向测试与审查报告 | `backend/app/core/security.py`、`backend/app/api/routes/auth.py`、`proposals.py`、`backend/tests/security/**`、安全报告与证据 | 未提交/未合入；未验证（V4） | 工作树 `security/hardening-audit`，HEAD `0ed8b6e`，工作树干净 | 业务代码交后端；安全线保留报告与 `backend/tests/security/**`；`docs/security/**` 尚未在 `main` 建立 |
| W-77 | 2026-11-04 07:56（在办） | 测试质量 | 规划隔离、超时、非法模型输出、核心闭环与重复竞争 | `backend/tests/api/_support.py`、`test_error_inventory.py`、`test_core_loop_defense.py`、`test_concurrency.py`、`docs/testing/**` | 未合入；未提供本轮运行输出（V4） | 分支 `test/quality-defense-suite` ref `8127893`（3 个提交），工作树 HEAD `06b4b4b`（不一致） | 先统一 HEAD；`planning.py` 1 行改动交后端；测试 PR 只留测试与文档 |
| W-78 | 2026-11-04 07:56（在办） | 演示验收 / 测试 | 演示 8 分钟流程、重置/填充脚本、答辩证据 | `scripts/demo-up.ps1`、`demo-seed.ps1`、`demo-seed-data.json`、`demo-reset.ps1`、`docs/testing/evidence/2026-11-defense/**` | 未提交/未合入；未验证（V4） | 工作树 `demo/rehearsal-defense`，HEAD `3daa694`，5 项未提交 | 证据改放 `docs/demo/evidence/**`；重置脚本先列出将删数据；不碰开发库/卷 |
| W-79 | 2026-11-04 07:56（在办） | 论文答辩 | 论文 Word、答辩幻灯片、8 分钟讲稿与图表 | `docs/thesis/**`，提交中含 `docs/demo/**` | 未合入；未验证（V4） | 工作树 `docs/thesis-deliverable`，HEAD `8756102`，1 个提交，工作树干净 | 只保留 `docs/thesis/**`；`docs/demo/**` 交演示线；数字回到 #75/#79 出处 |
| W-80 | 2026-11-04 07:56（在办） | 文档总编（架构） | 术语表、编辑一致性报告、跨线文档修正 | `docs/glossary.md`、`docs/EDITORIAL_REPORT.md`，提交 `83a06f1` 含 `docs/00-project-brief.md`、`docs/ai/prompts/planner-v1.md`、`docs/design/02-data-model.md`、`docs/design/api-and-data-model-change-checklist.md`、`docs/testing/**`、`docs/thesis/**` | 未合入；未验证（V4） | 工作树 `docs/editorial-consistency`，HEAD `7e6b159`，4 个提交，工作树干净 | 跨线修改拆成建议清单交 owner；本分支只保留 D-04/P-06 路径 |
| W-81 | 2026-11-04 07:56（在办） | 性能容量 | 规模数据、压测脚本与延迟容量结论 | `backend/app/api/routes/goals.py`、新增 `backend/scripts/perf_bench.py`、`backend/scripts/seed_scale_data.py` | 未提交/未合入；未验证（V4） | 工作树 `perf/baseline-scale-and-capacity`，HEAD `3daa694`，2 项未提交 | `goals.py` 交后端；补 `docs/testing/performance/**`；只报本机实测 |

## 4. 未验证项与阻塞清单

| 编号 | 项 | 状态 | 原因 | 解除条件 | 证据位置 |
| --- | --- | --- | --- | --- | --- |
| N-01 | api 模式浏览器 UI 写入走查 | Not Verified | API 会话/CSRF 注入浏览器被租户策略拒绝；未绕过 | 允许会话注入或人工点检 | `docs/testing/evidence/` 对应包；GR-T-046 |
| N-02 | 前端端到端全链路 | Not Verified | 容器内 Chromium 包不完整，宿主无法访问容器服务 | 可下载完整浏览器或提供可访问环境 | #75 证据包 |
| N-03 | 真实模型 provider 质量 | Not Verified | 无真实 key；只用 mock/deterministic 基线 | 配置 key 后跑真实生成/拒绝/确认 | `docs/ai/MODEL_PROVIDER_SETUP.md`；#46/#62 |
| N-04 | 生产/共享环境部署与正式迁移 | BLOCK | 用户书面保持 BLOCK | 用户授权并指定环境 | `GOVERNANCE.md` §9；D-2026-11-03-10/-16 |
| N-05 | 闸 4 人工 UI 点检 | 条件关闭 | 用接口级证据替代，未做人工点检 | 人工走查后追加“已人工复核” | #48；`GATE_CLOSURE_ROADMAP.md` |
| N-06 | P1 整体关闭 | 未宣布关闭 | 仅单项复核；决定权属用户 | 用户裁定 | P1 三态表；D-16 |
| N-07 | 完整业务联调验收 | 未签署 | 证据未齐；部分写入走查受限 | 用户验收口径 + 证据 | `PROJECT_STATUS.md` §4.3 |
| N-08 | #86 全量测试输出 | 仓库未记录 | PR 描述/台账未贴命令 | 补跑并回填 | `TASK_LEDGER.md` GR-T；日志 W-59 |
| N-09 | #89 测试执行输出 | 仓库未记录 | 只记录新增 501 行测试 | 补本地/CI 输出 | 日志 W-62 |
| N-10 | 数据线 0005/0006 迁移 | 未验证/未合入 | WIP；迁移编号与后端 R5 冲突；路径越界 | 后端接管并跑迁移可逆 | 日志 W-75 |
| N-11 | 安全线业务代码加固 | 未验证/未合入 | 已提交但未合入；业务代码路径越界 | 后端落地 + 安全复核 | 日志 W-76 |
| N-12 | 论文线跨文档修改 | 未验证/未合入 | WIP，且越界到 `docs/demo/**` | owner 采纳或拒绝 | 日志 W-79 |
| N-13 | #91–#101 共 8 个已合入 PR 的运行输出 | 仓库未记录 | 8 个 PR 描述/文档未贴命令与通过数 | 合并入口统一回填，或按 V3 保持 | 日志 W-64～W-71 |
| N-14 | 测试工作树 HEAD 与分支 ref 一致性 | 未确认 | ref `8127893`，工作树 HEAD `06b4b4b` | 测试线确认唯一待审 HEAD 并推送 | 日志 W-77 |
| N-15 | 性能线 `goals.py` 改动 | 未验证/未合入 | WIP，且属后端路径 | 后端确认或拒绝；补性能文档 | 日志 W-81 |
| N-16 | 文档总编线跨线修改 | 未验证/未合入 | 4 个提交中含 10 个他线文件 | 拆成建议清单，由 owner 采纳 | 日志 W-80 |

## 5. 统计

| 指标 | 数值 | 说明 |
| --- | --- | --- |
| 时间线条目 | 81 | W-01～W-81；早期 PR #2–#16 按任务合并为 W-01～W-04 |
| 已合入 PR 覆盖 | #2–#101 | 部分早期 PR 合并记录；`main` 快照 `06b4b4b` |
| 证据等级 V1 | 0 | 本批治理记录未复跑测试；不冒充实测 |
| 证据等级 V2 | 41 | 引用台账/状态页/证据包中的真实历史输出 |
| 证据等级 V3 | 30 | 文档-only 或仓库无命令输出；含 #91–#101 |
| 证据等级 V4 | 10 | 工作树/分支在办，未验证、未合入 |
| 未验证/阻塞项 | 16 | 见 §4；生产/共享仍 BLOCK |
| 已确认路径级冲突 | 13 | 见 `MULTI_AGENT_ORG.md` §7.1 X-01～X-13 |
| 已确认文档缺失/漂移 | 14 | 见 `MULTI_AGENT_ORG.md` §7.2 G-01～G-14 |

## 6. 追加规则

1. 新条目追加到 §3 表格末尾，编号顺延；不改旧条目。
2. 旧条目有错时，新增一条“更正 W-xx”并引用原编号；不直接覆盖。
3. 每个 PR 合入后，由作者补一条；合并入口在更新 `TASK_LEDGER.md` 时检查本表是否缺条目。
4. 日志不替代 `docs/testing/evidence/`；命令输出较长时，证据包放证据目录，日志写路径与关键数字。
5. 涉及密钥、会话、生产地址的内容不写入日志；只写变量名与验证步骤。
