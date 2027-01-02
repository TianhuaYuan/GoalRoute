# GoalRoute 4.0 全链路验收、论文定量实验与前端质量审计套件

> **Thesis Benchmarks, Live E2E Verification & Frontend Readability Audit Suite**
>
> 本目录提供 GoalRoute 4.0 毕业论文第 4/5 章实证跑数、总装全链路 HTTP 回归验收以及全站前端可读性/合规性自动扫描的三套零伪造、一键可复现工程化工具。

---

## 1. 工具总览 (Tools Overview)

| 脚本 | 运行环境 / 依赖 | 典型耗时 | 核心用途 |
| :--- | :--- | :---: | :--- |
| `run_live_e2e_suite.py` | Python 3.12 stdlib + `httpx` | ~14 s（全量 63 项） | 隔离双账号（User A / User B）实时 HTTP E2E 回归：覆盖 GoalRoute 1.0–4.0 全部 8 大领域、CSRF 防护、跨用户 404 隔离、CP-SAT / MUS / CAS 409 / 已完成硬锁、MCP / PAT / WeChat / GRTP / Dojo / Council / 中国连接器与知识库导出 |
| `run_solver_paper_experiments.py` | Python 3.12 + 仓库真实 OR-Tools 9.15 CP-SAT & 校验器 | ~1.2 s（`--quick`）<br>~70 s（`full`, `seed=42`） | 论文第 4/5 章 3 组受控定量实验（规模扩展性、过载 MUS 最小核收敛、普通 LLM 直出基线 vs 消融 vs 完整 GoalRoute），输出 CSV、JSON 与可直接粘贴至 Word/LaTeX 的中文三线表 Markdown |
| `audit_frontend_quality.mjs` | Node.js v22+（零外部 npm 依赖，纯内建 ESM） | ~135–180 ms | 扫描 `frontend/src/**` 与可选渲染 HTML（`--dom-html` / `--live-url`），精准检出 5 类视觉/文案/CSRF 缺陷并输出 0–100 质量评分报告 |

---

## 2. 运行环境准备 (Environment Setup)

假设当前位于工作树根目录（例如 `/Users/zz/Desktop/GoalRoute项目/worktrees/b9-vault-holidays` 或合并后的仓库根目录）：

- **Python（含 `ortools` / `httpx` / `fastapi` / `pydantic`）**：
  - 使用项目虚拟环境或 `uv`：
    ```bash
    export PY="/Users/zz/Desktop/GoalRoute项目/worktrees/b1-engine/backend/.venv/bin/python"
    export PYTHONPATH="$PWD/backend"
    ```
  - 若在已完成依赖安装的根目录，也可直接使用 `uv run --project backend python ...`。
- **Node.js v22+（零外部依赖）**：
  ```bash
  export NODE="/Users/zz/.local/node/node22/bin/node"   # 或系统 PATH 中的 node (>=20)
  ```
- **实时后端服务（仅 `run_live_e2e_suite.py` 需要）**：
  - 默认连接 `http://localhost:8080`（健康检查：`GET /api/v1/health` 返回 `{"status":"ok"}`）。

---

## 3. 工具一：全链路实时 HTTP E2E 验证套件 (`run_live_e2e_suite.py`)

### 3.1 覆盖范围（63 项检查，8 大业务域）

