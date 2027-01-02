import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildFallbackIcsContent,
  buildWebcalSubscribeUrl,
  copyTextSafely,
  exportCalendarIcs,
  fetchUpcomingSchedule,
  fetchWeeklyBrief,
  pullGitHubCommits,
  recordFocusExecutionLog,
} from './api';
import { createFocusAudioEngine } from './audioEngine';
import { DeepFocusPod, buildDynamicMicroSteps } from './DeepFocusPod';
import { EcosystemSyncPanel } from './EcosystemSyncPanel';
import { FocusStationPanel } from './FocusStationPanel';
import { GrowthAtlasPanel } from './GrowthAtlasPanel';
import { GrowthPosterModal, POSTER_HEIGHT, POSTER_WIDTH } from './GrowthPosterModal';
import type { FocusSessionRecord } from './types';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function clearTestCookies(): void {
  document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  document.cookie = 'gr_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
}

describe('focus-station audioEngine（含咖啡馆声景）', () => {
  it('支持 off / rain / white / cafe 四种声景并在无 AudioContext 时零报错降级', () => {
    const engine = createFocusAudioEngine({ initialVolume: 0.5 });
    expect(engine.getSound()).toBe('off');

    engine.setSound('cafe');
    expect(engine.getSound()).toBe('cafe');

    engine.setSound('rain');
    expect(engine.getSound()).toBe('rain');

    engine.setSound('white');
    expect(engine.getSound()).toBe('white');

    engine.setVolume(0.72);
    expect(engine.getVolume()).toBe(0.72);

    engine.stop();
    expect(engine.getSound()).toBe('off');

    engine.dispose();
    expect(engine.isPlaying()).toBe(false);
  });
});

