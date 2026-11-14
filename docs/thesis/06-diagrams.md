# 架构图与关键时序（Mermaid 源文件）

> 用途：论文与答辩材料直接引用这里的 Mermaid 源码，渲染由读者环境的 Markdown 工具完成。
> 口径：只描述**已实现**的本机开发版本；不含生产部署（生产/共享仍 BLOCK）。
> 论文结构若与校方模板冲突，以校方模板为准（本节标注「待校方模板校准」）。

## 1. 部署与运行拓扑

```mermaid
flowchart LR
    U[浏览器<br/>mock 或 api 模式] -->|HTTP :5173| F[frontend-dev<br/>Vite 7 + React 19<br/>Tailwind CSS 4 + Radix UI]
    U -->|HTTP :8000| B[backend<br/>FastAPI + Pydantic v2 + SQLAlchemy 2]
    F -->|/api 代理 或 直连| B
    B -->|SQLAlchemy 2 同步会话| D[(PostgreSQL 16<br/>命名卷 postgres_data)]
    D -->|Alembic 迁移 0001–0009| A[(schema head<br/>0009_model_settings_audit)]
    B -->|stdout 单行 JSON| L[[容器日志]]
    B -->|进程内缓冲, 仅 APP_ENV=local| M[[/api/v1/diagnostics/*]]
```

- 密钥只经 `.env` 注入容器；Compose 文件本身不含口令。
- 前端 mock 模式不触达后端；api 模式与 mock 共用同一套页面组件。
- 前端栈为 Tailwind CSS 4 + Radix/shadcn，`antd` 已于重构中移除；迁移版本 `0001`–`0009`，`head` 为 `0009_model_settings_audit`。

## 2. 确认应用（Confirm Apply）时序

```mermaid
sequenceDiagram
    autonumber
    participant C as 前端
    participant B as backend /api/v1
    participant DB as PostgreSQL

    C->>B: POST /proposals/{id}/confirmation（X-XSRF-TOKEN + Idempotency-Key）
    B->>DB: 校验会话与目标归属（本人）
    B->>DB: 取目标行锁 / 读取当前 revision
    alt 已存在同键确认
        B-->>C: 200 原结果（replayed=true，不二次写入）
    else 首次确认
        B->>DB: 校验 sourceVersion 与提案状态（终态拒绝）
        B->>DB: 应用阶段与任务（单事务）
        B->>DB: goals.revision + 1
        B->>DB: 写 goal_audits（语义审计）
        B-->>C: 200 APPLIED + 新 sourceVersion
    end
    Note over B,DB: 任何一步失败整体回滚；租约过期或持锁进程终止时，<br/>读取收敛为 FAILED_ROLLED_BACK / INTERRUPTED_UNCERTAIN
```

## 3. 任务与执行记录写入

```mermaid
sequenceDiagram
    autonumber
    participant C as 前端
    participant B as backend
    participant DB as PostgreSQL

    C->>B: PATCH /tasks/{taskId}（status + sourceVersion）
    alt sourceVersion 过期
        B-->>C: 409 SOURCE_VERSION_CONFLICT（返回当前值）
    else 合法转换
        B->>DB: 更新 status（必要时 completed_at）
        B->>DB: revision + 1 与审计，同一事务
        B-->>C: 200 + 新 sourceVersion
    end

    C->>B: POST /tasks/{taskId}/execution-logs（Idempotency-Key）
    B-->>C: 201（同键重放 200 replayed=true；异键复用 409）
    C->>B: PATCH /tasks/{taskId}/execution-logs/{logId}（U-10）
    alt 非本人 / 不存在
        B-->>C: 404 RESOURCE_NOT_FOUND
    else 超过 24 小时窗口
        B-->>C: 422 EDIT_WINDOW_EXPIRED
    else 值未变化
        B-->>C: 422 NO_CHANGE
    else 合法更正
        B->>DB: 只改 actual_minutes 与 content
        B->>DB: revision + 1 与 EXECUTION_LOG/UPDATE 审计
        B-->>C: 200 + 新 sourceVersion
    end
```