1. **`auth_csrf_isolation`（12 项）**：健康检查、CSRF Cookie 下发（同时兼容 `XSRF-TOKEN` 与 `gr_csrf`）、缺失 `X-XSRF-TOKEN` 403 拦截、User A & User B 隔离注册、`/auth/me`、登出/重登闭环、演示数据播种，以及 User B 越权读写 User A 的 Goal / Task / Proposal / Timeline / Memory / ReviewCard 全部返回 `404`。
2. **`agent_planning_chat`（4 项）**：Mission Runner 多步自治编排、只读副驾对话防误拦截、目标草案与离线规划保留中文标题。
3. **`cpsat_mus_cas_immutability`（7 项）**：CP-SAT 3 变体帕累托只读沙盘、极端过载触发极小 MUS 核与反事实解套、沙盘转提案、`COMPLETED` 任务 100% 强锁 `KEEP`（覆盖沙盘/恶意篡改请求/时间机回滚）、CAS 乐观锁 409 `SOURCE_VERSION_CONFLICT` 拦截、3-Way Rebase 预览、5 分钟反拖延微步拆解。
4. **`routines_memory_cognitive_calendar`（9 项）**：定时例行任务初始化/配置/真实执行、夜间 Dream 整理与 `SKILL.md` 方法卡、认知孪生画像与主动巡检、情景记忆图谱 CRUD 与物理删除、时间机历史帧快照、自然周全局负荷一致性校验、周报桑基/热力图与近期排期预览导出。
5. **`pat_mcp_a2a_mobile_ics`（8 项）**：公开零 PII `/.well-known/agent.json`、未鉴权 `/mcp` 401 封闭与客户端配置清单、MCP JSON-RPC 2.0（`initialize` / `tools/list` / `tools/call`）、PAT 签发/列表/Bearer 鉴权/吊销立即 401、外部 MCP Server CRUD 与跨用户 404、手机端 `mobile/quick-capture`、RFC 5545 `.ics` 日历导出。
6. **`wechat_telemetry_sync`（4 项）**：微信模拟器绑定、消息 → 提案 → 确认落库 → 全局日历与版本同步闭环、主动心跳推送、GRTP 遥测收件箱（未鉴权拦截 + `simulate-sample` → `pending` → `confirm`）。
7. **`dojo_sm2_council`（6 项）**：SM-2 复习卡持久化与评分、伴学知识图谱与双人播客生成、零幻觉带引用问答、测验闪卡落库 SM-2、4 专家圆桌 2 轮辩论、共识转待审 Proposal。
8. **`china_vault_benchmark_extras`（13 项）**：B 站 BV 课表解析、网页剪藏与 SSRF 防护（拦截 `127.0.0.1` 与 `169.254.169.254`）、力扣中国 & Gitee 拉取、5 通道手机推送域名白名单拦截、内存构造 `.docx` MarkItDown 导入、Obsidian `.zip` 真压缩包与 Mermaid 校验、2027 中国法定节假日调休、国产预设与 Flomo 白名单、GitHub 拉取、论文 6 场景 A/B 安全基准、多目标语音捕获、Life-RPG 与 WAV 音频流校验。

### 3.2 CLI 参数与调用示例

| 参数 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `--base-url <url>` | `http://localhost:8080` | 目标 GoalRoute 服务根地址 |
| `--skip-unmerged` | `False` | 合并前分阶段验收模式：将尚未合入的 4.0 端点（404/405/501）标记为 `SKIPPED_UNMERGED` 而非 `FAIL` |
| `--strict` | `False` | 总装终极门禁模式：覆盖 `--skip-unmerged`，要求全部 63 项 **100% PASS**，任何未合入或失败项均返回退出码 `1` |
| `--json-out <path>` | 无 | 导出结构化机器可读 JSON 验收报告 |
| `--timeout <sec>` | `20.0` | 单次 HTTP 请求超时（秒） |
| `--verbose` | `False` | 实时将每项检查结果与耗时流式打印至 stderr |
| `-h, --help` | — | 打印帮助信息并退出 `0` |

```bash
# 合并前对当前实时栈执行（未合入 4.0 端点自动标注 SKIPPED_UNMERGED）
PYTHONPATH=backend "$PY" scripts/thesis_benchmarks/run_live_e2e_suite.py \
  --base-url http://localhost:8080 --skip-unmerged --json-out /tmp/e2e_report.json

# 全部 4.0 分支合入总装后的终极严格验收门禁（要求 63/63 全部 PASS）
PYTHONPATH=backend "$PY" scripts/thesis_benchmarks/run_live_e2e_suite.py \
  --base-url http://localhost:8080 --strict --verbose
```

**当前分支实测基线（`--skip-unmerged`）**：`TOTAL=63`，`PASS=39`，`SKIPPED_UNMERGED=24`，`FAIL=0`，总耗时 ~`14.4 s`。

---

## 4. 工具二：论文第 4/5 章求解器定量实验 (`run_solver_paper_experiments.py`)

直接导入并运行仓库真实求解与验证代码（`task_cpsat_model.py`、`mus_conflict.py`、`pareto_sim.py`、`schedule_validator.py`），**100% 真实计算、零硬编码/零伪造数字、严格零 `NaN`/`Inf`**，固定 `seed=42` 完全可复现。

### 4.1 CLI 参数与复现命令

| 参数 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `--seed <int>` | `42` | 全局确定性随机种子（各实验使用隔离派生子种子，子集运行结果一致） |
| `--output-dir <dir>` | `scripts/thesis_benchmarks/sample_output` | 产物输出目录 |
| `--trials <int>` | `5` | 实验 1 每 `(N, W)` 单元重复次数基数（实验 2/3 自动按比例扩展至 10 组） |
| `--quick` | `False` | 快速冒烟模式（缩减规模，`< 2s` 完成，供 CI/单元测试使用） |
| `--experiments <spec>` | `all` | 运行指定实验：`all` 或逗号分隔子集（如 `1,2`、`3`） |
| `-h, --help` | — | 打印帮助信息并退出 `0` |