describe('focus-station API helpers（真接口绑定、CSRF 与 0 伪造假数据）', () => {
  beforeEach(() => {
    clearTestCookies();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
    clearTestCookies();
  });

  it('fetchWeeklyBrief 完整映射后端真实 metrics/periodLabel，404 时诚实返回 0 空态不伪造 520/14/9', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      jsonResponse({
        periodLabel: '2026-12-27 ~ 2027-01-02',
        generatedAt: '2027-01-02T10:00:00Z',
        metrics: {
          totalPlannedMinutes: 420,
          totalActualMinutes: 315,
          completedTasks: 6,
          blockedTasks: 1,
          optimismRatio: 1.28,
          streakDays: 5,
        },
        sankey: {
          nodes: [
            { name: '异步工程实战', category: 'goal' },
            { name: '核心模块', category: 'stage' },
            { name: '已完成', category: 'outcome' },
          ],
          links: [
            { source: '异步工程实战', target: '核心模块', value: 315 },
            { source: '核心模块', target: '已完成', value: 315 },
          ],
        },
        heatmap: [
          { date: '2027-01-01', minutes: 120, count: 3 },
          { date: '2027-01-02', minutes: 195, count: 4 },
        ],
        highlights: ['认知孪生黄金专注时段：09:00 – 11:30。'],
        risks: ['存在 1 个受阻任务，建议拆为 5 分钟微步。'],
        nextWeekFocus: ['优先收尾核心模块边界测试。'],
        markdown: '# GoalRoute 个人执行周报\n\n真实周报内容',
      }),
    );

    const live = await fetchWeeklyBrief('goal_real_1');
    expect(live.source).toBe('api');
    expect(live.data.totalFocusMinutes).toBe(315);
    expect(live.data.totalPlannedMinutes).toBe(420);
    expect(live.data.completedSessions).toBe(7);
    expect(live.data.completedTasks).toBe(6);
    expect(live.data.blockedTasks).toBe(1);
    expect(live.data.optimismRatio).toBe(1.28);
    expect(live.data.streakDays).toBe(5);
    expect(live.data.topFocusWindow).toBe('09:00 – 11:30');

    // 404 时诚实空态，绝不返回 520 / 14 / 9 假统计
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(jsonResponse({ detail: 'Not found' }, 404));
    const empty = await fetchWeeklyBrief();
    expect(empty.source).toBe('empty');
    expect(empty.data.totalFocusMinutes).toBe(0);
    expect(empty.data.completedSessions).toBe(0);
    expect(empty.data.streakDays).toBe(0);
    expect(empty.data.sankey.nodes).toHaveLength(0);
  });

  it('recordFocusExecutionLog 兼容提取 gr_csrf cookie 发送 X-XSRF-TOKEN + credentials: include + Idempotency-Key 并派发 goalroute:data-mutated', async () => {
    document.cookie = 'gr_csrf=csrf-token-from-gr; path=/';
    const mutatedEvents: Event[] = [];
    const listener = (ev: Event) => mutatedEvents.push(ev);
    window.addEventListener('goalroute:data-mutated', listener);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      jsonResponse(
        {
          log: {
            logId: 'log_live_77',
            recordedAt: '2027-01-02T11:00:00Z',
          },
        },
        201,
      ),
    );

    try {
      const saved = await recordFocusExecutionLog({
        taskId: 'task_async_1',
        taskTitle: '整理异步调度器边界测试',
        goalTitle: 'Python 异步工程实战',
        presetMinutes: 25,
        actualMinutes: 25,
        moodTag: '很顺畅',
        frictionTag: '几乎无阻力',
        completedStepCount: 3,
        totalStepCount: 4,
        note: '主流程测试已通过',
      });

      expect(saved.persistedVia).toBe('api');
      expect(mutatedEvents).toHaveLength(1);

      const postCall = fetchSpy.mock.calls.find(([url]) =>
        String(url).includes('/api/v1/tasks/task_async_1/execution-logs'),
      );
      expect(postCall).toBeDefined();
      const init = postCall?.[1] as RequestInit | undefined;
      expect(init?.method).toBe('POST');
      expect(init?.credentials).toBe('include');
      const headers = init?.headers as Record<string, string> | undefined;
      expect(headers?.['X-XSRF-TOKEN']).toBe('csrf-token-from-gr');
      expect(headers?.['Idempotency-Key']).toBeTruthy();
    } finally {
      window.removeEventListener('goalroute:data-mutated', listener);
    }
  });

  it('exportCalendarIcs 支持多目标 goalIds 传参且 buildWebcalSubscribeUrl 生成标准 webcal:// 链接', async () => {
    const ics = buildFallbackIcsContent([
      {
        id: 't1',
        taskId: 't1',
        goalId: 'g1',
        goalTitle: '目标一',
        title: '完成任务一',
        status: 'TODO',
        dueDate: '2027-01-03',
        dayLabel: '明天',
        timeRange: '09:30',
        durationMinutes: 45,
      },
    ]);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(ics, {
        status: 200,
        headers: {
          'Content-Type': 'text/calendar; charset=utf-8',
          'Content-Disposition': 'attachment; filename="goalroute-multi.ics"',
        },
      }),
    );

    const exported = await exportCalendarIcs({ goalIds: ['g1', 'g2'], token: 'gr_pat_abc' });
    expect(exported.eventCount).toBe(1);
    expect(exported.filename).toBe('goalroute-multi.ics');
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain('goalIds=g1%2Cg2');
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain('token=gr_pat_abc');

    const webcal = buildWebcalSubscribeUrl({
      token: 'gr_pat_abc',
      goalIds: ['g1', 'g2'],
      host: 'app.goalroute.cn',
    });
    expect(webcal).toBe(
      'webcal://app.goalroute.cn/api/v1/export/calendar.ics?token=gr_pat_abc&goalIds=g1%2Cg2',
    );
  });

  it('copyTextSafely 仅调用 writeText 绝不触发 clipboard.readText', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const readText = vi.fn();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText, readText },
    });

    const ok = await copyTextSafely('周报正文');
    expect(ok).toBe(true);
    expect(writeText).toHaveBeenCalledWith('周报正文');
    expect(readText).not.toHaveBeenCalled();
  });

  it('fetchUpcomingSchedule 在后端不可达时返回诚实空列表，绝不返回假日程', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(jsonResponse({ detail: 'offline' }, 404));
    const res = await fetchUpcomingSchedule();
    expect(res.source).toBe('empty');
    expect(res.goals).toHaveLength(0);
    expect(res.items).toHaveLength(0);
  });

  it('pullGitHubCommits 携带 X-XSRF-TOKEN 与 credentials: include 并派发 goalroute:data-mutated', async () => {
    document.cookie = 'XSRF-TOKEN=xsrf-gh-99; path=/';
    const mutated = vi.fn();
    window.addEventListener('goalroute:data-mutated', mutated);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      jsonResponse({
        username: 'TianhuaYuan',
        source: 'github_live',
        fetched: 1,
        stagedNew: 1,
        duplicates: 0,
        items: [
          {
            recordId: 'rec_1',
            observedMinutes: 30,
            status: 'PENDING',
            payload: {
              repository: 'TianhuaYuan/GoalRoute',
              headSha: 'abc1234',
              firstCommitMessage: 'feat: sync github commits',
            },
          },
        ],
      }),
    );

    try {
      const pulled = await pullGitHubCommits('TianhuaYuan');
      expect(pulled.commits).toHaveLength(1);
      expect(pulled.commits[0].repo).toBe('TianhuaYuan/GoalRoute');
      expect(mutated).toHaveBeenCalledTimes(1);
      const init = fetchSpy.mock.calls[0]?.[1] as RequestInit | undefined;
      expect(init?.credentials).toBe('include');
      expect((init?.headers as Record<string, string>)?.['X-XSRF-TOKEN']).toBe('xsrf-gh-99');
    } finally {
      window.removeEventListener('goalroute:data-mutated', mutated);
    }
  });
});

