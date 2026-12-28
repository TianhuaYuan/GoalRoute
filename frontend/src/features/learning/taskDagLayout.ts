// Copied from llm-agent-x/llm-agent-x (MIT)，mission-control-ui/src/app/components/DAGView.tsx（父子虚线边 / 依赖实线边 / getLayoutedElements），然后按 GoalRoute 适配。
/**
 * 任务 DAG 的边构建与分层布局（纯函数）。
 * 适配点：上游用 dagre 计算坐标；GoalRoute 未安装 dagre，这里改为「最长路径分层 + 重心排序」的
 * 轻量布局，接口保持 `getLayoutedElements(nodes, edges, direction)` 不变。
 */
import { MarkerType, type Edge, type Node } from '@xyflow/react';
import type { TaskDagTask } from './taskDagTypes';

export type LayoutDirection = 'TB' | 'LR';

/** 与上游 dagre 配置对应：nodesep 50 / ranksep 100；节点按 CustomTaskNode 的 250px 宽估算 */
export const DAG_NODE_WIDTH = 250;
export const DAG_NODE_HEIGHT = 120;
export const DAG_NODE_SEP = 50;
export const DAG_RANK_SEP = 100;

export const PARENT_EDGE_COLOR = 'var(--gr-text-secondary)';
export const DEP_EDGE_COLOR = 'var(--gr-text-muted)';

/** 把任务列表转成边：父子上限用虚线，deps 用实线；两端任一不在列表内的边丢弃（与上游一致）。 */
export function buildTaskDagEdges(tasks: TaskDagTask[]): Edge[] {
  const edges: Edge[] = [];
  const taskIds = new Set(tasks.map((t) => t.id));
  tasks.forEach((task) => {
    if (task.parent && taskIds.has(task.parent)) {
      edges.push({
        id: `e-parent-${task.parent}-${task.id}`,
        source: task.parent,
        target: task.id,
        type: 'default',
        markerEnd: { type: MarkerType.ArrowClosed, color: PARENT_EDGE_COLOR },
        style: { stroke: PARENT_EDGE_COLOR, strokeWidth: 1, strokeDasharray: '5 5' },
      });
    }
    if (Array.isArray(task.deps)) {
      task.deps.forEach((depId) => {
        if (taskIds.has(depId)) {
          edges.push({
            id: `e-dep-${depId}-${task.id}`,
            source: depId,
            target: task.id,
            type: 'default',
            markerEnd: { type: MarkerType.ArrowClosed, color: DEP_EDGE_COLOR },
            style: { stroke: DEP_EDGE_COLOR, strokeWidth: 2 },
          });
        }
      });
    }
  });
  return edges;
}

/** 按依赖关系计算层级：rank = max(上游 rank + 1)。环依赖的回边忽略。 */
export function computeRanks(nodes: Node[], edges: Edge[]): Map<string, number> {
  const preds = new Map<string, string[]>();
  nodes.forEach((n) => preds.set(n.id, []));
  edges.forEach((e) => {
    if (e.source !== e.target && preds.has(e.target) && preds.has(e.source)) preds.get(e.target)!.push(e.source);
  });

  const ranks = new Map<string, number>();
  const visiting = new Set<string>();
  const visit = (id: string): number => {
    const cached = ranks.get(id);
    if (cached !== undefined) return cached;
    if (visiting.has(id)) return -1; // 回边：不参与分层（-1 + 1 = 0 不抬高下游层级）
    visiting.add(id);
    const rank = preds.get(id)!.reduce((max, p) => Math.max(max, visit(p) + 1), 0);
    visiting.delete(id);
    ranks.set(id, rank);
    return rank;
  };
  nodes.forEach((n) => visit(n.id));
  return ranks;
}

/** 同层内按上游节点的平均位置排序（重心法），减少连线交叉；无上游时按 id 稳定排序。 */
export function orderWithinRanks(nodes: Node[], edges: Edge[], ranks: Map<string, number>): string[][] {
  const maxRank = Math.max(0, ...ranks.values());
  const layers: string[][] = Array.from({ length: maxRank + 1 }, () => []);
  [...nodes].sort((a, b) => a.id.localeCompare(b.id)).forEach((n) => layers[ranks.get(n.id) ?? 0].push(n.id));

  const indexIn = new Map<string, number>();
  layers.forEach((layer) => layer.forEach((id, i) => indexIn.set(id, i)));
  const preds = new Map<string, string[]>();
  edges.forEach((e) => {
    if (!preds.has(e.target)) preds.set(e.target, []);
    preds.get(e.target)!.push(e.source);
  });

  for (let r = 1; r < layers.length; r++) {
    layers[r].sort((a, b) => {
      const avg = (id: string) => {
        const ps = (preds.get(id) ?? []).filter((p) => indexIn.has(p));
        return ps.length ? ps.reduce((s, p) => s + indexIn.get(p)!, 0) / ps.length : Number.POSITIVE_INFINITY;
      };
      return avg(a) - avg(b) || a.localeCompare(b);
    });
    layers[r].forEach((id, i) => indexIn.set(id, i));
  }
  return layers;
}

/**
 * 分层布局：返回带 position 的节点（左上角坐标）与原边。
 * 方向 TB：层级沿 y 轴向下；LR：层级沿 x 轴向右。
 */
export function getLayoutedElements<T extends Record<string, unknown>>(
  nodes: Node<T>[],
  edges: Edge[],
  direction: LayoutDirection = 'TB',
): { nodes: Node<T>[]; edges: Edge[] } {
  if (nodes.length === 0) return { nodes, edges };
  const ranks = computeRanks(nodes, edges);
  const layers = orderWithinRanks(nodes, edges, ranks);
  const position = new Map<string, { x: number; y: number }>();

  layers.forEach((layer, rankIndex) => {
    layer.forEach((id, i) => {
      const across = (i - (layer.length - 1) / 2) * (DAG_NODE_WIDTH + DAG_NODE_SEP);
      const along = rankIndex * (DAG_NODE_HEIGHT + DAG_RANK_SEP);
      position.set(id, direction === 'TB' ? { x: across, y: along } : { x: along, y: across });
    });
  });
  return {
    nodes: nodes.map((node) => ({ ...node, position: position.get(node.id) ?? node.position })),
    edges,
  };
}

/** 统计各状态任务数，用于面板摘要 */
export function summarizeTaskDag(tasks: TaskDagTask[]): Record<string, number> {
  const summary: Record<string, number> = {};
  tasks.forEach((t) => {
    summary[t.status] = (summary[t.status] ?? 0) + 1;
  });
  return summary;
}
