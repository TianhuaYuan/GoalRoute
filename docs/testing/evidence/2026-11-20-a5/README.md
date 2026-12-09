# 2026-11-20 A5 `.env.example` 与明文扫描证据（GR-T-162）

## 1. 改动范围

- `.env.example` 补齐 `SESSION_COOKIE_SECURE`、`PLANNING_DEADLINE_SECONDS`、`ATTEMPT_LEASE_SECONDS`、`CONFIRMATION_LEASE_SECONDS`、`DUE_SOON_DAYS`、`EXECUTION_LOG_EDIT_WINDOW_HOURS` 六个应用键，并补 `REDIS_URL` / `VITE_*` / `GOALROUTE_BASE_URL` 可选键。
- `docker-compose.yml` 透传四个此前只在代码默认值生效的时序键：`ATTEMPT_LEASE_SECONDS`、`CONFIRMATION_LEASE_SECONDS`、`DUE_SOON_DAYS`、`EXECUTION_LOG_EDIT_WINDOW_HOURS`；默认值与 `Settings` 一致，未设置时行为不变。
- 修正三处口径：`SESSION_COOKIE_SECURE=true`、`CORS_ORIGINS` 与 compose 默认三 origin 对齐、`DATABASE_URL` 注释明确与 `POSTGRES_PASSWORD` 联动。
- `scripts/dev-up.ps1` 占位符黑名单扩充，拒绝 `CHANGE_ME`、`CHANGE_ME_LOCAL_ONLY`、`REPLACE_ME_LOCALLY`、`__RPC_SECRET__` 等被当作真实口令。
- 新增零依赖扫描器 `scripts/scan_secrets.py`、按「路径 + 规则 ID + 理由」的 `.github/secret-scan-allowlist.txt`，以及 CI `secret-scan` job。

## 2. 扫描器约束

1. 只扫 `git ls-files` 列出的受跟踪文件；真实本机 `.env` 未跟踪，天然不会被读取。
2. 若 `.env` 被跟踪，直接失败。
3. 四条规则：私钥头、供应商 token、带引号的高长度密钥赋值、内联 DSN 口令。
4. 命中只打印 `路径:行号 规则ID`，**不打印命中值**。
5. 白名单按精确路径 + 规则 ID 生效，覆盖的是已知占位符、CI 一次性凭证、测试夹具、演示账号和浏览器脚本样例；不含 `.env`，不做整目录放行。

这不是历史全量熵扫描，也不替代 gitleaks；它是零依赖、可复跑的最低防线。

## 3. 实测结果

```bash
cd <repo>
python scripts/scan_secrets.py
```

实际输出：

```txt
[secret-scan] .env is not tracked: ok
[secret-scan] tracked files: 1471
[secret-scan] rules: 4; allowlisted matches: 66; findings: 0
[secret-scan] PASS
```

负例验证：临时加入一个受跟踪文件，写入假 AWS 形 token 后扫描器返回 `findings: 1`、`rule=R2_PROVIDER_TOKEN`、`FAIL`、`EXIT=1`，输出中没有 token 值；测试文件和索引项随后删除。

`.env.example` 覆盖检查：

```txt
app fields: 21 missing: []
compose vars: 24 missing: []
env keys: 29
```

原始输出：

- [`scan-pass.txt`](scan-pass.txt)
- [`scan-negative.txt`](scan-negative.txt)
- [`env-coverage.txt`](env-coverage.txt)

## 4. 残风险与边界

- 未发现已提交的真实供应商 token 或私钥；风险集中在固定演示口令和占位符被误用，已通过启动前检查与白名单理由标注控制。
- `docs/security/security-report.md` §7 其他项（限流、口令策略、请求体大小、注册枚举、XSS、生产 HTTPS）不因本轮改动关闭。
- 前端 `DetailSpine.tsx` 仍硬编码 `DUE_SOON_DAYS = 3`，与后端可配值存在漂移风险；该处属前端源码，本分支不动，记录为后续项。
- 生产/共享环境仍 BLOCK；演示数据开关仍默认 `false`。
