const PREFIX = 'goalroute.chat.location.';
export const GOAL_CHAT_LOCATION_CHANGED = 'goalroute:goal-chat-location-changed';

export function rememberGoalChat(goalId: string, sessionId: string | null): void {
  try {
    const key = PREFIX + goalId;
    const value = sessionId ?? '';
    if (sessionStorage.getItem(key) === value) return;
    sessionStorage.setItem(key, value);
    window.dispatchEvent(new Event(GOAL_CHAT_LOCATION_CHANGED));
  } catch { /* Storage is optional. */ }
}

export function goalChatPath(goalId: string): string {
  const base = `/goals/${encodeURIComponent(goalId)}/sessions`;
  try {
    const sessionId = sessionStorage.getItem(PREFIX + goalId);
    if (sessionId === '') return `${base}?new=1`;
    if (sessionId) return `${base}?session=${encodeURIComponent(sessionId)}`;
  } catch { /* Fall back to the default conversation. */ }
  return base;
}

export function clearGoalChatLocations(): void {
  try {
    const keys = Array.from({ length: sessionStorage.length }, (_, index) => sessionStorage.key(index));
    keys.forEach(key => { if (key?.startsWith(PREFIX)) sessionStorage.removeItem(key); });
  } catch { /* Storage is optional. */ }
}
