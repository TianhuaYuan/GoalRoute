# GoalRoute

基于智能体的个人目标规划与执行管理系统：用户设定中长期学习目标或个人项目，系统持久化阶段任务与执行记录；智能体只读读取最新业务状态并提出可预览的结构化计划/调整方案，经用户确认与后端校验后原子写入。

## 技术栈

| 层 | 选型 |
| --- | --- |
| 前端 | React · TypeScript · Vite · Ant Design · FullCalendar · ECharts |
| 后端 | Python · FastAPI · Pydantic · SQLAlchemy 2 · Alembic |
| 数据 / 部署 | MySQL · Docker Compose |
| 测试 | pytest（后端关键流程） |
| 智能体 | 可配置大模型接口（结构化输出 + 只读工具调用）；供应商待定 |

## 本地运行前端 Mock

可点击原型在 [`frontend/`](frontend/README.md)。安装与启动：

```bash
cd frontend
npm install
npm run dev
```

生产构建：`cd frontend && npm run build`。

这是 2026-11-13 的演示骨架。本地模拟确认不会调用确认接口。真实 Confirm Apply、Proposal 持久化与正式 Alembic 仍为 **BLOCK**。

## 学校里程碑

| 节点 | 交付 |
| --- | --- |
| **2026-11-13** | 软件原型（主流程页面与交互，可用 Mock） |
| **2026-12-18** | 一期产品（账号隔离、持久化、建议→确认→写入闭环） |
| **2027-01-17** | 完整系统（多视图、提醒、统计、历史、部署与测试） |
| **2027-02-26** | 论文完整初稿 |

## 文档入口

- 协作与边界：[`AGENTS.md`](AGENTS.md)
- 站立规则：[`docs/ai/GOVERNANCE.md`](docs/ai/GOVERNANCE.md)
- 角色与 RACI：[`docs/ai/AGENT_ROLES.md`](docs/ai/AGENT_ROLES.md)
- 必要文档集：[`docs/ai/DOC_SET.md`](docs/ai/DOC_SET.md)
- 企业级研发流程：[`docs/ai/ENGINEERING_FLOW.md`](docs/ai/ENGINEERING_FLOW.md)
- 代审清单：[`docs/ai/REVIEW_CHECKLIST.md`](docs/ai/REVIEW_CHECKLIST.md)
- 当前状态：[`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md)
- 项目定义：[`docs/00-project-brief.md`](docs/00-project-brief.md)
- 需求归档：[`docs/requirements.md`](docs/requirements.md)
- 架构基线：[`docs/architecture.md`](docs/architecture.md)
- Agent 微循环：[`docs/ai/WORKFLOW.md`](docs/ai/WORKFLOW.md)
- ADR / 决策：[`docs/decisions/`](docs/decisions/)
- 冻结契约：[`docs/design/01-proposal-and-apply-contract.md`](docs/design/01-proposal-and-apply-contract.md)
- 前端信息架构（11-13 Mock）：[`docs/design/frontend-ia.md`](docs/design/frontend-ia.md)
- 前端界面套件：[`docs/design/frontend-ui-kit.md`](docs/design/frontend-ui-kit.md)
- 选题原文（docx）：[`docs/毕业设计选题报告_v7.docx`](docs/毕业设计选题报告_v7.docx)
- GitHub 参考评估：[`docs/research/github-evaluation.md`](docs/research/github-evaluation.md)
- 本轮借鉴候选：[`docs/research/reference-projects-2026-11.md`](docs/research/reference-projects-2026-11.md)

## 工程过程

程序总负责人维护站立规则，并代审合入非关键文档与脚手架。产品文档、后端、前端、测试按 [`docs/ai/AGENT_ROLES.md`](docs/ai/AGENT_ROLES.md) 的文件所有权工作。阶段顺序见 [`docs/ai/ENGINEERING_FLOW.md`](docs/ai/ENGINEERING_FLOW.md)。当前闸门与里程碑见 [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md)。Confirm Apply 与正式 Alembic 在设计 P1 关闭前保持 BLOCK。

## 当前阶段

**文档与前端 Mock 骨架。** 仓库以必要设计文档与选题材料为基线，并有 [`frontend/`](frontend/README.md) 可点击 Mock。正式业务写入、ORM/Alembic 正式迁移、Proposal 持久化与 **Confirm Apply** 仍按决策日志为 **BLOCK**（设计缺口未关闭前不得实现正式写入路径）。

## 协作约定

- **唯一事实源**：本仓库 `main` 的代码与 `docs/`；需求、架构、ADR、契约与实现真相都以 Git 为准。
- **任务状态**：记入 Git 台账（PR/Issue 与 `docs/ai/ENGINEERING_FLOW.md` 约定的记录）。Notion 已于 2026-11-03 停用，不读不写。
- 多 Agent 协作遵循 `AGENTS.md`、`docs/ai/GOVERNANCE.md` 与 `docs/ai/WORKFLOW.md`；跨会话交接用 `docs/handoffs/TEMPLATE.md`。
- 智能体不得绕过后端直接改业务数据；未确认、工具失败或校验失败时原数据不变。

## 仓库状态

私有仓库。文档基线为 `244026e`（原本机 Git worktree 引用已失效，已在主目录重建干净 `main`）。阶段与闸门以 [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md) 为准。