# GoalRoute 前端

两种数据源：`VITE_DATA_SOURCE=mock`（默认，浏览器内存演示）与 `api`（真实本机后端）。
Mock 模式数据留在浏览器内存里，刷新后回到种子，演示身份只在 `sessionStorage` 里记一个「已进入」标记，不保存口令。

Mock 模式下的「确认」「应用」「生成」只写浏览器内存，不调用后端；真实 Confirm Apply、Proposal 持久化、正式 Alembic 已在本机开发环境实现（见仓库根 [`README.md`](../README.md)）。Mock 是可点击原型，不是正式业务证据；要联调真实后端请切到 `api`。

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

为 Docker 的 `frontend-app` 更新真实后端版本时，在 `frontend/` 下运行 `npm run build:api`。该服务直接挂载 `dist`，普通 `npm run build` 默认生成 mock 演示版，会覆盖正在展示的版本。

## 依赖

脚手架按当时 registry 安装，并锁在 `package-lock.json`。与 ADR-0001 / 评估 T5 对齐的组合是 Vite 7、React 19、TypeScript、Tailwind CSS 4、`@fullcalendar/react` 7、echarts 6。FullCalendar 7 还需要 `temporal-polyfill` 1.x。

另外：

- `react-router` 7：七条必做路由
- `dayjs`：日历与日期格式化的轻量依赖（不随组件库引入）
- `motion` / `sonner` / `radix-ui`：动效、提示与无样式交互原语

生产代码不依赖任何组件库运行时；界面由 Tailwind 工具类、`src/components/ui` 中的 shadcn 风格组件与 `index.css` 的 `--gr-*` 语义变量组成。

## 怎么点

未进入时 `/` 到 `/login`。进入演示后 `/` 到 `/goals`。

1. `/login`：进入演示。没有口令框。
2. `/goals`：种子目标「八周 Python 基础」，可按标题、分类、优先级（演示）筛选。
3. `/goals/new`：创建进同一份演示存储，然后回到列表。
4. `/goals/goal-python-8w`：一块进度摘要。此时还没有已确认任务。
5. `/goals/goal-python-8w/planning`：横幅为「待审建议，尚未生效」。差异表标题是「演示用服务端差异」。
6. 直接打开 `/goals/goal-python-8w/tasks`：列表仍为空。页内写明列表、看板和日历共用同一份任务；看板页安排在 11-13 之后，本节点不额外做。
7. 回到规划页，点「确认并应用（原型模拟）」。按钮旁有金色「Mock 演示」标签和警告条，明确写出：只合并到浏览器内存、没有请求后端、不是 FormalReadback（真实 Confirm Apply 已在本机开发环境实现，Mock 不改用真实接口）。
8. `/goals/goal-python-8w/tasks`：改一项任务的状态。状态为 TODO / IN_PROGRESS / BLOCKED / COMPLETED。
9. `/goals/goal-python-8w/execution?taskId=...`：填写实际分钟、完成内容或受阻原因、记录时间。文案不声称系统已验证现实成果。
10. 再打开规划页，点「生成调整建议（原型模拟）」。已完成任务是保留，并可新增「复习错题」。确认前任务列表不变。
11. 再次模拟确认后，成功提示下方有三个跳转：阶段任务、执行记录、日历。详情进度、任务列表和 `/goals/goal-python-8w/calendar` 读同一份结果。`/dashboard` 只标「演示占位，公式未批准」。

新建目标的分支：`/goals/new` 创建后回列表，打开新目标 → 方案预览 → 「生成初始计划（原型模拟）」→ 差异预览 → 模拟确认 → 阶段任务 / 执行记录 / 日历。

改命令后，要点「提交修改并重算差异（原型模拟）」，差异表才会更新。「模拟遗漏一项已有任务（看结构错误）」用于看结构错误：遗漏不会自动补成保留；初始方案模式下该按钮禁用。拒绝只改本地待审状态。

## Mock 与真实 API 的边界

Mock 模式界面内所有「确认」「应用」「生成」都只写浏览器内存，刷新即回到种子；这是演示壳，不是业务证据。

真实后端（`VITE_DATA_SOURCE=api`）已实现并接线：注册/登录/退出、目标列表/详情/创建、生成尝试、Proposal 读取（跨刷新用 `GET /goals/{goalId}/proposals` 发现，不再缓存 `proposalId`）/重算/拒绝、Confirm Apply 与读回、任务状态写入、执行记录追加与 24 小时内更正、`GET /goals/{goalId}/stats` 统计、`GET /goals/{goalId}/calendar` 日历投影（含 U-08 `isDueSoon`）。mock 与 api 共用同一套页面组件与类型。

仍未实现/仍 BLOCK：

- 看板页（设计草案安排在原型节点之后；列表与日历共用同一份任务）
- 生产/共享环境部署（缺目标环境与密钥管理方式）
- 人工浏览器 UI 点检（闸 4 为替代证据条件关闭，`D-2026-11-04-01`）

`/goals/:goalId/calendar` 已接只读投影；`/dashboard` 仍是演示占位。窄屏侧栏收成抽屉。
