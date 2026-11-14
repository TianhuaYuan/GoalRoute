# 运行环境对齐与模型配置热更新真环境验证（2026-11-14）

## 1. 目的

验证模型配置（`/settings/model`）在真实运行环境中**保存后立即生效**：不重启后端容器，切换 `provider` 后下一次计划生成就使用新 provider；同时确认迁移 `0008`/`0009` 已在运行库执行。

## 2. 运行环境

| 项 | 值 |
| --- | --- |
| 运行源码 | 临时克隆 `C:\Users\Tianhua\Documents\Trae-CN\temp_20261114_05\GoalRoute-work` |
| 提交 | `13315ad491a4b54821ff45b8d8c1c02b1198af65`（`docs(demo): 答辩材料补齐模型配置能力，并修正 .env 过时口径 (#196)`，即 `origin/main`） |
| Compose 项目 | `goalroute`（与 `D:\Project\graduation project\GoalRoute` 共用同一套卷与数据库） |
| 前端 | 克隆内 `frontend/dist` 构建产物，由 `goalroute-frontend`（nginx:1.27-alpine）在 `http://localhost:8080` 提供 |
| 后端 | `goalroute-backend`，单 uvicorn 进程，端口 8000 |
| 数据库 | `goalroute-db`（postgres:16），库 `goalroute_dev` |

### 为什么运行在临时克隆而不是 `D:\Project\graduation project\GoalRoute`

- `D:\Project` 下的 shell 写操作被环境拒绝（`index.lock` / 文件写入 `访问被拒绝`），前端产物与部分后端文件此前只同步了一半，工作区不一致。
- `D:\Project` 里另有一批属于其他会话的未提交文档改动（README、`docs/ai/*`、`docs/thesis/*`、`docs/demo/*`、`docs/testing/*` 等），本次**未覆盖、未回退**。
- 因此改用可写克隆作为运行源，Compose 项目名、环境文件与数据卷保持与 `D:\Project` 一致，运行的是同一套数据库。

对齐与启动命令（在克隆目录执行）：

```powershell
git fetch origin
git checkout main
git reset --hard origin/main          # 克隆内无其他会话改动
cd frontend; npm ci; npm run build    # 产出 frontend/dist
docker compose -f <clone>/docker-compose.yml `
  --project-directory <clone> `
  --env-file "D:\Project\graduation project\GoalRoute\.env" `
  up -d --force-recreate backend frontend-app
docker exec goalroute-backend alembic upgrade head
```

## 3. 结果摘要

| 检查项 | 结果 |
| --- | --- |
| 前端产物 | `index-D7uzZCf1.js`，`/` 与 `/settings/model` 均返回 200 |
| 迁移 | `alembic current` = `0009_model_settings_audit (head)`；`model_settings`、`model_settings_audits` 表存在 |
| mock 热更新 | 保存后生成 1 份方案，摘要 `Planner output via provider=mock.`，trace 5 步均为 `provider=mock / status=OK`，诊断 `effective=mock`、`networkEgress=false`、`fallback=false` |
| openai 热更新 | 保存后生成 1 份方案，摘要 `Planner output via provider=openai.`，trace 5 步均为 `provider=openai / status=OK`，诊断 `effective=openai`、`fallback=false`、`networkEgress=true` |
| 未重启容器 | 两次生成前后 `StartedAt` 均为 `2026-11-14T10:02:32.053252296Z`，`RestartCount=0` |
| 浏览器外部请求 | 全流程 0 条非 `localhost:8080` 请求 |
| 测试连接 | `连接成功（892 ms）`，说明「连接成功，配置可用。」（真实调用 DeepSeek 端点一次） |
| 演示数据还原 | 3 目标 / 17 任务 / 1 待审方案 |

## 4. 验证步骤（真实浏览器，Playwright/Chromium，1440×1000）

1. 打开 `http://localhost:8080/login`，用 `demo@goalroute.dev` 登录。
2. 打开 `/settings/model`，浅色、深色各截一张图（`model-settings-light.png`、`model-settings-dark.png`）。
3. Provider 选「本地确定性 planner（mock）」，点「保存并生效」，页面提示「下一次生成将使用本地确定性 planner，不会发出网络请求。」（`mock-saved.png`）。
4. 打开「演示 · 八周 Python 基础」的方案预览，点「生成调整建议」。方案摘要为 `Planner output via provider=mock.`（`mock-plan.png`），诊断 `effective=mock`、`networkEgress=false`。
5. 回到 `/settings/model`，Provider 选「OpenAI 兼容接口」，保存（`openai-saved.png`），诊断变为 `effective=openai`。
6. 点「测试连接」一次（`test-connection.png`），记录原因码与耗时。
7. 打开「演示 · 每周三次跑步」的方案预览，点「生成调整建议」。摘要为 `Planner output via provider=openai.`（`openai-plan.png`），诊断 `fallback=false`。
8. 全程未执行任何容器重启/重建；两次生成前后读取 `docker inspect goalroute-backend --format '{{.State.StartedAt}}'`。

自动化脚本：`e2e-hot-reload.cjs`（调用方工作区根目录），原始量测见 `e2e-result.json`。

## 5. 证据文件

| 文件 | 内容 |
| --- | --- |
| `model-settings-light.png` / `model-settings-dark.png` | `/settings/model` 浅色/深色 1440 截图 |
| `mock-saved.png` | 切到 mock 保存成功提示 |
| `mock-plan.png` | mock 生成的待审方案（摘要 provider=mock） |
| `openai-saved.png` | 切回 openai 保存成功 |
| `test-connection.png` | 测试连接结果（892 ms） |
| `openai-plan.png` | openai 生成的待审方案（摘要 provider=openai） |
| `e2e-result.json` | 各步骤时间点、摘要、诊断快照、外部请求列表 |
| `runtime.txt` | 产物、路由、容器状态、`StartedAt` |
| `migration.txt` | alembic 版本与 `model_settings`/`model_settings_audits` 表结构 |
| `hot-reload.txt` | 两次生成的 proposal/trace/诊断与时间线 |
| `demo-data-restore.txt` | 演示数据还原前后的计数 |

## 6. 清理与残留

- 本次验证生成的两份待审方案（`01M7CRE4T460FY2S6K7TBHYXRK`、`01M7CREBVMPF3M0KJAAQ01Z84W`）及其 `planning_attempts`、`planning_traces` 已删除，演示数据回到 3 目标 / 17 任务 / 1 待审方案。
- `model_settings` 保留一行 `provider=openai`（与 `.env` 的 `MODEL_PROVIDER=openai` 一致），`model_settings_audits` 保留 2 条保存记录（mock、openai）。
- 浏览器控制台仅有登录前 `GET /api/v1/auth/me` 的 401，属于未登录探测，符合预期。
- 未执行生产/共享环境任何操作。

## 7. 未覆盖

- 未做多 worker 并发下的热更新验证（当前后端为单 uvicorn 进程；配置按请求解析、无进程内缓存）。
- 未验证进程重启后的配置恢复（配置已持久化在数据库，属于另一条验收路径）。
