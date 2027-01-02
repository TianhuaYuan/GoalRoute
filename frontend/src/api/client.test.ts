import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HttpError,
  breakTaskFriction,
  callMcpRpc,
  cancelAttempt,
  checkConfirmation,
  checkConfirmationRequest,
  confirmProposal,
  confirmTelemetryRecord,
  createMemoryEvent,
  createProposalFromSimulation,
  createReviewCard,
  createRollbackProposal,
  createWechatBindCode,
  deleteMemoryEvent,
  deletePersonalSkill,
  dismissPatrolAlert,
  dispatchWechatHeartbeat,
  findAttempt,
  getAgentDiscoveryCard,
  getCognitiveProfile,
  getDueReviewCards,
  getGlobalCalendar,
  getGoalCalendar,
  getGoalStats,
  getGoalTimeline,
  getGoalTimelineSnapshot,
  getMcpManifest,
  getMemoryGraph,
  getModelSettings,
  getPatrolAlerts,
  getProposalRebasePreview,
  getWechatStatus,
  gradeReviewCard,
  ingestTelemetry,
  isAuthError,
  listPendingTelemetry,
  listPersonalSkills,
  login,
  me,
  messageOf,
  newIdempotencyKey,
  runPatrol,
  saveModelSettings,
  simulatePareto,
  simulateTelemetrySample,
  simulateWechatMessage,
  testModelConnection,
  triggerDreamConsolidate,
  updatePersonalSkill,
  updateTaskStatus,
} from './client';
import { buildMockParetoSimulation, isoOffsetDays, resetMock20State } from './mock20';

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
  resetMock20State();
});

