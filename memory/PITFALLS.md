# PITFALLS — 核心技术避坑清单

> 只记录真实踩过、且对后续开发依然有用的技术坑与硬约束。

## 安全与隔离

1. **非 ASCII `X-XSRF-TOKEN` 触发 500**：`hmac.compare_digest` 直接比字符串会抛 `TypeError`，须先 UTF-8 编码再常量时间比较（已修于 `backend/app/core/security.py`）。
2. **登录邮箱时序枚举**：未知邮箱须走一次固定 dummy Argon2 校验，统一返回 `401 INVALID_CREDENTIALS`。
3. **Proposal 读取与确认锁须双校验归属**：查询 `Goal` 时必须同时限定 `Goal.id + Goal.user_id`，不匹配返 `404`。

## 模型与规划

4. **DeepSeek 不支持 `json_schema`**：固定使用 `response_format={"type":"json_object"}`，提示词显式包含 `json` 与结构样例，由服务端 Pydantic 二次校验。
5. **thinking 模式挤占输出导致截断**：默认配置 `OUTPUT_MAX_TOKENS=16384`、`reasoning_effort=none`；撞 `finish_reason=length` 不重试，仅对空内容/非法 JSON 重试一次。
6. **截止日期与体量冲突场景容量超载**：纯 LLM 盲排在 `empty-goal-with-deadline` 用例下 7–9/10 轮超载（`EXP-006`）——这正是 2.0 值得接入 OR-Tools CP-SAT 求解器与冲突解释的核心切入点。

## 工程与测试

7. **单测禁止硬编码绝对 `dueDate`**：硬编码过去或临近截止日期会在跨周容量校验时误报 `502`，测试夹具统一使用相对未来日期（如 `today + 60d`）。
8. **Docker 后端容器不热重载 & 内存注意**：`backend` 为单进程 uvicorn，改代码需 `docker compose restart backend`，改 `.env` 需 `--force-recreate`；`backend` 容器默认限制 512MB 内存，跑全量 `mypy` 若遇 OOM（exit 137）可在独立容器放宽内存执行。
9. **开源模块许可证留意**：已复制的 `services/planning_quality`、`services/channels`、`services/scheduling` 中含少量 AGPL-3.0 或无 LICENSE 来源文件（见 `docs/research/07-源码借鉴清单.md`），2.0 重构时优先用 MIT/Apache 或自研干净代码替代。
10. **毕设展示与节点锚点**：硬节点为 **2027-01-17 完整系统交付**、**2027-02-26 论文初稿**；导师 12/7 强调答辩核心亮点是**智能体控制层（区别于普通待办/套壳 API）+ 多目标全局整合**，详见 `docs/thesis/proposal/README.md`。
