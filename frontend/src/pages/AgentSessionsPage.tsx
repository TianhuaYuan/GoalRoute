import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import * as api from '../api/client';
import { messageOf, newIdempotencyKey } from '../api/client';
import type { AgentMessageDto, AgentSessionDetailDto, AgentSessionDto } from '../api/adapter';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { EmptyState } from '../components/EmptyState';
import { Alert } from '../components/ui/alert';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Textarea } from '../components/ui/textarea';
import { MESSAGE_ROLE_LABEL, MOCK_MODE_SHORT, SESSION_STATUS_LABEL } from '../labels';
import { cn } from '../lib/utils';
import { useDemoStore } from '../store';
import { formatTimestamp } from '../utils/format';

const CONTENT_MAX = 8000;

/**
 * R12 会话记录：列出本人会话、读会话正文、追加一条消息。
 * 后端不调用模型也不流式输出；助手消息由调用方以确定性文本写入，界面如实标注。
 * 窄屏先列会话、再看正文，两段都是整行，不把中文挤进并排窄列。
 */
export function AgentSessionsPage() {
  const { goalId = '' } = useParams();
  const store = useDemoStore();
  const real = store.mode === 'api';
  const goal = store.state.goals.find((item) => item.goalId === goalId);

  const [sessions, setSessions] = useState<AgentSessionDto[] | null>(null);
  const [total, setTotal] = useState(0);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AgentSessionDetailDto | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    setError(null);
    try {
      const page = await api.listAgentSessions(20, 0);
      setSessions(page.items);
      setTotal(page.total);
      setActiveId((current) => current ?? page.items[0]?.sessionId ?? null);
    } catch (loadError) {
      setError(messageOf(loadError));
      setSessions([]);
    }
  }, []);

  useEffect(() => {
    if (!real) return;
    void loadSessions();
  }, [real, loadSessions]);

  useEffect(() => {
    if (!real || !activeId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const next = await api.getAgentSession(activeId);
        if (!cancelled) setDetail(next);
      } catch (loadError) {
        if (!cancelled) setError(messageOf(loadError));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [real, activeId]);

  if (!real) {
    return (
      <div className="w-full">
        <Alert
          tone="info"
          title={`${MOCK_MODE_SHORT}看不了会话`}
          description="会话要读后端，切到真实接口后可用。"
          result="切到真实接口之后，可以在这里查看和追加消息。"
        />
      </div>
    );
  }

  if (store.error) {
    return (
      <div className="w-full">
        <EmptyState
          variant="error"
          title="目标读取失败"
          description="点「重试」再读一次。"
          result="读到之后，可以继续看这个目标下的会话。"
          actions={
            <Button variant="outline" onClick={() => void store.reset()}>
              重试
            </Button>
          }
        />
      </div>
    );
  }

  if (!goal) {
    return (
      <div className="w-full">
        <EmptyState
          bordered={false}
          title="找不到这个目标"
          description="返回目标列表，打开仍然存在的目标。"
          result="打开之后，可以查看它的会话记录。"
          actions={
            <Button asChild>
              <Link to="/goals">返回目标列表</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const createSession = async () => {
    setBusy(true);
    setOutcome(null);
    try {
      const created = await api.createAgentSession({ goalId: goal.goalId, title: null });
      setSessions((current) => [created, ...(current ?? [])]);
      setTotal((current) => current + 1);
      setActiveId(created.sessionId);
      setOutcome('已新建会话。');
    } catch (createError) {
      setOutcome(`新建会话失败：${messageOf(createError)}`);
    } finally {
      setBusy(false);
    }
  };

  const submitMessage = async () => {
    if (!detail || draft.trim().length === 0) return;
    setBusy(true);
    setOutcome(null);
    try {
      const result = await api.appendAgentMessage(
        detail.sessionId,
        { role: 'USER', content: draft.trim() },
        newIdempotencyKey(),
      );
      setDetail((current) =>
        current && current.sessionId === result.message.sessionId
          ? { ...current, messages: [...current.messages, result.message] }
          : current,
      );
      setDraft('');
      setOutcome(
        result.replayed
          ? '这条已经提交过，没有新增'
          : `已发送第 ${result.message.sequenceNo} 条`,
      );
    } catch (appendError) {
      setOutcome(`追加失败：${messageOf(appendError)}`);
    } finally {
      setBusy(false);
    }
  };

  const closed = detail?.status === 'CLOSED';

  return (
    <div className="w-full">
      {sessions !== null && sessions.length > 0 ? (
        <div className="mb-4 flex justify-end">
          <Button disabled={busy} onClick={() => void createSession()}>
            新建会话
          </Button>
        </div>
      ) : null}
      {error ? (
        <Alert
          tone="error"
          title="读取会话失败"
          description={`${error}。点「重试」再读一次。`}
          result="读到之后，会话和消息会回到这里。"
          action={
            <Button size="sm" variant="outline" onClick={() => void loadSessions()}>
              重试
            </Button>
          }
        />
      ) : null}

      {!error && sessions === null ? <DelayedSkeleton active label="正在读取会话" rows={3} /> : null}

      {!error && sessions !== null && sessions.length === 0 ? (
        <EmptyState
          bordered={false}
          title="还没有会话"
          description="新建一条会话，把这次要跟进的内容记下来。"
          result="消息会留在这条会话里，方便以后回看。"
          actions={
            <Button disabled={busy} onClick={() => void createSession()}>
              新建会话
            </Button>
          }
        />
      ) : null}

      {!error && sessions !== null && sessions.length > 0 ? (
        <div className="grid items-start gap-6 md:grid-cols-[minmax(220px,280px)_minmax(0,1fr)] md:gap-8">
          <section aria-label="会话列表" className="min-w-0">
            <p className="m-0 text-xs text-muted-foreground">共 {total} 条</p>
            <ul className="m-0 mt-2 list-none border-t border-[var(--gr-hairline)] p-0">
              {sessions.map((session) => {
                const active = session.sessionId === activeId;
                return (
                  <li key={session.sessionId} className="border-b border-[var(--gr-hairline)]">
                    <button
                      type="button"
                      aria-current={active ? 'true' : undefined}
                      onClick={() => setActiveId(session.sessionId)}
                      className={cn(
                        'w-full px-1 py-2.5 text-left',
                        active
                          ? 'border-l-2 border-l-[var(--gr-accent)] bg-[var(--gr-primary-bg)] pl-2'
                          : 'hover:bg-hover',
                      )}
                    >
                      <span className="block truncate text-sm font-medium text-foreground">
                        {session.title ?? '未命名会话'}
                      </span>
                      <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">
                        {SESSION_STATUS_LABEL[session.status]} · {formatTimestamp(session.lastActivityAt)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          <section aria-label="会话正文" className="flex min-w-0 flex-col gap-3">
            {detail ? (
              <>
                <div className="flex flex-col gap-1 border-b border-[var(--gr-hairline)] pb-3">
                  <h2 className="m-0 text-lg leading-6 font-semibold text-foreground">
                    {detail.title ?? '未命名会话'}
                  </h2>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Badge variant="outline" className="text-muted-foreground">
                      {SESSION_STATUS_LABEL[detail.status]}
                    </Badge>
                    <span className="text-xs leading-5 text-muted-foreground tabular-nums">
                      开始 {formatTimestamp(detail.startedAt)} · 最近活动 {formatTimestamp(detail.lastActivityAt)}
                    </span>
                  </div>
                </div>
                {detail.messages.length === 0 ? (
                  <EmptyState size="compact" bordered={false} title="还没有消息" />
                ) : (
                  <ol className="m-0 flex list-none flex-col p-0">
                    {detail.messages.map((message) => (
                      <MessageRow key={message.messageId} message={message} />
                    ))}
                  </ol>
                )}
                <div className="flex flex-col gap-2 border-t border-[var(--gr-hairline)] pt-3">
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-muted-foreground tabular-nums">
                      追加消息（{draft.length}/{CONTENT_MAX}）
                    </span>
                    <Textarea
                      value={draft}
                      maxLength={CONTENT_MAX}
                      disabled={closed || busy}
                      placeholder={closed ? '会话已关闭' : '写下这次要跟进的内容'}
                      onChange={(event) => setDraft(event.target.value)}
                    />
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button disabled={closed || busy || draft.trim().length === 0} onClick={() => void submitMessage()}>
                      追加消息
                    </Button>
                    {closed ? (
                      <span className="text-xs text-muted-foreground">会话已关闭，不能再追加</span>
                    ) : null}
                  </div>
                  {outcome ? (
                    <p className="m-0 text-xs leading-5 text-foreground" role="status">
                      {outcome}
                    </p>
                  ) : null}
                </div>
              </>
            ) : (
              <DelayedSkeleton active label="正在读取会话正文" rows={4} />
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}

function MessageRow({ message }: { message: AgentMessageDto }) {
  const mine = message.role === 'USER';
  return (
    <li className={cn('border-b border-[var(--gr-hairline)] py-3', mine && 'border-l-2 border-l-[var(--gr-accent)] pl-3')}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Badge variant="outline" className="text-muted-foreground">
          {MESSAGE_ROLE_LABEL[message.role]}
        </Badge>
        <span className="text-xs text-muted-foreground tabular-nums">
          #{message.sequenceNo} · {formatTimestamp(message.createdAt)}
        </span>
      </div>
      <p className="m-0 mt-1 max-w-[40em] text-sm leading-6 whitespace-pre-wrap text-foreground">{message.content}</p>
    </li>
  );
}
