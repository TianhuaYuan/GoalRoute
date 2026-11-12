# 代审清单

> 用途：程序总负责人代审非关键文档 PR 与工程脚手架 PR。关键决策不使用本清单放行，按 [`GOVERNANCE.md`](GOVERNANCE.md) §1 升级用户 Tianhua。
> 审查对象是 diff，不是 PR 标题或授权说明。

## 1. 所有 PR

- [ ] 分支目的单一，提交说明能看出改了什么。
- [ ] 正文写了改动、验证、风险。没跑的检查标成 Not Verified。
- [ ] 没有密钥、令牌、凭据或真实用户数据。
- [ ] 没有未经用户要求新增的 GitHub Actions、部署流水线或 CI。
- [ ] 文件属于该角色的所有权，没有并行改写他人正在改的同一文件。
- [ ] [`TASK_LEDGER.md`](TASK_LEDGER.md) 里的任务 ID 能对上分支或 PR。

## 2. 文档 PR

- [ ] 只改文档，没有应用源码、脚手架或迁移。
- [ ] 产品句子能链到选题、项目简述、requirements、架构、ADR 或冻结契约，而不是新写的需求。
- [ ] 没有把待定项写成已批准，没有改写 ALLOW / CONDITIONAL / BLOCK。
- [ ] 没有整篇复制选题 docx。
- [ ] 链接指向仓库里真实存在的路径。缺失材料被标成缺失，而不是被补写成猜测稿。
- [ ] 与 `AGENTS.md`、[`GOVERNANCE.md`](GOVERNANCE.md) 的业务铁律一致。
- [ ] 规则或流程变更同时更新了 [`TASK_LEDGER.md`](TASK_LEDGER.md)；需要授权的，已在 [`DECISIONS.md`](DECISIONS.md) 留下“授权人、范围、生效日期、可撤销条件”。
- [ ] 文档中没有把 Notion 当作当前事实源；Notion 已于 2026-11-03 停用。

## 3. 脚手架 / Mock PR

- [ ] 技术栈符合现行前端：React 19、Vite 7、Tailwind CSS 4、Radix（shadcn）、FullCalendar 7、ECharts 6；后端为 FastAPI、Pydantic、SQLAlchemy 2.0。Alembic 作为日后工具，但本 PR 无正式迁移。
- [ ] 没有 SQLModel，没有 Umi，没有 antd，没有 `@ant-design/*`。
- [ ] Mock 被标明不是正式业务证据。
- [ ] 没有 Confirm Apply 写入路径，没有 Proposal 持久化实现，没有业务 ORM 正式写入。
- [ ] 依赖能对应到已接受 ADR 或评估报告，并注明许可证。

## 4. 见到即退回

下列内容在设计 P1 关闭且用户解除闸门之前，代审结论只能是退回，不能代合入：

- 正式 Alembic 修订，或业务 ORM 写入路径。
- Proposal 生成与持久化的实现。
- Confirm Apply 的正式写入、幂等执行或崩溃恢复实现。
- 完整业务联调。
- 新增公共错误码、过程状态，或改写 Contract v0.1 的冻结语义。
- 把模型供应商写死，或引入消息队列、工作流引擎、第二套任务数据源。

## 5. 结论

代审只写三种结论之一：

- **可合入**：非关键，且第 4 节一项都没有。
- **需修改**：指出文件与差异，不代替作者改范围。
- **升级用户**：触及范围、技术基线、契约语义、BLOCK，或触及 2026-11-13 节点交付/最终合入。

退回时说明缺的证据。不把“看起来合理”写成已验证。
