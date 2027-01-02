import { useEffect, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';
import type { GoalInput } from '../../types';

interface GoalCreateDialogProps {
  open: boolean;
  onClose: () => void;
  /** 返回 false 表示保存失败：对话框保持打开，原因由数据源提示 */
  onCreate: (input: GoalInput) => Promise<boolean>;
}

type Draft = {
  title: string;
  category: string;
  priority: GoalInput['priority'];
  dueDate: string;
  weeklyHours: string;
  completionCriteria: string;
};

type DraftErrors = Partial<Record<keyof Draft, string>>;

const EMPTY_DRAFT: Draft = {
  title: '',
  category: '',
  priority: '中',
  dueDate: '',
  weeklyHours: '',
  completionCriteria: '',
};

const PRIORITY_OPTIONS: Array<{ value: GoalInput['priority']; label: string }> = [
  { value: '高', label: '高' },
  { value: '中', label: '中' },
  { value: '低', label: '低' },
];

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const INPUT_CLASS =
  'mt-1 w-full rounded-xl bg-[var(--m3-surface-low)] px-3 py-2 text-[13.5px] text-[var(--m3-on-surface)] outline-none placeholder:text-[var(--m3-on-surface-muted)]';
const INPUT_STYLE = { border: '1px solid var(--m3-hairline)' };

function Field({
  label,
  error,
  htmlFor,
  children,
}: {
  label: string;
  error?: string;
  /** 输入控件的 id；没有输入控件时（如按钮组）用普通文字作标签 */
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="text-left">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="block text-xs font-medium text-[var(--m3-on-surface-variant)]">
          {label}
        </label>
      ) : (
        <span className="block text-xs font-medium text-[var(--m3-on-surface-variant)]">{label}</span>
      )}
      {children}
      {error && (
        <p role="alert" className="mt-1 text-xs text-[var(--m3-danger)]">
          {error}
        </p>
      )}
    </div>
  );
}

/** 新建目标：接口需要完整字段，所以用一个表单一次收集。 */
export function GoalCreateDialog({ open, onClose, onCreate }: GoalCreateDialogProps) {
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [errors, setErrors] = useState<DraftErrors>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const bind = (key: keyof Draft) => (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const value = event.target.value;
    setDraft((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const weeklyAvailableMinutes = Math.round(Number(draft.weeklyHours) * 60);
    const next: DraftErrors = {};
    if (!draft.title.trim()) next.title = '填写目标名称。';
    if (!draft.category.trim()) next.category = '填写目标分类。';
    if (!DATE_PATTERN.test(draft.dueDate)) next.dueDate = '填写截止日期。';
    if (draft.weeklyHours.trim() === '' || !Number.isFinite(weeklyAvailableMinutes) || weeklyAvailableMinutes < 0) {
      next.weeklyHours = '填写每周可投入的小时数，最小为 0。';
    }
    if (!draft.completionCriteria.trim()) next.completionCriteria = '写下判断目标完成的标准。';
    setErrors(next);
    const firstError = (Object.keys(next) as Array<keyof Draft>)[0];
    if (firstError) {
      document.getElementById(`goal-create-input-${firstError}`)?.focus();
      return;
    }
    setSaving(true);
    const saved = await onCreate({
      title: draft.title.trim(),
      category: draft.category.trim(),
      priority: draft.priority,
      dueDate: draft.dueDate,
      weeklyAvailableMinutes,
      completionCriteria: draft.completionCriteria.trim(),
    });
    setSaving(false);
    if (!saved) return;
    setDraft(EMPTY_DRAFT);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="关闭新建目标"
        onClick={onClose}
        className="fixed inset-0 bg-[var(--gr-overlay)]"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="goal-create-title"
        className="gr-v2-card relative z-10 w-full max-w-[520px] rounded-[var(--gr-r-2xl)] p-6"
        style={{ borderColor: 'var(--gr-border-strong)', boxShadow: 'var(--gr-shadow-popover)' }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="goal-create-title" className="text-[16px] font-semibold text-[var(--m3-on-surface)]">
              新建目标
            </h2>
            <p className="mt-0.5 text-xs text-[var(--m3-on-surface-muted)]">
              目标创建后还没有任务，可以让规划助手起草第一份排期方案。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="rounded-full p-1.5 text-[var(--m3-on-surface-muted)] transition-colors hover:bg-[var(--m3-surface-low)] hover:text-[var(--m3-on-surface)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={submit} noValidate className="mt-4 space-y-4">
          <Field label="目标名称" error={errors.title} htmlFor="goal-create-input-title">
            <input
              id="goal-create-input-title"
              autoFocus
              value={draft.title}
              onChange={bind('title')}
              placeholder="例如：八周掌握 Python 基础"
              className={INPUT_CLASS}
              style={INPUT_STYLE}
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="分类" error={errors.category} htmlFor="goal-create-input-category">
              <input
                id="goal-create-input-category"
                value={draft.category}
                onChange={bind('category')}
                placeholder="例如：学习"
                className={INPUT_CLASS}
                style={INPUT_STYLE}
              />
            </Field>
            <Field label="截止日期" error={errors.dueDate} htmlFor="goal-create-input-dueDate">
              <input
                id="goal-create-input-dueDate"
                type="date"
                value={draft.dueDate}
                onChange={bind('dueDate')}
                className={INPUT_CLASS}
                style={INPUT_STYLE}
              />
            </Field>
          </div>

          <Field label="优先级">
            <div role="group" aria-label="优先级" className="mt-1 inline-flex rounded-xl bg-[var(--m3-surface-low)] p-1">
              {PRIORITY_OPTIONS.map((option) => {
                const active = draft.priority === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDraft((prev) => ({ ...prev, priority: option.value }))}
                    className="gr-v2-nums rounded-lg px-4 py-1.5 text-[13px] font-medium transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--m3-primary-container)' : 'transparent',
                      color: active ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-variant)',
                    }}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </Field>

          <Field label="每周可投入小时数" error={errors.weeklyHours} htmlFor="goal-create-input-weeklyHours">
            <input
              id="goal-create-input-weeklyHours"
              type="number"
              min={0}
              step={0.5}
              value={draft.weeklyHours}
              onChange={bind('weeklyHours')}
              placeholder="例如：4"
              className={INPUT_CLASS}
              style={INPUT_STYLE}
            />
          </Field>

          <Field label="完成标准" error={errors.completionCriteria} htmlFor="goal-create-input-completionCriteria">
            <textarea
              id="goal-create-input-completionCriteria"
              rows={3}
              value={draft.completionCriteria}
              onChange={bind('completionCriteria')}
              placeholder="怎样算完成了这个目标"
              className={`${INPUT_CLASS} resize-none`}
              style={INPUT_STYLE}
            />
          </Field>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-[13px] font-medium text-[var(--m3-on-surface)] transition-colors hover:bg-[var(--m3-surface-low)]"
              style={{ border: '1px solid var(--m3-hairline)' }}
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl px-4 py-2 text-[13px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
              style={{ background: 'var(--gr-accent)' }}
            >
              {saving ? '正在保存…' : '创建目标'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
