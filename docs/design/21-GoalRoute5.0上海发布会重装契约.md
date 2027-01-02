# GoalRoute 5.0 工程重装共享契约（真大模型 · 真联网深研 · 真 GitHub 路线图 · 丝滑五空间交互）

> **用途**：锁定 8 个并行开发窗口（4 后端 + 4 前端）的接口契约、数据结构、跨功能跳转总线与文件归属边界，保证 **零合并冲突**、**100% 真实数据与真实 LLM/联网能力**、以及 **Linear × Perplexity × Craft 级丝滑交互**。

---

## 1. 全局硬红线（8 窗口共用）

1. **真实优先、优雅兜底**：所有 AI 能力必须优先读取用户当前生效的模型配置（`resolve_model_config(settings, session)`，已兼容 `MODEL_PROVIDER=deepseek|qwen|zhipu|siliconflow|openai`），严禁无视已配置的 API Key 硬返回模板！
2. **思考模型兼容（如 `deepseek-flash` / `deepseek-reasoner`）**：
   - 凡调用 `/chat/completions`，`max_tokens` **不得低于 `2048`**（避免 `reasoning_content` 吃光预算导致 `content` 为空）。
   - 同时提取 `message.content` 与可选 `message.reasoning_content`（截断至 ≤600 字放入 `reasoningSummary`），前端用可折叠「思考过程」胶囊优雅展示。
   - 响应统一携带 `llmUsed: bool`、`modelName: str`、`reasoningSummary: str | None`。
3. **安全与隔离红线**：
   - 全部接口严格执行租户隔离（`user_id == user.id`，越权统一 `404`）；写接口强制 `require_user_with_csrf`（前端携带 `credentials: 'include'` + `X-XSRF-TOKEN`）。
   - 联网抓网页必须过 SSRF 防护（拒绝内网 IP、`127.0.0.1`、`169.254.x.x`、非 `http/https`、响应上限 2MB、超时 ≤8s）。
   - 任何写入正式 `Goal/Stage/Task` 的 AI 提案坚持先审后写（`Proposal(status="PENDING_REVIEW")` + `COMPLETED -> KEEP` 不可变），仅用户明确点击「导入/安装路线图」时才原子创建新目标。
   - **严禁触碰** `docs/thesis/`、`docs/demo/`、`docs/thesis/PROTECTED_MANIFEST.txt` 中 183 个冻结文件。
   - **严禁提交 `.env` 或任何真实 API Key / Token**，提交前 `secret-scan` 必须 PASS。
4. **前端体验硬红线**：
   - **一屏一焦点（Zero Vertical Dumping）**：严禁在同一页上下硬叠 2~3 个巨型独立面板！用干净分段胶囊（`AnimatedTabs`）或抽屉渐进展开。
   - **排版与无障碍**：中文正文/标签/徽章硬底线 **`>= 13px`**；Midnight Atelier 暗夜 & Editorial Warm Ivory 暖瓷双模 WCAG AA `>= 4.5:1`；**零原生 Emoji**（全部使用 `lucide-react` 图标）；**零研发黑话**（禁止出现 `mock`、`sv-`、`CP-SAT`、`RAG`、`SM-2` 作为主菜单名，技术原理折叠进 `⇧X` 或「查看原理」）。

---

## 2. 后端共享 API 契约（全部 strict `camelCase`）

### 2.1 统一真 LLM 引擎（窗 1：`backend/app/services/live_llm.py`）
提供给所有后端服务复用的轻量接口：
- `is_live_llm_available(settings: Settings, session: Session | None = None) -> bool`
- `complete_chat_sync(settings, session, *, system_prompt: str, user_prompt: str, temperature: float = 0.4, max_tokens: int = 2400, json_mode: bool = False, timeout_seconds: float | None = None) -> LlmCompletionResult`
- `LlmCompletionResult(ok: bool, content: str, reasoning_summary: str | None, model_name: str, latency_ms: int, error: str | None)`
- `parse_json_relaxed(text: str) -> dict | list | None`（兼容 markdown 代码块与思考模型前后文）

### 2.2 后台定时例行调度器（窗 1：`backend/app/services/routine_scheduler.py`）
- 在 `backend/app/main.py` lifespan 中启动后台 `asyncio.Task`（仅非 pytest 环境，检查 `APP_ENV != "test"` 且 `PYTEST_CURRENT_TEST` 未设置），每 60 秒扫描启用且到点的 `AgentRoutine` 并真实执行。
- `GET /api/v1/routines` 响应新增可选字段 `schedulerActive: bool`、`nextScanInSeconds: int`。

