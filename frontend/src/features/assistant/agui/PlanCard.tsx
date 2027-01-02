// Copied from assistant-ui/mastra-hitl (MIT，见 README「License」节；仓库未附独立 LICENSE 文件)，
// components/tools/plan-approval.tsx（可编辑计划 + 审批门控）与 components/tools/todo.tsx
// （按状态标注的执行追踪），然后按 GoalRoute 4.0 双主题令牌、>=13px 中文字体与 380px 窄栏适配。
import {
  Circle,
  CircleCheck,
  CircleDashed,
  Clock,
  ListChecks,
  Trash2,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useState, type KeyboardEvent } from 'react';
import { dispatchDataMutated } from './mutationSync';
import { useNarrowContainer } from './useNarrowContainer';

export type PlanStepStatus = 'pending' | 'running' | 'done';

export interface PlanStep {
  id: string;
  text: string;
  status: PlanStepStatus;
}

/** `editing` 等待用户决定；`approved` 之后列表只读并显示执行进度。 */
export type PlanPhase = 'editing' | 'approved' | 'rejected';

const STATUS = {
  pending: { icon: CircleDashed, label: '待执行' },
  running: { icon: Clock, label: '执行中' },
  done: { icon: CircleCheck, label: '完成' },
} as const satisfies Record<PlanStepStatus, { icon: LucideIcon; label: string }>;

/** 已完成步数与总步数，供标题和进度文本使用。 */
export function planProgress(steps: PlanStep[]): { done: number; total: number } {
  return { done: steps.filter((step) => step.status === 'done').length, total: steps.length };
}

let nextStepId = 0;
const newStepId = () => `step-${++nextStepId}`;

export interface PlanCardProps {
  /** 标题，默认「计划确认」。 */
  title?: string;
  /** 助手对计划的说明。 */
  explainer?: string;
  /** 初始步骤。`editing` 阶段的编辑只改组件内部副本，不会写回传入的数组。 */
  steps: PlanStep[];
  phase: PlanPhase;
  narrow?: boolean;
  onApprove: (steps: PlanStep[]) => void;
  onReject: () => void;
}

