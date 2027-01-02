import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dayjs from 'dayjs';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Flag,
  FolderKanban,
  Plus,
  Sparkles,
  Timer,
  X,
  Zap,
} from 'lucide-react';
import {
  dismissPatrolAlert,
  getCognitiveProfile,
  getGlobalCalendar,
  getPatrolAlerts,
} from '../../api/client';
import type { CognitiveProfileDto, PatrolAlertDto } from '../../api/types20';
import {
  emitDataMutated,
  extractCurrentWeekSummary,
  useDataMutatedListener,
  type CurrentWeekSummary,
} from '../../shared/events/dataBus';
import { useImeGuard } from '../../shared/hooks/useImeGuard';
import { GR_SPRINGS } from '../../shared/motion/motionTokens';
import { SlidingNumber, SmoothCollapse } from '../../shared/motion/Primitives';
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
  DEADLINE_RISK: '截止临近',
  BLOCKED_CASCADE: '受阻连锁',
  CROSS_GOAL_OVERLOAD: '多目标偏重',
  CHRONIC_DEFERRAL: '多次推迟',
};

function formatPatrolRuleLabel(ruleCode: string): string {
  return PATROL_RULE_LABELS[ruleCode] ?? '节奏提醒';
}

const GOAL_RING_STROKES = [
  'var(--gr-accent)',
  'var(--gr-ai)',
  'var(--gr-success)',
  'var(--gr-cyan)',
  'var(--gr-danger)',
] as const;

