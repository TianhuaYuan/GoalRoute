import { useState } from 'react';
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
  confirmDisabled: boolean;
  rejectDisabled: boolean;
  disabledReason?: string;
  onConfirm: () => void;
  onReject: () => void;
}

/**
 * L5 确认应用条：单行 56–64px，只留一个主操作 + 行内次级入口。
 * 数据源徽标、边界文案、正式回读与 BLOCK 说明都收进「边界说明」折叠区，
 * 放弃方案降为文字链；禁用原因直接替换行内标题（不额外占行）。
 * 禁用原因以 aria-describedby 关联到确认按钮。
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
  const [detailOpen, setDetailOpen] = useState(false);
  const reasonId = disabledReason ? 'proposal-confirm-reason' : undefined;
  const title = real ? API_CONFIRM_TITLE : MOCK_CONFIRM_TITLE;
  return (
    <section className="proposal-confirm" aria-label="确认应用方案">
      <div className="proposal-confirm__row">
        <div className="proposal-confirm__lead">
          <Badge
            variant="outline"
            className={real ? 'border-accent-strong/40 text-accent-strong' : 'text-muted-foreground'}
          >
            {real ? API_TAG_TEXT : MOCK_TAG_TEXT}
          </Badge>
          <span
            id={reasonId}
            className={`proposal-confirm__title${disabledReason ? ' is-reason' : ''}`}
            title={disabledReason ?? title}
          >
            {disabledReason ?? title}
          </span>
          <button
            type="button"
            className="proposal-confirm__link"
            aria-expanded={detailOpen}
            aria-controls="proposal-confirm-detail"
            onClick={() => setDetailOpen((open) => !open)}
          >
            {detailOpen ? '收起边界说明' : '边界说明'}
          </button>
          <button
            type="button"
            className="proposal-confirm__link proposal-confirm__link--reject"
            disabled={rejectDisabled}
            onClick={onReject}
          >
            放弃方案
          </button>
        </div>
        <ShimmerButton
          disabled={confirmDisabled}
          aria-disabled={confirmDisabled}
          aria-describedby={reasonId}
          onClick={onConfirm}
        >
          确认并应用
        </ShimmerButton>
      </div>
      {detailOpen ? (
        <div id="proposal-confirm-detail" className="proposal-confirm__detail">
          <p className="proposal-confirm__copy">
            {real ? API_CONFIRM_DESCRIPTION : MOCK_CONFIRM_DESCRIPTION}
          </p>
        </div>
      ) : null}
    </section>
  );
}
