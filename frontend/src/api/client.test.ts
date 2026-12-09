import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HttpError,
  checkConfirmation,
  checkConfirmationRequest,
  confirmProposal,
  cancelAttempt,
  findAttempt,
  getGoalCalendar,
  getGoalStats,
  getModelSettings,
  isAuthError,
  login,
  messageOf,
  me,
  newIdempotencyKey,
  saveModelSettings,
  testModelConnection,
  updateTaskStatus,
} from './client';

interface RecordedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
}

function installFetch(
  handler: (call: RecordedCall) => Response | Promise<Response>,
): RecordedCall[] {
  const calls: RecordedCall[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const call: RecordedCall = {
        url: String(input),
        method: init?.method ?? 'GET',
        headers: (init?.headers as Record<string, string>) ?? {},
        body: typeof init?.body === 'string' ? init.body : null,
      };
      calls.push(call);
      return handler(call);
    }),
  );
  return calls;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=; Max-Age=0; path=/';
  document.cookie = 'XSRF-TOKEN=csrf-token; path=/';
});

describe('请求与错误信封', () => {
  it('按确认记录或原请求编号查询，202 保持待核实状态', async () => {
    const calls = installFetch(() => json({ status: 'RESULT_PENDING_CHECK', confirmationId: 'c1' }, 202));
    const result = await checkConfirmation('p/1', 'c/1');
    await checkConfirmationRequest('p/1', 'original-key');
    expect(result.status).toBe('RESULT_PENDING_CHECK');
    expect(calls[0].url).toBe('/api/v1/proposals/p%2F1/confirmations/c%2F1');
    expect(calls[1].url).toBe('/api/v1/proposals/p%2F1/confirmation');
    expect(calls[1].method).toBe('GET');
    expect(calls[1].headers['Idempotency-Key']).toBe('original-key');
  });
  it('通过请求标识查找生成尝试，并以 CSRF 保护的请求取消', async () => {
    const calls = installFetch(() => json({ attemptId: 'a/1', status: 'CANCELLED' }));
    await findAttempt('g/1', 'request + id');
    await cancelAttempt('g/1', 'a/1');
    expect(calls[0].url).toBe('/api/v1/goals/g%2F1/planning-attempts?clientRequestId=request+%2B+id');
    expect(calls[0].method).toBe('GET');
    expect(calls[1].url).toBe('/api/v1/goals/g%2F1/planning-attempts/a%2F1/cancel');
    expect(calls[1].method).toBe('POST');
    expect(calls[1].headers['X-XSRF-TOKEN']).toBe('csrf-token');
  });
  it('GET 不带 CSRF，凭据随请求', async () => {
    const calls = installFetch(() => json({ userId: 'u1', email: 'a@b.c', displayName: 'A', timezone: 'Asia/Shanghai' }));
    const user = await me();
    expect(user.userId).toBe('u1');
    expect(calls[0].method).toBe('GET');
    expect(calls[0].url).toBe('/api/v1/auth/me');
    expect(calls[0].headers['X-XSRF-TOKEN']).toBeUndefined();
  });

  it('写请求带 CSRF 头与 JSON Content-Type', async () => {
    const calls = installFetch(() => json({ userId: 'u1', email: 'a@b.c', displayName: 'A', timezone: 'UTC' }));
    await login('a@b.c', 'secret');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].headers['X-XSRF-TOKEN']).toBe('csrf-token');
    expect(calls[0].headers['Content-Type']).toBe('application/json');
    expect(calls[0].body).toBe(JSON.stringify({ email: 'a@b.c', password: 'secret' }));
  });

  it('无 CSRF Cookie 时写请求先取一次 /auth/csrf', async () => {
    document.cookie = 'XSRF-TOKEN=; Max-Age=0; path=/';
    const calls = installFetch((call) => {
      if (call.url.endsWith('/auth/csrf')) {
        document.cookie = 'XSRF-TOKEN=fresh; path=/';
        return json({});
      }
      return json({ task: { taskId: 't1' }, sourceVersion: 'sv-2' });
    });
    await updateTaskStatus('t1', { status: 'IN_PROGRESS', sourceVersion: 'sv-1' });
    expect(calls.map((call) => call.url)).toEqual(['/api/v1/auth/csrf', '/api/v1/tasks/t1']);
    expect(calls[1].headers['X-XSRF-TOKEN']).toBe('fresh');
  });

  it('409 错误信封映射为 HttpError，保留 code/details/requestId', async () => {
    installFetch(() =>
      json(
        {
          error: {
            code: 'PROPOSAL_ALREADY_APPLIED',
            message: '方案已应用',
            details: { proposalId: 'p1' },
            requestId: 'r1',
          },
        },
        409,
      ),
    );
    await expect(confirmProposal('p1', { proposalRevision: 1, sourceVersion: 'sv-1', summary: null, commands: [] }, 'key-1')).rejects.toMatchObject({
      name: 'HttpError',
      status: 409,
      code: 'PROPOSAL_ALREADY_APPLIED',
      requestId: 'r1',
      details: { proposalId: 'p1' },
    });
  });

  it('非 JSON 错误体回退到状态码与原文', async () => {
    installFetch(() => new Response('<html>bad gateway</html>', { status: 502, statusText: 'Bad Gateway' }));
    const caught = await getGoalCalendar('g1').catch((error: unknown) => error);
    expect(caught).toBeInstanceOf(HttpError);
    expect((caught as HttpError).code).toBe('HTTP_502');
    expect((caught as HttpError).message).toBe('<html>bad gateway</html>');
  });

  it('204 返回 undefined', async () => {
    installFetch(() => new Response(null, { status: 204 }));
    await expect(me()).resolves.toBeUndefined();
  });

  it('任务写入带来源版本', async () => {
    const calls = installFetch(() =>
      json({
        task: { taskId: 't1' },
        sourceVersion: 'sv-2',
      }),
    );
    await updateTaskStatus('t1', { status: 'IN_PROGRESS', sourceVersion: 'sv-1' });
    expect(calls[0].url).toBe('/api/v1/tasks/t1');
    expect(calls[0].body).toBe(JSON.stringify({ status: 'IN_PROGRESS', sourceVersion: 'sv-1' }));
  });

  it('日历时区按查询参数编码', async () => {
    const calls = installFetch(() =>
      json({
        goalId: 'g1',
        sourceVersion: 'sv-1',
        timezone: 'Asia/Shanghai',
        timezoneSource: 'query',
        today: '2026-11-04',
        dueSoonDays: 3,
        events: [],
        weeks: [],
        unscheduledTaskCount: 0,
      }),
    );
    await getGoalCalendar('g1', 'Asia/Shanghai');
    expect(calls[0].url).toBe('/api/v1/goals/g1/calendar?timezone=Asia%2FShanghai');
  });
});

