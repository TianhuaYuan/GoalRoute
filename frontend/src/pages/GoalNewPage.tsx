import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Select } from '../components/ui/select';
import { Textarea } from '../components/ui/textarea';
import { PageContainer } from '../components/PageContainer';
import { useDemoStore } from '../store';
import type { PriorityLabel } from '../types';

export function GoalNewPage() {
  const navigate = useNavigate();
  const { createGoal, mode } = useDemoStore();
  const mock = mode === 'mock';
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('学习');
  const [priority, setPriority] = useState<PriorityLabel>('中');
  const [dueDate, setDueDate] = useState('');
  const [weeklyMinutes, setWeeklyMinutes] = useState('');
  const [criteria, setCriteria] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!title.trim()) return setError('请填写标题');
    if (!category.trim()) return setError('请填写分类');
    if (!dueDate) return setError('请选择截止日');
    if (weeklyMinutes.trim() === '' || Number(weeklyMinutes) < 0) return setError('请填写每周可投入分钟');
    if (!criteria.trim()) return setError('请填写完成标准');
    setError(null);
    void (async () => {
      const result = await createGoal({
        title: title.trim(),
        category: category.trim(),
        priority,
        dueDate,
        weeklyAvailableMinutes: Number(weeklyMinutes),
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
      summary="这页只完成一件事：把目标描述清楚，创建后再去生成初始计划。"
      breadcrumb={[{ title: <Link to="/goals">目标列表</Link> }, { title: '新建目标' }]}
    >
      <form className="grid max-w-[640px] gap-6" onSubmit={submit} noValidate>
        <div className="grid gap-2">
          <Label htmlFor="goal-title">标题</Label>
          <Input
            id="goal-title"
            placeholder="例如：八周 Python 基础"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="goal-category">分类</Label>
          <Input id="goal-category" value={category} onChange={(event) => setCategory(event.target.value)} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="goal-priority">{mock ? '优先级（演示）' : '优先级'}</Label>
          <Select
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
            type="date"
            aria-label="截止日"
            value={dueDate}
            onChange={(event) => setDueDate(event.target.value)}
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="goal-weekly">每周可投入时间（分钟）</Label>
          <Input
            id="goal-weekly"
            type="number"
            min={0}
            step={30}
            aria-label="每周可投入时间（分钟）"
            value={weeklyMinutes}
            onChange={(event) => setWeeklyMinutes(event.target.value)}
          />
          <p className="m-0 max-w-[40em] text-xs leading-[1.6] text-muted-foreground">
            非负整数。例如 360 约等于每周 6 小时，这只是换算提示，不是排期公式。
          </p>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="goal-criteria">完成标准</Label>
          <Textarea
            id="goal-criteria"
            rows={4}
            placeholder="做到什么程度算完成"
            value={criteria}
            onChange={(event) => setCriteria(event.target.value)}
          />
        </div>
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <div>
          <Button type="submit">创建目标</Button>
        </div>
      </form>
    </PageContainer>
  );
}
