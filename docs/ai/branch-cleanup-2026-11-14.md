# 远端已合并分支清理清单（2026-11-14）

> 目的：清理 `origin` 上已经通过 PR 合并、且分支 tip 与合并时 PR head 一致的分支。
> 依据：`gh pr list --state merged --limit 500 --json number,headRefName,headRefOid,mergeCommit` + `git for-each-ref refs/remotes/origin`（`git fetch --prune` 后）。

## 规则

- 只删「对应 PR 状态为 MERGED 且分支 tip == 该 PR 的 `headRefOid`」的分支。
- 保留：`main`（默认分支）；分支比已合并 PR 头更新（合并后又推了提交）；没有对应已合并 PR 的分支；仍有 open PR 的分支。
- 不删 tag、不 force push、不动 `goalroute_garage_data` 与 postgres/redis 数据卷、不碰 `D:\Project` 的 git 状态。

## 汇总

- 远端分支总数（`refs/remotes/origin/*`，不含 HEAD）：**87**
- 本次删除：**84**
- 保留：**3**（有独有提交 2 / 无对应已合并 PR 0 / 保护分支 1）

## 删除清单

| # | 分支 | SHA | PR |
| --- | --- | --- | --- |
| 1 | `chore/acceptance-rehearsal` | `8a29df015` | #169 |
| 2 | `chore/backend-quality-gate` | `0abb5c725` | #77 |
| 3 | `chore/dashboard-a11` | `b5a121e82` | #170 |
| 4 | `cursor/a12-a13-narrative-d4aa` | `be0a0f856` | #175 |
| 5 | `cursor/backfill-gr-t-095-8535` | `1a552088c` | #174 |
| 6 | `cursor/docs-frontend-stack-wording-d0ae` | `3f678c43b` | #177 |
| 7 | `cursor/docs-sync-tip-8e711a6-ebac` | `b093b83d8` | #176 |
| 8 | `cursor/hard-boundaries-due-soon-stable-1e20` | `21688d9b2` | #126 |
| 9 | `data/model-docs-and-missing-entities` | `6f3a84baa` | #110 |
| 10 | `docs/align-2026-11-14-c3668d0-final` | `51541f35a` | #182 |
| 11 | `docs/architecture-defense` | `9c1bed154` | #98 |
| 12 | `docs/backfill-numbers-20261104` | `831e2abf0` | #85 |
| 13 | `docs/demo-data-credentials` | `95603f6ad` | #149 |
| 14 | `docs/demo-gap-fix-20261107` | `ea3d0a553` | #131 |
| 15 | `docs/editorial-consistency` | `c58ae5b86` | #104 |
| 16 | `docs/evidence-2026-11-14` | `af6b04243` | #183 |
| 17 | `docs/faq-demo-questions` | `2cc7af678` | #144 |
| 18 | `docs/final-2026-11-14` | `7f6da0adf` | #184 |
| 19 | `docs/frontend-visual-motion-refs` | `0e6767b5c` | #143 |
| 20 | `docs/frozen-numbers-refresh` | `33907637b` | #160 |
| 21 | `docs/live-demo-script` | `8effbe356` | #148 |
| 22 | `docs/merge-entry-closure` | `9295725d7` | #116 |
| 23 | `docs/org-multi-agent-governance` | `fd05de6d7` | #108 |
| 24 | `docs/oss-research-2026-11` | `22c17b8c3` | #100 |
| 25 | `docs/product-acceptance` | `cd3c2673c` | #93 |
| 26 | `docs/product-demo-script` | `33bd1db89` | #95 |
| 27 | `docs/product-faq` | `d077595a1` | #97 |
| 28 | `docs/quality-evidence-round2` | `30c85203d` | #79 |
| 29 | `docs/runtime-and-contract-fixes` | `1c059b9d0` | #135 |
| 30 | `docs/security-cookie-evidence` | `f3ed6256a` | #142 |
| 31 | `docs/status-snapshot-20261107` | `5883e632e` | #129 |
| 32 | `docs/test-count-correction` | `93ee91e03` | #80 |
| 33 | `docs/thesis-content-update` | `fff0bb34b` | #132 |
| 34 | `docs/thesis-deliverable` | `1df401589` | #94 |
| 35 | `docs/thesis-md-sync` | `06ecfebe7` | #134 |
| 36 | `docs/ui-visual-system-r1` | `fd88b5750` | #106 |
| 37 | `docs/user-requirements-register` | `aec638775` | #87 |
| 38 | `feat/backend-agent-sessions` | `3ea5239c6` | #127 |
| 39 | `feat/backend-infra-simplify` | `b7c45b503` | #122 |
| 40 | `feat/backend-oss-audit` | `ac6059d7b` | #91 |
| 41 | `feat/backend-r5-planning-trace` | `948023c96` | #105 |
| 42 | `feat/backend-stats-regression` | `871b3e23e` | #120 |
| 43 | `feat/backend-status-refresh` | `1bb06dfb2` | #125 |
| 44 | `feat/frontend-api-default` | `4397c64fc` | #139 |
| 45 | `feat/frontend-audit-fixes` | `60383dc1b` | #150 |
| 46 | `feat/frontend-board` | `0d0d2fba1` | #99 |
| 47 | `feat/frontend-board-v2` | `47eb52df6` | #130 |
| 48 | `feat/frontend-components` | `daf668a04` | #147 |
| 49 | `feat/frontend-dashboard-stats` | `f02a4cad3` | #92 |
| 50 | `feat/frontend-delayed-skeleton` | `f20839979` | #140 |
| 51 | `feat/frontend-demo-fill` | `29979e874` | #133 |
| 52 | `feat/frontend-design-tokens` | `934d69d45` | #146 |
| 53 | `feat/frontend-diff-compare` | `4d8a3d222` | #124 |
| 54 | `feat/frontend-execution` | `e40162a09` | #118 |
| 55 | `feat/frontend-goal-detail` | `9996f399d` | #117 |
| 56 | `feat/frontend-load-retry` | `5ca3431ad` | #138 |
| 57 | `feat/frontend-page-tests` | `d6f1ca860` | #84 |
| 58 | `feat/frontend-planning` | `c266e321d` | #121 |
| 59 | `feat/frontend-theme` | `6aac3cee3` | #107 |
| 60 | `feat/frontend-time-spine` | `9a1efe152` | #123 |
| 61 | `feat/frontend-ui-decard` | `c15679f72` | #114 |
| 62 | `feat/maintenance-collapse` | `1b1c06a50` | #156 |
| 63 | `feat/provider-status-diagnostics` | `965fd641f` | #137 |
| 64 | `feat/r11-audit-view` | `76155d38c` | #83 |
| 65 | `feat/r2-goal-edit` | `87cbfa6ff` | #81 |
| 66 | `feat/r9-task-reminders` | `5306b5f00` | #82 |
| 67 | `feat/redesign-dashboard` | `9786fcd52` | #153 |
| 68 | `feat/redesign-foundation` | `38d6bedfa` | #152 |
| 69 | `feat/redesign-shell` | `56d7a2c03` | #154 |
| 70 | `feat/task-field-edits` | `5a543ba77` | #86 |
| 71 | `fix/compose-demo-toggle` | `642fa350a` | #145 |
| 72 | `fix/frontend-execution-time` | `2510a357d` | #128 |
| 73 | `fix/slides-page-numbers` | `4cbf376fc` | #136 |
| 74 | `fix/test-cookie-policy` | `32b7300d3` | #141 |
| 75 | `infra/stack-backup` | `5cfd20480` | #113 |
| 76 | `infra/stack-edge-security` | `42d5b0050` | #111 |
| 77 | `infra/stack-observability` | `704fa5d5a` | #109 |
| 78 | `infra/stack-ops` | `e8940786a` | #115 |
| 79 | `infra/stack-single-host` | `50715fe39` | #103 |
| 80 | `perf/baseline-scale-and-capacity` | `cfdee78dc` | #112 |
| 81 | `redesign/typography-ia` | `55bf46036` | #165 |
| 82 | `security/hardening-audit` | `0ed8b6e69` | #102 |
| 83 | `test/frontend-vitest` | `bde03386b` | #76 |
| 84 | `test/quality-requirement-gaps` | `84281df9f` | #119 |

## 保留清单

| 分支 | SHA | PR | 保留原因 |
| --- | --- | --- | --- |
| `main` | `95270fa7e` | - | 默认分支，永不删除 |
| `docs/ui-visual-system` | `99fd8475d` | #101 | 分支比已合并 PR 头更新（PR head b1c31930d） |
| `test/quality-defense-suite` | `8127893d9` | #89 | 分支比已合并 PR 头更新（PR head 7980527ce） |

## 执行

删除命令（逐条、不带 `--force`）：

```powershell
# 例：git push origin --delete <branch>
```

