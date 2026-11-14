# 运行时模型配置（热更新）设计说明

- 日期：2026-11-14
- 范围：`GET/PUT /api/v1/model-settings`、`POST /api/v1/model-settings/test-connection`、`model_settings` 表、前端「设置 → 模型配置」页
- 关联决策：`D-2026-11-14-01`（见 §7）

## 1. 参考的成熟项目

| 项目 | 交互形态 | 我们采纳的部分 |
| --- | --- | --- |
| LibreChat | 每个 provider 一个折叠块；API Key 输入框旁显示 `Set`/`Unset` 状态，保存后不再回显明文；Base URL 可覆盖官方端点；有自定义端点与模型名校验 | 「已保存但不可见」的凭据回显、Base URL 可覆盖、保存后立即生效 |
| Open WebUI | 管理后台 → Connections：一行一个连接（URL + Key + 模型），每行有 **Verify Connection** 按钮，用图标+文案报告成功/失败 | 显式的「测试连接」动作、结果就地展示而非弹窗 |
| Dify | 供应商卡片 → 凭据弹窗；Key 仅写入，显示「已配置」；保存后应用直接读取最新配置，无需重启 | 凭据写-only、保存即生效的心智模型 |
| LobeChat | 设置面板中 provider 列表 + 右侧表单；Key 掩码显示；「检查连接」失败时给出可读原因 | 单页表单 + 当前生效状态摘要 |

共性结论：**provider 选择 + Base URL + 模型名 + 只写密钥 + 连接测试 + 生效状态提示** 是这类面板的最小完整集。四家都没有让用户在保存前看到明文密钥，也都没有要求重启服务。

## 2. 我们采用的形态

一个全局单页（`/settings/model`），自上而下三段：

1. **当前生效状态卡**：provider、模型名、`effective`（实际使用的 planner）、是否走兜底、密钥是否已配置及末四位、每个字段的来源（数据库 / 环境变量）。
2. **配置表单**：provider 选择（本地确定性 / OpenAI 兼容）、Base URL、模型名、API Key（留空=保持不变）、超时秒数；`保存并生效`。
3. **连通性测试**：`测试连接` 使用当前表单值（未保存也可测），展示 `reasonCode` 对应的可读原因与耗时。

视觉沿用现有 token 与 `Card / Input / Label / Button / Select / Alert` 组件，深色/浅色复用同一套 CSS 变量。

### 放弃的形态与理由

- **多 provider 列表 / 供应商卡片**：GoalRoute 只有一个 planner 角色，多供应商会带来「哪个在生效」的歧义；单 provider + 明确 `effective` 更诚实。
- **自动拉取模型列表（`GET /models`）**：不同兼容实现的返回结构、权限与分页不一致，且我们只需要一个模型名；手填 + 测试连接足以覆盖失败场景。
- **按用户保存凭据**：配置是进程级全局的，按用户存会造成「谁的配置生效」的假象。
- **保存后重启 / 重载容器**：与需求冲突；`.env` 仍保持 `up -d --force-recreate` 才生效的既有事实。

## 3. 持久化与优先级

单行表 `model_settings`（`id = 1`，`CHECK` 约束保证只有一行）：

| 列 | 含义 |
| --- | --- |
| `provider` | `''` / `mock` / `deterministic` / `openai` |
| `base_url` / `model_name` | 文本，空串表示继承 |
| `api_key_ciphertext` / `api_key_last4` | Fernet 密文 + 末四位提示 |
| `timeout_seconds` | `NULL` 表示继承 |
| `updated_at` / `updated_by_user_id` | 审计信息 |

**逐字段优先级**：数据库非空值 > `.env` > 代码默认值。空串/`NULL` 一律视为「未覆盖」，因此清空表单字段即可恢复部署默认值。

**mock 与真实 provider 的切换语义**：

- 写入 `mock`（或 `deterministic`）是一个**显式覆盖**，即使 `.env` 是 `openai` 也会走本地确定性 planner，且不发出任何网络请求。
- 写入 `openai` 时，合并后的 Base URL / 模型名 / 密钥必须齐全，否则 `400 INVALID_MODEL_SETTINGS` 并返回缺失字段，避免保存一个必然兜底的配置。
- `provider` 留空表示继承 `.env`；`.env` 也为空时按 `mock` 处理（与既有 `build_provider` 行为一致）。

## 4. 热更新与并发

