import { ArrowUpRight, Compass, Flag, Timer } from 'lucide-react';
import { Link } from 'react-router';
import type { Goal, Task } from '../types';

interface BriefProps {
  goal?: Goal;
  review?: Goal;
  firstTask?: Task;
  needsPlan: boolean;
  summary: string;
  week: { date: string; minutes: number; label: string }[];
  minutes: number;
  records: number;
}

export function WorkspaceBrief({ goal, review, firstTask, needsPlan, summary, week, minutes, records }: BriefProps) {
  const focus = firstTask && goal ? {
    label: '今日优先', title: firstTask.title, note: goal.title,
    action: '打开这项任务', to: `/goals/${goal.goalId}/execution?taskId=${firstTask.taskId}`,
  } : review ? {
    label: '方案待审', title: review.title, note: '查看建议的阶段与任务。你确认后，方案才会写入计划。',
    action: '审阅方案', to: `/goals/${review.goalId}/planning`,
  } : goal ? {
    label: needsPlan ? '路线待规划' : '目标路线', title: goal.title,
    note: needsPlan ? '目标已经就绪，接下来把它拆成阶段和任务。' : '查看阶段进度，决定下一步要做什么。',
    action: needsPlan ? '规划阶段任务' : '查看目标路线', to: `/goals/${goal.goalId}${needsPlan ? '/planning' : ''}`,
  } : {
    label: '从这里开始', title: '还没有目标', note: '写下想完成的事、期限和每周可投入的时间，再一起安排路线。',
    action: '新建目标', to: '/goals/new',
  };
  const peak = Math.max(1, ...week.map((day) => day.minutes));
  return (
    <div className="studio-brief">
      <section className="studio-focus" aria-label="下一步">
        <span className="studio-focus-label"><Compass size={16} aria-hidden="true" />{focus.label}</span>
        <h2>{focus.title}</h2>
        <p>{focus.note}</p>
        <Link to={focus.to} className="studio-action">{focus.action}<ArrowUpRight size={16} aria-hidden="true" /></Link>
      </section>
      <section className="studio-activity" aria-label="今日投入">
        <div className="studio-metric-label"><Timer size={16} aria-hidden="true" />今日已记录</div>
        <div className="studio-activity-body">
          <div><strong>{minutes}<small>分钟</small></strong><p>{records ? `来自 ${records} 条执行记录` : '今天还没有执行记录'}</p></div>
          <figure>
            <figcaption>近七天投入</figcaption>
            <ol>{week.map((day) => <li key={day.date} title={`${day.date} · ${day.minutes} 分钟`}><span className="sr-only">{day.date}，{day.minutes} 分钟</span><i aria-hidden="true" style={{ height: day.minutes ? `${Math.max(4, day.minutes / peak * 36)}px` : '2px' }} /><small aria-hidden="true">{day.label}</small></li>)}</ol>
          </figure>
        </div>
        <div className="studio-activity-foot"><Flag size={14} aria-hidden="true" />{summary}</div>
      </section>
    </div>
  );
}
