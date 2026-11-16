import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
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

interface Outcome {
  tone: 'success' | 'error' | 'info';
  text: string;
}

function patchCommand(commands: ChangeCommand[], index: number, next: ChangeCommand): ChangeCommand[] {
  return commands.map((command, itemIndex) => (itemIndex === index ? next : command));
}

export function PlanningPage() {
  const { goalId = '' } = useParams();
  const navigate = useNavigate();
  const store = useDemoStore();
  const real = store.mode === 'api';
  const [generating, setGenerating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [commandsOpen, setCommandsOpen] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const goal = store.state.goals.find((item) => item.goalId === goalId);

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
  const latest = store.state.proposals.find((proposal) => proposal.goalId === goal.goalId);
  const stageNames = new Map(stagesForGoal(store.state.stages, goal.goalId).map((stage) => [stage.stageId, stage.title]));
  const taskNames = new Map(tasks.map((task) => [task.taskId, task.title]));
  const diffLabel = (diff: ProposalDiff): string | undefined => {
    if (diff.targetId) return taskNames.get(diff.targetId) ?? stageNames.get(diff.targetId);
    return diff.after?.title;
  };

  const runGenerate = async (kind: 'initial' | 'adjustment') => {
    setGenerating(true);
    const result = kind === 'initial' ? await store.generateInitial(goal.goalId) : await store.generateAdjustment(goal.goalId);
    setGenerating(false);
    setOutcome({ tone: result.ok ? 'success' : 'error', text: result.message });
    if (result.ok) toast.success(result.message);
    else toast.error(result.message);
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
  const commandsExpanded = commandsOpen || Boolean(pending?.draftDirty);
  const generateLabel = tasks.length === 0 ? '生成初始计划' : '生成调整方案';

  return (
    <div className="w-full">
      {generating ? (
        <p className="planning-generating" role="status">
          {real
            ? '正在调用 planning-attempts（确定性 dev planner，不是模型调用）。正式任务尚未更新。'
            : '正在生成（原型模拟）。没有调用模型，正式任务尚未更新。'}
        </p>
      ) : null}
      {!pending ? outcomeLine : null}

      {!pending && latest?.status === 'REJECTED' ? <PendingProposalBanner status="REJECTED" mode={store.mode} /> : null}
      {!pending && latest?.localNotice ? (
        <div className="mt-3 flex flex-col gap-2">
          <Alert
            tone={latest.status === 'APPLIED' ? 'success' : 'info'}
            title={latest.localNotice}
          />
          {latest.status === 'APPLIED' ? (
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
                    记录一次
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
      {!pending && !generating ? (
        <EmptyState
          bordered={false}
          title="没有待确认方案"
          description={
            tasks.length === 0
              ? '先生成一份初始计划。'
              : '根据现有任务生成调整方案，确认后再应用。'
          }
          result="生成之后，差异会出现在这里。确认之前，任务不会改变。"
          actions={
            <Button
              disabled={generating}
              onClick={() => void runGenerate(tasks.length === 0 ? 'initial' : 'adjustment')}
            >
              {generateLabel}
            </Button>
          }
        />
      ) : null}

      {pending ? (
        <div className="planning-pending">
          <PendingProposalBanner status="PENDING_REVIEW" mode={store.mode} />
          <section className="planning-meta" aria-label="方案摘要">
            <h2 className="m-0 max-w-[40em] text-lg leading-6 font-semibold text-foreground">{pending.summary}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              <Badge variant="outline" className="text-muted-foreground">
                {MODE_LABEL[pending.mode]}
              </Badge>
              <Badge
                variant="outline"
                className={real ? 'border-accent-strong/40 text-accent-strong' : 'text-muted-foreground'}
              >
                {real ? API_TAG_TEXT : MOCK_TAG_TEXT}
              </Badge>
              <span className="text-xs text-muted-foreground tabular-nums">方案修订 {pending.proposalRevision}</span>
            </div>
          </section>
          {pending.messages.length > 0 ? (
            <section className="planning-messages" aria-label="生成说明">
              <h3 className="planning-subsection__title">生成说明</h3>
              <ul>
                {pending.messages.map((item) => (
                  <li key={item.id}>{item.text}</li>
                ))}
              </ul>
            </section>
          ) : null}
          <section className="planning-change" aria-label="待审差异">
            {pending.structureError ? (
              <div className="mb-4" id="planning-structure-error">
                <Alert tone="error" title="结构错误" description={pending.structureError} />
              </div>
            ) : null}
            {pending.draftDirty ? (
              <div className="mb-4">
                <Alert tone="warning" title="命令已修改，尚未重算" />
              </div>
            ) : null}
            <ProposalDiffView diffs={pending.diffs} labelFor={diffLabel} mode={real ? 'api' : 'mock'} />
          </section>
          <section className="planning-commands" aria-label="编辑命令">
            <button
              type="button"
              className="planning-commands__toggle"
              aria-expanded={commandsExpanded}
              aria-controls="planning-commands-body"
              onClick={() => setCommandsOpen((open) => !open)}
            >
              <span className="planning-commands__title">{commandsExpanded ? '收起编辑命令' : '展开编辑命令'}</span>
              <span className="planning-commands__meta">{pending.draftCommands.length} 条命令</span>
            </button>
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
