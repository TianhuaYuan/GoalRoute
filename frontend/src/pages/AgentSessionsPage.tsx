import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Check, ChevronRight, Copy, MessageSquare, MessagesSquare, Plus, Sparkles } from 'lucide-react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import * as api from '../api/client';
import { HttpError, messageOf, newIdempotencyKey, type GoalDraftDto } from '../api/client';
import type { AgentMessageDto, AgentSessionDetailDto, AgentSessionDto } from '../api/adapter';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { AssistantPreferences } from '../components/AssistantPreferences';
import { Alert } from '../components/ui/alert';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import { MESSAGE_ROLE_LABEL, SESSION_STATUS_LABEL, TASK_STATUS_LABEL } from '../labels';
import { useDemoStore } from '../store';
import type { Goal, Task, TaskStatus } from '../types';
import { formatTimestamp } from '../utils/format';
import { addDays, isDueTodayTask, isOverdueTask } from '../utils/due';
import { readChatDraft, writeChatDraft } from '../chat-drafts';
import { goalChatPath, rememberGoalChat } from '../goal-chat-location';
import { ATTENTION_REFRESH_EVENT } from '../hooks/useGoalAttention';
import { CONVERSATIONS_CHANGED } from '../components/RecentConversations';
import '../studio-forms.css';

const CONTENT_MAX = 8000;
const PAGE_SIZE = 20;
function ModelReadinessHint({ modelReturn }: { modelReturn: { returnTo: string; returnState: unknown } }) {
  const [needsSetup, setNeedsSetup] = useState(false);
  useEffect(() => {
    let current = true;
    let sequence = 0;
    async function refresh() {
      const request = ++sequence;
      try {
        const settings = await api.getModelSettings();
        if (current && request === sequence && settings) setNeedsSetup(settings.provider.trim().toLowerCase() !== 'openai' || !settings.baseUrl.trim() || !settings.modelName.trim() || !settings.apiKeyConfigured);
      } catch { if (current && request === sequence) setNeedsSetup(false); }
    }
    function onVisibility() { if (document.visibilityState === 'visible') void refresh(); }
    void refresh();
    document.addEventListener('visibilitychange', onVisibility);
    return () => { current = false; document.removeEventListener('visibilitychange', onVisibility); };
  }, []);
  return needsSetup ? <p role="status" className="sf-calendar-warning"><span>聊天回复需要先配置模型服务；你可以先写好草稿。</span> <Link to="/settings/model" state={modelReturn}>前往配置</Link></p> : null;
}
function shouldSendOnEnter(event: React.KeyboardEvent<HTMLTextAreaElement>): boolean {
  const touchKeyboard = window.matchMedia?.('(hover: none) and (pointer: coarse)').matches ?? false;
  return event.key === 'Enter' && !event.shiftKey && !event.altKey &&
    (!touchKeyboard || event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229;
}
const STARTER_PROMPTS = ['根据当前进度，我接下来应该做什么？', '帮我看看最近的计划是否合理', '我遇到了一些困难，想调整节奏'];
const GENERAL_PROMPTS = ['我有哪些目标，进展怎么样？', '帮我看看哪些目标需要关注', '我想开始一个新目标'];
const TOOL_LABELS: Record<string, string> = {
  get_current_plan: '当前阶段与任务',
  get_recent_execution_logs: '近期执行记录',
  get_goal_observations: '各目标的任务动态',
  get_goals_overview: '各目标与任务进度',
};
function usedToolLabels(payload: AgentMessageDto['payload']): string[] {
  if (!Array.isArray(payload?.usedTools)) return [];
  return [...new Set(payload.usedTools.filter((name): name is string =>
    typeof name === 'string' && Object.hasOwn(TOOL_LABELS, name)).map(name => TOOL_LABELS[name]))];
}
function planningIntent(payload: AgentMessageDto['payload']): string | null {
  const action = payload?.action;
  if (payload?.generatedByServer !== true || !action || typeof action !== 'object') return null;
  const draft = action as Record<string, unknown>;
  return draft.type === 'plan_review' && typeof draft.intent === 'string' && draft.intent.trim()
    ? draft.intent.slice(0, 2000) : null;
}
function goalCreationDraft(payload: AgentMessageDto['payload']): { draft: GoalDraftDto; intent: string } | null {
  const action = payload?.action;
  if (payload?.generatedByServer !== true || !action || typeof action !== 'object') return null;
  const item = action as Record<string, unknown>;
  if (item.type !== 'goal_creation' || typeof item.intent !== 'string' || !item.intent.trim() ||
      item.intent.length > 4000 || !item.draft || typeof item.draft !== 'object') return null;
  const draft = item.draft as Record<string, unknown>;
  const textOrNull = (value: unknown, max: number) => value === null ||
    (typeof value === 'string' && value.length > 0 && value.length <= max);
  if (!textOrNull(draft.title, 200) || !textOrNull(draft.category, 100) || !textOrNull(draft.completionCriteria, 2000) ||
      !(draft.priority === null || draft.priority === '高' || draft.priority === '中' || draft.priority === '低') ||
      !(draft.dueDate === null || (typeof draft.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(draft.dueDate))) ||
      !(draft.weeklyAvailableMinutes === null || (typeof draft.weeklyAvailableMinutes === 'number' &&
        Number.isInteger(draft.weeklyAvailableMinutes) && draft.weeklyAvailableMinutes >= 0 && draft.weeklyAvailableMinutes <= 10080))) return null;
  return { draft: draft as unknown as GoalDraftDto, intent: item.intent };
}
type GoalObservation = { goalId: string; goalTitle: string; blockedCount: number; overdueCount: number; dueTodayCount?: number; dueSoonCount?: number };
function observationSnapshot(payload: AgentMessageDto['payload']): { generatedAt: string; dueSoonDays: number | null; items: GoalObservation[] } | null {
  if (payload?.generatedByServer !== true || !Array.isArray(payload.usedTools) ||
      !payload.usedTools.includes('get_goal_observations') || !payload.goalObservations || typeof payload.goalObservations !== 'object') return null;
  const snapshot = payload.goalObservations as Record<string, unknown>;
  if (typeof snapshot.generatedAt !== 'string' || !Number.isFinite(Date.parse(snapshot.generatedAt)) || !Array.isArray(snapshot.items)) return null;
  const items = snapshot.items.filter((item): item is GoalObservation => !!item && typeof item === 'object' &&
    typeof item.goalId === 'string' && typeof item.goalTitle === 'string' &&
    Number.isSafeInteger(item.blockedCount) && item.blockedCount >= 0 &&
    Number.isSafeInteger(item.overdueCount) && item.overdueCount >= 0 &&
    (item.dueTodayCount === undefined || (Number.isSafeInteger(item.dueTodayCount) && item.dueTodayCount >= 0)) &&
    (item.dueSoonCount === undefined || (Number.isSafeInteger(item.dueSoonCount) && item.dueSoonCount >= 0)));
  const dueSoonDays = typeof snapshot.dueSoonDays === 'number' && Number.isSafeInteger(snapshot.dueSoonDays) && snapshot.dueSoonDays >= 0 ? snapshot.dueSoonDays : null;
  return { generatedAt: snapshot.generatedAt, dueSoonDays, items };
}
type GoalOverviewItem = { goalId: string; goalTitle: string; dueDate: string | null; taskCount: number; completedCount: number };
function overviewSnapshot(payload: AgentMessageDto['payload']): { generatedAt: string; items: GoalOverviewItem[] } | null {
  if (payload?.generatedByServer !== true || !Array.isArray(payload.usedTools) || !payload.usedTools.includes('get_goals_overview') ||
      !payload.goalOverview || typeof payload.goalOverview !== 'object') return null;
  const snapshot = payload.goalOverview as Record<string, unknown>;
  if (typeof snapshot.generatedAt !== 'string' || !Number.isFinite(Date.parse(snapshot.generatedAt)) || !Array.isArray(snapshot.items)) return null;
  const items = snapshot.items.filter((item): item is GoalOverviewItem => !!item && typeof item === 'object' &&
    typeof item.goalId === 'string' && typeof item.goalTitle === 'string' && (item.dueDate === null || typeof item.dueDate === 'string') &&
    Number.isSafeInteger(item.taskCount) && item.taskCount >= 0 && Number.isSafeInteger(item.completedCount) &&
    item.completedCount >= 0 && item.completedCount <= item.taskCount);
  return { generatedAt: snapshot.generatedAt, items };
}
type PendingMessages = Record<string, { content: string; key: string }>;
type ReminderDraft = { type: 'reminder_window'; before: number | null; after: number | null; defaultDays: number };
function reminderDraft(payload: AgentMessageDto['payload']): ReminderDraft | null {
  const action = payload?.action;
  if (payload?.generatedByServer !== true || !action || typeof action !== 'object') return null;
  const item = action as Record<string, unknown>;
  const validDays = (value: unknown) => value === null || (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 30);
  if (item.type !== 'reminder_window' || !validDays(item.before) || !validDays(item.after) ||
      typeof item.defaultDays !== 'number' || !Number.isInteger(item.defaultDays) || item.defaultDays < 0 || item.defaultDays > 30 ||
      item.before === item.after) return null;
  return item as ReminderDraft;
}
function reminderValue(value: number | null, defaultDays: number): string {
  return value === null ? `系统默认（草稿生成时为 ${defaultDays} 天）` : `${value} 天`;
}
type TaskStatusDraft = { type: 'task_status'; taskId: string; title: string; before: TaskStatus; after: TaskStatus; sourceVersion: string };
type TaskEditField = 'title' | 'dueDate' | 'priority' | 'plannedMinutes' | 'completionCriteria';
type TaskEditDraft = { type: 'task_edit'; taskId: string; title: string; field: TaskEditField; before: string | number | null; after: string | number | null; sourceVersion: string };
const TASK_EDIT_LABELS: Record<TaskEditField, string> = { title: '任务名称', dueDate: '任务期限', priority: '优先级', plannedMinutes: '预计投入', completionCriteria: '完成标准' };
function taskEditDraft(payload: AgentMessageDto['payload']): TaskEditDraft | null {
  const value = payload?.action;
  if (payload?.generatedByServer !== true || !value || typeof value !== 'object') return null;
  const action = value as Record<string, unknown>;
  if (action.type !== 'task_edit' || typeof action.taskId !== 'string' || typeof action.title !== 'string' ||
      typeof action.sourceVersion !== 'string' || typeof action.field !== 'string' || !Object.hasOwn(TASK_EDIT_LABELS, action.field) ||
      !(action.before === null || typeof action.before === 'string' || typeof action.before === 'number') ||
      !(action.after === null || typeof action.after === 'string' || typeof action.after === 'number')) return null;
  if (action.field === 'plannedMinutes' ? typeof action.after !== 'number' :
      action.field === 'dueDate' ? !(action.after === null || typeof action.after === 'string') : typeof action.after !== 'string') return null;
  return action as TaskEditDraft;
}
function taskEditValue(value: string | number | null, field: TaskEditField): string {
  if (value === null || value === '') return '未设置';
  if (field === 'plannedMinutes') return `${value} 分钟`;
  if (field === 'priority') return ({ HIGH: '高', NORMAL: '中', LOW: '低' } as Record<string, string>)[String(value)] ?? String(value);
  return String(value);
}
type GoalEditField = 'title' | 'description' | 'category' | 'priority' | 'dueDate' | 'weeklyAvailableMinutes' | 'completionCriteria';
type GoalEditDraft = { type: 'goal_edit'; goalId: string; field: GoalEditField; before: string | number | null; after: string | number | null; sourceVersion: string };
const GOAL_EDIT_LABELS: Record<GoalEditField, string> = { title: '目标名称', description: '目标描述', category: '目标分类', priority: '优先级', dueDate: '截止日期', weeklyAvailableMinutes: '每周投入', completionCriteria: '完成标准' };
function goalEditDraft(payload: AgentMessageDto['payload']): GoalEditDraft | null {
  const value = payload?.action;
  if (payload?.generatedByServer !== true || !value || typeof value !== 'object') return null;
  const action = value as Record<string, unknown>;
  if (action.type !== 'goal_edit' || typeof action.goalId !== 'string' || typeof action.sourceVersion !== 'string' ||
      typeof action.field !== 'string' || !Object.hasOwn(GOAL_EDIT_LABELS, action.field) ||
      !(action.before === null || typeof action.before === 'string' || typeof action.before === 'number') ||
      !(action.after === null || typeof action.after === 'string' || typeof action.after === 'number')) return null;
  if (action.after === null ? action.field === 'title' || action.field === 'priority' :
      action.field === 'weeklyAvailableMinutes' ? typeof action.after !== 'number' : typeof action.after !== 'string') return null;
  return action as GoalEditDraft;
}
function goalEditValue(value: string | number | null, field: GoalEditField): string {
  if (value === null || value === '') return '未设置';
  if (field === 'priority') return ({ HIGH: '高', NORMAL: '中', LOW: '低' } as Record<string, string>)[String(value)] ?? String(value);
  return field === 'weeklyAvailableMinutes' ? `${value} 分钟 / 周` : String(value);
}
type ExecutionLogDraft = { type: 'execution_log'; taskId: string; title: string; actualMinutes: number; content: string; blockedReason: string | null; idempotencyKey: string };
function executionLogDraft(payload: AgentMessageDto['payload']): ExecutionLogDraft | null {
  const action = payload?.action;
  if (payload?.generatedByServer !== true || !action || typeof action !== 'object') return null;
  const draft = action as Record<string, unknown>;
  if (draft.type !== 'execution_log' || typeof draft.taskId !== 'string' || typeof draft.title !== 'string' ||
      typeof draft.idempotencyKey !== 'string' || typeof draft.content !== 'string' || !draft.content.trim() ||
      typeof draft.actualMinutes !== 'number' || !Number.isInteger(draft.actualMinutes) || draft.actualMinutes < 0 ||
      !(draft.blockedReason === null || typeof draft.blockedReason === 'string')) return null;
  return draft as ExecutionLogDraft;
}
function taskStatusDraft(payload: AgentMessageDto['payload']): TaskStatusDraft | null {
  const action = payload?.action;
  if (payload?.generatedByServer !== true || !action || typeof action !== 'object') return null;
  const draft = action as Record<string, unknown>;
  const statuses = ['TODO', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED'];
  if (draft.type !== 'task_status' || typeof draft.taskId !== 'string' || typeof draft.title !== 'string' ||
      typeof draft.sourceVersion !== 'string' || typeof draft.before !== 'string' || typeof draft.after !== 'string' ||
      !statuses.includes(draft.before) || !statuses.includes(draft.after)) return null;
  return draft as TaskStatusDraft;
}

function readPendingMessage(sessionId: string): PendingMessages[string] | undefined {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(`goalroute.chat.pending.${sessionId}`) ?? 'null');
    if (value && typeof value === 'object' && 'content' in value && 'key' in value &&
        typeof value.content === 'string' && typeof value.key === 'string' && value.key) {
      return { content: value.content, key: value.key };
    }
  } catch { /* Session storage may be unavailable. */ }
  return undefined;
}

