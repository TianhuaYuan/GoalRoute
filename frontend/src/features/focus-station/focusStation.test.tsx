import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildFallbackIcsContent,
  exportCalendarIcs,
  fetchWeeklyBrief,
  pullGitHubCommits,
  recordFocusExecutionLog,
} from './api';
import { DeepFocusPod } from './DeepFocusPod';
import { EcosystemSyncPanel } from './EcosystemSyncPanel';
import { FocusStationPanel } from './FocusStationPanel';
import { GrowthAtlasPanel } from './GrowthAtlasPanel';
import type { FocusSessionRecord } from './types';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('focus-station API helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
  });

  it('buildFallbackIcsContent 生成合法的 RFC 5545 VCALENDAR 内容', () => {
    const ics = buildFallbackIcsContent();
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('VERSION:2.0');
    expect(ics).toContain('BEGIN:VEVENT');
    expect(ics).toContain('END:VEVENT');
    expect(ics).toContain('END:VCALENDAR');
  });

  it('fetchWeeklyBrief 在 404 时平滑降级为完整 84 天热力与三层桑基图示例', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(jsonResponse({ detail: 'Not found' }, 404));

    const result = await fetchWeeklyBrief('goal_demo');
    expect(result.source).toBe('demo');
    expect(result.data.heatmap).toHaveLength(84);
    expect(result.data.sankey.nodes.length).toBeGreaterThanOrEqual(6);
    expect(result.data.sankey.links.length).toBeGreaterThanOrEqual(6);
    expect(result.data.markdown).toContain('# 个人执行周报');
  });

  it('recordFocusExecutionLog 发送带 Idempotency-Key 的真实请求并在 401 时平滑落本地', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/auth/csrf')) {
        return jsonResponse({ ok: true }, 200);
      }
      return jsonResponse({ error: { message: 'Unauthorized' } }, 401);
    });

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

    expect(saved.persistedVia).toBe('local');
    expect(saved.actualMinutes).toBe(25);
    const postCall = fetchSpy.mock.calls.find(([url]) =>
      String(url).includes('/api/v1/tasks/task_async_1/execution-logs'),
    );
    expect(postCall).toBeDefined();
    const init = postCall?.[1] as RequestInit | undefined;
    expect(init?.method).toBe('POST');
    const headers = init?.headers as Record<string, string> | undefined;
    expect(headers?.['Idempotency-Key']).toBeTruthy();
  });

  it('pullGitHubCommits 与 exportCalendarIcs 均兼容离线降级', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/auth/csrf')) {
        return jsonResponse({ ok: true }, 200);
      }
      if (url.includes('/connectors/github/pull')) {
        return jsonResponse({ detail: 'not implemented' }, 501);
      }
      if (url.includes('/export/calendar.ics')) {
        return new Response('Not found', { status: 404 });
      }
      return jsonResponse({}, 404);
    });

    const gh = await pullGitHubCommits('octocat');
    expect(gh.source).toBe('demo');
    expect(gh.username).toBe('octocat');
    expect(gh.commits.length).toBeGreaterThan(0);
    expect(gh.commits.every((item) => item.inboxStatus === 'pending')).toBe(true);

    const cal = await exportCalendarIcs();
    expect(cal.source).toBe('demo');
    expect(cal.eventCount).toBeGreaterThanOrEqual(3);
    expect(cal.icsContent).toContain('BEGIN:VCALENDAR');
  });
});

