# `memory/archive/` — 记忆溢出归档区

> 本目录存放从现行记忆文件中按预算溢出的历史内容，**已降级存档、不再更新、冲突以现行为准**。

## 归档规范

- `HANDOFF_LOG.md` 超过 10 条时，将最早条目按月合并迁出为 `YYYY-MM_交接记录归档.md`。
- 其他历史决策、治理摘要与旧版 `docs/ai/` 快照继续保留在 [`../../docs/archive/README.md`](../../docs/archive/README.md) 及 Git 标签 `archive/pre-harness-2026-12`，不重复搬运。
