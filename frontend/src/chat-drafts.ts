const PREFIX = 'goalroute.chat.draft.';

export function readChatDraft(sessionId: string): string {
  try { return sessionStorage.getItem(PREFIX + sessionId) ?? ''; }
  catch { return ''; }
}

export function writeChatDraft(sessionId: string, value: string): void {
  try {
    if (value) sessionStorage.setItem(PREFIX + sessionId, value);
    else sessionStorage.removeItem(PREFIX + sessionId);
  } catch { /* Continue with in-memory drafts if storage is unavailable. */ }
}

export function clearChatDrafts(): void {
  try {
    const keys = Array.from({ length: sessionStorage.length }, (_, index) => sessionStorage.key(index));
    keys.forEach(key => { if (key?.startsWith(PREFIX)) sessionStorage.removeItem(key); });
  } catch { /* Storage may be unavailable. */ }
}
