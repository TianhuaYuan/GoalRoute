# 本机 Docker 发布与回滚

> 适用范围：**仅本机开发**（Docker Compose + `goalroute-db` 容器 + 本地数据卷）。
> 不承诺生产：没有 TLS、没有多副本、没有零停机、没有备份异地存放，也没有监控告警。
> 依据：`docs/ai/DECISIONS.md` 的 `D-2026-11-03-10`、`D-2026-11-03-12`（本机开发统一走 Docker）与本轮 `D-2026-11-04-22`。
> 生产/共享环境仍为 BLOCK；本文任何命令都不构成生产发布方案。

## 1. 边界与数据安全

- 发布对象只有 `backend` 容器；数据库是命名卷 `goalroute_postgres_data`，`docker compose down` 不会删数据。
- **禁止** `docker compose down -v`、`docker volume rm`、`DROP DATABASE goalroute_dev`、`git push --force`、改写历史。
- 备份文件含真实业务数据（本机测试用户），只落在 `.gitignore` 覆盖的 `backups/`，不提交、不贴进 PR。
- 恢复脚本只写**新建的临时库**，不会覆盖 `goalroute_dev`；验证完默认删除临时库。

## 2. 发布前检查

逐项通过再发布；任一项失败就停下，不带着失败继续。

| 检查 | 命令 | 通过标准 |
| --- | --- | --- |
| 工作区干净 | `git status --short` | 无输出（或只有明确知道来源的临时文件） |
| 当前提交 | `git log --oneline -1` | 与要发布的提交一致 |
| 迁移状态 | `docker compose exec -T backend alembic current` | `0009_model_settings_audit (head)` |
| 后端测试 | `docker compose exec -T backend python -m pytest -q` | `224 passed`（2026-11-16 实测，28 个测试文件；以本轮实际输出为准） |
| 前端构建 | `docker compose --profile frontend run --rm frontend npm run build` | 构建成功（退出码 0） |
| 数据库健康 | `docker inspect --format '{{.State.Health.Status}}' goalroute-db` | `healthy` |
| 发布前备份 | `scripts/backup.ps1` | 退出码 0，打印 `file=` / `bytes=` / `sha256=` |

## 3. 备份

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/backup.ps1
# 指定目录（仍然拒绝覆盖同名文件）：
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/backup.ps1 -OutputDir D:\goalroute-backups
# 仅保留最新 7 份同名前缀 dump（默认 -Retain 0 表示永不删除）：
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/backup.ps1 -Retain 7
```

脚本行为：

1. 检查 Docker daemon、容器 `running=true`、health=`healthy`；
2. 目标文件已存在 → 立即失败，不覆盖；
3. 容器内 `pg_dump -Fc` 写 `/tmp`，用 `pg_restore --list` 验证归档可读；
4. `docker cp` 回宿主机，比对字节数，输出 SHA-256；
5. 仅当 `-Retain > 0` 时，按修改时间保留最新 N 份 `<database>-*.dump`，只删除同目录同前缀旧 dump，不碰其它文件；删除发生在备份校验成功之后，逐份打印 `retention deleted=`；
6. 任一环节失败 → 退出码 1，不留下“看起来成功”的半成品。

实测输出（2026-11-04，本机）：

```text
[5/5] backup ok
file=C:\Users\Tianhua\Documents\Trae-CN\temp_20261103_01\GoalRoute\backups\goalroute_dev-20261104-031919.dump
bytes=67691
archiveEntries=124
sha256=5bbfd656a08a91cbc2eb0ade735d20775c66ddb3e5870f437b6fbbf8f08b661c
```

## 4. 发布步骤

```powershell
# 1) 构建镜像（代码已提交在工作区）
docker compose build backend

# 1a) 交付形态 runtime 镜像按 HEAD 打标（只构建，不部署、不推仓库）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-runtime.ps1

# 2) 重建并启动 backend（容器内 uvicorn 不热重载，改代码后必须重建/重启）
docker compose up -d backend

# 3) 健康检查
Invoke-WebRequest http://127.0.0.1:8000/health -UseBasicParsing        # {"status":"ok"}
Invoke-WebRequest http://127.0.0.1:8000/api/v1/ready -UseBasicParsing  # {"status":"ok"}，查真实库

