# GoalRoute 安全与合规审查报告

- 日期：2026-11-04（本机时间）
- 分支：`security/hardening-audit`（基于 `origin/main` `3daa694`）
- 角色：安全与合规检查（答辩前证据化审查）
- 环境：本机 Docker（PostgreSQL 16 + 后端镜像），真实数据库，真实 HTTP 接口
- 约束：生产与共享环境保持 BLOCK；未强推、未改写历史、未删除数据；未修改业务语义；未引入需联网下载的加固组件

## 1. 威胁模型简述

### 1.1 资产

| 资产 | 说明 |
| --- | --- |
| 账号与会话 | 邮箱、Argon2id 口令哈希、服务端 `auth_sessions` 令牌 |
| CSRF 令牌 | 可读 Cookie + `X-XSRF-TOKEN` 请求头，双重提交并与会话绑定 |
| 用户业务数据 | 目标、阶段、任务、执行日志、Proposal、确认记录、审计记录 |
| 配置与密钥 | 数据库口令（仅 `.env`）、`MODEL_API_KEY`（仅 `.env`） |
| 运行时可观测数据 | 5xx 错误摘要、请求指标（仅本机诊断端点） |

### 1.2 对手与信任边界

| 对手 | 能力 | 主要威胁 |
| --- | --- | --- |
| 未登录攻击者 | 可访问公开端点 | 未授权读取/写入用户数据、会话伪造 |
| 已登录普通用户 | 持有自己的合法会话 | 跨账号 IDOR（读取/修改/删除他人数据） |
| 恶意网页 | 可诱导浏览器发跨站请求 | CSRF（状态变更） |
| 本机其他进程/用户 | 可访问 localhost | 读取诊断信息、暴力破解登录 |
| 供应链 | 依赖包/镜像被投毒或有已知漏洞 | 已知 CVE 被利用 |

信任边界：

1. 浏览器 ↔ API：Cookie 自动携带，因此状态变更必须 CSRF 校验并绑定会话。
2. API ↔ 数据库：SQLAlchemy 参数化查询，归属条件在服务端强制。
3. 宿主机 ↔ 容器：口令/模型 key 只经 `.env` 注入，不进入镜像层与 Git。
4. 本机 ↔ 生产：生产/共享环境仍为 BLOCK，本报告不覆盖生产部署验证。

明确不在范围：容器逃逸、宿主机内核、XSS（前端输出编码责任）、供应链签名与 SBOM 完整性、DDoS 容量防护。

## 2. 鉴权与越权

### 2.1 判定规则（与 `docs/design/api-skeleton.md` 一致）

- 无有效会话访问用户数据：`401 AUTH_REQUIRED`。
- 已登录但资源属于他人：一律 `404 RESOURCE_NOT_FOUND`，不返回 `403`，避免泄漏资源是否存在。
- 状态变更：`require_user_with_csrf` 先校验会话，再校验 CSRF 双重提交与会话绑定。
- 公开端点：`/health`、`/api/v1/health`、`/api/v1/ready`、`/auth/csrf`、`/auth/register`、`/auth/login`；`/auth/logout` 幂等且只要求 CSRF；诊断端点仅 `APP_ENV=local` 可用。

### 2.2 路由级预期与实际

