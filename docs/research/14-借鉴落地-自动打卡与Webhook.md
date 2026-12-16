# 14-借鉴落地-自动打卡与Webhook

> 日期：2026-12-16 · 模式：Mode 2（分支独占，只新建文件）· 关联：[`08-开源项目直接复制清单.md`](08-开源项目直接复制清单.md)、[`07-源码借鉴清单.md`](07-源码借鉴清单.md)
>
> 目标：把四个"自动打卡数据源" MCP server 里的**响应解析 / 字段映射**代码直接复制进 GoalRoute，去掉 MCP 框架耦合，做成一个可测试的 Webhook 接入模块 `POST /api/v1/webhooks/ingest`。解析器只接受已拿到的 JSON，不做任何网络调用。
>
> 参考仓库按 `git clone --depth 1` 克隆到仓库外（`/tmp/goalroute-ref/borrow/<name>`），复制时的上游提交：leetcode `2eb3c79` · anki `cba16a6` · notion `a4c90f6` · github `c3201da`。

---

## 一、目标形态（全部新建文件）

| 目标路径 | 行数 | 职责 |
| --- | --- | --- |
| [`backend/app/services/integrations/events.py`](../../backend/app/services/integrations/events.py) | 109 | 统一事件模型 `ActivityEvent`（Pydantic v2：`source` / `occurred_at` / `minutes` / `title` / `external_id` / `summary`）+ `ActivitySource` 枚举 + 时间/时区小工具 |
| [`backend/app/services/integrations/leetcode.py`](../../backend/app/services/integrations/leetcode.py) | 215 | 力扣 AC 提交解析（国际站 `recentAcSubmissionList` / 中国站 `recentSubmissionList`），难度通过 `problemsetQuestionListV2` 查表补齐 |
| [`backend/app/services/integrations/anki.py`](../../backend/app/services/integrations/anki.py) | 259 | Anki 复习日志解析（AnkiConnect `cardReviews` 元组 / `getReviewsOfCards` 对象两种形状）→ 每个学习日一条事件，附记住率与连续天数 |
| [`backend/app/services/integrations/notion.py`](../../backend/app/services/integrations/notion.py) | 160 | Notion 页面更新解析（`search` 结果或单页对象），含"双重 JSON 编码"解包 |
| [`backend/app/services/integrations/github.py`](../../backend/app/services/integrations/github.py) | 356 | GitHub webhook 解析（`push` 每个提交一条事件；`pull_request` / `issue` 事件各一条）+ `verify_github_signature` HMAC-SHA256 校验 |
| [`backend/app/services/integrations/__init__.py`](../../backend/app/services/integrations/__init__.py) | 60 | `parse_events(source, payload, options)` 分发器与各源允许的选项表 |
| [`backend/app/api/routes/webhooks.py`](../../backend/app/api/routes/webhooks.py) | 315 | `POST /api/v1/webhooks/ingest`：令牌鉴权 → 解析 → 按标题关键字匹配任务 → 写 `execution_logs`（复用既有模型、`session_scope`、目标版本号推进与 `LOG` 审计） |
| [`backend/tests/api/test_webhooks_ingest.py`](../../backend/tests/api/test_webhooks_ingest.py) | 458 | 6 个真实 PostgreSQL 测试（令牌、匹配/跳过/重放/歧义、Anki+GitHub+Notion 固定任务写入、账号隔离与入参校验、解析器纯函数） |

每个文件首行均为 `# Copied from <owner/repo> (<LICENSE>)，<原路径>，然后按 GoalRoute 适配。`；没有上游对应文件的（`events.py`、`__init__.py`、`webhooks.py`）首行写明 `GoalRoute original` 并指向口径来源。

---

## 二、jinzcdev/leetcode-mcp-server（MIT）

**源路径 → 目标路径**