# 4) 指标端点（仅 APP_ENV=local 可见）
Invoke-RestMethod http://127.0.0.1:8000/api/v1/diagnostics/metrics
```

`docker compose build backend` 走默认 `dev` target；`scripts/build-runtime.ps1` 走 `--target runtime`，把当前 HEAD 的完整 SHA 与 7 位短 SHA 作为标签并做导入冒烟。两者都只构建，不部署、不推仓库；证据见 [`2026-11-20-image-tag`](../testing/evidence/2026-11-20-image-tag/README.md)。

发布后至少观察：`/health`、`/api/v1/ready` 返回 `ok`，`docker compose logs --tail 50 backend` 无未捕获异常，`diagnostics/metrics` 里 5xx 计数未增长。

## 5. 回滚步骤

按“先代码、再数据库、最后数据”的顺序，任何一步失败就停手并保留现场。

### 5.1 代码回滚

```powershell
git log --oneline -5                  # 找到上一个已验证的提交
git checkout <previous-commit>        # 分离头指针，不改写历史、不强推
docker compose build backend
docker compose up -d backend
```

验证同 §4。回滚完成后 `git checkout main` 回到主线；如果这是临时排障，把原因写进 PR/台账。

### 5.2 迁移回滚（仅本机开发库）

回滚代码后若旧代码无法读新表结构，先备份，再在**本机开发库**降级：

```powershell
powershell -File scripts/backup.ps1
docker compose run --rm backend alembic downgrade -1
docker compose exec -T backend alembic current
```

- `downgrade` 只在本机开发库执行；生产/共享不允许。
- 降级会丢列/丢表数据，所以必须先有 §3 的备份。
- `0008_model_settings` / `0009_model_settings_audit` 是增量表，`downgrade` 会直接删掉 `model_settings`（含 Fernet 加密的模型密钥密文）与审计表；再次 `upgrade` 后该行是空的，需要在 `/settings/model` 重新填一次密钥，`.env` 中的 `MODEL_SETTINGS_ENCRYPTION_KEY` 与 `DATABASE_URL` 不受影响。
- 恢复库同理：密文用 `MODEL_SETTINGS_ENCRYPTION_KEY` 解密，未设置时由 `DATABASE_URL + APP_ENV` 派生；因此把 dump 恢复到另一个库，或换了密钥之后，已有密文解不开——状态页会标 `undecryptable` 并回落确定性 planner，重新填一次密钥即可，不必改表结构。
- 不做 `downgrade base`，除非明确要清空本机库并且已确认备份可恢复。

### 5.3 数据恢复到临时库核对

不要在 `goalroute_dev` 上直接 `pg_restore`：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/restore.ps1 `
  -BackupFile backups\goalroute_dev-20261104-031919.dump
```

默认流程：新建 `goalroute_restore_<时间戳>` → `pg_restore --exit-on-error` → 检查 `public` 表数 ≥ 10 且 `alembic_version` 存在 → 输出 `tables` / `alembicVersion` → 删除临时库。
需要人工查看时加 `-KeepDatabase`，核对完后手工 `docker exec goalroute-db dropdb -U postgres <库名>`。

实测输出（同一个 dump）：

```text
[6/6] restore ok
sourceBytes=67691
archiveEntries=124
restoredInto=goalroute_restore_20261104032109
tables=11
alembicVersion=0004_execution_log_idempotency
scratchDatabaseDropped=True
liveDatabaseTouched=false
```

确认数据无误、确实需要回退开发库时，才由人工决定是否把开发库指向恢复库；脚本不提供覆盖开发库的开关。

## 6. 脚本契约

| 项 | backup.ps1 | restore.ps1 |
| --- | --- | --- |
| 必填参数 | 无 | `-BackupFile <路径>` |
| 可选参数 | `-OutputDir`、`-Container`、`-Database` | `-TargetDatabase`、`-KeepDatabase`、`-ExpectedMinTables` |
| 退出码 0 | 备份成功并校验 | 恢复成功且校验通过 |
| 退出码 1 | daemon/容器/健康/归档/复制任一失败 | 文件缺失、格式不可读、目标库已存在、目标是开发库、`pg_restore` 出错、表数不足、`alembic_version` 缺失 |
| 失败后 | 不覆盖已有备份文件 | `pg_restore` 或校验失败时**保留**临时库供排查；其余情况不留库 |

实测的拒绝路径（2026-11-04）：

```text
[FAIL] Refusing to restore into the live database 'goalroute_dev'.   → 退出码 1
[FAIL] Backup file not found: ...\missing.dump                        → 退出码 1
[FAIL] Database 'goalroute_restore_probe' already exists; refusing to overwrite it. → 退出码 1
```

## 7. 未覆盖与不承诺

- 未做人工 GUI 发布演练；以上命令均为本机实际执行。
- 未验证跨机器恢复（dump 只在同一 PostgreSQL 16 容器内恢复过）。
- 未做增量/定时备份、异地存放、保留策略；`backups/` 需要人工清理。
- 不承诺生产可用性、RPO/RTO、零停机或灰度发布。
