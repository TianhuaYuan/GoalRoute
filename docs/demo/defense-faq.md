# 答辩 FAQ：高频问题与回答要点

> 版本：2026-11-08（按 batch-4 实测刷新）。所有回答只引用仓库内真实证据；`Not Verified` 的项目如实说明，不夸大。
> 配套：`defense-product-narrative.md`（定位）、`defense-8min-script.md`（现场演示）、`docs/ai/requirements-gap-audit.md`（进度）。

## Q1. 用一句话说清楚，GoalRoute 和普通待办 App 有什么区别？

**30 秒回答**：普通待办 App 由人手工维护任务；GoalRoute 让 AI 先给出一份**待审计划**，用户看过差异、确认之后才写库，执行记录再回流成日历、统计和下一版计划的依据。核心不是「AI 帮你排」，而是「AI 的建议可以被审阅、被拒绝、被安全执行」。

**证据**：`docs/requirements.md` R5–R7；`docs/design/api-skeleton.md` 的 Proposal/confirm 契约；`backend/app/services/confirm.py`。
**不要说**：不要说「AI 自动管理你的学习」。

## Q2. AI 在这个系统里到底做了什么、没做什么？

**30 秒回答**：做的是「读快照 + 产出结构化的阶段/任务草案」；不做的是直接改数据库。生成阶段只产生 Proposal（待审方案），任务、阶段、执行记录在确认前一行都不写；确认时由后端校验来源版本、方案修订与幂等键，再在单事务内写入、审计、回读。

**证据**：`backend/app/services/planning.py`（`capture_source` 只读快照）、`backend/app/services/confirm.py`、`PlanningPage` 的「生成说明」。
**追问「那模型读了什么」**：服务端在生成前读取目标/任务/执行记录快照，并把读取过程显式记录为只读规划轨迹（六个有序步骤，含 provider、耗时与回退原因）；`GET .../planning-attempts/{attemptId}/trace` 可回读，生成阶段仍零写入。

## Q3. 为什么「确认」必须后端重算，而不是前端把差异直接提交？

**30 秒回答**：前端提交的是「用户看到的方案内容 + 方案修订 + 来源版本 + 幂等键」，后端重新读取数据库、重算差异、再校验内容是否与待审方案一致；不一致就返回 `CONFIRMATION_CONTENT_MISMATCH`。这样前端无法裁剪命令、无法用过期的版本覆盖别人的修改。

**证据**：`backend/app/services/confirm.py`（`proposal_revision`、`source_version`、内容比对）、`backend/tests/api/test_confirm.py`。
**不要说**：不要说「前端算好了后端照着写」。

## Q4. 两个人（或两个标签页）同时确认同一份方案会怎样？

**30 秒回答**：按目标加 PostgreSQL advisory lock，同一目标同时只允许一个确认事务；第二个请求会得到 `CONFIRMATION_IN_PROGRESS`、`PROPOSAL_ALREADY_APPLIED` 或版本冲突，不会产生第二份任务。跨目标确认互不阻塞。租约过期后的接管与连续确认失败回滚都有用例。

**证据**：`test_confirm.py`、`test_concurrency.py`（含跨目标并发、租约过期接管、连续失败回滚）；`D-2026-11-04-27` 记录的锁后刷新修复。
**不要说**：不要说「用了数据库事务就绝对不会有并发问题」。

## Q5. 幂等具体怎么做？重复点「确认」会不会写两次？

**30 秒回答**：前端每次确认带 `Idempotency-Key`；后端把「键 + 请求内容」与确认记录绑定。同键同内容的重放返回既有确认结果，不重复写入；同键不同内容返回 409 `CONFIRMATION_CONTENT_MISMATCH`。确认记录本身是持久化的，所以重试不依赖内存。

**证据**：`backend/app/models/entities.py` 的 confirmation 结构与唯一约束；`test_confirm.py` 的重放与内容不一致用例。
**不要说**：不要把「幂等」说成「加了唯一索引就完事」。

## Q6. 确认过程中服务崩了怎么办？

**30 秒回答**：确认先落一条确认记录，再在事务里执行；超时或崩溃后记录保留，客户端可能收到 `202 RESULT_PENDING_CHECK`，通过回读接口拿到最终结果。租约默认 60 秒，过期后允许接管；中断的确认会以 `CONFIRMATION_INTERRUPTED` 之类的保存错误呈现，不会静默成功。

