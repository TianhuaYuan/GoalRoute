import { Check, CheckCircle2, FileDiff, ShieldCheck, Trash2, X, XCircle } from 'lucide-react';
import type { V2ProposalItem } from '../workspace/v2DemoData';

interface ProposalCanvasProps {
  proposal: V2ProposalItem;
  onClose: () => void;
  onRemoveDiff: (diffId: string) => void;
  onConfirm: () => void;
  onReject: () => void;
}

const OP_STYLES: Record<'CREATE' | 'UPDATE' | 'KEEP', { label: string; color: string; bg: string }> = {
  CREATE: { label: '新增', color: 'var(--v2-accent)', bg: 'var(--v2-accent-soft)' },
  UPDATE: { label: '调整', color: 'var(--v2-warning)', bg: 'var(--v2-warning-soft)' },
  KEEP: { label: '保留已完成', color: 'var(--v2-success)', bg: 'var(--v2-success-soft)' },
};

export function ProposalCanvas({
  proposal,
  onClose,
  onRemoveDiff,
  onConfirm,
  onReject,
}: ProposalCanvasProps) {
  const isPending = proposal.status === 'PENDING_REVIEW';
  const loadRatio = Math.min(100, Math.round((proposal.weeklyPlannedMinutes / proposal.weeklyCapacityMinutes) * 100));
  const overloaded = proposal.weeklyPlannedMinutes > proposal.weeklyCapacityMinutes;

  return (
    <aside
      aria-label="方案差异审阅画布"
      className="flex h-full flex-col bg-[var(--v2-bg-surface)] text-[var(--v2-text-primary)]"
    >
      {/* Canvas Header */}
      <header className="flex items-start justify-between gap-3 border-b border-[var(--v2-border)] px-5 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-[var(--v2-text-secondary)]">
            <FileDiff className="h-3.5 w-3.5 text-[var(--v2-accent)]" />
            <span>方案审阅画布</span>
            <span>·</span>
            <span className="gr-v2-nums">rev {proposal.revision}</span>
            <span>·</span>
            <span className="gr-v2-nums">来源 {proposal.sourceVersion}</span>
          </div>
          <h2 className="mt-1 text-[15px] font-semibold leading-snug">第 2 周排期调整方案</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭右侧画布"
          className="rounded-lg p-1.5 text-[var(--v2-text-secondary)] transition-colors hover:bg-[var(--v2-bg-subtle)] hover:text-[var(--v2-text-primary)]"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      {/* Scrollable Body */}
      <div className="gr-v2-scroll flex-1 space-y-4 overflow-y-auto px-5 py-4">
        {/* Status Banner when terminal */}
        {proposal.status === 'APPLIED' && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-xl border border-[var(--v2-success)]/30 bg-[var(--v2-success-soft)] px-3.5 py-3 text-[13px]"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--v2-success)]" />
            <div>
              <p className="font-medium text-[var(--v2-success)]">已原子写入并回读核对</p>
              <p className="mt-0.5 text-xs text-[var(--v2-text-secondary)]">
                目标版本已推进至 <span className="gr-v2-nums font-medium">sv-8</span>，任务清单、今日焦点与周负载已同步刷新。
              </p>
            </div>
          </div>
        )}
        {proposal.status === 'REJECTED' && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-xl border border-[var(--v2-danger)]/30 bg-[var(--v2-danger-soft)] px-3.5 py-3 text-[13px]"
          >
            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--v2-danger)]" />
            <div>
              <p className="font-medium text-[var(--v2-danger)]">已拒绝该待审方案</p>
              <p className="mt-0.5 text-xs text-[var(--v2-text-secondary)]">
                原业务任务与执行记录未发生任何变更。你可以在左侧继续提出新要求。
              </p>
            </div>
          </div>
        )}

        {/* Summary & Provider provenance */}
        <div className="rounded-xl border border-[var(--v2-border)] bg-[var(--v2-bg-canvas)] p-3.5">
          <p className="text-[13px] leading-relaxed text-[var(--v2-text-primary)]">{proposal.summary}</p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-[var(--v2-text-secondary)]">
            <span className="inline-flex items-center gap-1 rounded-md bg-[var(--v2-bg-subtle)] px-2 py-0.5">
              <ShieldCheck className="h-3 w-3 text-[var(--v2-success)]" />
              {proposal.providerLabel}
            </span>
            <span>·</span>
            <span>确认前不改动业务表</span>
          </div>
        </div>

        {/* Weekly capacity check */}
        <div className="rounded-xl border border-[var(--v2-border)] p-3.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[var(--v2-text-secondary)]">{proposal.weekLabel} 容量校核</span>
            <span
              className="gr-v2-nums font-medium"
              style={{ color: overloaded ? 'var(--v2-danger)' : 'var(--v2-success)' }}
            >
              {proposal.weeklyPlannedMinutes} / {proposal.weeklyCapacityMinutes} 分钟
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--v2-bg-subtle)]">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${loadRatio}%`,
                backgroundColor: overloaded ? 'var(--v2-danger)' : 'var(--v2-accent)',
              }}
            />
          </div>
        </div>

        {/* Diff Items */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold tracking-wide text-[var(--v2-text-secondary)]">
              结构化变更明细（{proposal.diffs.length} 项）
            </h3>
            {isPending && <span className="text-[11px] text-[var(--v2-text-muted)]">可移除不需要的新增项</span>}
          </div>

          {proposal.diffs.map((item) => {
            const st = OP_STYLES[item.operation];
            return (
              <div
                key={item.id}
                className="rounded-xl border border-[var(--v2-border)] bg-[var(--v2-bg-surface)] p-3.5 transition-colors hover:border-[var(--v2-border-strong)]"
                style={{ boxShadow: 'var(--v2-shadow-card)' }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="rounded-md px-2 py-0.5 text-[11px] font-medium"
                      style={{ color: st.color, backgroundColor: st.bg }}
                    >
                      {st.label}
                    </span>
                    <span className="text-[13px] font-medium leading-snug text-[var(--v2-text-primary)]">
                      {item.title}
                    </span>
                  </div>
                  {isPending && item.removable && (
                    <button
                      type="button"
                      onClick={() => onRemoveDiff(item.id)}
                      title="移除该新增任务"
                      className="shrink-0 rounded-md p-1 text-[var(--v2-text-muted)] transition-colors hover:bg-[var(--v2-danger-soft)] hover:text-[var(--v2-danger)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {item.beforeSummary && (
                  <p className="mt-2 text-xs text-[var(--v2-text-muted)] line-through">{item.beforeSummary}</p>
                )}
                <p className="mt-1 text-xs font-medium text-[var(--v2-text-primary)]">{item.afterSummary}</p>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--v2-text-secondary)]">原因：{item.reason}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Sticky Confirm Footer */}
      {isPending && (
        <footer className="flex items-center justify-between gap-3 border-t border-[var(--v2-border)] bg-[var(--v2-bg-surface)] px-5 py-3.5">
          <button
            type="button"
            onClick={onReject}
            className="rounded-xl border border-[var(--v2-border-strong)] px-3.5 py-2 text-[13px] font-medium text-[var(--v2-text-secondary)] transition-colors hover:bg-[var(--v2-bg-subtle)] hover:text-[var(--v2-text-primary)]"
          >
            拒绝方案
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--v2-accent)] px-4 py-2 text-[13px] font-medium text-[var(--v2-accent-fg)] transition-colors hover:bg-[var(--v2-accent-hover)]"
          >
            <Check className="h-4 w-4" />
            确认并原子写入
          </button>
        </footer>
      )}
    </aside>
  );
}
