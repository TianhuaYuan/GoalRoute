import type { ArchEdgeSpec, ArchLayerMeta, ArchNodeSpec } from './defenseScripts';

/**
 * GoalRoute 4.0 四层神经符号与 Personal Agent OS 活体架构数据
 * 严格对齐《袁天华_毕业设计开题报告v3》6 大核心模块与工作树核实源码路径。
 * 紧凑对称坐标系（节点宽 244px、横步距 264px、纵步距 180px，总宽 1036px × 高 656px），
 * 确保 1440×900 下 ReactFlow 初始缩放比 >= 0.85 且连线零穿节点、零标签碰撞。
 */

export const ARCH_LAYERS: readonly ArchLayerMeta[] = [
  {
    layer: 1,
    code: 'L1',
    title: '多端感知与无痛投喂层',
    subtitle: '多模态文档拆解、代码刷题遥测收件箱与微信移动端触达',
    accent: 'cyan',
  },
  {
    layer: 2,
    code: 'L2',
    title: '神经符号调度与多智能体推理层',
    subtitle: 'OR-Tools CP-SAT 求解、MUS 冲突核诊断、红蓝对抗评审与伴学播客',
    accent: 'ai',
  },
  {
    layer: 3,
    code: 'L3',
    title: '长期记忆与开放生态协议层',
    subtitle: '24h 认知画像校准、方法卡与 SM-2 复习及双向 MCP / A2A 生态',
    accent: 'emerald',
  },
  {
    layer: 4,
    code: 'L4',
    title: '安全事务底座与双主题交互层',
    subtitle: '先审后写 Proposal 确认单、CAS 乐观锁单事务落库、多用户隔离与旗舰工作台',
    accent: 'amber',
  },
] as const;

