import { useEffect, useRef, useState } from 'react';
import '../studio-review.css';
import { ArrowLeft } from 'lucide-react';
import { goalChatPath } from '../goal-chat-location';
import { formatTimestamp, formatMinutes } from '../utils/format';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import * as api from '../api/client';
import { describeConfirmation } from '../api/adapter';
import { toast } from 'sonner';
import { Alert } from '../components/ui/alert';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import { Input } from '../components/ui/input';
import { Select } from '../components/ui/select';
import { Textarea } from '../components/ui/textarea';
import { ConfirmApplyBar } from '../components/ConfirmApplyBar';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { EmptyState } from '../components/EmptyState';
import { PendingProposalBanner } from '../components/PendingProposalBanner';
import { ProposalDiffView } from '../components/ProposalDiffView';
import { API_TAG_TEXT, ENTITY_LABEL, MOCK_TAG_TEXT, MODE_LABEL, OPERATION_LABEL } from '../labels';
import { hasEffectiveChange, isTaskDraft, stagesForGoal, tasksForGoal } from '../mock/engine';
import { useDemoStore, type OperationResult } from '../store';
import type { ChangeCommand, PriorityLabel, ProposalDiff, TaskDraft } from '../types';
import { DATE_PLACEHOLDER } from '../utils/dateInput';
import { readConfirmationKey } from '../confirmation-keys';

interface Outcome {
  tone: 'success' | 'error' | 'info';
  text: string;
}

export function formatProposalSummary(summary: string): string {
  return /^Planner output via provider=([a-z0-9_-]+)(?:\(([^)]+)\))?\.?$/i.test(summary)
    ? '已结合当前目标与任务进度生成规划建议，请核对下方差异后决定是否应用。'
    : summary;
}

interface SavedGeneration {
  goalId: string;
  requestId: string;
  kind: 'initial' | 'adjustment';
  intent: string;
}

function readSavedGeneration(goalId: string): SavedGeneration | null {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(`goalroute.planning.${goalId}`) ?? 'null');
    if (saved && typeof saved === 'object') {
      const item = saved as Partial<SavedGeneration>;
      if (item.goalId === goalId && typeof item.requestId === 'string' && item.requestId &&
          (item.kind === 'initial' || item.kind === 'adjustment') && typeof item.intent === 'string') {
        return item as SavedGeneration;
      }
    }
  } catch { /* Storage may be unavailable. */ }
  return null;
}

function saveGeneration(goalId: string, saved: SavedGeneration | null) {
  try {
    const key = `goalroute.planning.${goalId}`;
    if (saved) sessionStorage.setItem(key, JSON.stringify(saved));
    else sessionStorage.removeItem(key);
  } catch { /* Recovery remains available until this page is closed. */ }
}

function patchCommand(commands: ChangeCommand[], index: number, next: ChangeCommand): ChangeCommand[] {
  return commands.map((command, itemIndex) => (itemIndex === index ? next : command));
}

