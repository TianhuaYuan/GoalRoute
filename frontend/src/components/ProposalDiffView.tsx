import { Typography } from 'antd';
import type { ReactNode } from 'react';
import { ENTITY_LABEL, FIELD_LABEL, OPERATION_LABEL, TASK_STATUS_LABEL } from '../labels';
import type { ProposalDiff, Snapshot, TaskStatus } from '../types';
import { isTaskDraft } from '../mock/engine';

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
      `优先级 ${snapshot.priority}（演示）`,
      `${snapshot.plannedMinutes} 分钟`,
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
      <Typography.Text type="secondary" className="diff-row__id">
        {id}
      </Typography.Text>
    </span>
  );
}

function opTone(operation: ProposalDiff['operation']): string {
  return operation.toLowerCase();
}

interface ProposalDiffViewProps {
  diffs: ProposalDiff[];
  /** 只用于把 targetId / localRef 显示成人能读的名称，不改变差异内容。 */
  labelFor?: (diff: ProposalDiff) => string | undefined;
  mode?: 'mock' | 'api';
}

/**
 * 差异对照阅读：左侧「已有计划」，右侧「AI 建议」。
 * 细线只负责把同一处差异的两侧连起来；删除在左侧加删除线并灰化，新增在左侧写「原本没有」。
 */
export function ProposalDiffView({ diffs, labelFor, mode = 'mock' }: ProposalDiffViewProps) {
  const real = mode === 'api';
  return (
    <div className="planning-diff">
      <h2 className="planning-section__title">{real ? '服务端差异' : '演示用服务端差异'}</h2>
      <p className="planning-section__note">
        左边是已有计划，右边是 AI 建议；细线只连接同一处差异。这里只渲染已经重算过的差异，表单里还没重算的命令不会出现在这里。
      </p>
      {diffs.length === 0 ? (
        <p className="planning-diff__empty">还没有可展示的差异。</p>
      ) : (
        <div className="diff-list">
          {diffs.map((diff) => {
            const tone = opTone(diff.operation);
            const hasFields = diff.fieldChanges.length > 0;
            return (
              <article
                key={`${diff.operation}-${diff.entityType}-${diff.targetId ?? diff.localRef}`}
                className={`diff-row diff-row--${tone}`}
                aria-label={`${OPERATION_LABEL[diff.operation]}${ENTITY_LABEL[diff.entityType]} ${identityOf(diff)}`}
              >
                <header className="diff-row__head">
                  <span className={`diff-op diff-op--${tone}`}>{OPERATION_LABEL[diff.operation]}</span>
                  <span className="diff-row__entity">{ENTITY_LABEL[diff.entityType]}</span>
                  <span className="diff-row__identity">{readableIdentity(diff, labelFor)}</span>
                </header>
                <div className="diff-compare">
                  <section className="diff-column diff-column--before" aria-label="已有计划">
                    <p className="diff-column__label">已有计划</p>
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
                  <section className="diff-column diff-column--after" aria-label="AI 建议">
                    <p className="diff-column__label">AI 建议</p>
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
                  <span className="diff-row__reason-label">为什么改</span>
                  {diff.reason || '方案没有填写理由，确认前建议补充。'}
                </p>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
