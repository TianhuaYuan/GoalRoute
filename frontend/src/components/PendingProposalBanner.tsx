import { Alert } from 'antd';
import { PENDING_BANNER_TEXT, REJECTED_BANNER_TEXT } from '../labels';
import type { DataSource } from '../store';

interface PendingProposalBannerProps {
  status: 'PENDING_REVIEW' | 'REJECTED';
  mode: DataSource;
}

export function PendingProposalBanner({ status, mode }: PendingProposalBannerProps) {
  const real = mode === 'api';
  if (status === 'PENDING_REVIEW') {
    return (
      <Alert
        type="warning"
        showIcon
        title={PENDING_BANNER_TEXT}
        description={
          real
            ? '方案已持久化在服务端，但还没有进入正式目标详情、任务列表、进度或日历。'
            : '这些差异还没有进入目标详情、任务列表、进度或日历。'
        }
      />
    );
  }
  return (
    <Alert
      type="info"
      showIcon
      title={REJECTED_BANNER_TEXT}
      description={
        real
          ? '正式事实保持确认前的样子。拒绝已写入服务端的方案状态。'
          : '演示事实保持确认前的样子。拒绝只改变了这份待审方案的本地状态。'
      }
    />
  );
}