| 方法 | 路径 | 身份 | 归属校验 | 未认证预期 | 跨账号预期 | 测试覆盖 |
| --- | --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/auth/me` | 必需 | 仅本人 | 401 | 不适用 | `test_authz_matrix.py` |
| GET | `/api/v1/goals` | 必需 | `user_id` 过滤 | 401 | 不适用 | 同上 |
| POST | `/api/v1/goals` | 必需 + CSRF | 归属取自会话 | 401 | 不适用 | 同上 |
| GET | `/api/v1/goals/{goalId}` | 必需 | `public_id + user_id` | 401 | 404 | 同上 |
| PATCH | `/api/v1/goals/{goalId}` | 必需 + CSRF | `public_id + user_id` | 401 | 404 | 同上 |
| GET | `/api/v1/goals/{goalId}/stats` | 必需 | 目标归属后聚合 | 401 | 404 | 同上 |
| GET | `/api/v1/goals/{goalId}/calendar` | 必需 | 目标归属后聚合 | 401 | 404 | 同上 |
| GET | `/api/v1/goals/{goalId}/proposals` | 必需 | `goal_id + user_id` | 401 | 404 | 同上 |
| GET | `/api/v1/goals/{goalId}/audits` | 必需 | `goal_id + user_id` | 401 | 404 | 同上 |
| POST | `/api/v1/goals/{goalId}/planning-attempts` | 必需 + CSRF | 目标归属 | 401 | 404 | 同上 |
| GET | `/api/v1/goals/{goalId}/planning-attempts` | 必需 | 目标归属，按 `clientRequestId` | 401 | 404 | 同上 |
| GET | `/api/v1/goals/{goalId}/planning-attempts/{attemptId}` | 必需 | 目标归属 | 401 | 404 | 同上 |
| POST | `/api/v1/goals/{goalId}/planning-attempts/{attemptId}/cancel` | 必需 + CSRF | 目标归属 | 401 | 404 | 同上 |
| GET | `/api/v1/proposals/{proposalId}` | 必需 | `public_id + user_id`，且目标归属 | 401 | 404 | 同上 |
| PUT | `/api/v1/proposals/{proposalId}` | 必需 + CSRF | 同上 | 401 | 404 | 同上 |
| POST | `/api/v1/proposals/{proposalId}/reject` | 必需 + CSRF | 同上 | 401 | 404 | 同上 |
| POST | `/api/v1/proposals/{proposalId}/confirm` | 必需 + CSRF | 同上，且确认服务校验用户 | 401 | 404 | 同上 |
| GET | `/api/v1/proposals/{proposalId}/confirmation` | 必需 | 同上 | 401 | 404 | 同上 |
| PATCH | `/api/v1/tasks/{taskId}` | 必需 + CSRF | 任务 → 目标 → `user_id` | 401 | 404 | 同上 |
| GET | `/api/v1/tasks/{taskId}/execution-logs` | 必需 | 任务归属 | 401 | 404 | 同上 |
| POST | `/api/v1/tasks/{taskId}/execution-logs` | 必需 + CSRF | 任务归属 | 401 | 404 | 同上 |
| PATCH | `/api/v1/tasks/{taskId}/execution-logs/{logId}` | 必需 + CSRF | `log.user_id + task` 归属 | 401 | 404 | 同上 |
| POST | `/api/v1/auth/logout` | 公开 + CSRF | 幂等，仅撤销当前会话 | 204 | 不适用 | `test_csrf_session.py` |
| GET | `/api/v1/auth/csrf` | 公开 | 无会话时只发令牌 | 204 | 不适用 | `test_cookie_flags.py` |
| POST | `/api/v1/auth/register` | 公开 + CSRF | 唯一邮箱 | 201/409 | 不适用 | 既有测试 |
| POST | `/api/v1/auth/login` | 公开 + CSRF | 轮换并撤销旧会话 | 200/401 | 不适用 | `test_csrf_session.py` |
| GET | `/api/v1/health`、`/api/v1/ready` | 公开 | 无用户数据 | 200/503 | 不适用 | 既有测试 |
| GET | `/api/v1/diagnostics/errors`、`/api/v1/diagnostics/metrics` | 公开但仅 local | 非 local 返回 404 | 404（非 local） | 不适用 | `test_observability.py` |

### 2.3 实测结果

- 未认证访问：22 条用户数据路由全部返回 `401 AUTH_REQUIRED`（22/22）。
- 跨账号访问：19 条带资源 ID 的路由全部返回 `404 RESOURCE_NOT_FOUND`（19/19）。
- 存在性泄漏：对“他人目标/任务”和“完全不存在的 ID”比较响应体（去掉 `requestId`），状态码与错误码完全一致（2/2）。
- 归属校验实现：目标、任务、Proposal、执行日志均以 `user_id` 或“任务→目标”链式归属过滤；列表接口按 `user_id` 过滤。

### 2.4 本次发现与修复

- **F-3（纵深防御，低）**：`load_proposal` 只校验 Proposal 的 `user_id`，随后按 `proposal.goal_id` 取目标而未再次校验目标归属。正常 API 流程无法构造该错配，但数据损坏或未来迁移可能造成跨账号暴露。已改为 `Goal.id + Goal.user_id` 同时过滤，不匹配即 404。修复位于 `backend/app/api/routes/proposals.py`。

## 3. CSRF 与会话

### 3.1 机制

- 双重提交：`XSRF-TOKEN`（HttpOnly=false）Cookie 与 `X-XSRF-TOKEN` 请求头必须一致。
- 会话绑定：存在会话 Cookie 时，令牌还必须与会话行中保存的 SHA-256 哈希一致，防止攻击者自设一对一致的 Cookie/Header。
- 轮换：`GET /auth/csrf` 在无会话时只发令牌；有会话但令牌不匹配时轮换令牌并更新会话哈希；注册/登录成功后签发新令牌。
- 登录：撤销该用户全部未撤销会话，新会话 `rotated_from_id` 指向最近旧会话。
- 退出：撤销当前会话并清除两个 Cookie；无会话时幂等返回 204。
- 过期：12 小时绝对过期，过期会话视为未认证。

### 3.2 实测结果（全部通过）

| 检查项 | 预期 | 实测 |
| --- | --- | --- |
| 缺失 Cookie 或 Header | 403 `CSRF_TOKEN_INVALID` | 通过（既有测试） |
| Cookie/Header 不一致 | 403 | 通过（既有测试） |
| Cookie/Header 一致但未绑定会话 | 403 | 通过（新增） |
| 令牌轮换后旧令牌 | 403 | 通过（新增） |
| 登录后旧会话 Cookie 重放 | 401 | 通过（新增） |
| 登出后旧会话 Cookie 重放 | 401 | 通过（既有测试） |
| 过期会话 | 401 | 通过（新增） |
| 非 ASCII 令牌 | 403，不得 500 | 修复后通过（新增） |
| 未知邮箱登录仍执行 Argon2 校验 | 调用一次校验 | 通过（新增） |
| Cookie 属性（本地） | HttpOnly（仅会话）、SameSite=Lax、Path=/、Max-Age=43200、无 Secure | 通过（新增） |
| Cookie 属性（配置 Secure） | 两个 Cookie 均带 Secure | 通过（新增） |
| 登出清除 Cookie | Max-Age=0 | 通过（新增） |

### 3.3 本次发现与修复

- **F-1（健壮性/可用性，中低）**：`tokens_match` 直接对字符串调用 `hmac.compare_digest`。客户端发送非 ASCII 的 `X-XSRF-TOKEN`（HTTP 头可为 latin-1 字节）时抛 `TypeError`，经全局异常处理变成 `500 INTERNAL_ERROR`，而不是 `403 CSRF_TOKEN_INVALID`。已改为先 `utf-8` 编码再比较，恶意输入回归为普通不匹配。修复位于 `backend/app/core/security.py`。
- **F-2（信息泄漏，中）**：登录时邮箱不存在会跳过 `verify_password`，与“密码错误”存在可测量的时间差，可被用于账号枚举。已新增 `verify_login_password`：未知账号也执行一次 Argon2 校验（固定 dummy 哈希），两条失败路径返回同一 `401 INVALID_CREDENTIALS`。修复位于 `backend/app/core/security.py` 与 `backend/app/api/routes/auth.py`。

## 4. 密钥与配置

| 检查项 | 方法 | 结论 |
| --- | --- | --- |
| `.env` 是否被跟踪 | `git ls-files` | 仅 `.env.example`，通过 |
| `.env` 是否被忽略 | `git check-ignore -v .env` | `.gitignore:11`，通过 |
| 工作树是否有真实密钥 | `git grep`（连接串、`sk-`、私钥模式） | 仅本地默认 `postgres:postgres` 与测试用假值 `s3cret`，无真实密钥 |
| 真实数据库口令是否进入历史/工作树 | `git log -S`、`git grep -F`（只输出计数） | 提交命中 0，工作树命中 0 |
| 模型 key / 私钥 / 云 key 是否进入历史 | `git log -S` | 0 / 0 / 0 |
| 日志与错误响应是否泄漏口令/令牌 | 既有可观测性测试 + 全量复跑 | 连接串、`password=`、不透明令牌被脱敏；通过 |

说明：

- `backend/app/core/config.py` 与 `.github/workflows/ci.yml` 中的 `postgres:postgres` 是本机开发默认值，不是生产口令；生产/共享必须通过 `.env` 注入（仍 BLOCK）。
- 当前运行容器的数据库口令只存在于 `.env`/容器环境变量，未出现在仓库、日志或本报告。
- 未发现明文 `MODEL_API_KEY`；该键在 `.env.example` 中为空占位。

## 5. 依赖与镜像

### 5.1 Python（`pip-audit`，容器内真实执行）

| 范围 | 结果 | 处置 |
| --- | --- | --- |
| 应用依赖（`pip freeze` 去除 `pip/setuptools/wheel`） | `No known vulnerabilities found` | 无需升级 |
| 镜像内工具链（全环境） | `Found 12 known vulnerabilities in 1 package`，全部为 `pip 25.0.1` 的 6 个公告别名重复计数（`PYSEC-2026-1795/1796/2875/2876/196/3721`） | 建议构建时升级 `pip`（属 `backend/Dockerfile` 变更，超出本次允许改动范围，交接后端合并入口处理） |

注：`pip-audit` 为一次性容器内安装的审计工具，未写入镜像、未写入依赖清单，也未在宿主机安装。

### 5.2 Node（`npm audit`，宿主机真实执行，直连 registry）

`frontend/package-lock.json`：

| 包 | 已装版本 | 严重度 | 公告 | 修复 |
| --- | --- | --- | --- | --- |
| `vitest` | 3.2.4 | critical | GHSA-5xrq-8626-4rwp（Vitest UI 任意文件读取/执行） | 需升级到修复版本（≥4.1.11 区间） |
| `tinypool` | 1.1.1 | critical | GHSA-5gmw-xhrv-c9v3、GHSA-85c8-ppgw-ccpr（原型污染导致 RCE） | 2.1.2+ |
| `@vitest/mocker` | 3.2.4 | moderate | GHSA-82fw-gwwq-j7x9、GHSA-qxg6-89mg-rqv8 | 随 vitest 升级 |

结论与处置：

- 三个受影响包均为 **devDependencies（测试工具）**，不进入生产构建产物，也不在 API 运行时加载；风险前提是运行不受信任的测试或在监听状态下暴露 Vitest UI。
- `npm audit fix` 将跨大版本升级 `vitest` 3 → 4，属 `frontend/package.json` 与 `package-lock.json` 变更，超出本次工作树允许改动范围，且需要前端测试全量回归，故本次只记录并交接前端依赖线处理，建议在答辩前完成升级与回归。

### 5.3 镜像

- `backend/Dockerfile` 使用 `python:3.12-slim`（未固定 digest）。已知风险是基础镜像漂移与工具链 CVE；建议后续固定 digest 并定期重建，属发布流程改进项，本次不改。

## 6. 检查项通过 / 失败统计

| 类别 | 检查数 | 通过 | 当前未通过 | 修复前失败 |
| --- | --- | --- | --- | --- |
| 未认证访问（22 条用户数据路由） | 22 | 22 | 0 | 0 |
| 跨账号访问（19 条带 ID 路由） | 19 | 19 | 0 | 0 |
| 存在性不泄漏（响应等价） | 2 | 2 | 0 | 0 |
| CSRF / 会话场景 | 6 | 6 | 0 | 1（非 ASCII 500） |
| Cookie 属性与比较器 | 4 | 4 | 0 | 1（比较器抛错） |
| 密钥与配置 | 6 | 6 | 0 | 0 |
| 应用依赖（Python） | 1 | 1 | 0 | 0 |
| 镜像工具链（pip） | 1 | 0 | 1 | 1 |
| 前端依赖（npm） | 1 | 0 | 1 | 1 |
| **合计** | **62** | **60** | **2** | **4** |

补充：新增 13 条安全测试全部通过；后端全量 123 条测试通过（基线 110 条 + 新增 13 条）。

## 7. 未覆盖项与残余风险

1. **登录暴力破解**：无速率限制、无账号锁定、无验证码。local 环境暴露给本机其他进程时风险可放大；生产应在网关或应用层加入限流（不在本次范围）。
2. **口令策略**：`RegisterRequest.password` 无最小/最大长度约束，接受空串与超长输入。口径未冻结，属产品策略决定，未擅自改动。
3. **请求体大小限制**：未见统一 body size 限制，超大请求可消耗内存/CPU；建议在网关层限制。
4. **诊断端点无认证**：`/api/v1/diagnostics/*` 在 `APP_ENV=local` 时无需登录即可读取 5xx 摘要与指标（已脱敏），非 local 返回 404。属既有决策 D-2026-11-04-13，本次保留并记录。
5. **注册邮箱枚举**：重复邮箱返回 `409 EMAIL_ALREADY_REGISTERED`，会暴露“该邮箱已注册”。登录侧已做统一错误与时序均衡，注册侧未改。
6. **XSS 与 CSRF 的耦合**：CSRF Cookie 必须对 JS 可读；一旦前端出现 XSS，双重提交可被绕过。XSS 防护属前端责任，本次未做浏览器端验证。
7. **传输层**：compose 默认注入 `SESSION_COOKIE_SECURE=true`（安全默认）；本机回环 `http://localhost` / `http://127.0.0.1` 属浏览器安全上下文，`Secure` cookie 仍可正常设置与回传（2026-11-07 实测：登录 200、`/auth/me` 200、cookie 带 `Secure`），因此本地演示无需关闭该开关；公网必须 HTTPS 并保持默认。测试侧已在 `backend/tests/conftest.py` 把 cookie 策略固定为 `session_cookie_secure=False`，使套件对部署环境免疫。应用层未设置 HSTS，CSP 留给前端宿主。
8. **生产/共享环境**：仍为 BLOCK，未做真实生产配置验证；`Secure` 目前在回环 http 与单元测试上有证据，生产 HTTPS 环境仍无实测。
9. **依赖风险**：npm 2 critical + 1 moderate（仅测试工具）与 pip 工具链 12 条（同一包别名重复）仍未关闭，见 §5。
10. **自动化密钥扫描**：2026-11-20 起 CI 增加 `secret-scan` job（`scripts/scan_secrets.py` + `.github/secret-scan-allowlist.txt`）：只扫受跟踪文件、`.env` 入跟踪即失败、命中不回显值；当前工作树 0 findings。该检查是零依赖最低防线，不做历史全量熵扫描，也不替代 gitleaks。
11. **会话固定/并发策略**：已验证登录撤销全部旧会话；未提供“修改密码后撤销会话”功能（当前无修改密码接口）。
12. **错误信息**：对外统一错误信封，未泄漏堆栈；但诊断端点在 local 会返回脱敏后的异常消息，需确保 `APP_ENV` 不被误设为 local。

## 8. 证据索引

| 证据 | 路径 |
| --- | --- |
| 安全测试源码 | `backend/tests/security/test_authz_matrix.py`、`test_csrf_session.py`、`test_cookie_flags.py` |
| 安全测试输出（13 passed） | `docs/testing/evidence/2026-11-04-security/pytest-security.txt` |
| 后端全量输出（123 passed） | `docs/testing/evidence/2026-11-04-security/pytest-full.txt` |
| pip-audit 全环境（JSON） | `docs/testing/evidence/2026-11-04-security/pip-audit-full.json` |
| pip-audit 应用依赖（JSON） | `docs/testing/evidence/2026-11-04-security/pip-audit-app.json` |
| npm audit 原始 JSON | `docs/testing/evidence/2026-11-04-security/npm-audit.json` |
| 密钥扫描记录 | `docs/testing/evidence/2026-11-04-security/secret-scan.txt` |
| CI 明文扫描与 `.env.example` 覆盖记录（2026-11-20） | `docs/testing/evidence/2026-11-20-a5/`（`scan-pass.txt`、`scan-negative.txt`、`env-coverage.txt`） |

复跑命令（容器内，真实数据库）：

```powershell
$dburl = (docker inspect goalroute-backend --format '{{range .Config.Env}}{{println .}}{{end}}' |
  Where-Object { $_ -match '^DATABASE_URL=' } | ForEach-Object { $_.Substring('DATABASE_URL='.Length) })
docker run --rm --network goalroute_default `
  -v "<worktree>\backend:/app" -e DATABASE_URL="$dburl" -e APP_ENV=local -w /app `
  goalroute-backend:latest python -m pytest tests/security -q
```
