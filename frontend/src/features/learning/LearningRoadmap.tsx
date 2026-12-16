// Copied from dhruvdankhara/roadmap-ai (README 声明 MIT，仓库无 LICENSE 文件)，src/App.tsx（左侧栏：标题 / 难度 / 统计 / 学习路径清单）与 src/LearningPanel.tsx（details 标签页），然后按 GoalRoute 适配。
/**
 * 学习路线图页面骨架：左侧路线概览 + 中间 DAG 画布 + 右侧选中步骤详情。
 * 适配点：去掉 Appwrite 读取与路由（数据由 props 传入）；去掉 Gemini 对话（导师上下文见 roadmapLayout.ts 的
 * buildTutorContext，由调用方接到现有助手）；窄屏不再显示「请用桌面端」而是纵向清单。
 */
import { useMemo, useState } from 'react';
import { BookOpen, Clock, Layers } from 'lucide-react';
import { RoadmapCanvas } from './RoadmapCanvas';
import { generateRoadmapElements } from './roadmapLayout';
import { difficultyLabel, difficultyTone, roadmapStats, type RoadmapData, type Subtopic } from './roadmapTypes';

interface LearningRoadmapProps {
  data: RoadmapData;
  dark: boolean;
  /** 对话导师回调；提供时详情面板显示「问导师」按钮 */
  onAskTutor?: (subtopic: Subtopic) => void;
}

const DIFFICULTY_STYLE: Record<ReturnType<typeof difficultyTone>, { bg: string; color: string }> = {
  beginner: { bg: 'var(--m3-success-container)', color: 'var(--m3-success)' },
  intermediate: { bg: 'var(--m3-warning-container)', color: 'var(--m3-warning)' },
  advanced: { bg: 'var(--m3-danger-container)', color: 'var(--m3-danger)' },
};

export function LearningRoadmap({ data, dark, onAskTutor }: LearningRoadmapProps) {
  const [selected, setSelected] = useState<Subtopic | null>(null);
  const { nodes, edges } = useMemo(() => generateRoadmapElements(data), [data]);
  const stats = useMemo(() => roadmapStats(data), [data]);
  const tone = difficultyTone(data.difficultyLevel);
  const toneStyle = DIFFICULTY_STYLE[tone];

  return (
    <div className="flex h-full min-h-[640px] flex-col overflow-hidden lg:flex-row">
      {/* 左侧：路线概览 */}
      <aside className="gr-v2-scroll w-full shrink-0 overflow-y-auto border-b px-4 py-4 lg:w-1/4 lg:min-w-[280px] lg:max-w-[360px] lg:border-b-0 lg:border-r" style={{ borderColor: 'var(--m3-hairline)' }}>
        <h1 className="mb-2 text-2xl font-bold leading-tight text-[var(--m3-on-surface)]">{data.title}</h1>
        {data.description && <p className="mb-4 text-sm leading-relaxed text-[var(--m3-on-surface-variant)]">{data.description}</p>}
        {data.difficultyLevel && (
          <div className="mb-4">
            <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold" style={{ backgroundColor: toneStyle.bg, color: toneStyle.color }}>
              {difficultyLabel(data.difficultyLevel)}
            </span>
          </div>
        )}
        <div className="space-y-3 text-sm text-[var(--m3-on-surface-variant)]">
          <div className="flex items-center gap-2">
            <Layers className="h-3.5 w-3.5" style={{ color: 'var(--m3-primary)' }} />
            <span>{stats.mainTopics} 个主话题</span>
          </div>
          <div className="flex items-center gap-2">
            <BookOpen className="h-3.5 w-3.5" style={{ color: 'var(--m3-success)' }} />
            <span>{stats.steps} 个学习步骤</span>
          </div>
          {data.estimatedDuration && (
            <div className="flex items-center gap-2">
              <Clock className="h-3.5 w-3.5" style={{ color: 'var(--m3-warning)' }} />
              <span>{data.estimatedDuration}</span>
            </div>
          )}
        </div>

        <h3 className="mb-3 mt-6 text-sm font-semibold uppercase tracking-wide text-[var(--m3-on-surface)]">学习路径</h3>
        <div className="space-y-3">
          {data.nodes.map((node, index) => (
            <div key={node.id || index} className="rounded-xl border px-4 py-3 transition-all" style={{ borderColor: 'var(--m3-hairline)' }}>
              <div className="mb-2 flex items-start justify-between gap-2">
                <div className="text-sm font-semibold leading-tight text-[var(--m3-on-surface)]">
                  {index + 1}. {node.title}
                </div>
                {node.duration && (
                  <span className="gr-v2-nums shrink-0 rounded-full px-2 py-1 text-xs font-medium" style={{ backgroundColor: 'var(--m3-primary-container)', color: 'var(--m3-on-primary-container)' }}>
                    {node.duration}
                  </span>
                )}
              </div>
              <div className="mb-2 text-xs text-[var(--m3-on-surface-muted)]">{node.subtopics.length} 个学习步骤</div>
              {node.prerequisite && <div className="rounded px-2 py-1 text-xs font-medium" style={{ backgroundColor: 'var(--m3-warning-container)', color: 'var(--m3-warning)' }}>前置要求：{node.prerequisite}</div>}
            </div>
          ))}
        </div>
      </aside>

      {/* 中间：DAG 画布 */}
      <section className="relative min-h-[480px] flex-1" style={{ borderLeft: '1px solid var(--m3-hairline)', borderRight: '1px solid var(--m3-hairline)' }}>
        <RoadmapCanvas nodes={nodes} edges={edges} dark={dark} onSubtopicClick={setSelected} />
      </section>

      {/* 右侧：选中步骤详情 */}
      <aside className="gr-v2-scroll w-full shrink-0 overflow-y-auto px-4 py-4 lg:w-1/3 lg:min-w-[300px] lg:max-w-[420px]">
        {selected ? (
          <article className="gr-v2-card rounded-2xl p-4" aria-label={`学习步骤「${selected.title}」详情`}>
            <span className="rounded-full px-2.5 py-0.5 text-xs font-semibold" style={{ backgroundColor: 'var(--m3-primary-container)', color: 'var(--m3-on-primary-container)' }}>
              学习步骤
            </span>
            <h2 className="mt-3 text-lg font-bold text-[var(--m3-on-surface)]">{selected.title}</h2>
            <h3 className="mt-3 text-xs font-semibold uppercase tracking-wide text-[var(--m3-on-surface-muted)]">说明</h3>
            <p className="mt-1 text-sm leading-relaxed text-[var(--m3-on-surface-variant)]">{selected.description}</p>
            {selected.practicalExample && (
              <>
                <h3 className="mt-3 text-xs font-semibold uppercase tracking-wide text-[var(--m3-on-surface-muted)]">实践示例</h3>
                <p className="mt-1 text-sm leading-relaxed text-[var(--m3-on-surface-variant)]">{selected.practicalExample}</p>
              </>
            )}
            {onAskTutor && (
              <button
                type="button"
                onClick={() => onAskTutor(selected)}
                className="mt-4 inline-flex items-center justify-center rounded-xl px-4 py-2 text-[13px] font-semibold text-white transition-opacity hover:opacity-90"
                style={{ background: 'var(--m3-primary)' }}
              >
                问导师
              </button>
            )}
          </article>
        ) : (
          <div className="gr-v2-card rounded-2xl p-6 text-center">
            <p className="text-sm text-[var(--m3-on-surface-variant)]">点击画布中的学习步骤圆节点，查看说明与实践示例。</p>
          </div>
        )}
      </aside>
    </div>
  );
}
