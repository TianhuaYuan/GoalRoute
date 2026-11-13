# 关键设计：生成引擎

> 素材草稿，待校方模板校准。事实来源：`backend/app/services/planning.py`、`providers.py`、`docs/design/01-proposal-and-apply-contract.md`、PR #36 / #46。

## 1. 设计原则

1. **模型只提案，不落库**：生成输出是结构化命令集合，必须通过服务端校验后才写入 `proposals`；确认应用前不改变目标结构。
2. **可插拔 provider**：`mock` / `deterministic` / `openai` 三种实现共用同一 `PlanProvider` 接口与同一输出形状。
3. **失败可回退**：provider 缺失配置、超时、网络失败或输出不合法时，自动回退确定性 planner；回退原因以类别写入提案摘要，不泄露 key 与原始上下文。空输出/非法 JSON 重试一次，`finish_reason=length` 快速失败（`D-2026-11-13-03`/`-04`）。
4. **可复跑评测**：prompt 与评测集入库（`docs/ai/prompts/planner-v2.md`、`backend/tests/evals/plan_cases.json` v3，10 例（六断言全量）），无 key 走 mock 也能回归，有 key 直接评真实模型。

## 2. 处理流程

```
POST /api/v1/goals/{goalId}/planning-attempts
  → 读取目标与当前结构快照（stages/tasks）
  → 校验 Idempotency-Key / clientRequestId（重放或冲突）
  → provider 生成命令（mock | deterministic | openai）
  → 形状校验 + 语义校验（引用存在、父任务同阶段、完成态任务只能 KEEP 等）
  → 失败回退确定性 planner（记录 fallback 原因）
  → 写入 planning_attempts + proposals（PENDING_REVIEW）
  → 返回 proposalId / diff / provider 摘要

PUT  /api/v1/proposals/{proposalId}      → 编辑命令，proposalRevision+1
POST /api/v1/proposals/{proposalId}/reject → REJECTED（终态）
POST /api/v1/proposals/{proposalId}/confirm → 校验 sourceVersion / proposalRevision → 应用
```

## 3. 结构化输出与校验

- 命令类型：创建阶段/任务、更新任务、KEEP 既有实体等（以 `ADR-0002` 与契约为准）。
- 校验分两层：
  1. **形状**：字段类型、必填、枚举、引用格式。
  2. **语义**：被引用实体存在于当前快照；父任务与阶段一致；`COMPLETED` 任务只能 KEEP；不得删除既有实体。
- 非法输出不落库为提案，尝试记为失败并返回 `502 MODEL_OUTPUT_INVALID`（沿用既有码，不新增）。
- 归一化：模型输出的标题/时间/优先级进入统一 DTO，前端只消费 DTO。

## 4. Provider 抽象与回退

| provider | 触发条件 | 说明 |
| --- | --- | --- |
| `mock` | `MODEL_PROVIDER` 为空 / `mock` | 确定性模板，不依赖网络 |
| `deterministic` | provider 失败后回退 | 基于目标字段与快照生成可执行任务；保证演示与测试可复现 |
| `openai` | `MODEL_PROVIDER=openai` 且配置完整 | 任意 OpenAI 兼容 `/chat/completions`；超时 `MODEL_TIMEOUT_SECONDS` |

回退摘要示例：`provider=deterministic(fallback=missing_api_key)`。接入说明见 [`docs/ai/MODEL_PROVIDER_SETUP.md`](../ai/MODEL_PROVIDER_SETUP.md)。

## 5. 生命周期状态（实现现状）

| 动作 | 状态变化 | 已实现 | 证据 |
| --- | --- | --- | --- |
| 生成 | — → `PENDING_REVIEW` | 是 | `test_planning_proposals.py` 15 passed |
| 编辑（PUT） | `PENDING_REVIEW`，`proposalRevision+1` | 是 | 同上 |
| 拒绝 | `PENDING_REVIEW` → `REJECTED`（终态） | 是 | 同上 |
| 确认 | `PENDING_REVIEW` → `APPLIED` | 是 | `test_confirm.py` 11 passed |
| 终态守卫 | `REJECTED` / `APPLIED` 不可编辑、不可拒绝、不可再确认 | 是 | `test_terminal_proposal_guards` |
| 过期 | 无新增终态；读取返回 `isStale=true` 且差异可读、确认冲突 | 是（契约口径，`D-2026-11-04-04`） | 契约 §3.3；`409 SOURCE_VERSION_CONFLICT` |
| 过期的物理清理 | 不实现 | 否 | U-09 未定；不删数据 |

## 6. 可写入论文的分析点

- 结构化输出校验相对自由文本的收益：可验证、可回放、可审计。
- 回退策略对可用性的影响：无 key / 网络失败时仍能完成主流程（2026-11-13 已在真实端点验证回退原因分类与 trace 记录）。
- 已完成：结构与语义评测（评测集 v2 10 例 × 3 轮 30/30 全过）、质量口径 v1 断言全量与十轮分布（9/10 用例十轮全过、空目标类已知局限）、提示词 v2.3 迭代与确定性 planner 对照（见 `testing/evidence/2026-11-13/real-provider/`）；待补：消融、多 provider 对比、容量断言升级为校验拒绝（需批准）。
