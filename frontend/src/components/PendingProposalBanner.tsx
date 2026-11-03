import { Alert } from 'antd';
import { PENDING_BANNER_TEXT, REJECTED_BANNER_TEXT } from '../labels';

interface PendingProposalBannerProps {
  status: 'PENDING_REVIEW' | 'REJECTED';
}

export function PendingProposalBanner({ status }: PendingProposalBannerProps) {
  if (status === 'PENDING_REVIEW') {
    return (
      <Alert
        type="warning"
        showIcon
        message={PENDING_BANNER_TEXT}
        description="这些差异还没有进入目标详情、任务列表、进度或日历。"
      />
    );
  }
  return (
    <Alert
      type="info"
      showIcon
      message={REJECTED_BANNER_TEXT}
      description="演示事实保持确认前的样子。拒绝只改变了这份待审方案的本地状态。"
    />
  );
}
