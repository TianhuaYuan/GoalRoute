import { describe, expect, it } from 'vitest';
import { buildTutorContext, generateRoadmapElements, ROADMAP_START_NODE_ID, TUTOR_SYSTEM_PROMPT } from './roadmapLayout';
import { difficultyLabel, difficultyTone, roadmapStats, type RoadmapData } from './roadmapTypes';

const roadmap: RoadmapData = {
  title: '前端工程师路线',
  description: '从零到一',
  difficultyLevel: 'beginner',
  estimatedDuration: '6 个月',
  nodes: [
    {
      id: 'n1',
      title: 'HTML 与 CSS',
      duration: '2 周',
      order: 1,
      prerequisite: '',
      subtopics: [
        { title: '盒模型', description: '理解内外边距', practicalExample: '居中一个卡片' },
        { title: 'Flex 布局', description: '一维布局', practicalExample: '导航栏' },
      ],
    },
    {
      id: 'n2',
      title: 'JavaScript 基础',
      duration: '4 周',
      order: 1,
      prerequisite: 'HTML 与 CSS',
      subtopics: [{ title: '闭包', description: '作用域', practicalExample: '计数器' }],
    },
  ],
};

describe('generateRoadmapElements', () => {
  it('铺出起点、注释、主话题与学习步骤圆节点', () => {
    const { nodes, edges } = generateRoadmapElements(roadmap);
    // 顺序与上游一致：注释、起点，然后每个主话题紧跟自己的学习步骤
    expect(nodes.map((n) => n.type)).toEqual(['annotation', 'start', 'main', 'circle', 'circle', 'main', 'circle']);
    expect(nodes[0].id).toBe(ROADMAP_START_NODE_ID);
    expect(nodes[1].data).toEqual({ label: '前端工程师路线' });
    const main = nodes[2];
    expect(main.data).toMatchObject({ label: 'HTML 与 CSS', duration: '2 周', isRight: true });
    expect(nodes[5].data).toMatchObject({ label: 'JavaScript 基础', prerequisite: 'HTML 与 CSS', isRight: false });
    expect(nodes[3].data).toMatchObject({ title: '盒模型', isRightSide: true });
    expect(nodes[6].data).toMatchObject({ title: '闭包', isRightSide: false });
  });

  it('主链路从起点依次连到主话题，子步骤从主话题的侧向连接柄展开并左右交替', () => {
    const { nodes, edges } = generateRoadmapElements(roadmap);
    const mainEdges = edges.filter((e) => e.id.startsWith('main-edge-'));
    expect(mainEdges.map((e) => [e.source, e.target, e.sourceHandle, e.targetHandle])).toEqual([
      ['0', '1', undefined, 'a'],
      ['1', '2', 'b', 'a'],
    ]);
    const subEdges = edges.filter((e) => e.id.startsWith('subtopic-edge-'));
    expect(subEdges.every((e) => e.sourceHandle === 'c' && e.animated)).toBe(true);
    expect(subEdges.map((e) => e.target)).toEqual(['1-sub-0', '1-sub-1', '2-sub-0']);
    const circleX = nodes.filter((n) => n.type === 'circle').map((n) => Math.sign(n.position.x));
    expect(circleX).toEqual([1, 1, -1]);
  });

  it('第二个主话题的 y 随第一个主话题的步骤数下移，避免重叠', () => {
    const { nodes } = generateRoadmapElements(roadmap);
    const [first, second] = nodes.filter((n) => n.type === 'main');
    expect(second.position.y).toBeGreaterThan(first.position.y);
  });
});

describe('buildTutorContext', () => {
  it('包含路线元信息、主话题与选中步骤', () => {
    const text = buildTutorContext(roadmap, roadmap.nodes[0].subtopics[0]);
    expect(text).toContain('路线图: 前端工程师路线');
    expect(text).toContain('难度: beginner');
    expect(text).toContain('1. HTML 与 CSS');
    expect(text).toContain('学习步骤: 盒模型、Flex 布局');
    expect(text).toContain('正在查看「盒模型」- 理解内外边距');
    expect(buildTutorContext(roadmap, null)).toContain('未选中具体步骤');
    expect(TUTOR_SYSTEM_PROMPT).toContain('学习导师');
  });
});

describe('roadmapTypes', () => {
  it('难度映射与统计', () => {
    expect(difficultyTone('beginner')).toBe('beginner');
    expect(difficultyTone('INTERMEDIATE')).toBe('intermediate');
    expect(difficultyTone('进阶')).toBe('intermediate');
    expect(difficultyLabel(undefined)).toBe('高级');
    expect(difficultyLabel('advanced')).toBe('高级 · advanced');
    expect(roadmapStats(roadmap)).toEqual({ mainTopics: 2, steps: 3 });
  });
});
