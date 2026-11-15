import type { DiffOperation, EntityType, ProposalMode, ProposalStatus, TaskStatus } from './types';

export const DEMO_USER_LABEL = '演示用户';

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  TODO: '待办',
  IN_PROGRESS: '进行中',
  BLOCKED: '受阻',
  COMPLETED: '已完成',
};

export const OPERATION_LABEL: Record<DiffOperation, string> = {
  CREATE: '新增',
  UPDATE: '修改',
  KEEP: '保留',
  DELETE: '删除',
};

export const ENTITY_LABEL: Record<EntityType, string> = {
  STAGE: '阶段',
  TASK: '任务',
};

export const MODE_LABEL: Record<ProposalMode, string> = {
  INITIAL: '初始规划',
  ADJUSTMENT: '调整',
};

/** 方案在历史列表中的状态文案（契约 §4：只有这三种公共状态）。 */
export const PROPOSAL_STATUS_LABEL: Record<ProposalStatus, string> = {
  PENDING_REVIEW: '待确认',
  APPLIED: '已应用',
  REJECTED: '已放弃',
};

/** R12 会话状态。 */
export const SESSION_STATUS_LABEL: Record<'ACTIVE' | 'CLOSED', string> = {
  ACTIVE: '进行中',
  CLOSED: '已关闭',
};

/** 会话消息角色。 */
export const MESSAGE_ROLE_LABEL: Record<'USER' | 'ASSISTANT' | 'TOOL' | 'SYSTEM', string> = {
  USER: '用户',
  ASSISTANT: '助手',
  TOOL: '工具',
  SYSTEM: '系统',
};

/** R5 轨迹单步结果。 */
export const TRACE_STATUS_LABEL: Record<'OK' | 'FALLBACK' | 'FAILED', string> = {
  OK: '成功',
  FALLBACK: '回退',
  FAILED: '失败',
};

export const FIELD_LABEL: Record<string, string> = {
  title: '标题',
  order: '顺序',
  stageRef: '所属阶段',
  parentTaskRef: '父任务',
  status: '状态',
  dueDate: '期限',
  priority: '优先级',
  plannedMinutes: '预计时长',
  completionCriteria: '完成标准',
};

/** 模拟确认成功时必须同时说清的四件事。 */
export const MOCK_CONFIRM_SUCCESS =
  '原型模拟成功。真实确认应用仍为 BLOCK。没有请求后端。这不是 FormalReadback。';

export const PENDING_BANNER_TEXT = '待确认方案，尚未生效';
export const REJECTED_BANNER_TEXT = '已放弃，尚未生效';

/** 数据源口径：全站只有这一种叫法。徽标放不下时用短句，正文用完整说法。 */
export const MOCK_MODE_SHORT = '演示模式';
export const MOCK_MODE_LABEL = '演示模式（Mock 数据源，不写后端）';

/** 确认条上的 Mock 标识与边界文案。只用于演示，不暗示已接通后端。 */
export const MOCK_TAG_TEXT = MOCK_MODE_SHORT;
export const MOCK_CONFIRM_TITLE = '只做演示，不产生正式写入';
export const MOCK_CONFIRM_DESCRIPTION =
  '此按钮只把当前已展示的差异合并到浏览器内存里的演示事实。真实确认应用（Confirm Apply）仍为 BLOCK；不会请求后端，也不会产生 FormalReadback。';

/** 真实接口模式的数据源标识与确认边界文案。 */
export const API_TAG_TEXT = '真实 API';
export const API_CONFIRM_TITLE = '会写入本机开发数据库';
export const API_CONFIRM_DESCRIPTION =
  'POST /api/v1/proposals/{proposalId}/confirm，带 Idempotency-Key。成功与否以服务端状态和 FormalReadback 为准；本机开发环境之外仍为 BLOCK。';

