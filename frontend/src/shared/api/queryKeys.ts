/**
 * Centralized Query Key Factory for GoalRoute v2.
 * Guarantees deterministic cross-view invalidation after Confirm Apply, task edits, and log writes.
 */
export const queryKeys = {
  session: ['auth', 'me'] as const,
  workspaceToday: ['workspace', 'today'] as const,
  observations: ['assistant', 'observations'] as const,
  preferences: ['assistant', 'preferences'] as const,
  modelSettings: ['settings', 'model'] as const,

  goals: ['goals'] as const,
  goalDetail: (goalId: string) => ['goals', goalId, 'detail'] as const,
  goalStats: (goalId: string) => ['goals', goalId, 'stats'] as const,
  goalCalendar: (goalId: string, timezone?: string) =>
    ['goals', goalId, 'calendar', timezone ?? 'default'] as const,
  goalProposals: (goalId: string) => ['goals', goalId, 'proposals'] as const,
  goalAudits: (goalId: string) => ['goals', goalId, 'audits'] as const,

  taskLogs: (taskId: string) => ['tasks', taskId, 'execution-logs'] as const,

  agentSessions: (goalId?: string | null) => ['agent-sessions', goalId ?? 'all'] as const,
  agentSessionDetail: (sessionId: string) => ['agent-sessions', 'detail', sessionId] as const,
};
