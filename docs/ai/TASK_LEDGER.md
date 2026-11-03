# GoalRoute 任务台账

> 状态：Git 内的任务台账（2026-11-03 起）。替代已停用的 Notion 任务板。
> 维护者：程序总负责人。规则变更走 PR；台账更新也走 PR。
> 事实源：本台账只记录任务状态，不反向修改需求、架构、契约或闸门。`main` 合并事实优先于本表文字。

## 1. 使用规则

1. 每个任务有唯一 ID；跨文件引用只用 ID，不改写 ID。
2. 状态只用五个词：**待办 / 在办 / 待审 / 已合入 / 阻塞**。
3. `待审` 分两种，必须写清：`待审（主 Agent）` 与 `待审（用户）`。
4. `已合入` 必须写 PR 编号；没有 PR 的只有 Issue 关闭记录，需注明。
5. `阻塞` 必须写阻塞 ID（`BLOCK-01`～`BLOCK-04`）或待定决策 ID（`U-xx`）。
6. 最近更新日期按 Asia/Shanghai 日历日。
7. 不确定的事实标 `待确认`，不编造 PR、提交或完成状态。
8. 本台账建立时 `main` 为 `fd0ec5b`（PR #17 squash）；本轮写入时为 `f6ca187`（PR #28 squash，2026-11-03）。之后以 `git rev-parse HEAD` 与 GitHub `main` 为准。

## 2. 任务表

