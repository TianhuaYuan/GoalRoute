import { newIdempotencyKey } from './api/client';

const PREFIX = 'goalroute.confirmation-key.';
const memory = new Map<string, string>();

export function readConfirmationKey(proposalId: string, revision: number): string | null {
  const name = `${PREFIX}${proposalId}.${revision}`;
  try {
    const stored = sessionStorage.getItem(name);
    if (stored) return stored;
  } catch { /* Fall back to this page's memory. */ }
  return memory.get(name) ?? null;
}

export function confirmationKey(proposalId: string, revision: number): string {
  const name = `${PREFIX}${proposalId}.${revision}`;
  const existing = readConfirmationKey(proposalId, revision);
  if (existing) return existing;
  const key = newIdempotencyKey();
  memory.set(name, key);
  try { sessionStorage.setItem(name, key); } catch { /* Keep the in-memory key. */ }
  return key;
}

export function clearConfirmationKey(proposalId: string, revision: number): void {
  const name = `${PREFIX}${proposalId}.${revision}`;
  memory.delete(name);
  try { sessionStorage.removeItem(name); } catch { /* Storage may be unavailable. */ }
}

export function clearConfirmationKeys(): void {
  memory.clear();
  try {
    const keys = Array.from({ length: sessionStorage.length }, (_, index) => sessionStorage.key(index));
    keys.forEach(key => { if (key?.startsWith(PREFIX)) sessionStorage.removeItem(key); });
  } catch { /* Storage may be unavailable. */ }
}
