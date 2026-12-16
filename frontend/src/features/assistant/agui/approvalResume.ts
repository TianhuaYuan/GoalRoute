// Copied from pydantic/pydantic-ai issue #3274「Human in the Loop Approval for Multi Agent Systems」
// （维护者 DouweM 的示例：`DeferredToolResults(approvals={tool_call_id: True})`），并与
// pydantic-ai v2.77.0 的 `pydantic_ai/_deferred.py`（DeferredToolRequests / DeferredToolResults /
// ToolApproved / ToolDenied）和 `pydantic_ai/ui/ag_ui/_interrupt.py`（`_ResumePayload`、
// `resume_entry_to_approval`）对齐，然后按 GoalRoute 适配。
//
// 这个文件只做一件事：把用户在审批卡上点的「允许 / 拒绝」变成 AG-UI `RunAgentInput.resume`
// 条目，供 `useAgentSocket().runAgent({ resume })` 使用。
//
// 线上约定（来自 pydantic-ai 2.77.0 的 AG-UI 适配层）：
// - 允许：`{ interruptId, status: "resolved", payload: { approved: true, editedArgs? } }`
// - 拒绝：`{ interruptId, status: "resolved", payload: { approved: false, reason? } }`
//   拒绝不要用 `status: "cancelled"`——服务端会把它当成「用户取消」并写入固定文案
//   "Cancelled by user."，用户填的理由会丢。
// - `approved` 必须是布尔值（StrictBool）：`1` / `"true"` 会被服务端判为无效载荷并走 RunError。
// - `editedArgs` 只在允许时有意义，会变成 `ToolApproved.override_args`；拒绝时这里会丢弃它。
//
// #3274 里 IgnazioDS 提到的不变量也落在这里：一次审批只对它当初对应的那次工具调用有效。
// `filterStaleDecisions` 会丢掉 `toolCallId` 与当前中断不匹配的决定，避免把旧审批套到新调用上。
import type { Interrupt, RunAgentInput } from '@ag-ui/core';

export type ResumeEntry = NonNullable<RunAgentInput['resume']>[number];

/** 审批卡上一次点击。 */
export interface ApprovalDecision {
  /** 对应 `Interrupt.id`。 */
  interruptId: string;
  approved: boolean;
  /** 对应 `Interrupt.toolCallId`；给出时会用于过期校验。 */
  toolCallId?: string;
  /** 允许并修改参数时的新参数（AG-UI 推荐的 approve-with-edits 形态）。 */
  editedArgs?: Record<string, unknown>;
  /** 拒绝理由，会作为 `ToolDenied.message` 回给模型。 */
  reason?: string;
}

/** 与 pydantic-ai `DeferredToolResults` 同形的对象，可放进 `forwardedProps` 交给后端。 */
export interface DeferredToolResultsShape {
  approvals: Record<string, true | { kind: 'tool-denied'; message: string }>;
  calls: Record<string, unknown>;
}

/** 一次点击 → 一条 resume 条目。 */
export function toResumeEntry(decision: ApprovalDecision): ResumeEntry {
  if (decision.approved) {
    const payload: { approved: true; editedArgs?: Record<string, unknown> } = { approved: true };
    if (decision.editedArgs) payload.editedArgs = decision.editedArgs;
    return { interruptId: decision.interruptId, status: 'resolved', payload };
  }
  const payload: { approved: false; reason?: string } = { approved: false };
  const reason = decision.reason?.trim();
  if (reason) payload.reason = reason;
  return { interruptId: decision.interruptId, status: 'resolved', payload };
}

export function toResumeEntries(decisions: ApprovalDecision[]): ResumeEntry[] {
  return decisions.map(toResumeEntry);
}

/** 对一批中断统一「允许」或「拒绝」，每条中断一个决定。 */
export function decideInterrupts(interrupts: Interrupt[], approved: boolean, reason?: string): ApprovalDecision[] {
  return interrupts.map((interrupt) => ({
    interruptId: interrupt.id,
    approved,
    toolCallId: interrupt.toolCallId,
    ...(reason ? { reason } : {}),
  }));
}

/** 丢掉与当前中断对不上的决定：中断已不存在，或工具调用 ID 已变化。 */
export function filterStaleDecisions(decisions: ApprovalDecision[], interrupts: Interrupt[]): ApprovalDecision[] {
  const current = new Map(interrupts.map((interrupt) => [interrupt.id, interrupt.toolCallId]));
  return decisions.filter((decision) => {
    const toolCallId = current.get(decision.interruptId);
    if (toolCallId === undefined) return false;
    return decision.toolCallId === undefined || toolCallId === decision.toolCallId;
  });
}

/** 决定 → pydantic-ai `DeferredToolResults`（供不经过 AG-UI resume 的路径使用）。 */
export function toDeferredToolResults(decisions: ApprovalDecision[]): DeferredToolResultsShape {
  const approvals: DeferredToolResultsShape['approvals'] = {};
  for (const decision of decisions) {
    if (!decision.toolCallId) continue;
    approvals[decision.toolCallId] = decision.approved
      ? true
      : { kind: 'tool-denied', message: decision.reason?.trim() || 'The tool call was denied.' };
  }
  return { approvals, calls: {} };
}

/** `runAgent` 的入参：`resume` 条目加上调用方给的其余字段。 */
export function approvalRunInput(
  decisions: ApprovalDecision[],
  overrides: Partial<RunAgentInput> = {},
): Partial<RunAgentInput> {
  const resume = toResumeEntries(decisions);
  const input: Partial<RunAgentInput> = { ...overrides };
  if (resume.length) input.resume = resume;
  return input;
}
