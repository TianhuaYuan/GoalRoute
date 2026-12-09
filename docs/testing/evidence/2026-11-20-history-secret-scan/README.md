# 2026-11-20 HEAD 历史明文密钥扫描

> 分支：`dev/backend-plan-20261120`（本分支未 push）
> 范围：`scripts/scan_secrets.py`、`.github/workflows/ci.yml`
> 对应缺口：完成计划「密钥管理」行的历史全量扫描部分。

## 1. 做了什么

原扫描器只扫 `git ls-files` 当前工作树文件，无法发现「曾经提交、后来删除」的明文密钥。本次给同一个零依赖脚本增加 `--history` 模式：

- 通过 `git rev-list --objects HEAD` 枚举 HEAD 可达对象。
- 通过 `git cat-file --batch` 逐 blob 读取内容，按对象类型过滤，跳过二进制与超过 5 MiB 的 blob。
- 复用当前四条规则、同一份 `.github/secret-scan-allowlist.txt`（路径 + 规则 ID + 理由）。
- 命中只输出路径、行号、规则 ID 与 blob 前 12 位，绝不回显命中值。
- 历史中任何路径为 `.env` 的 blob 直接判 FAIL。
- 默认不带参数时行为不变，仍只扫当前受跟踪文件。

CI 的 `secret-scan` job 同步改为：

```yaml
- uses: actions/checkout@v4
  with:
    fetch-depth: 0
...
- name: Scan tracked files for plaintext secrets
  run: python scripts/scan_secrets.py

- name: Scan HEAD history for plaintext secrets
  run: python scripts/scan_secrets.py --history
```

`fetch-depth: 0` 是必须的；浅克隆会把历史扫描退化成只扫一个提交。

## 2. 当前工作树扫描

因为后端是 `git worktree`，其 `.git` 文件指向宿主机的绝对路径，不能直接挂进 Linux 容器使用；验证方式是从主仓库做本地干净克隆，切到本分支提交，再把待测脚本复制进去。这同时验证了「干净 clone + 全历史」场景。

```txt
$ python scripts/scan_secrets.py
[secret-scan] .env is not tracked: ok
[secret-scan] mode=tracked files: 1502
[secret-scan] rules: 4; allowlisted matches: 66; findings: 0
[secret-scan] PASS
```

## 3. HEAD 历史扫描

```txt
$ python scripts/scan_secrets.py --history
[secret-scan] .env is not tracked: ok
[secret-scan] mode=history blobs scanned: 2391
[secret-scan] rules: 4; allowlisted matches: 123; findings: 0
[secret-scan] PASS
```

`2391` 是 HEAD 可达、非二进制且不超过大小上限的文本 blob 数；`123` 是同一份白名单在历史版本中命中的次数。无 `.env` blob，无未放行命中。

## 4. 负例验证

构造一个临时仓库：先提交含假 token 的文件，再在下一个提交删除该行，使当前工作树干净而历史仍含密钥。

```txt
$ python scripts/scan_secrets.py
[secret-scan] mode=tracked files: 1
[secret-scan] rules: 4; allowlisted matches: 0; findings: 0
[secret-scan] PASS
current_exit=0

$ python scripts/scan_secrets.py --history
[secret-scan] mode=history blobs scanned: 2
[secret-scan] rules: 4; allowlisted matches: 0; findings: 1
[secret-scan] finding s.txt:1 rule=R3_SECRET_ASSIGNMENT blob=3514f36c88c6 (value withheld)
[secret-scan] FAIL
history_exit=1
```

结论：历史模式确实能发现当前文件中已不存在的密钥；当前模式仍保持原语义；假 token 值未回显。

## 5. 静态检查

```txt
$ ruff check scripts/scan_secrets.py
All checks passed!
```

## 6. 关于「gitleaks 级别」的边界

曾尝试增加通用 Shannon 熵规则（32 字符以上、熵 ≥ 4.2 的引号字符串），当前工作树即产生 `841` 条命中，绝大多数是证据 JSON 里的 UUID / 哈希 / 测试夹具，而不是密钥。该规则已撤回，避免用大量噪声淹没真实告警。

因此本轮关闭的是「HEAD 全历史、零依赖、按既有四条规则扫描」这一部分；**不等于** gitleaks 级规则库、熵评分或提供商专用检测器已落地。完成计划中「gitleaks 级别」的措辞仍需按这个边界理解。

## 7. 未关闭项

- CI 新加的历史扫描 job 尚未在 GitHub 实跑，需后续 push/PR 核验。
- 只扫 HEAD 可达历史，不扫远端陈旧分支或孤立对象。
- 白名单仍是精确 `路径|规则 ID|理由`，不做整目录放行；新误报需逐条补理由。