describe('DeepFocusPod', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.restoreAllMocks();
  });

  it('支持三档时长切换、开始/暂停计时、微步勾选与环境音安全降级', () => {
    vi.useFakeTimers();

    render(<DeepFocusPod theme="dark" />);

    const timerDisplay = screen.getByTestId('focus-timer-display');
    expect(timerDisplay.textContent).toBe('25:00');

    // 三档切换：5 分钟 -> 45 分钟 -> 25 分钟
    fireEvent.click(screen.getByRole('radio', { name: '5 分钟起步' }));
    expect(timerDisplay.textContent).toBe('05:00');

    fireEvent.click(screen.getByRole('radio', { name: '45 分钟心流' }));
    expect(timerDisplay.textContent).toBe('45:00');

    fireEvent.click(screen.getByRole('radio', { name: '25 分钟番茄' }));
    expect(timerDisplay.textContent).toBe('25:00');

    // 开始与暂停计时
    fireEvent.click(screen.getByRole('button', { name: '开始专注' }));
    expect(screen.getByRole('button', { name: '暂停专注' })).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(timerDisplay.textContent).toBe('24:57');

    fireEvent.click(screen.getByRole('button', { name: '暂停专注' }));
    expect(screen.getByRole('button', { name: '继续专注' })).toBeTruthy();

    // 勾选微步更新进度
    expect(screen.getByTestId('micro-steps-progress').textContent).toContain('已完成 1 / 4 步');
    const checkboxes = screen.getAllByRole('checkbox');
    fireEvent.click(checkboxes[1]);
    expect(screen.getByTestId('micro-steps-progress').textContent).toContain('已完成 2 / 4 步');

    // 环境音切档与音量调节在 jsdom 下零报错安全降级
    const rainBtn = screen.getByRole('button', { name: '细雨' });
    const whiteBtn = screen.getByRole('button', { name: '柔白噪' });
    const offBtn = screen.getByRole('button', { name: '静音' });

    fireEvent.click(rainBtn);
    expect(rainBtn.getAttribute('aria-pressed')).toBe('true');

    const volumeSlider = screen.getByLabelText('环境音音量');
    fireEvent.change(volumeSlider, { target: { value: '68' } });
    expect(screen.getByTestId('ambient-volume-percent').textContent).toBe('68%');

    fireEvent.click(whiteBtn);
    expect(whiteBtn.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(offBtn);
    expect(offBtn.getAttribute('aria-pressed')).toBe('true');
  });

  it('点击完成并入账弹出结算卡并触发真实执行日志请求与 onSessionLogged 回调', async () => {
    const loggedRecords: FocusSessionRecord[] = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/auth/csrf')) {
        return jsonResponse({ ok: true }, 200);
      }
      if (url.includes('/execution-logs')) {
        return jsonResponse(
          {
            log: {
              logId: 'log_api_901',
              recordedAt: '2027-01-02T09:00:00Z',
            },
          },
          201,
        );
      }
      return jsonResponse({}, 404);
    });

    render(
      <DeepFocusPod
        taskId="task_pod_901"
        taskTitle="完成心流舱核心测试"
        goalTitle="GoalRoute F5 交付"
        theme="dark"
        onSessionLogged={(record) => loggedRecords.push(record)}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '完成并入账' }));
    expect(screen.getByRole('dialog')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '设为本档 25 分钟' }));
    fireEvent.click(screen.getByRole('button', { name: '很顺畅' }));
    fireEvent.change(screen.getByLabelText('一句轻量复盘（选填）'), {
      target: { value: '呼吸节奏很稳，顺利收尾' },
    });

    fireEvent.click(screen.getByRole('button', { name: '确认入账' }));

    await waitFor(() => {
      expect(loggedRecords).toHaveLength(1);
    });

    expect(loggedRecords[0]).toMatchObject({
      id: 'log_api_901',
      taskId: 'task_pod_901',
      actualMinutes: 25,
      moodTag: '很顺畅',
      frictionTag: '几乎无阻力',
      note: '呼吸节奏很稳，顺利收尾',
      persistedVia: 'api',
    });

    const postCall = fetchSpy.mock.calls.find(([url]) =>
      String(url).includes('/api/v1/tasks/task_pod_901/execution-logs'),
    );
    expect(postCall).toBeDefined();
  });
});