function savePendingMessage(sessionId: string, pending?: PendingMessages[string]) {
  try {
    const key = `goalroute.chat.pending.${sessionId}`;
    if (pending) sessionStorage.setItem(key, JSON.stringify(pending));
    else sessionStorage.removeItem(key);
  } catch { /* Keep the in-memory retry key when storage is unavailable. */ }
}

function readSessionCreateKey(goalId: string): string | null {
  try { return sessionStorage.getItem(`goalroute.chat.create.${goalId}`); }
  catch { return null; }
}

export function AgentSessionsPage() {
  const { goalId } = useParams();
  const store = useDemoStore();
  const goal = store.state.goals.find(item => item.goalId === goalId);
  if (store.error && !goal) return <Alert tone="error" title="目标读取失败" description={store.error}
    action={<Button variant="outline" onClick={() => void store.reset()}>重试</Button>} />;
  if (!goal && store.loading) return <DelayedSkeleton active label="正在读取目标" rows={3} />;
  if (!goal) return <Alert title="找不到这个目标" action={<Link to="/goals">返回目标列表</Link>} />;
  if (store.mode !== 'api') {
    return (
      <section className="sf-page sf-demo" aria-labelledby="demo-sessions">
        <span className="sf-symbol"><MessagesSquare aria-hidden="true" /></span>
        <div><h2 id="demo-sessions">演示工作区的会话记录</h2>
          <p>会话历史保存在后端。使用 API 工作区后，可查看自己的记录并追加消息。</p>
        </div>
        <div className="sf-demo-context"><span>当前目标</span><strong>{goal.title}</strong>
          <Button asChild variant="outline"><Link to={`/goals/${goal.goalId}/planning`}>查看目标规划<ChevronRight /></Link></Button>
        </div>
      </section>
    );
  }
  return <>
    {store.error && <Alert tone="error" title="目标数据刷新失败" description={`当前显示的是上次读取的数据：${store.error}`}
      action={<Button variant="outline" onClick={() => void store.refresh()}>重试刷新</Button>} />}
    <SessionBrowser key={goal.goalId} goal={goal} goals={store.state.goals} tasks={store.state.tasks} getCalendar={store.getCalendar} refresh={store.refresh} />
  </>;
}

export function GeneralSessionsPage() {
  const store = useDemoStore();
  if (store.loading) return <DelayedSkeleton active label="正在读取目标" rows={3} />;
  if (store.mode !== 'api') return <Alert title="通用对话需要连接后端" action={<Link to="/assistant">返回目标助手</Link>} />;
  return <>
    {store.error && <Alert tone="error" title="目标数据刷新失败" description={`当前显示的是上次读取的数据：${store.error}`}
      action={<Button variant="outline" onClick={() => void store.refresh()}>重试刷新</Button>} />}
    <SessionBrowser goal={null} goals={store.state.goals} tasks={store.state.tasks} getCalendar={store.getCalendar} refresh={store.refresh} />
  </>;
}

function GeneralAttention({ revision }: { revision: number }) {
  const [snapshot, setSnapshot] = useState<api.AssistantObservations | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    let sequence = 0;
    function refresh() {
      if (document.visibilityState === 'hidden') return;
      const request = ++sequence;
      void api.getAssistantObservations().then(result => {
        if (current && request === sequence) { setSnapshot(result); setFailed(false); }
      }).catch(() => { if (current && request === sequence) { setSnapshot(null); setFailed(true); } });
    }
    function onVisibility() { if (document.visibilityState === 'visible') refresh(); }
    refresh();
    const timer = window.setInterval(refresh, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener(ATTENTION_REFRESH_EVENT, refresh);
    return () => { current = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener(ATTENTION_REFRESH_EVENT, refresh); };
  }, [revision, attempt]);
  if (failed) return <p className="sf-calendar-warning" role="status">目标动态暂不可用。<button type="button" onClick={() => setAttempt(value => value + 1)}>重试</button></p>;
  if (!snapshot?.items.length) return null;
  return <section className="sf-general-attention" aria-label="值得关注的目标">
    <div><strong>值得关注</strong><span>根据当前任务状态和期限 · {formatTimestamp(snapshot.generatedAt)}</span></div>
    <ul>{snapshot.items.slice(0, 3).map(item => {
      const reasons = [item.blockedCount ? `${item.blockedCount} 项受阻` : '', item.overdueCount ? `${item.overdueCount} 项逾期` : '',
        item.dueTodayCount ? `${item.dueTodayCount} 项今天到期` : '', item.dueSoonCount ? `${item.dueSoonCount} 项近期到期` : ''].filter(Boolean);
      return <li key={item.goalId}><Link to={goalChatPath(item.goalId)}><span><strong>{item.goalTitle}</strong><small>{reasons.join(' · ')}</small></span><span>聊聊下一步 <ArrowUpRight aria-hidden="true" /></span></Link></li>;
    })}</ul>
    {snapshot.items.length > 3 && <Link to="/assistant">查看全部 {snapshot.items.length} 个目标</Link>}
  </section>;
}

