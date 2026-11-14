# 测试与验证证据索引

> 素材草稿，待校方模板校准。事实来源：仓库测试文件与已合并 PR 的真实输出。
> 运行方式：Docker 容器内 pytest；命令见 [`docs/dev/docker.md`](../dev/docker.md)。

## 1. 测试分层

| 层 | 文件 | 覆盖 | 已知结果 |
| --- | --- | --- | --- |
| 健康检查 | `backend/tests/api/test_health.py` | `/health`、`/api/v1/health`、`/api/v1/ready` | 随全量通过 |
| 认证与目标 | `backend/tests/api/test_auth_goals.py` | Session/CSRF、目标读写、完成条件 | `15 passed` |
| 生成与提案 | `backend/tests/api/test_planning_proposals.py` | 生成幂等、编辑、拒绝、终态守卫、确认前校验、版本冲突 | `15 passed` |
| 确认与恢复 | `backend/tests/api/test_confirm.py` | 幂等重放、租约、锁终止、收敛状态、UPDATE 应用与审计前后值 | `11 passed` |
| 任务与执行 | `backend/tests/api/test_tasks_execution.py` | 状态机、版本冲突、执行记录幂等、进度统计、日历投影、U-08 阈值、U-10 限窗更正、审计查询与账号隔离 | `13 passed` |
| 可观测性 | `backend/tests/api/test_observability.py` | `X-Request-ID`、安全头、404/405/500 信封、日志字段、错误收件箱、脱敏、诊断/指标接口本地限定 | `12 passed` |
| 数据库约束 | `backend/tests/db/test_schema_constraints.py` | 跨目标/跨阶段引用负例 | `10 passed` |
| provider 单元 | `backend/tests/test_planning_provider.py` | mock/确定性/OpenAI 兼容解析、坏输出拒绝、回退、prompt v2/v2.1/v2.3 契约、JSON Output 请求约束、容错解析与重试语义、兜底容量感知放置 | `50 passed` |
| trace 标签归一化 | `backend/tests/test_planning_trace_labels.py` | 复合回退标签拆分、32 字符上限、`detail.reason` 优先 | `5 passed` |
| 评测 harness 契约 | `backend/tests/test_evaluate_planner.py` | mock 基线可复现（六断言全量）、逐例计数与质量指标、`_quality_metrics` 单元 | `4 passed` |
| 评测集 | `backend/tests/evals/plan_cases.json` | 生成用例 10 例（空目标×3、既有计划、已完成任务、受阻任务、小容量、模糊目标、长周期、大快照、父子链） | 已入库，可复跑 |

全量：`214 passed`（2026-11-14 容器实测，真实 PostgreSQL 16；2026-11-13 为 `201 passed`；2026-11-15 `main` = `d8ecb4e` 的 CI run `43623828202` 复核仍为 `214 passed`，`alembic current` = `0009_model_settings_audit`）。覆盖率基线 `2836 statements / 169 missed / 94%`（[覆盖率基线](../testing/coverage-baseline.md)，2026-11-13 口径，不设门槛）。前端：CI `26 files / 163 passed`（2026-11-15 凌晨，run `43623828202`；2026-11-14 本机为 `25 files / 158 passed`）。

## 2. 关键验证点与证据位置

