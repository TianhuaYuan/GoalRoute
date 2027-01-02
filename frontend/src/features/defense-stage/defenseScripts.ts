export type DefenseStageTab = 'teleprompter' | 'architecture' | 'qa';

export type DefenseNavigateHandler = (space: string, tab?: string) => void;

export type DefenseThemeMode = 'dark' | 'light';

export type QaCategory = '架构创新' | '算法与数学' | '安全与并发' | '产品与工程';

export interface DefenseActScript {
  id: string;
  actNumber: number;
  timeRange: string;
  durationSeconds: number;
  title: string;
  subtitle: string;
  hookQuote: string;
  liveSteps: readonly [string, string, string];
  fallbackPlan: string;
  targetSpace: string;
  targetTab?: string;
  targetLabel: string;
  accent: 'amber' | 'ai' | 'emerald' | 'cyan' | 'rose';
}

export interface ArchLayerMeta {
  layer: 1 | 2 | 3 | 4;
  code: string;
  title: string;
  subtitle: string;
  accent: 'cyan' | 'ai' | 'emerald' | 'amber';
}

export interface ArchNodeSpec {
  id: string;
  layer: 1 | 2 | 3 | 4;
  title: string;
  subtitle: string;
  badge: string;
  thesisModule: string;
  sourcePaths: readonly string[];
  metrics: readonly { label: string; value: string }[];
  defenseNote: string;
  targetSpace: string;
  targetTab?: string;
  targetLabel: string;
  position: { x: number; y: number };
}

export interface ArchEdgeSpec {
  id: string;
  source: string;
  target: string;
  label?: string;
  kind: 'primary' | 'feedback' | 'guard';
}

export interface JudgeQaItem {
  id: string;
  number: number;
  category: QaCategory;
  question: string;
  keywords: readonly string[];
  quickAnswer15s: string;
  deepDiveBullets: readonly string[];
  evidenceMetrics: readonly { label: string; value: string }[];
  thesisRef: string;
  targetSpace: string;
  targetTab?: string;
  targetLabel: string;
}

