# 设计总说明草稿

本设计围绕个人学习目标和项目执行中的计划制定、任务跟踪与进度反馈展开。课题来源和最终题目应以经批准的选题材料为准。系统面向单个用户组织目标、阶段、任务和执行记录，使计划与实际投入能够在同一数据基础上查看。设计采用用户主导的交互原则，智能体读取目标和执行上下文后提供建议，计划调整先形成待审方案，由用户检查差异并确认，再由服务端完成校验和写入。

系统采用前后端分离结构。前端使用 React、TypeScript 和 Vite，提供目标管理、任务列表、看板、日历、执行记录、方案审阅和智能体对话等页面。后端使用 FastAPI、Pydantic 与 SQLAlchemy 提供接口和业务处理，PostgreSQL 保存业务数据，Alembic 管理数据结构迁移，本机服务由 Docker Compose 编排。系统通过统一的数据接口提供进度与日历视图，减少不同页面之间的数据不一致。

规划模块将生成结果表示为结构化变更，服务端对结构、引用关系、目标版本和业务约束进行校验，生成可供用户审阅的差异。确认阶段使用请求幂等键和事务控制处理重复提交，同时保留变更记录。智能体对话使用已配置的 OpenAI 兼容模型，读取相关目标、任务及近期执行记录，生成回答并保存会话历史。对话中的规划意图可以带入方案审阅，由用户决定是否应用。

本机验证采用后端接口与服务测试、前端页面测试、静态检查和真实模型链路验证。2026 年 12 月 1 日，后端全量测试为 231 项通过，前端全量测试为 228 项通过。聊天子流程使用临时账号完成模型回复及历史恢复验证。生产环境、读屏软件和完整浏览器业务主流程仍需另行验证。本说明依据当前工作树及相应测试记录编写，详细设计、操作步骤与测试范围分别见软件设计说明书、软件使用说明书和测试分析报告。

关键词：目标管理；智能体对话；结构化规划；事务处理；执行跟踪

## Design Overview

This project addresses planning, task tracking and progress feedback for personal learning goals and projects. The source and final title of the topic should follow the approved project documents. The system organizes goals, stages, tasks and execution records for individual users, allowing plans and actual effort to be viewed using the same underlying data. Its interaction design keeps the user in control. After reading the relevant goal and execution context, the agent provides suggestions. A proposed plan is presented for review, and the server validates and applies it after the user confirms the changes.

The system uses a separated frontend and backend. The frontend is built with React, TypeScript and Vite and provides goal management, task lists, a board, a calendar, execution records, proposal review and agent conversations. The backend uses FastAPI, Pydantic and SQLAlchemy for APIs and business processing. PostgreSQL stores application data, Alembic manages schema migrations, and Docker Compose orchestrates local services. Shared data interfaces support the progress and calendar views.

The planning module represents generated results as structured changes. The server validates their structure, references, source version and business constraints, then calculates differences for review. Confirmation uses idempotency keys and transactions to handle repeated requests and records the resulting changes. Agent conversations use a configured OpenAI-compatible model and relevant goal, task and recent execution context. A planning request from a conversation can be carried to proposal review for the user to consider.

Local verification included backend API and service tests, frontend page tests, static analysis and a real-model workflow. On 1 December 2026, 231 backend tests and 228 frontend tests passed. A temporary account was used to verify a model reply and recovery of conversation history. Production deployment, screen-reader testing and the complete browser-based business workflow require further verification. This overview is based on the current working tree and its test records. The software design specification, user guide and test report describe the implementation, operating steps and test scope in further detail.

Keywords: goal management; agent conversation; structured planning; transaction processing; execution tracking

> 本稿供套用学校设计类模板时核对和编辑。课题来源、个人信息、英文说明与最终用语需结合选题材料和作者实际情况完善。
