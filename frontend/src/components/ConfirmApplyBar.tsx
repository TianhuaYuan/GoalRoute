import { Button, Flex, Typography } from 'antd';

interface ConfirmApplyBarProps {
  confirmDisabled: boolean;
  rejectDisabled: boolean;
  disabledReason?: string;
  onConfirm: () => void;
  onReject: () => void;
}

export function ConfirmApplyBar({
  confirmDisabled,
  rejectDisabled,
  disabledReason,
  onConfirm,
  onReject,
}: ConfirmApplyBarProps) {
  return (
    <Flex vertical gap={8} style={{ marginTop: 16 }}>
      <Flex gap={8} wrap>
        <Button danger disabled={rejectDisabled} onClick={onReject}>
          拒绝方案
        </Button>
        <Button type="primary" disabled={confirmDisabled} onClick={onConfirm}>
          确认并应用（原型模拟）
        </Button>
      </Flex>
      <Typography.Text type="secondary">
        真实确认应用（Confirm Apply）仍为 BLOCK。此按钮只合并当前已展示的差异到浏览器里的演示事实，不会调用 POST
        /api/v1/proposals/&#123;proposalId&#125;/confirm，也不会产生 FormalReadback。
      </Typography.Text>
      {disabledReason ? <Typography.Text type="secondary">{disabledReason}</Typography.Text> : null}
    </Flex>
  );
}
