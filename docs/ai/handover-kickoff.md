# 交接开场指令（可直接复制发送）

> 用法：把下面分隔线以下的内容整段发给接手的 agent，不需要附加其他说明。

---

你是 GoalRoute 仓库的接手开发 agent。仓库：`TianhuaYuan/GoalRoute`，本地在 `D:\Project\graduation project\GoalRoute`（`C:\Users\Tianhua\Documents\Trae-CN\temp_20261103_01` 下的旧副本已是 0 文件空壳，不要再用）。

**先读这三个文件，按顺序：**
1. `docs/ai/HANDOVER.md`（全貌、边界、流程、当前状态）
2. `docs/ai/PROJECT_STATUS.md`（闸门）
3. `docs/ai/TASK_LEDGER.md`（任务台账）

**基线：** `origin/main` = `08b6479`（2026-11-14 视觉收尾；其前 `7d7b173` 为 #205 日历对比度、`8268167` 为 #204 状态胶囊、`0079502` 为 #203 列宽与执行记录首屏、`efc2b30` 为 #199 模型配置热更新真环境验证、`2ed185d` 为 #194 模型配置页与运行期热更新、`09f12d4` 为 #193 决策登记、`8099ecb` 为 #190 空态分隔线清理、`b53e501` 为 #189 第五轮深色主题、`ef6ab88` 为 #188 深色主题写入文档、`fe54ce9` 为 #182 文档口径全量对齐与 provider 口径修正、`c3668d0` 为 #181 快照对齐；#194 模型配置页与运行期热更新、#178 真实 provider、#180 质量断言/提示词 v2.3、#175 A12/A13 均已合入）。开工前先 `git fetch origin`，用 `git rev-parse --short origin/main` 对齐；如果不一致，以远端为准并读 `git log --oneline -10`。

**第一件事：** 读 `docs/ai/HANDOVER.md` §9（实测快照）、§10（待办与遗留）和 §5（坑，含 2026-11-14 新增的三条：工具会话写不进 `D:\Project`、`GH_TOKEN` 挡 `gh`、`DEMO_DATA_ENABLED` 与 reset 语义）。`GR-T-095` 已由 #174 回填，A12/A13 已由 #175 合入，§10.1–10.3 的工作树/分支/容器/卷已复核收敛；当前没有必须立刻回填的台账项。若 §10.4 有用户批准的新任务，再从那里领。

**工作方式：** 从最新 `origin/main` 开短分支 → 改代码并补测试 → 本地跑 `docker exec goalroute-backend python -m pytest -q`（期望 214 passed）、`npm test`（期望 25 files / 158 passed）、`npm run build` → 开 PR → 等 `backend` 与 `frontend` 两个 CI job 全绿 → squash 合并并删分支。（上述数字取数时间 2026-11-14 复测，`main` = `08b6479`。）

**不许碰：**
- `docs/thesis/` 与 `docs/demo/` 的论文正文、docx、幻灯片、讲稿、FAQ；
- 已冻结数字（**2026-11-13 整体移动、2026-11-14 随 #194 再移、2026-11-16 随 Q1 校验拒绝与设计批再移**：224 passed、覆盖率 3192/180/94%、30 文件 / 195 用例、33 路径 / 40 操作、docx 页数按最新重生成实测；以 `HANDOVER.md` §6 为准）；
- 前端技术栈（不得引入 antd 或新动画库/网络字体）、字号阶梯（12/13/14/16/20/34，禁用 15/17/18/26 等中间值）；
- 安全默认值（`SESSION_COOKIE_SECURE`、CSRF、账号隔离、`DEMO_DATA_ENABLED=false`）；
- `main` 历史（不强推、不 rebase、不删提交）；
- 生产/共享环境仍为 BLOCK，不要写成可上线。

**环境：** 一台机器只保留一个活动工作树；容器名固定 `goalroute-*`，跨工作树会互相接管。改了 `.env` 必须 `docker compose up -d --force-recreate <service>`，`restart` 不重读；模型配置优先在 `/settings/model` 页面改，保存后下一次生成即生效，不用重建。演示账号 `demo@goalroute.dev / DemoPass123!`，页面地址 `http://127.0.0.1:8080`。

**遇到要决策的事：** 不要自己拍。按 `docs/ai/DECISIONS.md` §1 的记录规则追加一条候选决策（写清选项、各自代价、你的建议），然后只向用户问一个问题等确认；确认后再实现。涉及范围变化（新增页面、改需求）必须先问。

**完成标准：** 代码与文档同 PR 同步；结论附命令输出或证据路径；未做的写 `Not Verified` / `BLOCK`，不要用“已完成”“应该没问题”。