| 验证点 | 证据 |
| --- | --- |
| 生成幂等（同 `clientRequestId` 重放/冲突） | `test_planning_proposals.py` |
| 提案编辑与 `proposalRevision` | 同上 |
| 拒绝为终态、终态不可确认 | 同上 |
| 终态守卫：拒绝/应用后不可编辑或再拒绝 | `test_terminal_proposal_guards` |
| 过期读取 `isStale=true` 且差异可读 | `test_stale_confirm_fails_and_replays_the_saved_error` |
| 确认幂等与 `replayed=true` | `test_confirm.py` |
| 60 s 租约不续租 | `test_confirm.py` |
| `pg_try_advisory_xact_lock` 与终止数据库后端后释放 | `test_confirm.py` 专项（PR #47） |
| `INTERRUPTED_UNCERTAIN` / `FAILED_ROLLED_BACK` 收敛 | `test_confirm.py` |
| 任务状态非法转换 `422 INVALID_REQUEST` | `test_tasks_execution.py` |
| 任务版本冲突 `409 SOURCE_VERSION_CONFLICT` | 同上 |
| 执行记录幂等（缺键/异体/重放） | 同上 |
| 跨目标/跨阶段父任务被真实库拒绝 | `test_schema_constraints.py` |
| 迁移升降级可逆 | scratch 库 `0004 → base → 0004`（`base` 仅 `alembic_version`，`head` 11 表） |
| 前端构建 | 	sc -b && vite build 通过（2026-11-14 复跑）：主包约 800 kB、样式包约 102 kB；日历页约 250 kB、统计页约 18 kB 按需加载；本机构建耗时约 10 s 量级；主包超 500 kB 有告警（2026-11-08 复跑为 777 / 94 kB、20 s 量级，属历史时点） |
| 最小 CI | 2026-11-15：Actions `43623828202`（main `d8ecb4e`）与 `43623612377`（PR #229）均 `success`；早期基线 `41675690318`（PR）与 `41675718580`（main） |
| api 模式端到端 HTTP | `201 → 200 → 409 → 200`（PR #41）；写入 `200/201/200/409/400/422`（PR #42）；2026-11-04 演示复跑见[端到端演示](../demo/end-to-end-demo.md) |
| 真实模型评测（v2） | 10 例 × 3 轮 = 30 次调用：30/30 结构合法、30/30 过全部断言、0 回退、平均 2.80 s；证据 [`real-provider/eval-set-v2.md`](../testing/evidence/2026-11-13/real-provider/eval-set-v2.md) |
| 真实模型评测（v2.1，质量口径 v1） | 30/30 过全部断言（含容量/粒度/依赖顺序质量断言）；1 次真实回退（no-op UPDATE）由确定性 planner 兜底后仍通过；证据 `eval-set-v2.md` §8 |
| 评测集 v3 十轮分布（断言全量） | v2.1 提示词 100 次调用 88/100 行、失败全为容量断言、Q2/Q3 零违规、回退 1/100；证据 `eval-set-v2.md` §9、`eval-v3-run1..10.json` |
| 确定性 planner 对照 | 同 10 例同断言 10/10 全过；方案千篇一律、大快照零新增——结构上限/内容下限；证据 `eval-set-v2.md` §9.3、`eval-deterministic.json` |
| 提示词 v2.2/v2.3 迭代 | 各 100 次复测：v2.2 修复小容量用例但回退 6 次；v2.3（现行）回退压回 1 次、9/10 用例十轮全过；空目标类三版均 7–9 败（已知局限）；证据 `eval-set-v2.md` §10、`eval-v2.2/v2.3-run1..10.json` |
| 真实方案确认应用链 | INITIAL 13 条命令与 ADJUSTMENT 22 条命令均 `APPLIED`，幂等重放与终态守卫成立；证据 [`real-provider/confirm-chain.md`](../testing/evidence/2026-11-13/real-provider/confirm-chain.md) |
| 已完成任务护栏（真实模型） | 唯一 `COMPLETED` 任务被 `KEEP`、违规 0、写入后 `status`/`title` 不变；证据 [`real-provider/completed-task-guard.md`](../testing/evidence/2026-11-13/real-provider/completed-task-guard.md) |
| 可访问性（axe + 键盘遍历） | axe-core 4.14.0 + headless Chrome 在 8080 真实数据扫十页 × 浅/深：违例合计 268 → 0（深 98 → 0、浅 170 → 0），`/goals/new`、`/settings/model` 补扫均 0；十页 Tab 无焦点陷阱、弹窗焦点不逃逸、焦点环未被裁切。2026-11-15 PR-D 复核补记：修复前主按钮焦点环与底色对比深 1.03:1、浅 1.00:1（等于不可见），该问题已由 PR #231（`8be7bff`）修复——外环对页面浅色 5.46:1、深色 7.15:1，深色 `destructive` 原 2.88:1（外环）/ 2.48:1（分隔带）不达标、改用前景色外环后 7.11:1，双主题下鼠标点击不出现焦点环（`focus-visible` 生效）；数据来源 PR #231 与 [`focus-probe.json`](../testing/evidence/2026-11-15/pr-d1/focus-probe.json)；证据 [`a11y/README.md`](../testing/evidence/2026-11-14/a11y/README.md) |

证据目录：[`docs/testing/evidence/2026-11-03-gates/README.md`](../testing/evidence/2026-11-03-gates/README.md)、[`docs/testing/evidence/2026-11-13/real-provider/README.md`](../testing/evidence/2026-11-13/real-provider/README.md)。

## 3. 未验证项（必须显式保留）