describe('GrowthAtlasPanel', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('请求 GET /api/v1/export/weekly-brief 成功时渲染真实周报并支持一键复制 Markdown', async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/export/weekly-brief')) {
        return jsonResponse({
          week_label: '01 月 01 日 — 01 月 07 日',
          generated_at: '2027-01-02T10:00:00Z',
          total_focus_minutes: 640,
          completed_sessions: 16,
          completed_tasks: 11,
          streak_days: 12,
          top_focus_window: '09:00 – 11:00',
          highlights: ['真实接口返回的本周核心完成亮点'],
          next_week_focus: ['真实接口返回的下一周推进重点'],
          markdown: '# 个人执行周报（真实接口）\n\n- 累计专注 640 分钟',
        });
      }
      return jsonResponse({}, 404);
    });

    render(<GrowthAtlasPanel goalId="goal_real_1" theme="dark" />);

    await waitFor(() => {
      expect(screen.getByTestId('atlas-total-minutes').textContent).toContain('640');
    });

    expect(screen.queryByTestId('atlas-demo-notice')).toBeNull();
    expect(screen.getByText('真实接口返回的本周核心完成亮点')).toBeTruthy();
    expect(screen.getByTestId('growth-atlas-sankey-chart')).toBeTruthy();
    expect(screen.getByTestId('growth-atlas-heatmap-chart')).toBeTruthy();

    const briefCall = fetchSpy.mock.calls.find(([url]) =>
      String(url).includes('/api/v1/export/weekly-brief?goalId=goal_real_1'),
    );
    expect(briefCall).toBeDefined();

    // 切换 Markdown 源码并复制
    fireEvent.click(screen.getByRole('tab', { name: 'Markdown 源码' }));
    expect(screen.getByTestId('weekly-brief-markdown-source').textContent).toContain(
      '# 个人执行周报（真实接口）',
    );

    fireEvent.click(screen.getByTestId('copy-weekly-brief-btn'));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(
        expect.stringContaining('# 个人执行周报（真实接口）'),
      );
    });
    expect(screen.getByText('已复制，可直接粘贴到 Notion / 微信')).toBeTruthy();
  });

  it('在 GET /api/v1/export/weekly-brief 返回 404 时平滑降级展示桑基图、热力矩阵与单行柔灰提示', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ detail: 'Not found' }, 404));

    render(<GrowthAtlasPanel theme="light" />);

    await waitFor(() => {
      expect(screen.getByTestId('atlas-demo-notice')).toBeTruthy();
    });

    expect(screen.getByTestId('atlas-total-minutes').textContent).toContain('520');
    expect(screen.getByTestId('growth-atlas-sankey-chart').getAttribute('data-sankey-nodes')).toBe(
      '9',
    );
    expect(screen.getByTestId('growth-atlas-heatmap-chart').getAttribute('data-heatmap-days')).toBe(
      '84',
    );
  });
});

