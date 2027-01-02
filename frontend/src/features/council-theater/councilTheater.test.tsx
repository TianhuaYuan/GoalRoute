import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import * as echarts from 'echarts';

const echartsInstanceMock = {
  setOption: vi.fn(),
  resize: vi.fn(),
  dispose: vi.fn(),
};

vi.mock('echarts', () => ({
  init: vi.fn(() => echartsInstanceMock),
}));

import {
  COUNCIL_TOPIC_PRESETS,
  CouncilTheaterPanel,
  buildTopicDeliberation,
} from './index';

function stubMatchMedia(reducedMotion = false) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: query.includes('prefers-reduced-motion') ? reducedMotion : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('council-theater 四专家圆桌对抗剧场', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    stubMatchMedia(false);
    document.cookie = 'XSRF-TOKEN=csrf_test_token_123; path=/';
    document.documentElement.setAttribute('data-theme', 'dark');
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    document.cookie = 'gr_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  });

  it('supports initialTopic auto-start, deduplicates identical renders, and re-deliberates when initialTopic changes', async () => {
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      const body = init?.body ? (JSON.parse(String(init.body)) as { topic: string; mode?: 'balanced' | 'debate' | 'rescue' }) : { topic: COUNCIL_TOPIC_PRESETS[0] };
      return makeJsonResponse(buildTopicDeliberation({ topic: body.topic, mode: body.mode ?? 'balanced' }));
    });

    const firstTopic = COUNCIL_TOPIC_PRESETS[0];
    const { rerender } = render(
      <CouncilTheaterPanel initialTopic={firstTopic} goalId="goal_defense_1" />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('council-expert-roster')).toBeTruthy();
    });

    const deliberateCallsAfterFirst = fetchMock.mock.calls.filter(([url]) =>
      String(url).includes('/council/deliberate'),
    );
    expect(deliberateCallsAfterFirst).toHaveLength(1);
    const [, firstInit] = deliberateCallsAfterFirst[0];
    expect(firstInit?.credentials).toBe('include');
    expect((firstInit?.headers as Record<string, string>)['X-XSRF-TOKEN']).toBe('csrf_test_token_123');

    // Re-rendering with same initialTopic must NOT trigger duplicate deliberate request
    rerender(<CouncilTheaterPanel initialTopic={firstTopic} goalId="goal_defense_1" />);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).includes('/council/deliberate')),
    ).toHaveLength(1);

    // Changing initialTopic MUST auto re-deliberate
    const secondTopic = COUNCIL_TOPIC_PRESETS[1];
    rerender(<CouncilTheaterPanel initialTopic={secondTopic} goalId="goal_defense_1" />);
    await waitFor(() => {
      const calls = fetchMock.mock.calls.filter(([url]) =>
        String(url).includes('/council/deliberate'),
      );
      expect(calls).toHaveLength(2);
    });
  });

  it('renders 4 expert micro-cards, two-round clash stream with 回应 @... pills, expand-all, and mode switching', async () => {
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      const body = init?.body
        ? (JSON.parse(String(init.body)) as { topic: string; mode?: 'balanced' | 'debate' | 'rescue' })
        : { topic: COUNCIL_TOPIC_PRESETS[0], mode: 'balanced' as const };
      return makeJsonResponse(buildTopicDeliberation({ topic: body.topic, mode: body.mode ?? 'balanced' }));
    });

    render(<CouncilTheaterPanel initialTopic={COUNCIL_TOPIC_PRESETS[0]} />);

    await waitFor(() => {
      expect(screen.getByTestId('council-expert-card-architect')).toBeTruthy();
      expect(screen.getByTestId('council-expert-card-critic')).toBeTruthy();
      expect(screen.getByTestId('council-expert-card-coach')).toBeTruthy();
      expect(screen.getByTestId('council-expert-card-actuary')).toBeTruthy();
    });

    // Click 一键全部展开 to reveal all Round 1 & Round 2 speeches immediately
    const expandAllBtn = screen.getByRole('button', { name: /一键全部展开/ });
    fireEvent.click(expandAllBtn);

    expect(screen.getByText('第一轮 · 亮明底牌')).toBeTruthy();
    expect(screen.getByText('第二轮 · 正面反驳')).toBeTruthy();
    const roundTwo = screen.getByTestId('council-round-2');
    expect(within(roundTwo).getByText(/回应 @严苛评委/)).toBeTruthy();
    expect(within(roundTwo).getByText(/回应 @务实架构师/)).toBeTruthy();

    // Clicking an expert card filters/highlights their speeches
    fireEvent.click(screen.getByTestId('council-expert-card-critic'));
    expect(screen.getByRole('button', { name: /聚焦：严苛评委/ })).toBeTruthy();

    // Switching debate mode triggers a new deliberate request with mode='debate'
    fireEvent.click(screen.getByRole('radio', { name: /激烈交锋/ }));
    await waitFor(() => {
      const calls = fetchMock.mock.calls.filter(([url]) =>
        String(url).includes('/council/deliberate'),
      );
      expect(calls).toHaveLength(2);
      const body = JSON.parse(String(calls[1][1]?.body)) as { mode: string };
      expect(body.mode).toBe('debate');
    });

    // Verify ECharts radar mounted cleanly with >=13px axis labels
    expect(echarts.init).toHaveBeenCalled();
    expect(echartsInstanceMock.setOption).toHaveBeenCalled();
    const lastOption = echartsInstanceMock.setOption.mock.calls.at(-1)?.[0] as {
      radar?: { axisName?: { fontSize?: number }; indicator?: Array<{ name: string }> };
    };
    expect(lastOption?.radar?.axisName?.fontSize).toBeGreaterThanOrEqual(13);
    expect(lastOption?.radar?.indicator?.map((i) => i.name)).toEqual([
      '交付稳健',
      '精力可持续',
      '硬约束达标',
      '创新亮点',
      '返工风险低',
    ]);
  });

  it('guards CJK IME Enter key and does not submit during composition', async () => {
    fetchMock.mockResolvedValue(
      makeJsonResponse(buildTopicDeliberation({ topic: COUNCIL_TOPIC_PRESETS[2] })),
    );

    render(<CouncilTheaterPanel />);
    const input = screen.getByTestId('council-topic-input');

    fireEvent.change(input, { target: { value: '备考冲刺怎么排' } });
    fireEvent.compositionStart(input);
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });

    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).includes('/council/deliberate')),
    ).toHaveLength(0);

    fireEvent.compositionEnd(input);
    // Regular click submits normally
    fireEvent.click(screen.getByTestId('council-submit-btn'));

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.filter(([url]) => String(url).includes('/council/deliberate')),
      ).toHaveLength(1);
    });
  });

  it('allows toggling consensus action items, converts to proposal with CSRF + credentials, dispatches goalroute:data-mutated, and invokes callbacks', async () => {
    // Clear cookie initially to verify automatic GET /api/v1/auth/csrf bootstrap
    document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';

    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      const target = String(url);
      if (target.includes('/auth/csrf')) {
        document.cookie = 'gr_csrf=csrf_test_fresh_987; path=/';
        return makeJsonResponse({ ok: true });
      }
      if (target.includes('/council/deliberate')) {
        return makeJsonResponse(
          buildTopicDeliberation({ topic: COUNCIL_TOPIC_PRESETS[0], goalId: 'goal_77' }),
        );
      }
      if (target.includes('/council/to-proposal')) {
        const parsed = JSON.parse(String(init?.body)) as {
          goalId: string | null;
          headline: string;
          actionItems: unknown[];
        };
        return makeJsonResponse({
          proposalId: 'prop_created_999',
          goalId: parsed.goalId,
          status: 'PENDING_REVIEW',
          headline: parsed.headline,
        });
      }
      return makeJsonResponse({}, 404);
    });

    const onProposalCreated = vi.fn();
    const onReviewProposal = vi.fn();
    const mutatedEvents: Array<CustomEvent<{ source: string; proposalId: string; goalId: string | null }>> = [];
    const listener = (evt: Event) => {
      mutatedEvents.push(
        evt as CustomEvent<{ source: string; proposalId: string; goalId: string | null }>,
      );
    };
    window.addEventListener('goalroute:data-mutated', listener);

    render(
      <CouncilTheaterPanel
        initialTopic={COUNCIL_TOPIC_PRESETS[0]}
        goalId="goal_77"
        onProposalCreated={onProposalCreated}
        onReviewProposal={onReviewProposal}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('council-consensus-card')).toBeTruthy();
    });

    // Uncheck the last action item (4 -> 3 selected)
    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes).toHaveLength(4);
    fireEvent.click(checkboxes[3]);
    expect(screen.getByText(/已勾选 3 \/ 4 项/)).toBeTruthy();

    // Submit proposal conversion
    fireEvent.click(screen.getByTestId('council-convert-proposal-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('council-proposal-success')).toBeTruthy();
    });

    const proposalCall = fetchMock.mock.calls.find(([url]) =>
      String(url).includes('/council/to-proposal'),
    );
    expect(proposalCall).toBeTruthy();
    expect(proposalCall?.[1]?.credentials).toBe('include');
    expect((proposalCall?.[1]?.headers as Record<string, string>)['X-XSRF-TOKEN']).toBe(
      'csrf_test_fresh_987',
    );
    const sentPayload = JSON.parse(String(proposalCall?.[1]?.body)) as {
      goalId: string | null;
      actionItems: unknown[];
    };
    expect(sentPayload.goalId).toBe('goal_77');
    expect(sentPayload.actionItems).toHaveLength(3);

    expect(mutatedEvents).toHaveLength(1);
    expect(mutatedEvents[0].detail).toEqual({
      source: 'council-theater',
      proposalId: 'prop_created_999',
      goalId: 'goal_77',
    });

    expect(onProposalCreated).toHaveBeenCalledWith(
      expect.objectContaining({
        proposalId: 'prop_created_999',
        goalId: 'goal_77',
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: /审阅待确认变更/ }));
    expect(onReviewProposal).toHaveBeenCalledWith('prop_created_999', 'goal_77');

    window.removeEventListener('goalroute:data-mutated', listener);
  });

  it('smoothly falls back on 500 and 503 for both deliberation and proposal conversion with zero forbidden jargon', async () => {
    fetchMock.mockResolvedValue(new Response('Internal Proxy Error', { status: 500 }));

    const onProposalCreated = vi.fn();
    const { container } = render(
      <CouncilTheaterPanel
        initialTopic={COUNCIL_TOPIC_PRESETS[1]}
        dark={false}
        onProposalCreated={onProposalCreated}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('council-consensus-card')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /一键全部展开/ }));

    const visibleText = container.textContent ?? '';
    expect(visibleText).toContain('第一轮 · 亮明底牌');
    expect(visibleText).toContain('第二轮 · 正面反驳');
    expect(visibleText).not.toMatch(
      /provider=mock|CAS|ULID|Confirm Apply|离线高保真模拟器|Alabaster|Obsidian|演示 · |sv-6|【模拟回复】|CP-SAT|GRTP-v1/,
    );

    // Converting consensus to proposal also falls back cleanly on 500
    fireEvent.click(screen.getByTestId('council-convert-proposal-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('council-proposal-success')).toBeTruthy();
    });
    expect(onProposalCreated).toHaveBeenCalledTimes(1);
  });
});