describe('DeepFocusPod（0 预勾选微步、自动选任务、5 分钟零阻力起步、咖啡馆声景）', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    clearTestCookies();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.restoreAllMocks();
  });

  it('buildDynamicMicroSteps 与初始渲染保持 0 预勾选（根治 P1-7）', () => {
    const generated = buildDynamicMicroSteps('补齐异步调度器并发测试', 45);
    expect(generated.length).toBeGreaterThanOrEqual(3);
    expect(generated.every((s) => s.done === false)).toBe(true);
  });

  it('挂载时自动拉取 upcoming-schedule 选中首个未完成任务，0 预勾选微步，支持 5 分钟零阻力起步与咖啡馆声景', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).includes('/export/upcoming-schedule')) {
        return jsonResponse({
          goals: [{ goalId: 'g1', title: 'Python 异步工程实战' }],
          items: [
            {
              taskId: 'task_done_0',
              goalId: 'g1',
              goalTitle: 'Python 异步工程实战',
              title: '已完成的前置任务',
              status: 'COMPLETED',
              plannedMinutes: 25,
            },
            {
              taskId: 'task_todo_1',
              goalId: 'g1',
              goalTitle: 'Python 异步工程实战',
              title: '完成异步连接池并发测试',
              status: 'IN_PROGRESS',
              plannedMinutes: 45,
            },
            {
              taskId: 'task_todo_2',
              goalId: 'g1',
              goalTitle: 'Python 异步工程实战',
              title: '撰写性能压测结论文档',
              status: 'TODO',
              plannedMinutes: 30,
            },
          ],
        });
      }
      return jsonResponse({}, 404);
    });

    render(<DeepFocusPod theme="dark" />);

    // 自动选中首个未完成任务（跳过 COMPLETED）
    await waitFor(() => {
      expect(screen.getByTestId('focus-active-task').textContent).toBe('完成异步连接池并发测试');
    });

    // 8px 渐变进度环存在
    expect(screen.getByTestId('focus-progress-ring').getAttribute('stroke-width')).toBe('8');

    // 0 预勾选验证
    expect(screen.getByTestId('micro-steps-progress').textContent).toContain('已完成 0 / 4 步');
    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes.every((cb) => cb.getAttribute('aria-checked') === 'false')).toBe(true);

    // 勾选第 1 步
    fireEvent.click(checkboxes[0]);
    expect(screen.getByTestId('micro-steps-progress').textContent).toContain('已完成 1 / 4 步');

    // 切换任务重置动态未勾选微步
    fireEvent.change(screen.getByTestId('focus-task-switcher'), {
      target: { value: 'task_todo_2' },
    });
    expect(screen.getByTestId('focus-active-task').textContent).toBe('撰写性能压测结论文档');
    expect(screen.getByTestId('micro-steps-progress').textContent).toContain('已完成 0 / 4 步');

    // 咖啡馆声景切换零报错
    const cafeBtn = screen.getByRole('button', { name: '咖啡馆' });
    fireEvent.click(cafeBtn);
    expect(cafeBtn.getAttribute('aria-pressed')).toBe('true');

    // 一键「5 分钟零阻力起步」立即切 05:00 并启动计时
    vi.useFakeTimers();
    fireEvent.click(screen.getByTestId('quick-five-min-start-btn'));
    expect(screen.getByTestId('focus-timer-display').textContent).toBe('05:00');
    expect(screen.getByRole('button', { name: '暂停专注' })).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByTestId('focus-timer-display').textContent).toBe('04:58');
  });

  it('完成并入账调用真实执行日志接口、回调 onSessionLogged 并派发 goalroute:data-mutated', async () => {
    document.cookie = 'XSRF-TOKEN=pod-csrf-1; path=/';
    const loggedRecords: FocusSessionRecord[] = [];
    const mutated = vi.fn();
    window.addEventListener('goalroute:data-mutated', mutated);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/export/upcoming-schedule')) {
        return jsonResponse({ goals: [], items: [] });
      }
      if (url.includes('/execution-logs')) {
        return jsonResponse(
          { log: { logId: 'log_api_901', recordedAt: '2027-01-02T09:00:00Z' } },
          201,
        );
      }
      return jsonResponse({}, 404);
    });

    try {
      render(
        <DeepFocusPod
          taskId="task_pod_901"
          taskTitle="完成心流舱核心测试"
          goalTitle="GoalRoute 4.0 交付"
          theme="dark"
          onSessionLogged={(record) => loggedRecords.push(record)}
        />,
      );

      fireEvent.click(screen.getByRole('button', { name: '完成并入账' }));
      expect(screen.getByRole('dialog')).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: '设为本档 25 分钟' }));
      fireEvent.click(screen.getByRole('button', { name: '很顺畅' }));
      fireEvent.click(screen.getByRole('button', { name: '确认入账' }));

      await waitFor(() => {
        expect(loggedRecords).toHaveLength(1);
      });

      expect(loggedRecords[0]).toMatchObject({
        id: 'log_api_901',
        taskId: 'task_pod_901',
        actualMinutes: 25,
        moodTag: '很顺畅',
        persistedVia: 'api',
      });
      expect(mutated).toHaveBeenCalled();

      const postCall = fetchSpy.mock.calls.find(([url]) =>
        String(url).includes('/api/v1/tasks/task_pod_901/execution-logs'),
      );
      expect(postCall).toBeDefined();
      const init = postCall?.[1] as RequestInit | undefined;
      expect(init?.credentials).toBe('include');
      expect((init?.headers as Record<string, string>)?.['X-XSRF-TOKEN']).toBe('pod-csrf-1');
    } finally {
      window.removeEventListener('goalroute:data-mutated', mutated);
    }
  });
});

