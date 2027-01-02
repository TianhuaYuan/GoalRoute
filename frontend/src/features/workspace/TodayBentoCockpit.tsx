import { useEffect, useMemo, useState } from 'react';
import dayjs from 'dayjs';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Brain,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  CornerDownLeft,
  Flag,
  Flame,
  FolderKanban,
  Plus,
  ShieldAlert,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { dismissPatrolAlert, getCognitiveProfile, getPatrolAlerts } from '../../api/client';
import type { CognitiveProfileDto, PatrolAlertDto } from '../../api/types20';
import { useImeGuard } from '../../shared/hooks/useImeGuard';
import { GR_SPRINGS } from '../../shared/motion/motionTokens';
import { GlowCard, ObsidianAiButton, SlidingNumber, SmoothCollapse } from '../../shared/motion/Primitives';
import type { TaskStatus } from '../../types';
import { addDays, todayISO } from '../../utils/due';
import type { V2GoalSummary, V2ProposalItem, V2TaskItem } from './demoData';
import type { AgentHubTab, GlassboxStudioView } from './slotRegistry';

export interface QuickCapturePayload {
  title: string;
  rawText: string;
  dueDate: string;
  plannedMinutes: number;
  goalId: string | null;
  priority: '高' | '中' | '低';
}

export type ParsedTokenKind = 'date' | 'duration' | 'goal' | 'priority';

export interface ParsedNaturalTask {
  cleanTitle: string;
  dueDate: string | null;
  dueLabel: string | null;
  plannedMinutes: number | null;
  durationLabel: string | null;
  goalId: string | null;
  goalLabel: string | null;
  priority: '高' | '中' | '低' | null;
  priorityLabel: string | null;
}

const WEEKDAY_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;
const WEEKDAY_CHAR_TO_NUM: Record<string, number> = {
  日: 0,
  天: 0,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
};

const PATROL_RULE_LABELS: Record<string, string> = {
  STALE_GOAL: '目标停滞',
  DEADLINE_RISK: '截止风险',
  BLOCKED_CASCADE: '受阻级联',
  CROSS_GOAL_OVERLOAD: '跨目标过载',
  CHRONIC_DEFERRAL: '大块推迟',
};

function formatPatrolRuleLabel(ruleCode: string): string {
  return PATROL_RULE_LABELS[ruleCode] ?? ruleCode;
}

const GOAL_RING_STROKES = [
  'var(--gr-cyan, var(--gr-accent))',
  'var(--gr-ai, var(--gr-violet))',
  'var(--gr-success)',
  'var(--gr-warning)',
  'var(--gr-danger)',
] as const;

const STATUS_META: Record<TaskStatus, { label: string; color: string; bg: string; dot: string }> = {
  TODO: {
    label: '待办',
    color: 'var(--gr-text-secondary)',
    bg: 'var(--gr-surface-subtle)',
    dot: 'var(--gr-text-muted)',
  },
  IN_PROGRESS: {
    label: '进行中',
    color: 'var(--gr-accent-ink)',
    bg: 'var(--gr-accent-soft)',
    dot: 'var(--gr-cyan, var(--gr-accent))',
  },
  BLOCKED: {
    label: '受阻',
    color: 'var(--gr-danger)',
    bg: 'var(--gr-danger-soft)',
    dot: 'var(--gr-danger)',
  },
  COMPLETED: {
    label: '已完成',
    color: 'var(--gr-success)',
    bg: 'var(--gr-success-soft)',
    dot: 'var(--gr-success)',
  },
};

function resolveWeekdayIso(baseIso: string, targetDow: number, forceNextWeek: boolean): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const currentDow = new Date(Date.UTC(y, (m || 1) - 1, d || 1)).getUTCDay();
  let delta = (targetDow - currentDow + 7) % 7;
  if (forceNextWeek) {
    delta = delta === 0 ? 7 : delta + 7;
  } else if (delta === 0) {
    delta = 7;
  }
  return addDays(baseIso, delta);
}

/**
 * 纯前端 < 5ms 规则解析器：提取日期、工时、#目标、!优先级，支持单令牌 `×` 撤销误识别。
 */