| 项 | 状态 | 原因 |
| --- | --- | --- |
| api 模式浏览器内人工写入 | `Not Verified` | 会话/CSRF cookie 注入被租户策略拒绝 |
| 人工 UI 点检（业务链路） | 未做 | 闸 4 按替代证据条件关闭（`D-2026-11-04-01`）；视觉验收另见下行 |
| A11–A13 视觉验收 | 通过（CDP 实测） | 真实浏览器 1440 宽九页截图与 `acceptance-measure.json`；三项与五项专项全通过；证据 `docs/testing/evidence/2026-11-08/redesign/acceptance/`。**截图对应 11-08 版界面**：11-14～11-15 已改正文字号 13px / H1 28px、面包屑层级、表格 6 列与 1024 零横滚、按钮与圆角，以及 #231 的按钮焦点环、按下态与表单错误态，旧截图与当前界面对不上；PR-D2（#233）与 PR-E1（#235，`/today` 已上线、`/` 默认落 `/today`）均已合入；**2026-11-15 已按 `27f1176` 重拍 27 张**（验收 13 + 彩排 12 + `/today` 2），逐张像素尺寸与哈希见 §3.1，旧图统一改名 `*-1108.png` 留存 |
| axe 扫描与键盘遍历 | 通过（机器可判定子集） | axe-core 4.14.0 扫十页 × 浅/深：违例 268 → 0（深 98 → 0、浅 170 → 0），`/goals/new`、`/settings/model` 补扫均 0；十页 Tab 无焦点陷阱、弹窗焦点不外泄、焦点环未被裁切；2026-11-15 PR-D 复核发现主按钮焦点环对比度修复前深 1.03:1、浅 1.00:1（可见性问题），该问题已由 PR #231（`8be7bff`）修复——外环对页面浅色 5.46:1、深色 7.15:1，深色 `destructive` 原 2.88:1（外环）/ 2.48:1（分隔带）不达标、改用前景色外环后 7.11:1，双主题下鼠标点击不出现焦点环（`focus-visible` 生效）；数据来源 PR #231 与 [`focus-probe.json`](../testing/evidence/2026-11-15/pr-d1/focus-probe.json)；**读屏（NVDA/VoiceOver）未实测**，不等价于 WCAG AA 合规；证据 [`a11y/README.md`](../testing/evidence/2026-11-14/a11y/README.md) |
| 进程级 `kill -9` 独立复现 | 未做 | 当前用终止数据库后端连接等效验证 |
| 提交响应丢失的网络层记录 | 未做 | 缺网络故障注入环境 |
| 真实模型**质量**评测 | 部分 | 质量口径 v1 已定义（容量/粒度/依赖顺序）并实测：设计用例 30/30 全过、非设计用例偶发 1.5 倍周负载；≥10 轮分布、消融与质量对比未做 |
| 真实模型主动违规触发护栏 | 未做 | 无法稳定构造模型坚持改写已完成任务的输入；护栏由接口用例锁定（`COMPLETED_TASK_MUST_KEEP`） |
| 生产库迁移/备份演练 | 未做 | 缺目标环境 |
| 覆盖率作为门槛 | 未启用 | 按用户要求只记录基线，不设虚高门槛（`D-2026-11-04-08`） |

### 3.1 截图重拍清单（2026-11-15 已重拍）

前置条件已满足：PR-D2（#233）与 PR-E1（#235）均已合入。本轮 27 张全部从 `origin/main` = `27f1176` 重新构建的 `frontend/dist`（入口 `assets/index-7lkrvHcg.js`）拍摄。

- **服务方式**：独立容器 `gr-shots-web`（nginx:1.27-alpine，`-p 8090:80`，挂本仓 `frontend/dist` 与 `infra/frontend/nginx.conf`，加入 `goalroute_default` 网络复用 `backend:8000`）；8080 上的 `goalroute-frontend` 实际挂的是另一棵树，未改动。
- **拍摄方式**：Chrome headless + 原生 WebSocket CDP；`Emulation.setDeviceMetricsOverride` 1440×900、DPR 1；`Page.captureScreenshot`；启动参数 `--force-device-scale-factor=1 --hide-scrollbars`；截图前等 skeleton 消失并注入 `animation:none/transition:none`。
- **尺寸与哈希口径**：像素尺寸读 PNG IHDR（宽度偏移 16、高度偏移 20），哈希为整文件 sha256 前 12 位十六进制。
- **旧图**：未删，全部改名为 `*-1108.png`（如 `dashboard-1440-1108.png`）留作对照。

