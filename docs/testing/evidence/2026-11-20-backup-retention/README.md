# 2026-11-20 本机备份保留策略

> 分支：`dev/backend-plan-20261120`
> 范围：`scripts/backup.ps1`
> 边界：本机开发备份策略；不提供定时、异地、生产 RPO/RTO。

## 1. 新增行为

`scripts/backup.ps1` 新增可选参数 `-Retain`：

- 默认 `0`：不删除任何文件，保持原行为。
- `> 0`：在本份备份 `pg_dump → pg_restore --list → docker cp → 字节/SHA 校验` 全部成功之后，按修改时间保留最新 N 份 `<database>-*.dump`。
- 只处理 `-OutputDir` 内、与当前 `$Database` 同名前缀的 `.dump` 文件；其它文件一律不动。
- 永远不删除刚生成的备份；逐份打印 `retention deleted=<name>`，最后打印 `retention keep=N matching=M deleted=K`。
- 负数或非法值在连 Docker 之前直接失败。

脚本步骤标签从 `[n/5]` 改为 `[n/6]`：第 5 步是 retention，第 6 步才是 `backup ok`，避免删除失败时出现“已成功”的误导。

## 2. 隔离验证

验证目录是后端工作树下的 `.tmp-backup-retention/`，与真实 `backups/` 完全隔离。先放 3 个旧前缀 dump 和 1 个无关文件，再跑真实备份并要求保留 2 份：

```powershell
& scripts\backup.ps1 -OutputDir .tmp-backup-retention -Retain 2
```

输出节选：

```txt
[1/6] pg_dump -Fc goalroute_dev
[2/6] pg_restore --list (archive readable)
[3/6] docker cp to host
Successfully copied 272kB (transferred 274kB) to ...\goalroute_dev-20261120-161428.dump
[4/6] verify local file
[5/6] retention
retention deleted=goalroute_dev-20261102 -dummy.dump
retention deleted=goalroute_dev-20261101 -dummy.dump
retention keep=2 matching=4 deleted=2
[6/6] backup ok
file=...\goalroute_dev-20261120-161428.dump
bytes=272263
archiveEntries=174
sha256=87d3a00cdd1d40d6fed8a734f1d5fdc2e676f9048513f3d6eac8657914d66646
```

剩余文件：

```txt
goalroute_dev-20261103 -dummy.dump
goalroute_dev-20261120-161428.dump
unrelated.txt
```

结论：最新旧 dump + 本次新备份被保留，两个更旧的匹配 dump 被删除，无关文件未动。

非法值负例：

```txt
$ powershell -File scripts/backup.ps1 -Retain -1
[FAIL] Retain must be 0 or a positive integer.
exit=1
```

验证目录已整体删除，实测 `Test-Path` 返回 `False`；真实 `backups/` 与运行栈未被触碰。

## 3. 文档同步

- `docs/dev/release-and-rollback.md`：用法、脚本行为与步骤数同步。
- `docs/design/production-readiness.md`：增量注记补充本机 retention 已落地，同时说明定时/异地仍缺。
- `docs/ai/GRADUATION_COMPLETION_PLAN.md`：备份与恢复行补充 `-Retain N`。

## 4. 未关闭项

- 没有 cron / systemd timer / 任务计划程序，不会自动执行。
- 没有异地副本、保留分级、加密备份或生产恢复演练。
- 生产目标环境仍须用户给定；生产/共享环境仍 BLOCK。