function SessionBrowser({ goal, goals, tasks, getCalendar, refresh }: { goal: Goal | null; goals: Goal[]; tasks: Task[]; getCalendar: ReturnType<typeof useDemoStore>['getCalendar']; refresh: () => Promise<void> }) {
  const location = useLocation();
  const navigate = useNavigate();
  const goalId = goal?.goalId;
  const scopeKey = goalId ?? 'general';
  const [params, setParams] = useSearchParams();
  const selected = params.get('session');
  const [sessions, setSessions] = useState<AgentSessionDto[]>([]);
  const [total, setTotal] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [showAll, setShowAll] = useState(() => params.get('history') === '1');
  const [showList, setShowList] = useState(() => params.get('history') === '1');
  const historySearch = params.get('history') === '1' && typeof location.state?.historySearch === 'string'
    ? location.state.historySearch.slice(0, 200) : '';
  const [searchInput, setSearchInput] = useState(historySearch);
  const [search, setSearch] = useState(historySearch);
  const [handoffDismissed, setHandoffDismissed] = useState(false);
  const [handoffFocusId, setHandoffFocusId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [calendarRevision, setCalendarRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [firstDraft, setFirstDraft] = useState(() => readChatDraft(`new.${scopeKey}`));
  const [initialSendSession, setInitialSendSession] = useState<string | null>(null);
  const [emptyCalendar, setEmptyCalendar] = useState<{ today: string; dueSoonDays: number; sourceVersion: string } | null>(null);
  const [emptyCalendarVersion, setEmptyCalendarVersion] = useState<string | null>(null);
  const [emptyCalendarError, setEmptyCalendarError] = useState(false);
  const pendingMessages = useRef<PendingMessages>({});
  const listGeneration = useRef(0);
  const liveLocation = useRef(location.key);
  liveLocation.current = location.key;
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const sessionCreateKey = useRef<string | null>(readSessionCreateKey(scopeKey));
  const activeId = selected || (params.get('new') !== '1' && !search ? sessions.find(item => item.goalId === (goalId ?? null))?.sessionId : undefined);
  const handoff = typeof location.state?.handoffIntent === 'string' && location.state.handoffIntent.length <= 2000
    ? location.state.handoffIntent.trim() : '';
  const handoffLabel = !goal ? '建议带入的问题' : location.state?.handoffSource === 'today' ? '来自今天的任务'
    : location.state?.handoffSource === 'task' ? '来自任务列表' : location.state?.handoffSource === 'board' ? '来自任务看板' : location.state?.handoffSource === 'calendar' ? '来自任务日历' : location.state?.handoffSource === 'execution' ? '来自执行记录' : '来自通用对话的要求';
  const existingDraft = activeId ? (drafts[activeId] ?? readChatDraft(activeId)) : firstDraft;
  const back = useRef<HTMLButtonElement>(null);
  const firstMessage = useRef<HTMLTextAreaElement>(null);
  const focusNewConversation = useRef(false);
  const lastChoice = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (focusNewConversation.current && loaded && !activeId && firstMessage.current) {
      focusNewConversation.current = false;
      firstMessage.current.focus();
    }
  }, [activeId, loaded, location.key]);

  useEffect(() => {
    if (!goalId || !loaded || showAll) return;
    if (activeId) rememberGoalChat(goalId, activeId);
    else if (params.get('new') === '1' || sessions.length === 0) rememberGoalChat(goalId, null);
  }, [activeId, goalId, loaded, location.search, sessions.length, showAll]);

  useEffect(() => {
    if (params.get('history') === '1') {
      setShowAll(true); setShowList(true); setSearch(historySearch); setSearchInput(historySearch);
    }
    if (!goalId && params.get('new') === '1') { setShowAll(false); setShowList(false); setSearch(''); setSearchInput(''); }
    if (!goalId && params.get('session') && params.get('history') !== '1') { setShowAll(false); setShowList(false); setSearch(''); setSearchInput(''); }
  }, [goalId, location.key]);

  function useFirstSuggestion(value: string) {
    setFirstDraft(value);
    writeChatDraft(`new.${scopeKey}`, value);
    firstMessage.current?.focus();
  }

  useEffect(() => {
    let current = true;
    let sequence = 0;
    setEmptyCalendar(null);
    setEmptyCalendarVersion(null);
    setEmptyCalendarError(false);
    if (!loaded || activeId || !goalId) return () => { current = false; };
    function refresh() {
      if (document.visibilityState === 'hidden') return;
      const request = ++sequence;
      void getCalendar(goalId!).then(calendar => {
        if (current && request === sequence) { setEmptyCalendar({ today: calendar.today, dueSoonDays: calendar.dueSoonDays, sourceVersion: calendar.sourceVersion }); setEmptyCalendarVersion(calendar.sourceVersion); setEmptyCalendarError(false); }
      }).catch(() => { if (current && request === sequence) { setEmptyCalendar(null); setEmptyCalendarError(true); } });
    }
    function onVisibility() { if (document.visibilityState === 'visible') refresh(); }
    refresh();
    const timer = window.setInterval(refresh, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener(ATTENTION_REFRESH_EVENT, refresh);
    return () => { current = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener(ATTENTION_REFRESH_EVENT, refresh); };
  }, [activeId, calendarRevision, getCalendar, goalId, goal?.sourceVersion, loaded]);

  useEffect(() => {
    let current = true;
    listGeneration.current += 1;
    setError('');
    setLoaded(false);
    void api.listAgentSessions(PAGE_SIZE, 0, showAll ? undefined : goalId, !showAll && !goalId, ...(search ? [search] : [])).then(page => {
      if (!current) return;
      setSessions(page.items);
      setTotal(page.total);
      setLoaded(true);
    }).catch(reason => { if (current) setError(messageOf(reason)); });
    return () => { current = false; listGeneration.current += 1; };
  }, [attempt, goalId, showAll, search]);

  useEffect(() => {
    if (!showList && selected && back.current?.offsetParent) back.current.focus();
    if (showList && lastChoice.current?.offsetParent) lastChoice.current.focus();
  }, [selected, showList]);

  function select(id: string | null) {
    setShowList(!id);
    const next = new URLSearchParams(params);
    next.delete('new');
    if (id) next.delete('history');
    if (id) next.set('session', id);
    else next.delete('session');
    setParams(next, { replace: !!selected, preventScrollReset: true });
  }

  function startNew() {
    if (!activeId && firstMessage.current) firstMessage.current.focus();
    else focusNewConversation.current = true;
    setShowAll(false);
    setShowList(false);
    setSearch(''); setSearchInput('');
    const next = new URLSearchParams(params);
    next.delete('session');
    next.delete('history');
    next.set('new', '1');
    setParams(next, { preventScrollReset: true });
  }

  function showHistory() {
    setShowAll(true); setShowList(true); setSearch(''); setSearchInput('');
    const next = new URLSearchParams(params);
    next.delete('new'); next.delete('session'); next.set('history', '1');
    setParams(next, { preventScrollReset: true, state: { historySearch: '' } });
  }

  function showCurrentScope() {
    setShowAll(false); setShowList(true); setSearch(''); setSearchInput('');
    const next = new URLSearchParams(params);
    next.delete('history'); next.delete('session'); next.delete('new');
    setParams(next, { preventScrollReset: true });
  }

  function searchHistory(value: string) {
    const next = new URLSearchParams(params);
    next.delete('new'); next.delete('session'); next.set('history', '1');
    const term = value.trim();
    setShowList(true); setSearch(term); setSearchInput(term);
    setParams(next, { replace: true, preventScrollReset: true, state: { historySearch: term } });
  }

  async function create(initialDraft = '', sendImmediately = false) {
    if (busy) return;
    const origin = location.key;
    setBusy(true);
    setError('');
    try {
      const storageKey = `goalroute.chat.create.${scopeKey}`;
      if (!sessionCreateKey.current) {
        try { sessionCreateKey.current = sessionStorage.getItem(storageKey); } catch { /* Use memory only. */ }
      }
      if (!sessionCreateKey.current) {
        sessionCreateKey.current = newIdempotencyKey();
        try { sessionStorage.setItem(storageKey, sessionCreateKey.current); } catch { /* Use memory only. */ }
      }
      const added = await api.createAgentSession({ goalId: goalId ?? null, title: null }, sessionCreateKey.current);
      if (!mounted.current || liveLocation.current !== origin) return;
      sessionCreateKey.current = null;
      try { sessionStorage.removeItem(storageKey); } catch { /* Storage may be unavailable. */ }
      if (initialDraft) {
        setDrafts(items => ({ ...items, [added.sessionId]: initialDraft }));
        writeChatDraft(added.sessionId, initialDraft);
        if (initialDraft === firstDraft) {
          setFirstDraft('');
          writeChatDraft(`new.${scopeKey}`, '');
        }
      }
      if (sendImmediately && initialDraft.trim()) {
        const pending = { content: initialDraft.trim(), key: newIdempotencyKey() };
        pendingMessages.current[added.sessionId] = pending;
        savePendingMessage(added.sessionId, pending);
        setInitialSendSession(added.sessionId);
      }
      const alreadyListed = sessions.some(item => item.sessionId === added.sessionId);
      setSessions(items => [added, ...items.filter(item => item.sessionId !== added.sessionId)]);
      window.dispatchEvent(new Event(CONVERSATIONS_CHANGED));
      if (!alreadyListed) setTotal(count => count + 1);
      select(added.sessionId);
    } catch (reason) {
      if (reason instanceof HttpError && (reason.status === 400 || reason.status === 422 ||
          (reason.status === 409 && reason.code === 'IDEMPOTENCY_KEY_REUSED'))) {
        sessionCreateKey.current = null;
        try { sessionStorage.removeItem(`goalroute.chat.create.${scopeKey}`); } catch { /* Storage may be unavailable. */ }
      }
      if (mounted.current && liveLocation.current === origin) setError('新建会话失败：' + messageOf(reason));
    } finally { if (mounted.current) setBusy(false); }
  }

  async function loadMore() {
    setBusy(true);
    setError('');
    const generation = listGeneration.current;
    try {
      const page = await api.listAgentSessions(PAGE_SIZE, sessions.length, showAll ? undefined : goalId, !showAll && !goalId, ...(search ? [search] : []));
      if (generation !== listGeneration.current) return;
      setSessions(items => [...items, ...page.items.filter(item => !items.some(existing => existing.sessionId === item.sessionId))]);
      setTotal(page.total);
    } catch (reason) {
      if (generation === listGeneration.current) setError('加载更多会话失败：' + messageOf(reason));
    } finally { setBusy(false); }
  }

  function goalTitle(id: string | null) {
    return id ? goals.find(item => item.goalId === id)?.title ?? '关联目标不可用' : '通用对话';
  }

  const emptyTasks = goalId ? tasks.filter(task => task.goalId === goalId) : [];
  const emptyStale = !!emptyCalendarVersion && emptyCalendarVersion !== goal?.sourceVersion;
  const emptyBlocked = emptyTasks.filter(task => task.status === 'BLOCKED').length;
  const emptyOverdue = emptyCalendar ? emptyTasks.filter(task => isOverdueTask(task, emptyCalendar.today)).length : 0;
  const emptyToday = emptyCalendar ? emptyTasks.filter(task => isDueTodayTask(task, emptyCalendar.today)).length : 0;
  const emptySoon = emptyCalendar ? emptyTasks.filter(task => task.status !== 'COMPLETED' && task.dueDate &&
    task.dueDate > emptyCalendar.today && task.dueDate <= addDays(emptyCalendar.today, emptyCalendar.dueSoonDays)).length : 0;
  const emptyReasons = [emptyBlocked ? `${emptyBlocked} 项受阻` : '', emptyOverdue ? `${emptyOverdue} 项逾期` : '',
    emptyToday ? `${emptyToday} 项今天到期` : '', emptySoon ? `${emptySoon} 项近期到期` : ''].filter(Boolean);

  const modelReturn = {
    returnTo: `${goalId ? `/goals/${encodeURIComponent(goalId)}/sessions` : '/assistant/chat'}?new=1`,
    returnState: handoff && !handoffDismissed ? { handoffIntent: handoff, handoffSource: location.state?.handoffSource } : null,
  };

  return (
    <div className="sf-page sf-stack sf-session-page" data-general={!goal || undefined} data-history={showAll || undefined}>
      <header className="sf-session-topbar">
        <h2 className="sr-only">{goal ? '目标对话' : '目标助手'}</h2>
        <div className="sf-session-context">
          <div className="sf-session-scope" aria-label="会话范围">
            <button type="button" disabled={busy} aria-pressed={!showAll} onClick={() => { if (showAll) showCurrentScope(); }}>{goal ? '当前目标' : '通用对话'}</button>
            <button type="button" disabled={busy} aria-pressed={showAll} onClick={() => { if (!showAll) showHistory(); }}>全部会话</button>
          </div>
          <Link to={goal ? '/assistant/chat' : '/assistant'}>{goal ? '通用对话' : '选择目标'}</Link>
          {goal && <Link className="sf-goal-context" to={`/goals/${encodeURIComponent(goal.goalId)}`}>
            {goal.title}<ArrowUpRight aria-hidden="true" />
          </Link>}
        </div>
        <div className="sf-session-topbar-actions">
          <AssistantPreferences key={calendarRevision} onSaved={() => setCalendarRevision(value => value + 1)} />
          {loaded && (activeId || showAll || search) && <Button size="sm" className="sf-header-new" disabled={busy} onClick={startNew}><Plus aria-hidden="true" />新建会话</Button>}
        </div>
      </header>
      {showAll && <form className="sf-history-search" onSubmit={event => { event.preventDefault(); searchHistory(searchInput); }}>
        <label className="sr-only" htmlFor="history-search">搜索对话标题</label>
        <input id="history-search" type="search" maxLength={200} value={searchInput} onChange={event => setSearchInput(event.target.value)} placeholder="搜索对话标题" />
        <Button type="submit" variant="outline" disabled={busy}>搜索</Button>
        {search && <Button type="button" variant="ghost" disabled={busy} onClick={() => searchHistory('')}>清除搜索</Button>}
      </form>}
      {loaded && handoff && !handoffDismissed && <section className="sf-chat-action" aria-label={handoffLabel}>
        <strong>{handoffLabel}</strong><p>{handoff}</p>
        {existingDraft.trim() && <p>当前已有草稿，请先处理草稿，或自行复制上面的要求。</p>}
        {activeId && sessions.find(item => item.sessionId === activeId)?.status === 'CLOSED' && <p>当前会话已关闭，请先新建会话。</p>}
        <Button type="button" variant="outline" disabled={!!existingDraft.trim() || !!busy || !!(activeId && sessions.find(item => item.sessionId === activeId)?.status === 'CLOSED')}
          onClick={() => {
            if (activeId) { setDrafts(items => ({ ...items, [activeId]: handoff })); writeChatDraft(activeId, handoff); setShowList(false); setHandoffFocusId(activeId); }
            else { setFirstDraft(handoff); writeChatDraft(`new.${scopeKey}`, handoff); firstMessage.current?.focus(); }
            setHandoffDismissed(true);
          }}>带入输入框</Button>
        <Button type="button" variant="ghost" onClick={() => { setHandoffDismissed(true); if (!activeId) firstMessage.current?.focus(); }}>暂不带入</Button>
      </section>}
      {error && <Alert tone="error" title={loaded ? '会话操作失败' : '读取会话失败'} description={error}
        action={!loaded && <Button variant="outline" onClick={() => setAttempt(value => value + 1)}>重试</Button>} />}
      {!loaded && !error && <DelayedSkeleton active label="正在读取会话" rows={3} />}
      {loaded && activeId && sessionCreateKey.current && firstDraft.trim() && <div className="sf-welcome-attention" role="status">
        <p>上次创建会话的结果尚未确认，输入内容仍保存在本标签页。</p>
        <button type="button" disabled={busy} onClick={() => void create(firstDraft, true)}>恢复并发送 <ArrowUpRight aria-hidden="true" /></button>
      </div>}
      {loaded && <div className="sf-browser" data-history={showAll || undefined} data-has-list={showAll || sessions.length > 0 || undefined} data-view={activeId && !showList ? 'detail' : 'list'} data-empty={!search && !activeId && (sessions.length === 0 || params.get('new') === '1') || undefined}>
          <section className="sf-session-list" aria-label="会话列表">
            <h3>{search ? '搜索结果' : '最近对话'} <span aria-hidden="true">{total}</span></h3>
            {search && <p className="sr-only" role="status">找到 {total} 段对话</p>}
            {sessions.length === 0 && <p className="sf-session-list-empty">{search ? '没有找到匹配的对话' : '对话会保存在这里'}</p>}
            <ul>{sessions.map(item => (
              <li key={item.sessionId}>
                <button type="button" disabled={busy} aria-current={item.sessionId === activeId || undefined}
                  onClick={event => {
                    lastChoice.current = event.currentTarget;
                    if (item.goalId !== (goalId ?? null)) {
                      const path = item.goalId && goals.some(entry => entry.goalId === item.goalId)
                        ? `/goals/${encodeURIComponent(item.goalId)}/sessions` : '/assistant/chat';
                      navigate(`${path}?session=${encodeURIComponent(item.sessionId)}`);
                    } else {
                      select(item.sessionId);
                    }
                  }}>
                  <MessageSquare aria-hidden="true" />
                  <span><strong>{item.title || '未命名会话'}</strong>
                    <small>{SESSION_STATUS_LABEL[item.status]} · {goalTitle(item.goalId)}</small>
                    <small>{formatTimestamp(item.lastActivityAt)}</small>
                  </span><ChevronRight aria-hidden="true" />
                </button>
              </li>
            ))}</ul>
            {sessions.length < total && <Button variant="ghost" disabled={busy} onClick={() => void loadMore()}>加载更多会话</Button>}
          </section>
          <div className="sf-conversation">
      {loaded && (showAll || search) && !activeId && <div className="sf-search-placeholder">
        <MessageSquare aria-hidden="true" />
        <h3>{sessions.length ? '选择一段对话' : search ? '试试其他关键词' : '还没有对话'}</h3>
        <p>{sessions.length ? '从列表中打开，继续之前的对话。' : search ? '试试其他标题关键词，或清除搜索查看全部对话。' : '开始一段新对话后，会在这里找到它。'}</p>
      </div>}
      {loaded && !activeId && !search && !showAll && <section className="sf-demo sf-welcome" aria-labelledby="sf-welcome-title">
        <div className="sf-welcome-greeting"><span className="sf-symbol"><Sparkles aria-hidden="true" /></span>
          <h3 id="sf-welcome-title">今天想聊些什么？</h3>
          <p>{goal ? `围绕「${goal.title}」聊聊进展、困惑或下一步。` : '说说你的目标、近况或想法，我们一起找到下一步。'}</p></div>
        <ModelReadinessHint modelReturn={modelReturn} />
        <form className="sf-first-compose" onSubmit={event => { event.preventDefault(); if (firstDraft.trim()) void create(firstDraft, true); }}>
          <label className="sr-only" htmlFor="first-message">你想聊什么？</label>
          <div className="sf-first-input">
          <Textarea className="focus-visible:outline-none!" ref={firstMessage} id="first-message" value={firstDraft} maxLength={CONTENT_MAX} disabled={busy} rows={1}
            placeholder="说说你的想法，或者想要推进的事…" onChange={event => {
              setFirstDraft(event.target.value);
              writeChatDraft(`new.${scopeKey}`, event.target.value);
            }} onKeyDown={event => {
              if (shouldSendOnEnter(event)) { event.preventDefault(); if (firstDraft.trim()) void create(firstDraft, true); }
            }} />
          <div className="sf-first-actions"><span>消息会保存在对话中</span>
            <Button type="submit" disabled={busy || !firstDraft.trim()}>{busy ? '正在准备…' : '发送'}</Button></div>
          </div>
          <p className="sf-hint">内容会发送给已配置的模型服务。<Link to="/settings/model" state={modelReturn}>模型配置</Link><span className="sf-keyboard-desktop"> · Enter 发送 · Shift + Enter 换行。</span><span className="sf-keyboard-touch"> · 回车换行，点击发送。</span></p>
          {firstDraft.trim() && <p className="sf-hint">清空草稿后可使用对话建议。</p>}
        </form>
        <div className="sf-chat-prompts" aria-label="开始对话的建议">
          {(goal ? STARTER_PROMPTS : GENERAL_PROMPTS).map(prompt => <button key={prompt} type="button" disabled={busy || !!firstDraft.trim()}
            title={firstDraft.trim() ? '请先处理当前草稿' : undefined} onClick={() => useFirstSuggestion(prompt)}>
            <span>{prompt}</span><ArrowUpRight aria-hidden="true" />
          </button>)}
        </div>
        {!goal && <GeneralAttention revision={calendarRevision} />}
        {(emptyCalendar || emptyCalendarError) && !emptyStale && emptyReasons.length > 0 && <div className="sf-welcome-attention">
          <p><strong>目标动态：</strong>{emptyReasons.join(' · ')}</p>
          <button type="button" disabled={busy || !!firstDraft.trim()} title={firstDraft.trim() ? '请先处理当前草稿' : undefined}
            onClick={() => useFirstSuggestion('请结合当前任务的受阻、逾期和到期情况，帮我安排下一步。')}>梳理这些任务 <ArrowUpRight aria-hidden="true" /></button>
        </div>}
        {emptyStale && <p role="status" className="sf-calendar-warning">目标数据已变化，刷新后查看最新动态。<button type="button" onClick={() => void refresh()}>刷新</button></p>}
        {emptyTasks.length > 0 && emptyCalendarError && <p role="status" className="sf-calendar-warning">到期提醒暂时不可用。<button type="button" onClick={() => setCalendarRevision(value => value + 1)}>重试</button></p>}
        {busy && <p role="status">正在创建会话…</p>}
      </section>}
          {activeId && <section className="sf-thread" aria-label="会话正文">
            <Button type="button" ref={back} className="sf-back" variant="ghost" onClick={() => select(null)}>
              <ArrowLeft aria-hidden="true" />返回会话列表
            </Button>
            <SessionDetail key={activeId} sessionId={activeId} goalTitle={goalTitle} goals={goals} tasks={tasks} getCalendar={getCalendar} refresh={refresh} calendarRevision={calendarRevision}
              focusHandoff={handoffFocusId === activeId} onHandoffFocused={() => setHandoffFocusId(null)}
              initialSend={initialSendSession === activeId} onInitialSend={() => setInitialSendSession(null)}
              onPreferencesChanged={() => setCalendarRevision(value => value + 1)}
              pendingMessages={pendingMessages.current}
              draft={drafts[activeId] ?? readChatDraft(activeId)}
              onDraft={value => { setDrafts(items => ({ ...items, [activeId]: value })); writeChatDraft(activeId, value); }}
              onTitle={title => { setSessions(items => items.map(item => item.sessionId === activeId ? { ...item, title } : item)); if (search) setAttempt(value => value + 1); window.dispatchEvent(new Event(CONVERSATIONS_CHANGED)); }}
              onActivity={message => { setSessions(items => items.map(item => item.sessionId === message.sessionId
                ? { ...item, lastActivityAt: message.createdAt } : item)
                .sort((a, b) => Date.parse(b.lastActivityAt) - Date.parse(a.lastActivityAt))); window.dispatchEvent(new Event(CONVERSATIONS_CHANGED)); }} />
          </section>}
          </div>
        </div>}
    </div>
  );
}

function SessionDetail({ sessionId, goalTitle, goals, draft, onDraft, onTitle, onActivity, pendingMessages, tasks, getCalendar, refresh, calendarRevision, onPreferencesChanged, initialSend, onInitialSend, focusHandoff, onHandoffFocused }: {
  sessionId: string; goalTitle: (id: string | null) => string; draft: string;
  onDraft: (value: string) => void; onActivity: (message: AgentMessageDto) => void;
  onTitle: (title: string | null) => void;
  pendingMessages: PendingMessages;
  initialSend: boolean; onInitialSend: () => void;
  focusHandoff: boolean; onHandoffFocused: () => void;
  tasks: Task[];
  goals: Goal[];
  getCalendar: ReturnType<typeof useDemoStore>['getCalendar'];
  refresh: () => Promise<void>;
  calendarRevision: number;
  onPreferencesChanged: () => void;
}) {
  const [detail, setDetail] = useState<AgentSessionDetailDto | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState<{ messageId: string; text: string } | null>(null);
  const [outcome, setOutcome] = useState('');
  const [refreshWarning, setRefreshWarning] = useState('');
  const [sending, setSending] = useState(false);
  const [replyTarget, setReplyTarget] = useState<string | null>(null);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [renameTitle, setRenameTitle] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState('');
  const [calendarToday, setCalendarToday] = useState<string | null>(null);
  const [calendarVersion, setCalendarVersion] = useState<string | null>(null);
  const [calendarError, setCalendarError] = useState(false);
  const [dueSoonDays, setDueSoonDays] = useState(0);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [applied, setApplied] = useState<string[]>([]);
  const messageInput = useRef<HTMLTextAreaElement>(null);
  const renameInput = useRef<HTMLInputElement>(null);
  const renameButton = useRef<HTMLButtonElement>(null);
  const wasRenaming = useRef(false);
  const titleRevision = useRef(0);
  const latestMessage = useRef<HTMLLIElement>(null);
  const initialSendStarted = useRef(false);
  const goalVersion = goals.find(goal => goal.goalId === detail?.goalId)?.sourceVersion;

  useEffect(() => {
    if (renaming) { wasRenaming.current = true; renameInput.current?.focus(); renameInput.current?.select(); }
    else if (wasRenaming.current) { wasRenaming.current = false; renameButton.current?.focus(); }
  }, [renaming]);

  async function saveTitle(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = renameTitle.trim();
    if (!title || renameBusy) return;
    setRenameBusy(true); setRenameError('');
    try {
      const updated = await api.renameAgentSession(sessionId, title);
      titleRevision.current += 1;
      setDetail(current => current ? { ...current, title: updated.title } : current);
      onTitle(updated.title);
      setRenaming(false);
    } catch (reason) { setRenameError(messageOf(reason)); }
    finally { setRenameBusy(false); }
  }

  useEffect(() => {
    if (focusHandoff && detail && messageInput.current && !messageInput.current.disabled) {
      messageInput.current.focus();
      onHandoffFocused();
    }
  }, [focusHandoff, detail]);

  useEffect(() => {
    let current = true;
    setError('');
    const pending = pendingMessages[sessionId] ?? readPendingMessage(sessionId);
    if (pending) {
      pendingMessages[sessionId] = pending;
      if (!draft) onDraft(pending.content);
    }
    void api.getAgentSession(sessionId).then(data => { if (current) {
      setDetail(data);
      const last = data.messages.at(-1);
      setReplyTarget(!pending && last?.role === 'USER' ? last.messageId : null);
    } })
      .catch(reason => { if (current) setError(messageOf(reason)); });
    return () => { current = false; };
  }, [sessionId, attempt]);

  useEffect(() => {
    let current = true;
    let sequence = 0;
    setCalendarToday(null);
    setCalendarVersion(null);
    setCalendarError(false);
    setDueSoonDays(0);
    if (!detail?.goalId) return () => { current = false; };
    const goalId: string = detail.goalId;
    function refresh() {
      if (document.visibilityState === 'hidden') return;
      const request = ++sequence;
      void getCalendar(goalId).then(calendar => {
        if (current && request === sequence) { setCalendarToday(calendar.today); setCalendarVersion(calendar.sourceVersion); setDueSoonDays(calendar.dueSoonDays); setCalendarError(false); }
      }).catch(() => { if (current && request === sequence) { setCalendarToday(null); setCalendarError(true); } });
    }
    function onVisibility() { if (document.visibilityState === 'visible') refresh(); }
    refresh();
    const timer = window.setInterval(refresh, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener(ATTENTION_REFRESH_EVENT, refresh);
    return () => { current = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener(ATTENTION_REFRESH_EVENT, refresh); };
  }, [detail?.goalId, goalVersion, getCalendar, calendarRevision]);

  async function requestReply(messageId: string) {
    const { message } = await api.replyToAgentMessage(sessionId, messageId);
    setDetail(current => current && !current.messages.some(item => item.messageId === message.messageId)
      ? { ...current, lastActivityAt: message.createdAt, messages: [...current.messages, message] } : current);
    onActivity(message);
    setReplyTarget(null);
  }

  async function retryReply() {
    if (!replyTarget || sending) return;
    setSending(true); setError('');
    try { await requestReply(replyTarget); } catch (reason) { setError(messageOf(reason)); }
    finally { setSending(false); }
  }

  async function copyReply(message: AgentMessageDto) {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopiedMessageId(message.messageId);
    } catch {
      setOutcome('复制失败，请手动选择回复内容。');
    }
  }

  async function refreshAfterAction() {
    try {
      await refresh();
      setRefreshWarning('');
    } catch {
      setRefreshWarning('数据刷新失败，请重试刷新以查看最新状态。');
    }
  }

  async function confirmTaskDraft(messageId: string, action: TaskStatusDraft) {
    if (confirming) return;
    setConfirming(messageId);
    setActionError(null); setOutcome('');
    try {
      await api.updateTaskStatus(action.taskId, { status: action.after, sourceVersion: action.sourceVersion });
      setApplied(items => [...items, messageId]);
      setOutcome('任务状态已更新。');
      await refreshAfterAction();
    } catch (reason) {
      setActionError({ messageId, text: `更新失败：${messageOf(reason)}。请刷新数据后重新提出请求。` });
      await refreshAfterAction();
    } finally { setConfirming(null); }
  }

  async function confirmTaskEdit(messageId: string, action: TaskEditDraft) {
    if (confirming) return;
    setConfirming(messageId);
    setActionError(null); setOutcome('');
    try {
      await api.updateTaskStatus(action.taskId, { sourceVersion: action.sourceVersion, [action.field]: action.after });
      setApplied(items => [...items, messageId]);
      setOutcome('任务已更新。');
      await refreshAfterAction();
    } catch (reason) {
      setActionError({ messageId, text: `更新失败：${messageOf(reason)}。请刷新数据后重新提出请求。` });
      await refreshAfterAction();
    } finally { setConfirming(null); }
  }

  async function confirmLogDraft(messageId: string, action: ExecutionLogDraft) {
    if (confirming) return;
    setConfirming(messageId);
    setActionError(null); setOutcome('');
    try {
      await api.createExecutionLog(action.taskId, { actualMinutes: action.actualMinutes, content: action.content,
        blockedReason: action.blockedReason, recordedAt: null }, action.idempotencyKey);
      setApplied(items => [...items, messageId]);
      setOutcome('执行记录已保存。');
      await refreshAfterAction();
    } catch (reason) {
      setActionError({ messageId, text: `保存失败：${messageOf(reason)}。可以再次确认以检查保存结果。` });
    } finally { setConfirming(null); }
  }

  async function confirmGoalDraft(messageId: string, action: GoalEditDraft) {
    if (confirming) return;
    setConfirming(messageId);
    setActionError(null); setOutcome('');
    try {
      await api.updateGoal(action.goalId, { sourceVersion: action.sourceVersion, [action.field]: action.after });
      setApplied(items => [...items, messageId]);
      setOutcome('目标已更新。');
      await refreshAfterAction();
    } catch (reason) {
      setActionError({ messageId, text: `更新失败：${messageOf(reason)}。请刷新数据后重新提出请求。` });
      await refreshAfterAction();
    } finally { setConfirming(null); }
  }

  async function confirmReminderDraft(messageId: string, action: ReminderDraft) {
    if (confirming) return;
    setConfirming(messageId); setActionError(null); setOutcome('');
    try {
      await api.updateAssistantPreferences(action.after, action.before);
      setApplied(items => [...items, messageId]);
      setOutcome('提醒范围已更新。');
      window.dispatchEvent(new Event(ATTENTION_REFRESH_EVENT));
      onPreferencesChanged();
    } catch (reason) {
      try {
        const current = await api.getAssistantPreferences();
        if (current.dueSoonDays === action.after) {
          setApplied(items => [...items, messageId]);
          setOutcome('当前提醒范围已是所选设置。');
          window.dispatchEvent(new Event(ATTENTION_REFRESH_EVENT));
          onPreferencesChanged();
        } else {
          setActionError({ messageId, text: `未能更新提醒设置：${messageOf(reason)}。请检查当前设置后重新提出请求。` });
        }
      } catch {
        setActionError({ messageId, text: '暂时无法确认提醒设置的保存结果，请稍后重试。' });
      }
    } finally { setConfirming(null); }
  }

  async function append() {
    const pending = pendingMessages[sessionId];
    const content = pending?.content ?? draft.trim();
    if (!detail || detail.status === 'CLOSED' || !content || sending || replyTarget) return;
    setSending(true);
    setOutcome('');
    setError('');
    if (!pending) pendingMessages[sessionId] = { content, key: newIdempotencyKey() };
    savePendingMessage(sessionId, pendingMessages[sessionId]);
    try {
      const { message, replayed } = await api.appendAgentMessage(detail.sessionId, { role: 'USER', content }, pendingMessages[sessionId].key);
      setDetail(current => current && !current.messages.some(item => item.messageId === message.messageId)
        ? { ...current, lastActivityAt: message.createdAt, messages: [...current.messages, message] } : current);
      delete pendingMessages[sessionId];
      savePendingMessage(sessionId);
      if (!replayed) onActivity(message);
      if (!detail.title) {
        const revision = titleRevision.current;
        void api.getAgentSession(sessionId).then(updated => {
          if (titleRevision.current !== revision) return;
          setDetail(current => current ? { ...current, title: updated.title } : current);
          onTitle(updated.title);
        }).catch(() => { /* The title will be picked up on the next session load. */ });
      }
      if (draft.trim() === content) onDraft('');
      setReplyTarget(message.messageId);
      await requestReply(message.messageId);
      setOutcome('回复已生成。');
    } catch (reason) {
      if (!pending && reason instanceof HttpError && (reason.status === 400 || reason.status === 422)) {
        delete pendingMessages[sessionId];
        savePendingMessage(sessionId);
      }
      setError(messageOf(reason));
    }
    finally { setSending(false); }
  }

  useEffect(() => {
    if (!initialSend || !detail || initialSendStarted.current) return;
    initialSendStarted.current = true;
    onInitialSend();
    void append();
  }, [detail, initialSend]);

  if (!detail) return error
    ? <Alert tone="error" title="读取正文失败" description={error}
        action={<Button variant="outline" onClick={() => setAttempt(value => value + 1)}>重试</Button>} />
    : <DelayedSkeleton active label="正在读取会话正文" rows={3} />;
  const closed = detail.status === 'CLOSED';
  const pending = pendingMessages[sessionId];
  const goalTasks = tasks.filter(task => task.goalId === detail.goalId);
  const currentGoal = goals.find(goal => goal.goalId === detail.goalId);
  const observationsStale = !!calendarVersion && (!currentGoal || currentGoal.sourceVersion !== calendarVersion);
  const blockedCount = goalTasks.filter(task => task.status === 'BLOCKED').length;
  const overdueCount = calendarToday ? goalTasks.filter(task => isOverdueTask(task, calendarToday)).length : 0;
  const dueTodayCount = calendarToday ? goalTasks.filter(task => isDueTodayTask(task, calendarToday)).length : 0;
  const dueSoonCount = calendarToday ? goalTasks.filter(task => task.status !== 'COMPLETED' && task.dueDate &&
    task.dueDate > calendarToday && task.dueDate <= addDays(calendarToday, dueSoonDays)).length : 0;
  const observations = [
    ...(blockedCount ? [{ label: `${blockedCount} 项任务处于受阻状态`, prompt: '请结合当前受阻任务，帮我分析下一步。' }] : []),
    ...(overdueCount ? [{ label: `${overdueCount} 项未完成任务已逾期`, prompt: '请帮我梳理逾期任务，并建议如何调整。' }] : []),
    ...(dueTodayCount ? [{ label: `${dueTodayCount} 项未完成任务今天到期`, prompt: '请帮我看看今天到期的任务，建议我先做什么。' }] : []),
    ...(dueSoonCount ? [{ label: `${dueSoonCount} 项未完成任务将在未来 ${dueSoonDays} 天到期`, prompt: `请帮我梳理未来 ${dueSoonDays} 天到期的任务，并建议如何安排。` }] : []),
  ];
  return (
    <>
      <header className="sf-thread-head">
        {renaming ? <form className="sf-rename" onSubmit={event => void saveTitle(event)} onKeyDown={event => {
          if (event.key === 'Escape' && !renameBusy) { event.preventDefault(); setRenaming(false); }
        }}>
          <label className="sr-only" htmlFor="session-title">对话标题</label>
          <Input ref={renameInput} id="session-title" value={renameTitle} maxLength={200} disabled={renameBusy} onChange={event => setRenameTitle(event.target.value)} />
          <Button type="submit" size="sm" disabled={renameBusy || !renameTitle.trim()}>{renameBusy ? '保存中…' : '保存'}</Button>
          <Button type="button" size="sm" variant="ghost" disabled={renameBusy} onClick={() => setRenaming(false)}>取消</Button>
          {renameError && <p role="alert">{renameError}</p>}
        </form> : <div className="sf-thread-title"><h3>{detail.title || '未命名会话'}</h3>
          <Button ref={renameButton} type="button" size="sm" variant="ghost" disabled={sending} onClick={() => { setRenameTitle(detail.title ?? ''); setRenameError(''); setRenaming(true); }}>重命名</Button></div>}
        <p className="sf-thread-meta">{goalTitle(detail.goalId)} · {SESSION_STATUS_LABEL[detail.status]}
          {detail.messages.length > 0 && <> · 开始于 {formatTimestamp(detail.startedAt)} · 共 {detail.messages.length} 条消息</>}
        </p>
      </header>
      {detail.messages.length >= 4 && <div className="sf-thread-jumps">
        <button type="button" onClick={() => latestMessage.current?.scrollIntoView({ block: 'start' })}>最新消息 <span aria-hidden="true">↓</span></button>
        {!closed && !sending && !pending && <button type="button"
          onClick={() => messageInput.current?.focus()}>写消息 <span aria-hidden="true">↓</span></button>}
      </div>}
      {!closed && goalTasks.length > 0 && calendarError && <p role="status" className="sf-calendar-warning">到期提醒暂时不可用。<button type="button" onClick={onPreferencesChanged}>重试</button></p>}
      {!closed && observationsStale && <p role="status" className="sf-calendar-warning">目标数据已变化，刷新后查看最新动态。<button type="button" onClick={() => void refreshAfterAction()}>刷新</button></p>}
      {!closed && (calendarVersion || calendarError) && !observationsStale && detail.goalId && observations.length > 0 && <section className="sf-observations" aria-label="目标动态">
        <div><strong>目标动态</strong><span>根据当前任务状态和期限</span></div>
        {observations.map(item => <button key={item.label} type="button" disabled={sending || !!pending || !!draft.trim() || !!replyTarget}
          title={draft.trim() ? '清空输入后可使用建议' : undefined}
          onClick={() => { onDraft(item.prompt); messageInput.current?.focus(); }}>
          <span>{item.label}</span><span>一起看看 <ArrowUpRight aria-hidden="true" /></span>
        </button>)}
      </section>}
      {detail.messages.length ? (
        <ol className="sf-messages" aria-label="对话消息">{detail.messages.map((message, index) => {
          const action = message.role === 'ASSISTANT' ? taskStatusDraft(message.payload) : null;
          const taskEdit = message.role === 'ASSISTANT' ? taskEditDraft(message.payload) : null;
          const editTask = taskEdit && tasks.find(task => task.taskId === taskEdit.taskId && task.goalId === detail.goalId);
          const logAction = message.role === 'ASSISTANT' ? executionLogDraft(message.payload) : null;
          const goalAction = message.role === 'ASSISTANT' ? goalEditDraft(message.payload) : null;
          const reminderAction = message.role === 'ASSISTANT' ? reminderDraft(message.payload) : null;
          const newGoal = message.role === 'ASSISTANT' ? goalCreationDraft(message.payload) : null;
          const logTask = logAction && tasks.find(task => task.taskId === logAction.taskId && task.goalId === detail.goalId);
          const actionTask = action && tasks.find(task => task.taskId === action.taskId && task.goalId === detail.goalId);
          const actionGoal = goals.find(goal => goal.goalId === detail.goalId);
          const observations = message.role === 'ASSISTANT' ? observationSnapshot(message.payload) : null;
          const overview = message.role === 'ASSISTANT' ? overviewSnapshot(message.payload) : null;
          const handoffAction = message.role === 'ASSISTANT' && message.payload?.generatedByServer === true &&
            message.payload.action && typeof message.payload.action === 'object' ? message.payload.action as Record<string, unknown> : null;
          const choiceIntent = handoffAction?.type === 'goal_choice' && typeof handoffAction.intent === 'string' &&
            handoffAction.intent.length <= 2000 && Array.isArray(handoffAction.goalIds) && handoffAction.goalIds.every(id => typeof id === 'string')
            ? handoffAction.intent : null;
          const overviewIntent = choiceIntent ?? (!detail.goalId
            ? detail.messages.slice(0, index).reverse().find(item => item.role === 'USER')?.content.slice(0, 2000) : undefined);
          const stale = !!action && (!actionTask || actionTask.status !== action.before || actionGoal?.sourceVersion !== action.sourceVersion);
          return (
          <li key={message.messageId} ref={index === detail.messages.length - 1 ? latestMessage : undefined} data-role={message.role}>
            <div className="sf-message-meta"><strong className={message.role === 'USER' ? "sr-only" : undefined}>{MESSAGE_ROLE_LABEL[message.role]}</strong>
              <time dateTime={message.createdAt}>{formatTimestamp(message.createdAt)}</time></div>
            {message.role === 'ASSISTANT'
              ? <div className="sf-message-content"><Markdown skipHtml remarkPlugins={[remarkGfm]} components={{
                a: ({ href, children, ...props }) => <a {...props} href={href} {...(/^(?:https?:)?\/\//i.test(href ?? '') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{children}</a>,
              }}>{message.content}</Markdown></div>
              : <p>{message.content}</p>}
            {message.role === 'ASSISTANT' && usedToolLabels(message.payload).length > 0 && (
              <p className="sf-tool-badge">已查询：{usedToolLabels(message.payload).join('、')}</p>
            )}
            {observations && <section className="sf-observation-snapshot" aria-label="查询时的目标汇总">
              <strong>查询时的目标汇总</strong><p>查询于 {formatTimestamp(observations.generatedAt)}，当前状态可能已变化。</p>
              {observations.items.length ? <ul>{observations.items.map(item => <li key={item.goalId}>
                <span>{item.goalTitle} · {item.blockedCount} 项受阻 · {item.overdueCount} 项逾期{item.dueTodayCount ? ` · ${item.dueTodayCount} 项今天到期` : ''}{item.dueSoonCount && observations.dueSoonDays !== null ? ` · ${item.dueSoonCount} 项未来 ${observations.dueSoonDays} 天到期` : ''}</span>
                {goals.some(goal => goal.goalId === item.goalId) && <Link to={`/goals/${encodeURIComponent(item.goalId)}/sessions`}>进入目标对话 <ArrowUpRight aria-hidden="true" /></Link>}
              </li>)}</ul> : <p>{observations.dueSoonDays === null ? '查询时没有受阻或逾期的任务。' : '查询时没有受阻、逾期或近期到期的任务。'}</p>}
            </section>}
            {overview && <section className="sf-observation-snapshot" aria-label="查询时的目标进度">
              <strong>{choiceIntent ? '选择要继续的目标' : '查询时的目标进度'}</strong><p>查询于 {formatTimestamp(overview.generatedAt)}，当前状态可能已变化。</p>
              {overview.items.length ? <ul>{overview.items.filter(item => !choiceIntent || (handoffAction?.goalIds as string[]).includes(item.goalId)).map(item => {
                const currentGoal = goals.find(goal => goal.goalId === item.goalId);
                const ambiguous = !!choiceIntent || overview.items.filter(other => other.goalTitle.trim().toLocaleLowerCase() === item.goalTitle.trim().toLocaleLowerCase()).length > 1;
                return <li key={item.goalId}>
                <span>{item.goalTitle} · {item.taskCount ? `已完成 ${item.completedCount} / ${item.taskCount} 项` : '尚无任务'}{item.dueDate ? ` · 截止 ${item.dueDate}` : ''}</span>
                {ambiguous && currentGoal && <span>分类：{currentGoal.category || '未分类'} · 创建于 {formatTimestamp(currentGoal.createdAt)}</span>}
                {currentGoal && <div className="sf-snapshot-links">
                  {ambiguous && <Link to={`/goals/${encodeURIComponent(item.goalId)}`}>查看目标详情 <ArrowUpRight aria-hidden="true" /></Link>}
                  <Link to={`/goals/${encodeURIComponent(item.goalId)}/sessions`}
                    state={overviewIntent ? { handoffIntent: overviewIntent } : undefined}>进入目标对话 <ArrowUpRight aria-hidden="true" /></Link>
                </div>}
              </li>; })}</ul> : <p>查询时没有目标。</p>}
            </section>}
            {message.role === 'ASSISTANT' && <button type="button" className="sf-copy-reply"
              onClick={() => void copyReply(message)} aria-label={copiedMessageId === message.messageId ? '回复已复制' : '复制回复'}>
              {copiedMessageId === message.messageId ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              {copiedMessageId === message.messageId ? '已复制' : '复制'}
            </button>}
            {handoffAction?.type === 'goal_handoff' && typeof handoffAction.goalId === 'string' &&
              typeof handoffAction.intent === 'string' && handoffAction.intent.length <= 2000 &&
              goals.some(goal => goal.goalId === handoffAction.goalId) && <div className="sf-chat-action">
                <strong>继续到目标对话</strong><p>要求：{handoffAction.intent}</p>
                <Button asChild variant="outline"><Link to={`/goals/${encodeURIComponent(handoffAction.goalId)}/sessions`}
                  state={{ handoffIntent: handoffAction.intent }}>进入{goalTitle(handoffAction.goalId)}的对话<ArrowUpRight aria-hidden="true" /></Link></Button>
              </div>}
            {message.role === 'ASSISTANT' && detail.goalId && message.payload?.generatedByServer === true &&
              Array.isArray(message.payload.usedTools) && message.payload.usedTools.includes('prepare_plan_review') && (
                <div className="sf-chat-action">
                  <p>可以先检查你的要求，再生成方案审阅差异。</p>
                  {planningIntent(message.payload) && <p>整理的要求：{planningIntent(message.payload)}</p>}
                  <Button asChild variant="outline"><Link to={`/goals/${detail.goalId}/planning`}
                    state={{ originSessionId: detail.sessionId, intent: planningIntent(message.payload) ?? detail.messages.slice(0, index).reverse().find(item => item.role === 'USER')?.content.slice(0, 2000) ?? '' }}>
                    检查要求并规划<ArrowUpRight aria-hidden="true" />
                  </Link></Button>
                </div>
              )}
            {newGoal && <section className="sf-chat-action" aria-label="新目标草稿">
              <strong>新目标草稿：{newGoal.draft.title ?? '名称待填写'}</strong>
              <p>整理的要求：{newGoal.intent}</p>
              {message.payload?.actionResult === 'goal_unavailable' ? <p>此草稿曾创建目标，但目标目前不可用。</p> : typeof message.payload?.createdGoalId === 'string' ? <>
                <p>目标已创建。</p><Link to={`/goals/${encodeURIComponent(message.payload.createdGoalId)}`}>查看目标 <ArrowUpRight aria-hidden="true" /></Link>
              </> : <>
              <p>尚未创建。请检查草稿并补充缺失的信息。</p>
              <Button asChild variant="outline"><Link to="/goals/new" state={{ fromAssistant: true, goalDraft: newGoal.draft,
                sourceText: newGoal.intent, sourceLabel: 'conversation', sourceMessageId: message.messageId,
                returnTo: `${detail.goalId ? `/goals/${encodeURIComponent(detail.goalId)}/sessions` : '/assistant/chat'}?session=${encodeURIComponent(detail.sessionId)}` }}>检查并创建目标<ArrowUpRight aria-hidden="true" /></Link></Button>
              </>}
            </section>}
            {action && <section className="sf-chat-action" aria-label="任务状态修改">
              <strong>{action.title}</strong>
              <p>状态：{TASK_STATUS_LABEL[action.before]} → {TASK_STATUS_LABEL[action.after]}</p>
              {applied.includes(message.messageId) || message.payload?.actionResult === 'updated' ? <p>任务状态已更新</p> : stale ? <p>任务或目标已变化，请重新提出请求。</p> : <>
                <p>确认后会更新任务状态。</p>
                <Button type="button" disabled={!!confirming} onClick={() => void confirmTaskDraft(message.messageId, action)}>
                  {confirming === message.messageId ? '正在更新…' : '确认更新任务状态'}
                </Button>
              </>}
            </section>}
            {taskEdit && <section className="sf-chat-action" aria-label="任务修改">
              <strong>{taskEdit.title} · 修改{TASK_EDIT_LABELS[taskEdit.field]}</strong>
              <p>当前：{taskEditValue(taskEdit.before, taskEdit.field)}</p>
              <p>修改为：{taskEditValue(taskEdit.after, taskEdit.field)}</p>
              {applied.includes(message.messageId) || message.payload?.actionResult === 'updated' ? <p>任务已更新</p> :
                !editTask || actionGoal?.sourceVersion !== taskEdit.sourceVersion ? <p>任务或目标已变化，请重新提出请求。</p> :
                  <Button type="button" disabled={!!confirming} onClick={() => void confirmTaskEdit(message.messageId, taskEdit)}>
                    {confirming === message.messageId ? '正在更新…' : '确认更新任务'}
                  </Button>}
            </section>}
            {logAction && <section className="sf-chat-action" aria-label="执行记录">
              <strong>{logAction.title}</strong>
              <p>投入 {logAction.actualMinutes} 分钟 · 记录时间为保存时</p>
              <p>完成内容：{logAction.content}</p>
              {logAction.blockedReason && <p>受阻原因：{logAction.blockedReason}</p>}
              {applied.includes(message.messageId) || message.payload?.actionResult === 'saved' ? <p>执行记录已保存</p> : !logTask || logTask.title !== logAction.title ?
                <p>任务已变化或不可用，请重新提出请求。</p> : <Button type="button" disabled={!!confirming}
                  onClick={() => void confirmLogDraft(message.messageId, logAction)}>
                  {confirming === message.messageId ? '正在保存…' : '确认保存执行记录'}
                </Button>}
            </section>}
            {goalAction && <section className="sf-chat-action" aria-label="目标修改">
              <strong>修改{GOAL_EDIT_LABELS[goalAction.field]}</strong>
              <p>目标：{goalTitle(goalAction.goalId)}</p>
              <p>当前：{goalEditValue(goalAction.before, goalAction.field)}</p>
              <p>修改为：{goalEditValue(goalAction.after, goalAction.field)}</p>
              {applied.includes(message.messageId) || message.payload?.actionResult === 'updated' ? <p>目标已更新</p> :
                goalAction.goalId !== detail.goalId || actionGoal?.sourceVersion !== goalAction.sourceVersion ?
                  <p>目标已变化，请重新提出请求。</p> : <Button type="button" disabled={!!confirming}
                    onClick={() => void confirmGoalDraft(message.messageId, goalAction)}>
                    {confirming === message.messageId ? '正在更新…' : '确认更新目标'}
                  </Button>}
            </section>}
            {reminderAction && <section className="sf-chat-action" aria-label="提醒设置修改">
              <strong>调整近期到期提醒范围</strong>
              <p>当前：{reminderValue(reminderAction.before, reminderAction.defaultDays)}</p>
              <p>修改为：{reminderValue(reminderAction.after, reminderAction.defaultDays)}</p>
              <p>只影响你的提醒范围；受阻和逾期提示不变。</p>
              {applied.includes(message.messageId) || message.payload?.actionResult === 'current_value_matches' ? <p>当前提醒范围已是所选设置</p> :
                message.payload?.actionResult === 'changed' ? <p>提醒设置已变化，请重新提出请求。</p> :
                  <Button type="button" disabled={!!confirming} onClick={() => void confirmReminderDraft(message.messageId, reminderAction)}>
                    {confirming === message.messageId ? '正在保存…' : '确认更新提醒设置'}
                  </Button>}
            </section>}
            {actionError?.messageId === message.messageId && <Alert tone="error" title="操作未完成" description={actionError.text}
              action={<Button type="button" variant="outline" onClick={() => setActionError(null)}>关闭提示</Button>} />}
          </li>
        ); })}</ol>
      ) : null}
      {!detail.messages.length && <div className="sf-thread-empty">
        <span className="sf-chat-mark"><Sparkles aria-hidden="true" /></span>
        <h4>从哪里开始？</h4>
        <p>告诉我你的进展、困惑或想法，我们一起理清下一步。</p>
        {!closed && !draft.trim() && !pending && <div className="sf-chat-prompts" aria-label="对话建议">
          {(detail.goalId ? STARTER_PROMPTS : GENERAL_PROMPTS).map(suggestion => (
            <button key={suggestion} type="button" onClick={() => { onDraft(suggestion); messageInput.current?.focus(); }}>
              <span>{suggestion}</span><ArrowUpRight aria-hidden="true" />
            </button>
          ))}
        </div>}
        <span className="sr-only">还没有消息</span>
      </div>}
      {error && <Alert tone="error" title="发送或回复失败" description={error.replace(/^CHAT_PROVIDER_FAILED[：:]\s*/, '')}
        action={error.startsWith('CHAT_PROVIDER_FAILED')
          ? <Button asChild variant="outline"><Link to="/settings/model" state={{ returnTo: `${detail.goalId && goals.some(goal => goal.goalId === detail.goalId)
            ? `/goals/${encodeURIComponent(detail.goalId)}/sessions` : '/assistant/chat'}?session=${encodeURIComponent(detail.sessionId)}` }}>检查模型配置</Link></Button>
          : <Button type="button" variant="outline" disabled={sending} onClick={() => setAttempt(value => value + 1)}>刷新会话</Button>} />}
      {closed ? <p className="sf-compose">会话已关闭，仅供查阅。</p> : (
        <form className="sf-compose" onSubmit={event => { event.preventDefault(); void append(); }}>
          <label className="sr-only" htmlFor="session-message">与智能体对话</label>
          <div className="sf-compose-input">
          <Textarea className="focus-visible:outline-none!" ref={messageInput} id="session-message" rows={1} value={draft} maxLength={CONTENT_MAX} disabled={sending || !!pending}
            placeholder="说说你的想法，或者想要推进的事…" onChange={event => onDraft(event.target.value)}
            onKeyDown={event => {
              if (shouldSendOnEnter(event)) {
                event.preventDefault();
                void append();
              }
            }} />
          <div className="sf-compose-foot"><span>{draft.length} / {CONTENT_MAX}</span>
            <Button type="submit" disabled={sending || initialSend || !!replyTarget || (!pending && !draft.trim())}>{sending || initialSend ? '正在回复…' : pending ? '核对并重试发送' : '发送'}</Button>
          </div>
          </div>
          {pending && <div role="status" className="sf-hint"><p>上一条消息的发送结果尚未确认。请先核对并重试，其他草稿会保留。</p>
            <p>待核对：{pending.content}</p></div>}
          {sending && <p role="status" className="sf-hint">正在等待智能体回复，请稍候。</p>}
          <p className="sf-hint"><span className="sf-keyboard-desktop">Enter 发送 · Shift + Enter 换行。</span><span className="sf-keyboard-touch">回车换行，点击发送。</span> 助手建议请自行判断，变更须经确认。</p>
          <div className="sf-compose-foot sf-compose-actions">
            <details className="sf-chat-privacy"><summary>了解对话和草稿</summary><p>对话会向已配置的模型服务发送消息{detail.goalId ? '与当前目标信息，并按需查询任务、近期执行记录' : ''}，并可按需查询各目标进度和任务动态汇总。 <Link to="/settings/model">模型配置</Link></p><p>草稿在退出登录时清除；发送结果未确认的消息会留在本标签页供重试。</p></details>
            {replyTarget && <Button type="button" variant="outline" disabled={sending} onClick={() => void retryReply()}>重试回复</Button>}
            {replyTarget && <Button type="button" variant="ghost" disabled={sending} onClick={() => { setReplyTarget(null); setError(''); }}>暂不重试，继续提问</Button>}
            {detail.goalId && <Button asChild variant="outline"><Link to={`/goals/${detail.goalId}/planning`}
              state={{ originSessionId: detail.sessionId, intent: [...detail.messages].reverse().find(item => item.role === 'USER')?.content.slice(0, 2000) ?? '' }}>前往方案审阅</Link></Button>}
          </div>
        </form>
      )}
      {outcome && <p role="status" className="sf-hint">{outcome}</p>}
      {refreshWarning && <Alert tone="error" title="数据刷新失败" description={refreshWarning}
        action={<Button type="button" variant="outline" onClick={() => void refreshAfterAction()}>重试刷新</Button>} />}
    </>
  );
}