export function PlanCard({
  title = '计划确认',
  explainer,
  steps,
  phase,
  narrow,
  onApprove,
  onReject,
}: PlanCardProps) {
  const { ref, isNarrow } = useNarrowContainer(narrow);
  // 审批后步骤状态由运行推进，跟踪这份列表；审批前编辑的是本地草稿。
  const [draft, setDraft] = useState<PlanStep[]>(() => steps.map((step) => ({ ...step, status: 'pending' })));
  const [value, setValue] = useState('');
  const editing = phase === 'editing';
  const shown = editing ? draft : steps;
  const { done, total } = planProgress(shown);
  const hasSteps = draft.some((step) => step.text.trim().length > 0);

  const commitDraft = useCallback(() => {
    const text = value.trim();
    if (!text) return;
    setDraft((prev) => [...prev, { id: newStepId(), text, status: 'pending' }]);
    setValue('');
  }, [value]);

  const onDraftKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commitDraft();
    }
  };

  const handleApprove = () => {
    if (!hasSteps) return;
    onApprove(draft);
    dispatchDataMutated({ source: 'assistant-plan', action: 'plan_approved' });
  };

  const headerStatus =
    phase === 'approved' ? (
      <span className="gr-v2-nums inline-flex shrink-0 items-center gap-1.5 text-[13px] font-medium text-[var(--gr-text-secondary)]">
        <CircleCheck className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
        {done === total && total > 0 ? '已全部完成' : `已批准 · 完成 ${done}/${total}`}
      </span>
    ) : phase === 'rejected' ? (
      <span className="inline-flex shrink-0 items-center gap-1.5 text-[13px] font-medium text-[var(--gr-text-muted)]">
        <TriangleAlert className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
        已拒绝
      </span>
    ) : null;

  return (
    <section
      ref={ref}
      className="@container w-full min-w-0 overflow-hidden rounded-[12px] border border-[var(--gr-border)] bg-[var(--gr-surface)] text-[14.5px] leading-[1.65] text-[var(--gr-text)]"
      aria-label={title}
      data-phase={phase}
      data-narrow={isNarrow ? 'true' : 'false'}
    >
      <div
        className={`flex gap-2 border-b border-[var(--gr-border)] px-3.5 py-3 text-[13px] font-medium text-[var(--gr-text-secondary)] ${
          isNarrow
            ? 'flex-col items-start'
            : 'flex-row items-center justify-between @max-[479px]:flex-col @max-[479px]:items-start'
        }`}
      >
        <span className="inline-flex min-w-0 items-center gap-2 font-semibold text-[var(--gr-text)]">
          <ListChecks className="size-4 shrink-0 text-[var(--gr-text-muted)]" strokeWidth={1.5} aria-hidden />
          <span className="break-words">{title}</span>
        </span>
        {headerStatus}
      </div>

      <div className="px-3.5 py-3.5">
        {explainer && (
          <p className="mb-3 break-words text-[14.5px] leading-[1.65] text-[var(--gr-text)]">{explainer}</p>
        )}

        {phase === 'rejected' ? (
          <p className="text-[13px] text-[var(--gr-text-muted)]">计划已拒绝，助手会调整下一步。</p>
        ) : shown.length === 0 ? (
          <p className="text-[13px] text-[var(--gr-text-muted)]">还没有步骤。</p>
        ) : (
          <ul className="flex flex-col gap-1" aria-label="计划步骤">
            {shown.map((step, index) => {
              const StatusIcon = STATUS[step.status].icon;
              return (
                <li
                  key={step.id}
                  className="group flex min-w-0 items-start gap-2 rounded-[8px] px-2 py-1.5"
                >
                  <span
                    className={`mt-0.5 flex shrink-0 items-center gap-1 text-[13px] ${
                      step.status === 'running'
                        ? 'font-medium text-[var(--gr-text)]'
                        : 'text-[var(--gr-text-muted)]'
                    }`}
                  >
                    <StatusIcon className="size-4 shrink-0" strokeWidth={1.5} aria-hidden={editing} />
                    {editing ? (
                      <span className="sr-only">{STATUS[step.status].label}</span>
                    ) : (
                      <span>{STATUS[step.status].label}</span>
                    )}
                  </span>
                  {editing ? (
                    <input
                      value={step.text}
                      onChange={(event) =>
                        setDraft((prev) =>
                          prev.map((item, i) => (i === index ? { ...item, text: event.target.value } : item)),
                        )
                      }
                      aria-label={`步骤 ${index + 1}`}
                      className="min-w-0 flex-1 rounded-[6px] bg-transparent px-1.5 text-[14.5px] leading-[1.65] text-[var(--gr-text)] outline-none focus-visible:outline-2 focus-visible:outline-[var(--gr-border-strong)]"
                    />
                  ) : (
                    <span
                      className={`min-w-0 flex-1 break-words text-[14.5px] leading-[1.65] ${
                        step.status === 'done'
                          ? 'text-[var(--gr-text-muted)] line-through'
                          : 'text-[var(--gr-text)]'
                      }`}
                    >
                      {step.text}
                    </span>
                  )}
                  {editing && (
                    <button
                      type="button"
                      onClick={() => setDraft((prev) => prev.filter((_, i) => i !== index))}
                      className="shrink-0 rounded-[6px] p-1 text-[var(--gr-text-muted)] opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)] focus-visible:outline-2 focus-visible:outline-[var(--gr-border-strong)]"
                      aria-label={`删除步骤 ${index + 1}`}
                    >
                      <Trash2 className="size-4" strokeWidth={1.5} aria-hidden />
                    </button>
                  )}
                </li>
              );
            })}

            {editing && (
              <li className="flex min-w-0 items-center gap-2 px-2 py-1.5">
                <Circle className="size-4 shrink-0 text-[var(--gr-text-muted)]" strokeWidth={1.5} aria-hidden />
                <input
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                  onKeyDown={onDraftKeyDown}
                  onBlur={commitDraft}
                  placeholder="添加一步，按 Enter 确认"
                  aria-label="新步骤"
                  className="min-w-0 flex-1 rounded-[6px] bg-transparent px-1.5 text-[14.5px] leading-[1.65] text-[var(--gr-text)] outline-none placeholder:text-[var(--gr-text-muted)] focus-visible:outline-2 focus-visible:outline-[var(--gr-border-strong)]"
                />
              </li>
            )}
          </ul>
        )}

        {editing && (
          <div
            className={`mt-3.5 flex gap-2 border-t border-[var(--gr-border)] pt-3 ${
              isNarrow
                ? 'flex-col-reverse items-stretch'
                : 'flex-row justify-end @max-[479px]:flex-col-reverse @max-[479px]:items-stretch'
            }`}
          >
            <button
              type="button"
              onClick={onReject}
              className={`inline-flex items-center justify-center rounded-[8px] border border-[var(--gr-border-strong)] bg-transparent px-3.5 py-2 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-row-hover)] hover:text-[var(--gr-text)] focus-visible:outline-2 focus-visible:outline-[var(--gr-border-strong)] ${
                isNarrow ? 'w-full' : '@max-[479px]:w-full'
              }`}
            >
              拒绝
            </button>
            <button
              type="button"
              onClick={handleApprove}
              disabled={!hasSteps}
              className={`inline-flex items-center justify-center rounded-[8px] bg-[var(--gr-text)] px-3.5 py-2 text-[13px] font-medium text-[var(--gr-bg)] transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-[var(--gr-border-strong)] disabled:cursor-not-allowed disabled:opacity-45 ${
                isNarrow ? 'w-full' : '@max-[479px]:w-full'
              }`}
            >
              批准并继续
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

/**
 * 审批后的执行追踪：保存同一份步骤列表，运行每推进一步就调 `setStepStatus`。
 * 计划本身换了（新审批卡）时用 `reset`。
 */
export function usePlanTracker(initial: PlanStep[]) {
  const [steps, setSteps] = useState<PlanStep[]>(initial);
  const setStepStatus = useCallback((id: string, status: PlanStepStatus) => {
    setSteps((prev) => prev.map((step) => (step.id === id ? { ...step, status } : step)));
  }, []);
  const reset = useCallback((next: PlanStep[]) => setSteps(next), []);
  return { steps, setStepStatus, reset, progress: planProgress(steps) };
}
