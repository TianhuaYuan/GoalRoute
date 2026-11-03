# 用户要求追溯登记（USER_REQUIREMENTS_REGISTER）

> 状态：**核查记录，2026-11-04**。核查人：程序总负责人（仅文档核查，不改业务代码、不改写既有决策）。
>
> 用途：把用户 Tianhua 曾提出的常驻要求逐条落到仓库证据上，供每一任主 Agent 接手时先读。**本文件不新造需求，只做追溯。**
>
> 证据分级：
>
> - 【仓库证据】= 能在本仓库的文件、提交或 PR 中找到原文/实现。
> - 【会话证据】= 只出现在与用户的会话指令里，仓库中没有对应记录；本文件是它的第一条仓库记录。
> - 【未验证】= 有文档或代码，但没有可复核的执行证据（如人工走查）。
>
> 核查范围：`docs/ai/*`、`docs/design/*`、`docs/research/*`、`docs/handoffs/*`、`docs/PROJECT_STATUS.md`、`AGENTS.md`、`TASK_LEDGER.md`、`DECISIONS.md`、`README.md`、`.github/workflows/ci.yml`、`frontend/package.json`、`backend/pyproject.toml` 及对应提交记录。

## 1. 两条澄清的登记（2026-11-04，【会话证据】→ 本文件首次落库）

| 编号 | 用户澄清（转述原文要点） | 含义 | 当前落点 |
| --- | --- | --- | --- |
| C-01 | 「多 agent 协作」**= 开发团队的 agent 分工**（总负责人 / 产品文档 / 后端 / 前端 / 测试），**不是系统内部多智能体编排**。 | 产品里不需要“多智能体框架”；需要的是把五个开发角色真正按职责执行。 | 本文件 §3；`AGENT_ROLES.md` 已有五角色，但未写这句“非系统编排”的边界。 |
| C-02 | 「利用好 GitHub」**= 用好开源项目、不重复造轮子**，要落到实际代码，不是口号。 | 每个自研机制都要有“为什么不用成熟库”的理由；低风险项应实际替换。 | 本文件 §5；`docs/ai/oss-reuse-audit.md`（本批新建）给出逐项审计与采纳记录。 |

> 在 2026-11-04 之前，C-01/C-02 都没有仓库文本；`AGENT_ROLES.md` 的“先搜再造”只覆盖了“改功能前先搜”，没有覆盖“自研机制是否应该换成成熟库”的持续审计。

## 2. 硬约束速查（已确认，必须继续遵守）

| 约束 | 出处（原文） |
| --- | --- |
| antd 6，禁 `@ant-design/pro-components` | `MAIN_AGENT_HANDBOOK.md` **H-04**：「前端 antd 6、禁 `@ant-design/pro-components`」；`frontend-ui-kit.md` §1「**已批准的前端依赖只有 Ant Design 6 基础组件、FullCalendar 7、ECharts 6。** `@ant-design/pro-components` 不是已批准依赖」；`DECISIONS.md` `D-2026-11-04-19` 授权人原话「不吃 @ant-design/pro-components」。实测：`frontend/package.json` 为 `antd ^6.0.0`，lock 文件 0 命中。 |
| GitHub 为唯一事实源，Notion 停用 | `DECISIONS.md` `D-2026-11-03-01`：「**Notion 已于 2026-11-03 起停用，不读不写。**……GitHub 仓库代码与 `docs/` 为唯一事实源」；`AGENT_ROLES.md` §1 关键约束「单一事实源」。 |
| 一切规则/文档改动走 PR；squash 合入；不强推/不改历史 | `MAIN_AGENT_HANDBOOK.md` **H-07**；§5.4「合入用 squash」；升级项 **E-03**「强推、改写历史、删数据……先等用户确认」；`AGENTS.md` 小步提交与不并行改同一文件。 |
| 换主 agent 可接手 | `MAIN_AGENT_HANDBOOK.md` 标题「程序总负责人接手与日常执行手册」；§5「30 分钟接手清单」；`docs/handoffs/TEMPLATE.md`；`DECISIONS.md` `D-2026-11-03-02`「按角色认人，不认 Bot 显示名」。 |
| BLOCK 不解除 | `MAIN_AGENT_HANDBOOK.md` **H-05**；`GOVERNANCE.md` §9；`TASK_LEDGER.md` `BLOCK-01`～`BLOCK-04`。生产/共享、完整联调、真实 Confirm Apply 均仍 BLOCK。 |
| 密钥只在 `.env`，不提交凭据 | `MAIN_AGENT_HANDBOOK.md` §3 补充固定约束「不把密钥、令牌、个人凭据或真实用户数据提交到仓库」。 |
| E2E 未跑就标 `Not Verified` | `MAIN_AGENT_HANDBOOK.md` §5.3「必须在本地实际执行……或明确写 `Not Verified` 及原因」；`ROLE_BRIEF_TEMPLATE.md` §1.7「未执行验证一律写 `Not Verified`」。 |