**证据**：`backend/app/services/confirm.py`（saved_error_code、租约、回读）；`test_confirm.py` 的崩溃恢复用例；`docs/design/api-skeleton.md` §7。
**不要说**：不要说「202 就是失败，重试就行」。

## Q7. 为什么不上生产 / 为什么需求文档写 MySQL，代码是 PostgreSQL？

**30 秒回答**：生产与共享环境是用户书面保持的 **BLOCK**，不是功能没做完。本机开发已按 `D-2026-11-03-10` 把数据库基线改为 PostgreSQL 16，并通过 Docker 跑通迁移（当前 head 0009）；需求归档里的 MySQL 是原始文字，没有回写，属于已记录的基线变更。上线还缺：主机与 TLS、密钥管理、真实模型 key、多实例与异地备份、容量与安全评审。

**证据**：`docs/PROJECT_STATUS.md` §BLOCK、`docs/ai/GOVERNANCE.md` §9、`D-2026-11-03-10`、`docs/dev/release-and-rollback.md`。
**不要说**：不要说「安全已经做完，只差部署」。

## Q8. 模型效果怎么样？准确率多少？

**30 秒回答**：真实 provider 已接入（DeepSeek `deepseek-flash`，#178），当前环境已配置 key 且实际走真实端点（`effective=openai`、`fallback=false`）。但**系统评测的对比结论仍以确定性 mock 为可复现基线**：评测脚本那组 1.0 结构合法率、0.09ms 只证明“输出可校验、链路可跑”，不代表真实模型质量；真实端点只做了可行性验证与 10 轮分布采样（30/30、88/100 过断言），**没有做准确率或质量评测**，不宣称效果。

**证据**：`backend/scripts/evaluate_planner.py`、`docs/testing/planner-eval-2026-11-04.md`、`docs/testing/evidence/2026-11-13/real-provider/`、`docs/ai/MODEL_PROVIDER_SETUP.md`、`D-2026-11-04-02`、`D-2026-11-13-01`。
**不要说**：不要给「准确率/通过率」这类没有测过的数字。

## Q9. 模型输出不合法（结构错、引用不存在、想删已完成任务）怎么办？

**30 秒回答**：服务端二次校验：结构合法性、引用完整性、是否产生有效变更、是否误删已完成任务；不合法直接返回 `422 INVALID_PROPOSAL` 并带 `violations`，不静默修补。用户还可以编辑草案、移出单条新增、整单拒绝；拒绝不代表任务变化。

**证据**：`planning.py` 的 `invalid_proposal`、`confirm.py` 的校验；`test_planning_proposals.py`；`PlanningPage` 结构错误提示。
**不要说**：不要说「模型出错我们会自动修好」。

## Q10. 和 Todoist / Notion / 其他 AI 排程产品比，优势在哪？

**30 秒回答**：本仓库没有做同类产品的市场调研数据，只能做**能力形态对比**：多数待办产品以任务为单位、计划靠人维护；多数 AI 助手倾向直接产出结果。GoalRoute 的差异是把「生成」和「生效」拆开，加入差异预览、人工确认、幂等与审计，并且列表/看板/日历/统计同源。优势是可解释与可控写入，不是功能数量。

**证据**：`docs/ai/requirements-gap-audit.md`、`docs/research/github-evaluation.md`（OSS 复用调研，不是竞品调研）。
**不要说**：不要编「比某产品快多少 / 用户量多少」。

## Q11. 为什么自己实现幂等、CSRF、错误信封，不用现成库？

**30 秒回答**：写路径只有 Confirm 一处，自研的幂等键 + 内容绑定 + 确认记录能精确表达「同键同内容重放、不同内容冲突」；CSRF 用 Double Submit，错误信封固定 `{code,message,requestId,details?}`，前端只需解析一种形状。自研面小、可测、可审计。OSS 复用审计已评估过候选库，避免引入不满足约束的依赖。

**证据**：`docs/ai/oss-reuse-audit.md`、`backend/tests/api/test_security_negative.py`、`test_openapi_contract.py`、`frontend/src/api/client.ts`。
**追问「这不是重复造轮子吗」**：接受这个质疑，说明取舍是「写路径少、契约固定、依赖审计通过」；若写路径扩展，会重新评估成熟库。

## Q12. 时区、夏令时、闰日怎么处理？

