import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import * as api from '../api/client';
import { messageOf, newIdempotencyKey } from '../api/client';
import type { AgentMessageDto, AgentSessionDetailDto, AgentSessionDto } from '../api/adapter';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { EmptyState } from '../components/EmptyState';
import { PageContainer } from '../components/PageContainer';
import { Alert } from '../components/ui/alert';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Textarea } from '../components/ui/textarea';
import { MESSAGE_ROLE_LABEL, SESSION_STATUS_LABEL } from '../labels';
import { useDemoStore } from '../store';
import { formatTimestamp } from '../utils/format';

const CONTENT_MAX = 8000;

/**
 * R12 会话记录：列出本人会话、读会话正文、追加一条消息。
 * 后端不调用模型也不流式输出；助手消息由调用方以确定性文本写入，界面如实标注。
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
      <PageContainer
        title="会话记录"
        summary="R12 会话与消息只存在于真实后端；Mock 数据源没有会话，这里不编造记录。"
        breadcrumb={[{ title: '目标列表' }]}
      >
        <Alert
          tone="info"
          title="当前是 Mock 数据源，会话页不可用。"
          description="会话与消息由后端 /api/v1/agent-sessions 持久化，Mock 模式不会请求后端。"
          result="切到真实接口数据源（VITE_DATA_SOURCE=api 并重新构建前端）后，这页会列出本人会话与正文。"
        />
      </PageContainer>
    );
  }

  if (!goal) {
    return (
      <PageContainer title="没有这个目标" breadcrumb={[{ title: <Link to="/goals">目标列表</Link> }]}>
        <EmptyState
          title="当前账号下没有这个目标。"
          description="返回目标列表，改选一个仍在的目标。"
          result="打开之后，可以为这个目标新建会话并追加消息。"
          actions={
            <Button asChild>
              <Link to="/goals">返回目标列表</Link>
            </Button>
          }
        />
      </PageContainer>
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
      setOutcome(`已新建会话 ${created.sessionId}。`);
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
          ? `同键重放：服务端返回既有消息 #${result.message.sequenceNo}，没有新增一行。`
          : `已追加第 ${result.message.sequenceNo} 条消息。`,
      );
    } catch (appendError) {
      setOutcome(`追加失败：${messageOf(appendError)}`);
    } finally {
      setBusy(false);
    }
  };

  const closed = detail?.status === 'CLOSED';

  return (
    <PageContainer
      title="会话记录"
      summary="这页只做三件事：看会话、读正文、追加一条消息。助手消息不会自动生成，也不会写业务任务。"
      breadcrumb={[
        { title: <Link to="/goals">目标列表</Link> },
        { title: <Link to={`/goals/${goal.goalId}`}>{goal.title}</Link> },
        { title: '会话记录' },
      ]}
      extra={
        <Button disabled={busy} onClick={() => void createSession()}>
          新建会话
        </Button>
      }
    >
      <details className="mb-4">
        <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground [&::-webkit-details-marker]:hidden">
          接口与边界说明
        </summary>
        <p className="gr-measure mt-2 mb-0 text-xs leading-[1.6] text-muted-foreground">
          读取 GET /api/v1/agent-sessions 与 /agent-sessions/&#123;id&#125;；追加走 POST
          /agent-sessions/&#123;id&#125;/messages，必须带 UUID 形式的 Idempotency-Key，序号由服务端分配。
          这里不调用模型、不流式输出，也不会改变任何正式任务。
        </p>
      </details>

      {error ? (
        <Alert
          tone="error"
          title="读取会话失败"
          description={`${error}。检查服务后点「重试」。`}
          result="重试成功后，这页会回到会话列表；已保存的消息不受影响。"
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
          title="还没有任何会话。"
          description="点页头「新建会话」，为当前目标开一条会话记录。"
          result="新建后，这页会列出会话正文，并允许追加消息。"
          actions={<Button onClick={() => void createSession()}>新建会话</Button>}
        />
      ) : null}

      {!error && sessions !== null && sessions.length > 0 ? (
        <div className="grid gap-4 md:grid-cols-[260px_1fr]">
          <section aria-label="会话列表" className="flex flex-col gap-2">
            <p className="m-0 text-xs text-muted-foreground">
              共 {total} 条 · 按最近活动倒序
            </p>
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {sessions.map((session) => {
                const active = session.sessionId === activeId;
                return (
                  <li key={session.sessionId}>
                    <button
                      type="button"
                      aria-current={active ? 'true' : undefined}
                      onClick={() => setActiveId(session.sessionId)}
                      className={`w-full rounded-md border px-3 py-2 text-left text-sm transition-colors ${
                        active ? 'border-accent-strong/50 bg-muted text-foreground' : 'border-border text-foreground hover:bg-muted/60'
                      }`}
                    >
                      <span className="block truncate">{session.title ?? '未命名会话'}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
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
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="text-muted-foreground">
                    {SESSION_STATUS_LABEL[detail.status]}
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    会话 {detail.sessionId} · 开始 {formatTimestamp(detail.startedAt)} · 最近活动{' '}
                    {formatTimestamp(detail.lastActivityAt)}
                  </span>
                </div>
                {detail.messages.length === 0 ? (
                  <EmptyState
                    title="这条会话还没有消息。"
                    description="在下方写一条消息并提交，服务端会分配序号。"
                    result="提交后，消息会出现在这里，并带上序号与记录时间。"
                  />
                ) : (
                  <ol className="m-0 flex list-none flex-col gap-2 p-0">
                    {detail.messages.map((message) => (
                      <MessageRow key={message.messageId} message={message} />
                    ))}
                  </ol>
                )}
                <div className="flex flex-col gap-2 border-t border-border pt-3">
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-muted-foreground">
                      以「用户」身份追加一条消息（{draft.length}/{CONTENT_MAX}）
                    </span>
                    <Textarea
                      value={draft}
                      maxLength={CONTENT_MAX}
                      disabled={closed || busy}
                      placeholder={closed ? '会话已关闭，不能再追加消息。' : '写下这次要跟进的内容'}
                      onChange={(event) => setDraft(event.target.value)}
                    />
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button disabled={closed || busy || draft.trim().length === 0} onClick={() => void submitMessage()}>
                      追加消息
                    </Button>
                    {closed ? (
                      <span className="text-xs text-muted-foreground">会话已关闭：追加会被服务端拒绝（409 SESSION_CLOSED）。</span>
                    ) : (
                      <span className="text-xs text-muted-foreground">提交不会改变任务状态，也不会调用模型。</span>
                    )}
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
    </PageContainer>
  );
}

function MessageRow({ message }: { message: AgentMessageDto }) {
  const mine = message.role === 'USER';
  return (
    <li
      className={`rounded-md border px-3 py-2 ${mine ? 'border-accent-strong/30 bg-muted/50' : 'border-border'}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline" className="text-muted-foreground">
          {MESSAGE_ROLE_LABEL[message.role]}
        </Badge>
        <span className="text-xs text-muted-foreground tabular-nums">
          #{message.sequenceNo} · {formatTimestamp(message.createdAt)}
        </span>
      </div>
      <p className="m-0 mt-1 text-sm leading-6 whitespace-pre-wrap text-foreground">{message.content}</p>
    </li>
  );
}
