# GoalRoute Agent 协作 SOP 与执行模式

> 依据：[ADR-0013](../decisions/0013-Agent工程操作系统重构.md)（取代 ADR-0012）。
> 核心原则：**废除拟人化岗位角色扮演；全平台自动加载同一份强制 SOP；写入保持上下文连续，并行严格隔离在无耦合切片，验证采用干净上下文对抗审查，规则交给 9 项机械门禁强制执行。**

## 1. 四模式执行路由（按耦合度与风险选择）

| 模式 | 适用场景 | 执行拓扑 | 必过门禁 |
| --- | --- | --- | --- |
| **Mode 0：直出补丁** | ≤ 3 个文件、单层改动、不改 DB/API 契约 | 单 Agent 直接检查 → 修改 → 验证 → 提交 | 对应层测试 + `make check` |
| **Mode 1：只读侦察 → 单线写入**（默认） | 跨模块或全栈功能、中等重构 | 并行派 1–3 个**只读**子 Agent 定位代码与回归面 → 由 **1 个主 Agent** 单线程端到端实现 | 受影响全量测试 + `make check` |
| **Mode 2：契约锁定 + 正交并行** | ≥ 2 个大任务且写文件集**完全无交集** | ① 先在 `main` 提交 Spine Commit 锁死共享契约（迁移/Schema/`types.ts`/依赖）→ ② 各自开 `git worktree` 与独立 Docker Project 并行写 → ③ 串行合入队列逐个复跑全量测试 | 契约锁 + 零文件重叠 + 串行回归 |
| **Mode 3：零信任对抗式验收** | 涉及鉴权/数据隔离、Confirm Apply、迁移、规划引擎或大重构 | 运行 `make review-pack` 打包，交由**干净上下文（推荐异构模型，如 Gemini 写 + GPT 审或反之）**按 [`02-红队审查剧本.md`](02-红队审查剧本.md) 独立裁决 | 输出 `VERDICT: PASS` / `REJECT` 与复现证据 |

## 2. 并行 Worktree 物理隔离规范（Mode 2）

`docker-compose.yml` 已支持按 `COMPOSE_PROJECT_NAME` 与宿主机端口变量隔离，开启并行 worktree 时必须分配独立槽位，禁止共用默认容器：

```bash
git worktree add ../GoalRoute-wt1 -b feat/topic-a main
cd ../GoalRoute-wt1 && make hooks
COMPOSE_PROJECT_NAME=goalroute-wt1 POSTGRES_HOST_PORT=5433 BACKEND_HOST_PORT=8001 FRONTEND_HOST_PORT=8081 make up
```

合并后立即执行 `docker compose down -v` 并 `git worktree remove`，不留悬空工作树。

## 3. 临时执行态与“用完即焚”规则

- **分支独占任务单**：Mode 1/2 任务先运行 `make new-task SLUG=<slug>` 生成 `docs/active/<slug>.md`（≤ 60 行：目标、文件边界、验收命令）。PR 合入 `main` 时**必须在同一 PR 删除该文件**，由 Git 历史留痕。
- **跨会话交接**：仅当任务中途暂停需切换会话/模型时，写入 `docs/active/HANDOFF.json`（7 字段规范见 [`docs/active/README.md`](../active/README.md)）；恢复并合入前删除。
- **长期决策沉淀**：若改动改变架构、契约或长期约定，写入 `docs/decisions/NNNN-中文主题.md`（ADR）；禁止在其他文档手抄动态测试数或迁移号。

## 4. 提交与合入机械门禁（详规则见 [`../dev/01-开发与提交规范.md`](../dev/01-开发与提交规范.md)）

每次提交与合入必须满足（未执行项标 `Not Verified`）：

1. **全平台入口一致**：`AGENTS.md`、`CLAUDE.md`、`.cursor/rules/00-goalroute-sop.mdc`、`.github/copilot-instructions.md` 统一指向根 `AGENTS.md` 的 Pre-Flight 与 Hard Stop Gate。
2. **分支与提交**：Mode 0 允许直提 `main`，Mode 1/2 须开短分支走 Squash PR；提交与 PR 标题均遵循 Conventional Commits + 中文摘要（如 `feat(chat): 支持草稿恢复`），由 `.githooks/commit-msg` 与 CI 自动拦截。
3. **本地极速 Hook**（`make hooks` 启用）：每次 `git commit` 自动跑 9 项 `harness_check.py` + `scan_secrets.py`（< 2 秒，不写 `.pyc` 缓存）。
4. **模块验证、清扫与红队审查**：推送/PR 前按影响面跑 `make lint-be`、`make test-be`、`make test-fe`、`make build-fe`；每次完工前必跑 `make clean` 清除临时残留并核对保留文件命名整齐；高风险改动必经 `make review-pack` + Mode 3 验收。
