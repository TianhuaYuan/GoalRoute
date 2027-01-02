// Streams one agent reply over the AG-UI WebSocket (see wsClient.ts for the envelope).
// Distinguishes transport/handshake failure (safe for HTTP fallback) from a server-side
// RUN_ERROR (do not re-run the real model a second time).
import type { BaseEvent } from '@ag-ui/core';
import { chatReducer, initialState, type ChatState } from './chatState';
import { createStreamBannerFilter } from './replySanitizer';
import {
  agentSocketUrl,
  createOrderer,
  frameToEvent,
  parseWhiteboxEvent,
  type GoalRouteWhiteboxEvent,
} from './wsClient';

export interface StreamReplyOptions {
  /** Called for every sanitized assistant text delta, in arrival order. */
  onDelta?: (text: string) => void;
  /** Called for every parsed GoalRoute §4 whitebox event, in sequence order. */
  onWhiteboxEvent?: (event: GoalRouteWhiteboxEvent) => void;
  /** Called after every sequence-ordered AG-UI event reduces into ChatState. */
  onStreamStateChange?: (state: ChatState) => void;
  /** Called when simulated/mock reply metadata or banner is detected on the stream. */
  onSimulatedDetected?: (simulated: boolean) => void;
  /** Optional base ChatState to reduce incoming run events onto (defaults to initialState). */
  initialStreamState?: ChatState;
  /** Overall budget for the run; the HTTP route allows MODEL_TIMEOUT_SECONDS per model call. */
  timeoutMs?: number;
}

export type StreamReplyResult =
  | { outcome: 'finished' }
  | { outcome: 'transport_error' }
  | { outcome: 'run_error'; error: string };

export function streamReply(
  sessionId: string,
  messageId: string,
  content: string,
  options: StreamReplyOptions = {},
): Promise<StreamReplyResult> {
  const timeoutMs = options.timeoutMs ?? 90_000;
  return new Promise((resolve) => {
    if (typeof WebSocket === 'undefined') {
      resolve({ outcome: 'transport_error' });
      return;
    }
    const runId = crypto.randomUUID();
    const orderer = createOrderer();
    const bannerFilter = createStreamBannerFilter();
    let lastAssistantMessageId: string | null = null;
    let notifiedSimulated: boolean | null = null;
    let streamState: ChatState = options.initialStreamState ?? initialState;
    let settled = false;
    const reportSimulated = (value: boolean) => {
      if (notifiedSimulated === value) return;
      notifiedSimulated = value;
      options.onSimulatedDetected?.(value);
    };
    const flushBannerBuffer = () => {
      const trailing = bannerFilter.flush();
      if (!trailing) return;
      if (lastAssistantMessageId) {
        const flushedEvent = {
          type: 'TEXT_MESSAGE_CONTENT',
          messageId: lastAssistantMessageId,
          delta: trailing,
        } as BaseEvent;
        const flushedState = chatReducer(streamState, { type: 'event', event: flushedEvent });
        if (flushedState !== streamState) {
          streamState = flushedState;
          options.onStreamStateChange?.(streamState);
        }
      }
      options.onDelta?.(trailing);
    };
    const finish = (result: StreamReplyResult) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (result.outcome === 'transport_error' && streamState.running) {
        streamState = { ...streamState, running: false };
        options.onStreamStateChange?.(streamState);
      }
      try {
        socket.close();
      } catch {
        // already closed
      }
      resolve(result);
    };
    const socket = new WebSocket(agentSocketUrl(sessionId));
    const timer = window.setTimeout(() => finish({ outcome: 'transport_error' }), timeoutMs);
    const onEvent = (event: BaseEvent) => {
      if (settled) return;
      // EventType.CUSTOM goalroute.* events may omit runId or match the active runId;
      // only drop frames explicitly stamped with a different runId.
      const eventRunId = (event as { runId?: unknown }).runId;
      if (typeof eventRunId === 'string' && eventRunId.length > 0 && eventRunId !== runId) {
        return;
      }

      const whitebox = parseWhiteboxEvent(event);
      if (whitebox) {
        if (whitebox.name === 'goalroute.control_step' && whitebox.value.stepKey === 'llm_draft') {
          const detail = whitebox.value.detail;
          if (detail && typeof detail.simulated === 'boolean') {
            reportSimulated(detail.simulated);
          } else if (detail && typeof detail.provider === 'string' && detail.provider.trim()) {
            const p = detail.provider.trim().toLowerCase();
            reportSimulated(p === 'mock' || p === 'deterministic');
          }
        }
        options.onWhiteboxEvent?.(whitebox);
      }

      let eventForReducer: BaseEvent | null = event;
      let sanitizedDelta = '';

      if (event.type === 'TEXT_MESSAGE_CONTENT') {
        const msgId = (event as { messageId?: string }).messageId;
        if (typeof msgId === 'string' && msgId.length > 0) {
          lastAssistantMessageId = msgId;
        }
        const rawDelta = (event as { delta?: string }).delta ?? '';
        sanitizedDelta = bannerFilter.push(rawDelta);
        if (bannerFilter.wasSimulated()) {
          reportSimulated(true);
        }
        eventForReducer = sanitizedDelta
          ? ({ ...event, delta: sanitizedDelta } as BaseEvent)
          : null;
      } else if (event.type === 'TEXT_MESSAGE_END' || event.type === 'RUN_FINISHED') {
        flushBannerBuffer();
      }

      if (eventForReducer) {
        const nextState = chatReducer(streamState, { type: 'event', event: eventForReducer });
        if (nextState !== streamState) {
          streamState = nextState;
          options.onStreamStateChange?.(streamState);
        }
      }

      if (event.type === 'TEXT_MESSAGE_CONTENT') {
        if (sanitizedDelta) options.onDelta?.(sanitizedDelta);
      } else if (event.type === 'RUN_FINISHED') {
        finish({ outcome: 'finished' });
      } else if (event.type === 'RUN_ERROR') {
        const message = (event as { message?: string }).message?.trim() || '模型未能返回有效回复';
        finish({ outcome: 'run_error', error: message });
      }
    };
    socket.onopen = () => {
      socket.send(
        JSON.stringify({
          action: 'ag_ui_run',
          payload: {
            threadId: sessionId,
            runId,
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
      if (event) orderer(event, frame.seq, onEvent);
    };
    socket.onerror = () => finish({ outcome: 'transport_error' });
    socket.onclose = () => finish({ outcome: 'transport_error' });
  });
}
