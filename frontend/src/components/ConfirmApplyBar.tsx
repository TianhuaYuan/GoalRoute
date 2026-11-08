import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { ShimmerButton } from './ui/shimmer-button';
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

/**
 * L5 确认应用条：底部单行，说明在左、按钮在右，窄屏按钮换行且 primary 独占一行。
 * 不用 Alert 卡片外壳；禁用原因以 aria-describedby 关联到确认按钮。
 */
export function ConfirmApplyBar({
  mode,
  confirmDisabled,
  rejectDisabled,
  disabledReason,
  onConfirm,
  onReject,
}: ConfirmApplyBarProps) {
  const real = mode === 'api';
  const reasonId = disabledReason ? 'proposal-confirm-reason' : undefined;
  return (
    <section className="proposal-confirm" aria-label="确认应用方案">
      <div className="proposal-confirm__row">
        <div className="proposal-confirm__note">
          <Badge
            variant="outline"
            className={real ? 'border-accent-strong/40 text-accent-strong' : 'text-muted-foreground'}
          >
            {real ? API_TAG_TEXT : MOCK_TAG_TEXT}
          </Badge>
          <span className="proposal-confirm__copy">
            <strong>{real ? API_CONFIRM_TITLE : MOCK_CONFIRM_TITLE}</strong>
            {real ? API_CONFIRM_DESCRIPTION : MOCK_CONFIRM_DESCRIPTION}
          </span>
        </div>
        <div className="proposal-confirm__actions">
          <Button variant="destructive" disabled={rejectDisabled} onClick={onReject}>
            拒绝方案
          </Button>
          <ShimmerButton
            disabled={confirmDisabled}
            aria-disabled={confirmDisabled}
            aria-describedby={reasonId}
            onClick={onConfirm}
          >
            {real ? '确认并应用（真实接口）' : '确认并应用（原型模拟）'}
          </ShimmerButton>
        </div>
      </div>
      {disabledReason ? (
        <p id={reasonId} className="proposal-confirm__reason">
          {disabledReason}
        </p>
      ) : null}
    </section>
  );
}