export const DEFENSE_ACTS: readonly DefenseActScript[] = [
  {
    id: 'act-1-assistant',
    actNumber: 1,
    timeRange: '0:00–0:30',
    durationSeconds: 30,
    title: '痛点破局与个人助手一句话自主编排',
    subtitle: '从多目标失控到受控于工程规则的规划入口',
    hookQuote:
      '各位评委老师好，GoalRoute 不是简单的对话套壳，而是把大语言模型放进严格控制链的个人目标规划与执行系统——现在用一句话现场把多目标任务拆解并编排出来。',
    liveSteps: [
      '在空间 1「个人助手」输入框输入复合诉求：“未来两周同时推进毕设论文定稿、刷完高频算法题与雅思口语练习，每周总投入不超过 18 小时”。',
      '展示系统自动读取已有目标与今日聚焦快照，按阶段里程碑、工时预算与完成标准生成结构化待审阅草案。',
      '点出核心设计原则：智能体只负责理解意图与提出变更建议，不经核验绝不直接改写个人业务数据。',
    ],
    fallbackPlan:
      '若现场网络波动导致外部模型响应偏慢，直接点击输入框下方的预设演示指令，系统自动切至本地确定性规划兜底引擎，1 秒内产出同源可执行草案继续演示。',
    targetSpace: 'today',
    targetTab: 'assistant',
    targetLabel: '跳转空间 1 · 个人助手',
    accent: 'amber',
  },
  {
    id: 'act-2-sandbox',
    actNumber: 2,
    timeRange: '0:30–1:00',
    durationSeconds: 30,
    title: '时间坍缩沙盘、红线冲突解套与玻璃透视',
    subtitle: 'OR-Tools CP-SAT 精确求解替代纯提示词拍脑袋排期',
    hookQuote:
      '纯大模型排期最容易出现周工时超载和任务撞车；我们用 OR-Tools CP-SAT 求解器配合红线冲突核诊断，毫秒级找出矛盾根因并一键解套，按 Shift+X 还能直接透视底层逻辑。',
    liveSteps: [
      '在排期沙盘中拉低单周可用工时至超载区间，触发红线冲突诊断，向评委指出系统精准锁定的最小冲突约束集合。',
      '点击系统推荐的松弛方案（延后低优子任务或平滑跨周负荷），瞬间重新收敛出稳健、均衡、冲刺三套可行排期。',
      '按下 Shift+X 唤起玻璃透视层停留 3 秒，直观展示背后的约束规则与毫秒级求解耗时后关闭透视。',
    ],
    fallbackPlan:
      '若现场拖拽滑块未及时触发无解状态，直接点击沙盘内置的“载入工时超载场景”按钮，即可稳定复现红线冲突核诊断与一键松弛解套全过程。',
    targetSpace: 'studio',
    targetTab: 'sandbox',
    targetLabel: '跳转空间 2 · 时间坍缩沙盘',
    accent: 'cyan',
  },
  {
    id: 'act-3-diff',
    actNumber: 3,
    timeRange: '1:00–1:30',
    durationSeconds: 30,
    title: '四专家圆桌对抗与安全确认单原子落库',
    subtitle: '先审后写、CAS 乐观锁与已完成任务 100% 不可变证明',
    hookQuote:
      '任何 AI 方案生效前都要先经过四专家圆桌的交叉对抗审查，再生成逐条比对的安全确认单——借助版本乐观锁与单事务校验，已完成的任务记录永远百分之百不可破坏。',
    liveSteps: [
      '打开四专家圆桌评议卡片，展示排期风险审查与执行教练拦截掉的隐性工时过载与依赖倒挂问题。',
      '切换到安全确认单对比变更前后的结构化差异，重点指认“已完成任务受保护”校验标记与版本乐观锁状态。',
      '点击“确认并安全应用”，演示单事务原子落库并自动写入审计时间线，随时支持安全回溯。',
    ],
    fallbackPlan:
      '若演示前已提交当前待确认草案，直接点击确认单右上角“载入示范变更单”或切换到审计时间线历史快照，依然可以完整呈现 Diff 审核与不可变保护证明。',
    targetSpace: 'studio',
    targetTab: 'diff',
    targetLabel: '跳转空间 2 · 圆桌与安全确认单',
    accent: 'emerald',
  },
  {
    id: 'act-4-notebook',
    actNumber: 4,
    timeRange: '1:30–2:00',
    durationSeconds: 30,
    title: '概念图谱、双人中文语音播客与 SM-2 记忆卡',
    subtitle: '把“排得出来”进一步推进到“学得进去、记得牢固”',
    hookQuote:
      '学习型目标延期往往卡在难点没消化；我们在副脑空间集成概念图谱、双人中文伴学播客与 SM-2 记忆卡，帮用户直接听懂难点并把复习节点回写进日程。',
    liveSteps: [
      '在概念图谱中点选当前薄弱知识点，展示概念之间的前置依赖以及对应目标任务的掌握进度。',
      '点击播放双人中文伴学播客 6 至 8 秒，让评委现场听见围绕当前学习难点的自然双人对谈讲解。',
      '切到 SM-2 间隔复习卡片完成一次掌握度自评，展示系统按遗忘曲线动态重算下次复习时间。',
    ],
    fallbackPlan:
      '若答辩教室电脑未接外放音响或现场静音，开启播客面板的“双人逐句字幕跟读”视图配合高亮进度条讲解，随后直接演示 SM-2 评分与复习排期联动。',
    targetSpace: 'agent-hub',
    targetTab: 'sm2',
    targetLabel: '跳转空间 3 · 伴学播客与记忆卡',
    accent: 'ai',
  },
  {
    id: 'act-5-china-hub',
    actNumber: 5,
    timeRange: '2:00–2:30',
    durationSeconds: 30,
    title: '文档与网课三秒变计划及微信锁屏实时联动',
    subtitle: '贴合中文日常学习流的无痛投喂与多端闭环',
    hookQuote:
      '日常学习资料散落在开题 Word 文档、B 站网课和微信消息里；拖进文档或贴入视频链接 3 秒就能生成结构化清单，还能和微信与手机锁屏推送实时双向确认。',
    liveSteps: [
      '将开题报告 .docx 文档拖入采集区或点击 B 站网课示例链接，3 秒自动提取章节目录与估时计划。',
      '切换到微信与移动端联动面板，展示临期任务自动生成的手机锁屏提醒预览与微信助手卡片。',
      '在微信模拟通道发送确认口令，现场演示移动端授权通过审批门禁后秒级同步回桌面日程。',
    ],
    fallbackPlan:
      '若现场不便打开系统文件弹窗，直接点击投喂区预设的“一键载入开题报告样例”与“触发模拟微信确认”按钮，离线环境也能 3 秒跑通全流程。',
    targetSpace: 'agent-hub',
    targetTab: 'wechat',
    targetLabel: '跳转空间 3 · 微信与文档投喂',
    accent: 'rose',
  },
  {
    id: 'act-6-benchmark',
    actNumber: 6,
    timeRange: '2:30–3:00',
    durationSeconds: 30,
    title: '论文同源 A/B 实测对比台与开放生态收尾',
    subtitle: '以可复现定量指标与双向 MCP / 本地知识库闭环定音',
    hookQuote:
      '最后用论文同源 A/B 实测数据收尾：相比纯提示词大模型，我们的神经符号架构实现周容量零违约与已完成任务全保留，并开放双向 MCP 与本地 Obsidian 知识库同步。',
    liveSteps: [
      '展示 A/B 实测对比台核心数据：结构合法率、周工时零违约率、已完成任务 100% 保留率及毫秒级求解耗时。',
      '指向双向开放 MCP 工具接入与 Obsidian 本地笔记同步状态，说明系统数据开放、拒绝平台锁定。',
      '用 5 秒沉稳收束：“以上就是 GoalRoute 4.0 从受控规划、精确求解到认知伴学的完整闭环，请各位评委老师批评指正。”',
    ],
    fallbackPlan:
      '若此时倒计时仅剩最后 8 秒，直接口播最核心的三组量化对比指标（18ms 求解、0 容量违约、100% 已完成保护）完成收尾，把协议与架构细节留给评委 Q&A 环节展示。',
    targetSpace: 'lab',
    targetTab: 'benchmark',
    targetLabel: '跳转空间 4 · A/B 对比实验室',
    accent: 'amber',
  },
] as const;

export const DEFENSE_TOTAL_SECONDS = DEFENSE_ACTS.reduce(
  (sum, act) => sum + act.durationSeconds,
  0,
);

export { ARCH_EDGES, ARCH_LAYERS, ARCH_NODES } from './architectureData';
export { JUDGE_QA_ITEMS } from './qaData';
