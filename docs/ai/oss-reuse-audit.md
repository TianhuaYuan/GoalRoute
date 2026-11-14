# 开源复用审计（OSS Reuse Audit）

> 状态：**审计记录，2026-11-04**。所有者：**主开发线（唯一合并入口）**。
>
> 前端相关条目由**前端 agent**负责实施；本文件只记录条目、结论与证据，由主开发线合并。
>
> 星数 / 许可证 / 最近推送时间来自 GitHub API（`gh api repos/<owner>/<repo>`，查询日 2026-11-04，Asia/Shanghai）。星数为当时快照，不追求长期准确。

## 1. 采纳口径（用户 2026-11-04 放宽后）

- 门槛：**高星 + 维护活跃 + 许可证清晰（MIT / Apache-2.0 / BSD / ISC 等）**。
- **不再以“迁移风险”作为否决理由**；只要不破坏既有硬约束即可纳入：
  - 前端现行栈为 Tailwind CSS 4 + Radix；不引入 antd、`@ant-design/*` 或 Umi（2026-11-04 审计原文写的是 antd 6，该句不再当作现行约束）；
  - 冻结的契约与错误码信封（`{"error":{code,message,requestId,details?}}`）；
  - 迁移可逆（Alembic upgrade/downgrade 可往返）；
  - Docker 内可运行、密钥只在 `.env`。
- 与既有约束冲突的库（自带 UI 体系、换框架、要求托管服务的）记录但不采用，换等价库。
- 执行方式：小步，每项或每几项一个 PR；跑后端 `pytest`、前端 `npm test` + `build`，依赖锁文件一起提交；不升破坏性大版本。

## 2. 后端：现状与候选

