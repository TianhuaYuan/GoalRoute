import { PENDING_BANNER_TEXT, REJECTED_BANNER_TEXT } from '../labels';
import type { DataSource } from '../store';

interface PendingProposalBannerProps {
  status: 'PENDING_REVIEW' | 'REJECTED';
  mode: DataSource;
}

/**
 * L0 待审横幅：顶边 1px 状态色 + 16px 标题 + 12px 说明。
 * 不使用 Alert 卡片外壳，也不抢焦点（role=status 由读屏播报）。
 */
export function PendingProposalBanner({ status, mode }: PendingProposalBannerProps) {
  const real = mode === 'api';
  if (status === 'PENDING_REVIEW') {
    return (
      <section
        className="proposal-banner proposal-banner--pending"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <p className="proposal-banner__title">{PENDING_BANNER_TEXT}</p>
        <p className="proposal-banner__note">
          {real
            ? '方案已持久化在服务端，但还没有进入正式目标详情、任务列表、进度或日历。'
            : '这些差异还没有进入目标详情、任务列表、进度或日历。'}
        </p>
      </section>
    );
  }
  return (
    <section
      className="proposal-banner proposal-banner--rejected"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <p className="proposal-banner__title">{REJECTED_BANNER_TEXT}</p>
      <p className="proposal-banner__note">
        {real
          ? '正式事实保持确认前的样子。放弃已写入服务端的方案状态。'
          : '演示事实保持确认前的样子。放弃只改变了这份待确认方案的本地状态。'}
      </p>
    </section>
  );
}
