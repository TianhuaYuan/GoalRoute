# 闸 1 残余风险独立复现（2026-11-20）

> 依据：`GATE_CLOSURE_ROADMAP.md` §1「缺口：进程级 kill -9 的独立复现记录；提交响应丢失的独立网络层记录」。
> 执行环境：独立工作树 `GoalRoute-backend`，分支 `dev/backend-plan-20261120`（起点 `95c0752`，其上有决策提交 `1018716`）。
> 隔离：独立命名容器 `goalroute-kill9-lab`（不占用 `goalroute-backend` 容器名），独立 scratch 库 `goalroute_kill9`（迁移到 `0009_model_settings_audit` head），独立端口 `8099`。**运行栈与 `goalroute_dev` 开发库未受影响**。
> 口径：本文只记录本机开发环境的复现；生产/共享仍 BLOCK，闸门签字状态不在本文改变。

---

## 实验 A：进程级 `kill -9` 确认事务

方法：真实 uvicorn 进程 + 真实 HTTP `POST .../confirm`；在 scratch 库给 `tasks` 装 `BEFORE INSERT` 的 `pg_sleep(30)` 触发器，使确认事务停在写入阶段；此时从容器外用 `kill -9` 杀掉 uvicorn 主进程（PID 25），观察数据库一致性，再重放同一幂等键。

**阻塞态实测**（确认请求在途、触发器生效）：

```
[PROBE] {"confirmations": [["PROCESSING", null, null, null, null, "2026-11-20 03:33:48.515094+00:00"]],
         "goals": 1, "granted_advisory": 1, "sleeping_tx": 1, "tasks": 0}
```

- `status=PROCESSING`：幂等登记已在独立短事务落库
- `granted_advisory=1`：确认事务持有 `pg_try_advisory_xact_lock`
- `sleeping_tx=1`：事务卡在写入阶段的 `pg_sleep`
- `tasks=0`：**没有任何业务行被提前写入**

**`kill -9` 后时序**（每 5 秒采样一次）：

| 时点 | granted_advisory | tasks | confirmations |
| --- | --- | --- | --- |
| t+0s | 1 | 0 | PROCESSING |
| t+5s | 1 | 0 | PROCESSING |
| t+10s | 1 | 0 | PROCESSING |
| t+15s | 1 | 0 | PROCESSING |
| **t+20s** | **0** | 0 | PROCESSING |

进程死亡约 20 秒后，PostgreSQL 检测到连接断开，**advisory lock 随进程释放**；`tasks` 始终为 0，确认行停留在 PROCESSING 等待恢复，无部分写入。

**恢复与重放**（清理触发器、强制租约过期、重启 uvicorn 后用同 key 重放）：

```
[REPLAY]  status=503
          body={"error":{"code":"CONFIRMATION_INTERRUPTED",
                         "message":"The previous confirmation was interrupted and its outcome is still being verified.",
                         "details":{"replayed":true}}}
[GOAL_AFTER_REPLAY] {"sourceVersion": "sv-1"}
[PROBE]   confirmations=[["FAILED_ROLLED_BACK", 503, "CONFIRMATION_INTERRUPTED", null, null, ...]],
          granted_advisory=0, tasks=0
```

结论：进程级 SIGKILL 后，业务目标版本仍为 `sv-1`，确认执行收敛到 `FAILED_ROLLED_BACK / 503`，**不重跑业务写入**，与 `pg_terminate_backend` 等效实验结论一致。这补上了「进程级独立复现」的原始记录缺口。

原始输出：[`kill9-fire.txt`](kill9-fire.txt)、[`kill9-uvicorn-before.txt`](kill9-uvicorn-before.txt)、[`kill9-uvicorn-after.txt`](kill9-uvicorn-after.txt)。

---

## 实验 B：提交响应丢失（网络层）

方法：TCP 代理（`lab/proxy.py`，监听 8098 → 上游 8099）转发确认请求；上游（uvicorn）已完整返回响应后，代理在响应路径上直接关闭客户端连接，制造「服务端已提交、客户端未收到响应」。随后用**同一幂等键**重放。

**客户端实测**：

```
[CLIENT_EXCEPTION] {"type": "RemoteProtocolError",
                    "msg": "Server disconnected without sending a response."}
[PROXY] upstream responded bytes=1864 drop=1
[PROXY] response dropped after upstream commit
```

**服务端已提交的独立证据**（代理请求之后、重放之前直接查 scratch 库）：

```
confirmation: (4, '2e8455e8-10d0-482c-8dd2-3aa0aaea7ab2', 'SUCCEEDED', None, applied_at=2026-11-20 03:35:59+00:00)
goal sourceVersion = sv-2
```

即：响应在网络层丢失，但后端事务已提交、业务版本已推进到 `sv-2`。

**同键重放结果**：

```
[REPLAY_AFTER_LOSS] status=200
  body={"status":"APPLIED","replayed":true,
        "appliedAt":"2026-11-20T03:35:59.281028+00:00",
        "sourceVersion":"sv-1","currentVersion":"sv-2", ...}
[GOAL_AFTER_REPLAY] {"sourceVersion": "sv-2"}
rows_for_key = [(4, 'SUCCEEDED')]
goal_revision = [(2,)]
```

结论：客户端在网络层丢失响应后，用同一幂等键重放得到 `200 APPLIED replayed=true`；数据库里该键只有 **1 条 SUCCEEDED** 确认记录，目标版本仍为 `2`，**没有重复写入**。这补上了「提交响应丢失的独立网络层记录」缺口。

---

## 清理

- scratch 库 `goalroute_kill9` 与实验容器 `goalroute-kill9-lab` 为本次新建，实验后删除（不影响开发库与运行栈）。
- 实验脚本保留在 `lab/`（`gate1_kill9.py`、`gate1_loss.py`、`proxy.py`），可复跑。
- 测试账号（`kill9-*` / `loss-*`）仅存在于 scratch 库，随库删除一并清除。
