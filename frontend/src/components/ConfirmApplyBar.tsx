import { useId } from 'react';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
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
  goalTitle: string;
  revision: number;
  changeCount: number;
  confirmDisabled: boolean;
  rejectDisabled: boolean;
  disabledReason?: string;
  onConfirm: () => void;
  onReject: () => void;
}

export function ConfirmApplyBar({
  mode,
  goalTitle,
  revision,
  changeCount,
  confirmDisabled,
  rejectDisabled,
  disabledReason,
  onConfirm,
  onReject,
}: ConfirmApplyBarProps) {
  const real = mode === 'api';
  const contextId = useId();
  const reasonId = useId();

  return (
    <section className="review-decision review-surface" aria-label="确认应用方案">
      <div>
        <Badge variant="outline">{real ? API_TAG_TEXT : MOCK_TAG_TEXT}</Badge>
        <h2>应用这份方案？</h2>
        <div id={contextId}>
          <p>将第 {revision} 版的 {changeCount} 项变更应用到「{goalTitle}」。</p>
          <p className="review-meta">{real ? API_CONFIRM_TITLE : MOCK_CONFIRM_TITLE}。{real ? API_CONFIRM_DESCRIPTION : MOCK_CONFIRM_DESCRIPTION}</p>
        </div>
        {disabledReason && <p className="review-blocked" id={reasonId}>{disabledReason}</p>}
      </div>
      <div className="review-actions">
        <Button variant="ghost" disabled={rejectDisabled} onClick={onReject}>放弃方案</Button>
        <ShimmerButton
          disabled={confirmDisabled}
          aria-disabled={confirmDisabled}
          aria-describedby={disabledReason ? `${contextId} ${reasonId}` : contextId}
          onClick={onConfirm}
        >
          确认应用
        </ShimmerButton>
      </div>
    </section>
  );
}
