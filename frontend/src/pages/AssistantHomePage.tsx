import { ArrowRight, MessageSquare, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { Alert } from '../components/ui/alert';
import { Button } from '../components/ui/button';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { AssistantPreferences } from '../components/AssistantPreferences';
import { Textarea } from '../components/ui/textarea';
import { useDemoStore } from '../store';
import { extractGoalDraft, getAssistantObservations, messageOf, type AssistantObservations } from '../api/client';
import { isOverdueTask } from '../utils/due';
import { ATTENTION_REFRESH_EVENT } from '../hooks/useGoalAttention';
import { goalChatPath } from '../goal-chat-location';
import '../assistant-home.css';

/** The current backend scopes each conversation to one goal. */
export function AssistantHomePage() {
  const store = useDemoStore();
  const navigate = useNavigate();
  const [description, setDescription] = useState('');
  const [draftBusy, setDraftBusy] = useState(false);
  const [draftError, setDraftError] = useState('');
  const [observations, setObservations] = useState<AssistantObservations | null>(null);
  const [observationError, setObservationError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const shouldObserve = store.mode === 'api' && store.state.goals.length > 1;
  async function prepareGoal(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!description.trim() || draftBusy) return;
    setDraftBusy(true); setDraftError('');
    try {
      const goalDraft = await extractGoalDraft(description.trim());
      navigate('/goals/new', { state: { goalDraft, fromAssistant: true, sourceText: description.trim() } });
    } catch (error) { setDraftError(messageOf(error)); }
    finally { setDraftBusy(false); }
  }
  useEffect(() => {
    let current = true;
    let sequence = 0;
    setObservations(null);
    setObservationError(false);
    if (!shouldObserve) return () => { current = false; };
    function refresh() {
      if (document.visibilityState === 'hidden') return;
      const request = ++sequence;
      void getAssistantObservations().then(result => {
        if (current && request === sequence) { setObservations(result); setObservationError(false); }
      }).catch(() => {
        if (current && request === sequence) { setObservations(null); setObservationError(true); }
      });
    }
    function onVisibility() { if (document.visibilityState === 'visible') refresh(); }
    refresh();
    const timer = window.setInterval(refresh, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener(ATTENTION_REFRESH_EVENT, refresh);
    return () => {
      current = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener(ATTENTION_REFRESH_EVENT, refresh);
    };
  }, [shouldObserve, attempt]);
  if (store.loading) return <DelayedSkeleton active label="正在读取目标" rows={3} />;
  if (store.error) return <Alert tone="error" title="目标读取失败" description={store.error}
    action={<Button variant="outline" onClick={() => void store.refresh()}>重试</Button>} />;
  if (store.state.goals.length === 1) return <Navigate replace to={goalChatPath(store.state.goals[0].goalId)} />;
  const attention = store.mode === 'api' ? (observations?.items ?? []).map(item => ({
    goal: { goalId: item.goalId, title: item.goalTitle },
    reasons: [item.blockedCount ? `${item.blockedCount} 项受阻` : '', item.overdueCount ? `${item.overdueCount} 项逾期` : '',
      item.dueTodayCount ? `${item.dueTodayCount} 项今天到期` : '',
      item.dueSoonCount ? `${item.dueSoonCount} 项未来 ${observations?.dueSoonDays} 天到期` : ''].filter(Boolean),
  })) : store.state.goals.flatMap(goal => {
    const tasks = store.state.tasks.filter(task => task.goalId === goal.goalId);
    const blocked = tasks.filter(task => task.status === 'BLOCKED').length;
    const overdue = tasks.filter(task => isOverdueTask(task)).length;
    const reasons = [blocked ? `${blocked} 项受阻` : '', overdue ? `${overdue} 项逾期` : ''].filter(Boolean);
    return reasons.length ? [{ goal, reasons }] : [];
  });
  const draftForm = <form className="assistant-home__draft" onSubmit={event => void prepareGoal(event)}>
    <label htmlFor="goal-description">你的目标</label>
    <Textarea id="goal-description" value={description} maxLength={4000} disabled={draftBusy} rows={3}
      placeholder="例如：三个月内完成一个 Python 项目，每周投入 4 小时" onChange={event => setDescription(event.target.value)} />
    <p>内容会发送给已配置的模型服务，用于整理草稿；创建前仍可检查和修改。</p>
    <Button type="submit" disabled={draftBusy || !description.trim()}>{draftBusy ? '正在整理…' : '整理目标草稿'}</Button>
    {draftError && <Alert tone="error" title="目标整理失败" description={draftError}
      action={<Link to="/settings/model">查看模型配置</Link>} />}
  </form>;
  return <section className="assistant-home" aria-labelledby="assistant-home-title">
    <header className="assistant-home__intro">
      <span className="assistant-home__icon"><MessageSquare aria-hidden="true" /></span>
      <h1 id="assistant-home-title">今天想推进什么？</h1>
      <p>选择一个目标，聊聊当前进展，或一起理清接下来的计划。</p>
      {store.mode === 'api' && <Button asChild><Link to="/assistant/chat"><MessageSquare aria-hidden="true" />开始通用对话</Link></Button>}
    </header>
    {store.mode === 'api' && <AssistantPreferences onSaved={() => setAttempt(value => value + 1)} />}
    {observationError && <Alert title="关注提示暂不可用" description="仍可选择目标开始对话。"
      action={<Button variant="outline" onClick={() => setAttempt(value => value + 1)}>重试提示</Button>} />}
    {attention.length > 0 && <section className="assistant-home__attention" aria-labelledby="attention-title">
      <h2 id="attention-title">值得关注</h2>
      <p>根据当前任务状态和期限，选择一个目标继续聊。</p>
      <ul>{attention.map(({ goal, reasons }) => <li key={goal.goalId}>
        <Link to={goalChatPath(goal.goalId)}><span><strong>{goal.title}</strong><small>{reasons.join(' · ')}</small></span>
          <span>聊聊下一步 <ArrowRight aria-hidden="true" /></span></Link>
      </li>)}</ul>
    </section>}
    {store.state.goals.length ? <div className="assistant-home__goals">
      <h2>选择目标</h2>
      <ul>{store.state.goals.map(goal => <li key={goal.goalId}>
        <Link to={goalChatPath(goal.goalId)}>
          <span><strong>{goal.title}</strong><small>{goal.dueDate ? `截止 ${goal.dueDate}` : '未设置截止日期'}</small></span>
          <span className="assistant-home__open">开始对话 <ArrowRight aria-hidden="true" /></span>
        </Link>
      </li>)}</ul>
      {store.mode === 'api' && <details className="assistant-home__new-draft">
        <summary><Plus aria-hidden="true" /> 用一句话添加目标</summary>
        {draftForm}
      </details>}
      <Link className="assistant-home__new" to="/goals/new"><Plus aria-hidden="true" /> 手动创建目标</Link>
    </div> : <div className="assistant-home__empty">
      <h2>先创建一个目标</h2>
      <p>说说你想达成什么，也可以写上时间和完成标准。</p>
      {store.mode === 'api' && draftForm}
      <Button asChild variant="outline"><Link to="/goals/new"><Plus aria-hidden="true" />手动创建目标</Link></Button>
    </div>}
  </section>;
}
