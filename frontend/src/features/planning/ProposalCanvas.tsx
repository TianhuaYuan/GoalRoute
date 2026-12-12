import { X } from 'lucide-react';
import type { V2ProposalItem } from '../workspace/v2DemoData';

interface ProposalCanvasProps {
  proposal: V2ProposalItem;
  onClose: () => void;
  onRemoveDiff: (diffId: string) => void;
  onConfirm: () => void;
  onReject: () => void;
}

const OP_META: Record<'CREATE' | 'UPDATE' | 'KEEP', { label: string; dot: string }> = {
  CREATE: { label: '新增', dot: 'var(--v2-accent)' },
  UPDATE: { label: '调整', dot: 'var(--v2-warning)' },
  KEEP: { label: '保留', dot: 'var(--v2-success)' },
};

export function ProposalCanvas({
  proposal,
  onClose,
  onRemoveDiff,
  onConfirm,
  onReject,
}: ProposalCanvasProps) {
  const isPending = proposal.status === 'PENDING_REVIEW';
  const overloaded = proposal.weeklyPlannedMinutes > proposal.weeklyCapacityMinutes;

  return (
    <aside
      aria-label="方案审阅画布"
      className="flex h-full flex-col bg-[var(--v2-bg-surface)] text-[var(--v2-text-primary)]"
    >
      {/* Quiet Document Header */}
      <header className="flex items-start justify-between gap-4 border-b border-[var(--v2-border)] px-6 py-4">
        <div className="min-w-0">
          <p className="gr-v2-nums text-xs text-[var(--v2-text-muted)]">
            方案审阅 · rev {proposal.revision} · 基于 {proposal.sourceVersion}
          </p>
          <h2 className="mt-1 text-[16px] font-semibold tracking-tight">第 2 周排期调整</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭右侧画布"
          className="rounded-md p-1 text-[var(--v2-text-muted)] transition-colors hover:bg-[var(--v2-bg-subtle)] hover:text-[var(--v2-text-primary)]"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      {/* Single Continuous Paper Sheet (Zero Card-in-Card Nesting) */}
      <div className="gr-v2-scroll flex-1 overflow-y-auto px-6 py-5">
        {proposal.status === 'APPLIED' && (
          <div role="status" className="mb-5 border-l-2 border-[var(--v2-success)] pl-3.5 text-[13px]">
            <p className="font-medium text-[var(--v2-success)]">已应用并回读核对</p>
            <p className="mt-0.5 text-xs text-[var(--v2-text-secondary)]">
              目标版本推进至 <span className="gr-v2-nums">sv-8</span>，任务与今日列表已同步。
            </p>
          </div>
        )}
        {proposal.status === 'REJECTED' && (
          <div role="status" className="mb-5 border-l-2 border-[var(--v2-danger)] pl-3.5 text-[13px]">
            <p className="font-medium text-[var(--v2-danger)]">已拒绝该方案</p>
            <p className="mt-0.5 text-xs text-[var(--v2-text-secondary)]">原计划与执行记录未发生变化。</p>
          </div>
        )}

        {/* Plain editorial summary + single-line capacity figure */}
        <p className="text-[14px] leading-relaxed text-[var(--v2-text-primary)]">{proposal.summary}</p>
        <div className="gr-v2-nums mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--v2-text-secondary)]">
          <span>
            {proposal.weekLabel}：
            <strong
              className="font-medium"
              style={{ color: overloaded ? 'var(--v2-danger)' : 'var(--v2-text-primary)' }}
            >
              {proposal.weeklyPlannedMinutes} / {proposal.weeklyCapacityMinutes} 分钟
            </strong>
          </span>
          <span className="text-[var(--v2-text-muted)]">·</span>
          <span className="text-[var(--v2-text-muted)]">确认前不改动现有任务</span>
        </div>

        {/* Hairline-divided flat changelog */}
        <div className="mt-6 border-t border-[var(--v2-border)]">
          <div className="flex items-center justify-between py-3 text-xs text-[var(--v2-text-muted)]">
            <span>变更明细（{proposal.diffs.length}）</span>
            {isPending && <span>可移除不需要的新增项</span>}
          </div>

          <ul className="divide-y divide-[var(--v2-border)]">
            {proposal.diffs.map((item) => {
              const meta = OP_META[item.operation];
              return (
                <li key={item.id} className="group py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <span
                        className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: meta.dot }}
                      />
                      <div>
                        <p className="text-[13.5px] font-medium leading-snug text-[var(--v2-text-primary)]">
                          <span className="mr-2 text-xs font-normal" style={{ color: meta.dot }}>
                            {meta.label}
                          </span>
                          {item.title}
                        </p>
                        {item.beforeSummary && (
                          <p className="mt-1 text-xs text-[var(--v2-text-muted)] line-through">{item.beforeSummary}</p>
                        )}
                        <p className="mt-0.5 text-xs text-[var(--v2-text-secondary)]">{item.afterSummary}</p>
                        <p className="mt-1 text-xs text-[var(--v2-text-muted)]">{item.reason}</p>
                      </div>
                    </div>

                    {isPending && item.removable && (
                      <button
                        type="button"
                        onClick={() => onRemoveDiff(item.id)}
                        className="shrink-0 text-xs text-[var(--v2-text-muted)] opacity-70 transition-opacity hover:text-[var(--v2-danger)] hover:opacity-100"
                      >
                        移除
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      {/* Single Calm Primary CTA Footer */}
      {isPending && (
        <footer className="flex items-center justify-between gap-3 border-t border-[var(--v2-border)] px-6 py-3.5">
          <button
            type="button"
            onClick={onReject}
            className="rounded-lg px-3 py-2 text-[13px] text-[var(--v2-text-secondary)] transition-colors hover:bg-[var(--v2-bg-subtle)] hover:text-[var(--v2-text-primary)]"
          >
            拒绝
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="rounded-lg bg-[var(--v2-accent)] px-4 py-2 text-[13px] font-medium text-[var(--v2-accent-fg)] transition-colors hover:bg-[var(--v2-accent-hover)]"
          >
            确认应用
          </button>
        </footer>
      )}
    </aside>
  );
}