## 3. 第一组：多 agent 协作（开发团队角色分工）

| 编号 | 原始要求（引原文，尽量保留出处） | 落地形态（文档/代码/流程） | 证据链接 | 当前是否满足 |
| --- | --- | --- | --- | --- |
| A-01 | 五角色固定标题：程序总负责人、产品文档、后端、前端、测试；具体 AI 工具/实例可换。`AGENT_ROLES.md` §1「角色标题稳定……承担某一角色的具体 AI 工具或实例可以随时更换」 | 角色规范 + RACI + 文件所有权 | [AGENT_ROLES.md](AGENT_ROLES.md) §1–§3、§7；`DECISIONS.md` `D-2026-11-03-02` | **满足（定义层面）** |
| A-02 | 派工、交接、PR、文档只写角色标题，不写 Bot 显示名 / 会话 id。`AGENT_ROLES.md` §1.2、§1.4 | 派工模板 + 交接模板 + 交接记录 | [ROLE_BRIEF_TEMPLATE.md](ROLE_BRIEF_TEMPLATE.md) §1.1；[handoffs/TEMPLATE.md](../handoffs/TEMPLATE.md) §6；[handoffs/2026-11-03-program-owner-transfer.md](../handoffs/2026-11-03-program-owner-transfer.md) | **满足（模板与既有交接存在）**；**部分**：没有“每项任务都发过简报”的证据 |
| A-03 | 任一任务都有唯一负责角色；未指派角色不开工（`MAIN_AGENT_HANDBOOK.md` H-01） | `TASK_LEDGER.md` 任务行 | [TASK_LEDGER.md](TASK_LEDGER.md) `GR-T-082`～`GR-T-087` 及 2026-11-04 日志 | **部分**：台账有任务与领域/角色标注，但绝大部分执行、审查、合并由同一个主 agent 完成，未见独立专项角色的签认记录 |
| A-04 | 专项角色有各自的输入/输出/禁做/验收（`AGENT_ROLES.md` §7） | 五角色规范 | [AGENT_ROLES.md](AGENT_ROLES.md) §7 | **满足（规范）**；执行侧证据薄弱 |
| A-05 | 同一时间只有一个角色编辑同一文件；发现冲突就停（`AGENT_ROLES.md` §3） | 文件所有权表 + PR 文件清单 | [AGENT_ROLES.md](AGENT_ROLES.md) §3；`AGENTS.md` | **满足（流程）** |
| A-06 | 小步提交、PR 可审、不并行改同一文件；文档与实现同任务一致 | 提交历史与 PR #81–#86 | `git log --oneline`；`TASK_LEDGER.md`；`.github/workflows/ci.yml` | **满足**：一缺口一 PR，PR 正文有验证与风险 |
| A-07 | 换主 agent 可接手（不依赖聊天记忆） | 30 分钟接手清单 + 交接模板 + 台账/决策 | [MAIN_AGENT_HANDBOOK.md](MAIN_AGENT_HANDBOOK.md) §5；`docs/handoffs/` | **部分**：清单存在，但 §5.2 原读物未包含本登记（本次已补为第 1 项） |

### 3.1 本组的关键判断（是否形式化摆设）

**结论：角色“定义”是完整的，角色“执行”目前偏形式化。**