- **不做进程内缓存**：每次生成请求在创建 attempt 时读取该行并解密，合并成一份 `Settings` 快照传给 `generate_plan`。一次主键查询的成本相对于一次 LLM 调用可忽略。
- **多 worker / 多容器一致**：所有进程读同一行，保存提交后下一个请求在任何进程都看到新值；不需要广播、版本号或缓存失效。
- **正在进行的请求不受影响**：请求在开始时固定自己的快照，中途保存不会改变它已解析的 provider/密钥。
- **失败回退不变**：provider 调用失败仍回落到本地 `design_plan()`，`summary` 继续写 `deterministic(fallback=原因)`，因此可以从方案摘要区分「配置生效」与「兜底」。
- `.env` 仍是启动期输入，修改后依旧需要 `up -d --force-recreate`；本功能只改变「运行期覆盖」这一层。

## 5. 密钥安全

- **只写不读**：任何响应都不含明文；只返回 `apiKeyConfigured`、`apiKeyState` 与 `apiKeyLast4`。留空提交表示保持原值，`clearApiKey=true` 才清除。
- **解密失败有明确出路**：派生密钥依赖 `DATABASE_URL` / `APP_ENV`，两者变化会让旧密文失效。此时不抛 500、也不静默降级，而是返回 `apiKeyConfigured=false` + `apiKeyState=undecryptable`，同时记一行 warning（不含密文），下一次生成按既有规则回落确定性 planner；前端显示「密钥已失效，请重新填写」。
- **变更留痕**：新增 `model_settings_audits` 表（append-only）。每次保存记录操作者邮箱、请求 ID、实际变化的字段与前后值（`provider` / `baseUrl` / `modelName` / `timeoutSeconds`），密钥只记 `set` / `cleared`，不记内容。没有变化的保存不写审计行，也不记录密钥相关日志。
- **加密存储**：复用已有 `cryptography` 依赖，用 Fernet 加密。密钥材料优先取 `MODEL_SETTINGS_ENCRYPTION_KEY`；未设置时由 `DATABASE_URL + APP_ENV` 派生（可防止仅拿到数据库转储就看到明文，但持有连接串者仍可解密——这是刻意接受的取舍，避免新增必填机密）。
- **日志与 trace**：保存/测试路径只记录状态码与原因码，不记录密钥、请求头或响应体；`planning_traces` 也不新增密钥字段。
- **权限**：读取对所有登录用户开放（页面需要解释当前生效状态）；写入默认也要求登录，并可通过 `MODEL_SETTINGS_ADMIN_EMAILS` 收敛为管理员白名单。**没有新增角色列**：当前数据模型无 RBAC，单租户/答辩场景下引入角色系统属于过度设计；白名单用配置即可满足「限制管理员」的诉求，空值保持单租户行为。

## 6. 连通性测试

最小请求：`POST {baseUrl}/chat/completions`，`max_tokens=1`、`temperature=0`、单条 `ping` 消息；超时取 `min(20, 配置超时)`。

| `reasonCode` | 触发 | 页面文案方向 |
| --- | --- | --- |
| `OK` | 2xx | 连接成功 + 耗时 |
| `TIMEOUT` | 请求超时 | 检查 Base URL / 网络 |
| `AUTH_FAILED` | 401/403 | 检查 API Key |
| `MODEL_NOT_FOUND` | 404 且响应含 `model` | 检查模型名 |
| `ENDPOINT_NOT_FOUND` | 其他 404 | Base URL 通常应以 `/v1` 结尾 |
| `RATE_LIMITED` | 429 | 配额/限流 |
| `NETWORK_ERROR` | DNS/连接失败 | 检查地址与出网 |
| `HTTP_ERROR` | 其他 4xx/5xx | 通用排查 |
| `NOT_CONFIGURED` / `NOT_APPLICABLE` | 缺字段 / mock 模式 | 无需测试 |

测试使用表单当前值，密钥留空时复用已保存的密钥，因此可以先测后存。响应与错误信息均不含密钥。

## 7. 决策记录

`D-2026-11-14-01`：模型配置采用「数据库单行覆盖 + 环境变量兜底 + 每请求解析」的方案；密钥 Fernet 加密、只写不读；写权限默认登录用户、可用 `MODEL_SETTINGS_ADMIN_EMAILS` 收紧；不引入进程缓存与重启流程。

`D-2026-11-14-02`：解密失败以 `apiKeyState=undecryptable` 显式暴露并回落确定性 planner，不静默使用 `.env` 密钥；配置变更写入 `model_settings_audits`，密钥只留「已设置/已清除」。
