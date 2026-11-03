import { Alert, Button, Flex, Tag, Typography } from 'antd';
import {
  API_CONFIRM_DESCRIPTION,
  API_CONFIRM_TITLE,
  API_TAG_TEXT,
  MOCK_CONFIRM_DESCRIPTION,
  MOCK_CONFIRM_TITLE,
  MOCK_TAG_TEXT,
} from '../labels';
import type { DataSource } from '../store';

interface ConfirmApplyBarProps {
  mode: DataSource;
  confirmDisabled: boolean;
  rejectDisabled: boolean;
  disabledReason?: string;
  onConfirm: () => void;
  onReject: () => void;
}

export function ConfirmApplyBar({
  mode,
  confirmDisabled,
  rejectDisabled,
  disabledReason,
  onConfirm,
  onReject,
}: ConfirmApplyBarProps) {
  const real = mode === 'api';
  return (
    <Flex vertical gap={8} style={{ marginTop: 16 }}>
      <Flex gap={8} wrap align="center">
        <Tag color={real ? 'blue' : 'gold'} style={{ marginInlineEnd: 0 }}>
          {real ? API_TAG_TEXT : MOCK_TAG_TEXT}
        </Tag>
        <Button danger disabled={rejectDisabled} onClick={onReject}>
          拒绝方案
        </Button>
        <Button type="primary" disabled={confirmDisabled} onClick={onConfirm}>
          {real ? '确认并应用（真实接口）' : '确认并应用（原型模拟）'}
        </Button>
      </Flex>
      <Alert
        type={real ? 'info' : 'warning'}
        showIcon
        title={real ? API_CONFIRM_TITLE : MOCK_CONFIRM_TITLE}
        description={real ? API_CONFIRM_DESCRIPTION : MOCK_CONFIRM_DESCRIPTION}
      />
      {disabledReason ? <Typography.Text type="secondary">{disabledReason}</Typography.Text> : null}
    </Flex>
  );
}
