# 本轮借鉴候选（2026-11）

> 状态：调研笔记，**只记地址与拟借鉴点，不引入代码、不改技术基线**。正式复用前仍须核对许可证、版本与整合成本。基线评估见 [`github-evaluation.md`](github-evaluation.md)。

## 全栈骨架（借鉴结构，不整仓二开）

| 仓库 | 拟借鉴 | 注意 |
| --- | --- | --- |
| [fastapi/full-stack-fastapi-template](https://github.com/fastapi/full-stack-fastapi-template) | Compose 布局、前后端目录、鉴权与 CRUD 模块切分思路 | 模板常用 **SQLModel**；GoalRoute 基线是 **SQLAlchemy 2 + Alembic**，勿跟栈 |
| [Buuntu/fastapi-react](https://github.com/Buuntu/fastapi-react) | FastAPI + React 联调与简易脚手架参考 | 星数/维护需再核；只取结构思路 |

## 前端布局与组件

| 仓库 | 拟借鉴 |
| --- | --- |
| [ant-design/ant-design-pro](https://github.com/ant-design/ant-design-pro) | 后台布局、路由、权限壳、列表/表单页模式（与 Ant Design 基线一致）。**仅作设计参考，不引入代码**（`D-2026-11-04-19`、`frontend-ui-kit.md` §1） |
| [ant-design/pro-components](https://github.com/ant-design/pro-components) | ProTable / ProForm / PageContainer 等业务组件。**否决**：硬约束禁止安装该包（`MAIN_AGENT_HANDBOOK.md` H-04、ADR-0001 D2）；仅可借鉴页面结构，不得写成候选依赖 |
| [ant-design/pro-chat](https://github.com/ant-design/pro-chat) | 智能体会话与建议预览的聊天气泡/消息流 UI 参考。**否决作为依赖**，只借鉴交互形态（同 H-04） |

## 目标 / 学习 / 习惯类（交互与领域参考）

| 仓库 | 拟借鉴 |
| --- | --- |
| [GeminiLight/gen-mentor](https://github.com/GeminiLight/gen-mentor) | AI 辅导/学习目标交互启发 |
| [jofoerster/habitsync](https://github.com/jofoerster/habitsync) | 习惯/目标同步与进度表达 |
| [ZhengJiawen44/tatsu](https://github.com/ZhengJiawen44/tatsu) | 学习/任务类产品信息架构参考 |

> 以上均非整仓依赖；GoalRoute 确认写入与单一业务事实源流程按自有 ADR/契约实现。

## UI/UX Agent Skills（前端界面流程）

| 来源 | 用途 |
| --- | --- |
| [plugin87/ux-ui-agent-skills](https://github.com/plugin87/ux-ui-agent-skills) | Agent 驱动的 UX/UI 设计技能包，原型与界面规范参考 |
| [touchine-ojo/OJO-Design-Skills](https://github.com/touchine-ojo/OJO-Design-Skills) | 设计系统 / 组件语义相关 Agent Skills |
| Cursor 已装 **frontend-design** 插件 | 本机前端界面与组件设计时优先启用，避免从零臆造视觉语言 |

## 使用原则

1. 先对齐 `docs/00-project-brief.md` 与 ADR，再决定是否借鉴某一片段。
2. 禁止把参考项目的技术栈或许可证义务带进 GoalRoute。
3. 前端优先 Ant Design 生态 + 已装 frontend-design skills；后端坚持 FastAPI + SQLAlchemy 2。
4. 有价值的结论应回写 ADR 或设计文档，不长期只留在聊天里。