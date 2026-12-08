import { useState, type FormEvent, type ReactNode } from 'react';
import { CalendarDays, Flag, ListChecks, NotebookPen, Target } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { PageContainer } from '../components/PageContainer';
import { Alert } from '../components/ui/alert';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import { useDemoStore } from '../store';
import type { PriorityLabel } from '../types';
import type { GoalDraftDto } from '../api/client';
import { DATE_PLACEHOLDER, parseDateInput } from '../utils/dateInput';
import '../studio-forms.css';

function Field({ id, label, error, children }: {
  id: string; label: string; error?: string; children: ReactNode;
}) {
  return (
    <div className="sf-row">
      <label htmlFor={id}>{label}</label>
      <div className="sf-control">
        {children}
        {error && <p className="sf-error" id={id + '-error'} role="alert">{error}</p>}
      </div>
    </div>
  );
}

export function GoalNewPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const suggested = location.state?.fromAssistant === true ? location.state?.goalDraft as GoalDraftDto | undefined : undefined;
  const sourceText = suggested && typeof location.state?.sourceText === 'string' ? location.state.sourceText : '';
  const sourceLabel = location.state?.sourceLabel === 'conversation' ? '查看对话整理的要求' : '查看你的原始描述';
  const sourceMessageId = typeof location.state?.sourceMessageId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(location.state.sourceMessageId)
    ? location.state.sourceMessageId : undefined;
  const returnTo = typeof location.state?.returnTo === 'string' &&
    /^\/(?:assistant\/chat|goals\/[A-Za-z0-9_-]+\/sessions)\?session=[A-Za-z0-9_-]+$/.test(location.state.returnTo)
    ? location.state.returnTo : suggested ? '/assistant' : '/goals';
  const { createGoal, mode } = useDemoStore();
  const [draft, setDraft] = useState({
    title: typeof suggested?.title === 'string' ? suggested.title : '',
    category: typeof suggested?.category === 'string' ? suggested.category : '学习',
    priority: (suggested?.priority === '高' || suggested?.priority === '低' ? suggested.priority : '中') as PriorityLabel,
    dueDate: typeof suggested?.dueDate === 'string' ? suggested.dueDate : '',
    weeklyHours: typeof suggested?.weeklyAvailableMinutes === 'number' ? String(suggested.weeklyAvailableMinutes / 60) : '',
    criteria: typeof suggested?.completionCriteria === 'string' ? suggested.completionCriteria : '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [draftUsed, setDraftUsed] = useState(false);
  const due = parseDateInput(draft.dueDate);
  const minutes = Math.round(Number(draft.weeklyHours) * 60);
  const validHours = draft.weeklyHours.trim() !== '' && Number(draft.weeklyHours) >= 0 && Number.isFinite(minutes);

  function bind(key: Exclude<keyof typeof draft, 'priority'>) {
    const id = 'goal-' + key;
    return {
      id, value: draft[key], 'aria-invalid': !!errors[key],
      'aria-describedby': errors[key] ? id + '-error' : undefined,
      onChange(event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) {
        const value = event.target.value;
        setDraft(current => ({ ...current, [key]: value }));
        setErrors(current => ({ ...current, [key]: '' }));
      },
    };
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || draftUsed) return;
    const next: Record<string, string> = {};
    if (!draft.title.trim()) next.title = '给目标起一个名字。';
    if (!draft.category.trim()) next.category = '填写目标分类。';
    if (!due) next.dueDate = due === null ? '请输入有效日期，格式为 YYYY-MM-DD。' : '填写截止日期。';
    if (!validHours) next.weeklyHours = '填写每周可投入的小时数，最少为 0。';
    if (!draft.criteria.trim()) next.criteria = '写下判断目标完成的标准。';
    setErrors(next);
    if (Object.keys(next).length || !due) {
      document.getElementById('goal-' + Object.keys(next)[0])?.focus();
      return;
    }
    setSaving(true);
    try {
      const goalInput = {
        title: draft.title.trim(), category: draft.category.trim(), priority: draft.priority,
        dueDate: due, weeklyAvailableMinutes: minutes, completionCriteria: draft.criteria.trim(),
      };
      const result = sourceMessageId ? await createGoal(goalInput, sourceMessageId) : await createGoal(goalInput);
      if (result.ok) {
        toast.success(result.message);
        navigate(sourceMessageId ? returnTo : suggested ? '/assistant' : '/goals', { replace: true });
      } else if (result.code === 'DRAFT_ALREADY_USED' && sourceMessageId) {
        setDraftUsed(true);
      } else {
        toast.error(result.message);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageContainer title="新建目标" meta={mode === 'mock' ? '创建后，目标会加入当前演示工作区。' : '创建后，可在目标详情中生成初始计划。'}>
      <div className="sf-page">
        {draftUsed && <Alert tone="error" title="该草稿已创建过目标"
          description="本次表单内容与已创建的目标不同。请返回原对话查看结果；如需另建目标，请开始新的创建流程。"
          action={<Button asChild variant="outline"><Link to={returnTo}>返回对话查看目标</Link></Button>} />}
        {suggested && <div className="sf-draft-origin">
          <p className="sf-hint">请检查整理出的内容，并补充未填写的部分；确认创建前不会保存目标。</p>
          {(!suggested.category || !suggested.priority) && <p className="sf-hint">未指定的分类或优先级使用页面默认值，可以修改。</p>}
          {sourceText && <details><summary>{sourceLabel}</summary><p>{sourceText}</p></details>}
        </div>}
        <nav className="sf-jumps" aria-label="新建目标页内导航">
          <a href="#goal-fields">填写目标</a><a href="#goal-preview">查看草稿</a>
        </nav>
        <form className="sf-layout" noValidate onSubmit={submit}>
          <fieldset id="goal-fields" className="sf-stack" disabled={saving} aria-label="目标设置">
            <section className="sf-group">
              <h2><Target aria-hidden="true" />目标信息</h2>
              <Field id="goal-title" label="标题" error={errors.title}>
                <Input {...bind('title')} placeholder="例如，完成我的第一个 Python 项目" />
              </Field>
              <Field id="goal-category" label="分类" error={errors.category}>
                <Input {...bind('category')} />
              </Field>
              <div className="sf-row">
                <span id="goal-priority-label">优先级</span>
                <div className="sf-segments" role="radiogroup" aria-labelledby="goal-priority-label">
                  {(['低', '中', '高'] as const).map(value => (
                    <label key={value}>
                      <input type="radio" name="priority" checked={draft.priority === value}
                        onChange={() => setDraft(current => ({ ...current, priority: value }))} />
                      <span>{value}</span>
                    </label>
                  ))}
                </div>
              </div>
            </section>
            <section className="sf-group">
              <h2><CalendarDays aria-hidden="true" />时间安排</h2>
              <Field id="goal-dueDate" label="截止日" error={errors.dueDate}>
                <Input {...bind('dueDate')} placeholder={DATE_PLACEHOLDER} autoComplete="off" />
              </Field>
              <Field id="goal-weeklyHours" label="每周可投入（小时）" error={errors.weeklyHours}>
                <Input {...bind('weeklyHours')} type="number" min={0} step="any" placeholder="例如，4.5" />
              </Field>
            </section>
            <section className="sf-group">
              <h2><ListChecks aria-hidden="true" />验收条件</h2>
              <Field id="goal-criteria" label="完成标准" error={errors.criteria}>
                <Textarea {...bind('criteria')} rows={3} placeholder="你会用什么成果来确认目标完成？" />
              </Field>
            </section>
          </fieldset>
          <aside id="goal-preview" className="sf-summary" aria-labelledby="draft-heading">
            <div className="sf-summary-head">
              <h2 id="draft-heading"><NotebookPen aria-hidden="true" />草稿预览</h2>
              <h3>{draft.title.trim() || '未命名目标'}</h3>
              <p>{draft.category.trim() || '待填写分类'} · {draft.priority}优先级</p>
            </div>
            <dl className="sf-facts">
              <div><dt>截止日</dt><dd>{due || (due === null ? '日期待修正' : '待填写')}</dd></div>
              <div><dt>每周投入</dt><dd>{validHours ? minutes + ' 分钟' : '待填写'}</dd></div>
            </dl>
            <div className="sf-summary-note"><h4>完成标准</h4><p>{draft.criteria.trim() || '待填写'}</p></div>
            <div className="sf-actions">
              <Button type="submit" disabled={saving || draftUsed}><Flag aria-hidden="true" />{saving ? '创建中…' : '创建目标'}</Button>
              <Button asChild variant="ghost"><Link to={returnTo}>取消</Link></Button>
            </div>
          </aside>
        </form>
      </div>
    </PageContainer>
  );
}
