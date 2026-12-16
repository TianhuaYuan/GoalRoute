// Copied from dhruvdankhara/roadmap-ai (README 声明 MIT，仓库无 LICENSE 文件)，src/App.tsx（generateNodeEdges）与 src/LearningPanel.tsx（generateRoadmapContext），然后按 GoalRoute 适配。
/**
 * 学习路线 DAG 的节点 / 边布局（纯函数）与对话导师上下文构建。
 *
 * 适配点：
 * 1. 从组件内抽成纯函数，便于单测；布局参数通过 `RoadmapLayoutConfig` 暴露。
 * 2. 节点类型使用 GoalRoute 的 `start` / `main` / `circle` / `annotation` 自定义节点，
 *    数据结构与 roadmap-ai 一致（label / duration / prerequisite / isRight / title / description）。
 * 3. 线色改为主题 token（`--m3-primary` / `--m3-success`），不再写死紫色与蓝色。
 * 4. 对话导师上下文改为中文模板。
 */
import { MarkerType, type Edge, type Node } from '@xyflow/react';
import type { RoadmapData, Subtopic } from './roadmapTypes';

export const ROADMAP_START_NODE_ID = 'anotation-node';

export interface RoadmapLayoutConfig {
  startY: number;
  mainNodeSpacingY: number;
  mainNodeX: number;
  subtopicX: number;
  subtopicSpacingY: number;
}

export const DEFAULT_ROADMAP_LAYOUT: RoadmapLayoutConfig = {
  startY: 0,
  mainNodeSpacingY: 0,
  mainNodeX: 0,
  subtopicX: 600,
  subtopicSpacingY: 150,
};

export interface RoadmapElements {
  nodes: Node[];
  edges: Edge[];
}

/** 主话题与子话题的边色：主链路用主题强调色，子步骤用主色 */
const MAIN_EDGE_COLOR = 'var(--m3-primary)';
const SUB_EDGE_COLOR = 'var(--m3-success)';

/**
 * 把路线图数据铺成 React Flow 节点与边：
 * 起点 → 主话题（纵向链）→ 每个主话题左右交替展开学习步骤圆节点。
 */
export function generateRoadmapElements(data: RoadmapData, config: RoadmapLayoutConfig = DEFAULT_ROADMAP_LAYOUT): RoadmapElements {
  const nodes: Node[] = [
    {
      id: ROADMAP_START_NODE_ID,
      type: 'annotation',
      selectable: false,
      data: {
        label: data.title,
        level: 0,
        arrowStyle: {
          right: '50%',
          bottom: '-30%',
        },
      },
      position: { x: -100, y: -350 },
    },
  ];
  const edges: Edge[] = [];
  let nodeIdCounter = 0;

  // 起点节点
  const startNodeId = nodeIdCounter++;
  nodes.push({
    id: startNodeId.toString(),
    type: 'start',
    data: { label: data.title },
    position: { y: -150, x: 0 },
  });

  let currentMainY = config.startY + config.mainNodeSpacingY;

  data.nodes.forEach((mainTopic, mainIndex) => {
    const mainNodeId = nodeIdCounter++;

    // 计算子话题占用的纵向空间
    const subtopicCount = mainTopic.subtopics.length;
    const requiredWidth = (subtopicCount - 1) * config.subtopicSpacingY;
    const mainNodeY = currentMainY + requiredWidth / 2 - 100;

    nodes.push({
      id: mainNodeId.toString(),
      type: 'main',
      position: { y: mainNodeY, x: config.mainNodeX },
      data: {
        label: mainTopic.title,
        duration: mainTopic.duration,
        prerequisite: mainTopic.prerequisite,
        isRight: mainNodeId % 2 !== 0,
      },
    });

    const sourceNodeId = mainIndex === 0 ? startNodeId : nodeIdCounter - 2;
    edges.push({
      id: `main-edge-${mainNodeId}`,
      source: sourceNodeId.toString(),
      target: mainNodeId.toString(),
      sourceHandle: mainIndex === 0 ? undefined : 'b',
      targetHandle: 'a',
      style: { stroke: MAIN_EDGE_COLOR, strokeWidth: 2 },
      markerEnd: { type: MarkerType.ArrowClosed, color: MAIN_EDGE_COLOR },
    });

    // 子话题
    const subtopicStartY = -config.subtopicSpacingY / 2 + mainNodeY - 100;
    mainTopic.subtopics.forEach((subtopic, subtopicIndex) => {
      const subtopicNodeId = `${mainNodeId}-sub-${subtopicIndex}`;
      const subtopicY = subtopicStartY + subtopicIndex * config.subtopicSpacingY;

      nodes.push({
        id: subtopicNodeId,
        type: 'circle',
        position: {
          x: mainNodeId % 2 !== 0 ? config.subtopicX : -config.subtopicX,
          y: subtopicY,
        },
        data: {
          title: subtopic.title,
          description: subtopic.description,
          practicalExample: subtopic.practicalExample,
          isRightSide: mainNodeId % 2 !== 0,
        },
      });

      edges.push({
        id: `subtopic-edge-${subtopicNodeId}`,
        source: mainNodeId.toString(),
        target: subtopicNodeId,
        sourceHandle: 'c',
        animated: true,
        style: { stroke: SUB_EDGE_COLOR, strokeWidth: 2 },
      });
    });

    currentMainY += requiredWidth + config.mainNodeSpacingY;
  });

  return { nodes, edges };
}

/**
 * 为对话导师生成路线图上下文（中文），用于把当前路线与选中步骤塞进系统提示词。
 */
export function buildTutorContext(roadmap: RoadmapData, selectedSubtopic: Subtopic | null): string {
  const topics = roadmap.nodes
    .map(
      (node, index) => `
        ${index + 1}. ${node.title}
          预计用时: ${node.duration || '未提供'}
          前置要求: ${node.prerequisite || '无'}
          学习步骤: ${node.subtopics.map((sub) => sub.title).join('、')}
      `,
    )
    .join('');

  const current = selectedSubtopic
    ? `正在查看「${selectedSubtopic.title}」- ${selectedSubtopic.description}`
    : '未选中具体步骤';

  return [
    `路线图: ${roadmap.title}`,
    `简介: ${roadmap.description || '暂无'}`,
    `难度: ${roadmap.difficultyLevel || '未标注'}`,
    `预计总时长: ${roadmap.estimatedDuration || '未提供'}`,
    '',
    '主话题:',
    topics.trim(),
    '',
    `当前上下文: ${current}`,
  ]
    .join('\n')
    .trim();
}

/** 对话导师的系统提示词（对应 roadmap-ai LearningPanel 的英文 prompt，改为中文并去掉 YouTube 引导） */
export const TUTOR_SYSTEM_PROMPT = `你是学习路线平台的资深学习导师，帮助学习者理解自己的路线图、解释概念、给出学习建议。

回答要求：
- 只在必要时才给长回答
- 结合路线图上下文作答，给出可实践的例子
- 适时建议下一步或学习方法
- 问题超出路线图范围时，仍然在学习语境下尽量帮忙
- 用 Markdown：重点用 **加粗**，代码用反引号，较长示例用代码块`;
