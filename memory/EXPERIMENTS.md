# EXPERIMENTS — 实验与通道探针台账

> 维护规则：一行一条，**所有百分比与指标必须带分母**；未测或未记录项如实写 `未记录` / `未做`，严禁猜测或补编。
> 状态格原地回填；旧结论被后续实验推翻时在原格标注 `已被 EXP-xxx 取代`。
> 正式实验用 `EXP-xxx`；单变量通道/模型/外部服务探针用 `CH-xxx`（互不混号）。

## 正式实验（EXP）

| 编号 | 日期 | 数据集 | 自变量 | 模型或通道 | 调用成本 | 可用率 | 可发率 | 关键指标 | 盲评结果 | 结论 | 产物链接 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EXP-001 | 2026-11-04 | `plan_cases.json` v1（3 例） | Mock 确定性基线 | `mock`（无网络） | `0`（本地） | `3/3`（100% 产出） | 不适用（非真实模型） | 结构合法 `3/3`；达标 `3/3`；回退 `0/3`；均值 `0.09 ms` | 未做 | Go（仅结构基线） | [`07-规划器评测基线.md`](../docs/testing/07-规划器评测基线.md) |
| EXP-002 | 2026-11-13 | v1（3 例 × 5 轮 = 15 次） | `max_tokens=4096`，`reasoning_effort=high` | DeepSeek `deepseek-flash` | 未记录 | `15/15` | 未定义 | 达标 `14/15`；回退 `0/15`；均值 `5.75 s`（ADJUSTMENT 撞 `length`） | 未做 | No-Go（已被 EXP-003 取代） | [`real-provider/README.md`](../docs/testing/evidence/2026-11-13/real-provider/README.md) |
| EXP-003 | 2026-11-13 | v1（3 例 × 5 轮 = 15 次） | `max_tokens=16384`，`reasoning_effort=none` | DeepSeek `deepseek-flash` | 未记录 | `15/15` | 未定义 | 产出 `15/15`；结构合法 `15/15`；达标 `15/15`；回退 `0/15`；均值 `2.77 s` | 未做 | Go（仅 v1 基线，已被 EXP-006 取代） | [`real-provider/README.md`](../docs/testing/evidence/2026-11-13/real-provider/README.md) |
| EXP-004 | 2026-11-13 | v3（10 例 × 10 轮 = 100 次） | 提示词 v2.1（容量/依赖规则） | DeepSeek `deepseek-flash` | 未记录 | 未单列 | 未定义 | 综合 `88/100`；Q2/Q3 零违规（三版合计 `0/300`）；`9/10` 用例容量稳定 | 未做 | 部分通过（已被 EXP-006 取代） | [`docs/thesis/README.md`](../docs/thesis/README.md) · [`real-provider/README.md`](../docs/testing/evidence/2026-11-13/real-provider/README.md) |
| EXP-005 | 2026-11-13 | v3（10 例 × 10 轮 = 100 次） | 提示词 v2.2（周预算流程） | DeepSeek `deepseek-flash` | 未记录 | 未单列 | 未定义 | 回退 `6/100`；`tight` 例修复；Q2/Q3 零违规（三版合计 `0/300`） | 未做 | No-Go（回退偏高，已被 EXP-006 取代） | [`real-provider/README.md`](../docs/testing/evidence/2026-11-13/real-provider/README.md) |
| EXP-006 | 2026-11-13 | v3（10 例 × 10 轮 = 100 次） | 提示词 v2.3（现行） | DeepSeek `deepseek-flash` | 未记录 | `99/100`（未回退） | 未定义 | 过 `91/100`；回退 `1/100`；Q2/Q3 零违规（三版合计 `0/300`）；`tight` 败 `0/10`；`empty-goal-with-deadline` 三版均 `7–9/10` 败 | 未做 | Go（现行基线，含单模型与冲突容量局限） | [`real-provider/README.md`](../docs/testing/evidence/2026-11-13/real-provider/README.md) |

## 通道探针（CH）

> 暂无已登记的通道探针记录。后续接入新大模型供应商、飞书/Telegram/OneBot 通道或外部 Webhook 前，先完成单变量准入探针并在此登记。

| 编号 | 日期 | 目标通道 | 验证项 | 实测结果（含分母） | 结论 | 证据路径 |
| --- | --- | --- | --- | --- | --- | --- |
| CH-001 | 2027-01-02 | `api.deepseek.com` / `deepseek-flash`（OpenAI 兼容） | 后端探针（chat 工具调用 + planning 生成）与 `/v2` 浏览器全链路（Flow B 方案确认 + Flow A WS 流式与内联卡片确认） | 后端探针 `2/2`（chat `1.83s` / plan `4.23s`，`0/2` 回退）；浏览器 `/v2` E2E `2/2`（0 console 错、刷新回读 `2/2` 持久化） | Go（单次冒烟与 E2E 通过，不替代多轮消融） | [`HANDOFF_LOG.md`](HANDOFF_LOG.md) |