## 4. 数据模型（核心关系）

```mermaid
erDiagram
    users ||--o{ auth_sessions : "会话"
    users ||--o{ goals : "拥有"
    goals ||--o{ stages : "阶段"
    goals ||--o{ tasks : "任务"
    stages ||--o{ tasks : "归属（goal_id+stage_id 复合外键）"
    tasks ||--o{ tasks : "父子任务（同目标同阶段）"
    users ||--o{ execution_logs : "记录"
    tasks ||--o{ execution_logs : "对应"
    goals ||--o{ planning_attempts : "生成尝试"
    planning_attempts ||--|| proposals : "一次尝试一个提案"
    goals ||--o{ proposals : "待审/已应用"
    proposals ||--o| confirmation_executions : "确认执行"
    goals ||--o{ goal_audits : "语义审计"
    proposals ||--o{ goal_audits : "可关联"
    confirmation_executions ||--o{ goal_audits : "可关联"
    users ||--o{ planning_traces : "轨迹归属"
    goals ||--o{ planning_traces : "目标范围"
    planning_attempts ||--o{ planning_traces : "一次尝试多条轨迹（attempt_id+sequence 唯一）"
    users ||--o{ agent_sessions : "会话归属"
    goals ||--o{ agent_sessions : "可选绑定（goal_id 可空）"
    agent_sessions ||--o{ agent_messages : "消息（session_id+sequence_no 唯一）"
    planning_attempts ||--o{ agent_messages : "可关联"
    proposals ||--o{ agent_messages : "可关联"
    users ||--o| model_settings : "最后修改者（updated_by_user_id 可空）"
    users ||--o{ model_settings_audits : "操作者（user_id 可空）"
```

说明：head 迁移为 `0009_model_settings_audit`，共 15 张业务表（含 `alembic_version` 共 16 张；2026-11-15 CI run `43623828202` 复核不变）。`model_settings` 为全局单行配置（`id = 1` 由 `model_settings_single_row` 约束），API key 只存 Fernet 密文与末四位；`model_settings_audits` 只追加，记录操作者邮箱与变更字段。`tasks` 用复合外键 `(goal_id, stage_id)` 保证阶段与目标一致，避免跨目标挂载；`execution_logs` 以追加为主，`0004` 迁移加入幂等键与请求指纹；`planning_traces` 以 `(attempt_id, sequence)` 唯一、状态限定 `OK/FALLBACK/FAILED`，只追加不覆盖；`agent_messages` 以 `(session_id, sequence_no)` 唯一，`idempotency_key` 由会话内的部分唯一索引兜底，`agent_sessions` 的 `goal_id` 可空。ER 图只画关系，不画字段清单；字段与约束以 `backend/app/models/entities.py` 为准。

## 5. 请求可观测链路

```mermaid
flowchart LR
    R[请求] --> MW[observe_request 中间件]
    MW --> ID[生成 requestId]
    ID --> H[响应头 X-Request-ID]
    ID --> E[错误信封 error.requestId]
    MW --> LOG[单行 JSON 日志<br/>method/path/status/durationMs/userId]
    MW --> COUNT[进程内指标<br/>总数/状态码计数/5xx/耗时均值]
    MW -->|仅 5xx| INBOX[ErrorInbox 环形缓冲<br/>上限 ERROR_BUFFER_SIZE]
    INBOX --> EP1[/GET diagnostics/errors/]
    COUNT --> EP2[/GET diagnostics/metrics/]
    EP1 --> GATE{APP_ENV=local?}
    EP2 --> GATE
    GATE -->|否| N404[404 RESOURCE_NOT_FOUND]
```

- 日志不写查询串、请求体、Cookie、口令与模型 key；异常文案先经 `sanitize_text` 去掉 DSN 与 `password=/api_key=/token=` 片段。
- 指标无百分位：真正的直方图需要指标存储，本轮明确不做（`D-2026-11-04-15`）。