**A11–A13 视觉验收**（`docs/testing/evidence/2026-11-08/redesign/acceptance/`，9 个页面 / 13 个文件）

| 页面 | 文件 | 实测像素 | sha256(12) |
| --- | --- | --- | --- |
| `/dashboard` 统计 | `dashboard-1440.png` | 1440×900 | `7f74177b90e7` |
| `/dashboard` 统计（A11 视角） | `dashboard-1440-a11.png` | 1440×900 | `7f74177b90e7` |
| `/goals` 目标列表 | `goals-1440.png` | 1440×900 | `ad3da853124e` |
| `/goals/new` 新建目标 | `goal-new-1440.png` | 1440×900 | `182a43c56545` |
| `/goals/:id` 目标详情 | `goal-detail-1440.png` | 1440×900 | `81947e17a366` |
| `/goals/:id` 目标详情（A11 视角） | `goal-detail-1440-a11.png` | 1440×900 | `81947e17a366` |
| `/goals/:id/tasks` 阶段任务（确认前 5 行） | `tasks-1440.png` | 1440×900 | `d00a0142e4d4` |
| `/goals/:id/tasks` 阶段任务（确认后 8 行） | `tasks-1440-after-fix.png` | 1440×900 | `8aa2bc5bd7fb` |
| `/goals/:id/board` 看板 | `board-1440.png` | 1440×900 | `75c5adddba5e` |
| `/goals/:id/planning` 方案预览（待审） | `planning-1440.png` | 1440×900 | `790be6b5eace` |
| `/goals/:id/planning` 空态 | `planning-empty-after-fix.png` | 1440×900 | `a82598e52594` |
| `/goals/:id/execution` 执行记录 | `execution-1440.png` | 1440×900 | `08ca8adddd91` |
| `/goals/:id/calendar` 日历 | `calendar-1440.png` | 1440×900 | `38decb15443e` |

**8 分钟彩排**（同一目录，12 个文件 / 验收 README §3 的 14 个检查点）

| 检查点 | 文件 | 实测像素 | sha256(12) | 拍摄状态 |
| --- | --- | --- | --- | --- |
| §0.5 登录页 | `rehearsal-00-login.png` | 1440×900 | `db637b2fcd73` | 未登录态 |
| §0.6 / §1 目标列表 | `rehearsal-01-goals.png` | 1440×900 | `ad3da853124e` | 3 个演示目标 |
| §1 看板四列 | `rehearsal-02-board.png` | 1440×900 | `75c5adddba5e` | 5 张待办卡 |
| §1 拖拽待办到进行中 | `rehearsal-03-board-moved.png` | 1440×900 | `3257970ce665` | `拆函数练习` TODO → IN_PROGRESS，提示「已更新正式任务状态；目标来源版本现为 sv-2」 |
| §1 执行记录表单 | `rehearsal-04-execution-form.png` | 1440×900 | `08ca8adddd91` | `?taskId=` 预填 `拆函数练习（进行中）` |
| §1 保存后行数增加 | `rehearsal-05-execution-saved.png` | 1440×900 | `5a437f62162d` | 记录 3 → 4 行（30 分，见下方口径说明） |
| §0.7 / §1 日历 | `rehearsal-06-calendar.png` | 1440×900 | `38decb15443e` | 8 个事件（2 已完成、2 逾期） |
| §1 方案预览待审 | `rehearsal-07-planning-pending.png` | 1440×900 | `790be6b5eace` | 「待确认方案」，10 条命令 |
| §1 方案预览（滚动到底） | `rehearsal-07-planning.png` | 1440×900 | `8085ea2a26a6` | 差异明细 |
| §1 确认并应用成功 | `rehearsal-08-planning-confirmed.png` | 1440×900 | `aa95b02bc362` | 读回 2 个阶段 / 8 项任务，按钮为「查看任务」 |
| §1 查看任务 8 行 | `rehearsal-08b-tasks-after-confirm.png` | 1440×900 | `8aa2bc5bd7fb` | 5 行 → 8 行，`8 项 · 计划 16 小时 15 分` |
| §1 统计收尾 | `rehearsal-09-dashboard.png` | 1440×900 | `7f74177b90e7` | `4 / 20` |

**E1 新增页面**

| 页面 | 文件 | 实测像素 | sha256(12) |
| --- | --- | --- | --- |
| `/today` 今天页（浅色） | `today-1440.png` | 1440×900 | `148eb6473631` |
| `/today` 今天页（深色） | `today-1440-dark.png` | 1440×900 | `fd711cb296df` |

