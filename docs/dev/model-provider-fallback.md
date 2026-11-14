# 模型接入：默认兜底与接 key 开关

> 面向答辩现场与本地复现：默认全流程不依赖外网；接真实 key 优先在 `/settings/model` 页面保存（即时生效），也可以走一组环境变量 + 一次重建；随时可用只读端点确认"当前到底是哪个 provider"。
> 代码位置：`backend/app/core/config.py`（配置项）、`backend/app/services/providers.py`（provider 解析与回退）、`backend/app/api/routes/diagnostics.py`（只读状态）。
> 本文件只讲怎么跑、怎么确认，不重复 `docs/ai/MODEL_PROVIDER_SETUP.md` 的选型说明。

## 1. 默认路径不依赖外网

默认值来自 `Settings`：`MODEL_PROVIDER` 为空 → `build_provider()` 归一到 `mock` → `MockProvider`，其 `plan()` 直接调用确定性的 `design_plan()`，不发任何请求。

外连点只有一个：`backend/app/services/providers.py` 里的 `OpenAICompatibleProvider.plan()`，它在 `httpx.Client(...)` 上 `post` 到 `MODEL_BASE_URL`。除它之外，`backend/app` 内没有任何 `httpx` / `requests` / `urllib` 调用点。可自行复核：

```powershell
docker compose exec -T backend python -c "import pathlib,re;[print(p) for p in pathlib.Path('app').rglob('*.py') if re.search(r'import httpx|import requests|urllib\.request', p.read_text(encoding='utf-8'))]"
# 期望只打印 app/services/providers.py
```

因此默认 `mock` 下：起容器、跑迁移、`/health`、`/api/v1/ready`、注册登录、目标/任务 CRUD、生成计划、看轨迹，全部只访问本机 PostgreSQL/Redis 与容器内网，不出机器。

补充两条边界：

- 只有 `MODEL_PROVIDER=openai` 且三个参数齐全时才会构造外连 provider；缺任一参数时 `build_provider()` 抛 `ProviderError`，请求期由 `generate_plan()` 回退到确定性规划（见 §2 最后）。
- 前端 `VITE_DATA_SOURCE=api` 只访问本机后端；`mock` 模式完全在浏览器内存里，两者都不访问外网。

## 2. 接真实 key 的确切步骤

密钥可以只写本机 `.env`（已被 `.gitignore` 忽略），也可以写进 `/settings/model`（Fernet 加密存库、接口只回显末四位）；两种情况都不写日志、不出现在任何响应里（状态端点只返回是否已配置与 `apiKeyState`，不含明文）。

**优先用页面**：登录后打开 `/settings/model`，填 provider / Base URL / 模型名 / API key / 超时并保存，下一次生成即生效，不需要下面的第 2 步。以下步骤保留给改部署默认值或批量环境的场景。

1) 编辑 `.env`，补齐四个键（示例为 OpenAI 兼容端点，本地 vLLM/Ollama 同理）：

```dotenv
MODEL_PROVIDER=openai
MODEL_BASE_URL=https://your-endpoint.example.com/v1
MODEL_NAME=your-model-name
MODEL_API_KEY=sk-...
```

2) **重建**后端容器（`restart` 不会重新读取 `.env`，环境变量是创建容器时注入的）：

```powershell
docker compose up -d --force-recreate backend
docker inspect --format '{{.State.Health.Status}}' goalroute-backend   # 期望 healthy
```

3) 确认生效（不消耗额度，见 §3）：

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/v1/diagnostics/metrics |
  Select-Object -ExpandProperty planProvider | ConvertTo-Json
# 期望：effective=openai、networkEgress=true、fallback=false、apiKeyConfigured=true
```

4) 真正打一次模型（会消耗额度），再看逐次轨迹：

```powershell
# 生成尝试（需先登录并持有 goalId；完整流程见 docs/demo/end-to-end-demo.md）
# GET /api/v1/goals/{goalId}/planning-attempts/{attemptId}/trace
# 期望：provider=openai、mock=false、steps 里 PROVIDER_PLAN 的 status=OK
```

5) 现场接不上时怎么回退：页面路径在 `/settings/model` 选 `mock` 保存（显式 `mock` 会覆盖 `.env` 里的 `openai`），或清除密钥；`.env` 路径把值改回

```dotenv
MODEL_PROVIDER=
```

再 `docker compose up -d --force-recreate backend`。这是确定性回退，一键复原，不需要改代码。

失败的其它形态也都有兜底：`MODEL_PROVIDER` 拼错 → `ProviderError: unknown MODEL_PROVIDER`；缺 key/地址/模型名 → `ProviderError: openai provider requires ...`；请求超时、非 2xx、返回非 JSON、命令形状不合法 → `generate_plan()` 捕获后调用 `_fallback_plan()`，轨迹里 `PROVIDER_PLAN` 记 `FALLBACK` 且带 `reason`，方案标签变成 `deterministic(fallback=...)`。**原业务数据不变，方案仍需人工确认才写入。**

## 3. 一条可验证的自检（不消耗额度）

`GET /api/v1/diagnostics/metrics`（仅 `APP_ENV=local` 可读）现在带 `planProvider` 字段。它在进程内解析 provider 名称，不发任何请求，因此不消耗额度，也不依赖外网可达。

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/v1/diagnostics/metrics |
  Select-Object -ExpandProperty planProvider | Format-List
```

对照表：

| 看到什么 | 代表什么 |
| --- | --- |
| `effective=mock`、`networkEgress=false`、`fallback=false` | 默认确定性模式，全程不出网 |
| `effective=deterministic`、`fallback=false` | 显式指定了 `deterministic`，同样不出网 |
| `effective=openai`、`networkEgress=true`、`fallback=false` | 已接真实端点，生成计划时会外连 |
| `fallback=true` | 配置不完整或名称不认识，实际用的是确定性规划；`fallbackReason` 指出缺哪一项 |
| `apiKeyConfigured=false` 但 `effective=openai` | 不应出现；若出现说明进程内解析到的 key 与预期不一致：页面路径检查是否刚保存，`.env` 路径重建容器再查 |

答辩口径：**默认 `effective=mock`，这不是"接了真模型"，是确定性规划**；要讲真实模型，先按 §2（优先页面）切到 `openai` 并让这张表显示 `effective=openai`，否则一律按 mock 讲。

另有一条按次证据：`GET /api/v1/goals/{goalId}/planning-attempts/{attemptId}` 返回生成尝试的状态（`status`、`failure`），`.../trace` 返回该次实际使用的 `provider` 与 `mock` 标记。它需要一次真实生成，mock 模式下不花钱，接 key 后会计费。

## 4. 本次改动

- `backend/app/services/providers.py`：新增 `describe_provider(settings)`，只做名称解析与缺参判断，不发请求，返回值不含密钥。
- `backend/app/schemas/diagnostics.py`：新增 `PlanProviderOut`，`MetricsOut` 增加 `planProvider` 字段。
- `backend/app/api/routes/diagnostics.py`：`GET /api/v1/diagnostics/metrics` 返回该字段（未新增路径，OpenAPI 操作集合不变）。
- 测试：provider 解析/回退的单测，以及状态端点"绝不创建 HTTP 客户端"与"不泄露 key"的用例。
