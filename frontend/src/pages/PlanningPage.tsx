import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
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
import { PageContainer } from '../components/PageContainer';
import { PendingProposalBanner } from '../components/PendingProposalBanner';
import { ProposalDiffView } from '../components/ProposalDiffView';
import { API_TAG_TEXT, ENTITY_LABEL, MOCK_TAG_TEXT, MODE_LABEL, OPERATION_LABEL } from '../labels';
import { hasEffectiveChange, isTaskDraft, stagesForGoal, tasksForGoal } from '../mock/engine';
import { useDemoStore, type OperationResult } from '../store';
import type { ChangeCommand, PriorityLabel, ProposalDiff, TaskDraft } from '../types';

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
      <PageContainer title="正在读取方案" breadcrumb={[{ title: '目标列表' }]}>
        <DelayedSkeleton active label="正在读取目标与方案" rows={5} />
      </PageContainer>
    );
  }

  if (store.error) {
    return (
      <PageContainer title="读取失败" breadcrumb={[{ title: '目标列表' }]}>
        <Alert
          tone="error"
          title="读取失败"
          description={`${store.error}。检查服务后点「重试」。`}
          result="重试成功后，这页会回到方案差异或空起点；失败时已确认任务保持不变。"
          action={
            <Button size="sm" variant="outline" onClick={() => void store.refresh()}>
              重试
            </Button>
          }
        />
      </PageContainer>
    );
  }

  if (!goal) {
    return (
      <PageContainer title="没有这个目标" breadcrumb={[{ title: <Link to="/goals">目标列表</Link> }]}>
        <EmptyState
          title="当前账号下没有这个目标。"
          description="返回目标列表，改选一个仍在的目标。"
          result="打开之后，可以读待审差异，再决定确认或退回。"
          actions={<Button onClick={() => navigate('/goals')}>返回目标列表</Button>}
        />
      </PageContainer>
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

  return (
    <PageContainer
      title="方案预览"
      summary="这页只完成一件事：先读差异，再决定确认或退回；编辑命令默认收起。"
      breadcrumb={[
        { title: <Link to="/goals">目标列表</Link> },
        { title: <Link to={`/goals/${goal.goalId}`}>{goal.title}</Link> },
        { title: '方案预览' },
      ]}
      extra={
        pending ? null : (
          <Button
            disabled={generating}
            onClick={() => void runGenerate(tasks.length === 0 ? 'initial' : 'adjustment')}
          >
            {tasks.length === 0 ? '生成初始计划' : '生成调整建议'}
          </Button>
        )
      }
    >
      <details className="planning-contract mb-4">
        <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 text-xs text-[var(--gr-muted)] transition-colors hover:text-[var(--gr-ink)] [&::-webkit-details-marker]:hidden">
          接口与契约说明
        </summary>
        <p className="gr-measure mt-2 mb-0 text-xs leading-[1.6] text-[var(--gr-muted)]">
          {real
            ? '本页调用本机后端：生成尝试 → 服务端持久化的待审方案 → 重算 → 确认。幂等键、来源版本冲突与 202 回读的状态见冻结契约第 7 节。'
            : '正式系统还会核对幂等键、来源版本冲突，并可能返回 202 回读。那些状态见冻结契约第 7 节。本页不做会改写演示事实的假接口。'}
        </p>
      </details>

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
            description={
              latest.status === 'APPLIED'
                ? real
                  ? '服务端已应用并读回。下面三个视图读取同一份已确认任务，可以直接走下一步。'
                  : '演示事实已在浏览器内更新。下面三个视图都读取同一份已确认任务，可以直接走下一步。'
                : undefined
            }
          />
          {latest.status === 'APPLIED' ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => navigate(`/goals/${goal.goalId}/tasks`)}>
                {real ? '查看阶段任务' : '去阶段任务改状态'}
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost">更多入口</Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-40">
                  <DropdownMenuItem onSelect={() => navigate(`/goals/${goal.goalId}/execution`)}>
                    去执行记录记一笔
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => navigate(`/goals/${goal.goalId}/calendar`)}>
                    看日历联动
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ) : null}
        </div>
      ) : null}
      {!pending && !generating ? (
        <div data-narrative="three-beat" role="status" className="mt-4">
          <p data-beat="situation" className="gr-measure m-0 text-sm leading-6 text-muted-foreground">
            {tasks.length === 0 ? '当前没有待审方案，也没有已确认任务。' : '当前没有待审方案。'}
          </p>
          <p data-beat="action" className="gr-measure m-0 mt-1 text-sm leading-6 text-muted-foreground">
            {tasks.length === 0
              ? '点页头「生成初始计划」。'
              : '点页头「生成调整建议」，按已确认任务生成一份建议。'}
          </p>
          <p data-beat="result" className="gr-measure m-0 mt-1 text-sm leading-6 text-muted-foreground">
            {tasks.length === 0
              ? real
                ? '生成后会出现待审方案；任务列表在确认应用前仍应为空。'
                : '生成后会出现待审方案；任务列表在模拟确认前仍应为空。'
              : '已完成任务会保留，并可以新增复习任务。原执行记录不会被清掉。'}
          </p>
        </div>
      ) : null}

      {pending ? (
        <div className="planning-pending">
          <PendingProposalBanner status="PENDING_REVIEW" mode={store.mode} />
          <section className="planning-meta" aria-label="方案摘要">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="text-muted-foreground">
                {MODE_LABEL[pending.mode]}
              </Badge>
              <Badge
                variant="outline"
                className={real ? 'border-accent-strong/40 text-accent-strong' : 'text-muted-foreground'}
              >
                {real ? API_TAG_TEXT : MOCK_TAG_TEXT}
              </Badge>
              <span className="text-xs text-muted-foreground">
                方案修订 {pending.proposalRevision} · 来源版本（不透明）{pending.sourceVersion}
              </span>
            </div>
            <p className="planning-meta__summary">{pending.summary}</p>
          </section>
          {pending.messages.length > 0 ? (
            <section className="planning-messages" aria-label="生成说明">
              <h3 className="planning-subsection__title">生成说明</h3>
              <ul>
                {pending.messages.map((item) => (
                  <li key={item.id}>{item.text}</li>
                ))}
              </ul>
              <p className="planning-messages__footnote">说明文字不是写入通道。看到「已给出待审方案」也不表示任务已经更新。</p>
            </section>
          ) : null}
          <section className="planning-change" aria-label="待审差异">
            {pending.structureError ? (
              <div className="mb-4">
                <Alert tone="error" title="结构错误" description={pending.structureError} />
              </div>
            ) : null}
            {pending.draftDirty ? (
              <div className="mb-4">
                <Alert
                  tone="warning"
                  title="命令已修改，尚未重算"
                  description="差异表仍是上一份已重算的结果。未重算的草稿不会画成前后对比。"
                />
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
              <span className="planning-commands__meta">{pending.draftCommands.length} 条命令 · 默认收起</span>
            </button>
            <p className="planning-commands__hint">
              差异读完后需要改命令时再展开；展开后修改内容必须先重算，才能确认应用。
            </p>
            {commandsExpanded ? (
              <div className="planning-commands__body" id="planning-commands-body">
                <p className="text-xs leading-5 text-muted-foreground">
                  {real
                    ? '改完后要点「提交修改并重算差异」。这会 PUT /proposals/{proposalId}，由服务端重算差异并递增方案修订。'
                    : '改完后要点「提交修改并重算差异」。这是将来更新待审方案的本地替身，会递增方案修订。'}
                </p>
                <label className="planning-command-summary">
                  <span>说明</span>
                  <Textarea
                    className="mt-2"
                    value={pending.draftSummary}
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
                            type="date"
                            aria-label="期限"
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
                          <span>优先级（演示）</span>
                          <Select
                            ariaLabel="优先级"
                            value={taskAfter.priority}
                            options={[
                              { value: '高', label: '高（演示）' },
                              { value: '中', label: '中（演示）' },
                              { value: '低', label: '低（演示）' },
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
                          <span>完成条件</span>
                          <Input
                            value={taskAfter.completionCriteria}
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
              <Button disabled={!pending.draftDirty || busy} onClick={() => store.abandonDraft(pending.proposalId)} variant="outline">
                放弃未重算的修改
              </Button>
              <Button
                disabled={pending.mode === 'INITIAL' || busy}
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
    </PageContainer>
  );
}
