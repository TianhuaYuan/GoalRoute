import { Alert, Button, Flex, Tag, Typography } from 'antd';
import { MOCK_CONFIRM_DESCRIPTION, MOCK_CONFIRM_TITLE, MOCK_TAG_TEXT } from '../labels';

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
      <Flex gap={8} wrap align="center">
        <Tag color="gold" style={{ marginInlineEnd: 0 }}>
          {MOCK_TAG_TEXT}
        </Tag>
        <Button danger disabled={rejectDisabled} onClick={onReject}>
          拒绝方案
        </Button>
        <Button type="primary" disabled={confirmDisabled} onClick={onConfirm}>
          确认并应用（原型模拟）
        </Button>
      </Flex>
      <Alert type="warning" showIcon title={MOCK_CONFIRM_TITLE} description={MOCK_CONFIRM_DESCRIPTION} />
      {disabledReason ? <Typography.Text type="secondary">{disabledReason}</Typography.Text> : null}
    </Flex>
  );
}
