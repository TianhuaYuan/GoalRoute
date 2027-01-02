# PITFALLS — 坑与现行裁决

> 维护规则：顶部「现行裁决」是当前真值；正文为带日期的证据库。新增或改写坑目时**同轮检查现行裁决页**。
> 预算：单条坑目 ≤ 12 行、≤ 600 字；被推翻标「作废」或「已被 P-xxx 取代」，不删原文。
> 冲突裁决顺序：**现行裁决页 > 现行看板 > 台账正文 > 历史归档**。

## 现行裁决

1. 越权访问一律返回 `404 RESOURCE_NOT_FOUND`，未认证返 `401`，CSRF 与登录校验遵守常量时间与防枚举口径（`D02`、`P-安全-01`、`P-安全-02`、`P-安全-03`）。
2. OpenAI 兼容模型（DeepSeek 等）按 `json_object` + 服务端二次校验 + `OUTPUT_MAX_TOKENS=16384` 与 `reasoning_effort=none` 运行，空内容/非法 JSON 仅重试一次（`D09`、`P-模型-01`、`P-模型-02`）。
3. `empty-goal-with-deadline` 截止日期冲突场景存在已知系统性容量超载，不得外推为“普遍零超载”（`P-模型-03`、`EXP-006`）。
4. 动态测试数、路由数与迁移头统一由 `scripts/repo_facts.py` 现算，严禁手抄进治理文档或 `STATE.md`（`D13`、`P-治理-01`）。
5. 分支内临时计划/交接放 `docs/active/`（合入 `main` 前删）；长期跨会话记忆与里程碑交接放 `memory/`（`D13`、`D16`、`P-治理-02`）。
6. 直接复制的开源模块保留出处与许可证头；接入规划、对话或 Confirm Apply 写路径前必须过 Mode 3 审查（`D15`、`P-治理-03`）。
7. 任务编号统一用 `Txx`，不与旧分期 `P0–P3` 或坑编号 `P-<类>-<号>` 混用（`D16`、`P-治理-04`）。
8. 跨平台文件保持 UTF-8（无 BOM）+ LF，仅 `scripts/windows/*.ps1` 为 CRLF；禁止提交 `.env` 与本地缓存残留（`D13`、`P-工程-01`）。
9. 新克隆或 Windows 开发机默认未自动启用 `.githooks/`，提交前须先运行 `make hooks` 或显式跑门禁脚本（`P-工程-02`）。
10. 生产 / 共享 / 公网环境部署维持 **BLOCK**，须用户书面解除（`D10`、`D11`）。
11. 全站前端视觉与组件统一消费 `tokens.css`（默认浅色 + 暗色达标，废除 4 皮肤暗黑极光与毛玻璃），并强制通过零命中门禁（0 裸色 / 0 裸 `ease` / 0 粗左边框 / 0 裸原生控件 / 0 emoji 图标）及亮暗双视口真机预览（`D17`）。
12. 后续开发须对齐 `docs/thesis/proposal/` 中的开题 v3、12/7 导师检查要求（突出智能体控制层与多目标整合）及 **2027-01-17 完整系统交付红线**，临近红线勿向核心写路径盲目堆叠未验证大改（`P-治理-05`）。

## 安全类

**P-安全-01：非 ASCII `X-XSRF-TOKEN` 触发 500 异常（2026-11-04）**
- *现象/证据*：`hmac.compare_digest` 直接比较字符串，非 ASCII 请求头抛 `TypeError`，变成 `500 INTERNAL_ERROR` 而非 `403 CSRF_TOKEN_INVALID`（见 `docs/testing/04-安全审查报告.md` §3.3 F-1）。
- *解法*：`backend/app/core/security.py` 的 `tokens_match` 改为先 UTF-8 编码再常量时间比较，已补回归测试。

**P-安全-02：未知邮箱登录跳过 Argon2 造成时序枚举（2026-11-04）**
- *现象/证据*：邮箱不存在时跳过密码哈希验证，与密码错误存在可测量响应时间差（见 `docs/testing/04-安全审查报告.md` §3.3 F-2）。
- *解法*：使用 `verify_login_password` 对未知邮箱也执行一次固定 dummy Argon2 校验，统一返回 `401 INVALID_CREDENTIALS`。

**P-安全-03：Proposal 读取需同时校验所属目标归属权（2026-11-04）**
- *现象/证据*：`load_proposal` 若仅校验 Proposal 的 `user_id` 而未二次限定 `Goal.user_id`，在异常数据或迁移错配时存在跨账号暴露风险（见 `docs/testing/04-安全审查报告.md` §2.4 F-3）。
- *解法*：查询目标时必须同时带 `Goal.id + Goal.user_id`，不匹配即返回 `404`。

## 模型与规划类

**P-模型-01：DeepSeek `/chat/completions` 不支持 `json_schema`（2026-11-13）**
- *现象/证据*：prompt v1 未含 `json` 字样与形状示例，15 条命令全部被 `extra="forbid"` 判废并回退确定性 planner（见 `docs/testing/evidence/2026-11-13/real-provider/README.md` §4/§5）。
- *解法*：固定走 `response_format={"type":"json_object"}`，提示词明确含 `json` 与 `StageDraft`/`TaskDraft` 样例，并由服务端二次校验。