- 有：五角色规范、RACI、文件所有权、派工模板、交接模板、台账行、角色命名决策。
- 缺：每轮工作并没有真正产生“五个角色各自交付、主 agent 收口”的证据。台账中的任务几乎都以单一执行者口径记录；PR 由同一账号创建并自审；没有产品文档角色的需求签认、测试角色的独立验收记录、前后端角色的交叉评审记录。
- 风险：规则看起来齐全，但换一个主 agent 时，无法从仓库判断“哪些产出由哪个角色负责、谁验收过”，只能看到最终 PR。
- 可执行改法（不改业务代码即可先做）：
  1. 每个任务开工前，在台账行填入 `负责角色`、`协作角色`、`验收角色` 三列（或同义字段），而不是只写领域。
  2. 对非纯文档任务，PR 正文固定要求两个签认：实现角色的“自测证据”、另一角色的“交叉复核结论”。没有复核就明确写 `Not Reviewed`，不假装。
  3. 专项角色确有产出时，把简报落到 `docs/handoffs/<date>-<task>.md`（可按模板），而不是只留在聊天里。
  4. 主 agent 每轮开工先声明“本轮以哪个角色执行、其余角色谁复核”，与 `MAIN_AGENT_HANDBOOK.md` §6 对齐。

## 4. 第二组：UI/UX 设计

| 编号 | 原始要求（引原文，尽量保留出处） | 落地形态（文档/代码/流程） | 证据链接 | 当前是否满足 |
| --- | --- | --- | --- | --- |
| B-01 | 前端技术基线 antd 6；不引入 Umi / pro-components；不整仓 fork ant-design-pro | 依赖锁定 + 页面实现 | `frontend/package.json`；`DECISIONS.md` `D-2026-11-04-19`；`frontend-ui-kit.md` §1、§5 | **满足**（`antd ^6.0.0`，lock 无 pro-components） |
| B-02 | 先定信息架构、路由、Mock 与正式数据分界，再搭页面 | `frontend-ia.md`：对象/导航/八步走查/七条必做路由/Mock 约定 | [frontend-ia.md](../design/frontend-ia.md) §1–§5 | **满足（文档）**；实现与文档分叉风险见 B-07 |
| B-03 | 页面套件：应用壳、页容器、表格、表单、日期、反馈统一用 antd；只允许五个薄业务组件 | `frontend-ui-kit.md` §2–§3；`PageContainer` 等实现 | [frontend-ui-kit.md](../design/frontend-ui-kit.md) §2–§3；`frontend/src/components/PageContainer.tsx` | **满足** |
| B-04 | 五条界面验收门：意图与令牌、焦点层级、对比度/状态、24px 与键盘、待审/正式可分且窄屏可用 | 人工走查条款 | `frontend-ui-kit.md` §4 门 1–5 | **部分/【未验证】**：条款存在，未形成可复核的走查记录 |
| B-05 | 无障碍与键盘可用性、错误态/空态文案、加载失败重试；不引入 axe 等新依赖 | 页面 Alert/空态/重试 + 决策记录 | `DECISIONS.md` `D-2026-11-04-19`；`GoalsPage`/`DashboardPage` 等页面 | **部分**：页面有错误/空态与重试；无自动无障碍检查，人工走查 `Not Verified` |
| B-06 | 用可自动化方式跑主链路 UI（接口证据之外） | 浏览器自动化走查记录 | `DECISIONS.md` `D-2026-11-04-12`；`docs/testing/evidence/2026-11-03-gates/README.md` §6.1 | **满足（自动化）**；明确不是人工点检 |
| B-07 | Mock 不得伪装成正式数据；待审不入正式区；占位数字标演示 | Mock store/文案与空态 | `frontend-ia.md` §5 第 1–11 条；`frontend/src/mock/store.tsx`；各页面「演示」标注 | **部分**：总体遵守；但 `docs/research/reference-projects-2026-11.md` 仍把 `@ant-design/pro-components`/`pro-chat` 列为借鉴候选，与 `frontend-ui-kit.md` §1 的禁用口径存在**文档漂移** |
| B-08 | 页面级测试（渲染、空态、错误态、交互回调） | Vitest + Testing Library 页面用例 | `frontend/src/pages/*.test.tsx`；`docs/PROJECT_STATUS.md` 2026-11-04 记录（9 文件 / 52 条，本批 R3 后 53 条） | **满足**（测试在，CI 跑 build；页面用例本地全绿） |
| B-09 | 看板、日历、提醒、仪表盘等视图不得提前承诺；后续做也要同一数据源 | IA 文档“后续视图”与桩说明 | `frontend-ia.md` §1、§4 | **部分**：日历与提醒已实现；看板仍未做（本批计划改 IA 后实现）；仪表盘正从占位换真数据 |

