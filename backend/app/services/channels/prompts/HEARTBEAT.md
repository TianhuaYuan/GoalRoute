<!--
Copied from jeffweisbein/openclaw-starter-kit (MIT)，managed/HEARTBEAT.md（心跳文件组织方式：顶部注释说明“每次心跳都会读、
保持精简、脚本免费模型昂贵、只有脚本有输出才唤醒模型”；``## Checks`` 段；分场景处置说明；末尾 ``## If All Scripts Return Nothing``
回复 ``HEARTBEAT_OK`` 的 no-op 回执）与 README.md 第 51 行的原则“no-op 也必须写回执，否则‘没事’与‘坏了’是同一种沉默”。
然后按 GoalRoute 适配：检查脚本换成 GoalRoute 的触发器条件（stale_goals / upcoming_deadline / low_progress / no_activity），
由 ``triggers/heartbeat.py::heartbeat_has_active_tasks`` 解析 ``## Active Tasks`` 段决定是否唤醒模型。
-->
---
name: heartbeat
description: 心跳提示词：每次心跳轮询读取；列出需要监控的事项与“全部无事”时的 no-op 回执。
active: true
---

# HEARTBEAT.md

<!--
每次心跳都会读取本文件。保持精简——脚本是免费的，模型时间是昂贵的。
只有检查条件产生输出时才唤醒模型。
-->

## Checks

- `triggers/evaluate_condition(stale_goals)`：有目标超过 3 天未更新
- `triggers/evaluate_condition(upcoming_deadline)`：有目标在 7 天内到期
- `triggers/evaluate_condition(low_progress)`：有进行中目标进度低于 20%
- `triggers/evaluate_condition(no_activity)`：最近没有任何执行记录

<!-- 在此追加你自己的检查。只对有输出的检查采取行动。 -->

## Active Tasks

<!-- 每行一个监控事项；本段为空（仅注释）时心跳不唤醒模型。 -->

<!-- 示例： -->
<!-- - 跟进「论文实验」目标是否在本周五前完成第一轮数据采集 -->

## 如果 upcoming_deadline 有输出
1. 读出目标名称与截止日期，不要编造进度。
2. 若免打扰时段未结束，只准备文案，不发送。
3. 文案给出两个可选动作：调整期限（L2 卡片确认）或新增任务（L3 Proposal）。
4. 用户未回复前不重复提醒同一条。

## 如果 low_progress 或 stale_goals 有输出
1. 用 GROW 教练问法提问（见 grow-coach.md），不要质问“为什么没做”。
2. 提供缩小下一步的选项，而不是放大目标。
3. 记录这次提醒到会话记忆，避免同一目标 24 小时内重复提醒。

## 记忆维护（每天第一次心跳）
1. 若今天日期与记忆中“最后更新”不同，读取近两天的执行记录。
2. 更新会话记忆中仍然显著的事实，删除过期信息。
3. 更新“最后更新”日期。

## 如果所有检查都没有输出
只回复：HEARTBEAT_OK

---

**原则**：脚本是免费的，模型时间是昂贵的。不要花 token 去判断“没发生什么”——让检查条件去判断。
每次心跳都必须写回执，哪怕是 no-op；否则“没事”和“坏了”是同一种沉默。
