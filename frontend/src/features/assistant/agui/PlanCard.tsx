// Copied from assistant-ui/mastra-hitl (MIT，见 README「License」节；仓库未附独立 LICENSE 文件)，
// components/tools/plan-approval.tsx（可编辑计划 + 审批门控）与 components/tools/todo.tsx
// （按状态标注的执行追踪），然后按 GoalRoute 适配。
//
// 适配点：
// - 上游用 `makeAssistantToolUI` 挂在 assistant-ui 的工具渲染上；这里改成纯 React 组件，
//   审批结果通过 `onApprove(steps)` / `onReject()` 回调交给调用方，由它决定如何回传运行。
// - 上游在草稿框输入第一个字符时就建条目；这里改为 Enter 或失焦时建条目，更接近常规表单。
// - 删除按钮上游只在 hover 时显示，键盘无法到达；这里 focus-visible 时同样显示，并带 aria-label。
// - 颜色从 Tailwind 调色板改为 GoalRoute 的 `--m3-*` 令牌，每种步骤状态同时给出图标和文字。
import { Circle, CircleCheck, CircleDashed, Clock, ListChecks, Trash2, TriangleAlert, type LucideIcon } from 'lucide-react';
import { useCallback, useState, type KeyboardEvent } from 'react';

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
  onApprove: (steps: PlanStep[]) => void;
  onReject: () => void;
}

export function PlanCard({ title = '计划确认', explainer, steps, phase, onApprove, onReject }: PlanCardProps) {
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

  const header =
    phase === 'approved' ? (
      <span className="ml-auto flex items-center gap-1 text-xs font-medium text-[var(--m3-on-surface)]">
        <CircleCheck className="size-4" aria-hidden />
        {done === total && total > 0 ? '已全部完成' : `已批准 · 完成 ${done}/${total}`}
      </span>
    ) : phase === 'rejected' ? (
      <span className="ml-auto flex items-center gap-1 text-xs font-medium text-[var(--m3-on-surface)]">
        <TriangleAlert className="size-4" aria-hidden />
        已拒绝
      </span>
    ) : null;

  return (
    <section
      className="overflow-hidden rounded-lg border bg-[var(--m3-card)] text-sm"
      aria-label={title}
      data-phase={phase}
    >
      <div className="flex items-center gap-2 border-b border-[var(--m3-hairline)] px-4 py-2 text-xs font-medium tracking-wide text-[var(--m3-on-surface-muted)]">
        <ListChecks className="size-4" aria-hidden />
        {title}
        {header}
      </div>

      <div className="px-4 py-3">
        {explainer && <p className="mb-3 text-[var(--m3-on-surface)]">{explainer}</p>}

        {phase === 'rejected' ? (
          <p className="text-[var(--m3-on-surface-muted)]">计划已拒绝，助手会调整下一步。</p>
        ) : shown.length === 0 ? (
          <p className="text-[var(--m3-on-surface-muted)]">还没有步骤。</p>
        ) : (
          <ul className="flex flex-col" aria-label="计划步骤">
            {shown.map((step, index) => {
              const StatusIcon = STATUS[step.status].icon;
              return (
                <li key={step.id} className="group flex items-center gap-2 rounded-md px-2 py-1">
                  <span
                    className={`flex shrink-0 items-center gap-1 text-xs ${
                      step.status === 'running' ? 'text-[var(--m3-on-surface)]' : 'text-[var(--m3-on-surface-muted)]'
                    }`}
                  >
                    <StatusIcon className="size-4" aria-hidden={editing} />
                    {editing ? <span className="sr-only">{STATUS[step.status].label}</span> : STATUS[step.status].label}
                  </span>
                  {editing ? (
                    <input
                      value={step.text}
                      onChange={(event) =>
                        setDraft((prev) => prev.map((item, i) => (i === index ? { ...item, text: event.target.value } : item)))
                      }
                      aria-label={`步骤 ${index + 1}`}
                      className="min-w-0 flex-1 rounded-sm bg-transparent px-1 text-[var(--m3-on-surface)] outline-none focus-visible:outline-2 focus-visible:outline-[var(--m3-primary)]"
                    />
                  ) : (
                    <span className={step.status === 'done' ? 'text-[var(--m3-on-surface-muted)] line-through' : 'text-[var(--m3-on-surface)]'}>
                      {step.text}
                    </span>
                  )}
                  {editing && (
                    <button
                      type="button"
                      onClick={() => setDraft((prev) => prev.filter((_, i) => i !== index))}
                      className="rounded-sm p-1 text-[var(--m3-on-surface-muted)] opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 hover:text-[var(--m3-on-surface)] focus-visible:outline-2 focus-visible:outline-[var(--m3-primary)]"
                      aria-label={`删除步骤 ${index + 1}`}
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  )}
                </li>
              );
            })}

            {editing && (
              <li className="flex items-center gap-2 px-2 py-1">
                <Circle className="size-4 shrink-0 text-[var(--m3-on-surface-muted)]" aria-hidden />
                <input
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                  onKeyDown={onDraftKeyDown}
                  onBlur={commitDraft}
                  placeholder="添加一步，按 Enter 确认"
                  aria-label="新步骤"
                  className="min-w-0 flex-1 rounded-sm bg-transparent px-1 text-[var(--m3-on-surface)] outline-none placeholder:text-[var(--m3-on-surface-muted)] focus-visible:outline-2 focus-visible:outline-[var(--m3-primary)]"
                />
              </li>
            )}
          </ul>
        )}

        {editing && (
          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={onReject}
              className="rounded-md border border-[var(--m3-hairline-strong)] px-3 py-1 text-xs text-[var(--m3-on-surface)] hover:bg-[var(--m3-surface-container)] focus-visible:outline-2 focus-visible:outline-[var(--m3-primary)]"
            >
              拒绝
            </button>
            <button
              type="button"
              onClick={() => onApprove(draft)}
              disabled={!hasSteps}
              className="rounded-md bg-[var(--m3-primary)] px-3 py-1 text-xs text-[var(--m3-on-primary)] hover:bg-[var(--m3-primary-hover)] focus-visible:outline-2 focus-visible:outline-[var(--m3-on-surface)] disabled:cursor-not-allowed disabled:opacity-60"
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
