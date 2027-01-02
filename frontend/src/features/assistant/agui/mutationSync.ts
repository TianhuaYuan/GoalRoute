/**
 * Cross-module mutation sync (`goalroute:data-mutated`) and CSRF-safe fetch helper
 * for `features/assistant/**`.
 */

export const DATA_MUTATED_EVENT = 'goalroute:data-mutated';
const CSRF_HEADER = 'X-XSRF-TOKEN';
const CSRF_COOKIE_NAMES = ['gr_csrf', 'XSRF-TOKEN'] as const;
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const API_BASE_URL = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1'
).replace(/\/$/, '');

export interface DataMutatedDetail {
  source?: string;
  action?: string;
}

/** Dispatches the global `goalroute:data-mutated` event so all workspace spaces refresh immediately. */
export function dispatchDataMutated(detail: DataMutatedDetail = { source: 'assistant' }): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(DATA_MUTATED_EVENT, { detail }));
}

function readCookieValue(name: string): string | null {
  if (typeof document === 'undefined' || !document.cookie) return null;
  const prefix = `${name}=`;
  for (const segment of document.cookie.split(';')) {
    const part = segment.trim();
    if (part.startsWith(prefix)) {
      const value = part.slice(prefix.length).trim();
      if (!value) return null;
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
  }
  return null;
}

/** Reads CSRF token from `document.cookie`, supporting both `gr_csrf` and `XSRF-TOKEN`. */
export function readAssistantCsrfToken(): string | null {
  for (const cookieName of CSRF_COOKIE_NAMES) {
    const token = readCookieValue(cookieName);
    if (token) return token;
  }
  return null;
}

async function ensureAssistantCsrfToken(): Promise<string | null> {
  const existing = readAssistantCsrfToken();
  if (existing) return existing;
  try {
    await fetch(`${API_BASE_URL}/auth/csrf`, {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
  } catch {
    return null;
  }
  return readAssistantCsrfToken();
}

/**
 * Assistant-scoped fetch wrapper that enforces `credentials: 'include'` on every request
 * and injects `X-XSRF-TOKEN` (from `gr_csrf` or `XSRF-TOKEN`) on all mutating verbs.
 */
export async function assistantFetch(
  input: string,
  init: RequestInit = {},
): Promise<Response> {
  const method = (init.method ?? 'GET').toUpperCase();
  const headers = new Headers(init.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  if (MUTATING_METHODS.has(method) && !headers.has(CSRF_HEADER)) {
    const csrf = await ensureAssistantCsrfToken();
    if (csrf) {
      headers.set(CSRF_HEADER, csrf);
    }
  }
  return fetch(input, {
    ...init,
    method,
    headers,
    credentials: 'include',
  });
}