export function parseNaturalTaskInput(
  rawText: string,
  goals: V2GoalSummary[],
  ignoredKinds: ReadonlySet<ParsedTokenKind> = new Set(),
  baseIso: string = todayISO(),
): ParsedNaturalTask {
  let working = rawText;
  let dueDate: string | null = null;
  let dueLabel: string | null = null;
  let plannedMinutes: number | null = null;
  let durationLabel: string | null = null;
  let goalId: string | null = null;
  let goalLabel: string | null = null;
  let priority: '高' | '中' | '低' | null = null;
  let priorityLabel: string | null = null;

  if (!ignoredKinds.has('duration')) {
    const durMatch = working.match(/(?:^|\s)(~?\d+(?:\.\d+)?)\s*(分钟|分|小时|h|hr|m|min)(?=$|\s|[，。,!！#])/i);
    if (durMatch) {
      const num = parseFloat(durMatch[1].replace(/^~/, ''));
      const unit = durMatch[2].toLowerCase();
      if (Number.isFinite(num) && num > 0) {
        const isHour = unit === 'h' || unit === 'hr' || unit === '小时';
        plannedMinutes = Math.max(5, Math.min(600, Math.round(isHour ? num * 60 : num)));
        durationLabel = isHour ? `${num} 小时 (${plannedMinutes}m)` : `${plannedMinutes} 分钟`;
        working = working.replace(durMatch[0], ' ');
      }
    }
  }

  if (!ignoredKinds.has('goal')) {
    const goalMatch = working.match(/(?:^|\s)#([^\s#，。,!！]+)/);
    if (goalMatch) {
      const query = goalMatch[1].trim();
      const matched = goals.find(
        (g) =>
          g.title.toLowerCase().includes(query.toLowerCase()) ||
          g.category.toLowerCase().includes(query.toLowerCase()),
      );
      goalId = matched?.id ?? null;
      goalLabel = matched ? matched.title : `#${query}`;
      working = working.replace(goalMatch[0], ' ');
    }
  }

  if (!ignoredKinds.has('priority')) {
    const prioMatch = working.match(/(?:^|\s)(![高中低紧急]|!!|\bp[123]\b)(?=$|\s|[，。,#])/i);
    if (prioMatch) {
      const token = prioMatch[1].toLowerCase();
      if (token === '!高' || token === '!紧急' || token === '!!' || token === 'p1') {
        priority = '高';
        priorityLabel = '高优先级';
      } else if (token === '!低' || token === 'p3') {
        priority = '低';
        priorityLabel = '低优先级';
      } else {
        priority = '中';
        priorityLabel = '中优先级';
      }
      working = working.replace(prioMatch[0], ' ');
    }
  }

  if (!ignoredKinds.has('date')) {
    const isoMatch = working.match(/(?:^|\s)(\d{4}-\d{2}-\d{2})(?=$|\s|[，。,!！#])/);
    const mdMatch = working.match(/(?:^|\s)(\d{1,2})月(\d{1,2})[日号]?(?:前)?(?=$|\s|[，。,!！#])/);
    const relMatch = working.match(/(?:^|\s)(今天|今日|明天|明日|后天|tmr)(?:前)?(?=$|\s|[，。,!！#])/i);
    const weekMatch = working.match(/(?:^|\s)(下)?(?:本)?(?:周|星期)([一二三四五六日天])(?:前)?(?=$|\s|[，。,!！#])/);

    if (isoMatch) {
      dueDate = isoMatch[1];
      dueLabel = dueDate.slice(5).replace('-', '/');
      working = working.replace(isoMatch[0], ' ');
    } else if (mdMatch) {
      const year = Number(baseIso.slice(0, 4));
      const month = String(Math.min(12, Math.max(1, Number(mdMatch[1])))).padStart(2, '0');
      const day = String(Math.min(31, Math.max(1, Number(mdMatch[2])))).padStart(2, '0');
      dueDate = `${year}-${month}-${day}`;
      dueLabel = `${Number(month)}月${Number(day)}日`;
      working = working.replace(mdMatch[0], ' ');
    } else if (relMatch) {
      const word = relMatch[1].toLowerCase();
      if (word === '今天' || word === '今日') {
        dueDate = baseIso;
        dueLabel = `今天 (${baseIso.slice(5).replace('-', '/')})`;
      } else if (word === '明天' || word === '明日' || word === 'tmr') {
        dueDate = addDays(baseIso, 1);
        dueLabel = `明天 (${dueDate.slice(5).replace('-', '/')})`;
      } else {
        dueDate = addDays(baseIso, 2);
        dueLabel = `后天 (${dueDate.slice(5).replace('-', '/')})`;
      }
      working = working.replace(relMatch[0], ' ');
    } else if (weekMatch) {
      const forceNext = Boolean(weekMatch[1]);
      const dow = WEEKDAY_CHAR_TO_NUM[weekMatch[2]];
      if (dow !== undefined) {
        dueDate = resolveWeekdayIso(baseIso, dow, forceNext);
        dueLabel = `${forceNext ? '下' : ''}周${weekMatch[2]} (${dueDate.slice(5).replace('-', '/')})`;
        working = working.replace(weekMatch[0], ' ');
      }
    }
  }

  return {
    cleanTitle: working.replace(/\s+/g, ' ').trim(),
    dueDate,
    dueLabel,
    plannedMinutes,
    durationLabel,
    goalId,
    goalLabel,
    priority,
    priorityLabel,
  };
}

function formatChineseTodayHeader(now: Date = new Date()): { dateLine: string; greeting: string } {
  const d = dayjs(now);
  const weekday = WEEKDAY_CN[d.day()];
  const dateLine = `${d.year()}年${d.month() + 1}月${d.date()}日 · ${weekday}`;
  const hour = d.hour();
  const greeting =
    hour < 9 ? '清晨专注窗口' : hour < 12 ? '上午推进节奏' : hour < 18 ? '下午核心推进' : '晚间收敛与复盘';
  return { dateLine, greeting };
}

function formatShortDate(iso: string): string {
  return iso.length >= 10 ? iso.slice(5).replace('-', '/') : iso;
}

function pickNorthStarTask(tasks: V2TaskItem[]): V2TaskItem | null {
  const active = tasks.filter((t) => t.status !== 'COMPLETED');
  if (active.length === 0) return null;
  const score = (task: V2TaskItem): number => {
    let value = 0;
    if (task.status === 'IN_PROGRESS') value += 50;
    if (task.status === 'BLOCKED') value += 42;
    if (task.dueBadge === 'overdue') value += 35;
    if (task.dueBadge === 'today') value += 28;
    if (task.dueBadge === 'soon') value += 12;
    return value;
  };
  return [...active].sort((a, b) => score(b) - score(a) || a.dueDate.localeCompare(b.dueDate))[0];
}

export interface TodayBentoCockpitProps {
  goals: V2GoalSummary[];
  tasks: V2TaskItem[];
  proposal: V2ProposalItem;
  selectedTaskId: string | null;
  dark: boolean;
  canQuickAdd: boolean;
  alerts?: PatrolAlertDto[];
  cognitiveProfile?: CognitiveProfileDto | null;
  onDismissAlert?: (alertId: string) => void;
  onSelectTask: (taskId: string) => void;
  onToggleComplete: (taskId: string) => void;
  onSelectGoal: (goalId: string) => void;
  onOpenRouteProposal: (goalId?: string) => void;
  onQuickCapture?: (payload: QuickCapturePayload) => void;
  onSendToCopilot?: (text: string, task?: V2TaskItem) => void;
  onOpenStudio?: (view: GlassboxStudioView, goalId?: string) => void;
  onOpenAgentHub?: (tab: AgentHubTab) => void;
  onOpenFrictionBreaker?: (task: V2TaskItem) => void;
  onCreateGoal?: () => void;
  onSeedDemoData?: () => void;
}

const KEYCAP_CLASS = 'gr-kbd gr-v2-mono text-[10px]';

export function TodayBentoCockpit({
  goals,
  tasks,
  proposal,
  selectedTaskId,
  canQuickAdd,
  alerts: externalAlerts,
  cognitiveProfile: externalProfile,
  onDismissAlert: externalDismissAlert,
  onSelectTask,
  onToggleComplete,
  onSelectGoal,
  onOpenRouteProposal,
  onQuickCapture,
  onSendToCopilot,
  onOpenStudio,
  onOpenAgentHub,
  onOpenFrictionBreaker,
  onCreateGoal,
  onSeedDemoData,
}: TodayBentoCockpitProps) {
  const { isImeEvent, onCompositionStart, onCompositionEnd } = useImeGuard();
  const [captureText, setCaptureText] = useState('');
  const [ignoredKinds, setIgnoredKinds] = useState<Set<ParsedTokenKind>>(() => new Set());
  const [showCompleted, setShowCompleted] = useState(false);

  const [localAlerts, setLocalAlerts] = useState<PatrolAlertDto[]>([]);
  const [localProfile, setLocalProfile] = useState<CognitiveProfileDto | null>(null);
  const [dismissingId, setDismissingId] = useState<string | null>(null);

  useEffect(() => {
    if (externalAlerts !== undefined) return;
    let alive = true;
    void getPatrolAlerts(true)
      .then((res) => {
        if (alive) setLocalAlerts(res.items.filter((item) => item.status === 'OPEN'));
      })
      .catch(() => {
        // 离线兜底保持静默
      });
    return () => {
      alive = false;
    };
  }, [externalAlerts]);

  useEffect(() => {
    if (externalProfile !== undefined) return;
    let alive = true;
    void getCognitiveProfile()
      .then((res) => {
        if (alive) setLocalProfile(res);
      })
      .catch(() => {
        // 离线兜底保持静默
      });
    return () => {
      alive = false;
    };
  }, [externalProfile]);

  const alerts = externalAlerts ?? localAlerts;
  const openAlerts = useMemo(() => alerts.filter((a) => a.status === 'OPEN'), [alerts]);
  const cognitiveProfile = externalProfile ?? localProfile;

  const { dateLine, greeting } = useMemo(() => formatChineseTodayHeader(), []);
  const today = useMemo(() => todayISO(), []);
  const parsed = useMemo(
    () => parseNaturalTaskInput(captureText, goals, ignoredKinds, today),
    [captureText, goals, ignoredKinds, today],
  );

  const goalMap = useMemo(() => new Map(goals.map((g) => [g.id, g])), [goals]);
  const heroTask = useMemo(() => pickNorthStarTask(tasks), [tasks]);
  const attentionTasks = useMemo(
    () => tasks.filter((t) => t.status !== 'COMPLETED' && (t.status === 'BLOCKED' || t.dueBadge === 'overdue')),
    [tasks],
  );
  const activeQueue = useMemo(
    () => tasks.filter((t) => t.status !== 'COMPLETED' && !attentionTasks.some((a) => a.id === t.id)),
    [tasks, attentionTasks],
  );
  const completedTasks = useMemo(() => tasks.filter((t) => t.status === 'COMPLETED'), [tasks]);

  const weeklyStats = useMemo(() => {
    const totalCapacity = goals.reduce((sum, g) => sum + (g.weeklyCapacityMinutes || 240), 0) || 240;
    const totalPlanned = tasks
      .filter((t) => t.status !== 'COMPLETED')
      .reduce((sum, t) => sum + t.plannedMinutes, 0);
    const ratio = Math.min(140, Math.round((totalPlanned / totalCapacity) * 100));
    return { totalCapacity, totalPlanned, ratio };
  }, [goals, tasks]);

  const hasAnyToken = Boolean(
    parsed.dueDate || parsed.plannedMinutes || parsed.goalLabel || parsed.priority,
  );

  const dismissTokenKind = (kind: ParsedTokenKind) => {
    setIgnoredKinds((prev) => {
      const next = new Set(prev);
      next.add(kind);
      return next;
    });
  };

  const handleCaptureChange = (value: string) => {
    setCaptureText(value);
    if (!value.trim()) {
      setIgnoredKinds(new Set());
    }
  };

  const submitCapture = () => {
    const title = parsed.cleanTitle || captureText.trim();
    if (!title) return;
    if (onQuickCapture) {
      onQuickCapture({
        title,
        rawText: captureText.trim(),
        dueDate: parsed.dueDate ?? addDays(today, 2),
        plannedMinutes: parsed.plannedMinutes ?? 45,
        goalId: parsed.goalId ?? goals[0]?.id ?? null,
        priority: parsed.priority ?? '中',
      });
    }
    setCaptureText('');
    setIgnoredKinds(new Set());
  };

  const submitToCopilot = () => {
    const clean = captureText.trim();
    if (!clean) return;
    onSendToCopilot?.(clean);
    setCaptureText('');
    setIgnoredKinds(new Set());
  };

  const handleDismissAlert = async (alertId: string) => {
    if (dismissingId) return;
    setDismissingId(alertId);
    try {
      if (externalDismissAlert) {
        externalDismissAlert(alertId);
      } else {
        await dismissPatrolAlert(alertId);
        setLocalAlerts((prev) => prev.filter((item) => item.alertId !== alertId));
      }
    } finally {
      setDismissingId(null);
    }
  };

  const handleAlertAction = (alert: PatrolAlertDto) => {
    const actionType = alert.suggestedAction?.type;
    const payload = (alert.suggestedAction?.payload ?? {}) as Record<string, unknown>;
    if (actionType === 'open_simulator') {
      onOpenStudio?.('sandbox', alert.goalId ?? undefined);
      return;
    }
    if (actionType === 'friction_break') {
      const targetTaskId = typeof payload.taskId === 'string' ? payload.taskId : null;
      const candidate =
        (targetTaskId ? tasks.find((t) => t.id === targetTaskId) : null) ??
        tasks.find((t) => t.status === 'BLOCKED') ??
        heroTask;
      if (candidate) {
        onOpenFrictionBreaker ? onOpenFrictionBreaker(candidate) : onSelectTask(candidate.id);
        return;
      }
    }
    if (actionType === 'plan_review') {
      onOpenRouteProposal(alert.goalId ?? undefined);
      return;
    }
    if (alert.goalId && goals.some((g) => g.id === alert.goalId)) {
      onSelectGoal(alert.goalId);
      return;
    }
    onOpenAgentHub?.('cognitive');
  };

  const heroProgressPct = heroTask
    ? Math.min(100, Math.round((heroTask.actualMinutes / Math.max(1, heroTask.plannedMinutes)) * 100))
    : 0;

  const renderTaskRow = (task: V2TaskItem) => {
    const st = STATUS_META[task.status];
    const isSelected = selectedTaskId === task.id;
    const isCompleted = task.status === 'COMPLETED';
    const goal = goalMap.get(task.goalId);
    return (
      <div
        key={task.id}
        role="button"
        tabIndex={0}
        onClick={() => onSelectTask(task.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectTask(task.id);
          }
        }}
        className={`group relative flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
          isSelected ? 'bg-[var(--gr-accent-soft)]' : 'hover:bg-[var(--gr-row-hover)]'
        }`}
      >
        {isSelected && (
          <span
            aria-hidden="true"
            className="absolute bottom-2 left-0 top-2 w-[2.5px] rounded-r-full bg-[var(--gr-cyan,var(--gr-accent))]"
          />
        )}
        <div className="flex min-w-0 items-center gap-3">
          <motion.button
            type="button"
            whileTap={{ scale: 0.86 }}
            transition={GR_SPRINGS.tactilePop}
            onClick={(e) => {
              e.stopPropagation();
              onToggleComplete(task.id);
            }}
            aria-label={isCompleted ? `标记「${task.title}」为未完成` : `标记「${task.title}」为已完成`}
            className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-colors"
            style={{
              backgroundColor: isCompleted ? 'var(--gr-success)' : 'transparent',
              border: `1.5px solid ${st.dot}`,
              color: 'var(--gr-on-accent)',
            }}
          >
            {isCompleted && <Check className="h-2.5 w-2.5 stroke-[3]" />}
          </motion.button>
          <div className="min-w-0">
            <p
              className={`truncate text-[13.5px] font-medium leading-snug ${
                isCompleted ? 'text-[var(--gr-text-muted)] line-through' : 'text-[var(--gr-text)]'
              }`}
            >
              {task.title}
            </p>
            <p className="gr-v2-nums mt-0.5 truncate text-[11.5px] text-[var(--gr-text-muted)]">
              {goal?.title ?? task.stageTitle} · {task.plannedMinutes} 分钟
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span
            className="gr-v2-nums rounded-[var(--gr-r-xs)] px-2 py-0.5 text-[11px] font-medium"
            style={{ color: st.color, backgroundColor: st.bg }}
          >
            {task.status === 'BLOCKED' || task.dueBadge === 'overdue' ? st.label : formatShortDate(task.dueDate)}
          </span>
          <ArrowUpRight className="h-3.5 w-3.5 text-[var(--gr-text-muted)] opacity-0 transition-opacity group-hover:opacity-100" />
        </div>
      </div>
    );
  };

  return (
    <div className="gr-v2-scroll gr-director-pad h-full overflow-y-auto px-4 py-6 sm:px-8 sm:py-7">
      <div className="@container mx-auto max-w-[1180px] space-y-6">
        {/* Dynamic Today Header + Weekly Load Micro-Bar */}
        <header className="flex flex-col gap-4 @2xl:flex-row @2xl:items-end @2xl:justify-between">
          <div className="space-y-1">
            <div className="gr-v2-nums flex flex-wrap items-center gap-2 text-[11.5px] font-medium text-[var(--gr-text-muted)]">
              <span>{dateLine}</span>
              <span aria-hidden="true">·</span>
              <span className="text-[var(--gr-text-secondary)]">{greeting}</span>
            </div>
            <h1 className="text-[26px] font-semibold leading-[1.1] tracking-[-0.03em] text-[var(--gr-text)] sm:text-[28px]">
              今日驾驶舱
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {proposal.status === 'PENDING_REVIEW' && (
              <button
                type="button"
                onClick={() => onOpenRouteProposal(proposal.goalId)}
                className="inline-flex items-center gap-1.5 rounded-[var(--gr-r-md)] border border-[var(--gr-cyan-border,var(--gr-border-strong))] bg-[var(--gr-accent-soft)] px-3 py-1.5 text-[12px] font-medium text-[var(--gr-accent-ink)] transition-colors hover:bg-[var(--gr-accent)] hover:text-[var(--gr-on-accent)]"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>有 1 份排期调整方案待审阅</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            )}

            <div className="gr-surface-card min-w-[204px] space-y-2 rounded-[var(--gr-r-md)] px-3.5 py-2.5">
              <div className="flex items-baseline justify-between gap-4">
                <span className="text-[10.5px] font-medium uppercase tracking-[0.06em] text-[var(--gr-text-muted)]">
                  周组合负荷
                </span>
                <div className="gr-v2-nums flex items-baseline gap-2">
                  <span className="text-[12px] font-medium text-[var(--gr-text-secondary)]">
                    {weeklyStats.totalPlanned} / {weeklyStats.totalCapacity}m
                  </span>
                  <span className="gr-v2-mono text-[12.5px] font-semibold text-[var(--gr-text)]">
                    <SlidingNumber value={weeklyStats.ratio} suffix="%" />
                  </span>
                </div>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--gr-surface-subtle)]">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.min(100, weeklyStats.ratio)}%`,
                    backgroundColor:
                      weeklyStats.ratio > 100
                        ? 'var(--gr-danger)'
                        : weeklyStats.ratio >= 80
                          ? 'var(--gr-warning)'
                          : 'var(--gr-cyan, var(--gr-accent))',
                  }}
                />
              </div>
            </div>
          </div>
        </header>

        {/* Zero-Form Natural Language Quick Capture Slot (Kokonut / prompt-kit unified rounded-2xl) */}
        <section
          aria-label="自然语言速记捕获栏"
          className="gr-surface-card overflow-hidden rounded-2xl transition-[border-color,box-shadow] duration-150 focus-within:border-[var(--gr-cyan-border,var(--gr-accent))] focus-within:shadow-[0_0_0_3px_var(--gr-cyan-soft,var(--gr-accent-soft))]"
        >
          <div className="flex items-center gap-3 px-4 pb-2.5 pt-3.5">
            <Sparkles className="h-4 w-4 shrink-0 text-[var(--gr-cyan,var(--gr-accent))]" />
            <input
              type="text"
              value={captureText}
              onChange={(e) => handleCaptureChange(e.target.value)}
              onCompositionStart={onCompositionStart}
              onCompositionEnd={onCompositionEnd}
              onKeyDown={(e) => {
                if (isImeEvent(e)) return;
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  submitToCopilot();
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  submitCapture();
                }
              }}
              placeholder="一句话速记行动，如：补齐并发冲突单测 周五 ~45m #Python !高…"
              className="w-full bg-transparent text-[14.5px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] outline-none focus-visible:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--gr-border)] bg-[var(--gr-surface-subtle)]/45 px-3.5 py-2">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-[11.5px]">
              {hasAnyToken ? (
                <>
                  {parsed.dueLabel && (
                    <span className="inline-flex items-center gap-1 rounded-[var(--gr-r-xs)] bg-[var(--gr-warning-soft)] px-2 py-0.5 font-medium text-[var(--gr-warning)]">
                      <Calendar className="h-3 w-3" />
                      <span>{parsed.dueLabel}</span>
                      <button
                        type="button"
                        onClick={() => dismissTokenKind('date')}
                        aria-label="撤销日期识别"
                        className="ml-0.5 rounded p-0.5 hover:bg-black/15"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  )}
                  {parsed.durationLabel && (
                    <span className="inline-flex items-center gap-1 rounded-[var(--gr-r-xs)] bg-[var(--gr-accent-soft)] px-2 py-0.5 font-medium text-[var(--gr-accent-ink)]">
                      <Clock className="h-3 w-3" />
                      <span>{parsed.durationLabel}</span>
                      <button
                        type="button"
                        onClick={() => dismissTokenKind('duration')}
                        aria-label="撤销工时识别"
                        className="ml-0.5 rounded p-0.5 hover:bg-black/15"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  )}
                  {parsed.goalLabel && (
                    <span className="inline-flex items-center gap-1 rounded-[var(--gr-r-xs)] bg-[var(--gr-violet-soft)] px-2 py-0.5 font-medium text-[var(--gr-violet)]">
                      <FolderKanban className="h-3 w-3" />
                      <span className="max-w-[180px] truncate">{parsed.goalLabel}</span>
                      <button
                        type="button"
                        onClick={() => dismissTokenKind('goal')}
                        aria-label="撤销目标识别"
                        className="ml-0.5 rounded p-0.5 hover:bg-black/15"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  )}
                  {parsed.priorityLabel && (
                    <span className="inline-flex items-center gap-1 rounded-[var(--gr-r-xs)] bg-[var(--gr-danger-soft)] px-2 py-0.5 font-medium text-[var(--gr-danger)]">
                      <Flag className="h-3 w-3" />
                      <span>{parsed.priorityLabel}</span>
                      <button
                        type="button"
                        onClick={() => dismissTokenKind('priority')}
                        aria-label="撤销优先级识别"
                        className="ml-0.5 rounded p-0.5 hover:bg-black/15"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  )}
                </>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--gr-text-muted)]">
                  <span>支持自然语言实时解析：</span>
                  {['明天 / 周五', '~45m / 1.5h', '#目标名', '!高'].map((hint) => (
                    <span
                      key={hint}
                      className="gr-v2-mono rounded-[5px] border border-[var(--gr-border)] px-1.5 py-0.5 text-[10.5px] text-[var(--gr-text-secondary)]"
                    >
                      {hint}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                disabled={!captureText.trim()}
                onClick={submitCapture}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-transparent bg-[var(--gr-text)] px-3.5 text-[12px] font-medium text-[var(--gr-bg)] transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:border-[var(--gr-border)] disabled:bg-[var(--gr-surface-subtle)] disabled:text-[var(--gr-text-muted)]"
              >
                <CornerDownLeft className="h-3 w-3" />
                <span>{canQuickAdd ? '回车直建' : '记入草案'}</span>
              </button>
              <ObsidianAiButton
                type="button"
                size="sm"
                disabled={!captureText.trim()}
                onClick={submitToCopilot}
                icon={<Sparkles className="h-3.5 w-3.5" />}
              >
                <span>唤起 AI</span>
                <span className="ml-1 inline-flex items-center gap-0.5">
                  <kbd className={KEYCAP_CLASS}>⌘</kbd>
                  <kbd className={KEYCAP_CLASS}>⏎</kbd>
                </span>
              </ObsidianAiButton>
            </div>
          </div>
        </section>

        {/* Asymmetric 12-Col Bento Grid (Generous breathing room, divide-y inside cards — zero box-in-box) */}
        <div className="grid grid-cols-1 gap-4 @3xl:grid-cols-12">
          {/* North Star Hero Card (7 cols, p-6 generous breathing space) */}
          <GlowCard
            glow={heroTask?.status === 'BLOCKED' ? 'ai' : 'cyan'}
            interactive
            className="flex flex-col justify-between rounded-[var(--gr-r-xl)] p-6 @3xl:col-span-7"
          >
            {heroTask ? (
              <>
                <div className="space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--gr-cyan,var(--gr-accent))]">
                      <Flame className="h-3.5 w-3.5" />
                      NORTH STAR · 今日最优先行动
                    </span>
                    <span
                      className="gr-v2-nums rounded-[var(--gr-r-xs)] px-2 py-0.5 text-[11px] font-medium"
                      style={{
                        color: STATUS_META[heroTask.status].color,
                        backgroundColor: STATUS_META[heroTask.status].bg,
                      }}
                    >
                      {STATUS_META[heroTask.status].label} · 截止 {formatShortDate(heroTask.dueDate)}
                    </span>
                  </div>

                  <div>
                    <p className="text-[12px] font-medium text-[var(--gr-text-muted)]">
                      {goalMap.get(heroTask.goalId)?.title ?? heroTask.stageTitle}
                    </p>
                    <h2 className="mt-1.5 text-[20px] font-semibold leading-[1.2] tracking-[-0.025em] text-[var(--gr-text)] sm:text-[22px]">
                      {heroTask.title}
                    </h2>
                  </div>

                  {/* Execution Context Strip: Acceptance Criteria + 3-Col Metadata Rail */}
                  <div className="space-y-3 pt-1">
                    <div className="rounded-r-[var(--gr-r-md)] border-l-2 border-[var(--gr-cyan,var(--gr-accent))] bg-[var(--gr-surface-subtle)]/55 px-3.5 py-2.5">
                      <span className="block text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--gr-text-muted)]">
                        完成标准
                      </span>
                      <p className="mt-1 text-[13px] leading-relaxed text-[var(--gr-text-secondary)]">
                        {heroTask.completionCriteria}
                      </p>
                    </div>

                    <dl className="grid grid-cols-3 divide-x divide-[var(--gr-border)] border-y border-[var(--gr-border)] py-2.5 text-[12px]">
                      <div className="min-w-0 pr-3">
                        <dt className="text-[10.5px] uppercase tracking-[0.05em] text-[var(--gr-text-muted)]">
                          所属阶段
                        </dt>
                        <dd className="mt-0.5 truncate font-medium text-[var(--gr-text)]">
                          {heroTask.stageTitle}
                        </dd>
                      </div>
                      <div className="min-w-0 px-3">
                        <dt className="text-[10.5px] uppercase tracking-[0.05em] text-[var(--gr-text-muted)]">
                          剩余估时
                        </dt>
                        <dd className="gr-v2-nums mt-0.5 font-medium text-[var(--gr-text)]">
                          {Math.max(0, heroTask.plannedMinutes - heroTask.actualMinutes)} / {heroTask.plannedMinutes}m
                        </dd>
                      </div>
                      <div className="min-w-0 pl-3">
                        <dt className="text-[10.5px] uppercase tracking-[0.05em] text-[var(--gr-text-muted)]">
                          目标归类
                        </dt>
                        <dd className="mt-0.5 truncate font-medium text-[var(--gr-text)]">
                          {goalMap.get(heroTask.goalId)?.category ?? '核心推进'}
                        </dd>
                      </div>
                    </dl>
                  </div>
                </div>

                <div className="mt-5 space-y-3.5">
                  <div className="space-y-1.5">
                    <div className="gr-v2-nums flex items-center justify-between text-[12px]">
                      <span className="text-[var(--gr-text-muted)]">
                        已投入 {heroTask.actualMinutes} / {heroTask.plannedMinutes} 分钟
                      </span>
                      <span className="text-[14px] font-semibold text-[var(--gr-text)]">
                        <SlidingNumber value={heroProgressPct} suffix="%" />
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--gr-surface-subtle)]">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.max(4, heroProgressPct)}%`,
                          background:
                            'linear-gradient(90deg, var(--gr-cyan, var(--gr-accent)), var(--gr-ai, var(--gr-violet)))',
                        }}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => onSelectTask(heroTask.id)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-[var(--gr-r-md)] bg-[var(--gr-accent)] px-4 text-[13px] font-medium text-[var(--gr-on-accent)] shadow-[var(--gr-shadow-control)] transition-colors hover:bg-[var(--gr-accent-hover)]"
                    >
                      <span>打开执行抽屉</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleComplete(heroTask.id)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-[var(--gr-r-md)] border border-[var(--gr-border-strong)] bg-[var(--gr-surface-subtle)] px-3.5 text-[13px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--gr-surface-hover)]"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 text-[var(--gr-success)]" />
                      <span>一键完成</span>
                    </button>

                    <ObsidianAiButton
                      type="button"
                      size="md"
                      onClick={() =>
                        onOpenFrictionBreaker
                          ? onOpenFrictionBreaker(heroTask)
                          : onSelectTask(heroTask.id)
                      }
                      icon={<Zap className="h-3.5 w-3.5" />}
                    >
                      5 分钟微步粉碎
                    </ObsidianAiButton>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex h-full flex-col items-start justify-center space-y-2.5 py-6">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--gr-success)]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  ALL CLEAR · 今日清空
                </span>
                <h2 className="text-[20px] font-semibold tracking-[-0.025em] text-[var(--gr-text)]">
                  {goals.length === 0 ? '开启你的第一个目标路线' : '当前所有行动均已完成'}
                </h2>
                <p className="text-[13.5px] leading-relaxed text-[var(--gr-text-secondary)]">
                  {goals.length === 0
                    ? '你可以新建个人目标，或一键载入 2.0 演示数据立即体验神经符号排期与白盒演播室。'
                    : '可在上方速记栏写下新行动，或切至路线与日历规划下一阶段里程碑。'}
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-2">
                  {goals.length > 0 ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onSelectGoal(goals[0].id)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-[var(--gr-r-md)] border border-[var(--gr-border-strong)] bg-[var(--gr-surface-subtle)] px-3 text-[12px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--gr-surface-hover)]"
                      >
                        <span>查看路线与日历</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                      {onOpenStudio && (
                        <button
                          type="button"
                          onClick={() => onOpenStudio('sandbox', goals[0].id)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-[var(--gr-r-md)] border border-[var(--gr-cyan-border,var(--gr-border-strong))] bg-[var(--gr-accent-soft)] px-3 text-[12px] font-medium text-[var(--gr-accent-ink)] transition-colors hover:bg-[var(--gr-accent)] hover:text-[var(--gr-on-accent)]"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>打开白盒沙盘</span>
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      {onCreateGoal && (
                        <button
                          type="button"
                          onClick={onCreateGoal}
                          className="inline-flex h-8 items-center gap-1.5 rounded-[var(--gr-r-md)] bg-[var(--gr-accent)] px-3.5 text-[12px] font-medium text-[var(--gr-on-accent)] shadow-[var(--gr-shadow-control)] transition-colors hover:bg-[var(--gr-accent-hover)]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>新建目标</span>
                        </button>
                      )}
                      {onSeedDemoData && (
                        <ObsidianAiButton
                          type="button"
                          size="sm"
                          onClick={onSeedDemoData}
                          icon={<Sparkles className="h-3.5 w-3.5" />}
                        >
                          载入 2.0 演示数据
                        </ObsidianAiButton>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </GlowCard>

          {/* Cognitive Patrol Alert Card (5 cols, single card with hairline divide-y rows) */}
          <GlowCard
            glow={openAlerts.some((a) => a.severity === 'critical') ? 'amber' : 'none'}
            className="flex flex-col overflow-hidden rounded-[var(--gr-r-xl)] @3xl:col-span-5"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[var(--gr-border)] px-5 py-4">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-[var(--gr-warning)]" />
                <h2 className="text-[14.5px] font-semibold text-[var(--gr-text)]">认知巡检提醒</h2>
              </div>
              <span
                className="gr-v2-mono rounded-[var(--gr-r-xs)] px-2 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor:
                    openAlerts.length > 0 ? 'var(--gr-warning-soft)' : 'var(--gr-success-soft)',
                  color: openAlerts.length > 0 ? 'var(--gr-warning)' : 'var(--gr-success)',
                }}
              >
                {openAlerts.length} 项活跃
              </span>
            </div>

            {openAlerts.length === 0 ? (
              <div className="flex flex-1 flex-col items-start justify-center px-5 py-6">
                <p className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-[var(--gr-success)]">
                  <CheckCircle2 className="h-4 w-4" />
                  巡检通道清空，节律稳定
                </p>
                <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--gr-text-secondary)]">
                  未检测到跨目标超载或连续延期风险。可在个人智能体中枢查看 24 小时精力画像。
                </p>
                {onOpenAgentHub && (
                  <button
                    type="button"
                    onClick={() => onOpenAgentHub('cognitive')}
                    className="mt-3.5 inline-flex items-center gap-1 text-[12px] font-medium text-[var(--gr-accent-ink)] hover:underline"
                  >
                    <span>打开认知孪生面板</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-[var(--gr-border)]">
                {openAlerts.slice(0, 3).map((alert) => {
                  const isCritical = alert.severity === 'critical';
                  const isWarning = alert.severity === 'warning';
                  const tone = isCritical
                    ? 'var(--gr-danger)'
                    : isWarning
                      ? 'var(--gr-warning)'
                      : 'var(--gr-cyan, var(--gr-accent))';
                  const softBg = isCritical
                    ? 'var(--gr-danger-soft)'
                    : isWarning
                      ? 'var(--gr-warning-soft)'
                      : 'var(--gr-accent-soft)';
                  return (
                    <div key={alert.alertId} className="px-4 py-3 transition-colors hover:bg-[var(--gr-row-hover)]">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: tone }}
                          />
                          <p className="truncate text-[13px] font-semibold text-[var(--gr-text)]">
                            {alert.title}
                          </p>
                        </div>
                        <span
                          className="shrink-0 rounded-[var(--gr-r-xs)] px-2 py-0.5 text-[10.5px] font-medium"
                          style={{ color: tone, backgroundColor: softBg }}
                        >
                          {formatPatrolRuleLabel(alert.ruleCode)}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-[12px] leading-snug text-[var(--gr-text-secondary)]">
                        {alert.summary}
                      </p>
                      <div className="mt-2 flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={dismissingId === alert.alertId}
                          onClick={() => void handleDismissAlert(alert.alertId)}
                          className="rounded-[var(--gr-r-xs)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--gr-text-muted)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] disabled:opacity-50"
                        >
                          忽略
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAlertAction(alert)}
                          className="inline-flex items-center gap-1 rounded-[var(--gr-r-xs)] border border-[var(--gr-border-strong)] bg-[var(--gr-surface-subtle)] px-2.5 py-0.5 text-[11.5px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--gr-surface-hover)]"
                        >
                          <span>立即处理</span>
                          <ArrowUpRight className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </GlowCard>

          {/* Portfolio Progress Rings (5 cols, hairline divide-y rows) */}
          <GlowCard glow="none" className="flex flex-col justify-between overflow-hidden rounded-[var(--gr-r-xl)] @3xl:col-span-5">
            <div>
              <div className="flex items-center justify-between gap-2 border-b border-[var(--gr-border)] px-5 py-4">
                <h2 className="text-[14.5px] font-semibold text-[var(--gr-text)]">跨目标进度环</h2>
                <span className="gr-v2-nums text-[11.5px] text-[var(--gr-text-muted)]">
                  {goals.length} 个活跃目标
                </span>
              </div>

              <div className="divide-y divide-[var(--gr-border)]">
                {goals.length === 0 ? (
                  <div className="flex flex-col items-center justify-center px-5 py-8 text-center">
                    <span className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--gr-border-strong)] bg-[var(--gr-surface-subtle)] text-[var(--gr-cyan,var(--gr-accent))]">
                      <FolderKanban className="h-4 w-4" />
                    </span>
                    <p className="mt-3 text-[13.5px] font-semibold text-[var(--gr-text)]">
                      暂无活跃目标
                    </p>
                    <p className="mt-1 max-w-[260px] text-[12px] leading-relaxed text-[var(--gr-text-muted)]">
                      创建你的第一个目标，或一键载入 2.0 演示数据查看跨目标进度环与周负荷分布。
                    </p>
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                      {onCreateGoal && (
                        <button
                          type="button"
                          onClick={onCreateGoal}
                          className="inline-flex h-8 items-center gap-1 rounded-[var(--gr-r-sm)] bg-[var(--gr-accent)] px-3 text-[12px] font-medium text-[var(--gr-on-accent)] transition-colors hover:bg-[var(--gr-accent-hover)]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>新建目标</span>
                        </button>
                      )}
                      {onSeedDemoData && (
                        <button
                          type="button"
                          onClick={onSeedDemoData}
                          className="inline-flex h-8 items-center gap-1 rounded-[var(--gr-r-sm)] border border-[var(--gr-border-strong)] bg-[var(--gr-surface-subtle)] px-3 text-[12px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--gr-surface-hover)]"
                        >
                          <Sparkles className="h-3.5 w-3.5 text-[var(--gr-cyan,var(--gr-accent))]" />
                          <span>载入演示数据</span>
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  goals.map((goal, idx) => {
                  const pct =
                    goal.totalTasks > 0
                      ? Math.round((goal.completedTasks / goal.totalTasks) * 100)
                      : 0;
                  const radius = 19;
                  const circumference = 2 * Math.PI * radius;
                  const dashOffset = circumference - (pct / 100) * circumference;
                  const strokeColor = GOAL_RING_STROKES[idx % GOAL_RING_STROKES.length];

                  return (
                    <button
                      key={goal.id}
                      type="button"
                      onClick={() => onSelectGoal(goal.id)}
                      className="group flex w-full items-center gap-3.5 px-5 py-3.5 text-left transition-colors hover:bg-[var(--gr-row-hover)]"
                    >
                      <div className="relative flex h-12 w-12 shrink-0 items-center justify-center">
                        <svg className="h-12 w-12 -rotate-90" viewBox="0 0 48 48" aria-hidden="true">
                          <circle
                            cx="24"
                            cy="24"
                            r={radius}
                            fill="none"
                            stroke="var(--gr-border-strong)"
                            strokeWidth="3"
                          />
                          <circle
                            cx="24"
                            cy="24"
                            r={radius}
                            fill="none"
                            stroke={strokeColor}
                            strokeWidth="3"
                            strokeLinecap="round"
                            strokeDasharray={circumference}
                            strokeDashoffset={dashOffset}
                            style={{ transition: 'stroke-dashoffset 320ms cubic-bezier(0.22, 1, 0.36, 1)' }}
                          />
                        </svg>
                        <span className="gr-v2-nums absolute text-[11px] font-semibold text-[var(--gr-text)]">
                          <SlidingNumber value={pct} suffix="%" />
                        </span>
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13.5px] font-semibold text-[var(--gr-text)] group-hover:text-[var(--gr-accent-ink)]">
                          {goal.title}
                        </p>
                        <div className="gr-v2-nums mt-0.5 flex items-center gap-2 text-[11.5px] text-[var(--gr-text-muted)]">
                          <span>
                            {goal.completedTasks}/{goal.totalTasks} 项
                          </span>
                          <span>·</span>
                          <span>截止 {formatShortDate(goal.dueDate)}</span>
                        </div>
                      </div>
                      <ArrowUpRight className="h-4 w-4 shrink-0 text-[var(--gr-text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                    </button>
                  );
                })
                )}
              </div>
            </div>

            {cognitiveProfile && (
              <button
                type="button"
                onClick={() => onOpenAgentHub?.('cognitive')}
                className="flex items-center justify-between gap-2 border-t border-[var(--gr-border)] bg-[var(--gr-surface-subtle)]/40 px-5 py-3 text-left text-[11.5px] transition-colors hover:bg-[var(--gr-row-hover)]"
              >
                <span className="inline-flex items-center gap-1.5 text-[var(--gr-text-secondary)]">
                  <Brain className="h-3.5 w-3.5 text-[var(--gr-ai,var(--gr-violet))]" />
                  <span className="gr-v2-nums">
                    认知校准 {cognitiveProfile.optimismRatio.toFixed(2)}x · 黄金时段{' '}
                    {cognitiveProfile.goldenWindows[0] ?? '09:00-11:30'}
                  </span>
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--gr-text-muted)]" />
              </button>
            )}
          </GlowCard>

          {/* Today & Pending Queue (7 cols, single card with hairline divide-y rows) */}
          <GlowCard glow="none" className="overflow-hidden rounded-[var(--gr-r-xl)] @3xl:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] px-5 py-4">
              <div className="flex items-center gap-2">
                <h2 className="text-[14.5px] font-semibold text-[var(--gr-text)]">今日与待处理队列</h2>
                <span className="gr-v2-mono text-[11px] text-[var(--gr-text-muted)]">
                  {attentionTasks.length + activeQueue.length} 项
                </span>
              </div>
              {attentionTasks.length > 0 && (
                <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--gr-danger)]">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {attentionTasks.length} 项受阻或逾期
                </span>
              )}
            </div>

            <div className="divide-y divide-[var(--gr-border)]">
              {attentionTasks.map(renderTaskRow)}
              {activeQueue.map(renderTaskRow)}
              {attentionTasks.length === 0 && activeQueue.length === 0 && (
                <p className="px-5 py-8 text-center text-[13px] text-[var(--gr-text-muted)]">
                  当前队列已清空，可在上方速记栏快速新增任务。
                </p>
              )}
            </div>

            {completedTasks.length > 0 && (
              <div className="border-t border-[var(--gr-border)]">
                <button
                  type="button"
                  onClick={() => setShowCompleted((v) => !v)}
                  className="flex w-full items-center gap-1.5 px-5 py-3 text-[12px] font-medium text-[var(--gr-text-muted)] transition-colors hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)]"
                >
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform ${showCompleted ? 'rotate-180' : ''}`}
                  />
                  <span className="gr-v2-nums">已完成（{completedTasks.length}）</span>
                </button>
                <SmoothCollapse open={showCompleted} className="divide-y divide-[var(--gr-border)] border-t border-[var(--gr-border)]">
                  {completedTasks.map(renderTaskRow)}
                </SmoothCollapse>
              </div>
            )}
          </GlowCard>
        </div>
      </div>
    </div>
  );
}