afterEach(() => {
  vi.useRealTimers();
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

describe('GoalRoute 2.0 端点与 DELETE/204/404 平滑降级', () => {
  it('deleteMemoryEvent 走 DELETE 并带 CSRF 头，兼容 204 No Content 空响应', async () => {
    const calls = installFetch(() => new Response(null, { status: 204 }));
    await expect(deleteMemoryEvent('mem/1')).resolves.toBeUndefined();
    expect(calls[0].method).toBe('DELETE');
    expect(calls[0].url).toBe('/api/v1/memory/events/mem%2F1');
    expect(calls[0].headers['X-XSRF-TOKEN']).toBe('csrf-token');
    expect(calls[0].headers['Content-Type']).toBeUndefined();
    expect(calls[0].body).toBeNull();
  });

  it('2.0 核心端点（全局日历、微步粉碎、巡检告警）按契约路径与方法请求', async () => {
    const calls = installFetch((call) => {
      if (call.url.startsWith('/api/v1/calendar/global')) {
        return json({
          from: '2027-01-01',
          to: '2027-01-31',
          timezone: 'Asia/Shanghai',
          goals: [],
          items: [],
          weeklyPortfolioLoad: [],
        });
      }
      if (call.url.endsWith('/friction-break')) {
        return json({
          taskId: 'task/2',
          goalId: 'goal-1',
          diagnosis: '已拆解为 5 分钟启动步',
          microSteps: [{ title: '写最小复现', plannedMinutes: 5, completionCriteria: '可运行' }],
          proposalId: 'prop-9',
        });
      }
      if (call.url.startsWith('/api/v1/assistant/patrol/alerts?')) {
        return json({ generatedAt: '2027-01-02T00:00:00Z', ranTick: true, items: [] });
      }
      if (call.url.endsWith('/dismiss')) {
        return json({
          alertId: 'a/1',
          goalId: null,
          ruleCode: 'STALE_GOAL',
          severity: 'info',
          title: '已忽略',
          summary: '',
          suggestedAction: { type: 'plan_review', payload: {} },
          status: 'DISMISSED',
          createdAt: '2027-01-02T00:00:00Z',
        });
      }
      return json({});
    });

    const calendar = await getGlobalCalendar('2027-01-01', '2027-01-31');
    expect(calendar.timezone).toBe('Asia/Shanghai');

    const friction = await breakTaskFriction('task/2', { reason: '外键冲突', createProposal: true });
    expect(friction.proposalId).toBe('prop-9');
    expect(friction.microSteps[0].plannedMinutes).toBe(5);

    const alerts = await getPatrolAlerts(true);
    expect(alerts.ranTick).toBe(true);

    const dismissed = await dismissPatrolAlert('a/1');
    expect(dismissed.status).toBe('DISMISSED');

    expect(calls[0]).toMatchObject({
      method: 'GET',
      url: '/api/v1/calendar/global?from=2027-01-01&to=2027-01-31',
    });
    expect(calls[0].headers['X-XSRF-TOKEN']).toBeUndefined();
    expect(calls[1]).toMatchObject({
      method: 'POST',
      url: '/api/v1/tasks/task%2F2/friction-break',
    });
    expect(calls[1].headers['X-XSRF-TOKEN']).toBe('csrf-token');
    expect(calls[2]).toMatchObject({
      method: 'GET',
      url: '/api/v1/assistant/patrol/alerts?tick=true',
    });
    expect(calls[3]).toMatchObject({
      method: 'POST',
      url: '/api/v1/assistant/patrol/alerts/a%2F1/dismiss',
    });
    expect(calls[3].headers['X-XSRF-TOKEN']).toBe('csrf-token');
  });

  it('后端未合并返回 404 时平滑回退至动态 mock20 数据，且绝不含过时 2026-12 日期', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2028-05-15T10:00:00+08:00'));
    resetMock20State();
    installFetch(() => new Response(JSON.stringify({ detail: 'Not Found' }), { status: 404 }));

    const calendar = await getGlobalCalendar(isoOffsetDays(-5), isoOffsetDays(20));
    expect(calendar.goals.length).toBeGreaterThanOrEqual(3);
    expect(calendar.items.some((item) => item.dueDate === '2028-05-15')).toBe(true);
    expect(calendar.weeklyPortfolioLoad.length).toBeGreaterThan(0);

    const frictionPreview = await breakTaskFriction('task-2', { reason: '降级脚本报错', createProposal: false });
    expect(frictionPreview.microSteps[0].plannedMinutes).toBe(5);
    expect(frictionPreview.proposalId).toBeNull();

    const frictionWithProposal = await breakTaskFriction('task-2', { reason: '降级脚本报错', createProposal: true });
    expect(frictionWithProposal.proposalId).toBeTruthy();

    const paretoInfeasible = await simulatePareto('goal-python-fastapi', { weeklyAvailableMinutes: 120 });
    expect(paretoInfeasible.solverStatus).toBe('INFEASIBLE');
    expect(paretoInfeasible.conflict?.minimal).toBe(true);

    const relaxKey = paretoInfeasible.conflict!.counterfactuals[0].relaxedAssumptions;
    const paretoSolved = await simulatePareto('goal-python-fastapi', {
      weeklyAvailableMinutes: 120,
      relaxedAssumptions: relaxKey,
    });
    expect(paretoSolved.solverStatus).toBe('OPTIMAL');
    expect(paretoSolved.variants.length).toBeGreaterThanOrEqual(3);

    const simProposal = await createProposalFromSimulation('goal-python-fastapi', {
      sourceVersion: paretoSolved.sourceVersion,
      variantKey: 'balanced',
      summary: '沙盘均衡方案',
      tasks: paretoSolved.variants[1].tasks,
    });
    expect(simProposal.status).toBe('PENDING_REVIEW');

    const timeline = await getGoalTimeline('goal-python-fastapi');
    const snapshot = await getGoalTimelineSnapshot('goal-python-fastapi', 2);
    const rollback = await createRollbackProposal('goal-python-fastapi', 2);
    const rebase = await getProposalRebasePreview('prop-1');
    const profile = await getCognitiveProfile();
    const wechatStatus = await getWechatStatus();
    const bindCode = await createWechatBindCode({ mode: 'ILINK' });
    const wechatReply = await simulateWechatMessage({ text: '帮我把明天的任务拆成5分钟起步' });
    const ingested = await ingestTelemetry({
      source: 'github',
      externalEventId: 'gh_ext_01',
      title: 'feat: 新增单测',
      summary: '+80 lines',
      observedMinutes: 30,
    });
    const sampled = await simulateTelemetrySample('wakatime', 'goal-python-fastapi');
    const pendingList = await listPendingTelemetry('PENDING');
    const confirmedTel = await confirmTelemetryRecord(ingested.recordId, { action: 'confirm_log', minutes: 35 });
    const dueBefore = await getDueReviewCards();
    const createdCard = await createReviewCard({
      goalId: 'goal-python-fastapi',
      front: '什么是幂等键？',
      back: '相同请求重放返回同一结果',
    });
    const graded = await gradeReviewCard(createdCard.cardId, { quality: 5 });

    expect(rollback.diffs.some((d) => d.operation === 'KEEP')).toBe(true);
    expect(rebase.conflicts.length).toBeGreaterThan(0);
    expect(profile.energyCurve24h).toHaveLength(24);
    expect(bindCode.status).toBe('WAITING_SCAN');
    expect(wechatReply.intent).toBe('friction_break');
    expect(sampled.status).toBe('PENDING');
    expect(pendingList.items.length).toBeGreaterThan(0);
    expect(confirmedTel.status).toBe('CONFIRMED');
    expect(dueBefore.dueCount).toBeGreaterThan(0);
    expect(graded.intervalDays).toBeGreaterThanOrEqual(1);
    expect(graded.nextDueDate).toBe('2028-05-16');

    const allPayloads = JSON.stringify({
      calendar,
      frictionWithProposal,
      paretoInfeasible,
      paretoSolved,
      simProposal,
      timeline,
      snapshot,
      rollback,
      rebase,
      profile,
      wechatStatus,
      bindCode,
      wechatReply,
      ingested,
      sampled,
      pendingList,
      confirmedTel,
      dueBefore,
      createdCard,
      graded,
    });
    expect(allPayloads).toContain('2028-05-15');
    expect(allPayloads).not.toMatch(/2026-12/);
  });

  it('404 回退模式下巡检忽略与记忆增删支持真实内存态联动', async () => {
    installFetch(() => new Response(null, { status: 404 }));

    const alertsBefore = await getPatrolAlerts(true);
    expect(alertsBefore.items.length).toBeGreaterThan(0);
    const firstAlertId = alertsBefore.items[0].alertId;

    const dismissed = await dismissPatrolAlert(firstAlertId);
    expect(dismissed.status).toBe('DISMISSED');

    const alertsAfter = await getPatrolAlerts(false);
    expect(alertsAfter.items.some((a) => a.alertId === firstAlertId)).toBe(false);

    const ran = await runPatrol();
    expect(ran.ranTick).toBe(true);

    const graphBefore = await getMemoryGraph();
    const created = await createMemoryEvent({
      kind: 'PREFERENCE',
      content: '夜间 22:00 后不再安排新编码任务',
      tags: ['节奏偏好', '黄金时段'],
    });
    const graphAfterCreate = await getMemoryGraph();
    expect(graphAfterCreate.nodes.length).toBe(graphBefore.nodes.length + 1);
    expect(graphAfterCreate.nodes.some((n) => n.memoryId === created.memoryId)).toBe(true);

    await deleteMemoryEvent(created.memoryId);
    const graphAfterDelete = await getMemoryGraph();
    expect(graphAfterDelete.nodes.length).toBe(graphBefore.nodes.length);
    expect(graphAfterDelete.nodes.some((n) => n.memoryId === created.memoryId)).toBe(false);
  });

  it('501 或网络不可达回退 mock20，但 401/409/500 业务与鉴权错误不吞掉', async () => {
    installFetch(() => new Response(null, { status: 501 }));
    const profile501 = await getCognitiveProfile();
    expect(profile501.optimismRatio).toBeGreaterThan(1);

    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }));
    const calendarOffline = await getGlobalCalendar('', '');
    expect(calendarOffline.items.length).toBeGreaterThan(0);

    installFetch(() =>
      json({ error: { code: 'UNAUTHENTICATED', message: '登录已过期' } }, 401),
    );
    await expect(getPatrolAlerts(true)).rejects.toMatchObject({
      name: 'HttpError',
      status: 401,
      code: 'UNAUTHENTICATED',
    });

    installFetch(() =>
      json({ error: { code: 'SOURCE_VERSION_CONFLICT', message: '版本冲突' } }, 409),
    );
    await expect(
      createProposalFromSimulation('goal-1', {
        sourceVersion: 'sv-1',
        variantKey: 'balanced',
        summary: 'test',
        tasks: [],
      }),
    ).rejects.toMatchObject({
      name: 'HttpError',
      status: 409,
      code: 'SOURCE_VERSION_CONFLICT',
    });
  });
});