describe('EcosystemSyncPanel', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('默认填入 TianhuaYuan 并支持拉取公开提交进入待确认收件箱及标记确认', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/auth/csrf')) {
        return jsonResponse({ ok: true }, 200);
      }
      if (url.includes('/connectors/github/pull')) {
        return jsonResponse({
          username: 'TianhuaYuan',
          commits: [
            {
              id: 'gh_real_1',
              repo: 'TianhuaYuan/GoalRoute',
              sha: '9f8e7d6',
              message: 'feat(focus): 接入真实公开提交同步链路',
              committed_at: new Date().toISOString(),
              estimated_minutes: 40,
              inbox_status: 'pending',
            },
          ],
        });
      }
      return jsonResponse({}, 404);
    });

    render(<EcosystemSyncPanel theme="dark" />);

    const input = screen.getByLabelText('GitHub 用户名') as HTMLInputElement;
    expect(input.value).toBe('TianhuaYuan');

    fireEvent.click(screen.getByRole('button', { name: '拉取公开提交' }));

    await waitFor(() => {
      expect(screen.getByText(/已安全进入待确认收件箱/)).toBeTruthy();
    });

    expect(screen.getByText('TianhuaYuan/GoalRoute')).toBeTruthy();
    expect(screen.getByText('9f8e7d6')).toBeTruthy();
    expect(screen.getByText('待确认')).toBeTruthy();

    const pullCall = fetchSpy.mock.calls.find(([url]) =>
      String(url).includes('/api/v1/connectors/github/pull'),
    );
    expect(pullCall).toBeDefined();
    expect(String((pullCall?.[1] as RequestInit)?.body)).toContain('TianhuaYuan');

    fireEvent.click(screen.getByRole('button', { name: '标记确认' }));
    expect(screen.getByText('已确认')).toBeTruthy();
  });

  it('支持任意用户名拉取，并点击一键导出 .ics 调用真实日历接口', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/auth/csrf')) {
        return jsonResponse({ ok: true }, 200);
      }
      if (url.includes('/connectors/github/pull')) {
        return jsonResponse({ detail: 'offline' }, 404);
      }
      if (url.includes('/export/calendar.ics')) {
        return new Response(buildFallbackIcsContent(), {
          status: 200,
          headers: {
            'Content-Type': 'text/calendar; charset=utf-8',
            'Content-Disposition': 'attachment; filename="goalroute-schedule.ics"',
          },
        });
      }
      return jsonResponse({}, 404);
    });

    render(<EcosystemSyncPanel theme="light" />);

    const input = screen.getByLabelText('GitHub 用户名');
    fireEvent.change(input, { target: { value: 'linus-demo' } });
    fireEvent.click(screen.getByRole('button', { name: '拉取公开提交' }));

    await waitFor(() => {
      expect(screen.getByText(/已安全进入待确认收件箱/)).toBeTruthy();
    });
    expect(screen.getAllByText(/linus-demo\/workspace-core/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: '一键导出 .ics 导入苹果/谷歌日历' }));

    await waitFor(() => {
      expect(screen.getByText(/已导出 \d+ 条日程/)).toBeTruthy();
    });

    const calCall = fetchSpy.mock.calls.find(([url]) =>
      String(url).includes('/api/v1/export/calendar.ics'),
    );
    expect(calCall).toBeDefined();
  });
});

describe('FocusStationPanel 总装与跨页联动', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('支持 3 项分段切换，并在专注舱完成入账后实时同步到成长年鉴总时长', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/auth/csrf')) {
        return jsonResponse({ ok: true }, 200);
      }
      return jsonResponse({ detail: 'offline demo' }, 404);
    });

    render(<FocusStationPanel theme="dark" />);

    // 初始位于心流专注舱
    expect(screen.getByTestId('focus-timer-display')).toBeTruthy();

    // 在专注舱入账一轮 25 分钟专注
    fireEvent.click(screen.getByRole('button', { name: '完成并入账' }));
    fireEvent.click(screen.getByRole('button', { name: '设为本档 25 分钟' }));
    fireEvent.click(screen.getByRole('button', { name: '确认入账' }));

    await waitFor(() => {
      expect(screen.getByText('本次已入账 +25 分钟')).toBeTruthy();
    });

    // 切换至成长年鉴与周报，验证实时累加（520 + 25 = 545）
    fireEvent.click(screen.getByRole('tab', { name: /成长年鉴与周报/ }));

    await waitFor(() => {
      expect(screen.getByTestId('atlas-total-minutes').textContent).toContain('545');
    });
    expect(screen.getByTestId('atlas-live-sync-note').textContent).toContain('25 分钟');

    // 切换至现实世界连接器
    fireEvent.click(screen.getByRole('tab', { name: '现实世界连接器' }));
    expect(screen.getByText('GitHub 公开提交同步')).toBeTruthy();
    expect(screen.getByText('日历行程导出')).toBeTruthy();
  });
});