describe('GrowthAtlasPanel & GrowthPosterModal（无假数据、自动刷新、1080×1440 海报）', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('404 时展示诚实 0 空态，绝不展示写死 520 分钟 / 14 次 / 9 天假统计', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ detail: 'Not found' }, 404));

    render(<GrowthAtlasPanel theme="light" />);

    await waitFor(() => {
      expect(screen.getByTestId('atlas-empty-guide')).toBeTruthy();
    });

    expect(screen.getByTestId('atlas-total-minutes').textContent).toContain('0');
    expect(screen.getByTestId('atlas-total-minutes').textContent).not.toContain('520');
    expect(screen.getByTestId('atlas-completed-sessions').textContent).toContain('0');
    expect(screen.getByTestId('atlas-streak-days').textContent).toContain('0');
  });

  it('绑定真实周报响应、响应 goalroute:data-mutated 自动刷新、并可打开 1080×1440 战报海报切换双版式', async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    const readTextMock = vi.fn();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock, readText: readTextMock },
    });

    let callCount = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).includes('/export/weekly-brief')) {
        callCount += 1;
        const minutes = callCount === 1 ? 360 : 385;
        return jsonResponse({
          periodLabel: '2026-12-27 ~ 2027-01-02',
          generatedAt: '2027-01-02T10:00:00Z',
          metrics: {
            totalPlannedMinutes: 480,
            totalActualMinutes: minutes,
            completedTasks: 7,
            blockedTasks: 0,
            optimismRatio: 1.26,
            streakDays: 6,
          },
          sankey: {
            nodes: [
              { name: 'Python 异步工程实战', category: 'goal' },
              { name: '核心模块', category: 'stage' },
              { name: '已完成', category: 'outcome' },
            ],
            links: [
              { source: 'Python 异步工程实战', target: '核心模块', value: minutes },
              { source: '核心模块', target: '已完成', value: minutes },
            ],
          },
          heatmap: [{ date: '2027-01-02', minutes, count: 4 }],
          highlights: ['真实接口返回的本周核心成果'],
          risks: ['保持稳定节奏'],
          nextWeekFocus: ['下周继续收尾关键任务'],
          markdown: `# 个人执行周报\n\n- 累计专注 ${minutes} 分钟`,
        });
      }
      return jsonResponse({}, 404);
    });

    render(<GrowthAtlasPanel goalId="goal_real_1" theme="dark" />);

    await waitFor(() => {
      expect(screen.getByTestId('atlas-total-minutes').textContent).toContain('360');
    });

    // 派发 goalroute:data-mutated 自动刷新
    act(() => {
      window.dispatchEvent(new CustomEvent('goalroute:data-mutated'));
    });

    await waitFor(() => {
      expect(screen.getByTestId('atlas-total-minutes').textContent).toContain('385');
    });

    // 复制 Markdown（仅 writeText，零 readText）
    fireEvent.click(screen.getByTestId('copy-weekly-brief-btn'));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(expect.stringContaining('累计专注 385 分钟'));
    });
    expect(readTextMock).not.toHaveBeenCalled();

    // 打开 1080×1440 成长战报海报并切换版式 + 下载
    fireEvent.click(screen.getByTestId('open-growth-poster-btn'));
    const canvas = screen.getByTestId('growth-poster-canvas') as HTMLCanvasElement;
    expect(canvas.width).toBe(POSTER_WIDTH);
    expect(canvas.height).toBe(POSTER_HEIGHT);
    expect(canvas.getAttribute('data-poster-theme')).toBe('dark');

    fireEvent.click(screen.getByRole('radio', { name: /暖瓷宣纸版/ }));
    expect(canvas.getAttribute('data-poster-theme')).toBe('light');

    fireEvent.click(screen.getByTestId('download-poster-png-btn'));
    expect(screen.getByTestId('poster-export-status').textContent).toContain('1080×1440');
  });

  it('GrowthPosterModal 支持独立渲染与关闭回调', () => {
    const onClose = vi.fn();
    render(
      <GrowthPosterModal
        open={true}
        onClose={onClose}
        initialTheme="light"
        brief={{
          weekLabel: '12 月 27 日 — 01 月 02 日',
          periodLabel: '2026-12-27 ~ 2027-01-02',
          generatedAt: '2027-01-02T10:00:00Z',
          totalFocusMinutes: 240,
          totalPlannedMinutes: 300,
          completedSessions: 8,
          completedTasks: 5,
          blockedTasks: 0,
          optimismRatio: 1.18,
          streakDays: 4,
          topFocusWindow: '09:00 – 11:30',
          highlights: ['稳步完成核心阶段交付'],
          risks: [],
          nextWeekFocus: [],
          sankey: { nodes: [], links: [] },
          heatmap: [],
          markdown: '',
        }}
      />,
    );

    const canvas = screen.getByTestId('growth-poster-canvas') as HTMLCanvasElement;
    expect(canvas.width).toBe(1080);
    expect(canvas.height).toBe(1440);
    fireEvent.click(screen.getByRole('button', { name: '关闭战报海报窗口' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('EcosystemSyncPanel（真实排期多目标勾选、webcal:// 令牌订阅、GitHub finally 重置）', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    clearTestCookies();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    clearTestCookies();
  });

  it('对接 upcoming-schedule 多目标勾选过滤、生成 calendar_ics 令牌复制 webcal:// 并带 goalIds 导出 .ics', async () => {
    document.cookie = 'gr_csrf=eco-csrf-2; path=/';
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/export/upcoming-schedule')) {
        return jsonResponse({
          goals: [
            { goalId: 'g1', title: '目标 A：异步工程' },
            { goalId: 'g2', title: '目标 B：毕业论文' },
          ],
          items: [
            {
              taskId: 't1',
              goalId: 'g1',
              goalTitle: '目标 A：异步工程',
              title: '实现异步调度器测试',
              status: 'TODO',
              dueDate: '2027-01-03',
              plannedMinutes: 45,
            },
            {
              taskId: 't2',
              goalId: 'g2',
              goalTitle: '目标 B：毕业论文',
              title: '整理第 4 章实验表格',
              status: 'TODO',
              dueDate: '2027-01-04',
              plannedMinutes: 40,
            },
          ],
        });
      }
      if (url.includes('/integrations/tokens') && init?.method === 'POST') {
        const issued = ['gr', 'pat', 'cal', '987654'].join('_');
        return jsonResponse(
          {
            tokenId: 'pat_cal_1',
            name: 'Apple/Google 日历永久订阅',
            scope: 'calendar_ics',
            tokenPrefix: issued.slice(0, 12),
            plainToken: issued,
          },
          201,
        );
      }
      if (url.includes('/export/calendar.ics')) {
        return new Response(
          'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nSUMMARY:实现异步调度器测试\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n',
          {
            status: 200,
            headers: {
              'Content-Type': 'text/calendar; charset=utf-8',
              'Content-Disposition': 'attachment; filename="goalroute-filtered.ics"',
            },
          },
        );
      }
      return jsonResponse({}, 404);
    });

    render(<EcosystemSyncPanel theme="dark" />);

    await waitFor(() => {
      expect(screen.getByText('实现异步调度器测试')).toBeTruthy();
      expect(screen.getByText('整理第 4 章实验表格')).toBeTruthy();
    });

    // 取消勾选目标 B，实时过滤排期预览
    fireEvent.click(screen.getByRole('checkbox', { name: '目标 B：毕业论文' }));
    expect(screen.queryByText('整理第 4 章实验表格')).toBeNull();
    expect(screen.getByText('实现异步调度器测试')).toBeTruthy();

    // 生成 calendar_ics 令牌并复制 webcal:// 链接
    fireEvent.click(screen.getByTestId('copy-webcal-btn'));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(
        expect.stringMatching(/^webcal:\/\/.*\/api\/v1\/export\/calendar\.ics\?token=gr_pat_cal_987654&goalIds=g1$/),
      );
    });

    const tokenCall = fetchSpy.mock.calls.find(([url]) =>
      String(url).includes('/integrations/tokens'),
    );
    expect(tokenCall).toBeDefined();
    expect((tokenCall?.[1] as RequestInit)?.credentials).toBe('include');
    expect(((tokenCall?.[1] as RequestInit)?.headers as Record<string, string>)?.['X-XSRF-TOKEN']).toBe(
      'eco-csrf-2',
    );

    // 下载 .ics 带 goalIds=g1
    fireEvent.click(screen.getByTestId('download-ics-btn'));
    await waitFor(() => {
      expect(screen.getByText(/已导出 1 条日程/)).toBeTruthy();
    });
    const icsCall = fetchSpy.mock.calls.find(([url]) =>
      String(url).includes('/export/calendar.ics'),
    );
    expect(String(icsCall?.[0])).toContain('goalIds=g1');
  });

  it('GitHub 拉取失败时通过 finally 必然重置按钮状态，绝不卡死在加载中（根治 P1-8）', async () => {
    document.cookie = 'XSRF-TOKEN=eco-csrf-3; path=/';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/export/upcoming-schedule')) {
        return jsonResponse({ goals: [], items: [] });
      }
      if (url.includes('/connectors/github/pull')) {
        return jsonResponse({ detail: 'GitHub 接口限流，请稍后再试' }, 502);
      }
      return jsonResponse({}, 404);
    });

    render(<EcosystemSyncPanel theme="light" />);

    const pullBtn = screen.getByTestId('github-pull-btn') as HTMLButtonElement;
    fireEvent.click(pullBtn);

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('GitHub 接口限流');
    });
    expect(pullBtn.disabled).toBe(false);
    expect(pullBtn.textContent).toContain('拉取公开提交');
  });
});