export const ARCH_NODES: readonly ArchNodeSpec[] = [
  // ==================== L1：多端感知与无痛投喂层（3 节点，居中对称于 x=518） ====================
  {
    id: 'arch-l1-multimodal',
    layer: 1,
    title: '多模态输入',
    subtitle: '语音速记 / 开题 .docx / B站 BV 拆计划',
    badge: 'L1 感知',
    thesisModule: '模块（1）用户与目标管理 · 多源目标冷启动与结构化建档',
    sourcePaths: [
      'backend/app/services/goal_draft.py',
      'backend/app/services/doc_vault.py',
      'backend/app/services/china_connectors.py',
      'frontend/src/features/showcase/BrainDumpModal.tsx',
    ],
    metrics: [
      { label: '拆解耗时', value: '< 3s' },
      { label: '投喂形态', value: '4 类输入' },
      { label: '安全策略', value: 'SSRF 拦截' },
    ],
    defenseNote:
      '针对用户「懒得手动填表建目标」的痛点，系统把开题报告 .docx、B站课程 BV 号、语音速记与网页剪藏直接解析为含截止日、每周可投入工时与完成标准的结构化目标草案，并内置内网 IP 与协议拦截防范 SSRF。',
    targetSpace: 'today',
    targetTab: 'assistant',
    targetLabel: '跳转今日聚焦 · 多模态投喂',
    position: { x: 88, y: 0 },
  },
  {
    id: 'arch-l1-telemetry',
    layer: 1,
    title: '代码与刷题遥测',
    subtitle: 'GitHub / Gitee 码云 / 力扣遥测收件箱',
    badge: 'L1 遥测',
    thesisModule: '模块（2）阶段任务与执行管理 · 外部客观执行证据自动汇聚',
    sourcePaths: [
      'backend/app/services/integrations/telemetry_inbox.py',
      'backend/app/services/integrations/github.py',
      'backend/app/services/integrations/leetcode.py',
      'backend/app/services/china_connectors.py',
    ],
    metrics: [
      { label: '代码刷题源', value: '3 大平台' },
      { label: '入账机制', value: '先审入账' },
      { label: '外部验权', value: 'HMAC 验签' },
    ],
    defenseNote:
      '把 GitHub、Gitee 提交与力扣刷题进度自动汇总到「外部进展收件箱」，绝不绕过用户静默改库；经用户核对确认后才生成执行日志并回写进度，保证统计报表有真实行为证据。',
    targetSpace: 'agent-hub',
    targetTab: 'telemetry',
    targetLabel: '跳转个人副脑 · 遥测收件箱',
    position: { x: 396, y: 0 },
  },
  {
    id: 'arch-l1-channels',
    layer: 1,
    title: '微信与移动端触达',
    subtitle: '个人微信助手 / 企微飞书 / 快捷指令',
    badge: 'L1 触达',
    thesisModule: '模块（5）多视图与到期提醒 · 跨端预警触达与口令门禁',
    sourcePaths: [
      'backend/app/services/channels/gateway.py',
      'backend/app/services/channels/adapters/wechat_simulator.py',
      'backend/app/services/channels/adapters/feishu.py',
      'backend/app/services/channels/approval/gate.py',
    ],
    metrics: [
      { label: '触达渠道', value: '5+ 客户端' },
      { label: '写入门禁', value: '口令确认' },
      { label: '演示兜底', value: '本地模拟' },
    ],
    defenseNote:
      '逾期与临期提醒可主动触达个人微信、飞书、钉钉与手机锁屏 Bark；在移动端通过聊天发起的任何排期修改都受 approval/gate 门禁管控，必须先生成确认卡并口令确认才会落库。',
    targetSpace: 'agent-hub',
    targetTab: 'wechat',
    targetLabel: '跳转个人副脑 · 微信助手',
    position: { x: 704, y: 0 },
  },

  // ==================== L2：神经符号调度与多智能体推理层（4 节点，步距 264px） ====================
  {
    id: 'arch-l2-cpsat',
    layer: 2,
    title: 'OR-Tools CP-SAT 求解引擎',
    subtitle: '周工时硬约束 / 时间坍缩 / 18ms 求解',
    badge: 'L2 求解',
    thesisModule: '模块（3）智能体规划与动态调整 · 确定性约束规划求解核心',
    sourcePaths: [
      'backend/app/services/scheduling/cpsat_solver.py',
      'backend/app/services/scheduling/cpsat_constraints.py',
      'backend/app/services/scheduling/pareto_sim.py',
      'backend/app/services/scheduling/capacity_rules.py',
    ],
    metrics: [
      { label: '求解延迟', value: '18ms' },
      { label: '容量违约', value: '0 违约' },
      { label: '帕累托集', value: '3 套方案' },
    ],
    defenseNote:
      '直击 TravelPlanner 论文揭示的大模型硬约束失效痛点：大模型只负责语义拆解与估时，周工时上限、任务前后置依赖与截止日交由 Google OR-Tools CP-SAT 在 18ms 内精确求解，并产出稳健/均衡/冲刺三套可行排期。',
    targetSpace: 'studio',
    targetTab: 'sandbox',
    targetLabel: '跳转排期沙盘 · 时间坍缩',
    position: { x: 0, y: 180 },
  },
  {
    id: 'arch-l2-mus',
    layer: 2,
    title: '红线 MUS 冲突核诊断',
    subtitle: '最小不可满足冲突核 / 按条松弛解套',
    badge: 'L2 诊断',
    thesisModule: '模块（3）智能体规划与动态调整 · 无解排期根因诊断与松弛解套',
    sourcePaths: [
      'backend/app/services/scheduling/mus_conflict.py',
      'backend/app/services/scheduling/cpsat_diagnostics.py',
      'frontend/src/features/glassbox/ConflictMusXray.tsx',
    ],
    metrics: [
      { label: '定位粒度', value: '最小冲突核' },
      { label: '解套动作', value: '按条松弛' },
      { label: '无解解释', value: '100% 透明' },
    ],
    defenseNote:
      '当用户设定工时不足或截止日过紧导致求解返回 INFEASIBLE 时，系统计算最小不可满足子集（MUS），精准标红相互打架的约束条目，并给出量化松弛解套建议，避免黑盒报错。',
    targetSpace: 'studio',
    targetTab: 'mus',
    targetLabel: '跳转排期沙盘 · 冲突核诊断',
    position: { x: 264, y: 180 },
  },
  {
    id: 'arch-l2-critic',
    layer: 2,
    title: 'VeriHarness 红蓝对抗与圆桌',
    subtitle: 'Critic Arena / 四专家辩论 / 幻觉拦截',
    badge: 'L2 对抗',
    thesisModule: '模块（3）智能体规划与动态调整 · 多视角质检审校与注入护栏',
    sourcePaths: [
      'backend/app/services/planning_quality/critic_arena.py',
      'backend/app/services/planning_quality/taskplanner_validation.py',
      'backend/app/services/planning_quality/buddy_injection_guard.py',
      'backend/app/services/advisory_council.py',
    ],
    metrics: [
      { label: '质检维度', value: '5 维量化' },
      { label: '专家圆桌', value: '4 视角辩论' },
      { label: '注入护栏', value: '全程拦截' },
    ],
    defenseNote:
      '排期草案在进入确认单前先经红蓝对抗评审与四专家圆桌多视角挑刺、自动修订，同时通过 buddy_injection_guard 拦截恶意提示词注入，将高风险幻觉拦在写库之前。',
    targetSpace: 'studio',
    targetTab: 'topology',
    targetLabel: '跳转排期沙盘 · 推演拓扑',
    position: { x: 528, y: 180 },
  },
  {
    id: 'arch-l2-notebook',
    layer: 2,
    title: 'NotebookLM 伴学与播客',
    subtitle: '概念图谱 / 双人中文播客 / 费曼抽查',
    badge: 'L2 伴学',
    thesisModule: '模块（6）统计与历史查询 · 学习型目标深度理解与知识沉淀',
    sourcePaths: [
      'backend/app/services/knowledge_dojo.py',
      'backend/app/services/ag_ui/goalroute_topic.py',
      'backend/app/services/providers.py',
    ],
    metrics: [
      { label: '语音伴学', value: '双人播客' },
      { label: '知识检验', value: '费曼抽查' },
      { label: '模型架构', value: '可插拔源' },
    ],
    defenseNote:
      '面向考研与毕业论文等深度学习目标，把文档资料提炼为概念图谱、2 分钟双人中文讨论语音播客与费曼抽查题，直接对接间隔复习队列，打通「制定计划」与「真正学懂」的最后一公里。',
    targetSpace: 'agent-hub',
    targetTab: 'sm2',
    targetLabel: '跳转个人副脑 · 伴学与复习',
    position: { x: 792, y: 180 },
  },

  // ==================== L3：长期记忆与开放生态协议层（3 节点，居中对称于 x=518） ====================
  {
    id: 'arch-l3-cognitive',
    layer: 3,
    title: '24h 认知画像与耗时校准',
    subtitle: '乐观偏差系数 / 专注窗口 / 拖延识别',
    badge: 'L3 画像',
    thesisModule: '模块（6）统计与历史查询 · 计划与实际偏差统计及个性化校准',
    sourcePaths: [
      'backend/app/services/cognitive_twin.py',
      'backend/app/services/friction_breaker.py',
      'backend/app/services/observations.py',
    ],
    metrics: [
      { label: '偏差校准', value: '1.32x' },
      { label: '画像粒度', value: '24h 窗口' },
      { label: '排期反哺', value: '自动修估' },
    ],
    defenseNote:
      '践行 Harkin (2016) 进度监测元分析结论：基于历史执行日志计算计划与实际耗时的乐观偏差系数，识别 24 小时高效专注窗口与高拖延任务，反向注入 CP-SAT 求解器持续校准后续排期。',
    targetSpace: 'agent-hub',
    targetTab: 'cognitive',
    targetLabel: '跳转个人副脑 · 认知画像',
    position: { x: 88, y: 360 },
  },
  {
    id: 'arch-l3-memory',
    layer: 3,
    title: 'Sleep-Time 方法卡与 SM-2',
    subtitle: '情景记忆图谱 / 遗忘曲线复习',
    badge: 'L3 记忆',
    thesisModule: '模块（6）统计与历史查询 · 跨会话持久化记忆与复盘沉淀',
    sourcePaths: [
      'backend/app/services/dream_consolidator.py',
      'backend/app/services/memory/episodic.py',
      'backend/app/services/memory/sm2.py',
      'backend/app/services/memory/pg_store.py',
    ],
    metrics: [
      { label: '复习算法', value: 'SM-2 曲线' },
      { label: '记忆主权', value: '可编可忘' },
      { label: '跨会话存', value: '100% 持久' },
    ],
    defenseNote:
      '后台定期将历史复盘沉淀为习惯、偏好与避坑方法卡，同时使用 SM-2 遗忘曲线动态安排知识点复习；全部记忆条目对用户透明可控，支持随时修改或彻底删除，避免黑盒漂移。',
    targetSpace: 'agent-hub',
    targetTab: 'memory',
    targetLabel: '跳转个人副脑 · 方法卡与记忆',
    position: { x: 396, y: 360 },
  },
  {
    id: 'arch-l3-mcp',
    layer: 3,
    title: '双向开放 MCP 与 A2A 生态',
    subtitle: '原生双向 MCP / A2A / 国产模型',
    badge: 'L3 协议',
    thesisModule: '模块（3）智能体规划与动态调整 · 开放协议互联与本地降级兜底',
    sourcePaths: [
      'backend/app/services/integrations/mcp_server.py',
      'backend/app/services/providers.py',
      'backend/app/services/model_settings.py',
      'backend/app/services/benchmark_lab.py',
    ],
    metrics: [
      { label: '开放协议', value: 'MCP+A2A' },
      { label: '国产适配', value: '多模型源' },
      { label: '离线兜底', value: '100% 闭环' },
    ],
    defenseNote:
      '对外作为原生 MCP Server 让 Cursor、Claude Desktop 与 Obsidian 直接查询目标状态；对内支持可插拔 PlanProvider 与国产模型预设，断网或无 Key 时自动回退本地确定性求解保障现场演示不断链。',
    targetSpace: 'lab',
    targetTab: 'benchmark',
    targetLabel: '跳转对比实验室 · 协议与评测',
    position: { x: 704, y: 360 },
  },

  // ==================== L4：安全事务底座与双主题交互层（4 节点，步距 264px） ====================
  {
    id: 'arch-l4-proposal',
    layer: 4,
    title: '先审后写 Proposal 确认单',
    subtitle: '只读快照 / 结构化 Diff / 审写解耦',
    badge: 'L4 审阅',
    thesisModule: '模块（4）方案审阅与确认 · 生成与生效解耦的结构化确认单',
    sourcePaths: [
      'backend/app/api/routes/proposals.py',
      'backend/app/services/planning.py',
      'frontend/src/features/glassbox/AtomicDiffVault.tsx',
    ],
    metrics: [
      { label: '写库铁律', value: '先审后写' },
      { label: '审阅粒度', value: '逐条 Diff' },
      { label: '静默改库', value: '0 次允许' },
    ],
    defenseNote:
      '回应导师线上检查最关注的控制层设计：智能体全程基于只读快照生成受 Schema 约束的 Proposal 确认单；前端逐条展示新增、调整与保留差异，未经用户显式确认，业务表绝不发生任何写入。',
    targetSpace: 'studio',
    targetTab: 'diff',
    targetLabel: '跳转排期沙盘 · 变更确认单',
    position: { x: 0, y: 540 },
  },
  {
    id: 'arch-l4-cas',
    layer: 4,
    title: 'CAS 乐观锁与单事务落库',
    subtitle: '咨询锁与版本号 / 已完成 100% 不可变',
    badge: 'L4 事务',
    thesisModule: '模块（4）方案审阅与确认 · 并发控制、幂等提交与历史保护',
    sourcePaths: [
      'backend/app/services/confirm.py',
      'backend/app/api/routes/confirm.py',
      'backend/app/services/task_status.py',
    ],
    metrics: [
      { label: '完成保护', value: '100% 锁定' },
      { label: '并发控制', value: 'CAS 锁' },
      { label: '重放防护', value: '幂等事务' },
    ],
    defenseNote:
      '对标 τ-bench 数据库终态核验要求：确认落库前加目标级咨询锁、校验 sourceVersion 乐观锁与幂等键，并二次强检所有已完成任务与执行日志未被删改，全部通过后在单个数据库事务内原子提交。',
    targetSpace: 'studio',
    targetTab: 'diff',
    targetLabel: '跳转排期沙盘 · 事务校验',
    position: { x: 264, y: 540 },
  },
  {
    id: 'arch-l4-isolation',
    layer: 4,
    title: '多用户隔离与时间旅行',
    subtitle: '跨用户 404 隔离 / 审计链与安全回滚',
    badge: 'L4 安全',
    thesisModule: '模块（1）用户数据隔离 & 模块（6）审计时间线与版本回溯',
    sourcePaths: [
      'backend/app/core/security.py',
      'backend/app/api/routes/timeline.py',
      'backend/app/services/timeline.py',
      'backend/app/api/routes/health.py',
    ],
    metrics: [
      { label: '越权隔离', value: '跨用户 404' },
      { label: '会话安全', value: 'JWT+CSRF' },
      { label: '版本回滚', value: '安全 Rebase' },
    ],
    defenseNote:
      '全链路接口严格绑定当前用户作用域，跨用户访问统一返回 404 防止资源枚举；每次确认均留存审计时间线快照，支持按版本执行时间旅行 Rebase 回滚，且回滚时自动保护最新已完成任务。',
    targetSpace: 'studio',
    targetTab: 'timeline',
    targetLabel: '跳转排期沙盘 · 版本回溯',
    position: { x: 528, y: 540 },
  },
  {
    id: 'arch-l4-frontend',
    layer: 4,
    title: '4 空间旗舰前端与 ⇧X 透视',
    subtitle: '双主题自适应 / ReactFlow + ECharts',
    badge: 'L4 交互',
    thesisModule: '模块（5）多视图与到期提醒 · 跨目标整合工作台与可视化交互',
    sourcePaths: [
      'frontend/src/features/workspace/WorkspaceShell.tsx',
      'frontend/src/features/glassbox/CognitiveTopologyCanvas.tsx',
      'frontend/src/features/showcase/AbComparisonLab.tsx',
      'frontend/src/features/defense-stage/ArchitectureLiveMap.tsx',
    ],
    metrics: [
      { label: '色彩对比', value: 'WCAG 4.5+' },
      { label: '视觉体系', value: '暗浅双模' },
      { label: '透视热键', value: '⇧X / ⇧D' },
    ],
    defenseNote:
      '围绕多目标整合构建今日聚焦、路线日程、排期沙盘与个人副脑 4 大空间，统一暗夜与暖瓷高对比语义令牌；日常干净无干扰，按 ⇧X 可一键透视底层算法证据，按 ⇧D 无侵入唤起答辩演播台。',
    targetSpace: 'route',
    targetTab: 'calendar',
    targetLabel: '跳转路线日程 · 多目标视图',
    position: { x: 792, y: 540 },
  },
] as const;