describe('错误文案与幂等键', () => {
  it('messageOf 拼接 code 与消息，非 HttpError 走 Error/字符串', () => {
    expect(messageOf(new HttpError(409, 'SOURCE_VERSION_CONFLICT', '版本过期'))).toBe('SOURCE_VERSION_CONFLICT：版本过期');
    expect(messageOf(new Error('网络失败'))).toBe('网络失败');
    expect(messageOf('纯文本')).toBe('纯文本');
  });

  it('浏览器网络错误翻译成中文，避免失败态中英混排', () => {
    expect(messageOf(new TypeError('Failed to fetch'))).toContain('无法连接后端');
    expect(messageOf(new Error('NetworkError when attempting to fetch resource'))).toContain('无法连接后端');
  });

  it('没有错误信封时不把原始响应体上屏', () => {
    const raw = new HttpError(500, 'HTTP_500', '{"detail":"服务器内部错误"}');
    expect(messageOf(raw)).toContain('服务返回异常（HTTP 500）');
    expect(messageOf(raw)).not.toContain('detail');
    expect(messageOf(new HttpError(502, 'HTTP_502', '<html>bad gateway</html>'))).not.toContain('<html>');
  });

  it('isAuthError 只认 401', () => {
    expect(isAuthError(new HttpError(401, 'UNAUTHENTICATED', '未登录'))).toBe(true);
    expect(isAuthError(new HttpError(403, 'FORBIDDEN', '无权'))).toBe(false);
    expect(isAuthError(new Error('401'))).toBe(false);
  });

  it('newIdempotencyKey 返回 UUID', () => {
    expect(newIdempotencyKey()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(newIdempotencyKey()).not.toBe(newIdempotencyKey());
  });
});

describe('模型配置热更新客户端', () => {
  it('getModelSettings 走 GET /model-settings 且不带 CSRF', async () => {
    const calls = installFetch(() =>
      json({
        provider: 'openai',
        model: 'gpt-4o-mini',
        baseUrl: 'https://api.openai.com/v1',
        keyPresent: true,
        keyMasked: '****abcd',
        sources: { env: false, database: true },
        envDefaults: { provider: 'openai', model: '', baseUrl: '', keyPresent: false },
      }),
    );
    const settings = await getModelSettings();
    expect(settings.provider).toBe('openai');
    expect(settings.keyMasked).toBe('****abcd');
    expect(calls[0].method).toBe('GET');
    expect(calls[0].url).toBe('/api/v1/model-settings');
    expect(calls[0].headers['X-XSRF-TOKEN']).toBeUndefined();
  });

  it('saveModelSettings 走 PUT /model-settings，带 CSRF 与 JSON body', async () => {
    const calls = installFetch(() =>
      json({
        provider: 'openai',
        model: 'gpt-4o-mini',
        baseUrl: 'https://api.openai.com/v1',
        keyPresent: true,
        keyMasked: '****ef01',
        sources: { env: false, database: true },
        envDefaults: { provider: 'openai', model: '', baseUrl: '', keyPresent: false },
      }),
    );
    const payload = {
      provider: 'openai',
      model: 'gpt-4o-mini',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-new-key',
    };
    const saved = await saveModelSettings(payload);
    expect(saved.keyMasked).toBe('****ef01');
    expect(calls[0].method).toBe('PUT');
    expect(calls[0].url).toBe('/api/v1/model-settings');
    expect(calls[0].headers['X-XSRF-TOKEN']).toBe('csrf-token');
    expect(calls[0].headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(calls[0].body!)).toEqual(payload);
  });

  it('testModelConnection 走 POST /model-settings/test-connection', async () => {
    const calls = installFetch(() =>
      json({ ok: true, latencyMs: 120, model: 'gpt-4o-mini' }),
    );
    const payload = {
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      apiKey: 'sk-test',
    };
    const result = await testModelConnection(payload);
    expect(result.ok).toBe(true);
    expect(result.latencyMs).toBe(120);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('/api/v1/model-settings/test-connection');
    expect(calls[0].headers['X-XSRF-TOKEN']).toBe('csrf-token');
    expect(JSON.parse(calls[0].body!)).toEqual(payload);
  });
});
