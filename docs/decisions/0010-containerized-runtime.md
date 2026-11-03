# ADR-0010：开发与测试统一容器化（Docker Compose + PostgreSQL 16）

- 状态：Accepted（实现已落地）
- 日期：2026-11-04
- 决策者：架构师（承接 `D-2026-11-03-10`）

## 背景

早期方案使用宿主机 Python/Node 与 MySQL。多人/多 agent 并行时，宿主机版本、数据库版本、依赖安装状态不一致，导致"本机能跑、别人不能跑"；MySQL 也不符合最终交付目标。需要一次性的、可复现的运行时基线。

## 选项

1. **宿主机直装 + requirements**：最快，但环境污染、版本漂移、并行冲突。
2. **Docker Compose 固定 PostgreSQL + 容器内跑测试/迁移**：可复现，接近生产，代价是镜像构建与容器内工具链。
3. **Kubernetes/多环境编排**：超出单机范围，维护成本高。
4. **仅用 SQLite 内存库测试**：快，但无法验证 PostgreSQL 专有行为（advisory lock、`FOR UPDATE`、唯一约束并发）。

## 决定

采用 **选项 2**：

- 统一使用 `docker-compose.yml`：`postgres:16` + 后端镜像（`backend/Dockerfile`）；数据库数据落命名卷；端口仅本机映射。
- 所有后端测试、迁移、质量检查（ruff/类型检查）在容器内执行；宿主只负责 Docker 与 Git。
- 配置经 `.env` / Compose 环境变量注入；口令与模型 key 不进代码、镜像、日志、文档。
- 数据库基线为 PostgreSQL 16；MySQL 仅作为历史文档措辞，不再作为目标。
- 健康检查至少覆盖数据库；`/api/v1/ready` 由应用暴露给编排层。

## 后果

- 正面：环境一致、可复现；advisory lock / 行锁 / 唯一约束可在真实 PostgreSQL 上验证；迁移可逆可演练。
- 负面：镜像构建与容器启动有成本；容器内无外网导致 E2E/真实 provider 受限（已如实标注 `Not Verified`）；Windows 宿主路径与卷权限需注意。
- 约束：不得为图方便在宿主机安装运行时；新增依赖必须进入镜像/锁文件；不得提交 `.env`。

## 可撤销条件

若组织提供统一托管开发环境（Dev Container/远程容器）且能保证同版本 PostgreSQL 与依赖锁定，可替换本机 Compose；不得退回"各自宿主机直装"。生产档位见 ADR-0011，与本 ADR 的开发基线分离。

## 参考

- `docker-compose.yml`、`backend/Dockerfile`、`.env.example`
- [本机发布与回滚](../dev/release-and-rollback.md)
- [生产就绪设计](../design/production-readiness.md)