const STATUS_META: Record<TaskStatus, { label: string; dot: string; text: string }> = {
  TODO: {
    label: '待办',
    dot: 'var(--gr-text-muted)',
    text: 'var(--gr-text-secondary)',
  },
  IN_PROGRESS: {
    label: '进行中',
    dot: 'var(--gr-accent)',
    text: 'var(--gr-accent-text)',
  },
  BLOCKED: {
    label: '受阻',
    dot: 'var(--gr-danger)',
    text: 'var(--gr-danger)',
  },
  COMPLETED: {
    label: '已完成',
    dot: 'var(--gr-success)',
    text: 'var(--gr-success)',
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
    const durMatch = working.match(
      /(?:^|\s)(~?\d+(?:\.\d+)?)\s*(分钟|分|小时|h|hr|m|min)(?=$|\s|[，。,!！#])/i,
    );
    if (durMatch) {
      const num = parseFloat(durMatch[1].replace(/^~/, ''));
      const unit = durMatch[2].toLowerCase();
      if (Number.isFinite(num) && num > 0) {
        const isHour = unit === 'h' || unit === 'hr' || unit === '小时';
        plannedMinutes = Math.max(5, Math.min(600, Math.round(isHour ? num * 60 : num)));
        durationLabel = isHour ? `${num} 小时 (${plannedMinutes} 分钟)` : `${plannedMinutes} 分钟`;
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

function formatChineseTodayHeader(now: Date = new Date()): { dateLine: string; periodHint: string } {
  const d = dayjs(now);
  const weekday = WEEKDAY_CN[d.day()];
  const dateLine = `${d.year()}年${d.month() + 1}月${d.date()}日 · ${weekday}`;
  const hour = d.hour();
  const periodHint =
    hour < 9 ? '清晨专注时段' : hour < 12 ? '上午推进时段' : hour < 18 ? '下午推进时段' : '晚间收尾与复盘';
  return { dateLine, periodHint };
}

function formatShortDate(iso: string): string {
  return iso.length >= 10 ? iso.slice(5).replace('-', '/') : iso;
}

function pickPriorityTask(tasks: V2TaskItem[]): V2TaskItem | null {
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
  currentWeekSummary?: CurrentWeekSummary | null;
  onDismissAlert?: (alertId: string) => void;
  onSelectTask: (taskId: string) => void;
  onToggleComplete: (taskId: string) => void;
  onSelectGoal: (goalId: string) => void;
  onOpenRouteProposal: (goalId?: string) => void;
  onOpenFocus?: () => void;
  onOpenPlan?: () => void;
  onQuickCapture?: (payload: QuickCapturePayload) => Promise<boolean | void> | void;
  onSendToCopilot?: (text: string, task?: V2TaskItem) => Promise<void> | void;
  onOpenStudio?: (view: GlassboxStudioView, goalId?: string) => void;
  onOpenAgentHub?: (tab: AgentHubTab) => void;
  onOpenFrictionBreaker?: (task: V2TaskItem) => void;
  onCreateGoal?: () => void;
  onSeedDemoData?: () => void;
}

const CARD_SHELL = 'gr-surface-card rounded-[var(--gr-r-card)]';

export function TodayBentoCockpit({
  goals,
  tasks,
  proposal,
  selectedTaskId,
  canQuickAdd,
  alerts: externalAlerts,
  cognitiveProfile: externalProfile,
  currentWeekSummary: externalWeekSummary,
  onDismissAlert: externalDismissAlert,
  onSelectTask,
  onToggleComplete,
  onSelectGoal,
  onOpenRouteProposal,
  onOpenFocus,
  onOpenPlan,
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
  const [submittingCapture, setSubmittingCapture] = useState(false);
  const [captureFeedback, setCaptureFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(
    null,
  );
  const [showCompleted, setShowCompleted] = useState(false);
  const feedbackTimerRef = useRef<number | null>(null);

  const [localAlerts, setLocalAlerts] = useState<PatrolAlertDto[]>([]);
  const [localProfile, setLocalProfile] = useState<CognitiveProfileDto | null>(null);
  const [localWeekSummary, setLocalWeekSummary] = useState<CurrentWeekSummary | null>(null);
  const [dismissingId, setDismissingId] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const refreshLiveTelemetry = useCallback(() => {
    if (externalAlerts === undefined) {
      void getPatrolAlerts(true)
        .then((res) => {
          setLocalAlerts(res.items.filter((item) => item.status === 'OPEN'));
        })
        .catch(() => {
          // 离线兜底保持静默
        });
    }
    if (externalProfile === undefined) {
      void getCognitiveProfile()
        .then((res) => {
          setLocalProfile(res);
        })
        .catch(() => {
          // 离线兜底保持静默
        });
    }
    if (externalWeekSummary === undefined) {
      const base = dayjs(todayISO());
      const from = base.startOf('month').format('YYYY-MM-DD');
      const to = base.endOf('month').format('YYYY-MM-DD');
      void getGlobalCalendar(from, to)
        .then((res) => {
          const summary = extractCurrentWeekSummary(res);
          if (summary) setLocalWeekSummary(summary);
        })
        .catch(() => {
          // 离线兜底保持静默
        });
    }
  }, [externalAlerts, externalProfile, externalWeekSummary]);

  useEffect(() => {
    refreshLiveTelemetry();
  }, [refreshLiveTelemetry]);

  useDataMutatedListener(() => {
    refreshLiveTelemetry();
  });

  const showTransientFeedback = (kind: 'ok' | 'error', text: string) => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    setCaptureFeedback({ kind, text });
    feedbackTimerRef.current = window.setTimeout(() => {
      setCaptureFeedback(null);
      feedbackTimerRef.current = null;
    }, 2800);
  };

  const alerts = externalAlerts ?? localAlerts;
  const openAlerts = useMemo(() => alerts.filter((a) => a.status === 'OPEN'), [alerts]);
  const cognitiveProfile = externalProfile ?? localProfile;

  const { dateLine, periodHint } = useMemo(() => formatChineseTodayHeader(), []);
  const today = useMemo(() => todayISO(), []);
  const parsed = useMemo(
    () => parseNaturalTaskInput(captureText, goals, ignoredKinds, today),
    [captureText, goals, ignoredKinds, today],
  );

  const goalMap = useMemo(() => new Map(goals.map((g) => [g.id, g])), [goals]);
  const heroTask = useMemo(() => pickPriorityTask(tasks), [tasks]);
  const attentionTasks = useMemo(
    () => tasks.filter((t) => t.status !== 'COMPLETED' && (t.status === 'BLOCKED' || t.dueBadge === 'overdue')),
    [tasks],
  );
  const activeQueue = useMemo(
    () => tasks.filter((t) => t.status !== 'COMPLETED' && !attentionTasks.some((a) => a.id === t.id)),
    [tasks, attentionTasks],
  );
  const completedTasks = useMemo(() => tasks.filter((t) => t.status === 'COMPLETED'), [tasks]);
  const pendingCount = attentionTasks.length + activeQueue.length;
  const completionPct =
    tasks.length > 0 ? Math.round((completedTasks.length / tasks.length) * 100) : 0;

  const authoritativeWeekSummary = externalWeekSummary ?? localWeekSummary;
  const weeklyStats = useMemo(() => {
    if (authoritativeWeekSummary) {
      const totalCapacity = Math.max(60, authoritativeWeekSummary.capacityMinutes || 240);
      const totalPlanned = Math.max(0, authoritativeWeekSummary.plannedMinutes);
      const ratio = Math.min(180, Math.round(authoritativeWeekSummary.ratio * 100));
      return { totalCapacity, totalPlanned, ratio };
    }
    const totalCapacity = goals.reduce((sum, g) => sum + (g.weeklyCapacityMinutes || 240), 0) || 240;
    const totalPlanned = tasks
      .filter((t) => t.status !== 'COMPLETED')
      .reduce((sum, t) => sum + t.plannedMinutes, 0);
    const ratio = Math.min(180, Math.round((totalPlanned / totalCapacity) * 100));
    return { totalCapacity, totalPlanned, ratio };
  }, [authoritativeWeekSummary, goals, tasks]);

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
    if (captureFeedback) setCaptureFeedback(null);
    if (!value.trim()) {
      setIgnoredKinds(new Set());
    }
  };

  const submitCapture = async () => {
    if (submittingCapture) return;
    const title = parsed.cleanTitle || captureText.trim();
    if (!title) return;
    const payload: QuickCapturePayload = {
      title,
      rawText: captureText.trim(),
      dueDate: parsed.dueDate ?? addDays(today, 2),
      plannedMinutes: parsed.plannedMinutes ?? 45,
      goalId: parsed.goalId ?? goals[0]?.id ?? null,
      priority: parsed.priority ?? '中',
    };
    setSubmittingCapture(true);
    setCaptureFeedback(null);
    try {
      const result = await onQuickCapture?.(payload);
      if (result !== false) {
        setCaptureText('');
        setIgnoredKinds(new Set());
        emitDataMutated('today-quick-capture', payload.goalId ?? undefined);
        showTransientFeedback(
          'ok',
          canQuickAdd ? `已记入「${title}」` : `已提交「${title}」至排期草案`,
        );
      } else {
        showTransientFeedback('error', '暂未写入，请稍后重试');
      }
    } catch {
      showTransientFeedback('error', '写入失败，请稍后重试');
    } finally {
      setSubmittingCapture(false);
    }
  };

  const submitToCopilot = async () => {
    if (submittingCapture) return;
    const clean = captureText.trim();
    if (!clean) return;
    setSubmittingCapture(true);
    try {
      await onSendToCopilot?.(clean);
      setCaptureText('');
      setIgnoredKinds(new Set());
    } finally {
      setSubmittingCapture(false);
    }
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
        emitDataMutated('today-dismiss-alert');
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
  const heroIsOverdue = Boolean(heroTask && heroTask.dueBadge === 'overdue' && heroTask.status !== 'COMPLETED');

  const renderTaskRow = (task: V2TaskItem) => {
    const st = STATUS_META[task.status];
    const isSelected = selectedTaskId === task.id;
    const isCompleted = task.status === 'COMPLETED';
    const isOverdue = task.dueBadge === 'overdue' && !isCompleted;
    const goal = goalMap.get(task.goalId);
    const showAlertBadge = task.status === 'BLOCKED' || isOverdue;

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
        className={`group relative flex w-full cursor-pointer items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors ${
          isSelected ? 'bg-[var(--bg-elevated)]' : 'hover:bg-[var(--gr-row-hover)]'
        }`}
      >
        {isSelected && (
          <span
            aria-hidden="true"
            className="absolute bottom-2.5 left-0 top-2.5 w-[2.5px] rounded-r-full bg-[var(--gr-accent)]"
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
            className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full transition-colors"
            style={{
              backgroundColor: isCompleted ? 'var(--gr-success)' : 'transparent',
              border: `1.5px solid ${st.dot}`,
              color: '#FFFFFF',
            }}
          >
            {isCompleted && <Check className="h-3 w-3 stroke-[3]" />}
          </motion.button>
          <div className="min-w-0">
            <p
              className={`truncate text-[14.5px] font-medium leading-snug ${
                isCompleted ? 'text-[var(--gr-text-muted)] line-through' : 'text-[var(--gr-text)]'
              }`}
            >
              {task.title}
            </p>
            <p className="gr-v2-nums mt-0.5 truncate text-[13px] text-[var(--gr-text-muted)]">
              {goal?.title ?? task.stageTitle} · {task.plannedMinutes} 分钟
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span
            className="gr-v2-nums inline-flex items-center gap-1.5 rounded-[var(--gr-r-control)] border px-2.5 py-0.5 text-[13px] font-medium"
            style={
              showAlertBadge
                ? {
                    backgroundColor: 'var(--gr-danger-soft)',
                    borderColor: 'var(--gr-danger-border)',
                    color: 'var(--gr-danger)',
                  }
                : {
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--gr-border)',
                    color: 'var(--gr-text-secondary)',
                  }
            }
          >
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{
                backgroundColor: showAlertBadge ? 'var(--gr-danger)' : st.dot,
              }}
            />
            <span>
              {isOverdue && task.status === 'BLOCKED'
                ? '逾期 · 受阻'
                : isOverdue
                  ? '逾期'
                  : task.status === 'BLOCKED'
                    ? '受阻'
                    : formatShortDate(task.dueDate)}
            </span>
          </span>
          <ArrowUpRight className="h-4 w-4 text-[var(--gr-text-muted)] opacity-0 transition-opacity group-hover:opacity-100" />
        </div>
      </div>
    );
  };

  return (
    <div className="gr-v2-scroll gr-director-pad h-full overflow-y-auto px-5 py-6 sm:px-8 sm:py-7">
      <div className="@container mx-auto max-w-[1140px] space-y-5">
        {/* Flagship Editorial Header */}
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-1">
            <div className="gr-v2-nums flex flex-wrap items-center gap-2 text-[13px] text-[var(--gr-text-muted)]">
              <span>{dateLine}</span>
              <span aria-hidden="true">·</span>
              <span>{periodHint}</span>
            </div>
            <h1 className="text-[28px] font-[650] leading-[1.2] tracking-[-0.025em] text-[var(--gr-text)]">
              今日聚焦
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {proposal.status === 'PENDING_REVIEW' && (
              <button
                type="button"
                onClick={() => onOpenRouteProposal(proposal.goalId)}
                className="inline-flex h-9 items-center gap-2 rounded-[var(--gr-r-control)] border border-[var(--gr-accent-border)] bg-[var(--gr-accent-soft)] px-3.5 text-[13px] font-medium text-[var(--gr-accent-text)] transition-colors hover:border-[var(--gr-accent)]"
              >
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full bg-[var(--gr-accent)]"
                />
                <span>有 1 份排期调整待审阅</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
            {onOpenPlan && (
              <button
                type="button"
                onClick={onOpenPlan}
                className="inline-flex h-9 items-center gap-1.5 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-3.5 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)]"
              >
                <span>计划与执行</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </header>

        {/* Lightweight Single-Row Energy & Rhythm Metric Strip (Synchronized via dataBus) */}
        <section
          aria-label="今日关键进度摘要"
          className={`${CARD_SHELL} grid grid-cols-2 @[880px]:grid-cols-4`}
        >
          <div className="border-b border-r border-[var(--gr-border)] px-5 py-4 @[880px]:border-b-0">
            <span className="block text-[13px] font-medium text-[var(--gr-text-muted)]">今日待推进</span>
            <div className="gr-v2-nums mt-1.5 flex items-baseline gap-1.5">
              <SlidingNumber
                value={pendingCount}
                className="text-[24px] font-semibold tracking-[-0.02em] text-[var(--gr-text)]"
              />
              <span className="text-[13px] text-[var(--gr-text-muted)]">项</span>
            </div>
            <p className="mt-1 truncate text-[13px] text-[var(--gr-text-secondary)]">
              {attentionTasks.length > 0 ? `${attentionTasks.length} 项逾期或受阻` : '待办队列清晰'}
            </p>
          </div>

          <div className="border-b border-[var(--gr-border)] px-5 py-4 @[880px]:border-b-0 @[880px]:border-r">
            <div className="flex items-center justify-between gap-2">
              <span className="shrink-0 text-[13px] font-medium text-[var(--gr-text-muted)]">本周节奏</span>
              <span className="gr-v2-nums truncate text-[13px] text-[var(--gr-text-muted)]">
                {weeklyStats.totalPlanned}/{weeklyStats.totalCapacity} 分钟
              </span>
            </div>
            <div className="gr-v2-nums mt-1.5 flex items-baseline gap-2">
              <SlidingNumber
                value={weeklyStats.ratio}
                suffix="%"
                className="text-[24px] font-semibold tracking-[-0.02em] text-[var(--gr-text)]"
              />
              <span
                className="text-[13px] font-medium"
                style={{
                  color:
                    weeklyStats.ratio > 100
                      ? 'var(--gr-danger)'
                      : weeklyStats.ratio >= 80
                        ? 'var(--gr-warning)'
                        : 'var(--gr-text-secondary)',
                }}
              >
                {weeklyStats.ratio > 100 ? '偏满' : weeklyStats.ratio >= 80 ? '紧凑' : '均衡'}
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${Math.min(100, weeklyStats.ratio)}%`,
                  backgroundColor:
                    weeklyStats.ratio > 100
                      ? 'var(--gr-danger)'
                      : weeklyStats.ratio >= 80
                        ? 'var(--gr-warning)'
                        : 'var(--gr-accent)',
                }}
              />
            </div>
          </div>

          <div className="border-r border-[var(--gr-border)] px-5 py-4">
            <span className="block text-[13px] font-medium text-[var(--gr-text-muted)]">已完成进度</span>
            <div className="gr-v2-nums mt-1.5 flex items-baseline gap-1.5">
              <SlidingNumber
                value={completionPct}
                suffix="%"
                className="text-[24px] font-semibold tracking-[-0.02em] text-[var(--gr-text)]"
              />
              <span className="text-[13px] text-[var(--gr-text-muted)]">
                {completedTasks.length}/{tasks.length} 项
              </span>
            </div>
            <p className="mt-1 truncate text-[13px] text-[var(--gr-text-secondary)]">
              {goals.length} 个进行中目标
            </p>
          </div>

          <div className="px-5 py-4">
            <span className="block text-[13px] font-medium text-[var(--gr-text-muted)]">需要留意</span>
            <div className="gr-v2-nums mt-1.5 flex items-baseline gap-1.5">
              <SlidingNumber
                value={openAlerts.length}
                className="text-[24px] font-semibold tracking-[-0.02em] text-[var(--gr-text)]"
              />
              <span className="text-[13px] text-[var(--gr-text-muted)]">条</span>
            </div>
            <p className="mt-1 truncate text-[13px] text-[var(--gr-text-secondary)]">
              {openAlerts.length > 0 ? '右侧可一键处理提醒' : '当前节律平稳'}
            </p>
          </div>
        </section>

        {/* Crisp Single-Line Natural Language Quick Entry Bar */}
        <section
          aria-label="自然语言速记捕获栏"
          className={`${CARD_SHELL} overflow-hidden transition-colors focus-within:border-[var(--gr-accent-border)]`}
        >
          <div className="flex h-12 items-center gap-2.5 px-4">
            <Plus className="h-4 w-4 shrink-0 text-[var(--gr-accent-text)]" aria-hidden="true" />
            <input
              type="text"
              value={captureText}
              disabled={submittingCapture}
              onChange={(e) => handleCaptureChange(e.target.value)}
              onCompositionStart={onCompositionStart}
              onCompositionEnd={onCompositionEnd}
              onKeyDown={(e) => {
                if (isImeEvent(e)) return;
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void submitToCopilot();
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  void submitCapture();
                }
              }}
              placeholder="一句话速记行动，如：补齐并发单测 周五 ~45m #Python !高"
              className="h-full min-w-0 flex-1 bg-transparent text-[14.5px] text-[var(--gr-text)] placeholder:text-[var(--gr-text-muted)] outline-none focus-visible:outline-none disabled:opacity-60"
            />

            <button
              type="button"
              disabled={!captureText.trim() || submittingCapture}
              onClick={() => void submitToCopilot()}
              className="hidden h-8 shrink-0 items-center gap-1.5 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-2.5 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)] disabled:cursor-not-allowed sm:inline-flex"
            >
              <span className="inline-flex items-center gap-0.5">
                <kbd className="gr-kbd">⌘</kbd>
                <kbd className="gr-kbd">⏎</kbd>
              </span>
              <span>问副驾</span>
            </button>

            <button
              type="button"
              disabled={!captureText.trim() || submittingCapture}
              onClick={() => void submitCapture()}
              className="inline-flex h-9 shrink-0 items-center justify-center rounded-[var(--gr-r-control)] px-4 text-[13px] font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed"
              style={
                captureText.trim() && !submittingCapture
                  ? {
                      backgroundColor: 'var(--gr-cta-bg)',
                      color: 'var(--gr-cta-fg)',
                    }
                  : {
                      backgroundColor: 'var(--bg-elevated)',
                      color: 'var(--gr-text-secondary)',
                      border: '1px solid var(--gr-border-strong)',
                    }
              }
            >
              {submittingCapture ? '写入中…' : '记入草案'}
            </button>
          </div>

          {(hasAnyToken || captureFeedback) && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gr-border)] bg-[var(--bg-elevated)] px-4 py-2 text-[13px]">
              <div className="flex flex-wrap items-center gap-2">
                {parsed.dueLabel && (
                  <span className="inline-flex items-center gap-1.5 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[var(--gr-text-secondary)]">
                    <Calendar className="h-3.5 w-3.5 text-[var(--gr-warning)]" />
                    <span>{parsed.dueLabel}</span>
                    <button
                      type="button"
                      onClick={() => dismissTokenKind('date')}
                      aria-label="撤销日期识别"
                      className="rounded p-0.5 text-[var(--gr-text-muted)] hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                )}
                {parsed.durationLabel && (
                  <span className="inline-flex items-center gap-1.5 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[var(--gr-text-secondary)]">
                    <Clock className="h-3.5 w-3.5 text-[var(--gr-text-muted)]" />
                    <span className="gr-v2-nums">{parsed.durationLabel}</span>
                    <button
                      type="button"
                      onClick={() => dismissTokenKind('duration')}
                      aria-label="撤销工时识别"
                      className="rounded p-0.5 text-[var(--gr-text-muted)] hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                )}
                {parsed.goalLabel && (
                  <span className="inline-flex items-center gap-1.5 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[var(--gr-text-secondary)]">
                    <FolderKanban className="h-3.5 w-3.5 text-[var(--gr-ai)]" />
                    <span className="max-w-[180px] truncate">{parsed.goalLabel}</span>
                    <button
                      type="button"
                      onClick={() => dismissTokenKind('goal')}
                      aria-label="撤销目标识别"
                      className="rounded p-0.5 text-[var(--gr-text-muted)] hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                )}
                {parsed.priorityLabel && (
                  <span className="inline-flex items-center gap-1.5 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[var(--gr-text-secondary)]">
                    <Flag className="h-3.5 w-3.5 text-[var(--gr-danger)]" />
                    <span>{parsed.priorityLabel}</span>
                    <button
                      type="button"
                      onClick={() => dismissTokenKind('priority')}
                      aria-label="撤销优先级识别"
                      className="rounded p-0.5 text-[var(--gr-text-muted)] hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                )}
              </div>

              {captureFeedback && (
                <span
                  role="status"
                  className="inline-flex items-center gap-1.5 text-[13px] font-medium"
                  style={{
                    color:
                      captureFeedback.kind === 'ok'
                        ? 'var(--gr-success)'
                        : 'var(--gr-danger)',
                  }}
                >
                  {captureFeedback.kind === 'ok' && <CheckCircle2 className="h-4 w-4" />}
                  <span>{captureFeedback.text}</span>
                </span>
              )}
            </div>
          )}
        </section>

        {/* Main Content Grid: Warm Amber/Terracotta Hero Focus Card + Task Queue (Left 7) | Reminders + Goal Progress (Right 5) */}
        <div className="grid grid-cols-1 items-start gap-5 @3xl:grid-cols-12">
          <div className="space-y-5 @3xl:col-span-7">
            {/* Signature Single-Focus Hero Card: 此刻优先 */}
            <article aria-label="此刻优先" className="gr-hero-card p-6">
              {heroTask ? (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <span
                      className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[13px] font-semibold"
                      style={{
                        backgroundColor: 'var(--gr-accent-soft)',
                        borderColor: 'var(--gr-accent-border)',
                        color: 'var(--gr-accent-text)',
                      }}
                    >
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 rounded-full bg-[var(--gr-accent)]"
                      />
                      <span>此刻优先</span>
                    </span>
                    <span
                      className="gr-v2-nums inline-flex items-center gap-1.5 rounded-[var(--gr-r-control)] border px-2.5 py-1 text-[13px] font-medium"
                      style={
                        heroIsOverdue || heroTask.status === 'BLOCKED'
                          ? {
                              backgroundColor: 'var(--gr-danger-soft)',
                              borderColor: 'var(--gr-danger-border)',
                              color: 'var(--gr-danger)',
                            }
                          : {
                              backgroundColor: 'var(--bg-elevated)',
                              borderColor: 'var(--gr-border)',
                              color: 'var(--gr-text-secondary)',
                            }
                      }
                    >
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 rounded-full"
                        style={{
                          backgroundColor:
                            heroIsOverdue || heroTask.status === 'BLOCKED'
                              ? 'var(--gr-danger)'
                              : STATUS_META[heroTask.status].dot,
                        }}
                      />
                      <span>
                        {heroIsOverdue
                          ? `逾期 · 截止 ${formatShortDate(heroTask.dueDate)}`
                          : `${STATUS_META[heroTask.status].label} · 截止 ${formatShortDate(heroTask.dueDate)}`}
                      </span>
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-[13.5px] font-medium text-[var(--gr-text-secondary)]">
                      {goalMap.get(heroTask.goalId)?.title ?? heroTask.stageTitle}
                    </p>
                    <h2 className="text-[22px] font-semibold leading-[1.3] tracking-[-0.025em] text-[var(--gr-text)]">
                      {heroTask.title}
                    </h2>
                  </div>

                  {heroTask.completionCriteria && (
                    <div className="border-l-2 border-[var(--gr-accent-border)] pl-3.5">
                      <span className="block text-[13px] font-medium text-[var(--gr-text-muted)]">
                        完成标准
                      </span>
                      <p className="mt-1 text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
                        {heroTask.completionCriteria}
                      </p>
                    </div>
                  )}

                  <dl className="grid grid-cols-3 divide-x divide-[var(--gr-border)] border-y border-[var(--gr-border)] py-3 text-[13px]">
                    <div className="min-w-0 pr-3">
                      <dt className="text-[13px] text-[var(--gr-text-muted)]">所属阶段</dt>
                      <dd className="mt-1 truncate text-[14px] font-medium text-[var(--gr-text)]">
                        {heroTask.stageTitle}
                      </dd>
                    </div>
                    <div className="min-w-0 px-3">
                      <dt className="text-[13px] text-[var(--gr-text-muted)]">剩余用时</dt>
                      <dd className="gr-v2-nums mt-1 text-[14px] font-medium text-[var(--gr-text)]">
                        {Math.max(0, heroTask.plannedMinutes - heroTask.actualMinutes)} /{' '}
                        {heroTask.plannedMinutes} 分钟
                      </dd>
                    </div>
                    <div className="min-w-0 pl-3">
                      <dt className="text-[13px] text-[var(--gr-text-muted)]">目标归类</dt>
                      <dd className="mt-1 truncate text-[14px] font-medium text-[var(--gr-text)]">
                        {goalMap.get(heroTask.goalId)?.category ?? '常规目标'}
                      </dd>
                    </div>
                  </dl>

                  <div className="space-y-2">
                    <div className="gr-v2-nums flex items-center justify-between text-[13px]">
                      <span className="text-[var(--gr-text-secondary)]">
                        已投入 {heroTask.actualMinutes} / {heroTask.plannedMinutes} 分钟
                      </span>
                      <span className="text-[14px] font-semibold text-[var(--gr-accent-text)]">
                        <SlidingNumber value={heroProgressPct} suffix="%" />
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.max(4, heroProgressPct)}%`,
                          backgroundColor: 'var(--gr-accent)',
                        }}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onSelectTask(heroTask.id)}
                      className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-control)] px-4 text-[13.5px] font-semibold transition-colors"
                      style={{
                        backgroundColor: 'var(--gr-cta-bg)',
                        color: 'var(--gr-cta-fg)',
                      }}
                    >
                      <span>打开执行详情</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleComplete(heroTask.id)}
                      className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-control)] border border-[var(--gr-border-strong)] bg-transparent px-3.5 text-[13.5px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--bg-elevated)]"
                    >
                      <CheckCircle2 className="h-4 w-4 text-[var(--gr-success)]" />
                      <span>标记完成</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onOpenFrictionBreaker
                          ? onOpenFrictionBreaker(heroTask)
                          : onSelectTask(heroTask.id)
                      }
                      className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-transparent px-3 text-[13.5px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:border-[var(--gr-border-strong)] hover:bg-[var(--bg-elevated)] hover:text-[var(--gr-text)]"
                    >
                      <Zap className="h-4 w-4 text-[var(--gr-warning)]" />
                      <span>5 分钟起步拆解</span>
                    </button>

                    {onOpenFocus && (
                      <button
                        type="button"
                        onClick={onOpenFocus}
                        className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-transparent px-3 text-[13.5px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:border-[var(--gr-border-strong)] hover:bg-[var(--bg-elevated)] hover:text-[var(--gr-text)]"
                      >
                        <Timer className="h-4 w-4 text-[var(--gr-ai)]" />
                        <span>专注空间</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-start space-y-3 py-4">
                  <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--gr-success)]">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>今日已清空</span>
                  </span>
                  <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[var(--gr-text)]">
                    {goals.length === 0 ? '开启你的第一个目标路线' : '当前待办均已完成'}
                  </h2>
                  <p className="text-[14.5px] leading-[1.65] text-[var(--gr-text-secondary)]">
                    {goals.length === 0
                      ? '可以新建个人目标，或载入一组演示数据快速熟悉路线排期与进展跟踪。'
                      : '可在上方速记栏写下新任务，或前往计划与执行规划下一阶段安排。'}
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5 pt-2">
                    {goals.length > 0 ? (
                      <>
                        <button
                          type="button"
                          onClick={() => (onOpenPlan ? onOpenPlan() : onSelectGoal(goals[0].id))}
                          className="inline-flex h-9 items-center gap-1.5 rounded-[var(--gr-r-control)] px-4 text-[13.5px] font-semibold transition-opacity hover:opacity-90"
                          style={{
                            backgroundColor: 'var(--gr-cta-bg)',
                            color: 'var(--gr-cta-fg)',
                          }}
                        >
                          <span>查看路线与日程</span>
                          <ArrowRight className="h-4 w-4" />
                        </button>
                        {onOpenStudio && (
                          <button
                            type="button"
                            onClick={() => onOpenStudio('sandbox', goals[0].id)}
                            className="inline-flex h-9 items-center gap-1.5 rounded-[var(--gr-r-control)] border border-[var(--gr-border-strong)] bg-transparent px-3.5 text-[13.5px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--bg-elevated)]"
                          >
                            <span>打开排期沙盘</span>
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        {onCreateGoal && (
                          <button
                            type="button"
                            onClick={onCreateGoal}
                            className="inline-flex h-9 items-center gap-1.5 rounded-[var(--gr-r-control)] px-4 text-[13.5px] font-semibold transition-opacity hover:opacity-90"
                            style={{
                              backgroundColor: 'var(--gr-cta-bg)',
                              color: 'var(--gr-cta-fg)',
                            }}
                          >
                            <Plus className="h-4 w-4" />
                            <span>新建目标</span>
                          </button>
                        )}
                        {onSeedDemoData && (
                          <button
                            type="button"
                            onClick={onSeedDemoData}
                            className="inline-flex h-9 items-center gap-1.5 rounded-[var(--gr-r-control)] border border-[var(--gr-border-strong)] bg-transparent px-3.5 text-[13.5px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--bg-elevated)]"
                          >
                            <Sparkles className="h-4 w-4 text-[var(--gr-text-muted)]" />
                            <span>载入示例数据</span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}
            </article>

            {/* Concise Task List: 近期清单 */}
            <section aria-label="近期清单" className={`${CARD_SHELL} overflow-hidden`}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] px-5 py-4">
                <div className="flex items-center gap-2">
                  <h2 className="text-[15.5px] font-semibold text-[var(--gr-text)]">近期清单</h2>
                  <span className="gr-v2-nums text-[13px] text-[var(--gr-text-muted)]">
                    {pendingCount} 项
                  </span>
                </div>
                {attentionTasks.length > 0 && (
                  <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--gr-danger)]">
                    <AlertTriangle className="h-4 w-4" />
                    <span>{attentionTasks.length} 项受阻或逾期</span>
                  </span>
                )}
              </div>

              <div className="divide-y divide-[var(--gr-border)]">
                {attentionTasks.map(renderTaskRow)}
                {activeQueue.map(renderTaskRow)}
                {pendingCount === 0 && (
                  <p className="px-5 py-8 text-center text-[14px] text-[var(--gr-text-muted)]">
                    当前清单已清空，可在上方速记栏直接添加新行动。
                  </p>
                )}
              </div>

              {completedTasks.length > 0 && (
                <div className="border-t border-[var(--gr-border)]">
                  <button
                    type="button"
                    onClick={() => setShowCompleted((v) => !v)}
                    className="flex w-full items-center gap-1.5 px-5 py-3 text-[13px] font-medium text-[var(--gr-text-muted)] transition-colors hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)]"
                  >
                    <ChevronDown
                      className={`h-4 w-4 transition-transform ${showCompleted ? 'rotate-180' : ''}`}
                    />
                    <span className="gr-v2-nums">已完成（{completedTasks.length}）</span>
                  </button>
                  <SmoothCollapse
                    open={showCompleted}
                    className="divide-y divide-[var(--gr-border)] border-t border-[var(--gr-border)]"
                  >
                    {completedTasks.map(renderTaskRow)}
                  </SmoothCollapse>
                </div>
              )}
            </section>
          </div>

          {/* Right Flank: 需要留意 + 全部目标进展 */}
          <div className="space-y-5 @3xl:col-span-5">
            {/* Patrol Reminders: 需要留意 */}
            <section aria-label="需要留意" className={`${CARD_SHELL} overflow-hidden`}>
              <div className="flex items-center justify-between gap-2 border-b border-[var(--gr-border)] px-5 py-4">
                <h2 className="text-[15.5px] font-semibold text-[var(--gr-text)]">需要留意</h2>
                <span className="gr-v2-nums inline-flex items-center gap-1.5 text-[13px] text-[var(--gr-text-muted)]">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-full"
                    style={{
                      backgroundColor:
                        openAlerts.length > 0 ? 'var(--gr-warning)' : 'var(--gr-success)',
                    }}
                  />
                  <span>{openAlerts.length > 0 ? `${openAlerts.length} 条提醒` : '运行平稳'}</span>
                </span>
              </div>

              {openAlerts.length === 0 ? (
                <div className="px-5 py-5">
                  <p className="text-[14.5px] font-medium text-[var(--gr-text)]">
                    当前节奏平稳，暂无风险提醒
                  </p>
                  <p className="mt-1.5 text-[13.5px] leading-[1.6] text-[var(--gr-text-secondary)]">
                    未发现跨目标超载或连续延期。你可以随时前往记忆与技能查看精力节律与方法卡。
                  </p>
                  {onOpenAgentHub && (
                    <button
                      type="button"
                      onClick={() => onOpenAgentHub('cognitive')}
                      className="mt-3.5 inline-flex items-center gap-1 text-[13px] font-medium text-[var(--gr-accent-text)] transition-opacity hover:opacity-85"
                    >
                      <span>查看认知与记忆</span>
                      <ArrowUpRight className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-[var(--gr-border)]">
                  {openAlerts.slice(0, 3).map((alert) => {
                    const isCritical = alert.severity === 'critical';
                    const isWarning = alert.severity === 'warning';
                    const dotColor = isCritical
                      ? 'var(--gr-danger)'
                      : isWarning
                        ? 'var(--gr-warning)'
                        : 'var(--gr-text-muted)';

                    return (
                      <div
                        key={alert.alertId}
                        className="px-5 py-4 transition-colors hover:bg-[var(--gr-row-hover)]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              aria-hidden="true"
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: dotColor }}
                            />
                            <p className="truncate text-[14.5px] font-medium text-[var(--gr-text)]">
                              {alert.title}
                            </p>
                          </div>
                          <span className="shrink-0 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[13px] font-medium text-[var(--gr-text-secondary)]">
                            {formatPatrolRuleLabel(alert.ruleCode)}
                          </span>
                        </div>
                        <p className="mt-1.5 line-clamp-2 text-[13.5px] leading-[1.6] text-[var(--gr-text-secondary)]">
                          {alert.summary}
                        </p>
                        <div className="mt-3 flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={dismissingId === alert.alertId}
                            onClick={() => void handleDismissAlert(alert.alertId)}
                            className="rounded-[var(--gr-r-control)] px-2.5 py-1 text-[13px] font-medium text-[var(--gr-text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--gr-text)] disabled:opacity-50"
                          >
                            忽略
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAlertAction(alert)}
                            className="inline-flex items-center gap-1 rounded-[var(--gr-r-control)] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3 py-1 text-[13px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--gr-surface-hover)]"
                          >
                            <span>去处理</span>
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Goal Progress Rings: 全部目标进展 */}
            <section aria-label="全部目标进展" className={`${CARD_SHELL} overflow-hidden`}>
              <div className="flex items-center justify-between gap-2 border-b border-[var(--gr-border)] px-5 py-4">
                <h2 className="text-[15.5px] font-semibold text-[var(--gr-text)]">全部目标进展</h2>
                <span className="gr-v2-nums text-[13px] text-[var(--gr-text-muted)]">
                  {goals.length} 个进行中
                </span>
              </div>

              <div className="divide-y divide-[var(--gr-border)]">
                {goals.length === 0 ? (
                  <div className="flex flex-col items-center justify-center px-5 py-8 text-center">
                    <span className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--gr-border)] bg-[var(--bg-elevated)] text-[var(--gr-text-secondary)]">
                      <FolderKanban className="h-4 w-4" />
                    </span>
                    <p className="mt-3 text-[14.5px] font-medium text-[var(--gr-text)]">
                      暂无进行中的目标
                    </p>
                    <p className="mt-1.5 max-w-[260px] text-[13px] leading-[1.6] text-[var(--gr-text-muted)]">
                      创建你的第一个目标，或载入示例数据查看多目标进展与节奏分布。
                    </p>
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                      {onCreateGoal && (
                        <button
                          type="button"
                          onClick={onCreateGoal}
                          className="inline-flex h-9 items-center gap-1.5 rounded-[var(--gr-r-control)] px-3.5 text-[13px] font-semibold transition-opacity hover:opacity-90"
                          style={{
                            backgroundColor: 'var(--gr-cta-bg)',
                            color: 'var(--gr-cta-fg)',
                          }}
                        >
                          <Plus className="h-4 w-4" />
                          <span>新建目标</span>
                        </button>
                      )}
                      {onSeedDemoData && (
                        <button
                          type="button"
                          onClick={onSeedDemoData}
                          className="inline-flex h-9 items-center gap-1.5 rounded-[var(--gr-r-control)] border border-[var(--gr-border-strong)] bg-transparent px-3.5 text-[13px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--bg-elevated)]"
                        >
                          <span>载入示例数据</span>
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
                    const radius = 21;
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
                        <div className="relative flex h-[52px] w-[52px] shrink-0 items-center justify-center">
                          <svg className="h-[52px] w-[52px] -rotate-90" viewBox="0 0 52 52" aria-hidden="true">
                            <circle
                              cx="26"
                              cy="26"
                              r={radius}
                              fill="none"
                              stroke="var(--gr-border-strong)"
                              strokeWidth="3"
                            />
                            <circle
                              cx="26"
                              cy="26"
                              r={radius}
                              fill="none"
                              stroke={strokeColor}
                              strokeWidth="3"
                              strokeLinecap="round"
                              strokeDasharray={circumference}
                              strokeDashoffset={dashOffset}
                              style={{
                                transition: 'stroke-dashoffset 320ms cubic-bezier(0.22, 1, 0.36, 1)',
                              }}
                            />
                          </svg>
                          <span className="gr-v2-nums absolute text-[13px] font-semibold text-[var(--gr-text)]">
                            <SlidingNumber value={pct} suffix="%" />
                          </span>
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[14.5px] font-medium text-[var(--gr-text)]">
                            {goal.title}
                          </p>
                          <div className="gr-v2-nums mt-0.5 flex items-center gap-1.5 text-[13px] text-[var(--gr-text-muted)]">
                            <span>
                              {goal.completedTasks}/{goal.totalTasks} 项
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>截止 {formatShortDate(goal.dueDate)}</span>
                          </div>
                        </div>
                        <ArrowUpRight className="h-4 w-4 shrink-0 text-[var(--gr-text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                      </button>
                    );
                  })
                )}
              </div>

              {cognitiveProfile && (
                <button
                  type="button"
                  onClick={() => onOpenAgentHub?.('cognitive')}
                  className="flex w-full items-center justify-between gap-2 border-t border-[var(--gr-border)] bg-[var(--bg-elevated)] px-5 py-3 text-left text-[13px] text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)]"
                >
                  <span className="gr-v2-nums truncate">
                    预估校准 {cognitiveProfile.optimismRatio.toFixed(2)}× · 黄金时段{' '}
                    {cognitiveProfile.goldenWindows[0] ?? '09:00-11:30'}
                  </span>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-[var(--gr-text-muted)]" />
                </button>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
