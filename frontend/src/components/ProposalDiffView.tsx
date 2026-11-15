import { useState, type ReactNode } from 'react';
import { ENTITY_LABEL, FIELD_LABEL, OPERATION_LABEL, TASK_STATUS_LABEL } from '../labels';
import type { EntityType, ProposalDiff, Snapshot, TaskStatus } from '../types';
import { isTaskDraft } from '../mock/engine';
import { formatMinutes } from '../utils/format';

function formatValue(path: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return '无';
  if (path === 'status' && typeof value === 'string' && value in TASK_STATUS_LABEL) {
    return TASK_STATUS_LABEL[value as TaskStatus];
  }
  return String(value);
}

function summarize(snapshot: Snapshot | null): string {
  if (!snapshot) return '无';
  if (isTaskDraft(snapshot)) {
    return [
      snapshot.title,
      TASK_STATUS_LABEL[snapshot.status],
      snapshot.dueDate ?? '无期限',
      `优先级 ${snapshot.priority}`,
      formatMinutes(snapshot.plannedMinutes),
    ].join(' · ');
  }
  return `${snapshot.title} · 顺序 ${snapshot.order}`;
}

function identityOf(diff: ProposalDiff): string {
  if (diff.targetId) return diff.targetId;
  if (diff.localRef) return diff.localRef;
  return '未命名';
}

function readableIdentity(
  diff: ProposalDiff,
  labelFor?: (diff: ProposalDiff) => string | undefined,
): ReactNode {
  const id = identityOf(diff);
  const label = labelFor?.(diff);
  if (!label || label === id) return id;
  return (
    <span>
      {label}
      <span className="diff-row__id">{id}</span>
    </span>
  );
}

function opTone(operation: ProposalDiff['operation']): string {
  return operation.toLowerCase();
}

