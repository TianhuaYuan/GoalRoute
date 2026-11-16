import { useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Select } from '../components/ui/select';
import { Textarea } from '../components/ui/textarea';
import { PageContainer } from '../components/PageContainer';
import { useDemoStore } from '../store';
import type { PriorityLabel } from '../types';
import { DATE_PLACEHOLDER, parseDateInput } from '../utils/dateInput';

export function GoalNewPage() {
  const navigate = useNavigate();
  const { createGoal, mode } = useDemoStore();
  const mock = mode === 'mock';
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('学习');
  const [priority, setPriority] = useState<PriorityLabel>('中');
  const [dueDate, setDueDate] = useState('');
  const [weeklyHours, setWeeklyHours] = useState('');
  const [criteria, setCriteria] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!title.trim()) next.title = '填写标题';
    if (!category.trim()) next.category = '填写分类';
    const due = parseDateInput(dueDate);
    if (due === null) next.dueDate = `用 ${DATE_PLACEHOLDER}，例如 2026-12-29`;
    else if (!due) next.dueDate = '选择截止日';
    if (weeklyHours.trim() === '' || Number(weeklyHours) < 0) next.weeklyHours = '填写每周可投入';
    if (!criteria.trim()) next.criteria = '填写完成标准';
    setFieldErrors(next);
    if (Object.keys(next).length > 0 || !due) return;
    void (async () => {
      const result = await createGoal({
        title: title.trim(),
        category: category.trim(),
        priority,
        dueDate: due,
        weeklyAvailableMinutes: Math.round(Number(weeklyHours) * 60),
        completionCriteria: criteria.trim(),
      });
      if (result.ok) {
        toast.success(result.message);
        navigate('/goals');
      } else {
        toast.error(result.message);
      }
    })();
  };

  return (
    <PageContainer
      title="新建目标"
    >
      <p className="m-0 mb-6 max-w-[40em] text-sm leading-6 text-muted-foreground">
        写上期限、每周能投入的时间和完成标准。创建之后可以再生成初始计划。
      </p>
      <form className="grid max-w-[560px] gap-4 border-t border-[var(--gr-hairline)] pt-6" onSubmit={submit} noValidate>
        <div className="grid gap-2">
          <Label htmlFor="goal-title">标题</Label>
          <Input
            id="goal-title"
            placeholder="例如：八周 Python 基础"
            value={title}
            aria-invalid={fieldErrors.title ? true : undefined}
            aria-describedby={fieldErrors.title ? 'goal-title-error' : undefined}
            onChange={(event) => setTitle(event.target.value)}
          />
          {fieldErrors.title ? (
            <p id="goal-title-error" className="text-sm text-destructive" role="alert">
              {fieldErrors.title}
            </p>
          ) : null}
        </div>
        <div className="grid gap-2">
          <Label htmlFor="goal-category">分类</Label>
          <Input
            id="goal-category"
            value={category}
            aria-invalid={fieldErrors.category ? true : undefined}
            aria-describedby={fieldErrors.category ? 'goal-category-error' : undefined}
            onChange={(event) => setCategory(event.target.value)}
          />
          {fieldErrors.category ? (
            <p id="goal-category-error" className="text-sm text-destructive" role="alert">
              {fieldErrors.category}
            </p>
          ) : null}
        </div>
        <div className="grid gap-2">
          <Label htmlFor="goal-priority">{mock ? '优先级（演示）' : '优先级'}</Label>
          <Select
            id="goal-priority"
            value={priority}
            ariaLabel={mock ? '优先级（演示）' : '优先级'}
            onChange={(value) => setPriority(value as PriorityLabel)}
            options={[
              { value: '高', label: mock ? '高（演示）' : '高' },
              { value: '中', label: mock ? '中（演示）' : '中' },
              { value: '低', label: mock ? '低（演示）' : '低' },
            ]}
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="goal-due">截止日</Label>
          <Input
            id="goal-due"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            placeholder={DATE_PLACEHOLDER}
            aria-label="截止日"
            value={dueDate}
            aria-invalid={fieldErrors.dueDate ? true : undefined}
            aria-describedby={fieldErrors.dueDate ? 'goal-due-error' : undefined}
            onChange={(event) => setDueDate(event.target.value)}
          />
          {fieldErrors.dueDate ? (
            <p id="goal-due-error" className="text-sm text-destructive" role="alert">
              {fieldErrors.dueDate}
            </p>
          ) : null}
        </div>
        <div className="grid gap-2">
          <Label htmlFor="goal-weekly">每周可投入（小时）</Label>
          <Input
            id="goal-weekly"
            type="number"
            min={0}
            step={0.5}
            aria-label="每周可投入（小时）"
            value={weeklyHours}
            aria-invalid={fieldErrors.weeklyHours ? true : undefined}
            aria-describedby={fieldErrors.weeklyHours ? 'goal-weekly-error' : undefined}
            onChange={(event) => setWeeklyHours(event.target.value)}
          />
          {fieldErrors.weeklyHours ? (
            <p id="goal-weekly-error" className="text-sm text-destructive" role="alert">
              {fieldErrors.weeklyHours}
            </p>
          ) : null}
        </div>
        <div className="grid gap-2">
          <Label htmlFor="goal-criteria">完成标准</Label>
          <Textarea
            id="goal-criteria"
            rows={4}
            placeholder="做到什么程度算完成"
            value={criteria}
            aria-invalid={fieldErrors.criteria ? true : undefined}
            aria-describedby={fieldErrors.criteria ? 'goal-criteria-error' : undefined}
            onChange={(event) => setCriteria(event.target.value)}
          />
          {fieldErrors.criteria ? (
            <p id="goal-criteria-error" className="text-sm text-destructive" role="alert">
              {fieldErrors.criteria}
            </p>
          ) : null}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-[var(--gr-hairline)] pt-4">
          <Button type="button" variant="outline" onClick={() => navigate('/goals')}>
            取消
          </Button>
          <Button type="submit">创建目标</Button>
        </div>
      </form>
    </PageContainer>
  );
}