## 5. 第三组：GitHub 项目利用与流程

| 编号 | 原始要求（引原文，尽量保留出处） | 落地形态（文档/代码/流程） | 证据链接 | 当前是否满足 |
| --- | --- | --- | --- | --- |
| C-01 | GitHub 为唯一事实源；Notion 停用 | 决策 + 台账 + 文档链接一律指仓库 | `DECISIONS.md` `D-2026-11-03-01`；`AGENT_ROLES.md` §1 关键约束 | **满足** |
| C-02 | 系统评估 GitHub 候选项目，不凭印象选型 | 29 仓库评估报告（分级：已验证/推断/待确认） | [github-evaluation.md](../research/github-evaluation.md) 标题与 §0；任务基线 `docs/GitHub参考项目清单_v7.md` | **满足（调研）**；落地转化弱，见 C-05 |
| C-03 | 「先搜再造」：改功能或 UI 前先搜可比开源与热门 UI/UX，记录地址、许可与成本；不照搬大型架构 | `AGENT_ROLES.md` 关键约束 + `docs/research/` 笔记 | [AGENT_ROLES.md](AGENT_ROLES.md) §1「**先搜再造**」；[reference-projects-2026-11.md](../research/reference-projects-2026-11.md) 状态头「只记地址与拟借鉴点，不引入代码、不改技术基线」 | **部分**：搜与记有；**没有逐项许可/维护度/替换成本**的持续审计 |
| C-04 | 企业级流程：需求→测试→多 Agent 文档；Issue 跟踪；PR 必须审查；状态同步台账 | 工程流程 + CI + 台账 | [ENGINEERING_FLOW.md](ENGINEERING_FLOW.md)；[WORKFLOW.md](WORKFLOW.md)；[REVIEW_CHECKLIST.md](REVIEW_CHECKLIST.md)；`.github/workflows/ci.yml`；`TASK_LEDGER.md` | **满足（流程）**；Issue 使用不连续（早期有 #1 对齐问题，后续多以 PR/台账代替） |
| C-05 | 「利用好 GitHub = 用好开源项目、不重复造轮子」，落到实际代码 | 已用成熟库：FastAPI、SQLAlchemy、Alembic、Pydantic、argon2、pytest、httpx、ruff、mypy、antd、FullCalendar、ECharts、dayjs、react-router、Vitest、Testing Library | `backend/pyproject.toml`；`frontend/package.json` | **部分**：确实在用成熟库，但**自研机制**（错误信封、幂等、锁、CSRF、统计聚合、时区处理等）尚未逐项论证“为何不换库” |
| C-06 | 不重复造轮子的边界：技术基线锁定，不因参考项目改栈 | `github-evaluation.md` 明确“模板常用 SQLModel，GoalRoute 基线 SQLAlchemy 2 + Alembic，勿跟栈” | [github-evaluation.md](../research/github-evaluation.md) §全栈骨架注 | **满足** |
| C-07 | 合入流程：PR + 审查 + squash；不强推/不改历史/不删数据 | CI 双 job + PR 记录 | `.github/workflows/ci.yml`；`TASK_LEDGER.md` `GR-T-082`～`GR-T-087`；`DECISIONS.md` `D-2026-11-04-06` | **满足** |
| C-08 | CI 只做测试与构建；不部署、不接付费服务、不写真实密钥 | 最小 CI | `DECISIONS.md` `D-2026-11-04-06`；`.github/workflows/ci.yml` | **满足** |

### 5.1 本组的关键判断（“用好 GitHub”是否停在口号）

**结论：作为流程与调研已经落地；作为“开源复用工程”只完成了一半。**

