# 2026-11-20 U-13 参数证据补全（GR-T-160）

## 1. 范围

本次只补 U-13 定稿参数中「已实现但缺独立断言」的两项，不修改产品行为、不新增公共错误码、不引入依赖：

1. 会话清理：单实例进程内每小时执行一次 `DELETE FROM auth_sessions WHERE expires_at < now()`。
2. Argon2id 参数：`time_cost=3`、`memory_cost=64 MiB`、`parallelism=4`、`hash_len=32`、`salt_len=16`。

Cookie 12 小时绝对过期、HttpOnly/SameSite/Path、生产 Secure、CSRF 双提交与会话绑定、登录轮换与退出撤销，已有 `tests/security/test_cookie_flags.py` 与 `tests/security/test_csrf_session.py` 覆盖，本轮只引用，不重复造测试。

`docs/security/security-report.md` §7 的限流、登录锁定、口令长度策略、请求体大小、注册邮箱枚举、XSS 浏览器验证、生产 HTTPS 均**不属于 U-13 定稿参数**；其中多数当前无实现或未验证，本轮不把它们写成通过。

## 2. 参数与证据映射

| U-13 定稿项 | 实现位置 | 既有/新增证据 |
| --- | --- | --- |
| 12 小时绝对过期、Cookie 属性 | `app/core/security.py:_max_age`、`set_session_cookie`、`set_csrf_cookie`；`app/core/config.py:session_ttl_hours` | `tests/security/test_cookie_flags.py`（本地 max-age=43200、SameSite=Lax、Path=/、session HttpOnly；生产 Secure；登出清 Cookie） |
| CSRF 双提交、仅写方法校验、与会话绑定 | `app/api/deps.py:require_csrf`、`SAFE_METHODS` | `tests/security/test_csrf_session.py`、`tests/api/test_auth_goals.py` |
| 登录轮换、退出撤销 | `app/api/routes/auth.py:_start_session`、`login`、`logout` | `test_csrf_session.py::test_login_rotates_and_revokes_the_previous_session`、`test_auth_goals.py` |
| 每小时清理过期 Session | `app/main.py:_purge_expired_sessions` | **新增** `tests/security/test_u13_parameters.py::test_expired_session_cleanup_runs_hourly_and_deletes_expired_rows` |
| Argon2id 定稿参数 | `app/core/security.py:_PASSWORD_HASHER` | **新增** `tests/security/test_u13_parameters.py::test_argon2_parameters_match_u13_finalization` |

新增清理测试用 monkeypatch 把无限循环替换成「一次完整清理 + 第二次睡眠时取消」，断言首次睡眠确为 3600 秒、SQL 文本准确且提交一次；不等待真实一小时，也不依赖数据库时间。

新增 Argon2 测试直接解析 `hash_password()` 的编码串，断言 `m=65536,t=3,p=4`、盐 16 字节、摘要 32 字节，并验证正确口令可验、错误口令被拒。

## 3. 实测命令与结果

实验环境：独立容器 `goalroute-u13-lab`，scratch 库 `goalroute_u13test`，挂载本分支 `backend/` 到 `/app`；未使用 `goalroute_dev` 业务库，未影响运行栈。

```bash
docker exec goalroute-u13-lab sh -c 'cd /app && python -m pytest -q tests/security/test_u13_parameters.py'
# 2 passed, 1 warning in 0.43s

docker exec goalroute-u13-lab sh -c 'cd /app && python -m pytest -q tests/security'
# 15 passed, 1 warning in 2.81s

docker exec goalroute-u13-lab sh -c 'cd /app && ruff check app tests && mypy app'
# All checks passed!
# Success: no issues found in 51 source files

docker exec goalroute-u13-lab sh -c 'cd /app && python -m pytest -q tests'
# 228 passed, 1 warning in 58.72s
```

原始输出：

- [`pytest-u13-params.txt`](pytest-u13-params.txt)
- [`pytest-security.txt`](pytest-security.txt)
- [`static-checks.txt`](static-checks.txt)
- [`pytest-full.txt`](pytest-full.txt)

## 4. 口径与边界

- 228 passed 是本分支当前实测值（上一轮 A2 为 226，本轮新增 2 条 U-13 测试）；**不是**冻结口径，论文/交接材料不据此移动。
- U-13 本身可标记为「参数证据已补齐」；这不等于 `docs/security/security-report.md` §7 的残余风险已关闭。
- 生产与共享环境仍 BLOCK。实验容器与 scratch 库在收尾时清理。