describe('GoalRoute 3.0 Round 3 (§6) 推理深度、夜间复盘方法卡、根路径 A2A/MCP 与主动心跳', () => {
  it('§6.1 simulatePareto 传递 reasoningDepth，且 mock 按 fast/balanced/deep 输出 1/3/5 轮验证轨迹', async () => {
    const calls = installFetch(() =>
      json({
        goalId: 'goal-1',
        sourceVersion: 'sv-7',
        solverStatus: 'OPTIMAL',
        solveTimeMs: 48,
        optimalityGap: 0,
        weeklyCapacityMinutes: 240,
        calibrationApplied: true,
        optimismRatio: 1.38,
        weeklyLoad: [],
        bindingConstraints: [],
        conflict: null,
        variants: [],
        verificationTrace: {
          depth: 'deep',
          roundsRun: 5,
          scoreProgression: [64, 74, 83, 90, 95],
          challengerFindings: [{ round: 1, scenario: '周三容量尖峰', issue: '容量接近上限', fix: '错峰顺延' }],
          constraintProofs: [{ rule: 'COMPLETED_IMMUTABLE', status: 'verified', checkedCount: 3 }],
          musSteps: ['初始硬约束 12 条', '无需删减约束'],
        },
      }),
    );

    const res = await simulatePareto('goal-1', {
      weeklyAvailableMinutes: 240,
      reasoningDepth: 'deep',
    });
    expect(calls[0].url).toBe('/api/v1/goals/goal-1/simulate-pareto');
    expect(JSON.parse(calls[0].body!)).toMatchObject({ reasoningDepth: 'deep' });
    expect(res.verificationTrace?.depth).toBe('deep');
    expect(res.verificationTrace?.roundsRun).toBe(5);

    const fastMock = buildMockParetoSimulation('goal-1', { reasoningDepth: 'fast' });
    const balancedMock = buildMockParetoSimulation('goal-1', { reasoningDepth: 'balanced' });
    const deepMock = buildMockParetoSimulation('goal-1', { reasoningDepth: 'deep' });
    expect(fastMock.verificationTrace?.roundsRun).toBe(1);
    expect(fastMock.verificationTrace?.scoreProgression).toHaveLength(1);
    expect(fastMock.verificationTrace?.challengerFindings).toHaveLength(1);
    expect(balancedMock.verificationTrace?.roundsRun).toBe(3);
    expect(balancedMock.verificationTrace?.scoreProgression).toHaveLength(3);
    expect(balancedMock.verificationTrace?.challengerFindings).toHaveLength(3);
    expect(deepMock.verificationTrace?.roundsRun).toBe(5);
    expect(deepMock.verificationTrace?.scoreProgression).toHaveLength(5);
    expect(deepMock.verificationTrace?.challengerFindings).toHaveLength(5);
    expect(deepMock.verificationTrace?.constraintProofs.some((p) => p.rule === 'COMPLETED_IMMUTABLE')).toBe(true);
  });

  it('§6.2 夜间复盘整理与个人方法卡全部端点按契约路径、方法与 CSRF 规则请求', async () => {
    const calls = installFetch((call) => {
      if (call.url === '/api/v1/assistant/dream-consolidate') {
        return json({
          durationMs: 39,
          optimismRatio: 1.36,
          consolidatedMemories: 3,
          supersededMemories: 1,
          morningBrief: '晨间摘要已生成',
          distilledSkills: [],
        });
      }
      if (call.url === '/api/v1/assistant/skills' && call.method === 'GET') {
        return json({ items: [] });
      }
      if (call.url === '/api/v1/assistant/skills/skill%2F1' && call.method === 'PATCH') {
        return json({
          skillId: 'skill/1',
          slug: 'morning-deep-work',
          title: '更新标题',
          triggerCondition: '上午',
          strategy: '专注 90m',
          markdownBody: '正文',
          enabled: false,
          confidence: 0.9,
          sourceLogCount: 5,
          updatedAt: '2027-01-02T00:00:00Z',
        });
      }
      if (call.url === '/api/v1/assistant/skills/skill%2F1' && call.method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      return json({});
    });

    const dream = await triggerDreamConsolidate();
    expect(dream.optimismRatio).toBe(1.36);

    const list = await listPersonalSkills();
    expect(list.items).toEqual([]);

    const updated = await updatePersonalSkill('skill/1', { enabled: false, title: '更新标题' });
    expect(updated.enabled).toBe(false);

    await expect(deletePersonalSkill('skill/1')).resolves.toBeUndefined();

    expect(calls[0]).toMatchObject({ method: 'POST', url: '/api/v1/assistant/dream-consolidate' });
    expect(calls[0].headers['X-XSRF-TOKEN']).toBe('csrf-token');
    expect(calls[1]).toMatchObject({ method: 'GET', url: '/api/v1/assistant/skills' });
    expect(calls[1].headers['X-XSRF-TOKEN']).toBeUndefined();
    expect(calls[2]).toMatchObject({ method: 'PATCH', url: '/api/v1/assistant/skills/skill%2F1' });
    expect(calls[2].headers['X-XSRF-TOKEN']).toBe('csrf-token');
    expect(JSON.parse(calls[2].body!)).toEqual({ enabled: false, title: '更新标题' });
    expect(calls[3]).toMatchObject({ method: 'DELETE', url: '/api/v1/assistant/skills/skill%2F1' });
    expect(calls[3].headers['X-XSRF-TOKEN']).toBe('csrf-token');
  });

  it('§6.3 根路径请求 (/.well-known/agent.json, /mcp) 不带 /api/v1 前缀，且 /mcp 支持 X-MCP-Token 与会话模式', async () => {
    const calls = installFetch((call) => {
      if (call.url === '/.well-known/agent.json') {
        return json({
          name: 'GoalRoute Personal Execution OS',
          version: '3.0.0',
          protocol: 'a2a/1.0',
          mcpEndpoint: '/mcp',
          capabilities: ['mcp-jsonrpc-2.0'],
          skills: [],
        });
      }
      if (call.url === '/mcp') {
        return json({
          jsonrpc: '2.0',
          id: 1,
          result: { tools: [{ name: 'get_today_focus' }] },
        });
      }
      if (call.url === '/api/v1/integrations/mcp/manifest') {
        return json({
          serverName: 'GoalRoute Personal Execution OS',
          version: '3.0.0',
          protocolVersion: '2025-03-26',
          mcpEndpoint: '/mcp',
          agentCardEndpoint: '/.well-known/agent.json',
          authModes: ['cookie', 'X-MCP-Token'],
          status: 'ready',
          tools: [],
          clientSnippets: [],
        });
      }
      if (call.url === '/api/v1/channels/heartbeat/dispatch') {
        return json({
          dispatched: true,
          alertCount: 2,
          wechatMessage: {
            id: 'wx-hb-1',
            direction: 'out',
            text: '主动巡检推送',
            proposalId: null,
            createdAt: '2027-01-02T00:00:00Z',
          },
          brief: '发现 2 条提醒',
        });
      }
      return json({});
    });

    const card = await getAgentDiscoveryCard();
    expect(card.protocol).toBe('a2a/1.0');
    expect(card.mcpEndpoint).toBe('/mcp');

    // 带 X-MCP-Token：根路径 /mcp，携带 X-MCP-Token，且无需额外触发 CSRF
    document.cookie = 'XSRF-TOKEN=; Max-Age=0; path=/';
    const rpcWithToken = await callMcpRpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, 'secret-mcp-token');
    expect(rpcWithToken.result).toBeTruthy();

    // 不带 token：走会话 Cookie + CSRF
    document.cookie = 'XSRF-TOKEN=csrf-token; path=/';
    await callMcpRpc({ id: 2, method: 'initialize' });

    const manifest = await getMcpManifest();
    expect(manifest.mcpEndpoint).toBe('/mcp');

    const heartbeat = await dispatchWechatHeartbeat();
    expect(heartbeat.dispatched).toBe(true);
    expect(heartbeat.alertCount).toBe(2);

    expect(calls[0]).toMatchObject({ method: 'GET', url: '/.well-known/agent.json' });
    expect(calls[0].headers['X-XSRF-TOKEN']).toBeUndefined();
    expect(calls[1]).toMatchObject({ method: 'POST', url: '/mcp' });
    expect(calls[1].headers['X-MCP-Token']).toBe('secret-mcp-token');
    expect(calls[1].headers['X-XSRF-TOKEN']).toBeUndefined();
    expect(JSON.parse(calls[1].body!)).toEqual({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    expect(calls[2]).toMatchObject({ method: 'POST', url: '/mcp' });
    expect(calls[2].headers['X-MCP-Token']).toBeUndefined();
    expect(calls[2].headers['X-XSRF-TOKEN']).toBe('csrf-token');
    expect(JSON.parse(calls[2].body!)).toEqual({ jsonrpc: '2.0', id: 2, method: 'initialize' });
    expect(calls[3]).toMatchObject({ method: 'GET', url: '/api/v1/integrations/mcp/manifest' });
    expect(calls[4]).toMatchObject({ method: 'POST', url: '/api/v1/channels/heartbeat/dispatch' });
    expect(calls[4].headers['X-XSRF-TOKEN']).toBe('csrf-token');
  });

  it('§6 全部新端点在后端返回 404 时平滑回退至动态内存态 mock20（无过时日期，且不吞掉 401/403）', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2028-06-20T09:30:00+08:00'));
    resetMock20State();
    installFetch(() => new Response(JSON.stringify({ detail: 'Not Found' }), { status: 404 }));

    // §6.1
    const paretoDeep = await simulatePareto('goal-python-fastapi', {
      weeklyAvailableMinutes: 240,
      reasoningDepth: 'deep',
    });
    expect(paretoDeep.verificationTrace?.depth).toBe('deep');
    expect(paretoDeep.verificationTrace?.roundsRun).toBe(5);

    // §6.2 内存态方法卡 CRUD + 一键夜间整理
    const skillsInitial = await listPersonalSkills();
    expect(skillsInitial.items.length).toBeGreaterThanOrEqual(3);
    const firstSkill = skillsInitial.items[0];

    const toggled = await updatePersonalSkill(firstSkill.skillId, {
      enabled: !firstSkill.enabled,
      title: '自定义护盾策略',
    });
    expect(toggled.enabled).toBe(!firstSkill.enabled);
    expect(toggled.title).toBe('自定义护盾策略');

    const dream = await triggerDreamConsolidate();
    expect(dream.distilledSkills.length).toBeGreaterThanOrEqual(1);
    expect(dream.morningBrief).toContain('2028-06-20');

    const skillsAfterDream = await listPersonalSkills();
    expect(skillsAfterDream.items.length).toBe(skillsInitial.items.length + 1);

    await deletePersonalSkill(firstSkill.skillId);
    const skillsAfterDelete = await listPersonalSkills();
    expect(skillsAfterDelete.items.some((s) => s.skillId === firstSkill.skillId)).toBe(false);

    // §6.3 A2A Card + MCP Manifest + MCP RPC + 心跳推微信（同步写入微信消息流）
    const card = await getAgentDiscoveryCard();
    expect(card.protocol).toBe('a2a/1.0');
    expect(card.mcpEndpoint).toBe('/mcp');
    expect(card.skills.length).toBeGreaterThanOrEqual(3);

    const manifest = await getMcpManifest();
    expect(manifest.tools.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        'get_today_focus',
        'get_cognitive_profile',
        'list_patrol_alerts',
        'simulate_replan',
        'create_friction_break_proposal',
      ]),
    );
    expect(manifest.clientSnippets.map((s) => s.client)).toEqual(
      expect.arrayContaining(['cursor', 'claude_desktop', 'openclaw']),
    );

    const rpcInit = await callMcpRpc({ id: 10, method: 'initialize' });
    expect(rpcInit.result?.protocolVersion).toBeTruthy();

    const rpcList = await callMcpRpc({ id: 11, method: 'tools/list' });
    expect(Array.isArray(rpcList.result?.tools)).toBe(true);

    const rpcCall = await callMcpRpc({
      id: 12,
      method: 'tools/call',
      params: { name: 'create_friction_break_proposal', arguments: { taskId: 'task-2' } },
    });
    expect(rpcCall.error).toBeUndefined();
    expect(rpcCall.result?.isError).toBe(false);

    const wechatBefore = await getWechatStatus();
    const heartbeat = await dispatchWechatHeartbeat();
    expect(heartbeat.dispatched).toBe(true);
    expect(heartbeat.alertCount).toBeGreaterThan(0);
    const wechatAfter = await getWechatStatus();
    expect(wechatAfter.recentMessages.length).toBe(wechatBefore.recentMessages.length + 1);
    expect(wechatAfter.recentMessages.at(-1)?.id).toBe(heartbeat.wechatMessage.id);

    const serialized = JSON.stringify({
      paretoDeep,
      dream,
      skillsAfterDelete,
      card,
      manifest,
      rpcInit,
      rpcList,
      rpcCall,
      heartbeat,
    });
    expect(serialized).toContain('2028-06-20');
    expect(serialized).not.toMatch(/2026-12/);

    // 401/403 不被吞掉
    installFetch(() =>
      json({ error: { code: 'FORBIDDEN', message: '无效 MCP 令牌' } }, 403),
    );
    await expect(callMcpRpc({ id: 99, method: 'tools/list' }, 'bad-token')).rejects.toMatchObject({
      name: 'HttpError',
      status: 403,
      code: 'FORBIDDEN',
    });
  });
});