**P-模型-02：thinking 模式挤占 `completion_tokens` 触发截断（2026-11-13）**
- *现象/证据*：`max_tokens=4096` 且 `reasoning_effort=high` 时，ADJUSTMENT 场景撞 `finish_reason=length`；均值耗时 5.75 s 且达标 14/15（见 `real-provider/README.md` §3/§5）。
- *解法*：默认 `OUTPUT_MAX_TOKENS=16384`、`reasoning_effort=none`（15/15、2.77 s）；对 `length` 不重试，仅对空内容/非法 JSON 重试一次。

**P-模型-03：截止日期与体量冲突用例容量系统性超载（2026-11-13）**
- *现象/证据*：`empty-goal-with-deadline` 在 v2.1/v2.2/v2.3 三个提示词版本下均 7–9/10 轮失败，maxRatio 最高 1.60（见 `real-provider/README.md` §7）。
- *解法*：如实标注局限；后续若需强阻断须由项目负责人拍板并评估服务端校验拒绝策略。

## 治理与协作类

**P-治理-01：文档硬编码动态数字导致事实源漂移（2026-12-12）**
- *现象/证据*：重构前静态文档硬编码迁移号 `0009` 与测试数 `224`/`228`，与实际 `0011` 及最新用例严重脱节（见 `docs/decisions/0013-Agent工程操作系统重构.md`）。
- *解法*：动态计数统一由 `scripts/repo_facts.py` 现算，文档只保留指针与结构性快照。

**P-治理-02：中心化大文档引发并行分支合并冲突（2026-12-12）**
- *现象/证据*：2026-12-06 跨分支集成 6 个冲突文件中有 5 个是中心化治理文档（见 `ADR-0013`）。
- *解法*：执行分支临时计划放 `docs/active/<slug>.md` 并在 PR 合入时删除；长期记忆由主协调 Agent 独占收口。

**P-治理-03：直接复制开源模块存在许可证与写路径风险（2026-12-16）**
- *现象/证据*：部分复用来源含 AGPL-3.0 / CC BY-NC-ND 4.0 或无 LICENSE；多个服务包尚未接入审批与写路径（见 `ADR-0015`）。
- *解法*：保留文件头出处与许可证说明；对外分发前由负责人复核，接入写路径前必做 `make review-pack` 与 Mode 3 审查。

**P-治理-04：任务编号 `P0` 易与旧分期冲突（2026-12-28）**
- *现象/证据*：历史文档已出现 `P1`（如 `2026-11-03-P1关闭缺口清单.md`），再以 `P0-n` 编号会混淆分期与任务。
- *解法*：本项目现行看板任务统一使用 `Txx` 前缀，不复用 `P0–P3` 或 `P-<类>-<号>`。

**P-治理-05：跨设备开发易缺失开题 v3、导师反馈与 1/17 红线上下文（2027-01-02）**
- *现象/证据*：仓库此前仅有早期 `选题报告_v7.docx`（含已淘汰旧栈），缺失已定稿开题 v3、12/7 导师检查记录（强调智能体控制层与多目标整合）及系形成性评价表（2027-01-17 完整系统红线）。
- *解法*：已将三份权威原件及索引统一收入 `docs/thesis/proposal/`，跨设备讨论或派单前先核对边界与 1/17 红线，不以旧选题 v7 替代现行范围。

## 工程与环境类

**P-工程-01：临时残留、绝对路径与行尾差异触发门禁拦截（2026-12-13）**
- *现象/证据*：`.pyc`、`__pycache__`、`frontend/dist`、宿主机绝对路径或 CRLF 行尾会被 `harness_check.py` / `scan_secrets.py` / CI 阻断。
- *解法*：用 `python3 -B` 跑脚本，收尾执行 `make clean && make check`；遵循 `.editorconfig` 与 `.gitattributes`。

**P-工程-02：Windows 新环境默认未启用 `.githooks/` 与 PowerShell 5.1 语法差异（2026-12-28）**
- *现象/证据*：2026-12-28 实测本机 `git config --get core.hooksPath` 为空，本地提交不会自动触发 Hook；PowerShell 5.1 不支持 `&&` / `||`。
- *解法*：启用 `git config core.hooksPath .githooks`（或 `make hooks`）；未启用时提交前手动跑 `harness_check.py`、`memory_check.py`、`scan_secrets.py` 与 `check_commit_msg.py`。

**P-工程-03：CI 默认浅克隆导致 `memory_check.py` 祖先校验误报（2026-12-28）**
- *现象/证据*：PR #272 首次 `harness-check` 因 `actions/checkout@v4` 默认 `fetch-depth: 1`，无法解析 `STATE.md` 记录的基线 `d6f51a9` 而失败。
- *解法*：`ci.yml` 的 `harness-check` 改为 `fetch-depth: 0` 真实校验；`scripts/memory_check.py` 在浅克隆下跳过祖先校验防误报。

**P-工程-04：测试夹具硬编码绝对 `dueDate` 触发跨周容量超限（2026-12-28）**
- *现象/证据*：PR #272 `backend` CI 在 `2026-12-28` 失败 2 例（`test_confirm.py`），因 `_goal_and_proposal` 硬编码 `"2026-12-31"`，首轮 600 分钟占满唯一剩余周，二轮 `ADJUSTMENT` 排入 1200 分钟被 Q1 拒绝返 `502`。
- *解法*：所有调用 `planning-attempts` 且不断言字面日期的测试夹具改为相对未来日期（`today + 60d`），并显式断言 `201` 避免 `KeyError`。
