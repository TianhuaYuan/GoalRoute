// Copied from dhruvdankhara/roadmap-ai (README 声明 MIT，仓库无 LICENSE 文件)，src/App.tsx（左侧栏：标题 / 难度 / 统计 / 学习路径清单）与 src/LearningPanel.tsx（details 标签页），然后按 GoalRoute 适配。
/**
 * 学习路线图页面骨架：左侧路线概览 + 中间无遮挡 DAG 画布 + 右侧选中步骤详情。
 * 适配点：去掉 Appwrite 读取与路由（数据由 props 传入）；去掉 Gemini 对话（导师上下文见 roadmapLayout.ts 的
 * buildTutorContext，由调用方接到现有助手）；采用自适应 flex 高度避免在 780px 视口中裁切底部缩放栏。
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

const DIFFICULTY_STYLE: Record<ReturnType<typeof difficultyTone>, { dot: string; color: string }> = {
  beginner: { dot: 'var(--m3-success)', color: 'var(--m3-success)' },
  intermediate: { dot: 'var(--m3-warning)', color: 'var(--m3-warning)' },
  advanced: { dot: 'var(--m3-danger)', color: 'var(--m3-danger)' },
};

export function LearningRoadmap({ data, dark, onAskTutor }: LearningRoadmapProps) {
  const [selected, setSelected] = useState<Subtopic | null>(null);
  const { nodes, edges } = useMemo(() => generateRoadmapElements(data), [data]);
  const stats = useMemo(() => roadmapStats(data), [data]);
  const tone = difficultyTone(data.difficultyLevel);
  const toneStyle = DIFFICULTY_STYLE[tone];

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
      {/* 左侧：路线概览 */}
      <aside
        className="gr-v2-scroll w-full shrink-0 overflow-y-auto border-b px-4 py-4 lg:w-[252px] lg:border-b-0 lg:border-r"
        style={{ borderColor: 'var(--gr-border, var(--m3-hairline))' }}
      >
        <h1 className="mb-1.5 text-[18px] font-semibold leading-snug tracking-[-0.02em] text-[var(--m3-on-surface)]">
          {data.title}
        </h1>
        {data.description && (
          <p className="mb-3 text-[12.5px] leading-relaxed text-[var(--m3-on-surface-variant)]">
            {data.description}
          </p>
        )}
        {data.difficultyLevel && (
          <div className="mb-3">
            <span className="inline-flex items-center gap-1.5 rounded-[var(--gr-r-control,8px)] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-2.5 py-0.5 text-[11.5px] font-medium" style={{ color: toneStyle.color }}>
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: toneStyle.dot }} aria-hidden="true" />
              {difficultyLabel(data.difficultyLevel)}
            </span>
          </div>
        )}
        <div className="space-y-2 text-[12.5px] text-[var(--m3-on-surface-variant)]">
          <div className="flex items-center gap-2">
            <Layers className="h-3.5 w-3.5 shrink-0 text-[var(--gr-text-muted)]" />
            <span className="gr-v2-nums">{stats.mainTopics} 个主话题</span>
          </div>
          <div className="flex items-center gap-2">
            <BookOpen className="h-3.5 w-3.5 shrink-0 text-[var(--gr-text-muted)]" />
            <span className="gr-v2-nums">{stats.steps} 个学习步骤</span>
          </div>
          {data.estimatedDuration && (
            <div className="flex items-center gap-2">
              <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--gr-text-muted)]" />
              <span className="gr-v2-nums">{data.estimatedDuration}</span>
            </div>
          )}
        </div>

        <h3 className="mb-2.5 mt-5 text-[12px] font-medium text-[var(--gr-text-muted)]">学习路径</h3>
        <div className="space-y-2">
          {data.nodes.map((node, index) => (
            <div
              key={node.id || index}
              className="rounded-[var(--gr-r-card,12px)] border bg-[var(--bg-surface,var(--m3-card))] px-3.5 py-2.5"
              style={{ borderColor: 'var(--gr-border, var(--m3-hairline))' }}
            >
              <div className="mb-1 flex items-start justify-between gap-2">
                <div className="text-[13px] font-semibold leading-snug text-[var(--m3-on-surface)]">
                  {index + 1}. {node.title}
                </div>
                {node.duration && (
                  <span className="gr-v2-nums shrink-0 rounded-[var(--gr-r-control,8px)] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--gr-text-secondary)]">
                    {node.duration}
                  </span>
                )}
              </div>
              <div className="gr-v2-nums text-[11.5px] text-[var(--m3-on-surface-muted)]">
                {node.subtopics.length} 个学习步骤
              </div>
              {node.prerequisite && (
                <div className="mt-1.5 rounded-[6px] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-2 py-1 text-[11px] text-[var(--gr-text-secondary)]">
                  前置要求：{node.prerequisite}
                </div>
              )}
            </div>
          ))}
        </div>
      </aside>

      {/* 中间：无遮挡 DAG 画布 */}
      <section className="relative flex min-h-[360px] min-w-0 flex-1 flex-col overflow-hidden lg:min-h-0">
        <RoadmapCanvas nodes={nodes} edges={edges} dark={dark} onSubtopicClick={setSelected} />
      </section>

      {/* 右侧：选中步骤详情 */}
      <aside
        className="gr-v2-scroll w-full shrink-0 overflow-y-auto border-t px-4 py-4 lg:w-[280px] lg:border-l lg:border-t-0"
        style={{ borderColor: 'var(--gr-border, var(--m3-hairline))' }}
      >
        {selected ? (
          <article
            className="rounded-[var(--gr-r-card,12px)] border border-[var(--gr-border)] bg-[var(--bg-surface,var(--m3-card))] p-4"
            aria-label={`学习步骤「${selected.title}」详情`}
          >
            <span className="inline-flex rounded-[var(--gr-r-control,8px)] border border-[var(--gr-border)] bg-[var(--gr-surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--gr-text-secondary)]">
              学习步骤
            </span>
            <h2 className="mt-2.5 text-[16px] font-semibold leading-snug text-[var(--m3-on-surface)]">
              {selected.title}
            </h2>
            <h3 className="mt-3 text-[11.5px] font-medium text-[var(--m3-on-surface-muted)]">说明</h3>
            <p className="mt-1 text-[13px] leading-relaxed text-[var(--m3-on-surface-variant)]">
              {selected.description}
            </p>
            {selected.practicalExample && (
              <>
                <h3 className="mt-3 text-[11.5px] font-medium text-[var(--m3-on-surface-muted)]">
                  实践示例
                </h3>
                <p className="mt-1 text-[13px] leading-relaxed text-[var(--m3-on-surface-variant)]">
                  {selected.practicalExample}
                </p>
              </>
            )}
            {onAskTutor && (
              <button
                type="button"
                onClick={() => onAskTutor(selected)}
                className="mt-4 inline-flex h-8 items-center justify-center rounded-[var(--gr-r-control,8px)] px-3.5 text-[12.5px] font-medium transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: 'var(--gr-cta-bg, var(--gr-text))',
                  color: 'var(--gr-cta-fg, var(--gr-bg))',
                }}
              >
                问导师
              </button>
            )}
          </article>
        ) : (
          <div className="rounded-[var(--gr-r-card,12px)] border border-[var(--gr-border)] bg-[var(--bg-surface,var(--m3-card))] p-5 text-center">
            <p className="text-[13px] leading-relaxed text-[var(--m3-on-surface-variant)]">
              点击画布中的学习步骤圆节点，查看说明与实践示例。
            </p>
          </div>
        )}
      </aside>
    </div>
  );
}
