import { Table, Tag, Typography } from 'antd';
import type { TableColumnsType } from 'antd';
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

function readableIdentity(diff: ProposalDiff, labelFor?: (diff: ProposalDiff) => string | undefined): ReactNode {
  const id = identityOf(diff);
  const label = labelFor?.(diff);
  if (!label || label === id) return id;
  return (
    <span>
      {label}
      <br />
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        {id}
      </Typography.Text>
    </span>
  );
}

function makeColumns(labelFor?: (diff: ProposalDiff) => string | undefined): TableColumnsType<ProposalDiff> {
  return [
    {
      title: '操作',
      dataIndex: 'operation',
      width: 88,
      render: (operation: ProposalDiff['operation']) => <Tag>{OPERATION_LABEL[operation]}</Tag>,
    },
    {
      title: '类型',
      dataIndex: 'entityType',
      width: 88,
      render: (entityType: ProposalDiff['entityType']) => ENTITY_LABEL[entityType],
    },
    {
      title: '标识',
      key: 'identity',
      width: 200,
      render: (_, diff) => readableIdentity(diff, labelFor),
    },
    {
      title: '变更前',
      key: 'before',
      width: 240,
      render: (_, diff) => summarize(diff.before),
    },
    {
      title: '变更后',
      key: 'after',
      width: 240,
      render: (_, diff) => summarize(diff.after),
    },
    {
      title: '字段差异',
      key: 'fieldChanges',
      width: 240,
      render: (_, diff) =>
        diff.fieldChanges.length === 0
          ? '无'
          : diff.fieldChanges
              .map(
                (change) =>
                  `${FIELD_LABEL[change.path] ?? change.path}：${formatValue(change.path, change.before)} → ${formatValue(change.path, change.after)}`,
              )
              .join('；'),
    },
    {
      title: '原因',
      dataIndex: 'reason',
      width: 180,
      render: (reason: string | null) => reason || '无',
    },
  ];
}

interface ProposalDiffViewProps {
  diffs: ProposalDiff[];
  /** 只用于把 targetId / localRef 显示成人能读的名称，不改变差异内容。 */
  labelFor?: (diff: ProposalDiff) => string | undefined;
}

export function ProposalDiffView({ diffs, labelFor }: ProposalDiffViewProps) {
  return (
    <div>
      <Typography.Title level={4} style={{ marginTop: 0 }}>
        演示用服务端差异
      </Typography.Title>
      <Typography.Paragraph type="secondary">
        下表只渲染已经重算过的差异：operation、before、after、fieldChanges、reason。表单里还没重算的命令不会画在这里。
      </Typography.Paragraph>
      <Table<ProposalDiff>
        rowKey={(diff) => `${diff.operation}-${diff.entityType}-${diff.targetId ?? diff.localRef}`}
        columns={makeColumns(labelFor)}
        dataSource={diffs}
        pagination={false}
        scroll={{ x: 1160 }}
        locale={{ emptyText: '还没有可展示的差异' }}
      />
    </div>
  );
}