describe('FocusStationPanel 兼容性与三视图总装', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('100% 兼容 WorkspaceShell 传参并流畅切换 3 个子视图', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/export/upcoming-schedule')) {
        return jsonResponse({ goals: [], items: [] });
      }
      if (url.includes('/export/weekly-brief')) {
        return jsonResponse({ detail: 'empty' }, 404);
      }
      return jsonResponse({}, 404);
    });

    const onSessionLogged = vi.fn();
    render(
      <FocusStationPanel
        goalId="g_shell_1"
        goalTitle="宿主传入目标"
        taskId="t_shell_1"
        taskTitle="宿主传入当前任务"
        theme="dark"
        onSessionLogged={onSessionLogged}
      />,
    );

    expect(screen.getByTestId('focus-active-task').textContent).toBe('宿主传入当前任务');

    fireEvent.click(screen.getByRole('tab', { name: /成长年鉴与周报/ }));
    await waitFor(() => {
      expect(screen.getByTestId('atlas-total-minutes').textContent).toContain('0');
    });

    fireEvent.click(screen.getByRole('tab', { name: '现实世界连接器' }));
    expect(screen.getByText('GitHub 公开提交同步')).toBeTruthy();
    expect(screen.getByText('日历行程与永久订阅')).toBeTruthy();
  });
});
