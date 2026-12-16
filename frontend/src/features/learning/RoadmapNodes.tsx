// Copied from dhruvdankhara/roadmap-ai (README 声明 MIT，仓库无 LICENSE 文件)，src/nodes/{InputNode,MainNode,CircleNode,AnnotationNode}.tsx，然后按 GoalRoute 适配。
/**
 * 学习路线 DAG 的四种节点：起点（start）、主话题（main）、学习步骤圆节点（circle）、标题注释（annotation）。
 * 适配点：react-icons → lucide-react；写死色值 → 主题 token；文案中文化；节点类型收紧为 `NodeProps<Node<T>>`。
 */
import type { CSSProperties } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { CirclePlay, Clock, GripVertical } from 'lucide-react';
import type { Subtopic } from './roadmapTypes';

/* ---------------- 起点 ---------------- */

export type StartNodeData = {
  label: string;
}

export function RoadmapStartNode({ data }: NodeProps<Node<StartNodeData>>) {
  return (
    <div className="relative">
      <div
        className="gr-v2-card min-w-[200px] max-w-[300px] rounded-2xl px-6 py-4"
        style={{ borderColor: 'var(--m3-success)' }}
      >
        <div className="mb-2 flex items-center gap-2">
          <div
            className="flex h-8 w-8 items-center justify-center rounded-lg"
            style={{ backgroundColor: 'var(--m3-success-container)', color: 'var(--m3-success)' }}
          >
            <CirclePlay className="h-4 w-4" />
          </div>
          <span className="text-xs font-semibold uppercase tracking-wide text-[var(--m3-on-surface-muted)]">从这里开始</span>
        </div>
        <div className="text-lg font-bold text-[var(--m3-on-surface)]">{data.label}</div>
        <div className="text-sm text-[var(--m3-on-surface-variant)]">你的学习旅程从这里出发</div>
      </div>
      <Handle
        type="source"
        position={Position.Bottom}
        id="1"
        className="!h-4 !w-4 !border-2 !border-[var(--m3-card)] !bg-[var(--m3-success)]"
      />
    </div>
  );
}

/* ---------------- 主话题 ---------------- */

export type MainNodeData = {
  label: string;
  duration?: string;
  prerequisite?: string;
  isRight: boolean;
}

export function RoadmapMainNode({ data }: NodeProps<Node<MainNodeData>>) {
  return (
    <div className="relative">
      <div
        className="gr-v2-card min-w-[180px] max-w-[280px] rounded-2xl px-5 py-3"
        style={{ borderColor: 'var(--m3-primary)' }}
      >
        <div className="mb-2 flex items-center gap-2">
          <div
            className="flex h-6 w-6 items-center justify-center rounded"
            style={{ backgroundColor: 'var(--m3-primary-container)', color: 'var(--m3-primary)' }}
          >
            <GripVertical className="h-4 w-4" />
          </div>
          <span className="text-xs font-semibold uppercase tracking-wide text-[var(--m3-on-surface-muted)]">主话题</span>
        </div>
        <div className="mb-2 text-base font-bold text-[var(--m3-on-surface)]">{data.label}</div>
        <div className="space-y-2">
          {data.duration && (
            <div
              className="gr-v2-nums inline-flex items-center gap-1 rounded px-2 py-1 text-xs"
              style={{ backgroundColor: 'var(--m3-primary-container)', color: 'var(--m3-on-primary-container)' }}
            >
              <Clock className="h-3 w-3" />
              <span>{data.duration}</span>
            </div>
          )}
          {data.prerequisite && (
            <div className="text-xs text-[var(--m3-on-surface-muted)]">前置要求：{data.prerequisite}</div>
          )}
        </div>
      </div>
      <Handle type="target" position={Position.Top} id="a" className="!h-3 !w-3 !border-2 !border-[var(--m3-card)] !bg-[var(--m3-primary)]" />
      <Handle type="source" position={Position.Bottom} id="b" className="!h-3 !w-3 !border-2 !border-[var(--m3-card)] !bg-[var(--m3-primary)]" />
      <Handle
        type="source"
        position={data.isRight ? Position.Right : Position.Left}
        id="c"
        className="!h-3 !w-3 !border-2 !border-[var(--m3-card)] !bg-[var(--m3-primary)]"
      />
    </div>
  );
}

/* ---------------- 学习步骤圆节点 ---------------- */

export type CircleNodeData = {
  title: string;
  description: string;
  practicalExample: string;
  /** 圆节点位于主节点右侧时连接柄朝左（对应上游按 positionAbsoluteX 判断） */
  isRightSide?: boolean;
  onSubtopicClick?: (subtopic: Subtopic) => void;
}

export function RoadmapCircleNode({ data }: NodeProps<Node<CircleNodeData>>) {
  const handleClick = () => {
    // 只回传子话题字段，不把连接柄方向等布局信息带给调用方
    const { title, description, practicalExample } = data;
    data.onSubtopicClick?.({ title, description, practicalExample });
  };

  return (
    <div className="relative bg-transparent">
      <div
        role="button"
        tabIndex={0}
        onClick={handleClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleClick();
          }
        }}
        aria-label={`查看学习步骤「${data.title || '子话题'}」`}
        className="flex h-32 w-32 cursor-pointer flex-col items-center justify-center rounded-full border-2 p-3 text-center transition-all duration-200 hover:scale-105"
        style={{ backgroundColor: 'var(--m3-primary-container)', borderColor: 'var(--m3-primary)' }}
      >
        <div className="break-words text-sm font-semibold leading-tight text-[var(--m3-on-primary-container)]">
          {data.title || '子话题'}
        </div>
      </div>
      <Handle
        type="target"
        position={data.isRightSide ? Position.Left : Position.Right}
        className="!h-3 !w-3 !border-2 !border-[var(--m3-card)] !bg-[var(--m3-success)]"
      />
    </div>
  );
}

/* ---------------- 标题注释 ---------------- */

export type AnnotationNodeData = {
  level: number;
  label: string;
  arrowStyle?: CSSProperties;
}

export function RoadmapAnnotationNode({ data }: NodeProps<Node<AnnotationNodeData>>) {
  return (
    <div className="text-center">
      <div className="flex items-start justify-center gap-1">
        {data.level > 0 && <div className="text-[var(--m3-on-surface-muted)]">{data.level}.</div>}
        <div className="max-w-[360px] text-2xl font-bold text-[var(--m3-on-surface)]">{data.label}</div>
      </div>
      {data.arrowStyle && (
        <div className="select-none text-3xl text-[var(--m3-primary)]" style={data.arrowStyle} aria-hidden="true">
          ⤹
        </div>
      )}
    </div>
  );
}
