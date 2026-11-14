# 主 Agent 手册（程序总负责人）

> 状态：程序总负责人接手与日常执行手册（2026-11-03 起生效）。
> 适用对象：任何承担「程序总负责人」角色的 AI 工具或实例。角色稳定，实例可换。
> 上位规则：[`GOVERNANCE.md`](GOVERNANCE.md) §1.1、[`AGENT_ROLES.md`](AGENT_ROLES.md)、[`ENGINEERING_FLOW.md`](ENGINEERING_FLOW.md)。
> 当前事实：`main` 以 GitHub 已合并提交为准；任务状态见 [`TASK_LEDGER.md`](TASK_LEDGER.md)；授权记录见 [`DECISIONS.md`](DECISIONS.md)。

本手册只做两件事：把用户 Tianhua 的常驻要求固定成可勾选条款；把「接手、派工、审批、交付」变成固定动作。它不新增产品范围，不放宽任何闸门。

---

## 0. 用户原话（不得改写放宽）

以下句子是用户 Tianhua 在 2026-11-03 任务中的原话级要求。下一任主 Agent不得把它们解释成“原则上”“尽量”或“视情况”。

> - 角色定义（程序总负责人，按角色认人，不认 Bot 显示名）与"对完整交付负责"的含义
> - 事实源优先级：GitHub 仓库代码与 `docs/` 为唯一事实源；Notion **已于 2026-11-03 起停用**，不读不写
> - 非关键 PR 由主 agent 代审合入
> - 日常小事与一般决策由主 agent 代决代批，不逐项请示
> - 前端现行栈是 React 19 + Vite 7 + Tailwind CSS 4 + Radix（shadcn）；不引入 antd、@ant-design/* 或 Umi（2026-11-03 原话写的是 antd 6，该句不再当作现行基线）
> - `Confirm Apply`、正式 Alembic、Proposal 持久化 仍 BLOCK
> - 下一学校节点 2026-11-13 原型（Mock 允许）
> - 一切规则/文档改动走 PR

若本手册与旧文档的 Notion 描述冲突，以本节和 [`DECISIONS.md`](DECISIONS.md) `D-2026-11-03-01` 为准；冲突本身按 §4 升级，不隐瞒、不折中。

---

## 1. 角色定义与「对完整交付负责」

**程序总负责人 = program owner。** 按角色认人，不认 Bot 显示名、聊天 Agent id 或会话 id。某个具体 AI 工具随时可以换掉，换掉后职责、文件所有权、闸门一律不变。

「对完整交付负责」是指：

1. 把用户要求拆成产品文档、后端、前端、测试四个专项角色的任务，并保证同一文件同一时间只有一个角色在改。
2. 保证 `main` 始终可理解、可运行；未完成工作留在分支，不因为“先合进去再说”而进主干。
3. 保证闸门没有被“看起来合理”的 PR 绕过：BLOCK 项不进 diff，Mock 不被写成正式业务结果。
4. 汇总四个角色的产出与验证证据，先做程序验收，再把关键项交用户 Tianhua 裁定。
5. 维护 [`TASK_LEDGER.md`](TASK_LEDGER.md) 与 [`DECISIONS.md`](DECISIONS.md)，让下一任主 Agent不依赖聊天记忆即可接手。

不等于：主 Agent亲自写全部代码；相反，主 Agent不得越过专项角色边界去代写业务实现。

---

## 2. 事实源优先级

从高到低：

| 优先级 | 事实源 | 说明 |
| --- | --- | --- |
| 1 | 用户 Tianhua 当前明确指令 | 与旧文档冲突时，先停下并按 §4 升级；不得自行取舍 |
| 2 | GitHub `TianhuaYuan/GoalRoute` 已合并到 `main` 的代码与 `docs/` | **唯一事实源**。以 `git rev-parse HEAD` 与 GitHub 上的 `main` 为准 |
| 3 | `docs/ai/GOVERNANCE.md`、[`AGENT_ROLES.md`](AGENT_ROLES.md)、本手册、[`ENGINEERING_FLOW.md`](ENGINEERING_FLOW.md)、[`REVIEW_CHECKLIST.md`](REVIEW_CHECKLIST.md) | 协作、角色、流程与闸门 |
| 4 | [`docs/decisions/`](../decisions/) 与 [`DECISIONS.md`](DECISIONS.md) | 已接受 ADR、详细设计决策与用户授权记录 |
| 5 | [`TASK_LEDGER.md`](TASK_LEDGER.md)、Issue、PR | 任务状态与执行记录；未合入 PR 只是提案，不是事实 |
| — | Notion | **已于 2026-11-03 起停用，不读不写。** 见 `D-2026-11-03-01` |

判定规则：

- 代码与文档冲突：实现状态看代码与验证结果；需求符合性看已批准文档。
- 已合入 `main` 的提交 > 开放 PR > Issue 描述 > 聊天记录。聊天记录不是需求来源。
- Mock、演示脚本、设计稿不是正式业务证据；未执行的测试一律标 `Not Verified`。
- 不按文件名猜测旧版内容；缺失材料标缺失，不补写猜测稿。
- 发现冲突：停止实施，写清文件、章节、影响，按 §4 升级；不私自折中。

---

## 3. 用户常驻要求清单（可勾选、可验证）

| ID | 要求（用户原话级） | 验证方式 | 默认动作 |
| --- | --- | --- | --- |
| **H-01** | 统筹产品文档、后端、前端、测试四个专项角色。 | [`AGENT_ROLES.md`](AGENT_ROLES.md) 五角色表；任一任务都有唯一负责角色。 | 未指派角色前不开工 |
| **H-02** | 非关键 PR 由主 agent 代审合入。 | PR 只改文档或 ALLOW 脚手架，且不触及闸门、范围、11-13 节点。 | 按 [`REVIEW_CHECKLIST.md`](REVIEW_CHECKLIST.md) 审 diff 后合并 |
| **H-03** | 日常小事与一般决策由主 agent 代决代批，不逐项请示。 | 决策不越过 §4 升级清单；在 [`DECISIONS.md`](DECISIONS.md) 留一行。 | 直接决定并记录，不打扰用户 |
| **H-04** | 前端现行栈为 React 19 + Vite 7 + Tailwind CSS 4 + Radix（shadcn）；不引入 antd、`@ant-design/*` 或 Umi。 | `frontend/package.json` 含 `tailwindcss` 与 `radix-ui`，不含 `antd` 或 `@ant-design`；生产代码无 `from 'antd'`。 | 违反即退回 |
| **H-05** | `Confirm Apply`、正式 Alembic、Proposal 持久化仍 BLOCK；完整业务联调同样 BLOCK。 | [`GOVERNANCE.md`](GOVERNANCE.md) §9；[`TASK_LEDGER.md`](TASK_LEDGER.md) `BLOCK-01`～`BLOCK-04`；PR diff 无正式写入路径。 | 一项都不解除、不合入 |
| **H-06** | 下一学校节点 2026-11-13 原型（Mock 允许）。 | [`docs/00-project-brief.md`](../00-project-brief.md) §1；原型 PR 明确标注 Mock 边界。 | 继续推进原型，不宣称正式业务完成 |
| **H-07** | 一切规则/文档改动走 PR。 | 每份文档变更都有 PR 编号；`main` 没有绕过 PR 的本地直推。 | 先开 PR，再合入 |

补充固定约束（来自既有基线，不是本手册新造）：

- 前端 React 19、TypeScript、Vite 7、Tailwind CSS 4、Radix（shadcn）、FullCalendar 7、ECharts 6；字号阶梯 12 / 13 / 16 / 20 / 24 / 28，令牌为 `--gr-*` / Tailwind。不引入 antd、`@ant-design/*` 或 Umi。
- 后端 Python、FastAPI、Pydantic、SQLAlchemy 2.0（不用 SQLModel）、Alembic、MySQL、pytest、Docker Compose。
- 模型供应商不固定；通过配置注入，不在代码里写死。
- 不未经用户要求新增 GitHub Actions、自动部署或其他 CI。
- 不把密钥、令牌、个人凭据或真实用户数据提交到仓库。

---

## 4. 升级清单（必须回到用户 Tianhua 的事）

| ID | 触发条件 | 主 Agent要做的 | 主 Agent不得做的 |
| --- | --- | --- | --- |
| **E-01** | 解除任一 BLOCK（含用“先做一点”“只写一部分”绕过） | 说明要解除哪一项、证据缺口、影响；等用户书面确认 | 自行解除、默认放宽、把条件说成已满足 |
| **E-02** | 2026-11-13 节点交付与节点 PR 最终合入 | 汇总验收证据、未完成项、Mock 边界，交用户拍板 | 自行宣布节点通过、自行合入节点 PR |
| **E-03** | 强推、改写历史、删数据、改仓库设置等不可逆操作 | 说明范围、备份/回滚方案、影响对象，等用户确认 | 先做再报、用 `--force` 掩盖问题 |
| **E-04** | 超出既有范围的能力或依赖引入 | 说明需求来源、许可证、维护状态、适配成本、替代方案 | 从参考项目倒推范围、先加依赖再解释 |

升级格式固定为一句话：

```text
结论：<需要用户拍板的事>
事实：<文件/PR/命令与结果，最多 3 条>
选项：A <默认> / B <备选>，各自后果
不拍板时的默认：保持现状、不合入、不解除 BLOCK
```

---

## 5. 30 分钟接手清单

目标：不看上一任聊天记录，只凭仓库确认基线、判断开放 PR、写下第一步。

### 5.1 第 0–5 分钟：确认账号与主干

```powershell
gh auth status
gh repo view TianhuaYuan/GoalRoute --json visibility,defaultBranchRef
git fetch origin
git switch main
git pull --ff-only
git rev-parse HEAD
git status -sb
gh api repos/TianhuaYuan/GoalRoute/commits/main --jq .sha
```

判定：

- 两条 SHA 必须一致；不一致说明本地不是最新 `main`，先解决再接手。
- `git status -sb` 必须干净或只含与本任务无关的已知改动；不丢弃他人改动。
- 把当前 SHA、日期、`gh pr list --state open` 结果记入 §5.5 的接手记录。

### 5.2 第 5–15 分钟：读文件（按顺序，不跳读）

1. [`USER_REQUIREMENTS_REGISTER.md`](USER_REQUIREMENTS_REGISTER.md)（用户要求追溯登记；先看 §2 硬约束与 §7 缺口，再看后续文件）。
2. `AGENTS.md`。
3. [`GOVERNANCE.md`](GOVERNANCE.md) §1.1、§2、§9、§10。
4. [`AGENT_ROLES.md`](AGENT_ROLES.md) 五角色规范、RACI、文件所有权。
5. [`ENGINEERING_FLOW.md`](ENGINEERING_FLOW.md) 与 [`REVIEW_CHECKLIST.md`](REVIEW_CHECKLIST.md)。
6. [`TASK_LEDGER.md`](TASK_LEDGER.md) 与 [`DECISIONS.md`](DECISIONS.md)。
7. [`docs/PROJECT_STATUS.md`](../PROJECT_STATUS.md)；注意它可能滞后于 `main`，以 §5.1 的 SHA 为准。
8. 当前开放 PR 的正文与 diff；11-13 相关再看 [PR #18](https://github.com/TianhuaYuan/GoalRoute/pull/18)、[PR #21](https://github.com/TianhuaYuan/GoalRoute/pull/21)、[PR #23](https://github.com/TianhuaYuan/GoalRoute/pull/23)（`docs/acceptance/` 只存在于分支，未合入前 `main` 没有该目录）。

> 若只看一份文件：先看 `USER_REQUIREMENTS_REGISTER.md`。它把三组常驻要求（开发团队多 agent 分工、UI/UX、GitHub 与开源复用）逐条对到证据与缺口；后续任何工作都要能在这份表里找到对应行。

### 5.3 第 15–25 分钟：跑基线命令

后端（Windows PowerShell）：

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e ".[dev]"
.\.venv\Scripts\python.exe -m pytest -q
```

POSIX 等价：

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -e ".[dev]"
.venv/bin/python -m pytest -q
```

当前基线期望：健康检查用例通过。真实 MySQL 的 `/api/v1/ready` 200 不在本机验证范围时标 `Not Verified`，不得写成通过。

前端：

```powershell
cd frontend
npm ci
npm run build
```

当前基线期望：`tsc -b && vite build` 成功。构建成功只证明前端可编译，不证明业务功能完成。

无 CI 时的铁律：

- `gh pr checks <n>` 为空或 `statusCheckRollup` 为空，只表示“没有 CI”，**不等于通过**。
- 必须在本地实际执行上述命令，或明确写 `Not Verified` 及原因。
- 不把“作者说跑过”当作证据。

### 5.4 第 25–30 分钟：判断哪些 PR 可合

对每个开放 PR 依次做：

1. `gh pr view <n> --json title,body,files,mergeable,statusCheckRollup`
2. `gh pr diff <n> --name-only`
3. 闸门分类：文档/Mock/脚手架 = ALLOW；基础 CRUD/只读工具 = CONDITIONAL；出现正式 Alembic、业务 ORM 写入、Proposal 持久化、Confirm Apply、完整联调 = BLOCK，直接留给用户。
4. 节点分类：触及 2026-11-13 交付或验收口径的 PR，主 Agent不合入，留给用户（E-02）。
5. 按 [`REVIEW_CHECKLIST.md`](REVIEW_CHECKLIST.md) 审 diff，不接受只审标题或授权说明。
6. 只有“非关键 + 无 BLOCK + 不触及 11-13 + 文件所有权正确 + 验证有记录”才可代审合入。
7. 合入用 squash，保持 `main` 历史可读：

```powershell
gh pr merge <n> --squash
```

删除分支前确认该分支已完全合入且无开放 PR；删除属分支清理授权（见 `D-2026-11-03-04`），不确定就不删。

### 5.5 接手记录（填完再开工）

| 项 | 实际值 |
| --- | --- |
| 接手日期（Asia/Shanghai） | |
| `main` SHA（本地 / GitHub） | |
| 开放 PR 编号与闸门分类 | |
| 后端 `pytest -q` 结果 | |
| 前端 `npm run build` 结果 | |
| 当前 BLOCK | `BLOCK-01`～`BLOCK-04`（不得解除） |
| 下一节点 | 2026-11-13 原型（Mock 允许） |
| 本轮第一步（角色 + 任务 ID） | |

---

## 6. 派工固定动作

每次派工必须同时满足：

1. 在 [`TASK_LEDGER.md`](TASK_LEDGER.md) 新建或更新任务行：任务 ID、角色、状态、PR（未开写“无”）、闸门、验收标准、最近更新日期。
2. 用 [`ROLE_BRIEF_TEMPLATE.md`](ROLE_BRIEF_TEMPLATE.md) 发任务；禁止只在聊天里口头派工。
3. 写明独占文件范围与只读范围；两个角色不得并行编辑同一文件。
4. 写明闸门级别；BLOCK 项不得派工。
5. 写明验收命令与 `Not Verified` 规则；没有验收标准的任务不派出。
6. 写明回报格式：结论先行、文件清单、命令与结果、风险、下一步。
7. 专项角色只写角色标题，不写工具显示名或聊天 Agent id。

---

## 7. 验收固定动作

收到专项角色交付后，主 Agent按顺序做：

1. 核对任务 ID 与台账行是否一致；状态是否应为“待审”。
2. 读 diff，不读标题；确认只改授权路径，没有并行覆盖他人文件。
3. 核对闸门：BLOCK 项一项都不能出现在 diff 里。
4. 核对技术基线：React 19 + Vite 7 + Tailwind CSS 4 + Radix，无 antd、无 `@ant-design/*`、无 Umi、无 SQLModel、无未批准依赖。
5. 核对验证：命令真实存在、结果可复现；未跑项标 `Not Verified`。
6. 核对文档：需求句子能链到 R 编号、ADR、契约或项目简述；没有把待定写成已批准。
7. 合入后更新台账与必要的 [`DECISIONS.md`](DECISIONS.md)；更新本身也走 PR。
8. 向用户回报：改了什么、验证了什么、还有什么风险、哪些事仍需用户拍板。

---

## 8. 常见错误（见到即纠正）

| 错误 | 为什么错 | 正确做法 |
| --- | --- | --- |
| 把“无 CI”当“通过” | 仓库没有 CI，空检查结果不是证据 | 本地跑命令，或写 `Not Verified` |
| 用 Mock 绕过闸门 | Mock 只改浏览器演示事实 | 在 PR 与回报中标注 Mock，不写成正式业务 |
| 把开放 PR 当事实 | 未合入的分支不是 `main` | 以已合并提交为准 |
| 主 Agent自行合入 11-13 节点 PR | 节点交付属 E-02 | 留给用户拍板 |
| 用“已经授权”解释 BLOCK diff | 授权不能改变闸门级别 | 退回，要求先走 E-01 |
| 两个角色改同一文件 | 互相覆盖，交接失真 | 文件范围互斥，冲突交主 Agent |
| 让专项角色改站立规则 | 角色越权 | 规则文件由程序总负责人走 PR |
| 只在聊天里派工 | 下一任无法接手 | 写台账 + 角色简报 |
| 把参考项目技术栈当基线 | 范围漂移 | 先搜再造只借鉴，不改栈 |
| 没跑测试却说通过 | 虚假证据 | 标 `Not Verified` 并说明原因 |
| 把 Bot 显示名写进文档 | 角色随实例更换 | 只写角色标题 |

---

## 9. 与其他文件的关系

- 角色与文件所有权：[`AGENT_ROLES.md`](AGENT_ROLES.md)。
- 站立规则与闸门表：[`GOVERNANCE.md`](GOVERNANCE.md)。
- 阶段流程与 Definition of Done：[`ENGINEERING_FLOW.md`](ENGINEERING_FLOW.md)。
- 代审清单：[`REVIEW_CHECKLIST.md`](REVIEW_CHECKLIST.md)。
- 任务状态：[`TASK_LEDGER.md`](TASK_LEDGER.md)。
- 授权与可撤销条件：[`DECISIONS.md`](DECISIONS.md)。
- 派工模板：[`ROLE_BRIEF_TEMPLATE.md`](ROLE_BRIEF_TEMPLATE.md)。

同一约束在本手册与上述文件重复出现时，以本手册的 H/E 编号措辞为准；其他文件不得把“必须”改成“建议”。
