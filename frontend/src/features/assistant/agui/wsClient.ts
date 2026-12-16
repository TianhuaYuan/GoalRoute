// Adapted from huynguyengl99/pydantic-ai-ws-agent (MIT), web/src/lib/ws-client.ts.
// GoalRoute speaks the same chanx envelope over a plain WebSocket, so no generated
// channel client is needed: `subscribed` confirms the topic, `ag_ui_event` carries
// AG-UI events, `error` carries a transport-level failure.
import { EventType, type BaseEvent, type RunAgentInput } from '@ag-ui/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export type SocketStatus = 'connecting' | 'open' | 'closed';

interface Envelope {
  action?: string;
  payload?: unknown;
  topic?: string;
  seq?: number;
  version?: number;
}

/**
 * Apply run events in sequence order.
 *
 * A connection joining mid-run is replayed the run so far, which can overlap
 * with what is already arriving live. The server numbers each run's events, so
 * anything already applied is dropped and a gap is held until it fills.
 */
export function createOrderer() {
  let expected: number | null = null;
  const pending = new Map<number, BaseEvent>();

  return (event: BaseEvent, seq: number | undefined, apply: (event: BaseEvent) => void) => {
    if (seq === undefined) {
      apply(event);
      return;
    }
    // A run restarts the sequence, so trust its RUN_STARTED over what came before.
    if (event.type === 'RUN_STARTED') {
      expected = seq;
      pending.clear();
    }
    if (expected === null) expected = seq;
    if (seq < expected) return;

    pending.set(seq, event);
    while (pending.has(expected)) {
      apply(pending.get(expected)!);
      pending.delete(expected);
      expected += 1;
    }
  };
}

export function agentSocketUrl(sessionId: string): string {
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${protocol}://${window.location.host}/api/v1/agent-sessions/${encodeURIComponent(sessionId)}/ws`;
}

/** Turn one server frame into an AG-UI event, or null when it is only transport chatter. */
export function frameToEvent(frame: Envelope): BaseEvent | null {
  if (frame.action === 'ag_ui_event' && frame.payload && typeof frame.payload === 'object') {
    return frame.payload as BaseEvent;
  }
  if (frame.action === 'error') {
    const payload = frame.payload as { detail?: string; title?: string } | undefined;
    return { type: EventType.RUN_ERROR, message: payload?.detail ?? payload?.title ?? '连接中断。' };
  }
  return null;
}

export function useAgentSocket(
  sessionId: string,
  onEvent: (event: BaseEvent) => void,
  options: { enabled?: boolean } = {},
): {
  status: SocketStatus;
  runAgent: (input: Partial<RunAgentInput>) => void;
  cancelRun: (runId: string) => void;
} {
  const enabled = options.enabled ?? true;
  // A new conversation is a new stream, so it starts numbering again.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the conversation
  const orderer = useMemo(() => createOrderer(), [sessionId]);
  const [status, setStatus] = useState<SocketStatus>('connecting');
  const socketRef = useRef<WebSocket | null>(null);
  const onEventRef = useRef(onEvent);
  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    if (!enabled) return;
    let closed = false;
    let retry: number | undefined;
    let socket: WebSocket | null = null;

    const connect = () => {
      socket = new WebSocket(agentSocketUrl(sessionId));
      socketRef.current = socket;
      socket.onopen = () => setStatus('open');
      socket.onmessage = (message) => {
        let frame: Envelope;
        try {
          frame = JSON.parse(String(message.data)) as Envelope;
        } catch {
          return;
        }
        const event = frameToEvent(frame);
        if (event) orderer(event, frame.seq, (next) => onEventRef.current(next));
      };
      socket.onclose = (event) => {
        socketRef.current = null;
        if (closed) return;
        setStatus('closed');
        // 4401 is an unauthenticated close: retrying cannot fix it.
        if (event.code !== 4401) retry = window.setTimeout(connect, 1500);
      };
    };
    connect();
    return () => {
      closed = true;
      if (retry) window.clearTimeout(retry);
      socket?.close();
    };
  }, [sessionId, enabled, orderer]);

  const runAgent = useCallback(
    (input: Partial<RunAgentInput>) => {
      socketRef.current?.send(
        JSON.stringify({
          action: 'ag_ui_run',
          payload: {
            threadId: sessionId,
            runId: crypto.randomUUID(),
            state: {},
            messages: [],
            tools: [],
            context: [],
            forwardedProps: {},
            ...input,
          },
        }),
      );
    },
    [sessionId],
  );

  const cancelRun = useCallback((runId: string) => {
    socketRef.current?.send(JSON.stringify({ action: 'ag_ui_cancel', payload: { runId } }));
  }, []);

  return { status, runAgent, cancelRun };
}