export function PlanningPage() {
  const { goalId = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const originSessionId = typeof location.state?.originSessionId === 'string' && /^[A-Za-z0-9_-]+$/.test(location.state.originSessionId)
    ? location.state.originSessionId : null;
  const [intent, setIntent] = useState<string>(() => typeof location.state?.intent === 'string' ? location.state.intent.slice(0, 2000) : '');
  const store = useDemoStore();
  const real = store.mode === 'api';
  const [generating, setGenerating] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelAccepted, setCancelAccepted] = useState(false);
  const [savedGeneration, setSavedGeneration] = useState<SavedGeneration | null>(() => readSavedGeneration(goalId));
  const [recovering, setRecovering] = useState(false);
  const [canRetrySaved, setCanRetrySaved] = useState(false);
  const generationRequestId = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [commandsOpen, setCommandsOpen] = useState<boolean | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const goal = store.state.goals.find((item) => item.goalId === goalId);

  useEffect(() => {
    setSavedGeneration(readSavedGeneration(goalId));
    setCanRetrySaved(false);
  }, [goalId]);

  if (store.loading) {
    return (
      <div className="w-full">
        <DelayedSkeleton active label="正在读取目标与方案" rows={5} />
      </div>
    );
  }

  if (store.error) {
    return (
      <div className="w-full">
        <EmptyState
          variant="error"
          title="读取失败"
          description="点「重试」再读一次。"
          result="读到之后，待确认方案会回到这里。"
          actions={
            <Button size="sm" variant="outline" onClick={() => void store.refresh()}>
              重试
            </Button>
          }
        />
      </div>
    );
  }

  if (!goal) {
    return (
      <div className="w-full">
        <EmptyState
          title="找不到这个目标"
          description="返回目标列表，打开仍然存在的目标。"
          result="打开之后，可以继续看方案和任务。"
          actions={<Button onClick={() => navigate('/goals')}>返回目标列表</Button>}
        />
      </div>
    );
  }

  const tasks = tasksForGoal(store.state.tasks, store.state.stages, goal.goalId);
  const pending = store.state.proposals.find(
    (proposal) => proposal.goalId === goal.goalId && proposal.status === 'PENDING_REVIEW',
  );
  const pendingConfirmationKey = pending && real ? readConfirmationKey(pending.proposalId, pending.proposalRevision) : null;
  const latest = store.state.proposals.find((proposal) => proposal.goalId === goal.goalId);
  const stageNames = new Map(stagesForGoal(store.state.stages, goal.goalId).map((stage) => [stage.stageId, stage.title]));
  const taskNames = new Map(tasks.map((task) => [task.taskId, task.title]));
  const diffLabel = (diff: ProposalDiff): string | undefined => {
    if (diff.targetId) return taskNames.get(diff.targetId) ?? stageNames.get(diff.targetId);
    return diff.after?.title;
  };

  const runGenerate = async (kind: 'initial' | 'adjustment', recovery?: SavedGeneration) => {
    setOutcome(null);
    setCancelAccepted(false);
    setGenerating(true);
    const requestId = real ? recovery?.requestId ?? api.newIdempotencyKey() : undefined;
    const requestIntent = recovery?.intent ?? intent.trim();
    if (requestId) {
      const saved: SavedGeneration = { goalId: goal.goalId, requestId, kind, intent: requestIntent };
      saveGeneration(goal.goalId, saved);
      setSavedGeneration(saved);
      setCanRetrySaved(false);
    }
    generationRequestId.current = requestId ?? null;
    const generate = kind === 'initial' ? store.generateInitial : store.generateAdjustment;
    let result: OperationResult;
    if (real) {
      result = await generate(goal.goalId, requestIntent || undefined, requestId);
    } else if (intent.trim()) {
      result = await generate(goal.goalId, intent.trim());
    } else {
      result = await generate(goal.goalId);
    }
    generationRequestId.current = null;
    if (result.ok && requestId) {
      saveGeneration(goal.goalId, null);
      setSavedGeneration(null);
    }
    setGenerating(false);
    setOutcome({ tone: result.ok ? 'success' : 'error', text: result.message });
    if (result.ok) toast.success(result.message);
    else toast.error(result.message);
  };

  const checkSavedGeneration = async () => {
    if (!savedGeneration || recovering) return;
    setRecovering(true);
    setCanRetrySaved(false);
    try {
      const attempt = await api.findAttempt(goal.goalId, savedGeneration.requestId);
      if (attempt.status === 'PENDING_REVIEW') {
        await runGenerate(savedGeneration.kind, savedGeneration);
      } else if (attempt.status === 'RUNNING') {
        setOutcome({ tone: 'info', text: '上次生成仍在进行，请稍后再次查询。' });
      } else {
        saveGeneration(goal.goalId, null);
        setSavedGeneration(null);
        setOutcome({ tone: 'info', text: `上次生成已结束：${attempt.status}${attempt.failure ? `（${attempt.failure.message}）` : ''}。正式任务未改变。` });
      }
    } catch (reason) {
      if (reason instanceof api.HttpError && reason.status === 404) {
        setCanRetrySaved(true);
        setOutcome({ tone: 'info', text: '尚未找到上次请求。可以使用原请求重试，避免重复生成。' });
      } else {
        setOutcome({ tone: 'error', text: `查询上次生成失败：${api.messageOf(reason)}` });
      }
    } finally {
      setRecovering(false);
    }
  };

  const cancelSavedGeneration = async () => {
    if (!savedGeneration || recovering) return;
    setRecovering(true);
    try {
      const attempt = await api.findAttempt(goal.goalId, savedGeneration.requestId);
      const result = attempt.status === 'RUNNING'
        ? await api.cancelAttempt(goal.goalId, attempt.attemptId)
        : attempt;
      if (result.status === 'PENDING_REVIEW') {
        setOutcome({ tone: 'info', text: '方案已生成，请查询并审阅结果。' });
      } else if (result.status === 'RUNNING') {
        setOutcome({ tone: 'info', text: '生成仍在进行，请稍后再次查询。' });
      } else {
        saveGeneration(goal.goalId, null);
        setSavedGeneration(null);
        setOutcome({ tone: 'info', text: `上次生成已结束：${result.status}。正式任务未改变。` });
      }
    } catch (reason) {
      setOutcome({ tone: 'error', text: `取消上次生成失败：${api.messageOf(reason)}` });
    } finally {
      setRecovering(false);
    }
  };

  const cancelGeneration = async () => {
    const requestId = generationRequestId.current;
    if (!requestId || cancelling) return;
    setCancelling(true);
    try {
      const attempt = await api.findAttempt(goal.goalId, requestId);
      const result = attempt.status === 'RUNNING'
        ? await api.cancelAttempt(goal.goalId, attempt.attemptId)
        : attempt;
      if (generationRequestId.current !== requestId) return;
      if (result.status === 'CANCELLED') {
        setCancelAccepted(true);
        setOutcome({ tone: 'info', text: '已取消生成，正式任务未改变。' });
      } else if (result.status === 'PENDING_REVIEW') {
        setOutcome({ tone: 'info', text: '方案已生成，请审阅结果。' });
      } else {
        setOutcome({ tone: 'info', text: `生成状态：${result.status}。` });
      }
    } catch (reason) {
      if (generationRequestId.current !== requestId) return;
      const message = reason instanceof api.HttpError && reason.status === 404
        ? '生成请求仍在建立，请稍后重试取消。'
        : api.messageOf(reason);
      setOutcome({ tone: 'error', text: `取消失败：${message}` });
    } finally {
      setCancelling(false);
    }
  };

  const report = (result: OperationResult) => {
    setOutcome({ tone: result.ok ? 'success' : 'error', text: result.message });
  };

  const outcomeLine = outcome ? (
    <p
      className={`planning-result planning-result--${outcome.tone}`}
      role={outcome.tone === 'error' ? 'alert' : 'status'}
    >
      {outcome.text}
    </p>
  ) : null;
  const commandsExpanded = commandsOpen ?? Boolean(pending?.draftDirty);
  const generateLabel = tasks.length === 0 ? '生成初始计划' : '生成调整方案';

  return (
    <div className="studio-review">
      {(originSessionId || real) && (
        <div className="mb-3">
          <Link
            className="review-chat-link"
            to={originSessionId
              ? `/goals/${encodeURIComponent(goal.goalId)}/sessions?session=${encodeURIComponent(originSessionId)}`
              : goalChatPath(goal.goalId)}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            {originSessionId ? '返回原对话' : '前往目标对话'}
          </Link>
        </div>
      )}
      {generating ? (
        <div className="planning-generating">
          <p role="status">{cancelAccepted ? '已取消，正在等待当前请求结束。' : real
            ? '正在根据当前目标生成方案。现有任务不会改变。'
            : '正在生成（原型模拟）。没有调用模型，正式任务尚未更新。'}</p>
          {real && <Button variant="outline" disabled={cancelling || cancelAccepted} onClick={() => void cancelGeneration()}>
            {cancelAccepted ? '已取消' : cancelling ? '正在取消…' : '取消生成'}
          </Button>}
        </div>
      ) : null}
      {!pending ? outcomeLine : null}

      {!pending && latest?.status === 'REJECTED' ? <PendingProposalBanner status="REJECTED" mode={store.mode} /> : null}
      {!pending && latest?.localNotice ? (
        <div className="mt-3 flex flex-col gap-2">
          <Alert
            tone={latest.status === 'APPLIED' && !latest.confirmationPending ? 'success' : 'info'}
            title={latest.localNotice}
          />
          {real && latest.confirmationPending && latest.confirmationId && <Button variant="outline" disabled={busy} onClick={() => {
            void (async () => {
              setBusy(true); setOutcome(null);
              try {
                const result = await api.checkConfirmation(latest.proposalId, latest.confirmationId!);
                await store.refresh();
                setOutcome({ tone: result.status === 'APPLIED' ? 'success' : 'info', text: describeConfirmation(result) });
              } catch (error) { setOutcome({ tone: 'error', text: `暂时无法核实方案：${api.messageOf(error)}` }); }
              finally { setBusy(false); }
            })();
          }}>{busy ? '正在核实…' : '重新核实结果'}</Button>}
          {latest.confirmationPending && <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" onClick={() => navigate(`/goals/${goal.goalId}/tasks`)}>查看当前任务</Button>
            <Button variant="ghost" onClick={() => navigate(`/goals/${goal.goalId}/proposals`)}>查看方案历史</Button>
          </div>}
          {latest.status === 'APPLIED' && !latest.confirmationPending ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => navigate(`/goals/${goal.goalId}/tasks`)}>
                {real ? '查看任务' : '去任务改状态'}
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost">更多入口</Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-40">
                  <DropdownMenuItem onSelect={() => navigate(`/goals/${goal.goalId}/execution`)}>
                    记录进展
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => navigate(`/goals/${goal.goalId}/calendar`)}>
                    看日历
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ) : null}
        </div>
      ) : null}
      {real && savedGeneration && !generating && !pending ? (
        <section className="review-start review-surface" aria-label="恢复上次生成">
          <div><h2>上次生成的结果尚未确认</h2><p>查询上次请求的状态，避免重复生成。</p></div>
          <div>
            <Button disabled={recovering} onClick={() => void checkSavedGeneration()}>{recovering ? '正在查询…' : '查询上次生成'}</Button>
            <Button variant="outline" disabled={recovering} onClick={() => void cancelSavedGeneration()}>取消上次生成</Button>
            {canRetrySaved && <Button variant="outline" disabled={recovering} onClick={() => void runGenerate(savedGeneration.kind, savedGeneration)}>使用原请求重试</Button>}
          </div>
        </section>
      ) : null}
      {!pending && !generating && (!real || !savedGeneration) ? (
        <section className="review-start review-surface">
          <div>
            <h2>没有待确认方案</h2>
            <p>{tasks.length === 0 ? '根据目标期限和每周可用时间，生成第一份阶段与任务草案。' : `根据现有 ${tasks.length} 项任务和执行记录，生成调整建议。`}</p>
            <p className="review-meta">每周可投入 {formatMinutes(goal.weeklyAvailableMinutes)} · 截止 {goal.dueDate || '未设置'}</p>
          </div>
          <div>
            {real && <><label htmlFor="planning-intent">本次规划要求（可选）</label>
              <Textarea id="planning-intent" value={intent} maxLength={2000} onChange={event => setIntent(event.target.value)} /></>}
            <Button onClick={() => void runGenerate(tasks.length === 0 ? 'initial' : 'adjustment')}>{generateLabel}</Button>
            <p className="review-meta">生成后先审阅差异，再决定是否应用。</p>
            {real && <p className="review-meta">使用模型生成时，目标、任务和近期执行记录会发送至已配置的模型服务。</p>}
          </div>
        </section>
      ) : null}

      {pending ? (
        <div className="review-stack">
          {pendingConfirmationKey && <section className="review-surface" aria-label="上次确认请求">
            <p>此标签页曾提交过这版方案。若上次结果未显示，可以先查询。</p>
            <Button variant="outline" disabled={busy} onClick={() => {
              void (async () => {
                setBusy(true); setOutcome(null);
                try {
                  const result = await api.checkConfirmationRequest(pending.proposalId, pendingConfirmationKey);
                  await store.refresh();
                  setOutcome({ tone: result.status === 'APPLIED' ? 'success' : 'info', text: describeConfirmation(result) });
                } catch (error) {
                  setOutcome({ tone: 'error', text: error instanceof api.HttpError && error.status === 404
                    ? '未找到上次提交记录，可以重新确认这份方案。' : `暂时无法查询上次结果：${api.messageOf(error)}` });
                } finally { setBusy(false); }
              })();
            }}>{busy ? '正在查询…' : '查询上次确认结果'}</Button>
          </section>}
          <header className="review-overview review-surface">
            <div>
              <p className="review-meta">{real ? API_TAG_TEXT : MOCK_TAG_TEXT} · 第 {pending.proposalRevision} 版 · 生成于 {formatTimestamp(pending.createdAt)}</p>
              <h2>{MODE_LABEL[pending.mode]}方案</h2>
              <p className="review-summary">{formatProposalSummary(pending.summary)}</p>
              {real && /provider=deterministic/i.test(pending.summary) && <Alert tone="info" title="当前方案由内置规划生成" description="内置规划不理解本次自然语言要求，请逐项核对方案；如需按要求生成，请检查模型配置并重新生成。" />}
              <p className="review-meta">依据 {formatTimestamp(pending.sourceCapturedAt)} 的目标与任务记录</p>
            </div>
            <div className="review-impact">
              <PendingProposalBanner status="PENDING_REVIEW" mode={store.mode} />
              <dl aria-label="本次方案的影响范围">
                {(['CREATE', 'UPDATE', 'DELETE', 'KEEP'] as const).map((operation) => (
                  <div key={operation}>
                    <dt>{OPERATION_LABEL[operation]}</dt>
                    <dd>{pending.diffs.filter((diff) => diff.operation === operation).length}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </header>
          {pending.messages.length > 0 ? (
            <details className="review-notes">
              <summary>生成说明 · {pending.messages.length} 条</summary>
              <ul>
                {pending.messages.map((item) => (
                  <li key={item.id}>{item.text}</li>
                ))}
              </ul>
            </details>
          ) : null}
          <section className="planning-change review-surface" aria-label="待审差异">
            {pending.structureError ? (
              <div className="mb-4" id="planning-structure-error">
                <Alert tone="error" title="结构错误" description={pending.structureError} />
              </div>
            ) : null}
            {pending.draftDirty ? (
              <div className="mb-4">
                <Alert tone="warning" title="草稿已修改，尚未重算" description="下方仍显示上次计算的差异。请重算后再核对并确认。" />
              </div>
            ) : null}
            <ProposalDiffView title="确认后，哪些内容会变？" diffs={pending.diffs} labelFor={diffLabel} />
          </section>
          <section className="planning-commands review-surface" aria-label="编辑方案草稿">
            <button
              type="button"
              className="planning-commands__toggle"
              aria-expanded={commandsExpanded}
              aria-controls="planning-commands-body"
              onClick={() => setCommandsOpen(!commandsExpanded)}
            >
              <span className="planning-commands__title">{commandsExpanded ? '收起方案草稿' : '编辑方案草稿'}</span>
              <span className="planning-commands__meta">{pending.draftCommands.length} 项规划操作</span>
            </button>
            <p className="planning-commands__hint">修改说明、任务或调整原因后，重新计算本次差异。</p>
            {commandsExpanded ? (
              <div className="planning-commands__body" id="planning-commands-body">
                <label className="planning-command-summary">
                  <span>说明</span>
                  <Textarea
                    className="mt-2"
                    value={pending.draftSummary}
                    aria-invalid={pending.structureError ? true : undefined}
                    aria-describedby={pending.structureError ? 'planning-structure-error' : undefined}
                    onChange={(event) => store.updateDraft(pending.proposalId, { summary: event.target.value })}
                  />
                </label>
                <div className="flex flex-col gap-3">
              {pending.draftCommands.map((command, index) => {
                const taskAfter = command.after && isTaskDraft(command.after) ? command.after : null;
                const label =
                  taskAfter?.title ??
                  (command.after && !isTaskDraft(command.after) ? command.after.title : undefined) ??
                  (command.targetId
                    ? (taskNames.get(command.targetId) ?? stageNames.get(command.targetId) ?? command.targetId)
                    : command.localRef);
                return (
                  <div key={`${command.operation}-${command.targetId ?? command.localRef}-${index}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className="text-muted-foreground">
                        {OPERATION_LABEL[command.operation]}
                      </Badge>
                      <span className="text-sm">{ENTITY_LABEL[command.entityType]}</span>
                      <span className="text-xs text-muted-foreground">{label}</span>
                      {command.operation === 'CREATE' ? (
                        <Button
                          size="xs"
                          variant="ghost"
                          onClick={() => {
                            if (command.localRef) store.removeCreateCommand(pending.proposalId, command.localRef);
                          }}
                        >
                          移出这条新增
                        </Button>
                      ) : null}
                    </div>
                    {taskAfter ? (
                      <div className="planning-command-fields">
                        <label className="planning-command-field planning-command-field--title">
                          <span>标题</span>
                          <Input
                            value={taskAfter.title}
                            aria-invalid={pending.structureError ? true : undefined}
                            aria-describedby={pending.structureError ? 'planning-structure-error' : undefined}
                            onChange={(event) => {
                              const after: TaskDraft = { ...taskAfter, title: event.target.value };
                              store.updateDraft(pending.proposalId, {
                                commands: patchCommand(pending.draftCommands, index, { ...command, after }),
                              });
                            }}
                          />
                        </label>
                        <label className="planning-command-field planning-command-field--date">
                          <span>期限</span>
                          <Input
                            type="text"
                            inputMode="numeric"
                            autoComplete="off"
                            placeholder={DATE_PLACEHOLDER}
                            aria-label="期限"
                            aria-describedby={pending.structureError ? 'planning-structure-error' : undefined}
                            value={taskAfter.dueDate ?? ''}
                            onChange={(event) => {
                              const after: TaskDraft = {
                                ...taskAfter,
                                dueDate: event.target.value || null,
                              };
                              store.updateDraft(pending.proposalId, {
                                commands: patchCommand(pending.draftCommands, index, { ...command, after }),
                              });
                            }}
                          />
                        </label>
                        <label className="planning-command-field planning-command-field--minutes">
                          <span>预计分钟</span>
                          <Input
                            type="number"
                            min={0}
                            aria-label="预计分钟"
                            aria-describedby={pending.structureError ? 'planning-structure-error' : undefined}
                            value={taskAfter.plannedMinutes}
                            onChange={(event) => {
                              const after: TaskDraft = {
                                ...taskAfter,
                                plannedMinutes: Number(event.target.value) || 0,
                              };
                              store.updateDraft(pending.proposalId, {
                                commands: patchCommand(pending.draftCommands, index, { ...command, after }),
                              });
                            }}
                          />
                        </label>
                        <label className="planning-command-field planning-command-field--priority">
                          <span>优先级</span>
                          <Select
                            ariaLabel="优先级"
                            describedBy={pending.structureError ? 'planning-structure-error' : undefined}
                            value={taskAfter.priority}
                            options={[
                              { value: '高', label: '高' },
                              { value: '中', label: '中' },
                              { value: '低', label: '低' },
                            ]}
                            onChange={(value) => {
                              const after: TaskDraft = { ...taskAfter, priority: value as PriorityLabel };
                              store.updateDraft(pending.proposalId, {
                                commands: patchCommand(pending.draftCommands, index, { ...command, after }),
                              });
                            }}
                          />
                        </label>
                        <label className="planning-command-field planning-command-field--criteria">
                          <span>完成标准</span>
                          <Input
                            value={taskAfter.completionCriteria}
                            aria-invalid={pending.structureError ? true : undefined}
                            aria-describedby={pending.structureError ? 'planning-structure-error' : undefined}
                            onChange={(event) => {
                              const after: TaskDraft = { ...taskAfter, completionCriteria: event.target.value };
                              store.updateDraft(pending.proposalId, {
                                commands: patchCommand(pending.draftCommands, index, { ...command, after }),
                              });
                            }}
                          />
                        </label>
                      </div>
                    ) : null}
                    <label className="planning-command-field planning-command-field--reason">
                      <span>原因</span>
                      <Input
                        value={command.reason ?? ''}
                        aria-invalid={pending.structureError ? true : undefined}
                        aria-describedby={pending.structureError ? 'planning-structure-error' : undefined}
                        onChange={(event) => {
                          store.updateDraft(pending.proposalId, {
                            commands: patchCommand(pending.draftCommands, index, {
                              ...command,
                              reason: event.target.value,
                            }),
                          });
                        }}
                      />
                    </label>
                  </div>
                );
              })}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button
                disabled={!pending.draftDirty || busy}
                title={!pending.draftDirty ? '先改一处草案，再提交重算' : busy ? '正在重算，完成后再试' : undefined}
                onClick={() => {
                  void (async () => {
                    setBusy(true);
                    const result = await store.recalculate(pending.proposalId);
                    setBusy(false);
                    report(result);
                    if (result.ok) toast.success(result.message);
                    else toast.error(result.message);
                  })();
                }}
              >
                提交修改并重算差异
              </Button>
              <Button
                disabled={!pending.draftDirty || busy}
                title={!pending.draftDirty ? '没有未重算的修改可放弃' : busy ? '正在重算，完成后再试' : undefined}
                onClick={() => store.abandonDraft(pending.proposalId)}
                variant="outline"
              >
                放弃未重算的修改
              </Button>
              <Button
                disabled={pending.mode === 'INITIAL' || busy}
                title={pending.mode === 'INITIAL' ? '初始规划没有已有任务，漏不掉' : busy ? '正在重算，完成后再试' : undefined}
                variant="ghost"
                onClick={() => {
                  void store.omitOneExistingTask(pending.proposalId).then((text) => toast.info(text));
                }}
              >
                模拟遗漏一项已有任务（看结构错误）
              </Button>
            </div>
              </div>
            ) : null}
          </section>
          {outcomeLine}
          <ConfirmApplyBar
              goalTitle={goal.title}
              revision={pending.proposalRevision}
              changeCount={pending.diffs.filter((diff) => diff.operation !== 'KEEP').length}
              mode={store.mode}
              confirmDisabled={
                busy || pending.draftDirty || Boolean(pending.structureError) || !hasEffectiveChange(pending.diffs)
              }
              rejectDisabled={busy}
              disabledReason={
                pending.draftDirty
                  ? '确认按钮读取的是已展示差异。请先重算，或放弃未重算的修改。'
                  : pending.structureError
                    ? '结构错误未消除，不能确认。'
                    : !hasEffectiveChange(pending.diffs)
                      ? '已展示的差异没有可应用的变更。'
                      : undefined
              }
              onReject={() => {
                void (async () => {
                  setOutcome(null);
                  setBusy(true);
                  const result = await store.rejectPending(pending.proposalId);
                  setBusy(false);
                  report(result);
                  if (result.ok) toast.info(result.message);
                  else toast.error(result.message);
                })();
              }}
              onConfirm={() => {
                void (async () => {
                  setOutcome(null);
                  setBusy(true);
                  const result = await store.confirmShownDiffs(pending.proposalId);
                  setBusy(false);
                  report(result);
                  if (result.ok) toast.success(result.message);
                  else toast.error(result.message);
                })();
              }}
            />
        </div>
      ) : null}
    </div>
  );
}
