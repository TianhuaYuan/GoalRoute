import type { Node } from '@xyflow/react';
import { describe, expect, it } from 'vitest';
import { buildTaskDagEdges, computeRanks, getLayoutedElements, summarizeTaskDag } from './taskDagLayout';
import type { TaskDagTask } from './taskDagTypes';

const task = (id: string, deps: string[] = [], parent?: string): TaskDagTask => ({
  id,
  desc: `任务 ${id}`,
  status: 'pending',
  deps,
  result: null,
  humanDirective: null,
  currentQuestion: null,
  parent,
  tags: [],
  executionLog: [],
});

describe('buildTaskDagEdges', () => {
  it('父子关系为虚线边，依赖为实线边，悬空引用被丢弃', () => {
    const tasks = [task('a'), task('b', ['a'], 'a'), task('c', ['b', 'ghost'], 'missing')];
    const edges = buildTaskDagEdges(tasks);
    expect(edges.map((e) => e.id)).toEqual(['e-parent-a-b', 'e-dep-a-b', 'e-dep-b-c']);
    const parent = edges[0];
    expect(parent.style?.strokeDasharray).toBe('5 5');
    expect(parent.style?.strokeWidth).toBe(1);
    const dep = edges[1];
    expect(dep.style?.strokeWidth).toBe(2);
    expect(dep.style?.strokeDasharray).toBeUndefined();
  });
});

describe('computeRanks / getLayoutedElements', () => {
  it('按最长依赖路径分层，并按方向输出坐标', () => {
    const tasks = [task('a'), task('b', ['a']), task('c', ['a']), task('d', ['b', 'c'])];
    const edges = buildTaskDagEdges(tasks);
    const nodes: Node[] = tasks.map((t) => ({ id: t.id, position: { x: 0, y: 0 }, data: {} }));
    const ranks = computeRanks(nodes, edges);
    expect([...ranks]).toEqual([
      ['a', 0],
      ['b', 1],
      ['c', 1],
      ['d', 2],
    ]);

    const tb = getLayoutedElements(nodes, edges, 'TB');
    const pos = Object.fromEntries(tb.nodes.map((n) => [n.id, n.position]));
    expect(pos.a.y).toBeLessThan(pos.b.y);
    expect(pos.b.y).toBe(pos.c.y);
    expect(pos.b.x).toBeLessThan(pos.c.x);
    expect(pos.d.y).toBeGreaterThan(pos.b.y);

    const lr = getLayoutedElements(nodes, edges, 'LR');
    const lrPos = Object.fromEntries(lr.nodes.map((n) => [n.id, n.position]));
    expect(lrPos.a.x).toBeLessThan(lrPos.b.x);
    expect(lrPos.b.x).toBe(lrPos.c.x);
    expect(lrPos.d.x).toBeGreaterThan(lrPos.b.x);
  });

  it('环依赖不会死循环，回边不参与分层', () => {
    const tasks = [task('x', ['y']), task('y', ['x'])];
    const edges = buildTaskDagEdges(tasks);
    const nodes: Node[] = tasks.map((t) => ({ id: t.id, position: { x: 0, y: 0 }, data: {} }));
    const ranks = computeRanks(nodes, edges);
    expect([...ranks.values()]).toEqual([0, 1]);
  });

  it('空输入原样返回', () => {
    expect(getLayoutedElements([], [])).toEqual({ nodes: [], edges: [] });
  });
});

describe('summarizeTaskDag', () => {
  it('按状态计数', () => {
    const tasks = [task('a'), { ...task('b'), status: 'running' }, { ...task('c'), status: 'complete' }, { ...task('d'), status: 'running' }];
    expect(summarizeTaskDag(tasks)).toEqual({ pending: 1, running: 2, complete: 1 });
  });
});
