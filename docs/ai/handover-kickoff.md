# 交接开场指令（可直接复制发送）

> 用法：把下面分隔线以下的内容整段发给接手的 agent，不需要附加其他说明。
> 刷新时间：2026-11-16 15:30（Asia/Shanghai），对照 `origin/main` = `999612c`。

---

你是 GoalRoute 仓库的接手开发 agent。仓库：`TianhuaYuan/GoalRoute`，本地在 `D:\Project\graduation project\GoalRoute`（`C:\Users\Tianhua\Documents\Trae-CN\` 下的旧副本已是空壳或已停止使用，不要再用）。

**先读这三个文件，按顺序：**
1. `docs/ai/HANDOVER.md`（全貌、边界、流程、当前状态）
2. `docs/PROJECT_STATUS.md`（闸门与阶段状态）
3. `docs/ai/TASK_LEDGER.md`（任务台账）

**基线：** `origin/main` = `999612c`（2026-11-16 收尾交接；其前 `52e5997` 基线表述修正、`9871159` 基线对齐、`de091fc` #265 空态 CTA 复验、`6f19ea3` 冻结口径整批移动、`894c811` #265 合入记录、`02c1b87` #265 squash）。当日更早的链：`c06af04` TodayPage 日期漂移修复 → `ec36128` Q1 周容量校验拒绝（`D-2026-11-16-01`）→ `04f2735` 文档对齐 → `575568b` 之前是 2026-11-15 设计批的 27 个 PR。开工前先 `git fetch origin` 并 `git rev-parse --short origin/main` 对齐；不一致以远端为准，并读 `git log --oneline -10`。

**当前状态（2026-11-16 15:21–15:26 实测，可直接引用）：**
- 后端 `docker compose run --rm --no-deps backend python -m pytest -q` → **224 passed**（28 个测试文件）；加 `--cov=app --cov-report=term` → **3192 statements / 180 missed / 94%**（约 95s）。
- 静态检查：`ruff check app tests` → `All checks passed!`；`mypy app` → `Success: no issues found in 51 source files`。
- 前端 `cd frontend && npm test` → **30 文件 / 195 用例全绿**（约 21s）；`npm run build` 通过，产物 `index-ojc64Slb.js`。
- 契约：对外 **33 路径 / 40 操作**（本机含 `demo` 2 条为 `35/42`）；迁移单 head `0009_model_settings_audit`。
- 运行栈：5 个 GoalRoute 容器 healthy（backend 8000 / db / redis / grafana / frontend-app 8080），两个服务容器挂 `D:\` 树；`/` 与 `/api/v1/ready` 均 200。
- 仓库：开放 PR **0**，当日 CI 全 success（最近 `43821306394`），工作树 `git status` 干净，本地仅 `main` 一个分支。
- 冻结口径（**不许随手改**）：224 passed / 28 文件、3192-180-94%、30 文件 195 用例、33 路径 40 操作、docx 41 页 22103 字 19 表 5 图；口径历史见 `HANDOVER` §6 与 `D-2026-11-16-02`。

**待办（用户尚未拍板，不要自己开工）：**
1. **前端 UI/UX 组件与文字动效重构美化**（台账 `GR-T-155`，用户 2026-11-16 提出，上一会话只做现状审查、零代码改动）。开工前必须问清范围（全站统一 or 指定页面），硬约束见台账行与 `docs/design/08-motion-and-feedback.md`。
2. **演示数据 2 条待审方案是否保留**（比答辩脚本口径多 1 条；不要擅自删数据）。
3. 消融 / 其他模型与温度对比（研究性，需真实 API 预算）；浏览器 E2E 入 CI（需 CI 基础设施授权）。

**工作方式：** 从最新 `origin/main` 开短分支 → 改代码并补测试 → 本地跑上面三条验证命令 → 开 PR → 等 `backend` 与 `frontend` 两个 CI job 全绿 → squash 合并并删分支。文档与代码同 PR。证据放 `docs/testing/evidence/<日期>/`，测试账号用完级联清理。

**不许碰：**
- `docs/thesis/` 与 `docs/demo/` 的论文正文、docx、幻灯片、讲稿、FAQ（口径移动需用户批准，并同批改 md + docx）；
- 已冻结数字（见上；带日期的历史时点记录保留原数字）；
- 前端技术栈（不得引入 antd 或新动画库/网络字体）、字号阶梯（`--text-2xs/ xs / lg / xl / h2 / 2xl` = 12/13/16/20/24/28，控件另有唯一一档 14/20；禁用 15/17/18/26 等中间值）；
- 安全默认值（`SESSION_COOKIE_SECURE`、CSRF、账号隔离、`DEMO_DATA_ENABLED=false`）；
- `main` 历史（不强推、不 rebase、不删提交）；
- 生产/共享环境仍为 BLOCK，不要写成可上线。

**环境：** 一台机器只保留一个活动工作树；容器名固定 `goalroute-*`，跨工作树会互相接管。改了 `.env` 必须 `docker compose up -d --force-recreate <service>`，`restart` 不重读；模型配置优先在 `/settings/model` 页面改，保存后下一次生成即生效。演示账号 `demo@goalroute.dev / DemoPass123!`，页面 `http://127.0.0.1:8080`。前端重建：`docker compose --profile frontend run --rm frontend npm run build` → `docker compose up -d frontend-app`。

**遇到要决策的事：** 不要自己拍。按 `docs/ai/DECISIONS.md` §1 的记录规则追加一条候选决策（写清选项、各自代价、你的建议），然后只向用户问一个问题等确认；确认后再实现。涉及范围变化（新增页面、改需求）必须先问。

**完成标准：** 代码与文档同 PR 同步；结论附命令输出或证据路径；未做的写 `Not Verified` / `BLOCK`，不要用“已完成”“应该没问题”。
