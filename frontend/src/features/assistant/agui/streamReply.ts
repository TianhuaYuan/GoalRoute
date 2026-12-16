// Streams one agent reply over the AG-UI WebSocket (see wsClient.ts for the envelope).
// Resolves true when the run finished; false when it failed or the socket dropped,
// so the caller can fall back to the HTTP reply route.
import type { BaseEvent } from '@ag-ui/core';
import { agentSocketUrl, frameToEvent } from './wsClient';

export interface StreamReplyOptions {
  /** Called for every assistant text delta, in arrival order. */
  onDelta?: (text: string) => void;
  /** Overall budget for the run; the HTTP route allows MODEL_TIMEOUT_SECONDS per model call. */
  timeoutMs?: number;
}

export function streamReply(
  sessionId: string,
  messageId: string,
  content: string,
  options: StreamReplyOptions = {},
): Promise<boolean> {
  const timeoutMs = options.timeoutMs ?? 90_000;
  return new Promise((resolve) => {
    if (typeof WebSocket === 'undefined') {
      resolve(false);
      return;
    }
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // already closed
      }
      resolve(ok);
    };
    const socket = new WebSocket(agentSocketUrl(sessionId));
    const timer = window.setTimeout(() => finish(false), timeoutMs);
    const onEvent = (event: BaseEvent) => {
      if (event.type === 'TEXT_MESSAGE_CONTENT') {
        const delta = (event as { delta?: string }).delta ?? '';
        if (delta) options.onDelta?.(delta);
      } else if (event.type === 'RUN_FINISHED') {
        finish(true);
      } else if (event.type === 'RUN_ERROR') {
        finish(false);
      }
    };
    socket.onopen = () => {
      socket.send(
        JSON.stringify({
          action: 'ag_ui_run',
          payload: {
            threadId: sessionId,
            runId: crypto.randomUUID(),
            state: {},
            messages: [{ id: messageId, role: 'user', content }],
            tools: [],
            context: [],
            forwardedProps: { messageId },
          },
        }),
      );
    };
    socket.onmessage = (message) => {
      let frame: Parameters<typeof frameToEvent>[0];
      try {
        frame = JSON.parse(String(message.data));
      } catch {
        return;
      }
      const event = frameToEvent(frame);
      if (event) onEvent(event);
    };
    socket.onerror = () => finish(false);
    socket.onclose = () => finish(false);
  });
}