| 源（`src/leetcode/`） | 复制到 |
| --- | --- |
| `question-lookup-api.ts`（151 行）：`normalizeQuestionIds`、`comparisonKey`、`resolveQuestionsByFrontendId` 里的精确匹配 | `integrations/leetcode.py`：`normalize_question_ids`、`comparison_key`、`find_question_match`、`resolve_questions_by_frontend_id`、`iter_lookup_questions` |
| `leetcode-global-service.ts`：`recentAcSubmissionList(username, limit) { id title titleSlug time timestamp statusDisplay lang }` 字段选择 | `integrations/leetcode.py`：`_submissions` + `parse_leetcode` 的字段读取 |
| `leetcode-cn-service.ts`：`fetchUserRecentACSubmissions` / `submissionList` 的 `frontendId`、`statusDisplay` 字段 | `integrations/leetcode.py`：同一解析器兼容中国站 `recentSubmissionList`（多一个 `frontendId`） |

**复制了什么**：题号归一化（去空白、大小写不敏感去重）、"只认 `questionFrontendId` 精确相等、丢弃标题模糊命中"的判定、AC 提交的字段清单。

**改了什么**

- 去掉 `GraphQLExecutor` / `unwrapGraphQL` / 分块请求：`resolve_questions_by_frontend_id(lookup, question_ids)` 接收**已经拿到的** `problemsetQuestionListV2` 响应（`{"data": {"q0": {"questions": [...]}, ...}}`，别名 `q0..qN` 即上游 `buildQuestionLookupQuery` 生成的形状），不再发请求。
- 每条 AC 提交变成一个 `ActivityEvent`：`occurred_at` 取 `timestamp`（秒）否则 `time`（毫秒）；`minutes` 由 `minutesPerProblem` 选项给（默认 30，上游没有时长）；`external_id = leetcode:<id>`，按 id 去重；难度用 `titleSlug` 或 `frontendId` 在 lookup 里查，查不到写 `unknown`。
- `statusDisplay` 只接受 `Accepted` / `AC`。

**怎么验证**：`test_ingest_matches_tasks_by_title_and_skips_the_rest`（两条 AC，`options.lookup` 补难度 `[Easy]`，`minutesPerProblem=45`）。

## 三、ankimcp/anki-mcp-server（MIT）

**源路径 → 目标路径**

| 源（`src/mcp/`） | 复制到 |
| --- | --- |
| `utils/stats.utils.ts`（305 行）：`computeRetention`、`calculateStreak` | `integrations/anki.py`：`compute_retention`、`calculate_streak` |
| `utils/date.utils.ts`（56 行）：`toLocalDayKey`、`localDayStartMs`、`addDaysToDayKey` | `integrations/anki.py`：`to_day_key`、`day_start_ms`、`add_days` |
| `primitives/essential/tools/review-stats/review-stats.tool.ts`（314 行）：`CardReviewTuple` 下标、`button > 0` 过滤、按日聚合、`fetchCollectionReviews` 的对象→元组映射 | `integrations/anki.py`：`normalize_card_reviews`、`review_stats`、`parse_anki` |
| `primitives/essential/tools/review-stats/review-stats.types.ts`（104 行）：`CardReviewTuple`、`CardReviewObject`、`RetentionMetrics`、`ReviewStatsResult.summary` | `integrations/anki.py`：`CardReview`、`Retention`、`ReviewStats`（Pydantic 模型） |

**复制了什么**：按钮语义（1=Again…4=Easy）、记住率公式 `(hard+good+easy)/total`、从今天往回数的连续学习天数、`cardReviews` 九元组布局（下标 3 = 按钮，下标 7 = 用时毫秒）、`getReviewsOfCards` 对象里 `ease` 是按钮 / `time` 是用时的"命名相反"陷阱及映射、`button 0`（手动改期）不计入。

**改了什么**

- 去掉 NestJS `@McpController` / `@Tool` / zod schema / `AnkiConnectClient`：`normalize_card_reviews(result)` 接受 AnkiConnect 原始响应（`{"result": ..., "error": null}` 或裸 `result`），两种形状都归一为 `CardReview`。
- 日界不用服务器本地时区，改用产品唯一时区 `USER_TIMEZONE`（Asia/Shanghai），避免 `backend/app/core/timezone.py` 注释警告的"第二口径"。
- 聚合结果压成**每个学习日一条** `ActivityEvent`：`minutes = ceil(Σ time_ms / 60000)`（日志无用时则退回 `minutesPerReview × 次数`），`occurred_at` = 当天最后一次复习时刻，`external_id = anki:<YYYY-MM-DD>`，摘要含次数、用时、区间统计、连续天数、记住率与各按钮计数。默认窗口为 `[day-6, day]`，`day` 可由 webhook 指定。