| # | 能力 | 现有实现 | 候选库（星 / 许可证 / 最近推送） | 结论 | 说明 |
| --- | --- | --- | --- | --- | --- |
| B-01 | 外部模型调用重试 / 超时 | `services/providers.py` 仅设置 httpx 超时，无重试 | [`tenacity`](https://github.com/jd/tenacity) 8,818 / Apache-2.0 / 2026-11-01 | **采纳（本批）** | 对连接错误、超时、429/5xx 做有上限退避重试；不改变 provider 契约与回退逻辑 |
| B-02 | 结构化日志 | `core/observability.py` 自研 `JsonLogFormatter` + `sanitize_text` | [`structlog`](https://github.com/hynek/structlog) 4,987 / 双许可证（NOASSERTION，实为 MIT/Apache 双授权）/ 2026-11-02 | **保持自研（记录原因）** | 现有格式与错误信封、`requestId`、日志脱敏、本地错误收件箱强绑定；替换收益主要是 API 便利，非能力缺口。若后续要做采样/上下文绑定，再评估 |
| B-03 | 请求限流 | 无 | [`slowapi`](https://github.com/laurentS/slowapi) 2,070 / MIT / 2026-11-03；底层 [`limits`](https://github.com/alisaifee/limits) | **建议采纳（下一批，先量测）** | 需明确存储：单实例内存可用，多实例需 Redis；演示环境单实例。先只对登录/注册加宽松阈值，避免测试抖动 |
| B-04 | JSON 序列化加速 | FastAPI 默认 `json` 编码 | [`orjson`](https://github.com/ijl/orjson) 8,284 / Apache-2.0 / 2026-10-07 | **暂不采纳** | 当前响应体量小；收益在吞吐而非正确性。演示/论文无可测收益前不引入编译型依赖 |
| B-05 | 配置与 `.env` 校验 | 自研 `core/config.py` 读取环境变量 | [`pydantic-settings`](https://github.com/pydantic/pydantic-settings) 1,496 / MIT / 2026-11-03 | **建议采纳（下一批）** | Pydantic v2 已在用；可把现有 Settings 迁到 `BaseSettings`，获得类型校验与缺失项报错；需同步测试中的 env 覆盖 |
| B-06 | 日期与时区 | 标准库 `datetime` / `zoneinfo` + 自写跨周计算 | [`python-dateutil`](https://github.com/dateutil/dateutil) 2,644 / Apache-2.0 & BSD-3（NOASSERTION）/ 2026-11-01 | **保持自研** | 现有计算是“固定 7 天窗”的业务规则，不是通用日期解析；换库反而引入隐式规则。若出现自然语言日期输入再采纳 |
| B-07 | 测试数据生成 | 手写 fixtures | [`hypothesis`](https://github.com/HypothesisWorks/hypothesis) 9,131 / MPL-2.0 / 2026-11-03 | **建议采纳（可选）** | 适合对纯函数（diff/状态机/日期窗）做性质测试；MPL-2.0 清晰，但会拉长 CI，先做 1–2 个性状 |
| B-08 | 时间冻结 | 手写固定日期 | [`freezegun`](https://github.com/spulec/freezegun) 4,533 / Apache-2.0 / 2025-08-19 | **保持现状** | 现有测试已用固定日期常量与显式 `today` 参数；不引入 monkeypatch 风险 |
| B-09 | 指标采集 | 自研 `RequestMetrics` + 本地端点 | [`prometheus_client`](https://github.com/prometheus/client_python) | **保持自研（演示环境）** | 不接 Prometheus 存储；现有端点已满足 `Not Verified` 证据口径 |
| B-10 | 错误信封 / 请求校验 | `core/errors.py` + FastAPI/Pydantic | 无等价库（契约专属） | **保持自研** | 信封字段与错误码是冻结契约的一部分，不存在通用库可替换 |
| B-11 | 幂等 + 锁 | PostgreSQL 唯一键 + advisory lock | [`idempotency` 类库] | **保持自研** | 语义与业务事务绑定（确认租约、回放、读取核对），通用库无法覆盖；已有并发测试 |
| B-12 | CSRF / 会话 | 双提交 Cookie + Header，自研 | [`fastapi-csrf-protect`](https://github.com/mfpierre/fastapi-csrf-protect) 等 | **保持自研** | 当前实现与测试、前端 client 已绑定；替换需同时改前端契约，收益不明确 |
| B-13 | 统计聚合 | SQL `select` 聚合 + Python 汇总 | 无（SQLAlchemy 已在用） | **保持自研** | 聚合规则是业务口径（计划/实际/逾期/状态），不是通用能力 |

## 3. 前端：现状与候选（**由前端 agent 负责实施**）

> 主开发线不改 `frontend/**`。以下仅登记条目与建议；采纳 PR 由前端 agent 提交，主开发线按合并顺序把关。

| # | 能力 | 现有实现 | 候选库（星 / 许可证 / 最近推送） | 结论 | 说明 |
| --- | --- | --- | --- | --- | --- |
| F-01 | 请求层与缓存 | 自研 `api/client.ts` + `fetch` + Context store | [`@tanstack/react-query`](https://github.com/TanStack/query) 50,520 / MIT / 2026-11-03 | **建议采纳（前端 agent）** | 可替换手写加载/重试/失效逻辑；需保持 StoreApi 形状与 mock 实现不变 |
| F-02 | 全局状态 | 自研 `store.tsx` 双实现 | [`zustand`](https://github.com/pmndrs/zustand) 58,889 / MIT / 2026-11-03 | **保持自研（暂不换）** | StoreApi 是页面唯一依赖，双实现（api/mock）是演示资产；换库需重写两套实现，收益不明确 |
| F-03 | 表单校验 | antd Form 内置规则 + 手写校验 | [`zod`](https://github.com/colinhacks/zod) 44,253 / MIT / 2026-11-03；[`react-hook-form`](https://github.com/react-hook-form/react-hook-form) 44,897 / MIT / 2026-11-03 | **建议采纳 zod（前端 agent）** | 只做 schema 校验，不换 antd Form 渲染；与服务端错误码映射保持 |
| F-04 | 日期处理 | `dayjs`（已用） | [`date-fns`](https://github.com/date-fns/date-fns) 36,655 / MIT / 2026-10-26 | **不换** | dayjs 已满足 antd DatePicker；换库无收益 |
| F-05 | 图表 | ECharts 6（已用） | [`echarts`](https://github.com/apache/echarts) 67,675 / Apache-2.0 / 2026-10-13 | **已在用** | 仪表盘图表继续用 ECharts，不引入第二套图表库 |
| F-06 | 可访问性检查 | 人工条款（`frontend-ui-kit.md` §4） | [`axe-core`](https://github.com/dequelabs/axe-core) 7,746 / MPL-2.0 / 2026-11-03 | **建议采纳（前端 agent，测试期）** | 只在 Vitest/jsdom 或浏览器走查中跑，不进生产包；`D-2026-11-04-19` 曾明确“不引入 axe”，需新决策覆盖 |
| F-07 | E2E / 视觉回归 | 浏览器自动化走查脚本 | [`playwright`](https://github.com/microsoft/playwright) 99,210 / Apache-2.0 / 2026-11-03 | **建议评估（受 E2E BLOCK 限制）** | 若 E2E 仍无法在本环境跑，保持 `Not Verified`；不因引入工具而虚报通过 |
| F-08 | 组件与页面测试 | Vitest + Testing Library（已用） | [`testing-library/react`](https://github.com/testing-library/react-testing-library) | **已在用** | 保持现有页面级用例 |

> **补注（2026-11-15）**：F-06 里「`D-2026-11-04-19` 曾明确不引入 axe，需新决策覆盖」的前置已由 [`D-2026-11-14-02`](DECISIONS.md) 覆盖——axe-core 仅作测试期 `devDependencies`（`axe-core@4.14.0`），生产运行时依赖为 0。这是把「不引入 axe 等新依赖」**收窄**为「不引入生产运行时依赖」，不是推翻原结论；上表原文与 `D-2026-11-04-19` 均未改动。

## 4. 采纳记录

| 日期 | 条目 | 改动 | 验证 | PR |
| --- | --- | --- | --- | --- |
| 2026-11-04 | B-01 `tenacity` | `providers.py` 对外部模型请求加重试（连接错误/超时/429/5xx，最多 3 次，指数退避）；依赖写入 `pyproject.toml` | 容器内 `pytest`（含 provider 重试用例）；真实接口：`MODEL_PROVIDER=openai` 指向本地 stub 时验证重试后回退 | 本 PR |
| 2026-11-04 | F-01 / F-03 / F-06 | 前端请求缓存、zod 表单校验、axe 可访问性检查 | 由前端 agent 执行；`npm test` + `npm run build` | 待前端 agent PR |

## 5. 明确不替换（答辩口径）

1. **错误信封与错误码**：冻结契约的一部分，任何通用库都会改变响应形状，破坏前端与测试。
2. **幂等 + advisory lock + 确认租约**：与业务事务、回放、读取核对耦合；通用幂等中间件无法覆盖“同事务推进版本 + 审计”。
3. **CSRF 双提交**：与前端 client、测试、Cookie 策略绑定；替换收益低于联调成本。
4. **自研 JSON 日志**：与 `requestId`、脱敏、本地错误收件箱绑定；structlog 作为后续增强项记录在 B-02。
5. **统计聚合**：业务口径（计划/实际/逾期/状态/阶段/周）由契约定义，SQL 直查最透明。

## 6. 验证命令（本批）

```powershell
# 后端（容器内）
docker compose exec -T backend python -m pytest -q
docker compose exec -T backend ruff check app tests
docker compose exec -T backend mypy

# 前端（前端 agent 执行）
cd frontend; npm test; npx tsc -b; npx vite build
```

> 迁移相关改动必须额外执行 `alembic upgrade head` 与 `alembic downgrade -1` 往返，并在证据包记录输出。