**30 秒回答**：数据库存 UTC，日历按 `Asia/Shanghai`（可传时区）投影；「今天」与周界按目标时区计算，非法时区返回 422 `INVALID_TIMEZONE`。已有用例覆盖跨时区、春季/秋季 DST 翻转日、2028-02-29、跨年，以及 315 任务规模下日历与统计一致。

**证据**：`backend/tests/api/test_boundary_cases.py`、`test_hard_boundaries.py`、`test_scale_315_tasks...`（见 `D-2026-11-04-24/-26`）。
**不要说**：不要说「日期库会自动处理所有边界」。

## Q13. 学习成果系统怎么验证？会不会用户随便点完成就算？

**30 秒回答**：系统**不声称自动验证现实学习成果**；它保证的是记录口径：完成状态由用户申报，执行记录含实际分钟/内容/受阻原因，记录时间以服务端为准，24 小时内本人可更正并写审计；统计只基于这些已确认数据。这解决「有没有记录、记不准能不能改」，不解决「有没有真的学会」。

**证据**：`R4` 与 `D-2026-11-04-10`；`ExecutionPage` 的提示文案；`test_tasks_execution.py`。
**不要说**：不要说「系统能证明你真的完成了」。

## Q14. 看板、仪表盘、方案历史、会话这些是不是没做完？

**30 秒回答**：看板与仪表盘已合入，不再是「进行中」；R12 会话与方案历史在 #178 补齐了只读页；R5 轨迹仍只有接口与测试。分开说：

- **看板**：`/goals/:id/board` 四列，改状态复用 `PATCH` + `sourceVersion`，不存第二份任务，与列表/日历同源。
- **仪表盘**：`/dashboard` 已接 stats 七字段（完成率、状态分布、逾期、计划/实际分钟差），与目标详情同源。
- **R12 会话**：`0006`/`0007` 建表，4 条接口（建会话/列会话/读会话/追加消息）已合入；追加消息需 `Idempotency-Key`，序号服务端自增，同键同体重放、异体 `409`；按用户隔离，跨账号 `404`。前端页面 `/goals/:goalId/sessions`（#178，读正文 + 追加消息）已上线，现场可点。
- **R5 轨迹**：`GET .../planning-attempts/{attemptId}/trace` 只读六步流水线，生成仍零写入。
- **方案历史**：`GET /goals/{goalId}/proposals` 可查版本与拒绝记录，前端 `/goals/:goalId/proposals`（#178，只读）；目标详情的「变更历史」是审计时间线，两者不要混讲。

旧文档里「看板不在范围」是 11-13 节点排期口径，已按全量范围修正。

**证据**：`docs/design/api-skeleton.md` §14、`backend/tests/api/test_requirement_gaps.py`、`backend/tests/api/test_agent_sessions.py`；看板 PR #99。
**不要说**：不要把「接口已落地」说成「页面已上线」，也不要说「这些不重要所以不做」。

## Q15. 测试做到什么程度？浏览器 E2E 为什么是 Not Verified？

**30 秒回答**：后端全量测试在本机容器与 CI 内全绿（2026-11-16 实测 224 条 / 28 个测试文件，含契约、安全负向、并发、硬日历边界、315 任务规模、字段编辑、智能体会话、模型配置、周容量校验），覆盖率 94%（3192 条语句 / 180 条未覆盖，2026-11-16 实测条用例时同批实测）；前端 25 个文件 158 条 Vitest，含页面级用例；ruff/mypy 0 错误并接入 CI。浏览器全链路 E2E 因容器无外网无法装 Playwright、共享库写入被拒而标 `Not Verified`；已有一次 API 模式自动化 UI 走查全 PASS，但**未做人工 UI 点检**，所以闸 4 只算条件关闭。A11–A13 视觉验收另按真实浏览器 CDP 实测九页（1440 宽、九页截图留证）全部通过，证据目录 `docs/testing/evidence/2026-11-08/redesign/acceptance/`。可访问性另用 axe-core 4.14.0 + headless Chrome 在 8080 真实数据扫十页 × 浅/深两主题：违例合计 268 → 0（深色 98 → 0、浅色 170 → 0），`/goals/new`、`/settings/model` 补扫亦为 0；键盘侧十页 Tab 到底无焦点陷阱、命令面板 Esc 可关、编辑弹窗内 Tab 12 次不外泄且 Esc 后焦点回触发按钮、所有停靠点焦点环可见未被裁切，证据 `docs/testing/evidence/2026-11-14/a11y/`。边界：axe 只覆盖机器可判定规则子集，**读屏（NVDA/VoiceOver）仍未实测**，不能表述为「通过 WCAG AA」。

