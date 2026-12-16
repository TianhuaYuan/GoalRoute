// Copied from mattlgroff/pydantic-ai-fastapi-react-vite-agent (MIT)，agent-backend/main.py 的
// `to_data_stream_protocol`（事件线格式）与 agent-frontend/src/Message.tsx、ToolInvocation.tsx
// （工具调用透传：input / output 分开展示），然后按 GoalRoute 适配。
//
// 上游前端没有自己的 SSE 解析器——它把解析交给 Vercel AI SDK 的 `useChat`。真正可复用的是它在
// `main.py` 里定义的线格式：每个事件一帧 `data: {"type": ...}\n\n`，类型只有
// text-start / text-delta / text-end / tool-input-available / tool-output-available。
// 本文件按这个格式实现解析，再翻译成 GoalRoute 已经在用的 AG-UI 事件（@ag-ui/core），
// 这样 `chatReducer` 不需要知道数据来自 WebSocket 还是 SSE。
//
// 适配点：
// - 上游的 `tool-input-available.input` / `tool-output-available.output` 是对象，AG-UI 要求
//   字符串，这里统一 JSON 序列化（与 ChatStreamView 里 formatResult 的约定一致）。
// - 上游不发 run 开始 / 结束帧，`DataStreamTranslator` 在首帧前补 RUN_STARTED，`finish()` 补
//   RUN_FINISHED。
import { EventType, type BaseEvent } from '@ag-ui/core';

/** 上游 `to_data_stream_protocol` 会发出的全部事件类型。 */
export type DataStreamEvent =
  | { type: 'text-start'; id: string }
  | { type: 'text-delta'; id: string; delta: string }
  | { type: 'text-end'; id: string }
  | { type: 'tool-input-available'; toolCallId: string; toolName: string; input: unknown }
  | { type: 'tool-output-available'; toolCallId: string; output: unknown };

const EVENT_TYPES: ReadonlyArray<DataStreamEvent['type']> = [
  'text-start',
  'text-delta',
  'text-end',
  'tool-input-available',
  'tool-output-available',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Narrow a parsed JSON frame to a known upstream event; anything else is not a data-stream event. */
export function isDataStreamEvent(value: unknown): value is DataStreamEvent {
  if (!isRecord(value) || typeof value.type !== 'string') return false;
  if (!EVENT_TYPES.includes(value.type as DataStreamEvent['type'])) return false;
  switch (value.type) {
    case 'text-start':
    case 'text-end':
      return typeof value.id === 'string';
    case 'text-delta':
      return typeof value.id === 'string' && typeof value.delta === 'string';
    case 'tool-input-available':
      return (
        typeof value.toolCallId === 'string' &&
        typeof value.toolName === 'string' &&
        'input' in value
      );
    case 'tool-output-available':
      return typeof value.toolCallId === 'string' && 'output' in value;
  }
  return false;
}

const LINE_END = /\r\n|\r|\n/g;

/**
 * Incremental Server-Sent Events framer (WHATWG HTML "Event stream interpretation").
 *
 * Feed it arbitrary text chunks with `push()`; it returns every complete event whose `data` is a
 * known upstream event. Handles CRLF / CR / LF line endings, multi-line `data:` fields, comment
 * lines (`: keep-alive`), and frames split across chunks.
 */
export class SseParser {
  private buffer = '';
  private data: string[] = [];

  push(chunk: string): DataStreamEvent[] {
    this.buffer += chunk;
    const events: DataStreamEvent[] = [];
    // A trailing lone "\r" may be the first half of "\r\n", so it stays in the buffer.
    while (true) {
      LINE_END.lastIndex = 0;
      const match = LINE_END.exec(this.buffer);
      if (!match) break;
      if (match[0] === '\r' && match.index + 1 === this.buffer.length) break;
      const line = this.buffer.slice(0, match.index);
      this.buffer = this.buffer.slice(match.index + match[0].length);
      const event = this.line(line);
      if (event) events.push(event);
    }
    return events;
  }

  /** The stream closed: a frame without its final blank line is still dispatched. */
  flush(): DataStreamEvent[] {
    const rest = this.buffer;
    this.buffer = '';
    const events: DataStreamEvent[] = [];
    const event = this.line(rest.replace(/\r?\n$/, ''));
    if (event) events.push(event);
    const tail = this.dispatch();
    if (tail) events.push(tail);
    return events;
  }

  private line(line: string): DataStreamEvent | null {
    if (line === '') return this.dispatch();
    if (line.startsWith(':')) return null;
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    if (field !== 'data') return null;
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    this.data.push(value);
    return null;
  }

  private dispatch(): DataStreamEvent | null {
    if (this.data.length === 0) return null;
    const raw = this.data.join('\n');
    this.data = [];
    try {
      const parsed: unknown = JSON.parse(raw);
      return isDataStreamEvent(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
}

/** Read a fetch `Response.body` as an upstream data stream. */
export async function* readSseStream(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<DataStreamEvent, void, undefined> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const parser = new SseParser();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      // `stream: true` keeps a UTF-8 sequence that straddles two chunks intact.
      yield* parser.push(decoder.decode(value, { stream: true }));
    }
    yield* parser.push(decoder.decode());
  } finally {
    reader.releaseLock();
  }
  yield* parser.flush();
}

function serialize(value: unknown): string {
  if (typeof value === 'string') return value;
  return JSON.stringify(value ?? null);
}

/**
 * Stateful upstream-event → AG-UI-event translator.
 *
 * One instance per run. The upstream stream has no run boundaries of its own, so the translator
 * emits RUN_STARTED before the first translated event and RUN_FINISHED from `finish()`.
 */
export class DataStreamTranslator {
  private started = false;

  constructor(
    private readonly run: { threadId: string; runId: string },
  ) {}

  push(event: DataStreamEvent): BaseEvent[] {
    const base = { threadId: this.run.threadId, runId: this.run.runId };
    if (!this.started) {
      this.started = true;
      return [{ type: EventType.RUN_STARTED, ...base }, ...this.translate(event, base)];
    }
    return this.translate(event, base);
  }

  finish(): BaseEvent[] {
    if (!this.started) return [];
    return [{ type: EventType.RUN_FINISHED, ...this.run, outcome: { type: 'success' } }];
  }

  private translate(event: DataStreamEvent, base: { threadId: string; runId: string }): BaseEvent[] {
    switch (event.type) {
      case 'text-start':
        return [{ type: EventType.TEXT_MESSAGE_START, ...base, messageId: event.id, role: 'assistant' }];
      case 'text-delta':
        return [{ type: EventType.TEXT_MESSAGE_CONTENT, ...base, messageId: event.id, delta: event.delta }];
      case 'text-end':
        return [{ type: EventType.TEXT_MESSAGE_END, ...base, messageId: event.id }];
      case 'tool-input-available':
        return [
          { type: EventType.TOOL_CALL_START, ...base, toolCallId: event.toolCallId, toolCallName: event.toolName },
          {
            type: EventType.TOOL_CALL_ARGS,
            ...base,
            toolCallId: event.toolCallId,
            // Upstream sends the whole input at once; AG-UI streams it as one delta.
            delta: serialize(event.input),
          },
          { type: EventType.TOOL_CALL_END, ...base, toolCallId: event.toolCallId },
        ];
      case 'tool-output-available':
        return [
          {
            type: EventType.TOOL_CALL_RESULT,
            ...base,
            toolCallId: event.toolCallId,
            messageId: `${event.toolCallId}-result`,
            content: serialize(event.output),
            role: 'tool',
          },
        ];
    }
  }
}