### 2.3 真联网深度研究引擎（窗 2：`backend/app/api/routes/deep_research.py`）
零新迁移表（报告持久化于现有 `user_memory_items`，`kind="research_report"`）：
- `POST /api/v1/research/run` (`require_user_with_csrf`)
  - Request: `{ query: str, mode?: "deep" | "academic" | "github" | "url", targetUrl?: str | null, goalId?: str | null, maxSources?: int (default 6) }`
  - Response:
    ```json
    {
      "reportId": "res_xxx",
      "query": "...",
      "mode": "deep",
      "title": "...",
      "executiveSummary": "...",
      "markdownReport": "## ...\n... [1] ... [2]",
      "keyTakeaways": ["..."],
      "recommendedActions": [
        { "title": "...", "stageTitle": "...", "plannedMinutes": 45, "priority": "HIGH", "completionCriteria": "..." }
      ],
      "sources": [
        { "index": 1, "title": "...", "url": "https://...", "domain": "github.com", "provider": "github|bing|ddg|arxiv|wiki|hn|web", "snippet": "...", "fetchedFullText": true }
      ],
      "steps": [
        { "step": "decompose|search|read|synthesize", "label": "...", "status": "done", "durationMs": 420, "detail": "..." }
      ],
      "llmUsed": true,
      "modelName": "deepseek-flash",
      "reasoningSummary": "...",
      "totalLatencyMs": 3200,
      "createdAt": "2027-01-02T..."
    }
    ```
- `POST /api/v1/research/stream` (`require_user_with_csrf`): 返回 `text/event-stream` SSE，逐阶段推送 `event: step`（`decompose` / `search` / `read` / `synthesize`）、`event: source`、`event: done`（完整 report JSON）。
- `GET /api/v1/research/history` (`require_user`): 返回当前用户最近 20 条深度研究报告摘要列表 `{ items: [...] }`。
- `GET /api/v1/research/{reportId}` (`require_user`): 获取单篇完整报告（跨用户 404）。
- `POST /api/v1/research/{reportId}/to-proposal` (`require_user_with_csrf`): Body `{ goalId?: str | null, weeklyAvailableMinutes?: int }` → 将报告 `recommendedActions` 经 `evaluate_commands` 封装成标准 `Proposal(status="PENDING_REVIEW")` 或创建新目标草案，返回 `{ proposalId, goalId, goalTitle, taskCount, createdNewGoal }`。
- `POST /api/v1/research/{reportId}/to-dojo` (`require_user_with_csrf`): Body `{ goalId?: str | null }` → 直接调用 `knowledge_dojo` 将报告转化为双人播客 + 概念图谱 + 费曼测验，返回标准 Dojo bundle + `reportId`。
- `POST /api/v1/research/fetch-url` (`require_user_with_csrf`): Body `{ url: str }` → SSRF 安全抓取单页正文转干净 Markdown。

### 2.4 真 GitHub 开源路线图直连引擎（窗 3：`backend/app/api/routes/roadmaps.py`）
- `GET /api/v1/roadmaps?category=&refresh=false` (`require_user`)
  - 精选 **12 个真实 GitHub 开源学习/成长仓库**（含 `kamranahmedse/developer-roadmap`、`datawhalechina/hello-agents`、`datawhalechina/happy-llm`、`datawhalechina/self-llm`、`Snailclimb/JavaGuide`、`CyC2018/CS-Notes`、`doocs/leetcode`、`PKUanonym/REKCARC-TSC-UHT`、`mlabonne/llm-course`、`microsoft/ai-agents-for-beginners`、`doocs/source-code-hunter`、`freeCodeCamp/freeCodeCamp`），实时调用 GitHub API（带 `follow_redirects=True`、10 分钟内存缓存、`GITHUB_TOKEN` 可选提额）获取真实 `stars`、`language`、`updatedAt`、`repoUrl`、`topics`、`chapters`。
  - Response: `{ total, liveGithubCount, categories, items: [RoadmapItemOut] }`
