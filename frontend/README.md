# GoalRoute 前端 Mock

11-13 软件原型的可点击骨架。数据留在浏览器内存里，刷新后回到种子。演示身份只在 `sessionStorage` 里记一个「已进入」标记，不保存口令。

这不是正式业务证据。真实确认应用（Confirm Apply）、Proposal 持久化、正式 Alembic 仍为 **BLOCK**。确认按钮不会调用 `POST /api/v1/proposals/{proposalId}/confirm`。

## 命令

在 `frontend/` 下：

```bash
npm install
npm run dev
```

开发服务器默认 `http://127.0.0.1:5173`。

```bash
npm run build
```

`tsc -b` 之后做 Vite 生产构建。

## 依赖

脚手架按当时 registry 安装，并锁在 `package-lock.json`。与 ADR-0001 / 评估 T5 对齐的组合是 Vite 7、React 19、TypeScript、antd 6、`@fullcalendar/react` 7、echarts 6。FullCalendar 7 还需要 `temporal-polyfill` 1.x。

另外：

- `react-router` 7：七条必做路由
- `dayjs`：Ant Design `DatePicker` 使用

不安装 `@ant-design/pro-components`、`@ant-design/pro-chat` 或 Umi。

## 怎么点

未进入时 `/` 到 `/login`。进入演示后 `/` 到 `/goals`。

1. `/login`：进入演示。没有口令框。
2. `/goals`：种子目标「八周 Python 基础」，可按标题、分类、优先级（演示）筛选。
3. `/goals/new`：创建进同一份演示存储，然后回到列表。
4. `/goals/goal-python-8w`：一块进度摘要。此时还没有已确认任务。
5. `/goals/goal-python-8w/planning`：横幅为「待审建议，尚未生效」。差异表标题是「演示用服务端差异」。
6. 直接打开 `/goals/goal-python-8w/tasks`：列表仍为空。页内写明看板在 11-13 之后。
7. 回到规划页，点「确认并应用（原型模拟）」。成功文案会说明：原型模拟成功、真实确认应用仍为 BLOCK、没有请求后端、这不是 FormalReadback。
8. `/goals/goal-python-8w/tasks`：改一项任务的状态。状态为 TODO / IN_PROGRESS / BLOCKED / COMPLETED。
9. `/goals/goal-python-8w/execution?taskId=...`：填写实际分钟、完成内容或受阻原因、记录时间。文案不声称系统已验证现实成果。
10. 再打开规划页，点「生成调整建议（原型模拟）」。已完成任务是保留，并可新增「复习错题」。确认前任务列表不变。
11. 再次模拟确认后，详情进度、任务列表和 `/goals/goal-python-8w/calendar` 读同一份结果。`/dashboard` 只标「演示占位，公式未批准」。

改命令后，要点「提交修改并重算差异（原型模拟）」，差异表才会更新。「从命令中去掉一项已有任务」用于看结构错误：遗漏不会自动补成保留。拒绝只改本地待审状态。

可选桩：`/goals/:goalId/calendar`、`/dashboard`。窄屏侧栏收成抽屉。
