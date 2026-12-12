# GoalRoute Agent 协作与执行协议（WORKFLOW）

> 依据：[ADR-0013](../decisions/0013-agentic-harness-os.md)（取代 ADR-0012）。
> 核心原则：**废除拟人化岗位角色扮演；写入保持上下文连续，并行严格隔离在无耦合切片，验证采用干净上下文对抗审查，规则交给机械门禁强制执行。**

## 1. 四模式执行路由（按耦合度与风险选择）

| 模式 | 适用场景 | 执行拓扑 | 必过门禁 |
| --- | --- | --- | --- |
| **Mode 0：直出补丁** | ≤ 3 个文件、单层改动、不改 DB/API 契约 | 单 Agent 直接检查 → 修改 → 验证 → 提交 | 对应层测试 + lint |
| **Mode 1：只读侦察 → 单线写入**（默认） | 跨模块或全栈功能、中等重构 | 并行派 1–3 个**只读**子 Agent 定位代码与回归面 → 由 **1 个主 Agent** 单线程端到端实现 | 受影响全量测试 + `harness_check` |
| **Mode 2：契约锁定 + 正交并行** | ≥ 2 个大任务且写文件集**完全无交集** | ① 先在 `main` 提交 Spine Commit 锁死共享契约（迁移/Schema/`types.ts`/依赖）→ ② 各自开 `git worktree` 与独立 Docker Project 并行写 → ③ 串行合入队列逐个复跑全量测试 | 契约锁 + 零文件重叠 + 串行回归 |
| **Mode 3：零信任对抗式验收** | 涉及鉴权/数据隔离、Confirm Apply、迁移、规划引擎或大重构 | **新开干净上下文（推荐异构模型，如 Gemini 写 + GPT 审或反之）**，仅输入「验收标准 + `git diff` + 真实测试输出」，不传作者对话历史 | 输出 `PASS` / `REJECT` 与可复现证据 |

## 2. 并行 Worktree 物理隔离规范（Mode 2）

`docker-compose.yml` 已支持按 `COMPOSE_PROJECT_NAME` 与端口变量隔离，开启并行 worktree 时必须分配独立槽位，禁止共用默认容器：

```bash
git worktree add ../GoalRoute-wt1 -b feat/topic-a main
cd ../GoalRoute-wt1
COMPOSE_PROJECT_NAME=goalroute-wt1 POSTGRES_HOST_PORT=5433 BACKEND_HOST_PORT=8001 FRONTEND_HOST_PORT=8081 make up
```

合并后立即执行 `docker compose down -v` 并 `git worktree remove`，不留悬空工作树。

## 3. 临时执行态与“用完即焚”规则

- **分支独占计划**：Mode 1/2 任务可在 `docs/active/<task-slug>.md` 写入 ≤ 60 行实施计划（目标、文件边界、验收命令）。PR 合入 `main` 时**必须在同一 PR 删除该文件**，由 Git 历史留痕。
- **跨会话交接**：仅当任务中途暂停需切换会话/模型时，写入 `docs/active/HANDOFF.json`（7 字段规范见 [`docs/active/README.md`](../active/README.md)）；恢复并合入前删除。
- **长期决策沉淀**：若改动改变架构、契约或长期约定，写入 `docs/decisions/NNNN-topic.md`（ADR）；禁止在其他文档重复抄写动态测试数或迁移号。

## 4. 提交与合入机械门禁（详规则见 [`../dev/contributing.md`](../dev/contributing.md)）

每次提交与合入必须满足（未执行项标 `Not Verified`）：

1. **分支与提交**：Mode 0 允许直提 `main`，Mode 1/2 须开短分支走 Squash PR；提交信息遵循 Conventional Commits + 中文摘要（如 `feat(chat): 支持草稿恢复`），由 `.githooks/commit-msg` 与 CI 自动校验。
2. **本地极速 Hook**（`make hooks` 启用）：每次 `git commit` 自动跑 `harness_check.py` + `scan_secrets.py`（< 2 秒）。
3. **模块自动化验证**：推送/PR 前按影响面跑 `make lint-be`、`make test-be`、`make test-fe`、`make build-fe`。
4. **对抗式审查**：触碰高风险路径时，附带一次 Mode 3 干净上下文审查结论。