- `GET /api/v1/roadmaps/search-github?q=...` (`require_user`): 实时调用 GitHub Repository Search API 返回前 8 个高星开源学习/项目仓库供一键编译。
- `GET /api/v1/roadmaps/{slug}` (`require_user`): 返回实时拉取的 README 摘要、真实目录树章节、预估总分钟数与示例复习卡片。
- `POST /api/v1/roadmaps/compile-github` (`require_user_with_csrf`):
  - Request: `{ repoUrl: str, weeklyAvailableMinutes?: int (default 360), focusNote?: str, autoInstall?: bool (default false), startDate?: str | null, includeFlashcards?: bool (default true) }`
  - 实时抓任意 GitHub 仓库元数据 + 目录树 + README → 调用真 LLM（无 Key 时用目录结构确定性编译）拆解出阶段/任务/验收标准/闪卡；若 `autoInstall=true` 则直接经 CP-SAT 认知校准原子写入 PostgreSQL 生成真实 `Goal/Stage/Task/ReviewCard`！
- `POST /api/v1/roadmaps/{slug}/install` (`require_user_with_csrf`):
  - Request 兼容 `{ weeklyAvailableMinutes, startDate, applyCognitiveCalibration, includeFlashcards }` **以及** 旧字段 `{ weeklyMinutes, importFlashcards }`（零 422！）。
  - 返回 `{ goalId, slug, title, repoFullName, repoUrl, stageCount, taskCount, flashcardCount, estimatedWeeks, appliedOptimismRatio, startDate, dueDate, totalPlannedMinutes }`。
- 同步修复 `backend/app/api/routes/blueprints.py` 兼容 `weeklyMinutes` / `importFlashcards` 字段别名。

### 2.5 开放 MCP 工具增强 & 音频/备份全闭环（窗 4）
- 增强 `open_mcp.py` 内置工具，增加 `goalroute_web_search` 与 `goalroute_github_roadmap_lookup`，并确保 `POST /api/v1/open-mcp/servers/{id}/call-tool` 对内置演示服务器 `http://localhost:8000/mcp` 100% 实机调通。
- 确认 `GET /api/v1/audio/ambient-presets`、`POST /api/v1/audio/podcast-export`（返回真实 WAV base64/流 + SRT/LRC）、`GET /api/v1/portability/backup.json`（含 `X-Backup-SHA256` 响应头，支持浏览器直接下载 `.json`）全链路 200 OK。

---

## 3. 前端 5 大空间架构与丝滑跨页流转总线（窗 5~8）

### 3.1 极简 5 空间导航（消灭所有拼盘堆叠与抽象黑话）
`WorkspaceSpace = 'home' | 'discover' | 'plan' | 'memory' | 'connect' | 'lab' | 'settings'`
1. **`home`（指挥台）**：统一超级 AI 指挥台（4 模式胶囊：`自由问答` / `联网深研` / `规划排期` / `四专家辩论`，同一输入、共享真 LLM 记忆 + 可折叠「思考过程」）+ 今日焦点 + 真实周负荷脉搏。
2. **`discover`（探索与研究）**：3 个干净横向子页（每次只显一页）：
   - `research`（联网深度研究）→ 插槽 `deep-research`（窗 6）
   - `roadmaps`（GitHub 开源路线）→ 插槽 `github-roadmaps`（窗 7）
   - `dojo`（知识与播客）→ 插槽 `knowledge-dojo`（窗 7）
3. **`plan`（计划与专注）**：4 个干净横向子页（彻底拆散专注与成长）：
   - `route`（路线与日历）
   - `simulate`（排期推演与撤销）
   - `focus`（心流专注 — 纯粹计时+微步+真实 WAV 白噪，不再塞 RPG）
   - `growth`（成长与复盘 — 专属承接 RPG 技能树 + 周报 + 情绪精力曲线 + 1080×1440 海报）
4. **`memory`（记忆与自动）**：3 个干净横向子页（彻底拆散 3 面板硬叠）：
   - `profile`（记忆与画像：认知画像 + 情景记忆图谱）
   - `automation`（定时自动化：真后台例行守护 + 睡眠方法卡）
   - `review`（间隔复习：SM-2 复习卡片专场）
5. **`connect`（连接与数据）**：3 个干净横向子页：
   - `wechat`（微信与手机）
   - `mcp`（开放 MCP 工具）
   - `import`（导入与备份：用干净分段胶囊切换 `课程与网页` / `本地文档与 Obsidian` / `迁移与加密备份`，零纵向硬叠！）