**怎么验证**：`test_ingest_pinned_task_anki_github_and_notion`（3 条记录、按钮 3/1/4、各 30 s → 2 分钟、"复习 3 张"、"记住率 67%"）与 `test_parsers_are_pure_functions`（`compute_retention([3,4,2,3,1,3]) == 5/6`、`calculate_streak == 2`、`to_day_key` 跨时区）。

## 四、makenotion/notion-mcp-server（MIT）

**源路径 → 目标路径**

| 源（`src/openapi-mcp-server/`） | 复制到 |
| --- | --- |
| `mcp/proxy.ts`（320 行）：`deserializeParams`、`deserializeValue`、`unwrapJsonString`、`MAX_UNWRAP_DEPTH = 3` | `integrations/notion.py`：`deserialize_params`、`deserialize_value`、`unwrap_json_string`、`MAX_UNWRAP_DEPTH` |

**复制了什么**：修复 issue #176 的"参数被 JSON 编码了不止一次"解包逻辑——只对能解成对象/数组的字符串做转换，解成标量或普通字符串的原样返回，最多解 3 层。

**改了什么**

- 上游是通用 Notion API 代理（OpenAPI → MCP），**没有页面级字段映射**，所以 `page_title` / `parse_notion` 是 GoalRoute 原创按 Notion 页面对象写的：取第一个 `type == "title"` 属性的 `plain_text`，`occurred_at = last_edited_time`（缺省 `created_time`），`minutes = minutesPerUpdate`（默认 15），`external_id = notion:<page id>`，摘要含属性名与 `url`。
- 入参同时接受 `search` 结果 `{"results": [...]}`、单个页面对象、裸数组，以及中继常见的 `{"payload": "<JSON 字符串>"}` 包装（先用上游解包函数解码）。
- 未复制：`openapi/parser.ts`（OpenAPI → JSON Schema 转换）、`client/http-client.ts`、`mcp/token.ts`、代理服务器本体——与"读页面更新记录"无关。

**怎么验证**：`test_ingest_pinned_task_anki_github_and_notion`（双重编码的 `payload` 字符串解出 2 页 → 2 条日志）与 `test_parsers_are_pure_functions`（`'"{\"results\":[]}"'` → `{"results": []}`，`"plain text"`、`"42"` 原样）。

## 五、github/github-mcp-server（MIT）

**源路径 → 目标路径**

| 源 | 复制到 |
| --- | --- |
| `pkg/github/minimal_types.go`（2319 行）：`MinimalCommit` / `MinimalCommitAuthor` / `MinimalCommitInfo` / `MinimalPullRequest` / `MinimalIssue` 字段选择，`newMinimalCommitFromCore` 映射 | `integrations/github.py`：同名 Pydantic 模型 + `minimal_commit`、`minimal_pull_request`、`minimal_issue` |
| `pkg/sanitize/sanitize.go`（527 行）：`FilterInvisibleCharacters` / `shouldRemoveRune` | `integrations/github.py`：`filter_invisible_characters` / `should_remove_rune` |

**复制了什么**：服务端对 `get_commit` / `list_commits` / `pull_request_*` / `issue_*` 返回的精简字段清单（提交：sha、url、message、作者/提交者姓名-邮箱-日期；PR：number、title、state、draft、merged、labels 取 name、additions/deletions/changed_files/commits、merged_at；Issue：number、title、state、labels、closed_at），以及写进 commit message 前过滤零宽字符 / BiDi 控制字符的码点表（U+200B、U+200C、U+200E/F、U+061C、U+00AD、U+FEFF、U+180E、U+E0001、U+E0020–E007F、U+202A–E、U+2066–9、U+2060–4）。

**改了什么**

