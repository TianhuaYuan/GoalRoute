# GoalRoute 开发与提交规范

> 本文件定义日常开发、Git 分支、提交信息、本地 Hook 与跨平台编码规范（受 CI 行数门禁约束 ≤ 120 行）。
> Agent 多模式协作规则见 [`../ai/WORKFLOW.md`](../ai/WORKFLOW.md)。

## 1. 分支与合入策略（轻量分级）

| 改动级别 | 分支方式 | 合入方式 | 说明 |
| --- | --- | --- | --- |
| **Mode 0（小改动 / 文档 / 局部修补）** | 允许直接提交 `main` | 普通提交（自动触发本地 Hook） | ≤ 3 个文件、单层改动、不触碰数据库迁移与公共 API 契约 |
| **Mode 1 / 2（新功能 / 跨层改动 / 重构）** | 从 `main` 切短分支 `<type>/<short-slug>` | **Squash PR 合入 `main`** 并删源分支 | 例如 `feat/chat-draft-restore`、`fix/calendar-tz`、`refactor/planning-guard` |

- **历史安全**：严禁对 `main` 强推（`--force`）或重写已推送历史；未完成任务不要把半成品直接留在 `main`。
- **临时计划清扫**：在功能分支 `docs/active/<task-slug>.md` 记录的临时计划，必须在合入 `main` 的同一个 PR 中删除。

## 2. 提交信息规范（Conventional Commits + 中文摘要）

格式：`<type>(<scope>): <中文摘要>`（`<scope>` 可选，首行 ≤ 100 字符，末尾不加句号）。

- **允许的 `type`**：`feat`、`fix`、`docs`、`refactor`、`test`、`chore`、`style`、`perf`、`build`、`ci`、`infra`、`security`、`revert`。
- **正例**：
  - `feat(chat): 支持目标对话草稿一键恢复`
  - `fix(auth): 修复非 ASCII Cookie 触发 500 异常`
  - `refactor(planning): 抽离周容量校验为纯函数`
  - `docs(dev): 补充本地 Git Hook 启用命令`
- **反例**：`update`、`fix bug`、`feat: 改动。`、`WIP`。
- 正文（可选）与首行之间必须空一行，写清“为什么改”与实跑验证摘要。

## 3. 本地 Git Hook（< 2 秒极速门禁）

新克隆或新开 `git worktree` 后执行一次即可启用仓库自带的 `.githooks/`：

```bash
make hooks
```

| Hook | 触发时机 | 执行内容 |
| --- | --- | --- |
| `.githooks/pre-commit` | `git commit` 前 | 运行 `scripts/harness_check.py`（在 `main` 上自动加 `--strict-main`）+ `scripts/scan_secrets.py` |
| `.githooks/commit-msg` | 生成提交说明后 | 运行 `scripts/check_commit_msg.py` 机械校验 Conventional Commits 格式 |

> 耗时测试不阻塞本地提交：推送或开 PR 前按改动范围运行 `make lint-be`、`make test-be`、`make test-fe`、`make build-fe`，并由 GitHub Actions CI 兜底。禁止常规使用 `--no-verify` 绕过门禁。

## 4. 跨平台编码与行尾统一

- 由根目录 [`.editorconfig`](../../.editorconfig) 与 [`.gitattributes`](../../.gitattributes) 强制约束：
  - 所有源码、配置、Markdown、Shell 与 Hook 统一 **UTF-8（无 BOM）+ LF**；
  - Python 4 空格缩进，TS/TSX/JSON/YAML/CSS 2 空格缩进，`Makefile` 使用 Tab；
  - 仅 `scripts/windows/*.ps1` 保持 CRLF 以兼容 Windows PowerShell。

## 5. 推送与合入前自检

1. 改后端：确认 Alembic 保持单 head、`make lint-be` 与 `make test-be` 通过；若改动影响接口或数据契约，同步更新 `docs/design/`。
2. 改前端：确认 `api` 与 `mock` 双数据源字段一致，`make test-fe` 与 `make build-fe` 通过。
3. 高风险改动（鉴权/隔离、Confirm Apply、迁移、规划引擎）：在合入前完成一次 Mode 3 干净上下文对抗式审查。
