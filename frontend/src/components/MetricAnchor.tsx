import type { ReactNode } from 'react';
import { NumberTicker } from './ui/number-ticker';
import { Skeleton } from './ui/skeleton';

export interface MetricFact {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}

interface MetricMeter {
  percent: number;
  label: string;
  role?: 'img' | 'progressbar';
}

interface MetricAnchorProps {
  label: string;
  labelId?: string;
  value: ReactNode;
  valueTestId?: string;
  conclusion?: ReactNode;
  facts?: MetricFact[];
  meter?: MetricMeter;
  footnote?: ReactNode;
  loading?: boolean;
  /** danger 用于「逾期」这类需要单独一眼抓住的数字：砖红数字 + 左侧 2px 色条。 */
  tone?: 'default' | 'danger';
  ariaLabel?: string;
  className?: string;
  /** 锚点内的补充行（计数、空态等），放在进度条之后。 */
  children?: ReactNode;
}

/**
 * 统计锚点（docs/design/07-component-specifications.md §1）。
 * 一个页面只允许一个锚点：结论 → 指标名 → 34px 数字 → 辅助事实 → 进度条。
 * 层级靠留白与字号，不靠阴影或卡片嵌套（A12）。
 */
export function MetricAnchor({
  label,
  labelId,
  value,
  valueTestId,
  conclusion,
  facts,
  meter,
  footnote,
  loading = false,
  tone = 'default',
  ariaLabel,
  className,
  children,
}: MetricAnchorProps) {
  const classes = ['dash-anchor gr-anchor', tone === 'danger' ? 'gr-anchor--danger' : '', className]
    .filter(Boolean)
    .join(' ');

  return (
    <section
      className={classes}
      aria-labelledby={labelId}
      aria-label={labelId ? undefined : (ariaLabel ?? label)}
      aria-busy={loading || undefined}
    >
      {conclusion ? <p className="dash-conclusion">{conclusion}</p> : null}
      <p className="dash-anchor__label" id={labelId}>
        {label}
      </p>
      {loading ? (
        <Skeleton className="my-1 mb-3 h-10 w-[120px]" aria-hidden="true" />
      ) : (
        <p className="dash-anchor__value tabular-nums" data-testid={valueTestId}>
          {typeof value === 'number' ? <NumberTicker value={value} startValue={value} /> : value}
        </p>
      )}
      {facts && facts.length > 0 ? (
        <dl className="dash-facts">
          {facts.map((fact) => (
            <div className="dash-fact" key={fact.label}>
              <dt>{fact.label}</dt>
              <dd>
                {fact.value}
                {fact.hint ? <span className="dash-fact__hint">{fact.hint}</span> : null}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {meter ? (
        <div
          className="dash-meter"
          role={meter.role ?? 'img'}
          aria-label={meter.label}
          aria-valuenow={meter.role === 'progressbar' ? meter.percent : undefined}
          aria-valuemin={meter.role === 'progressbar' ? 0 : undefined}
          aria-valuemax={meter.role === 'progressbar' ? 100 : undefined}
        >
          <div className="dash-meter__fill" style={{ width: `${meter.percent}%` }} />
        </div>
      ) : null}
      {footnote ? <p className="gr-anchor__footnote">{footnote}</p> : null}
      {children}
    </section>
  );
}