- Go 结构体 → Pydantic 模型；`commit.GetMessage()` 的 `sanitize.Content` 变成 `filter_invisible_characters(str(message))`。HTML 白名单与代码围栏过滤只对富文本有意义，纯文本摘要用不到，未复制。
- webhook 提交对象用 `id`/`url` 而非 REST 的 `sha`/`html_url`，`minimal_commit` 两者都认；`author`/`committer` 在 webhook 里是 `{name,email,username,date}`。
- `parse_github_push`：每个提交一条事件，标题 = 提交信息首行，`occurred_at` = 作者日期（缺省提交者日期，再缺省 `repository.pushed_at`），`external_id = github:<full_name>:<sha>`；`parse_github_pull_request` / `parse_github_issue` 各一条，`external_id = github:<repo>:<action>:pr-<n>` / `issue-<n>`；`parse_github` 按 `pull_request` / `issue` / `commits` 键分发。
- **`verify_github_signature(raw_body, signature, secret)` 是 GoalRoute 原创**：上游没有 webhook 接收端（`internal/githubapp/githubapp.go` 里只有 App JWT 的 RSA 签名），HMAC-SHA256 + `sha256=<hex>` + `hmac.compare_digest` 按 GitHub Webhook 文档实现。路由层另提供同格式的可选 `X-Webhook-Signature-256` 校验（密钥 `WEBHOOK_PAYLOAD_SECRET`，签名对象为 `canonical_payload(payload)`：排序键、紧凑分隔符、保留 Unicode）。

**怎么验证**：`test_parsers_are_pure_functions`（正确签名 / 错密钥 / 篡改正文 / 无头 / 空密钥）与 `test_ingest_pinned_task_anki_github_and_notion`（push → 1 条日志含 `feat: add webhook ingest`；带正确 `X-Webhook-Signature-256` 放行、错误签名 403 `WEBHOOK_SIGNATURE_INVALID`）。

## 六、punkpeye/awesome-mcp-servers

只作为目录参考（CC0-1.0，README 列表），**没有复制任何代码**。

---

## 七、接入模块行为（`POST /api/v1/webhooks/ingest`）

请求体（`extra="forbid"`，未知字段 422 `INVALID_REQUEST`）：

```json
{
  "source": "leetcode | anki | notion | github",
  "userEmail": "ada@example.com",
  "payload": { "...": "外部服务的原始响应 JSON" },
  "goalId": "可选，限定在某个目标内匹配",
  "taskId": "可选，跳过关键字匹配，全部事件固定写入该任务",
  "options": { "minutesPerProblem|lookup | deck|day|minutesPerReview | minutesPerUpdate | minutesPerCommit": "..." }
}
```

- **鉴权**：请求头 `X-Webhook-Token` 与环境变量 `WEBHOOK_INGEST_TOKEN` 做 `hmac.compare_digest`；未配置、缺失、不匹配一律 `403 WEBHOOK_TOKEN_INVALID`。这是机器对机器的共享密钥入口，没有会话 Cookie，因此不套用 CSRF 依赖；用户由 `userEmail` 显式指定并在服务端解析，所有任务/目标查询都以该 `user_id` 限定，查不到即 `404 RESOURCE_NOT_FOUND`。
- **解析**：`parse_events` 按 `source` 调用解析器；未知选项或无法解析 → `422 WEBHOOK_PAYLOAD_INVALID`（`details.violations[0]` 带原因）。
- **匹配**：事件标题按 `\w+` 切词（长度 ≥ 2，casefold）与任务标题做子串命中计分，任务标题整句出现在事件标题里额外加分；最高分胜出，并列 → `ambiguous_match`，无命中 → `no_matching_task`。两种都不写入。
- **写入**：匹配到的事件按 `tasks.py::create_execution_log` 同一口径落库——`SELECT ... FOR UPDATE` 锁目标、插入 `execution_logs`（`recorded_at = occurred_at`，`content = summary`，`idempotency_key = webhook:<source>:<external_id>`，`request_fingerprint` = 事件 JSON 的 SHA-256，`source_version = revision+1`）、`goals.revision += 1`、写 `goal_audits`（`EXECUTION_LOG` / `LOG` / `actor=USER` / `reason=webhook:...`），单事务提交；唯一索引冲突（并发重放）→ `409 WEBHOOK_CONFLICT`。同一 `(user, task, idempotency_key)` 已存在 → 计入 `skipped` 的 `duplicate`。
- **响应**：`200 {"imported": n, "skipped": [{"externalId","title","reason"}]}`。