export const ARCH_EDGES: readonly ArchEdgeSpec[] = [
  // L1 -> L2 主数据投喂流
  {
    id: 'e-l1a-l2a',
    source: 'arch-l1-multimodal',
    target: 'arch-l2-cpsat',
    label: '目标草案',
    kind: 'primary',
  },
  {
    id: 'e-l1b-l2b',
    source: 'arch-l1-telemetry',
    target: 'arch-l2-mus',
    label: '进度遥测',
    kind: 'primary',
  },
  {
    id: 'e-l1b-l2c',
    source: 'arch-l1-telemetry',
    target: 'arch-l2-critic',
    label: '证据校验',
    kind: 'primary',
  },
  {
    id: 'e-l1c-l2d',
    source: 'arch-l1-channels',
    target: 'arch-l2-notebook',
    label: '跨端指令',
    kind: 'primary',
  },

  // L2 层内推理协同
  {
    id: 'e-l2a-l2b',
    source: 'arch-l2-cpsat',
    target: 'arch-l2-mus',
    kind: 'guard',
  },
  {
    id: 'e-l2b-l2c',
    source: 'arch-l2-mus',
    target: 'arch-l2-critic',
    kind: 'primary',
  },

  // L2 -> L3 执行沉淀与协议流
  {
    id: 'e-l2a-l3a',
    source: 'arch-l2-cpsat',
    target: 'arch-l3-cognitive',
    label: '排期实绩',
    kind: 'primary',
  },
  {
    id: 'e-l2c-l3b',
    source: 'arch-l2-critic',
    target: 'arch-l3-memory',
    label: '方法沉淀',
    kind: 'primary',
  },
  {
    id: 'e-l2d-l3c',
    source: 'arch-l2-notebook',
    target: 'arch-l3-mcp',
    label: '伴学协议',
    kind: 'primary',
  },

  // L3 -> L2 长期记忆反哺闭环边
  {
    id: 'e-l3a-l2a-fb',
    source: 'arch-l3-cognitive',
    target: 'arch-l2-cpsat',
    label: '耗时反哺',
    kind: 'feedback',
  },
  {
    id: 'e-l3b-l2c-fb',
    source: 'arch-l3-memory',
    target: 'arch-l2-critic',
    label: '习惯注入',
    kind: 'feedback',
  },

  // L3 -> L4 事务落库与前端呈现流
  {
    id: 'e-l3a-l4a',
    source: 'arch-l3-cognitive',
    target: 'arch-l4-proposal',
    label: '只读快照',
    kind: 'guard',
  },
  {
    id: 'e-l3b-l4b',
    source: 'arch-l3-memory',
    target: 'arch-l4-cas',
    label: '提案落库',
    kind: 'primary',
  },
  {
    id: 'e-l3c-l4c',
    source: 'arch-l3-mcp',
    target: 'arch-l4-isolation',
    label: '权限隔离',
    kind: 'guard',
  },
  {
    id: 'e-l3c-l4d',
    source: 'arch-l3-mcp',
    target: 'arch-l4-frontend',
    label: '流式呈现',
    kind: 'primary',
  },

  // L4 安全守卫链
  {
    id: 'e-l4a-l4b-guard',
    source: 'arch-l4-proposal',
    target: 'arch-l4-cas',
    kind: 'guard',
  },
  {
    id: 'e-l4b-l4c-guard',
    source: 'arch-l4-cas',
    target: 'arch-l4-isolation',
    kind: 'guard',
  },
  {
    id: 'e-l4c-l4d-guard',
    source: 'arch-l4-isolation',
    target: 'arch-l4-frontend',
    kind: 'guard',
  },
] as const;