**证据**：`README.md` 测试期望、`docs/testing/coverage-baseline.md`、`docs/testing/evidence/`、`D-2026-11-04-01/-12/-29`。
**不要说**：不要把「接口级证据」说成「已完成 UI 联调」。

## Q16. 你们的安全是不是只做了「加 CSRF、加 404」这些标准动作？

**30 秒回答**：不止。答辩前做了一次带真实 HTTP 与真实库的安全审查，修了三个真实缺陷：

1. **CSRF 非 ASCII 令牌 500**：`hmac.compare_digest` 直接比字符串，客户端发非 ASCII 的 `X-XSRF-TOKEN` 会抛 `TypeError`，被全局处理成 `500`。修复为比较前统一 UTF-8 编码；新增用例断言返回 `403`。
2. **登录时序账号枚举**：未知邮箱跳过 Argon2，与「密码错误」存在可测量时间差。修复为未知账号也跑一次固定 dummy 哈希，两条失败路径返回同一 `401`；新增用例断言仍调用一次校验。
3. **`load_proposal` 越权纵深**：只校验方案 `user_id`，未复校验目标归属。修复为目标查询同时过滤 `Goal.id + Goal.user_id`，不匹配即 `404`。

审查共 62 项检查；npm 侧已随 `vitest` 升至 `4.1.12` 清零，开发依赖与生产依赖均为 0 告警；未关闭项只剩基础镜像 `pip 25.0.1`。材料按工具分别标注，没有说成「安全已清零」。

**证据**：`docs/testing/security-report.md` §2.4/§3.3/§6；`backend/tests/security/`。
**不要说**：不要说「没有漏洞」——npm 侧已 0 告警，但基础镜像 `pip 25.0.1` 仍有告警，要按工具分别说。

## Q17. 演示时页面上那些数据是真的吗？

**回答**：是真的。前端有两套数据源 `mock` 与 `api`，在**构建期**决定，不是运行时切换；答辩演示走 `api`，数据来自本机 PostgreSQL，通过真实接口读写，`mock` 只保留给单测和离线兜底。演示数据可以一键填充、也可以一键清空，两者都走真实接口写入，不是内存里的假数据。

## Q18. 为什么出现过“页面显示 mock 数据”？

**回答**：那次是本机 8080 上跑的是一个旧工作树的构建产物，挂着别人的 `dist`，构建期常量还是 `mock`，加上前端 nginx 缺 `/api` 反向代理，才出现“页面是真的、数据是假的”。根因是构建期常量对运行时环境变量无效：改成默认 `api`、补齐反向代理、清掉旧工作树之后就恢复了。这也说明数据源不是运行时开关，只改环境变量而不重新构建不会生效。

## Q19. 前端为什么去掉了 antd，改成自建组件层？

**回答**：为了视觉一致性能自己控制：重型组件库会把布局和交互锁死，改造成本反而更高。项目现采用 Tailwind CSS 4 + Radix UI（shadcn 组件层）的现成方案，动效用 `motion`（npm 依赖），视觉组件按 Magic UI（MIT）源码复用；已移除 antd 与 `@ant-design/pro-components`。字号、行高、间距、语义色、动效时长仍在 CSS 变量层统一，页面不各自写死。动效与视觉是有出处的：`docs/design/12-visual-and-motion-references.md` 逐个记录了 Geist、Linear、Stripe、Primer、Carbon、Radix、shadcn、Magic UI、motion 等来源的许可证与可复用边界，避免“抄了但说不清来源”；源码级来源清单见 `docs/research/borrowed-sources.md`。

## Q20. 你的测试数据前后报的不一样？

**回答**：口径随功能增长而变，早先的 109、154、160 都是当时的快照，论文统一用最新一次。后端当前是 **214 条**，与 CI 同一条命令 `python -m pytest -q`，两边一致。前端当前是 `25` 个文件、`158` 条用例。

## Q21. 本机容器里跑测试曾经红了一大片，是怎么回事？

**回答**：原因是测试受部署的 `SESSION_COOKIE_SECURE=true` 影响，容器里按 HTTP 跑的用例拿不到带 `Secure` 的会话 Cookie，于是成片失败（97 条）。修法是让测试对部署环境免疫，在测试侧显式覆盖这项配置，**没有把安全默认降级**。这条正好说明测试环境与部署环境的边界。