调用示例：

```bash
curl -X POST http://127.0.0.1:8000/api/v1/webhooks/ingest \
  -H "X-Webhook-Token: $WEBHOOK_INGEST_TOKEN" -H "Content-Type: application/json" \
  -d '{"source":"github","userEmail":"ada@example.com","taskId":"01M9...","payload":{ "ref":"refs/heads/main","repository":{"full_name":"ada/goalroute","pushed_at":"2025-12-16T02:00:00Z"},"commits":[{"id":"a1b2...","message":"feat: ingest","author":{"name":"Ada","date":"2025-12-16T01:30:00Z"}}]}}'
```

---

## 八、验证记录（2026-12-16，真实执行）

```text
$ ruff check app/services/integrations app/api/routes/webhooks.py tests/api/test_webhooks_ingest.py
All checks passed!
$ mypy   # 本模块 0 错误；仓库整体报错来自其他并行分支新建的 app/services/channels、planning_quality（不在本任务范围）
$ pytest tests/api/test_webhooks_ingest.py -q -p no:cacheprovider   # PostgreSQL 16 @127.0.0.1:5432/goalroute_test
6 passed, 1 warning in 0.44s
$ python3 -B scripts/harness_check.py
All 9 mechanical harness gates PASSED.
```

---

## 九、需要主控合并的共享文件改动

本任务未改动任何既有文件。要让模块生效并通过全部门禁，主控需做以下 4 处改动：

1. **`backend/app/api/router.py`**（注册路由）
   - 第 11 行 `from app.api.routes.tasks import router as tasks_router` 之后新增：
     `from app.api.routes.webhooks import router as webhooks_router`
   - 第 35 行 `app.include_router(demo_router, prefix="/api/v1")` 之后新增：
     `app.include_router(webhooks_router, prefix="/api/v1")`
2. **`backend/tests/api/test_openapi_contract.py`**（注册后路由表必须同步，否则该测试失败）
   - `EXPECTED_OPERATIONS` 集合内（建议放在第 50 行 `("GET", "/api/v1/execution-logs")` 之后）新增：
     `("POST", "/api/v1/webhooks/ingest"),`
   - 同步在 `docs/design/14-接口契约总表.md` §14.1 补一行该接口。
3. **`.env.example`**（85 行文件末尾追加；空值即 403，默认关闭）
   ```
   # Webhook ingest (docs/research/14-借鉴落地-自动打卡与Webhook.md). Empty = endpoint always 403.
   WEBHOOK_INGEST_TOKEN=
   # Optional HMAC key for X-Webhook-Signature-256 over the canonical payload JSON.
   WEBHOOK_PAYLOAD_SECRET=
   ```
   - `docker-compose.yml` 的 `backend` 服务环境段（第 89 行 `MODEL_API_KEY: ${MODEL_API_KEY:-}` 附近）追加 `WEBHOOK_INGEST_TOKEN: ${WEBHOOK_INGEST_TOKEN:-}` 与 `WEBHOOK_PAYLOAD_SECRET: ${WEBHOOK_PAYLOAD_SECRET:-}`，否则容器内读不到。
4. **`.github/secret-scan-allowlist.txt`**（测试口令常量触发 R3；第 54 行 `backend/tests/api/test_agent_ws.py|...` 之后追加）
   ```
   backend/tests/api/test_webhooks_ingest.py|R3_SECRET_ASSIGNMENT|real-db test fixture
   ```
   未加该行时 `make secret-scan` 会在该文件第 35、36、250 行报 `R3_SECRET_ASSIGNMENT`（`PASSWORD`、`WEBHOOK_TOKEN`、测试用 `WEBHOOK_PAYLOAD_SECRET` 三个常量，均为测试占位值）。
