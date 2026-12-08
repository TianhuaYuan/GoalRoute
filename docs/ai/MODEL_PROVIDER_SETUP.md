# 真实模型 provider 接入说明

> 状态：操作说明（2026-11-04，2026-11-14 复核）。依据 `D-2026-11-04-02`、`D-2026-11-13-01`、`D-2026-11-14-01`、PR #46 / #178 / #194。
> 当前环境实测：`MODEL_PROVIDER=openai`、`MODEL_BASE_URL=https://api.deepseek.com`、`MODEL_NAME=deepseek-flash`、`MODEL_API_KEY` 已配置；诊断 `effective=openai`、`fallback=false`。
> 口径：**无 key 时全链路走 mock / 确定性 planner；key 到位后只改配置，不改代码。优先在「设置 → 模型配置」（`/settings/model`）保存并即时生效，`.env` 作为部署默认值仍然可用。**
> 本文件只写配置键与操作步骤，**不记录任何真实 key、账号或供应商凭据**。
> 现场兜底、可复制的接 key 命令与不消耗额度的只读自检：见 [`docs/dev/model-provider-fallback.md`](../dev/model-provider-fallback.md)。

## 1. 当前实现边界

| 项 | 事实 |
| --- | --- |
| 代码位置 | [`backend/app/services/providers.py`](../../backend/app/services/providers.py) |
| 支持形态 | `mock`（默认）、`deterministic`（确定性 planner）、`openai`（任意 OpenAI 兼容 `/chat/completions` 端点） |
| 已实现 | 结构化输出校验（命令形状 + 语义校验）、失败回退确定性 planner、提案摘要记录 `provider=<name>` 或 `deterministic(fallback=<原因>)`；2026-11-13 起真实 provider 端到端可用（生成、trace 六步、评测脚本） |
| 只读工具调用 | 规划时可读取目标快照中的阶段任务和最近 10 条执行记录、计算每周负载、校验候选方案；工具调用次数受限，生成轨迹记录工具名称与状态。模型是否调用工具由供应商响应决定。 |
| 未实现 | 流式输出；规模足够支撑质量结论的评测集 |

规划调用会将当前目标、已确认任务和近期执行记录发送给配置的模型服务。工具只读取本次已授权的快照，最多执行三轮、每轮四次调用。工具不写业务数据；最终方案仍须通过服务端校验并由用户确认。拒绝工具调用或不支持该协议的服务可能触发确定性规划回退，页面会标明回退来源。

模型调用和重试共用规划截止时间，单次网络超时不超过调用时的剩余时间。用户可在生成期间取消；服务端在网络请求与工具轮次之间检查取消状态，正在进行的同步网络请求返回或超时后停止后续步骤。网络读超时是无数据传输的超时，不构成对第三方服务总响应时间的强制中断保证。
| 安全边界 | key 可由 `.env` 注入，也可在 `/settings/model` 写入（Fernet 加密存库、只回显末四位）；不写日志、不进提案摘要；`Authorization` 头只在进程内构造 |

## 2. 配置键

全部键已在 [`.env.example`](../../.env.example) 中列出，复制为 `.env` 后按需填写。

| 键 | 必填 | 示例（占位） | 说明 |
| --- | --- | --- | --- |
| `MODEL_PROVIDER` | 否 | `openai` | 空 / `mock` = 确定性 planner；`openai` = OpenAI 兼容端点 |
| `MODEL_BASE_URL` | `openai` 必填 | `https://api.example.com/v1` | 不含 `/chat/completions`；代码会追加该路径 |
| `MODEL_NAME` | `openai` 必填 | `your-model-name` | 供应商文档中的模型标识 |
| `MODEL_API_KEY` | `openai` 必填 | `sk-...`（优先页面填写；也可本机 `.env`） | 缺失时直接回退，不发外部请求 |
| `MODEL_TIMEOUT_SECONDS` | 否 | `30` | 1–120；默认 30 |
| `PLANNING_DEADLINE_SECONDS` | 否 | `120` | 单次生成请求上限；超过即 `504 GENERATION_TIMED_OUT` |

OpenAI 兼容示例（占位，不可直接提交）：

```dotenv
MODEL_PROVIDER=openai
MODEL_BASE_URL=https://api.example.com/v1
MODEL_NAME=example-plan-model
MODEL_API_KEY=REPLACE_ME_LOCALLY
MODEL_TIMEOUT_SECONDS=30
```

本机 vLLM / Ollama 等自建端点同样走 `openai` 分支，`MODEL_API_KEY` 可填该端点要求的占位令牌。

## 3. 开关与验证步骤（容器内）