- 已做到：GitHub 唯一事实源、29 仓评估、参考项目记录、PR/CI/台账流程、技术栈不被参考项目带偏。
- 没做到：没有依赖清单（版本/许可证/维护状态/体积），没有“自研 vs 现成库”的对照审计，也没有把低风险替换真正合并进代码。
- 直接后果：答辩若问“为什么自己写幂等/锁/CSRF/错误信封而不使用成熟库”，目前只能凭实现说明回答，缺少书面选型依据。
- 补法：本批新增 [`oss-reuse-audit.md`](oss-reuse-audit.md)，逐项给候选库、许可证、维护度、替换收益、风险与结论；只采纳低风险、收益明确的少数项，每项单独 PR + 测试 + 真接口验证。

## 6. 只在会话里出现、没有仓库证据的部分

| 内容 | 首次出现 | 处理 |
| --- | --- | --- |
| 「多 agent 协作 = 开发团队 agent 分工，不是系统内部多智能体编排」 | 2026-11-04 会话澄清 | **C-01**；本文件首次落库。后续需要时再补进 `AGENT_ROLES.md` 的边界说明 |
| 「利用好 GitHub = 用好开源项目、不重复造轮子」 | 2026-11-04 会话澄清 | **C-02**；本文件首次落库，并由 `oss-reuse-audit.md` 承接 |
| 「文档核查只做文档，不改业务代码；不改写既有决策」 | 2026-11-04 会话指令 | 本 PR 范围约束；不写入决策 |
| 「每项采纳一个 PR、带测试与真实接口验证」 | 2026-11-04 会话指令 | 写入 `oss-reuse-audit.md` 的采纳规则 |

> 除此之外，本文件没有把“印象中的要求”补写成事实；未找到证据的要求一律不列。

## 7. 满足度总表与缺口建议

| 组 | 满足 | 部分 | 缺失 | 一句话结论 |
| --- | --- | --- | --- | --- |
| 多 agent 协作（开发角色分工） | 定义、模板、文件所有权、接手清单 | 角色实际执行与交叉复核 | 独立角色签认记录 | **规则齐、执行单角色化**，需把台账三列与 PR 双签认做实 |
| UI/UX | antd 6 基线、IA、UI Kit、页面测试、自动化走查 | 五条验收门未留走查记录；research 文档与禁用口径漂移；看板/仪表盘待做 | 人工 UI 点检（`Not Verified`） | **设计与实现基本对齐**，缺可复核的验收留痕 |
| GitHub 利用与流程 | 唯一事实源、29 仓评估、PR/CI/台账、技术栈不漂移 | 开源复用审计与依赖许可清单 | 自研机制的替代论证与低风险替换 | **流程扎实、选型论证不足**，由本批 OSS 审计补齐 |

**最重要的 3 个缺口**

1. **角色执行未留痕**：没有任何证据表明产品文档/后端/前端/测试角色的产出被分别交付与复核；台账与 PR 都是单一口径。先做台账三列（负责/协作/验收）和 PR 双签认，不新增工具。
2. **开源复用没有工程化**：`docs/research/` 有评估，但缺少“依赖清单 + 自研 vs 库”的逐项结论与采纳记录；答辩选型问题目前无书面答案。由 `oss-reuse-audit.md` + 少量低风险 PR 补齐。
3. **UI/UX 验收门不可复核**：五条门只写在 `frontend-ui-kit.md`，没有走查记录；`Not Verified` 是诚实状态，但毕业交付需要可重复的证据。先补一份按门的走查表（可配截图/浏览器自动化证据），不引入新依赖。

## 8. 接手顺序（对下一任主 Agent）

1. **先读本文件**，把 §2 硬约束与 §7 三缺口带进本轮计划。
2. 再读 `AGENT_ROLES.md`、`MAIN_AGENT_HANDBOOK.md` §3/§5、`TASK_LEDGER.md`、`DECISIONS.md` 的最近条目。
3. 开工前在台账写清本轮“负责角色 / 协作角色 / 验收角色”，PR 正文写“自测证据 + 复核结论（无则 `Not Reviewed`）”。
4. 任何新增依赖或替换自研组件，先查许可证、维护状态、版本兼容与迁移成本，记入 `oss-reuse-audit.md`，再走 PR；不越过 `MAIN_AGENT_HANDBOOK.md` 的 E-04。
