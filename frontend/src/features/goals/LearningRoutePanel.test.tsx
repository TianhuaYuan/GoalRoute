import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { V2GoalSummary, V2TaskItem } from '../workspace/v2DemoData';
import { goalToRoadmap, LearningRoutePanel } from './LearningRoutePanel';

const goal: V2GoalSummary = {
  id: 'g1', title: '演示目标', category: '学习', dueDate: '2027-01-14', weeklyCapacityMinutes: 300,
  sourceVersion: 'sv-1', completedTasks: 1, totalTasks: 2,
};
const task = (overrides: Partial<V2TaskItem>): V2TaskItem => ({
  id: 't1', goalId: 'g1', stageTitle: '适应期', title: '练习', status: 'TODO', dueDate: '2026-12-20',
  plannedMinutes: 30, actualMinutes: 0, completionCriteria: '完成第一章', ...overrides,
});

describe('goalToRoadmap', () => {
  it('groups tasks by stage and keeps the goal title', () => {
    const data = goalToRoadmap(goal, [task({}), task({ id: 't2', title: '巩固', stageTitle: '稳定期' })]);
    expect(data.title).toBe('演示目标');
    expect(data.nodes.map((n) => n.title)).toEqual(['适应期', '稳定期']);
    expect(data.nodes[1].prerequisite).toBe('适应期');
    expect(data.nodes[0].subtopics[0]).toMatchObject({ title: '练习', description: '完成第一章' });
    expect(data.description).toContain('2 项任务');
  });

  it('gives goals without tasks one empty node instead of a blank canvas', () => {
    const data = goalToRoadmap(goal, []);
    expect(data.nodes).toHaveLength(1);
    expect(data.nodes[0].subtopics).toEqual([]);
    expect(data.difficultyLevel).toBe('beginner');
  });
});

describe('LearningRoutePanel', () => {
  it('renders the copied roadmap canvas with the goal title', () => {
    render(<LearningRoutePanel goal={goal} tasks={[task({})]} dark={false} />);
    expect(screen.getByRole('region', { name: '学习路线' })).toBeTruthy();
    expect(screen.getAllByText('演示目标').length).toBeGreaterThan(0);
  });
});