```bash
# 完整论文级实验复现（生成全部 5 份产物，约 70 s）
PYTHONPATH=backend "$PY" scripts/thesis_benchmarks/run_solver_paper_experiments.py \
  --seed 42 --trials 5 --experiments all

# 快速冒烟验证（< 2 s，输出至临时目录）
PYTHONPATH=backend "$PY" scripts/thesis_benchmarks/run_solver_paper_experiments.py \
  --quick --seed 42 --output-dir /tmp/solver_quick
```

### 4.2 `sample_output/` 论文产物指南（直接用于第 4/5 章）

| 产物文件 | 内容与论文引用建议 |
| :--- | :--- |
| `sample_output/thesis_tables_ch4.md` | **论文可直接粘贴版**：包含实验软硬件环境、复现命令、三张标准中文三线表（**表 4-1** 扩展性与时延、**表 4-2** 过载 MUS 收敛、**表 4-3** 神经符号系统对照与消融）及精炼实证分析段落，可直接导入 Word 或转为 LaTeX `booktabs` |
| `sample_output/exp1_scalability.csv` | 实验 1 原始数据（15 行：`N ∈ {10, 20, 40, 60, 100}` × 周预算 `{300, 480, 720}` min/周，共 75 次真实 CP-SAT 求解，可用于 Python/Matplotlib 绘制双轴时延扩展曲线） |
| `sample_output/exp2_mus_convergence.csv` | 实验 2 原始数据（4 行：过载 `{110%, 135%, 160%, 200%}`，共 40 例 MUS 收敛 + 4 例端到端 Pareto 反事实解套复验，可用于绘制约束压缩柱状图） |
| `sample_output/exp3_neurosymbolic_comparison.csv` | 实验 3 原始数据（3 行：普通大模型直出基线 / 消融对照 / 完整 GoalRoute，共 10 组多阶段负载 120 项待办 + 120 项已完成任务） |
| `sample_output/summary.json` | 完整结构化实验元数据、配置、分项汇总与明细指标（经 `allow_nan=False` 严格校验） |

**实测核心结论速览（`seed=42`, `full`, 69.96 s）**：
- **实验 1（扩展性）**：$N \le 40$ 全部百毫秒级收敛（`P50 = 8.27–222.73 ms`），$N=100$ 交互预算内 `100.0%` 可行；全量 75 次求解总体最优率 **`90.67%`**、可行率 **`100.0%`**、独立校验器通过率 **`100.0%`**。
- **实验 2（过载 MUS）**：四档过载冲突检出率 **`100.0%`**，平均硬约束由 `81.7` 条先经 CP-SAT 初始核缩至 `22.6` 条再收敛为仅 **`11.35`** 条极小核（相对全约束压缩率 **`86.1%`**，证明最小率 **`100.0%`**，定向松弛恢复与 Pareto 反事实恢复均 **`100.0%`**，平均耗时 **`330.1 ms`**）。
- **实验 3（神经符号对照与消融）**：普通大模型直出基线存在 `40.0%` 容量违规、`11.7%` 已完成误改与 `100.0%` 依赖/截止违规，真实按期完成率 `61.7%`；引入 CP-SAT 与已完成硬锁（消融）后硬违规全部归零（`0.0%`），按期完成率 `63.3%`；开启认知乐观偏差校准（EWMA 自动学得 `1.35×`）的完整 GoalRoute 在保持 **0% 硬违规** 的同时将真实按期完成率提升至 **`89.2%`**（较消融 **`+25.8 pp`**，较直出基线 **`+27.5 pp`**）。

---

## 5. 工具三：全站前端质量与可读性扫描器 (`audit_frontend_quality.mjs`)

基于自研偏移量保持词法分析与平衡括号解析（零外部依赖，Node.js v22+ 原生 ESM），精准剔除注释（`//`、`/* */`、`{/* */}`）与正则表达式字面量，避免误报。

### 5.1 审计维度与评分模型（满分 100）

| 类别 ID | 最高扣分 | 检出内容 |
| :--- | :---: | :--- |
| `tiny_font` | -25 | `text-[10px]` / `text-[11px]` / `text-[12px]`（及任意 `<=12px` / `<=0.75rem` / `<=9pt`）、CSS `font-size`、JS/SVG `fontSize`（`text-xs` 单独记为 `warning` 建议项，不扣硬分） |
| `low_contrast_and_legacy_vars` | -20 | 低对比灰阶 `#686e78` / `#7a808b`（含 `rgb()` 等价形式）与碎片化旧版 CSS 变量 `--fs-*` / `--gb-*` / `--m3-*`（区分定义与引用） |
| `missing_csrf_fetch` | -25 | 多行手写写请求 `fetch(..., { method: 'POST'|'PUT'|'PATCH'|'DELETE' })` 缺失 `X-XSRF-TOKEN`（自动识别同文件/导入 CSRF 辅助函数与本地变量，同时提示缺失 `credentials: 'include'`） |
| `dev_jargon_mock` | -15 | 面向用户的研发黑话与假数据标记：`provider=mock`、`【模拟回复`、`演示 · `、`520 分钟`、`26-char ULID`、`Confirm Apply`（正文泄露 `sv-N` 与 `离线高保真模拟器` 记为 `warning`） |
| `native_ui_emoji` | -15 | 界面模板与文案中的原生 Unicode Emoji 图标（排除常规排版符号如 `©`、`®`、`™`、`↗`、`↩` 与调试日志） |

