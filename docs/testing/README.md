# 测试与质量验证索引

> 实时测试数量与迁移头请运行 `python3 scripts/repo_facts.py`；历史阶段快照见 [`../archive/README.md`](../archive/README.md)。
> 当前环境闸门与阻塞边界见 [`../PROJECT_STATUS.md`](../PROJECT_STATUS.md)。

## 策略、标准与专项报告

| 文件 | 用途 |
| --- | --- |
| [`STRATEGY.md`](STRATEGY.md) | 测试策略、分层结构、四大不变量与验证口径 |
| [`ACCEPTANCE_CHECKLIST.md`](ACCEPTANCE_CHECKLIST.md) | 验收检查清单（未确认不改数、归属隔离、写入与审计同事务等） |
| [`acceptance-criteria.md`](acceptance-criteria.md) | 可观测验收准则明细（由 `backend/tests/api/test_requirement_gaps.py` 对应锁定） |
| [`security-report.md`](security-report.md) | 安全基线审查与负向测试报告（CSRF、会话、跨账号隔离等） |
| [`coverage-baseline.md`](coverage-baseline.md) | 后端覆盖率复测基线记录 |
| [`migration-reversibility.md`](migration-reversibility.md) | Alembic 迁移可逆性（upgrade / downgrade）复查记录 |
| [`planner-eval-2026-11-04.md`](planner-eval-2026-11-04.md) | 规划器评测脚本基线报告 |
| [`perf/2026-11-defense-baseline.md`](perf/2026-11-defense-baseline.md) | 1k 规模性能与容量基线报告（原始数据位于 `perf/raw/`） |
| [`cases/R-core.md`](cases/R-core.md) | R1–R12 核心业务测试用例明细 |
| [`cases/prototype-11-13.md`](cases/prototype-11-13.md) | 2026-11-13 原型阶段历史走查脚本 |

## 受论文/答辩保护的证据目录（`PROTECTED_MANIFEST.txt` 锁定）

| 路径 | 内容 |
| --- | --- |
| [`evidence/2026-11-03-gates/README.md`](evidence/2026-11-03-gates/README.md) | 本机开发核心闸门与恢复演练证据 |
| [`evidence/2026-11-08/redesign/acceptance/`](evidence/2026-11-08/redesign/acceptance/) | 前端重设计验收证据 |
| [`evidence/2026-11-13/`](evidence/2026-11-13/) | 真实模型 Provider 评测、已完成任务守卫与确认链路证据 |
| [`evidence/2026-11-14/a11y/`](evidence/2026-11-14/a11y/) | 无障碍（axe-core / 键盘路径）验收证据 |
| [`evidence/2026-11-14/round5-dark/`](evidence/2026-11-14/round5-dark/) | 深色主题实机截图证据 |
| [`evidence/2026-11-15/pr-d1/focus-probe.json`](evidence/2026-11-15/pr-d1/focus-probe.json) | 焦点环交互态探针数据 |

> 其余 2026-11 过程性中间快照（含 `2026-11-20-*` 专项输出及早期过程截图）已完整封存于 Git 标签 `archive/pre-harness-2026-12`，详见 [`../archive/README.md`](../archive/README.md)。
