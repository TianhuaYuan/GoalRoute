// Mounts the roadmap-ai canvas (frontend/src/features/learning, see docs/research/13) on a
// GoalRoute goal: stages become roadmap nodes, tasks become subtopics. Read-only view.
import { useMemo } from 'react';
import type { V2GoalSummary, V2TaskItem } from '../workspace/demoData';
import { LearningRoadmap, type RoadmapData } from '../learning';

export function goalToRoadmap(goal: V2GoalSummary, tasks: V2TaskItem[]): RoadmapData {
  const stages: Array<{ title: string; tasks: V2TaskItem[] }> = [];
  for (const task of tasks) {
    const stage = stages.find((item) => item.title === task.stageTitle);
    if (stage) stage.tasks.push(task);
    else stages.push({ title: task.stageTitle, tasks: [task] });
  }
  // 目标尚未拆阶段时，给一个「全部任务」节点，避免空白画布。
  if (stages.length === 0) stages.push({ title: '全部任务', tasks: [] });
  const completed = tasks.filter((task) => task.status === 'COMPLETED').length;
  const difficulty = tasks.length > 10 ? 'advanced' : tasks.length > 4 ? 'intermediate' : 'beginner';
  return {
    title: goal.title,
    description: `共 ${stages.length} 个阶段、${tasks.length} 项任务，已完成 ${completed} 项。`,
    difficultyLevel: difficulty,
    estimatedDuration: `截止 ${goal.dueDate}`,
    nodes: stages.map((stage, index) => ({
      id: `stage-${index + 1}`,
      title: stage.title,
      duration: `${stage.tasks.length} 项任务`,
      order: 1,
      prerequisite: index === 0 ? '' : stages[index - 1].title,
      subtopics: stage.tasks.map((task) => ({
        title: task.title,
        description: task.completionCriteria || `状态：${task.status}`,
        practicalExample: `截止 ${task.dueDate} · 预计 ${task.plannedMinutes} 分钟 · 已投入 ${task.actualMinutes} 分钟`,
      })),
    })),
  };
}

export function LearningRoutePanel({
  goal,
  tasks,
  dark,
}: {
  goal: V2GoalSummary;
  tasks: V2TaskItem[];
  dark: boolean;
}) {
  const data = useMemo(() => goalToRoadmap(goal, tasks), [goal, tasks]);
  return (
    <section
      className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[var(--gr-bg)]"
      aria-label="学习路线"
    >
      <LearningRoadmap data={data} dark={dark} />
    </section>
  );
}
