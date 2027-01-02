import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentHomeCanvas } from './AgentHomeCanvas';
import { runAgentMission } from './api';

vi.mock('../council-theater', () => ({
  CouncilTheaterPanel: ({
    initialTopic,
    onClose,
  }: {
    initialTopic?: string;
    onClose?: () => void;
  }) => (
    <div data-testid="embedded-council-panel">
      <div>内置圆桌已展开：{initialTopic}</div>
      {onClose && (
        <button type="button" onClick={onClose}>
          关闭圆桌
        </button>
      )}
    </div>
  ),
}));

function clearCookies() {
  document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  document.cookie = 'gr_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
}

describe('空间 1 个人助手旗舰首页 (agent-home)', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearCookies();
    vi.restoreAllMocks();
    // 默认模拟所有初始化信号 GET 返回 404，触发自然中文回退，保持测试纯净可控
    globalThis.fetch = vi.fn(async () => new Response('', { status: 404 })) as typeof fetch;
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    clearCookies();
    delete (window as unknown as Record<string, unknown>).SpeechRecognition;
    delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
  });

  it('零必填 prop 即可渲染顶部单行指标带、居中光核、指挥框与下方单主角双栏', () => {
    render(<AgentHomeCanvas />);

    expect(screen.getByText('本周节奏负荷')).toBeTruthy();
    expect(screen.getByText('当前精力状态')).toBeTruthy();
    expect(screen.getByText('连续推进天数')).toBeTruthy();
    expect(screen.getByTestId('agent-home-orb-slot')).toBeTruthy();

    expect(screen.getByRole('tab', { name: '快速执行' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: '深度推演' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: '圆桌智囊团' })).toBeTruthy();

    expect(screen.getByText('此刻优先')).toBeTruthy();
    expect(screen.getByRole('button', { name: /立刻专注 5 分钟/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /拆成微步/ })).toBeTruthy();
    expect(screen.getByText('助手正在守望')).toBeTruthy();

    // 确认无研发黑话与禁用词
    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(
      /provider=mock|CAS|ULID|Confirm Apply|离线高保真模拟器|Alabaster|Obsidian|演示 · |sv-6|【模拟回复】|CP-SAT|GRTP-v1|AI COPILOT/,
    );
  });

  it('支持通过 orbSlot 复用外部光核组件', () => {
    render(<AgentHomeCanvas orbSlot={<div data-testid="custom-living-orb">自定义光核</div>} />);
    expect(screen.getByTestId('custom-living-orb')).toBeTruthy();
  });

  it('支持三模式切换并正确更新输入框提示与提交按钮', () => {
    render(<AgentHomeCanvas />);

    fireEvent.click(screen.getByRole('tab', { name: '深度推演' }));
    expect(screen.getByRole('button', { name: '推演' })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: '圆桌智囊团' }));
    expect(screen.getByRole('button', { name: '开麦' })).toBeTruthy();
  });

  it('中文输入法组词态（IME）按下 Enter 不会误提交指令', async () => {
    const fetchSpy = vi.fn(async () => new Response('', { status: 404 }));
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    render(<AgentHomeCanvas />);
    const input = screen.getByLabelText('向个人助手发出指令');
    fireEvent.change(input, { target: { value: '重排本周计划' } });

    // 清零初始信号拉取计数
    fetchSpy.mockClear();

    fireEvent.compositionStart(input);
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true, keyCode: 229 });

    expect(fetchSpy).not.toHaveBeenCalled();

    // 组词结束但在 Safari 60ms 冷却窗内同样拦截
    fireEvent.compositionEnd(input);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('Web Speech 语音听写：不支持时中文优雅提示，支持时正常回填识别文本', async () => {
    render(<AgentHomeCanvas />);

    // 1. 不支持场景
    fireEvent.click(screen.getByRole('button', { name: '开启语音听写' }));
    expect(screen.getByText(/当前浏览器暂不支持原生语音听写/)).toBeTruthy();

    // 2. 支持场景
    class MockSpeechRecognition {
      lang = '';
      continuous = false;
      interimResults = false;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: ((ev: { error?: string }) => void) | null = null;
      onresult: ((ev: { results: ArrayLike<{ 0?: { transcript: string } }> }) => void) | null =
        null;

      start() {
        this.onstart?.();
        this.onresult?.({
          results: [{ 0: { transcript: '帮我把明天的答辩提纲拆成 5 分钟起步' } }],
        });
        this.onend?.();
      }

      stop() {
        this.onend?.();
      }
    }

    (window as unknown as Record<string, unknown>).webkitSpeechRecognition = MockSpeechRecognition;
    fireEvent.click(screen.getByRole('button', { name: '开启语音听写' }));

    await waitFor(() => {
      const input = screen.getByLabelText('向个人助手发出指令') as HTMLTextAreaElement;
      expect(input.value).toBe('帮我把明天的答辩提纲拆成 5 分钟起步');
    });
  });

  it('runAgentMission 缺失 CSRF 时先拉取 /auth/csrf，POST 携带 credentials 与 X-XSRF-TOKEN，并在返回 proposalId 时派发 goalroute:data-mutated', async () => {
    const calls: Array<{ url: string; method: string; credentials?: RequestCredentials; csrf?: string }> = [];

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({
        url,
        method,
        credentials: init?.credentials,
        csrf: headers['X-XSRF-TOKEN'],
      });

      if (url.endsWith('/auth/csrf')) {
        document.cookie = 'gr_csrf=csrf_home_998; path=/';
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (url.endsWith('/agent/missions')) {
        return new Response(
          JSON.stringify({
            missionId: 'mis_live_1',
            intent: 'replan',
            headline: '已完成本周排期重平衡并生成待审变更单',
            summary: '核心任务保持原位，次要项顺延一天。',
            durationMs: 55,
            recalledMemories: [{ memoryId: 'm1', content: '上午专注效率最高' }],
            appliedSkills: [{ skillId: 's1', title: '1.3 倍估时保护' }],
            steps: [
              {
                key: 'context',
                label: '读取本周负荷与活跃目标',
                status: 'done',
                durationMs: 12,
                detail: '已读取 3 个目标',
              },
            ],
            proposalId: 'prop_live_777',
            microSteps: [],
            suggestedActions: [
              {
                type: 'review_proposal',
                label: '审阅并确认变更',
                payload: { proposalId: 'prop_live_777' },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response('', { status: 404 });
    }) as typeof fetch;

    const mutatedEvents: Array<Record<string, unknown>> = [];
    const onMutated = (ev: Event) => {
      mutatedEvents.push((ev as CustomEvent<Record<string, unknown>>).detail);
    };
    window.addEventListener('goalroute:data-mutated', onMutated);

    const res = await runAgentMission({
      instruction: '重新平衡本周排期',
      reasoningDepth: 'deep',
      notifyWechat: true,
    });

    window.removeEventListener('goalroute:data-mutated', onMutated);

    expect(calls[0]).toMatchObject({
      url: '/api/v1/auth/csrf',
      method: 'GET',
      credentials: 'include',
    });
    expect(calls[1]).toMatchObject({
      url: '/api/v1/agent/missions',
      method: 'POST',
      credentials: 'include',
      csrf: 'csrf_home_998',
    });
    expect(res.proposalId).toBe('prop_live_777');
    expect(mutatedEvents).toHaveLength(1);
    expect(mutatedEvents[0]).toMatchObject({
      source: 'agent-mission',
      proposalId: 'prop_live_777',
    });
  });

  it('在首页发送任务后会展示 MissionRunnerCard 时间轴与主动作按钮', async () => {
    const onReviewProposal = vi.fn();
    render(<AgentHomeCanvas onReviewProposal={onReviewProposal} />);

    fireEvent.click(screen.getByRole('button', { name: /重平衡本周排期/ }));

    await waitFor(() => {
      expect(screen.getByLabelText('自主任务执行轨迹')).toBeTruthy();
      expect(screen.getByText(/执行轨迹/)).toBeTruthy();
    });

    const reviewBtn = screen.getByRole('button', { name: /审阅并确认变更/ });
    fireEvent.click(reviewBtn);
    expect(onReviewProposal).toHaveBeenCalledTimes(1);
  });

  it('圆桌模式下发送议题时同步触发 onOpenCouncil 并在下方展开内置圆桌剧场', async () => {
    const onOpenCouncil = vi.fn();
    render(<AgentHomeCanvas onOpenCouncil={onOpenCouncil} />);

    fireEvent.click(screen.getByRole('tab', { name: '圆桌智囊团' }));
    const input = screen.getByLabelText('向个人助手发出指令');
    fireEvent.change(input, { target: { value: '先保核心代码还是先写答辩论文？' } });
    fireEvent.click(screen.getByRole('button', { name: '开麦' }));

    await waitFor(() => {
      expect(onOpenCouncil).toHaveBeenCalledWith('先保核心代码还是先写答辩论文？');
      expect(screen.getByTestId('embedded-council-panel')).toBeTruthy();
      expect(
        screen.getByText('内置圆桌已展开：先保核心代码还是先写答辩论文？'),
      ).toBeTruthy();
      expect(screen.getByRole('button', { name: /收起圆桌/ })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /收起圆桌/ }));
    await waitFor(() => {
      expect(screen.queryByTestId('embedded-council-panel')).toBeNull();
    });
  });

  it('焦点卡点击「拆成微步」调用 friction-break 并就地展开 5 分钟微步清单', async () => {
    render(<AgentHomeCanvas />);

    const breakBtn = screen.getByRole('button', { name: /拆成微步/ });
    fireEvent.click(breakBtn);

    await waitFor(() => {
      expect(screen.getByText(/打开目标文件并只列出今天要验证的/)).toBeTruthy();
      expect(screen.getByRole('button', { name: /收起微步/ })).toBeTruthy();
    });
  });

  it('右栏「助手正在守望」默认仅展开第 1 条提醒，点击其余折叠行可切换展开', () => {
    render(<AgentHomeCanvas />);

    const expanded = document.querySelectorAll('[data-alert-expanded="true"]');
    const collapsed = document.querySelectorAll('[data-alert-expanded="false"]');
    expect(expanded).toHaveLength(1);
    expect(collapsed.length).toBeGreaterThanOrEqual(1);

    // 点击第二条折叠提醒，切换展开对象，始终保持仅展开 1 条
    fireEvent.click(collapsed[0] as HTMLElement);
    const expandedAfter = document.querySelectorAll('[data-alert-expanded="true"]');
    expect(expandedAfter).toHaveLength(1);
    expect(screen.getByRole('button', { name: /拆出 5 分钟起步动作/ })).toBeTruthy();
  });
});