## Q22. 为什么要做深色主题？怎么保证可读性？

**30 秒回答**：深色是同一结构下的第二主题，不是把浅色反相。实现是双层 token：shadcn 语义变量 + `--gr-*` 业务别名，深色只在 `.dark` 覆盖需要单独校准的档位，页面不写裸色值。颜色先按职责定对比度档位——正文 ≥7:1（实测 17.66）、次要文字与主色 ≥4.5:1（7.08 / 5.99）、四组语义色文字对语义底 ≥4.5:1（6.61–8.36）、承担轮廓的描边 ≥3:1（3.17–3.79）、纯装饰行线 ≥1.5:1——再反推取值。深色下 26 组组合实测全部通过，浅色原有取值本轮未改。

**证据**：`docs/testing/evidence/2026-11-14/round5-dark/README.md`（`contrast.mjs` 26/26、`contrast-dark.json`、23 张深浅对照截图）。

**不要说**：不要说"深色是反色或滤镜自动生成"；也不要说"浅色也重做了"。

## Q23. 为什么把模型配置放在前端页面？安全性怎么保证？

**30 秒回答**：provider、Base URL、模型名、超时属于运行期配置，不是业务代码；改一次配置不该走「改 `.env` + 重建容器」的发布流程，所以做成设置页 `/settings/model`。安全上按「只写不读」设计：密钥用 Fernet 加密存储，任何响应都不返回明文，页面只显示「已配置 + 末四位」（`••••xxxx`）；密钥只由后端解密、由后端调用模型，页面不持有也读不回明文；变更在审计表里只记「已设置 / 已清除」，不记内容。读取对所有登录用户开放（页面要解释当前生效状态），写入默认要求登录，可用 `MODEL_SETTINGS_ADMIN_EMAILS` 收紧成管理员白名单。配置逐字段按「数据库非空值 > `.env` > 默认」解析；密文解不开时不会静默改用 `.env`，而是标记 `apiKeyState=undecryptable`，并让下一次生成回落到本地确定性 planner。

**追问「配置错了或连不上怎么办」**：生成失败仍按既有规则回落确定性 planner，方案摘要写 `deterministic(fallback=原因)`，原业务数据不变，方案仍需人工确认才写入。「测试连接」用当前表单值打一次最小请求，把结果翻成原因码加可读文案——超时提示检查 Base URL 与网络，401/403 提示检查 API Key，404 且响应含 `model` 提示检查模型名；密钥留空时复用已保存的那把，所以可以先测后存。

**追问「为什么不用密钥管理服务」**：本机单租户场景用 `cryptography` 的 Fernet 足够：派生密钥可用 `MODEL_SETTINGS_ENCRYPTION_KEY` 显式指定，未指定时由 `DATABASE_URL|APP_ENV` 派生；它防的是「拿到数据库转储就看到明文」，不防同时拿到连接串与部署配置的人。生产/共享环境仍是 BLOCK，上线时要换专用密钥托管，这一点写在局限页。

**证据**：`docs/design/model-settings.md` §3–§6、`backend/app/services/model_settings.py`、`backend/tests/api/test_model_settings.py`、`frontend/src/pages/ModelSettingsPage.test.tsx`、`D-2026-11-14-01` / `-02`。

**不要说**：不要说「密钥存在前端」或「页面能看回密钥」——密钥由后端加密存库、由后端调用模型；也不要说这套配置已经达到生产密钥管理标准。

## 附：我认为最可能被问倒的 3 个点

1. **真实模型效果**：已接入并实际调用真实端点，但未做系统化质量评测；若评委追问准确率，回答「未做质量评测，不宣称；可复现结论基于确定性 mock，真实端点另有可行性采样」。不要把它说成缺陷——确定性 mock 是刻意选择：不依赖外部服务、可复现、不受额度与网络波动影响。
2. **前端页面覆盖**：R11 方案历史页与 R12 会话页已由 #178 提供（只读）；R5 规划轨迹页仍只有接口与测试，前端未做。被追问时讲接口、幂等与用例，不要假装轨迹页能在 UI 点。
3. **浏览器端到端未验证 + 未人工点检**：演示若在真接口模式下失败，会被质疑「是不是只有测试通过」；必须准备好 Mock 兜底与 `Not Verified` 的说明，不能硬撑。

> 这三点的共同应对：**承认现状 + 给出完成判据与证据位置 + 不承诺未验证能力**。
