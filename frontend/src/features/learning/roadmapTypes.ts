// Copied from dhruvdankhara/roadmap-ai (README 声明 MIT，仓库无 LICENSE 文件)，src/App.tsx（Subtopic / RoadmapNode / RoadmapData 接口），然后按 GoalRoute 适配。
/**
 * 学习路线图的数据结构（与 roadmap-ai 的 RoadmapData JSON 保持一致）。
 * 适配点：字段全部必填化或显式可选，补充难度中文文案映射。
 */

export interface Subtopic {
  title: string;
  description: string;
  practicalExample: string;
}

export interface RoadmapNode {
  id: string;
  title: string;
  duration: string;
  order: 1;
  prerequisite: string;
  subtopics: Subtopic[];
}

export interface RoadmapData {
  title: string;
  description: string;
  difficultyLevel: string;
  estimatedDuration: string;
  nodes: RoadmapNode[];
}

/** 难度徽标样式：入门绿 / 进阶黄 / 高级红，与 roadmap-ai 侧栏配色一致 */
export type DifficultyTone = 'beginner' | 'intermediate' | 'advanced';

export function difficultyTone(level: string | undefined): DifficultyTone {
  const normalized = (level ?? '').toLowerCase();
  if (normalized === 'beginner' || normalized.includes('入门') || normalized.includes('初级')) return 'beginner';
  if (normalized === 'intermediate' || normalized.includes('进阶') || normalized.includes('中级')) return 'intermediate';
  return 'advanced';
}

export function difficultyLabel(level: string | undefined): string {
  const tone = difficultyTone(level);
  if (tone === 'beginner') return '入门';
  if (tone === 'intermediate') return '进阶';
  return level ? `高级 · ${level}` : '高级';
}

/** 路线图统计：主话题数与学习步骤数 */
export function roadmapStats(data: RoadmapData) {
  return {
    mainTopics: data.nodes.length,
    steps: data.nodes.reduce((acc, node) => acc + node.subtopics.length, 0),
  };
}
