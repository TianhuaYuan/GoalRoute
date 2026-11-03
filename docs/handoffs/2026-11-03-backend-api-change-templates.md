# Handoff: API 变更模板与检查清单

## 1. Task Information

- Task ID: backend-M0-api-change-templates
- Task Name: 入仓 docs/templates/api-change.md + docs/design/api-and-data-model-change-checklist.md
- From Role: 后端
- To Role: 程序总负责人
- Date: 2026-11-03（Asia/Shanghai）

## 2. Task Objective

用户要求规则入仓。本轮只文档：API 变更模板 + API/数据模型变更检查清单；明确 Confirm Apply / 正式 Alembic 仍 BLOCK；PR 交程序总负责人代审。

## 3. Out of Scope

业务写入路径、正式 migration、Proposal/Confirm 实现。

## 4. Files

- `docs/templates/api-change.md`（新建目录）
- `docs/design/api-and-data-model-change-checklist.md`
- 本 handoff

## 5. Verification

文档对照 Contract / ADR / 决策日志准入；无代码测试（Not Verified）。

## 6. Next Steps

1. 程序总负责人代审合入  
2. 与并行的 api-skeleton PR 一并作为 M0 规则基线  
3. 未解禁前后端只做 ALLOW 骨架 / 已批 CONDITIONAL 只读