- **旧 URL 向下兼容**：`?space=plan&tab=dojo` 自动平滑重定向到 `?space=discover&tab=dojo`；`?space=memory&tab=skills` 自动映射到 `?space=memory&tab=automation`。

### 3.2 跨功能丝滑跳转总线（`frontend/src/shared/events/flowBus.ts`）
所有组件通过强类型事件直接带上下文跳转，零手动复制粘贴：
- `emitFlow({ type: 'research-topic', query, mode?, goalId? })` → 跳转 `discover / research` 并自动触发调研
- `emitFlow({ type: 'compile-github', repoUrl?, query? })` → 跳转 `discover / roadmaps` 并预填编译
- `emitFlow({ type: 'open-podcast', goalId?, sourceText?, title?, autoSynthesize?: true })` → 跳转 `discover / dojo` 并直接加载/生成播客
- `emitFlow({ type: 'start-focus', taskId, goalId? })` → 跳转 `plan / focus` 并锁定该任务
- `emitFlow({ type: 'review-proposal', proposalId?, goalId? })` → 跳转 `plan / simulate` 打开差异审批视图
- `emitFlow({ type: 'open-growth', openCheckin?: boolean })` → 跳转 `plan / growth`

---

## 4. 8 窗口零冲突文件归属表

| 窗口 | 分支名 | 独占修改目录 / 文件 | 禁止修改 |
| :---: | :--- | :--- | :--- |
| **窗 1** | `feat/v5-be-1-live-llm-scheduler` | `backend/app/services/live_llm.py`, `routine_scheduler.py`, `advisory_council.py`, `knowledge_dojo.py`, `agent_missions.py`, `benchmark_lab.py`, `backend/app/main.py`, `backend/app/api/routes/routines.py`, `backend/tests/test_v5_live_llm.py` | `deep_research*`, `github_roadmaps*`, `roadmaps.py`, `blueprints.py`, `router.py`, `frontend/` |
| **窗 2** | `feat/v5-be-2-deep-research` | `backend/app/services/web_search.py`, `deep_research.py`, `backend/app/api/routes/deep_research.py`, `backend/tests/test_v5_deep_research.py`（总装时统一接 `router.py`） | `live_llm.py`, `github_roadmaps*`, `frontend/` |
| **窗 3** | `feat/v5-be-3-github-roadmaps` | `backend/app/services/github_roadmaps.py`, `backend/app/api/routes/roadmaps.py`, `backend/app/api/routes/blueprints.py`, `backend/tests/test_v5_github_roadmaps.py`（总装时统一接 `router.py`） | `live_llm.py`, `deep_research*`, `frontend/` |
| **窗 4** | `feat/v5-be-4-ecosystem-e2e` | `backend/app/services/integrations/open_mcp.py`, `backend/app/api/routes/open_mcp.py`, `backend/app/api/routes/audio_studio.py`, `backend/app/api/routes/portability.py`, `scripts/thesis_benchmarks/run_live_e2e_suite.py`, `backend/tests/test_v5_ecosystem_live.py` | `live_llm.py`, `deep_research*`, `github_roadmaps*`, `frontend/` |
| **窗 5** | `feat/v5-fe-1-ia-unified-command` | `frontend/src/shared/events/flowBus.ts`, `frontend/src/features/workspace/*`, `frontend/src/features/agent-home/*` | `deep-research/`, `blueprints-journal/`, `knowledge-studio/`, `focus-station/`, `life-rpg/`, `backend/` |
| **窗 6** | `feat/v5-fe-2-deep-research-ui` | `frontend/src/features/deep-research/*`（新目录） | `workspace/`, `blueprints-journal/`, `knowledge-studio/`, `backend/` |
| **窗 7** | `feat/v5-fe-3-github-roadmaps-dojo` | `frontend/src/features/blueprints-journal/*`, `frontend/src/features/knowledge-studio/*` | `workspace/`, `deep-research/`, `focus-station/`, `life-rpg/`, `backend/` |
| **窗 8** | `feat/v5-fe-4-silky-craft-closures` | `frontend/src/features/focus-station/*`, `frontend/src/features/life-rpg/*`, `frontend/src/features/portability-guide/*`, `frontend/src/features/china-connectors/*`, `frontend/src/features/doc-vault/*`, `frontend/src/features/calendar/*`, `frontend/src/features/tasks/*` | `workspace/`, `deep-research/`, `blueprints-journal/`, `knowledge-studio/`, `backend/` |