> 注入路径（2026-11-13 核对）：`docker-compose.yml` 的 `backend.environment` 显式映射 `MODEL_PROVIDER`、`MODEL_BASE_URL`、`MODEL_NAME`、`MODEL_API_KEY`、`MODEL_TIMEOUT_SECONDS`、`PLANNING_DEADLINE_SECONDS`。这些值由 Compose 在 `up` 时从宿主 `.env` 读取，因此「改 `.env` → `docker compose up -d --force-recreate backend`」才会生效；`restart` 不会重读。此前 compose 未映射这组键，导致 `.env` 里写了也不进容器，已在本轮修正。
>
> **模型配置优先用页面**（#194）：`/settings/model` 保存后下一次生成即生效，无进程缓存，不用重启或重建容器；逐字段按「数据库非空值 > `.env` > 默认」解析，显式选 `mock` 可覆盖 `.env` 里的 `openai`。只有改 `PLANNING_DEADLINE_SECONDS` 这类页面没有的键，或要改部署默认值时，才走下面的 `.env` 路径。

```bash
# 1) 无 key 基线：确认全链路可用
docker compose exec -T -e HTTP_PROXY= -e HTTPS_PROXY= -e NO_PROXY='*' backend pytest -q tests/test_planning_provider.py

# 2) 生成一个提案，摘要应显示 provider=mock
#    通过 API 或前端 api 模式发起 planning-attempt，然后 GET /api/v1/proposals/{proposalId}

# 3) key 到位后（推荐）：登录后在「设置 → 模型配置」（/settings/model）填写并保存
#    保存后下一次生成即生效，无需重启或重建容器
#    仍走 .env 的路径：改 .env 后必须重建，restart 不重读
docker compose up -d --force-recreate backend

# 4) 再跑一次生成，摘要应显示 provider=openai
#    若显示 deterministic(fallback=...)，表示配置缺失、网络失败或输出未通过校验；
#    失败原因只记录类别，不记录 key 或原始模型上下文
```

## 4. 回退与错误口径

| 情况 | 行为 | 用户可见 |
| --- | --- | --- |
| `MODEL_PROVIDER` 为空 / `mock` | 确定性 planner | 摘要 `provider=mock` |
| `openai` 但缺 `MODEL_API_KEY`/`BASE_URL`/`NAME` | 回退确定性 planner | 摘要 `deterministic(fallback=...)` |
| 网络失败 / HTTP ≥ 400 / 非 JSON / 形状不符 | 回退确定性 planner | 同上；尝试仍为 `PENDING_REVIEW` |
| 输出为空或纯空格、非法 JSON、`finish_reason ∈ {length, insufficient_system_resource, aborted}` | **先重试一次**（`OUTPUT_MAX_ATTEMPTS=2`），两次仍不可用才回退 | 摘要 `deterministic(fallback=provider output is empty / not valid JSON / finish_reason=...)` |
| 确定性 planner 自身也无法产出合法命令 | 尝试 `FAILED` + `502 MODEL_OUTPUT_INVALID` | 响应 `details.attemptId` |

供应商侧约束（2026-11-13 核对官方文档）：`response_format.type` 只有 `text` 与 `json_object`，`/chat/completions` 不支持 `json_schema`，`strict` 只存在于工具调用；JSON Output 要求提示词含 `json` 字样与样例、设 `max_tokens` 防截断、对空内容兜底重试。实现见 `providers.py` 的 `SYSTEM_PROMPT` / `OUTPUT_MAX_TOKENS` / `RetryableOutputError`。

契约未新增公共错误码；provider 失败沿用既有 `MODEL_OUTPUT_INVALID` 与回退摘要表达。

## 5. 评测集与真实评测

- 评测集：[`backend/tests/evals/plan_cases.json`](../../backend/tests/evals/plan_cases.json)（目标/快照/期望的最少新建任务数等）。
- 现有测试：[`backend/tests/test_planning_provider.py`](../../backend/tests/test_planning_provider.py)，覆盖 mock、确定性、OpenAI 兼容解析、坏输出拒绝与回退。
- prompt：[`docs/ai/prompts/planner-v2.md`](prompts/planner-v2.md)（v1 已取代，见该文件开头说明）。
- 真实评测命令：`docker compose exec -T backend python scripts/evaluate_planner.py`。2026-11-13 前该脚本用 `Settings()`（纯字段默认值），无论 `.env` 怎么写都只跑 mock；现已改为 `Settings.from_env()`。
- **真实 provider 的质量评测与对比报告等 key 到位后再产出**；在此之前不写「真实模型效果」结论。评测指标口径见 [`docs/thesis/04-evaluation.md`](../thesis/04-evaluation.md)。

## 6. 安全与合规

1. key 只在 `.env` 或页面写入的加密列（`model_settings.api_key_ciphertext`，接口只回显末四位）；`.gitignore` 覆盖 `.env`，不得写入代码、文档、PR、日志、提交信息或截图。
2. 不在提案摘要、审计、失败详情中保存模型原始上下文或凭据。
3. 外部端点须符合供应商合规与数据出境要求；具体供应商由用户指定。
4. 若发现明文 key 进入仓库，立即报告并建议轮换，不改写历史。