### 5.2 CLI 参数与调用示例

| 参数 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `--root <path>` | `frontend/src` | 扫描目标目录或单文件 |
| `--json` | `False` | 输出完整机器可读 JSON 报告 |
| `--out <path>` | 无 | 同时将报告写入指定文件 |
| `--dom-html <path>` | 无 | 轻量 DOM/HTML 模式：扫描本地渲染后的 HTML 文件 |
| `--live-url <url>` | 无 | 实时抓取并扫描在线页面 HTML（基于 Node 22 原生 `fetch`） |
| `--include-tests` | `False` | 是否包含 `*.test.*` / `*.spec.*` / `__tests__` 文件 |
| `--max-findings <n>` | `60` | Markdown 报告展示的明细上限（优先展示 CSRF / 黑话 / Emoji / 低对比灰阶高信号项） |
| `--fail-on-error` | `False` | 存在任意硬错误时返回退出码 `1`（用于 CI / 总装门禁） |
| `-h, --help` | — | 打印帮助信息并退出 `0` |

```bash
# 扫描真实前端源码并输出 Markdown 摘要报告（约 150 ms）
"$NODE" scripts/thesis_benchmarks/audit_frontend_quality.mjs

# 导出完整 JSON 并在发现硬违规时返回非零退出码（总装门禁）
"$NODE" scripts/thesis_benchmarks/audit_frontend_quality.mjs \
  --root frontend/src --json --out /tmp/ui_audit.json --fail-on-error

# 扫描本地构建产物或在线页面渲染 HTML
"$NODE" scripts/thesis_benchmarks/audit_frontend_quality.mjs --dom-html frontend/dist/index.html
"$NODE" scripts/thesis_benchmarks/audit_frontend_quality.mjs --live-url http://localhost:5173
```

**当前未合入前端基线（145 份非测试文件，~150 ms）**：评分 `28.7 / 100`（`F`），硬违规 `2814` 处（`tiny_font=836`、`low_contrast_and_legacy_vars=1967` 含 `#686E78`×1、`missing_csrf_fetch=2` 精准定位 `features/showcase/benchmarkApi.ts:404,928`、`dev_jargon_mock=9`、`native_ui_emoji=0`），用于前端 11 窗口合入后的前后量化对比（目标清零所有硬违规至 `100 / 100` `A+`）。

---

## 6. 单元测试与总装验收流程 (Unit Tests & Final Assembly Gate)

### 6.1 运行本套件自动化测试与静态检查

```bash
# 1. Ruff 静态检查（要求 0 warnings）
uvx ruff check --config backend/pyproject.toml scripts/thesis_benchmarks backend/tests/e2e_suite

# 2. Pytest 全量单测与集成测试（覆盖 3 脚本 --help、OR-Tools --quick 实跑、前端正/反例夹具、E2E MockTransport）
PYTHONPATH=backend uv run --no-project --python "$PY" --with pytest \
  pytest backend/tests/e2e_suite -v
```

### 6.2 GoalRoute 4.0 总装合入验收清单

当所有后端（B1–B9）与前端（F1–F11）窗口合入主干并启动完整栈后，按以下 3 步完成终极验收与论文定稿跑数：

1. **后端 63/63 全链路严格验收**：
   ```bash
   PYTHONPATH=backend "$PY" scripts/thesis_benchmarks/run_live_e2e_suite.py \
     --base-url http://localhost:8080 --strict --json-out /tmp/goalroute40_final_e2e.json
   ```
   验收标准：`PASS=63`, `SKIPPED_UNMERGED=0`, `FAIL=0`, `EXIT=0`。
2. **全站前端视觉与安全零违规门禁**：
   ```bash
   "$NODE" scripts/thesis_benchmarks/audit_frontend_quality.mjs \
     --root frontend/src --fail-on-error
   ```
   验收标准：`Score = 100 / 100 (Grade A+)`, `Hard Violations = 0`, `EXIT=0`。
3. **论文第 4/5 章定稿跑数刷新**：
   ```bash
   PYTHONPATH=backend "$PY" scripts/thesis_benchmarks/run_solver_paper_experiments.py --seed 42
   ```
   直接从 `scripts/thesis_benchmarks/sample_output/thesis_tables_ch4.md` 与 3 份 CSV 导出数据至论文定稿。
