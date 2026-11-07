# ADR-0009：可插拔生成 Provider 与确定性回退

- 状态：Accepted（接口与回退已实现；真实模型质量未评测）
- 日期：2026-11-04
- 决策者：架构师

## 背景

生成方案需要大模型能力，但答辩/开发环境没有稳定 key；同时不能让模型直接写正式数据。需要"无 key 可跑全链路、有 key 可替换、失败可退化"的设计。

## 选项

1. **直接耦合某厂商 SDK**：接入快，但换厂商/无 key 时链路断裂，测试不可复现。
2. **Pydantic AI/Agent 框架直连工具**：能力强，但引入框架生命周期、工具直写风险与不可控重试；本期不需要多轮工具。
3. **自定义 `PlanProvider` 协议 + 配置选择 + 确定性 planner 回退**：边界清晰，离线可测，可替换。
4. **只做确定性 planner**：可复现，但无法满足"真实模型接入"的论文目标。

## 决定

采用 **选项 3**：

- `services/providers.py` 定义 `PlanProvider` 协议与 OpenAI 兼容实现；`MODEL_PROVIDER` 为空/`mock` 时只走确定性 planner，不发外网请求。
- provider 输出只允许"阶段/任务命令 + 差异"，必须经过 `services/planning.py` 的结构校验与差异计算；**provider 没有任何 ORM 写通路**。
- provider 抛错/超时/输出非法时，回退 `design_plan` 确定性方案，并在响应中标注 `deterministic(fallback=...)`，不伪装成模型结果。
- 生成仍在 HTTP 请求内同步执行（含 `PLANNING_DEADLINE_SECONDS` 上限）；异步化见架构 §13，列为"留口不做"。
- 当前不接真实 key、不做质量评测；论文中不得声称真实模型指标。

## 后果

- 正面：无 key 时全链路可演示、可测试；provider 替换只改配置/适配器；模型永远无法绕过确认直接写正式数据。
- 负面：同步生成占用 worker；回退方案质量有限；真实模型延迟/成本/合法率未知。
- 约束：新增 provider 必须实现同一协议、返回可校验命令；不得在 provider 内直接返回 ORM 实体或 SQL。

## 可撤销条件

若引入独立生成 worker 与队列，可把 provider 调用移出请求；若评测证明某厂商结构化输出稳定，可移除确定性回退作为默认路径，但必须保留为故障降级。任何情况下不得移除"provider 无直写通路"的约束。

## 参考

- [架构 §11.2、§13](../architecture.md)
- `backend/app/services/providers.py:51-279`、`backend/app/services/planning.py`
- 模型接入说明（`docs/dev/` 中真实 provider 变量清单）