**`/today` 三档实测**（同一目录 `today-measure.json`；浅 / 深各 768、1024、1440，高度固定 900）

| 档位 | 主题实际生效 | 横向溢出 | 越界节点 | 首屏行数（可见/总数） | 最低对比度 | 达标 |
| --- | --- | --- | --- | --- | --- | --- |
| 768 | 浅（`html.class=""`，body `rgb(250,250,250)`） | 0 px | 0 | 2/2 | 4.57:1（`逾期 2 天`，`rgb(231,0,11)` on `rgb(250,250,250)`，12px） | 是 |
| 1024 | 浅 | 0 px | 0 | 2/2 | 4.57:1（同上） | 是 |
| 1440 | 浅 | 0 px | 0 | 2/2 | 4.57:1（同上） | 是 |
| 768 | 深（`html.class="dark"`，body `rgb(11,13,16)`） | 0 px | 0 | 2/2 | 5.18:1（`逾期 2 天`，`rgb(240,68,56)` on `rgb(11,13,16)`，12px） | 是 |
| 1024 | 深 | 0 px | 0 | 2/2 | 5.18:1（同上） | 是 |
| 1440 | 深 | 0 px | 0 | 2/2 | 5.18:1（同上） | 是 |

最低对比度取自页内全部可见文本（含 `main` 内文字与其最近非透明祖先背景的 alpha 合成），不是抽样。六档 `scrollHeight` 均为 900，即首屏无纵向滚动。

> **数据基线口径**：彩排按 `defense-8min-script.md` 的分目标顺序执行——看板 / 执行 / 日历用「演示 · 八周 Python 基础」（`01M7BX4PWPGJWDGBBC1KW928XA`），方案 / 任务用种子目标（拍摄时 `01M7DRGF269F2521JZQNQHYPA4`）。同一目标先拖任务再确认会命中 `SOURCE_VERSION_CONFLICT`（2026-11-15 实测），11-08 的旧脚本同样分目标执行。
> **与 11-08 README 的两处数字差异**：① 执行记录为 3 → 4 行，旧 README 记「4→5 行」，原因是当前种子只有 3 条该目标执行记录，属数据基线差异而非回归；② `/today` 首屏 2 行，因演示数据于 2026-11-15 重种，任务到期日相对当日 +2/+5/+9/+16 天，今天页只剩 2 项逾期、0 项今天到期（旧截图对应 11-08 种下的、已大量逾期的数据）。
> **拍摄后已还原演示数据**：`/demo/reset` + `/demo/seed` 重建两个填充目标，种子目标删除后重种，当前基线为 3 目标 / 17 任务 / 1 待审方案，种子目标 id 变为 `01M7DT7584199EHV3G7N32FQ6X`（截图中的目标 id 为拍摄当时的 id）。

> 计数口径：验收 README §3 的彩排表是 **14 个检查点**（§0.5–§0.7 + §1 的 11 步），对应 **12 个文件**——`rehearsal-01`、`rehearsal-06`、`rehearsal-09` 被多行复用，不是 14 个独立文件。验收侧共 **13 个文件**（`dashboard`、`goal-detail`、`tasks` 各两态），比旧清单的 12 个多出 `dashboard-1440.png` 与 `tasks-1440.png` 两张并存态。

## 4. 复跑命令

```bash
# 全量
docker compose exec -T -e HTTP_PROXY= -e HTTPS_PROXY= -e NO_PROXY='*' backend pytest -q

# 生成与提案
docker compose exec -T -e HTTP_PROXY= -e HTTPS_PROXY= -e NO_PROXY='*' backend pytest -q tests/api/test_planning_proposals.py

# 确认与恢复
docker compose exec -T -e HTTP_PROXY= -e HTTPS_PROXY= -e NO_PROXY='*' backend pytest -q tests/api/test_confirm.py

# provider
docker compose exec -T -e HTTP_PROXY= -e HTTPS_PROXY= -e NO_PROXY='*' backend pytest -q tests/test_planning_provider.py

# 数据库约束
docker compose exec -T -e HTTP_PROXY= -e HTTPS_PROXY= -e NO_PROXY='*' backend pytest -q tests/db/test_schema_constraints.py
```

## 5. 写作提示

- 论文表格可直接引用 §1 与 §2，但须注明运行日期与「本机 Docker / PostgreSQL 16」。
- `Not Verified` 项不得省略；它们也是「验证边界」的一部分。