function DiffRow({
  diff,
  labelFor,
}: {
  diff: ProposalDiff;
  labelFor?: (diff: ProposalDiff) => string | undefined;
}) {
  const tone = opTone(diff.operation);
  const hasFields = diff.fieldChanges.length > 0;
  return (
    <article
      className={`diff-row diff-row--${tone}`}
      aria-label={`${OPERATION_LABEL[diff.operation]}${ENTITY_LABEL[diff.entityType]} ${identityOf(diff)}`}
    >
      <header className="diff-row__head">
        <span className={`diff-op diff-op--${tone}`}>{OPERATION_LABEL[diff.operation]}</span>
        <span className="diff-row__entity">{ENTITY_LABEL[diff.entityType]}</span>
        <span className="diff-row__identity">{readableIdentity(diff, labelFor)}</span>
      </header>
      <div className="diff-compare">
        <section className="diff-column diff-column--before" aria-label="现在">
          <p className="diff-column__label">现在</p>
          {diff.operation === 'CREATE' ? (
            <p className="diff-column__absent">原本没有</p>
          ) : (
            <>
              <p
                className={`diff-column__summary${
                  diff.operation === 'DELETE' ? ' is-removed' : ''
                }`}
              >
                {summarize(diff.before)}
              </p>
              {hasFields ? (
                <ul className="diff-fields">
                  {diff.fieldChanges.map((change) => (
                    <li className="diff-field" key={`before-${change.path}`}>
                      <span className="diff-field__path">
                        {FIELD_LABEL[change.path] ?? change.path}
                      </span>
                      <span className="diff-field__value diff-field__value--before">
                        {formatValue(change.path, change.before)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          )}
        </section>
        <span className="diff-connector" aria-hidden="true" />
        <section className="diff-column diff-column--after" aria-label="建议">
          <p className="diff-column__label">建议</p>
          {diff.operation === 'DELETE' ? (
            <p className="diff-column__absent">不再保留</p>
          ) : (
            <>
              <p className="diff-column__summary">{summarize(diff.after)}</p>
              {hasFields ? (
                <ul className="diff-fields">
                  {diff.fieldChanges.map((change) => (
                    <li className="diff-field" key={`after-${change.path}`}>
                      <span className="diff-field__path">
                        {FIELD_LABEL[change.path] ?? change.path}
                      </span>
                      <span className="diff-field__value diff-field__value--after">
                        {formatValue(change.path, change.after)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          )}
        </section>
      </div>
      <p className="diff-row__reason">
        <span className="diff-row__reason-label">原因</span>
        {diff.reason || '方案没有填写理由，确认前建议补充。'}
      </p>
    </article>
  );
}

interface ProposalDiffViewProps {
  diffs: ProposalDiff[];
  /** 只用于把 targetId / localRef 显示成人能读的名称，不改变差异内容。 */
  labelFor?: (diff: ProposalDiff) => string | undefined;
  mode?: 'mock' | 'api';
}

/** 变更项按实体的区块顺序分组：先阶段（结构），再任务（内容）。 */
const ENTITY_ORDER: EntityType[] = ['STAGE', 'TASK'];

/**
 * 差异对照阅读：左侧「已有计划」，右侧「AI 建议」。
 * 变更项按阶段 / 任务分组，每组一行小标题和计数；保留项默认折叠成一行，
 * 展开后每条只占一行（保留项的左右两侧本来相同，不必再并排看两遍）。
 * 细线只负责把同一处差异的两侧连起来；删除在左侧加删除线并灰化，新增在左侧写「原本没有」。
 */
export function ProposalDiffView({ diffs, labelFor }: ProposalDiffViewProps) {
  const [keptOpen, setKeptOpen] = useState(false);
  const kept = diffs.filter((diff) => diff.operation === 'KEEP');
  const changed = diffs.filter((diff) => diff.operation !== 'KEEP');
  const groups = ENTITY_ORDER.map((entityType) => ({
    entityType,
    rows: changed.filter((diff) => diff.entityType === entityType),
  })).filter((group) => group.rows.length > 0);

  return (
    <div className="planning-diff">
      <h2 className="planning-section__title">改动</h2>
      <p className="planning-section__note">左：现在 · 右：建议</p>
      {changed.length === 0 ? (
        <p className="planning-diff__empty">没有改动</p>
      ) : (
        groups.map((group) => (
          <section className="diff-group" key={group.entityType} aria-label={`变更的${ENTITY_LABEL[group.entityType]}`}>
            <h3 className="diff-group__title">
              <span>{ENTITY_LABEL[group.entityType]}</span>
              <span className="diff-group__count">{`${group.rows.length} 项`}</span>
            </h3>
            <div className="diff-list">
              {group.rows.map((diff) => (
                <DiffRow
                  key={`${diff.operation}-${diff.entityType}-${diff.targetId ?? diff.localRef}`}
                  diff={diff}
                  labelFor={labelFor}
                />
              ))}
            </div>
          </section>
        ))
      )}
      {kept.length > 0 ? (
        <div className="diff-kept">
          <button
            type="button"
            className="diff-kept__toggle"
            aria-expanded={keptOpen}
            aria-controls="diff-kept-body"
            onClick={() => setKeptOpen((open) => !open)}
          >
            <span>{`另有 ${kept.length} 项未变更`}</span>
            <span className="diff-kept__action">{keptOpen ? '收起' : '展开'}</span>
          </button>
          {keptOpen ? (
            <ul className="diff-kept__list" id="diff-kept-body">
              {kept.map((diff) => (
                <li
                  className="diff-kept__item"
                  key={`${diff.operation}-${diff.entityType}-${diff.targetId ?? diff.localRef}`}
                >
                  <span className="diff-op diff-op--keep">{OPERATION_LABEL[diff.operation]}</span>
                  <span className="diff-row__entity">{ENTITY_LABEL[diff.entityType]}</span>
                  <span className="diff-kept__identity">
                    {labelFor?.(diff) ?? identityOf(diff)}
                  </span>
                  <span className="diff-kept__summary">{summarize(diff.after ?? diff.before)}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