| 任务 ID | 角色 | 任务 | 状态 | 对应 PR | 闸门 | 验收标准 | 最近更新 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **GR-T-001** | 程序总负责人 | 企业级流程与站立规则入库（GOVERNANCE / ENGINEERING_FLOW / AGENT_ROLES / DOC_SET / PROJECT_STATUS / AGENTS / README） | 已合入 | [#5](https://github.com/TianhuaYuan/GoalRoute/pull/5) | ALLOW | 文档齐全；闸门表与决策日志 §6 一致；无业务代码 | 2026-11-03 |
| **GR-T-002** | 后端 / 程序总负责人 | API 骨架、API 变更模板与检查清单、§5.2 有条件确认 | 已合入 | [#2](https://github.com/TianhuaYuan/GoalRoute/pull/2) / [#3](https://github.com/TianhuaYuan/GoalRoute/pull/3) / [#8](https://github.com/TianhuaYuan/GoalRoute/pull/8) | ALLOW | 只写设计文档；不注册业务路由；Confirm Apply 仍 BLOCK | 2026-11-03 |
| **GR-T-003** | 产品文档 | 需求缺口、需求/验收模板、任务板/Issue 对齐说明（历史） | 已合入 | [#4](https://github.com/TianhuaYuan/GoalRoute/pull/4) / [#13](https://github.com/TianhuaYuan/GoalRoute/pull/13) | ALLOW | 需求句子可追溯到 R1–R12；未批准项保持待定 | 2026-11-03 |
| **GR-T-004** | 测试 | 测试策略、验收清单、R 核心用例基线 | 已合入 | [#6](https://github.com/TianhuaYuan/GoalRoute/pull/6) / [#12](https://github.com/TianhuaYuan/GoalRoute/pull/12) | ALLOW | 用例执行标 Pending 或 Not Verified；未声称通过 | 2026-11-03 |
| **GR-T-005** | 前端 / 产品文档 | 前端界面套件与 2026-11-13 Mock 信息架构 | 已合入 | [#7](https://github.com/TianhuaYuan/GoalRoute/pull/7) | ALLOW | 技术栈符合 ADR-0001 D2；Mock 边界写清 | 2026-11-03 |
| **GR-T-006** | 后端 | ALLOW FastAPI 工程壳（仅 `/health`、`/api/v1/health`、`/api/v1/ready`） | 已合入 | [#9](https://github.com/TianhuaYuan/GoalRoute/pull/9) / [#10](https://github.com/TianhuaYuan/GoalRoute/pull/10) | ALLOW | 无业务路由、无正式 Alembic；`pytest` 通过（创建台账时本机 5 passed） | 2026-11-03 |
| **GR-T-007** | 前端 | ALLOW 前端 Mock 骨架与 antd 6 修正 | 已合入 | [#11](https://github.com/TianhuaYuan/GoalRoute/pull/11) / [#15](https://github.com/TianhuaYuan/GoalRoute/pull/15) | ALLOW | antd 6；无 `@ant-design/pro-components`；Mock 不是正式业务证据 | 2026-11-03 |
| **GR-T-008** | 程序总负责人 | 治理与交接改为稳定角色标题；程序总负责人交接快照 | 已合入 | [#14](https://github.com/TianhuaYuan/GoalRoute/pull/14) / [#16](https://github.com/TianhuaYuan/GoalRoute/pull/16) | ALLOW | 只用角色标题；不写聊天 Agent id 或显示名 | 2026-11-03 |
| **GR-T-009** | 程序总负责人 | 刷新 `main` 快照与已入库资产说明 | 已合入 | [#17](https://github.com/TianhuaYuan/GoalRoute/pull/17) | ALLOW | 状态文字与当时 `main` 一致；不改闸门 | 2026-11-03 |
| **GR-T-017** | 程序总负责人 / 设计角色 | 对齐 `architecture.md` §10 与正式基线状态 | 已合入 | [#19](https://github.com/TianhuaYuan/GoalRoute/pull/19) | ALLOW | 只改架构状态句；不改已接受 ADR 或技术基线 | 2026-11-03 |
| **GR-T-018** | 后端（设计角色）/ 程序总负责人 | 汇总设计 P1 关闭缺口与证据责任（I-01～I-09、U-04/U-06/U-12） | 已合入 | [#20](https://github.com/TianhuaYuan/GoalRoute/pull/20) | ALLOW | 只做评审输入；不标 P1 关闭、不解除 BLOCK | 2026-11-03 |
| **GR-T-019** | 程序总负责人 | 更新本轮状态与开放 PR 事实 | 已合入 | [#22](https://github.com/TianhuaYuan/GoalRoute/pull/22) | ALLOW | 状态与写入点 `main`、开放 PR 一致；不改闸门 | 2026-11-03 |
| **GR-T-010** | 产品文档 | 2026-11-13 原型演示脚本与 R1–R12 追踪 | 已合入 | [#18](https://github.com/TianhuaYuan/GoalRoute/pull/18) | ALLOW | 步骤与现有路由一致；模拟确认只改浏览器演示事实；R1–R12 有覆盖结论 | 2026-11-03 |
| **GR-T-020** | 测试 | 刷新测试基线与 11-13 原型走查脚本 | 已合入 | [#21](https://github.com/TianhuaYuan/GoalRoute/pull/21) | ALLOW | 用例可追溯 R 编号；未执行项标 Pending/Not Verified；不声称正式业务通过 | 2026-11-03 |
| **GR-T-021** | 前端 | 打磨 11-13 原型 Mock 主流程可演示性 | 已合入 | [#23](https://github.com/TianhuaYuan/GoalRoute/pull/23) | ALLOW（Mock） | antd 6、无 pro-components；`npm run build` 成功；Mock 边界写清；不接正式写入 | 2026-11-03 |
| **GR-T-022** | 程序总负责人 | 清理 Notion 残留引用（`README.md`、`docs/design/api-and-data-model-change-checklist.md` T4；历史 handoffs 不改） | 已合入 | [#26](https://github.com/TianhuaYuan/GoalRoute/pull/26) | ALLOW | 两处不再把 Notion 当当前事实源；历史文件保留原文并标明历史 | 2026-11-03 |
| **GR-T-023** | 程序总负责人 | 清理已完全合入的远端分支，保留三个开放分支与 `main` | 已合入 | [#24](https://github.com/TianhuaYuan/GoalRoute/pull/24) | ALLOW | 只删已合并且无开放 PR 的分支；不删未合并分支、不强推、不改历史 | 2026-11-03 |
| **GR-T-024** | 前端 | 日历快捷入口标注「可选桩」（`GoalDetailPage.tsx`，对齐 `docs/design/frontend-ia.md` §3） | 待办 | 无 | ALLOW | 入口文案或 README 明示可选桩；不影响主流程 | 2026-11-03 |
| **GR-T-025** | 前端 | 对齐三视图文案与「去执行记录记一笔」动作语义（`PlanningPage.tsx`） | 待办 | 无 | ALLOW | 文案改为「三个入口都基于同一份已确认任务」 | 2026-11-03 |
| **GR-T-026** | 前端 | `ProposalDiffView` 的 columns 后置 `useMemo` | 待办 | 无 | ALLOW | 行为不变；差异表体量增大时再优化 | 2026-11-03 |
| **GR-T-027** | 前端 | 走查缺陷 D-01：执行记录列表「记录时间」渲染 ISO 字符串 | 待审（用户） | [#29](https://github.com/TianhuaYuan/GoalRoute/pull/29) | ALLOW（仅显示） | 该列显示 `YYYY-MM-DD HH:mm`；`npm run build` 通过；不改数据与接口 | 2026-11-03 |
| **GR-T-028** | 前端 | 走查缺陷 D-02：antd 6.6.8 报 `List` 已弃用（建议 `Listy`） | 待办 | 无 | ALLOW（仅视觉组件） | 节点前不迁移；迁移时保持视觉与交互等价，`npm run build` 通过 | 2026-11-03 |
| **GR-T-029** | 前端 | 走查缺陷 D-03：`/favicon.ico` 404（`index.html` 未声明图标） | 待办 | 无 | ALLOW | 声明图标后页面加载无该 404；不影响主流程 | 2026-11-03 |
| **GR-T-030** | 后端 / 程序总负责人 | 本机开发环境四闸开启与数据库基线改 PostgreSQL 16 的落地（Docker 编排、容器内迁移与测试） | 已合入 | [#32](https://github.com/TianhuaYuan/GoalRoute/pull/32) | BLOCK-01（仅本机开发开启） | Docker Desktop 可用；`postgres:16` 容器 healthcheck `healthy`；`alembic upgrade head` → `0001_baseline`；`pytest` 6 passed；前端 `npm ci` + `npm run build` 通过；命令写入 `docs/dev/docker.md` | 2026-11-03 |
| **GR-T-031** | 产品文档 | 11-13 范围排除看板（写入 `DECISIONS.md` 与演示脚本口径） | 已合入 | [#31](https://github.com/TianhuaYuan/GoalRoute/pull/31) | ALLOW | 看板不出现在 11-13 验收清单；不因缺看板判节点未完成 | 2026-11-03 |
| **GR-T-032** | 程序总负责人 | U-04/U-06/U-12/U-13 实施参数定稿 | 已合入 | [#31](https://github.com/TianhuaYuan/GoalRoute/pull/31) | ALLOW | 取值、依据、影响面成文；U-04/U-06 验证仍 `PENDING_VALIDATION`；U-05 未动 | 2026-11-03 |
| **GR-T-033** | 程序总负责人 / 测试 | P1 关闭证据逐条核对（I-01～I-09） | 已合入 | [#31](https://github.com/TianhuaYuan/GoalRoute/pull/31) | ALLOW | 只按 `main` 可指认产物判定；缺证据保持 `NOT READY` | 2026-11-03 |
| **GR-T-034** | 后端（设计角色） | 补齐 `docs/design/02-data-model.md` 与 `03-agent-runtime.md` 正文（I-05 等设计缺口） | 已合入 | [#33](https://github.com/TianhuaYuan/GoalRoute/pull/33) | BLOCK-01（本机开发已开启） | 依据 Contract v0.1/ADR/U 项落笔；不新增公共状态或错误码；未验证项标 `PENDING_VALIDATION` | 2026-11-03 |
| **GR-T-035** | 后端 | 首个业务迁移 `0002_business_schema` + ORM 模型 + 真实库约束测试 | 已合入 | [#34](https://github.com/TianhuaYuan/GoalRoute/pull/34) | BLOCK-01（本机开发已开启） | 容器内升降级通过；13 passed；生产/共享环境仍 BLOCK | 2026-11-03 |
| **GR-T-036** | 后端 | 认证 Session/CSRF + 目标只读与创建接口 + `0003_goal_completion_criteria` | 已合入 | [#35](https://github.com/TianhuaYuan/GoalRoute/pull/35) | BLOCK-01（本机开发已开启） | U-13 参数；认证/目标接口不在冻结 Contract；业务路由先 401 后 CSRF；24 passed | 2026-11-03 |
| **GR-T-037** | 后端 | 生成尝试与 Proposal 持久化（`051` §5 契约路径） | 已合入 | [#36](https://github.com/TianhuaYuan/GoalRoute/pull/36) | BLOCK-02（仅本机开发开启） | 确定性 dev planner；条件 UPDATE 保存闸门；同 id 重放/冲突；`alembic current` = 0003；`test_planning_proposals.py` 8 passed | 2026-11-03 |
| **GR-T-038** | 后端 | Confirm Apply 真实落库与回读（幂等、租约、崩溃恢复、并发） | 已合入 | [#36](https://github.com/TianhuaYuan/GoalRoute/pull/36) | BLOCK-03（仅本机开发开启） | 60s 租约不续租；`pg_try_advisory_xact_lock` 终止证明；`INTERRUPTED_UNCERTAIN`/`FAILED_ROLLED_BACK`/`202 RESULT_PENDING_CHECK`；`test_confirm.py` 9 passed；容器内全量 41 passed | 2026-11-03 |
| **GR-T-039** | 前端 | 数据源开关（`VITE_DATA_SOURCE`）+ 真实 API 接入（登录/目标/方案/确认） | 已合入 | [#37](https://github.com/TianhuaYuan/GoalRoute/pull/37) | BLOCK-01（仅本机开发开启） | 默认 mock，11-13 演示不变；mock 与 api 两种模式 `npm run build` 均通过；用真实 Proposal DTO 跑前端 adapter → 4 条命令 → confirm 200 APPLIED、重放 `replayed=true`、读回 1 阶段/3 任务；任务状态与执行记录在 api 模式只读并标注；浏览器走查（api 模式）注册登录 → 新建目标 → 生成待审方案 → 确认应用 PASS，真库 `revision 1→2`、1 阶段/3 任务 | 2026-11-03 |
| **GR-T-040** | 程序总负责人 | 台账一致性：GR-T-036/037/038 更正为已合入并补 PR 编号 | 已合入 | [#39](https://github.com/TianhuaYuan/GoalRoute/pull/39) | ALLOW | 只改状态与 PR 列；不动验收口径与闸门 | 2026-11-03 |
| **GR-T-041** | 后端（设计） | 任务状态与执行记录写入的契约缺口说明与草案（DEC-01～DEC-07 待裁定） | 已合入 | [#40](https://github.com/TianhuaYuan/GoalRoute/pull/40) | BLOCK-01（仅本机开发开启） | 引用契约原文；不注册路由、不写代码、不新增冻结错误码；未裁定项保持不实现 | 2026-11-03 |
| **GR-T-042** | 测试 / 前端 | 11-13 集成预演（mock 与 api 各一次）与证据包 | 已合入 | [#41](https://github.com/TianhuaYuan/GoalRoute/pull/41) | ALLOW（Mock）；BLOCK-01（api 仅本机开发） | 首轮 Mock 7 步 PASS、P-08～P-11 未复跑如实标注；API 链路 `201→200→409→200`、`APPLIED sv-2`、读回 1 阶段/3 任务；任务状态与执行记录按契约保持只读 | 2026-11-03 |
| **GR-T-043** | 后端 / 程序总负责人 | DEC-01～DEC-07 代决落档 + 任务状态与执行记录写入（`PATCH /tasks/{id}`、`POST`/`GET /tasks/{id}/execution-logs`） | 已合入 | [#42](https://github.com/TianhuaYuan/GoalRoute/pull/42) | BLOCK-01（仅本机开发开启） | `D-2026-11-03-13` 含生效日期/范围/撤销条件；迁移 `0004` 三个可空列 + 部分唯一索引，不建新表；错误码沿用既有信封；真库 pytest `43 passed`；真实响应 `200/201/200/409/400/422` 已留证；自审修复执行记录 GET 的 CSRF 依赖 | 2026-11-03 |
| **GR-T-044** | 前端 / 测试 | api 模式接两个写入；mock 执行页去掉「记录时间」必填并复跑 P-08～P-11 | 已合入 | [#42](https://github.com/TianhuaYuan/GoalRoute/pull/42) | ALLOW（Mock）；BLOCK-01（api 仅本机开发） | Mock 单次 batch 全流程 PASS、11 张新截图；`tsc -b && vite build` 通过；命令字段未裁剪 | 2026-11-03 |
| **GR-T-045** | 测试 / 程序总负责人 | 本地开发库 `probe-*` 探针残留清理（含一次 `probe-ui-*`） | 已完成（不入库） | — | 仅本机开发库 | 删前 SELECT：3 用户 / 3 目标 / 9 任务 / 3 阶段 / 3 方案 / 3 计划尝试 / 3 确认执行 / 2 日志 / 18 审计 / 3 会话；同事务 DELETE 计数逐一对应；删后 `probe_users_left=0`，总量 `11/12/21/0`；未动其他数据与卷 | 2026-11-03 |
| **GR-T-046** | 测试 | api 模式浏览器内写入走查（P-07/P-08） | **Not Verified** | — | BLOCK-01 | 卡在会话注入：API 登录取会话/CSRF 后导出 `--state`，`agent-browser --state` 被租户策略拒绝（禁止物化/复用含会话与 CSRF cookie 的浏览器状态）；未绕过、未以截图冒充；证据包已标注 `Not Verified` | 2026-11-03 |
| **GR-T-047** | 后端 / 程序总负责人 | 可插拔 plan provider（mock / 确定性 / OpenAI 兼容）、结构化校验、失败回退、prompt 与评测集入库 | 已合入 | [#46](https://github.com/TianhuaYuan/GoalRoute/pull/46) | ALLOW（本机开发；无 key 用 mock） | `pytest tests/test_planning_provider.py -q` → `14 passed`；全量 `57 passed`；`MODEL_PROVIDER=openai` 缺 key 时回退确定性 planner，提案 summary 记 `provider=deterministic(fallback=...)`；key 仅 `.env` | 2026-11-03 |
| **GR-T-048** | 测试 / 后端 | 生成生命周期与确认恢复证据：取消收敛、租约接管、截止超时、终止持锁连接 | 已合入 | [#47](https://github.com/TianhuaYuan/GoalRoute/pull/47) | 本机开发（BLOCK-01/03 已开启） | `test_planning_proposals.py` 11 passed（新增 3 个收敛用例 + provider 摘要断言）；`test_confirm.py` 10 passed（新增 `pg_terminate_backend` 后锁释放并收敛 `FAILED_ROLLED_BACK`）；专项 5 passed | 2026-11-03 |
| **GR-T-049** | 程序总负责人 | 四道闸路线图、P1 三态复核与代审签字（`GATE_CLOSURE_ROADMAP.md` / `p1-closure-gaps.md` §10 / `DECISIONS.md` D-16） | 已合入 | [#47](https://github.com/TianhuaYuan/GoalRoute/pull/47) | ALLOW | 闸 1～3 签「已关闭（本机开发）」；闸 4 待证据；P1 单项 7 关闭 / 2 需拍板 / 2 系列待证据；生产不签 | 2026-11-03 |
| **GR-T-050** | 程序总负责人 | 闸 4 代决签：接口级证据替代 UI 走查（条件关闭），同步路线图/证据包/状态页 | 已合入 | [#48](https://github.com/TianhuaYuan/GoalRoute/pull/48) | ALLOW（依用户「继续做，不要停下来等」授权，`D-2026-11-04-01`） | 记录与证据包显式写「替代证据、未做人工 UI 点检」；不表述为完成 UI 联调；生产/共享仍 BLOCK；人工点检后追加「已人工复核」 | 2026-11-04 |
| **GR-T-051** | 程序总负责人 | 模型 provider 接入说明（配置键、OpenAI 兼容示例、回退与安全边界） | 已合入 | [#48](https://github.com/TianhuaYuan/GoalRoute/pull/48) | ALLOW（`D-2026-11-04-02`） | `docs/ai/MODEL_PROVIDER_SETUP.md` 写清五个变量与验证步骤；不写入任何 key 值；无 key 继续 mock 全链路 | 2026-11-04 |
| **GR-T-052** | 程序总负责人 | 论文素材按通用工程结构先起草（`docs/thesis/`） | 已合入 | [#48](https://github.com/TianhuaYuan/GoalRoute/pull/48) | ALLOW（`D-2026-11-04-03`） | README + 架构/数据模型/生成引擎/评测/测试证据索引；只用已发生事实；标注待校方模板校准；不把 mock 写成模型质量结论 | 2026-11-04 |
| **GR-T-053** | 测试 / 后端 | Proposal 终态守卫与过期读取口径（`D-2026-11-04-04`） | 已合入 | [#49](https://github.com/TianhuaYuan/GoalRoute/pull/49) | BLOCK-02（仅本机开发） | `test_terminal_proposal_guards` 覆盖拒绝后编辑/确认 409、应用后编辑/拒绝 409；stale 读取 `isStale=true` 且差异可读；容器内 22 passed；全量 62 passed；不做物理清理、不新增状态/错误码 | 2026-11-04 |
| **GR-T-054** | 后端 / 测试 | 只读进度统计 `GET /goals/{goalId}/stats`（U-12 口径，`D-2026-11-04-05`） | 已合入 | [#50](https://github.com/TianhuaYuan/GoalRoute/pull/50) | BLOCK-01（仅本机开发） | 完成率无任务为 `null`；差异只统计有执行记录的任务；逾期按 `Asia/Shanghai`；真实库用例 2 条；全量 64 passed；不新增错误码、不做日历/U-08 | 2026-11-04 |
| **GR-T-055** | 程序总负责人 / 测试 | 最小 GitHub Actions CI（后端 pytest + 迁移校验，前端 npm ci + build） | 已合入 | [#51](https://github.com/TianhuaYuan/GoalRoute/pull/51) | ALLOW（`D-2026-11-04-06`，仅测试与构建） | 只用免费开源托管 runner 与 `postgres:16` 服务容器；`alembic upgrade head` + `pytest -q` + `npm ci` + `npm run build`；不部署、不接付费服务；密钥不落库（CI 口令为一次性占位）；首次远端运行 [41675690318](https://github.com/TianhuaYuan/GoalRoute/actions/runs/41675690318)（PR）与 [41675718580](https://github.com/TianhuaYuan/GoalRoute/actions/runs/41675718580)（main）均 `success` | 2026-11-04 |
| **GR-T-056** | 后端 / 测试 | 只读日历投影接口（U-12 时区与周一周边界，`D-2026-11-04-07`） | 已合入 | [#52](https://github.com/TianhuaYuan/GoalRoute/pull/52) | BLOCK-01（仅本机开发） | `GET /goals/{goalId}/calendar` 默认用户时区、可传 `timezone`；事件只来自已确认任务；周负载排除已完成、容量 0 时 `loadRate=null`；非法时区 422 `INVALID_TIMEZONE`；专项 6 passed；全量 66 passed；不做 U-08、不新增错误码 | 2026-11-04 |
| **GR-T-057** | 程序总负责人 / 测试 | 覆盖率基线（只记录、不设门槛，`D-2026-11-04-08`） | 已合入 | [#53](https://github.com/TianhuaYuan/GoalRoute/pull/53) | ALLOW（`D-2026-11-04-08`） | `backend` dev 依赖加 `pytest-cov`；`docs/testing/coverage-baseline.md` 记录 `TOTAL 1898 stmts / 184 miss / 90%`；CI 不加 `--cov`、不设阈值 | 2026-11-04 |
| **GR-T-058** | 程序总负责人 / 测试 | 迁移可逆复查（scratch 库 `0004 → base → 0004`） | 已合入 | [#53](https://github.com/TianhuaYuan/GoalRoute/pull/53) | ALLOW（`D-2026-11-03-16` 既有迁移签字范围） | 一次性 `goalroute_migcheck` 库；降级后仅 `alembic_version` 1 表，升级后 11 表；开发库保持 `0004` 未受影响；临时库已删除；记录见 `docs/testing/migration-reversibility.md` | 2026-11-04 |
| **GR-T-059** | 程序总负责人 / 文档 | 交付物补到「外人可照着跑并复现证据」 | 已合入 | [#54](https://github.com/TianhuaYuan/GoalRoute/pull/54) | ALLOW（文档与演示范围） | 根 `README.md` 重写；新增 `docs/demo/end-to-end-demo.md`（真实后端全链路实跑值）；`docs/dev/docker.md`、`backend/README.md`、`frontend/README.md`、`AGENTS.md` 同步去旧（MySQL、旧测试数、旧 BLOCK）；`docs/thesis/` 数字同步 66 passed / 90% / CI success；未把 mock 结果写成模型质量结论 | 2026-11-04 |
| **GR-T-060** | 后端 / 测试 | U-08「即将到期」阈值可配置（默认 3 天，`D-2026-11-04-09`） | 已合入 | [#55](https://github.com/TianhuaYuan/GoalRoute/pull/55) | BLOCK-01（仅本机开发） | `DUE_SOON_DAYS` 写入 settings；日历响应 `dueSoonDays` + 事件 `isDueSoon`（非 `COMPLETED` 且 `today <= dueDate <= today+N`）；`test_goal_calendar_applies_due_soon_window` 通过；不新增错误码、不做提醒 | 2026-11-04 |
| **GR-T-061** | 后端 / 前端 / 测试 | U-10 执行记录纠错（本人 / 24h / 两字段 / 审计，`D-2026-11-04-10`） | 已合入 | [#55](https://github.com/TianhuaYuan/GoalRoute/pull/55) | BLOCK-01（仅本机开发） | `PATCH /tasks/{taskId}/execution-logs/{logId}`：`422 EDIT_WINDOW_EXPIRED` / `422 NO_CHANGE` / 多余字段 422；成功推进版本并写 `goal_audits UPDATE`；前端执行页 24h 内显示「更正」；专项用例通过 | 2026-11-04 |
| **GR-T-062** | 前端 / 后端 / 测试 | 前端真接口闭环：stats / calendar / 方案发现与拒绝编辑；去 localStorage `proposalId`（`D-2026-11-04-11`） | 已合入 | [#55](https://github.com/TianhuaYuan/GoalRoute/pull/55) | ALLOW（Mock）；BLOCK-01（api 仅本机开发） | `GET /goals/{goalId}/proposals` 只读列表；api 模式接 stats/calendar/PATCH/执行记录/拒绝/编辑；mock 行为不变；`tsc -b && vite build` 通过；真实 HTTP 探针全链路留证；UI 人工点检仍为 `Not Verified` | 2026-11-04 |
| **GR-T-063** | 测试 / 前端 / 后端 | api 模式自动化浏览器 UI 主链路走查（`D-2026-11-04-12`） | 已合入 | [#55](https://github.com/TianhuaYuan/GoalRoute/pull/55) | BLOCK-01（仅本机开发） | 注册→建目标→生成→确认→改状态→建记录→更正→stats→calendar 全 PASS；证据见 `docs/testing/evidence/2026-11-03-gates/README.md` §6.1；探针数据删除后 `ui_probe_users_left=0`；**仍非人工点检** | 2026-11-04 |
| **GR-T-064** | 后端 / 测试 | 可观测性：JSON 日志、`requestId` 追踪、本地错误收件箱与安全响应头（`D-2026-11-04-13`） | 已合入 | [#57](https://github.com/TianhuaYuan/GoalRoute/pull/57) | ALLOW（本机开发；不接付费服务） | 新增 `app/core/observability.py`（`JsonLogFormatter` + `sanitize_text` + `ErrorInbox`）；响应统一带 `X-Request-ID` 与四个安全头；未捕获异常与框架 404/405 改走契约信封；`GET /api/v1/diagnostics/errors` 仅 `APP_ENV=local`；容器内全量 `77 passed`；不接 Sentry、不落业务库、不新增迁移 | 2026-11-04 |
| **GR-T-065** | 后端 / 文档 | 交付收口 + 最小指标端点：演示脚本补 U-10/可观测性、交付清单、论文图表与 `docs/thesis/` 可读性（`D-2026-11-04-14`/`-15`） | 已合入 | [#59](https://github.com/TianhuaYuan/GoalRoute/pull/59) | ALLOW（本机开发 + 文档） | 更新 `docs/demo/end-to-end-demo.md`（U-10 更正、方案发现、可观测性；400→422）、新增 `docs/demo/delivery-checklist.md`、新增 `docs/thesis/06-diagrams.md`（4 张 Mermaid）、thesis 01/02/04/05 对齐 U-10 与 79 passed/91%；新增 `RequestMetrics` 与 `GET /api/v1/diagnostics/metrics`（仅 `APP_ENV=local`）；容器内 `79 passed`；不接指标存储、不改闸门、不解除生产/共享 BLOCK | 2026-11-04 |
| **GR-T-080** | 后端 / 并发 | 并发写入压测并修复 stale revision 双成功（`D-2026-11-04-28`） | 待审（主 Agent） | 本 PR | ALLOW（真实 API + 真实库，自清理） | 新增 `test_concurrency.py` 5 条；修复 `tasks.py::_lock_goal` 加 `populate_existing=True`；修复前同任务 8 线程出现 2 个 200（丢失更新），修复后 `1×200 + 7×409`（不同任务 9 线程 `1×200 + 8×409`）；confirm 不同键 `1×200 + 1×409 IN_PROGRESS + 4×409 ALREADY_APPLIED`，同键 `1 APPLIED + 6 replayed + 1×202`，任务数均 3；并发建目标 `10×201` 且 10 个不同 id；全量 `102 passed, 1 warning in 28.58s` | 2026-11-04 |
| **GR-T-079** | 测试 / 规模 | 单目标 315 任务下 stats/calendar 正确性与延迟（`D-2026-11-04-27`） | 已合入 #73（`3dc0d53`） | 本 PR | ALLOW（真实 API + 真实库，自清理） | `test_scale_315_tasks_stats_and_calendar`：105 次确认 → 315 任务；`totalTasks=315`、`completionRate=0`、`plannedMinutes` 与任务合计一致、`overdueTasks=0`、日历 315 事件/0 未排期、周合计一致；5 次采样 `stats 8.94/9.70/15.93ms`、`calendar 10.31/10.84/16.85ms`；全量 `97 passed, 1 warning in 26.31s`；未改代码 | 2026-11-04 |
| **GR-T-078** | 测试 / 边界 | 硬日历边界：春季/秋季 DST、闰日、跨年（`D-2026-11-04-26`） | 已合入 #72（`d6f52ba`） | 本 PR | ALLOW（真实 API + 真实库，自清理） | 新增 `backend/tests/api/test_hard_boundaries.py` 4 条；到期日经 `PUT /proposals/{id}` 改写后 `confirm`；春季周 `2026-03-02..08`（150，0.5）/`03-09..15`（120，0.4）；秋季周 `2026-10-26..11-01`（60，0.2）/`11-02..08`（210，0.7），`dueSoon` 截止 `2026-11-06`；闰日单周 `2028-02-28..03-05`（270，0.9 → 完成后 180，0.6）；跨年周 `2026-12-28..2027-01-03`（150，0.5）；未发现代码问题；全量 `96 passed, 1 warning in 17.00s` | 2026-11-04 |
| **GR-T-077** | 文档 / 交付 | 论文与交付清单同步真实数字（`D-2026-11-04-25`） | 已合入 #71（`f43ac44`） | 本 PR | ALLOW（文档） | `docs/thesis/00-thesis-draft.md`：§5.3 运维脚本、§6.1 `92 passed` / `2177-198-91%`、§6.5 脚本化备份实测、新增 §6.6 性能表与 §6.7 边界用例（原 §6.6/§6.7 顺延为 §6.8/§6.9）、§6.9 未验证项补 3 行、附录 A 证据范围改 §1–§18；`delivery-checklist.md`：测试数 92、备份/发布/性能/边界四行证据、覆盖率 198、交付检查 `92 passed`、不承诺项加性能口径、接手边界加脚本约束；`coverage-baseline.md` 追加 2026-11-04 复测 | 2026-11-04 |
| **GR-T-076** | 测试 / 边界 | 边界用例：跨周、超长周期、跨时区、空目标、63 任务（`D-2026-11-04-24`） | 已合入 #70（`2bad7d2`） | 本 PR | ALLOW（真实 API + 真实库，自清理） | 新增 `backend/tests/api/test_boundary_cases.py` 5 条；跨周（`+28` 天/300 分钟）周一起止、容量/负载率与合计一致；10 年视界任务全部 ≤ 截止日且升序；`Pacific/Kiritimati`/`Pacific/Pago_Pago` 的 `today` 与 `ZoneInfo` 一致、事件一致、非法时区 422 `INVALID_TIMEZONE`；空目标统计全 0 且两个比率 `null`、日历/详情为空；21 次确认 → 63 任务，统计/日历完整且 `stats 11.57ms`、`calendar 16.91ms`（低于 1s 护栏）；全量 `92 passed, 1 warning in 16.62s`；同步 README/交付清单/release 文档的测试期望 | 2026-11-04 |
| **GR-T-075** | 性能 / 证据 | 本机端点性能基线（登录/建目标/生成方案/确认/任务状态/执行记录/stats/calendar） | 已合入 #69（`2b195ff`） | 本 PR | ALLOW（本机 Docker，自建 perf 用户后清理） | `backend/scripts/measure_latency.py`（串行 httpx + `perf_counter`，样本 8–20，p50/p90/p95 最近秩）；结果见证据包 §17：login p95 `73.18ms`（Argon2 主导、非查询问题），其余 p95 ≤ `35.15ms`；`stats` p95 `10.94ms`、`calendar` p95 `8.50ms`；读路径固定 2–4 条按 `goal_id`/`user_id` 过滤的查询且索引齐全，未发现 N+1/全表扫描 → 未改代码；perf 数据已按序清理（`users 2`、`goals 36`、`tasks 54` 等，剩余 perf 用户 0） | 2026-11-04 |
| **GR-T-074** | 运维 / 文档 | 备份与恢复脚本化 + 本机发布/回滚流程（`D-2026-11-04-22`） | 已合入 #68（`4cd4deb`） | 本 PR | ALLOW（本机 Docker，只读备份） | `scripts/backup.ps1`（`pg_dump -Fc` → `pg_restore --list` 校验 → `docker cp` → 字节数/SHA-256；拒绝覆盖同名文件）；`scripts/restore.ps1`（只建临时库、拒绝 `goalroute_dev` 与已存在库、`--exit-on-error`、校验 11 表与 `alembic_version` 后默认删库；失败保留现场）；`docs/dev/release-and-rollback.md` 写清发布前检查/发布/代码-迁移-数据回滚与脚本契约；实测备份 `67691` bytes、恢复 `tables=11`、`alembicVersion=0004_execution_log_idempotency`、三条拒绝路径退出码 1；容器内 `87 passed` | 2026-11-04 |
| **GR-T-073** | 文档 / 交付 | README 校准 + 交付清单 + 30 分钟接手验证（`D-2026-11-04-21`） | 已合入 #67（`f4ccb9c`） | 本 PR | ALLOW（文档） | `README.md`：`87 passed`、审计路由、错误码表指针、复现证据；`delivery-checklist.md` §7：5 段接管步骤 + 命令 + 通过标准 + BLOCK/待 key/Not Verified 边界 | 2026-11-04 |
| **GR-T-072** | 文档 / 论文 | `docs/thesis/` 通用结构完整草稿（`D-2026-11-04-20`） | 已合入 | [#66](https://github.com/TianhuaYuan/GoalRoute/pull/66) | ALLOW（文档） | 新增 `docs/thesis/00-thesis-draft.md`（摘要→结论 + 证据索引）；数字全部来自真实输出；mock 基线显式标注「不代表真实模型效果」；`README.md` 事实表同步（`87 passed`、契约/安全/扫描、CI PR #65） | 2026-11-04 |
| **GR-T-071** | 前端 / 质量 | antd 6 无障碍、空态文案与加载失败重试（`D-2026-11-04-19`） | 已合入 | [#65](https://github.com/TianhuaYuan/GoalRoute/pull/65) | ALLOW（本机开发） | `AppShell` 加 skip link / `nav` / `role="main"` / `aria-busy` / 全局错误 `Alert`+「重试」；`CalendarPage` 读取失败文案与重试；`DashboardPage` 图表 `role="img"`+`aria-label`+`Empty`；未引入 `@ant-design/pro-components`；`npm run build` 通过 | 2026-11-04 |
| **GR-T-070** | 后端 / 安全 | 安全负向用例 + 依赖扫描 + 修复 `/auth/csrf` 500（`D-2026-11-04-18`） | 已合入 | [#64](https://github.com/TianhuaYuan/GoalRoute/pull/64) | ALLOW（本机开发） | 新增 `tests/api/test_security_negative.py`（3 用例：CSRF 先于资源解析、Session 篡改/登出重放、跨账号 12 条路径隔离）；修复 `auth.py` 缺 `CSRF_COOKIE_NAME` 导入导致带 Cookie 调 `/auth/csrf` 500；`pip-audit` 仅 `pip 25.0.1` 有告警（6 唯一 ID，运行时依赖 0）、`npm audit` 0 漏洞；未改依赖版本；容器内 `87 passed` | 2026-11-04 |
| **GR-T-069** | 后端 / 文档 | OpenAPI 与文档契约逐条核对：路由集合断言 + 错误码总表（`D-2026-11-04-17`） | 已合入 | [#63](https://github.com/TianhuaYuan/GoalRoute/pull/63) | ALLOW（本机开发 + 文档） | 新增 `tests/api/test_openapi_contract.py`（`(method, path)` 等值断言 + `operationId` 唯一）；`docs/design/api-skeleton.md` §14 实测 24 路径 / 31 操作 + 错误码总表（含 `details.violations[].code`）+ 差异处理；修正 §12.1/§12.4 过期表述；容器内全量 `84 passed` | 2026-11-04 |
| **GR-T-068** | 后端 / 证据 | 规划器可复跑评测脚本 + Mock 基线报告 | 已合入 | [#62](https://github.com/TianhuaYuan/GoalRoute/pull/62) | ALLOW（本机开发；仅 mock，不接真实 key） | `backend/scripts/evaluate_planner.py`（读 `tests/evals/plan_cases.json`，输出 JSON）；报告 [`docs/testing/planner-eval-2026-11-04.md`](../testing/planner-eval-2026-11-04.md)；实跑 3 用例 / 合法率 `1.0` / 回退 0 / 均值 `0.09 ms` / 最大 `0.18 ms`；明确标注「仅 mock」 | 2026-11-04 |
| **GR-T-067** | 运维 / 证据 | 备份与恢复演练：`pg_dump -Fc` → scratch 库 `pg_restore` → 11 表行数比对一致 → 清理 | 已合入 | [#61](https://github.com/TianhuaYuan/GoalRoute/pull/61) | ALLOW（只读备份，不动开发库） | 证据 [§9](../testing/evidence/2026-11-03-gates/README.md)；dump `115112` bytes；恢复库版本 `0004`；`Compare-Object` 无差异；scratch 库与 dump 已清理 | 2026-11-04 |
| **GR-T-066** | 后端 / 测试 | 审计查询接口 + 账号隔离负向用例（`D-2026-11-04-16`） | 已合入 | [#60](https://github.com/TianhuaYuan/GoalRoute/pull/60) | ALLOW（本机开发，只读） | 新增 `GET /api/v1/goals/{goalId}/audits`（新→旧、`since`/`until` 含边界、`entityType` 四类、`limit` 1–100）；`test_goal_audits_list_confirmation_and_task_writes` 与 `test_goal_audits_time_range_and_account_isolation`；他人 detail/stats/calendar/proposals/audits 读取与任务 `PATCH`、执行记录 `POST` 均 `404` 且不推进版本；容器内 `81 passed` | 2026-11-04 |
| **GR-T-011** | 前端 / 产品文档 / 测试 | 2026-11-13 软件原型（八周学习目标主流程页面与交互） | 待审（用户） | 证据包 [#30](https://github.com/TianhuaYuan/GoalRoute/pull/30)；Mock 骨架 #11、演示脚本 #18、测试走查 #21、前端打磨 #23 已合入 | ALLOW（Mock 允许） | 主流程页面可点击演示；Mock 标注清楚；按脚本走查并留证据包（2026-11-03 已走查：73 断言 / 72 通过；事务类仍 Pending）；节点最终验收由用户确认 | 2026-11-03 |
| **GR-T-012** | 程序总负责人 | 可交接的 agent 规范文档体系（本手册、台账、决策、模板、五角色规范） | 已合入 | [#25](https://github.com/TianhuaYuan/GoalRoute/pull/25) | ALLOW | 五份文件齐全；命令可用；无 BLOCK 解除、无业务代码、无 11-13 节点改动 | 2026-11-03 |
| **GR-T-013** | 产品文档 / 程序总负责人 | Issue #1「企业级流程文档 + 专项文档入库」 | 已合入 | [Issue #1](https://github.com/TianhuaYuan/GoalRoute/issues/1)（已关闭） | ALLOW | 仓内交付物已合入；用户 2026-11-03 关闭，无剩余排期 | 2026-11-03 |
| **GR-T-014** | 全角色 | 2026-12-18 一期：账号隔离、持久化、建议 → 确认 → 写入闭环 | 阻塞 | 无 | BLOCK-01～BLOCK-04 | 本机开发四闸已由 `D-2026-11-03-10` 开启，但 P1 证据仍缺、本机 PostgreSQL 未就绪；其他环境仍需用户解除 | 2026-11-03 |
| **GR-T-015** | 全角色 | 2027-01-17 完整系统：多视图、提醒、统计、历史、部署与测试 | 待办 | 无 | 部分 BLOCK（正式路径） | 范围不因阶段排序缩减；前置节点完成后细化 | 2026-11-03 |
| **GR-T-016** | 用户 / 全角色 | 2027-02-26 论文完整初稿 | 待办 | 无 | — | 随设计与测试文档积累；不是代码任务 | 2026-11-03 |

## 3. 阻塞项（不得开工、不得代审合入）

| 阻塞 ID | 工作 | 责任角色 | 状态 | 解除条件（全部满足才可升级用户） |
| --- | --- | --- | --- | --- |
| **BLOCK-01** | 正式 Alembic 迁移 / 业务 ORM 写入路径 | 后端 | 本机开发：已开启；其他环境：阻塞 | 设计证据进入 `main` 的可评审载体；I-05/I-06 等 P1 缺口关闭；真实 PostgreSQL 升降级验证；用户书面解除（本机开发环境已由 `D-2026-11-03-10` 开启） |
| **BLOCK-02** | Proposal 生成与持久化 | 后端 | 本机开发：已开启；其他环境：阻塞 | I-01～I-03 落实；来源漂移的公共错误表示经契约变更审批；用户书面解除（同上） |
| **BLOCK-03** | Confirm Apply 正式写入、幂等与崩溃恢复 | 后端 | 本机开发：已开启；其他环境：阻塞 | I-04、I-08、I-09 与 U-04/U-06 证明关闭；完整事务验证；用户书面解除（同上） |
| **BLOCK-04** | 完整业务联调 | 全角色 | 本机开发：已开启；其他环境：阻塞 | 上述正式路径关闭；U-12 公式确定；U-13 的 Cookie 时限、Session 清理与 CSRF 实现验证；用户书面解除（同上） |

## 4. 待拍板 / 待确认事项（不阻塞所有工作，但限制对应范围）

| 事项 | 现状 | 影响 |
| --- | --- | --- |
| U-04 / U-06 | 参数/规则已定稿（`D-2026-11-03-11`），验证仍 `PENDING_VALIDATION` | 确认租约 60 秒、不续租、仅在证明原事务终止后接管；不确定结果不自动回滚；真实 PostgreSQL 实验仍缺 |
| U-05 | `PENDING_VALIDATION` | 生成执行者失效；未获定稿授权，影响正式路径 |
| U-08 | `PENDING_OWNER_DECISION` | “即将到期”阈值；影响提醒展示 |
| U-09 | `PENDING_OWNER_DECISION` | 过程记录保留/清理期限；影响清理策略。当前按 `D-2026-11-04-04` **不做物理清理、不删数据**；过期仅表现为 `isStale=true` 与确认冲突 |
| U-10 | `PENDING_OWNER_DECISION` | 目标状态、执行记录纠错范围；影响写入 API |
| U-12 | **`APPROVED`**（`D-2026-11-03-11`） | 完成率/计划实际差异/每周排期/负载率/近期安排公式已定稿；仍需同源查询契约与测试 |
| U-13 实施参数 | **已定稿**（`D-2026-11-03-11`） | Cookie 12 小时绝对过期、每小时清理、双提交 CSRF、Argon2id 参数；安全测试证据待补 |
| 11-13 节点验收口径 | 走查已完成，证据包见 PR #30；看板**不在** 11-13 范围（`D-2026-11-03-09`） | 节点交付仍由用户确认；Mock 不作为业务用例 Pass |
| 本机 PostgreSQL 16 环境 | 已就绪：Docker Desktop 4.80.0 / Engine 29.6.1；`postgres:16` 容器 `goalroute-db` healthy，命名卷持久化 | 后续迁移、测试、前端构建一律容器内执行（`D-2026-11-03-12`）；生产/共享环境仍 BLOCK |
| 远端已合并分支清理 | 已清理至仅 `main`（含 #18/#21/#23、#25/#27 分支）；新分支按同一规则随合入清理 | 不删未合并分支、不强推、不改历史 |
| Notion 残留引用 | 已由 PR #26 清理：`README.md` 与 `docs/design/api-and-data-model-change-checklist.md` 均改走 Git 台账；`docs/handoffs/` 历史文件保留原文并标历史 | 以 `D-2026-11-03-01` 为准；不再需要额外授权 |

## 5. 更新记录

| 日期 | 变更 | 证据 |
| --- | --- | --- |
| 2026-11-03 | 建立台账；填入 #1–#24、四类 BLOCK 与 P1 缺口；记录 `main` 快照 `3eaf71f` | PR #25；[`p1-closure-gaps.md`](../decisions/p1-closure-gaps.md) |
| 2026-11-03 | 对齐 #26：`GR-T-022` 转为已合入；Notion 残留清理完成；`main` 快照更新为 `cb049ba` | [PR #26](https://github.com/TianhuaYuan/GoalRoute/pull/26) |
| 2026-11-03 | #25 已由主 Agent 自审合入：`GR-T-012` 转为已合入；`main` 快照更新为 `be51194` | [PR #25](https://github.com/TianhuaYuan/GoalRoute/pull/25) |
| 2026-11-03 | 合入 #18/#21/#23：`GR-T-010`/`GR-T-020`/`GR-T-021` 转已合入，`GR-T-011` 仍在办（待走查）；新增 minor `GR-T-024`～`GR-T-026`；主干验证 pytest 5 passed、前端 build 通过；`main` 快照 `2c25a40` | [PR #18](https://github.com/TianhuaYuan/GoalRoute/pull/18) / [PR #21](https://github.com/TianhuaYuan/GoalRoute/pull/21) / [PR #23](https://github.com/TianhuaYuan/GoalRoute/pull/23) |
| 2026-11-03 | 记录 `D-2026-11-03-12`：本地开发统一走 Docker；`GR-T-030` 由阻塞转已合入（#32）；本机 PostgreSQL 16 容器就绪；容器内 `alembic upgrade head` → `0001_baseline`、`pytest` 6 passed、前端 `npm ci` + `npm run build` 通过 | [PR #32](https://github.com/TianhuaYuan/GoalRoute/pull/32)；[`docs/dev/docker.md`](../dev/docker.md) |
| 2026-11-03 | 记录 `D-2026-11-03-09`～`-11`：11-13 不含看板；本机开发四闸开启且数据库目标改 PostgreSQL 16；U-04/U-06/U-12/U-13 定稿；P1 逐条核对结论仍 `NOT READY`；新增 `GR-T-030`～`GR-T-033`；BLOCK 表加「本机开发已开启」注记，其他环境仍阻塞 | 本决策 PR；[`2026-11-03-u-parameters-finalization.md`](../decisions/2026-11-03-u-parameters-finalization.md)；[`p1-closure-gaps.md`](../decisions/p1-closure-gaps.md) |
| 2026-11-03 | 新增 `GR-T-034`：`02-data-model.md`、`03-agent-runtime.md` 设计正文入库；`p1-closure-gaps.md` §8 记录「设计有、验证无」仍为 `NOT READY` | 本 PR；[`02-data-model.md`](../design/02-data-model.md)；[`03-agent-runtime.md`](../design/03-agent-runtime.md) |
| 2026-11-03 | 新增 `GR-T-035`：`0002_business_schema` 与 ORM 模型落地；容器内 `alembic current` = `0002_business_schema`，升降级往返通过，`pytest` 13 passed；`p1-closure-gaps.md` §8 将 I-05/I-06 改为「已具备关闭证据（待独立审查）」 | 本 PR；[`0002_business_schema.py`](../../backend/alembic/versions/0002_business_schema.py)；[`test_schema_constraints.py`](../../backend/tests/db/test_schema_constraints.py) |
| 2026-11-03 | 新增 `GR-T-036`：认证（Session/CSRF/Argon2id）与目标接口；`0003_goal_completion_criteria`；`alembic current` = 0003，`pytest` 24 passed；业务路由按 Contract §5.1.1 先 401 后 CSRF | 本 PR；[`auth.py`](../../backend/app/api/routes/auth.py)；[`goals.py`](../../backend/app/api/routes/goals.py)；[`api-skeleton.md`](../design/api-skeleton.md) |
| 2026-11-03 | 新增 `GR-T-037`/`GR-T-038`：生成尝试/Proposal 持久化与 Confirm Apply；容器内 `alembic current` = `0003_goal_completion_criteria (head)`，全量 `pytest` 41 passed；`p1-closure-gaps.md` 新增 §9 记录 I-03/I-04/I-08/I-09 的实测证据（仍不关闭），并点出 02 §5.5 与 §3.9 的冲突待裁定 | 本 PR；[`planning.py`](../../backend/app/services/planning.py)；[`confirm.py`](../../backend/app/services/confirm.py)；[`test_confirm.py`](../../backend/tests/api/test_confirm.py) |
| 2026-11-04 | 新增 `GR-T-078`（硬日历边界）：`test_hard_boundaries.py` 4 条（春季/秋季 DST、闰日、跨年）全部经真实接口；周归属与周负载正确，未改代码；全量 `96 passed`；证据包 §19 | 本 PR；[`test_hard_boundaries.py`](../../backend/tests/api/test_hard_boundaries.py) |
