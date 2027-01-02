import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import {
  KnowledgeDojoPanel,
  askDojoQuestion,
  resetKnowledgeStudioFallbackCache,
  saveDojoQuizToSm2,
  synthesizeDojoStudio,
} from './index';

vi.mock('@xyflow/react', () => {
  return {
    Background: () => <div data-testid="rf-background" />,
    BackgroundVariant: { Dots: 'dots' },
    BaseEdge: () => null,
    Controls: () => <div data-testid="rf-controls" />,
    EdgeLabelRenderer: ({ children }: { children?: ReactNode }) => <>{children}</>,
    Handle: () => null,
    MarkerType: { ArrowClosed: 'arrowclosed' },
    Position: { Top: 'top', Bottom: 'bottom', Left: 'left', Right: 'right' },
    ReactFlowProvider: ({ children }: { children?: ReactNode }) => <>{children}</>,
    getBezierPath: () => ['M0,0 L10,10', 5, 5],
    useNodesInitialized: () => true,
    useReactFlow: () => ({
      fitView: vi.fn(),
      setCenter: vi.fn(),
      getZoom: () => 1,
    }),
    ReactFlow: ({
      nodes = [],
      nodeTypes = {},
      children,
    }: {
      nodes?: Array<{ id: string; type?: string; data: Record<string, unknown> }>;
      nodeTypes?: Record<string, (props: { id: string; data: Record<string, unknown> }) => ReactNode>;
      children?: ReactNode;
    }) => (
      <div data-testid="mock-react-flow">
        {nodes.map((node) => {
          const Comp = node.type ? nodeTypes[node.type] : undefined;
          return (
            <div key={node.id} data-testid={`flow-node-${node.id}`}>
              {Comp ? <Comp id={node.id} data={node.data} /> : null}
            </div>
          );
        })}
        {children}
      </div>
    ),
  };
});

function clearCookies() {
  document.cookie.split(';').forEach((cookie) => {
    const eqPos = cookie.indexOf('=');
    const name = (eqPos > -1 ? cookie.slice(0, eqPos) : cookie).trim();
    if (name) {
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
    }
  });
}

describe('knowledge-studio API contract & CSRF security', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearCookies();
    resetKnowledgeStudioFallbackCache();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
    cleanup();
  });

  it('sends credentials: include and X-XSRF-TOKEN (from gr_csrf or XSRF-TOKEN) on POST endpoints and emits goalroute:data-mutated', async () => {
    document.cookie = 'gr_csrf=token_gr_csrf_999; path=/';
    const capturedCalls: Array<{ url: string; init: RequestInit }> = [];
    const mutatedListener = vi.fn();
    window.addEventListener('goalroute:data-mutated', mutatedListener);

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      capturedCalls.push({ url, init: init ?? {} });

      if (url.endsWith('/synthesize')) {
        return new Response(
          JSON.stringify({
            goalId: 'goal_live',
            goalTitle: '实时联调目标',
            generatedAt: '2027-01-02T10:00:00Z',
            concepts: [
              {
                id: 'c1',
                label: '事务边界',
                stageTitle: '阶段一',
                mastery: 0.85,
                summary: '单事务提交保证一致性。',
                sourceRef: '任务 01',
                relatedIds: [],
              },
            ],
            edges: [],
            podcastScript: [
              {
                index: 0,
                speaker: 'host_a',
                speakerName: '林深（主讲）',
                text: '我们先聊事务边界。',
                durationSec: 10,
                conceptId: 'c1',
              },
            ],
            quizItems: [],
            studyBrief: '实时伴学摘要',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.endsWith('/ask')) {
        return new Response(
          JSON.stringify({
            answer: '依据任务 01，单事务落库避免部分写入。',
            citations: [{ label: '任务 01', excerpt: '单事务提交保证一致性。', type: 'task' }],
            suggestedFlashcard: { front: '为何使用单事务？', back: '避免半写入状态。' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.endsWith('/dojo/quiz/save-sm2')) {
        return new Response(
          JSON.stringify({ savedCount: 2, cardIds: ['card_1', 'card_2'] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    const synthRes = await synthesizeDojoStudio('goal_live', {
      sourceText: '测试讲义',
      focusTaskId: null,
      style: 'podcast_duo',
    });
    expect(synthRes.fromFallback).toBe(false);
    expect(synthRes.data.goalTitle).toBe('实时联调目标');

    const askRes = await askDojoQuestion('goal_live', {
      question: '为什么要单事务？',
      sourceText: '测试讲义',
    });
    expect(askRes.fromFallback).toBe(false);
    expect(askRes.data.citations).toHaveLength(1);

    const saveRes = await saveDojoQuizToSm2({
      goalId: 'goal_live',
      taskId: null,
      cards: [
        { front: '问题一', back: '答案一' },
        { front: '问题二', back: '答案二' },
      ],
    });
    expect(saveRes.fromFallback).toBe(false);
    expect(saveRes.data.savedCount).toBe(2);

    expect(capturedCalls).toHaveLength(3);
    for (const call of capturedCalls) {
      expect(call.init.method).toBe('POST');
      expect(call.init.credentials).toBe('include');
      const headers = call.init.headers as Record<string, string>;
      expect(headers['X-XSRF-TOKEN']).toBe('token_gr_csrf_999');
    }

    expect(mutatedListener).toHaveBeenCalledTimes(1);
    const customEvent = mutatedListener.mock.calls[0][0] as CustomEvent<{
      domain: string;
      savedCount: number;
    }>;
    expect(customEvent.detail.domain).toBe('review_cards');
    expect(customEvent.detail.savedCount).toBe(2);

    window.removeEventListener('goalroute:data-mutated', mutatedListener);
  });

  it('gracefully falls back when backend returns 404 and still dispatches goalroute:data-mutated on SM-2 save', async () => {
    document.cookie = 'XSRF-TOKEN=xsrf_fallback_123; path=/';
    const mutatedListener = vi.fn();
    window.addEventListener('goalroute:data-mutated', mutatedListener);

    globalThis.fetch = vi.fn(async () => new Response('Not Found', { status: 404 })) as typeof fetch;

    const synth = await synthesizeDojoStudio('goal_python_async', {
      sourceText: '## 背压队列实验\n有界队列可以在消费端变慢时保护内存。',
      focusTaskId: null,
      style: 'podcast_duo',
    });
    expect(synth.fromFallback).toBe(true);
    expect(synth.data.concepts.some((c) => c.id === 'c_user_note')).toBe(true);

    const saved = await saveDojoQuizToSm2({
      goalId: 'goal_python_async',
      taskId: null,
      cards: [{ front: '什么是有界队列背压？', back: '防止生产者无限堆积打爆内存。' }],
    });
    expect(saved.fromFallback).toBe(true);
    expect(saved.data.savedCount).toBe(1);
    expect(mutatedListener).toHaveBeenCalledTimes(1);

    window.removeEventListener('goalroute:data-mutated', mutatedListener);
  });
});

describe('KnowledgeDojoPanel end-to-end studio workflow', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearCookies();
    resetKnowledgeStudioFallbackCache();
    window.scrollTo = vi.fn();
    globalThis.fetch = vi.fn(async () => new Response('Not Found', { status: 404 })) as typeof fetch;
    // Ensure jsdom has no crashing speechSynthesis
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      writable: true,
      value: undefined,
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
    cleanup();
  });

  it('supports reference notes synthesis, podcast-to-graph linkage, grounded citation Q&A, and Feynman SM-2 save', async () => {
    const mutatedSpy = vi.fn();
    window.addEventListener('goalroute:data-mutated', mutatedSpy);

    render(<KnowledgeDojoPanel />);

    // Wait for initial synthesis to render all 4 core panels
    await waitFor(() => {
      expect(screen.getByText('概念拓扑图')).toBeTruthy();
      expect(screen.getByText('双人语音播客')).toBeTruthy();
      expect(screen.getByText('原文依据伴学问答')).toBeTruthy();
      expect(screen.getByText('费曼互动抽查')).toBeTruthy();
    });

    // 1. Expand collapsible reference drawer, paste notes, and re-synthesize
    fireEvent.click(screen.getByRole('button', { name: /粘贴讲义/ }));
    const textarea = screen.getByLabelText(/补充讲义/);
    fireEvent.change(textarea, {
      target: {
        value: '## 异步熔断器实践\n当连续失败超过五次时开启半开探测窗口，防止级联雪崩。',
      },
    });
    fireEvent.click(screen.getByRole('button', { name: /生成伴学与播客/ }));

    await waitFor(() => {
      expect(screen.getByTestId('flow-node-c_user_note')).toBeTruthy();
    });

    // 2. Click a transcript turn in PodcastPlayerCard -> highlights matching concept node in ConceptMapCanvas
    const transcriptList = screen.getByTestId('podcast-transcript-list');
    const c3TurnButton = within(transcriptList).getByRole('button', { name: /五百并发/ });
    fireEvent.click(c3TurnButton);

    await waitFor(() => {
      const c3NodeWrapper = screen.getByTestId('flow-node-c3');
      const nodeEl = c3NodeWrapper.querySelector('[data-highlighted="true"]');
      expect(nodeEl).toBeTruthy();
      // Concept drawer updates to show sourceRef of c3
      expect(screen.getByText(/压测 500 并发时内存飙升复盘/)).toBeTruthy();
    });

    // 3. Submit a grounded question & save recommended flashcard
    const askInput = screen.getByLabelText('输入伴学追问问题');
    fireEvent.change(askInput, { target: { value: '为什么需要信号量与有界队列背压？' } });
    fireEvent.click(screen.getByRole('button', { name: '提问核实' }));

    await waitFor(() => {
      expect(screen.getByText('原文引用出处')).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: '一键存为防遗忘卡片' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '已存入记忆卡' })).toBeTruthy();
    });

    // 4. Answer Feynman quiz wrong -> instant feedback -> save wrong question to SM-2
    const quizSection = screen.getByRole('region', { name: '费曼互动抽查卡' });
    const firstOption = within(quizSection).getAllByRole('radio')[0]; // index 0 is wrong (answerIndex is 1)
    fireEvent.click(firstOption);

    await waitFor(() => {
      expect(within(quizSection).getByText(/答偏了/)).toBeTruthy();
    });

    const saveWrongBtn = within(quizSection).getByRole('button', {
      name: /将错题写入 SM-2 记忆卡（1）/,
    });
    expect((saveWrongBtn as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(saveWrongBtn);

    await waitFor(() => {
      expect(within(quizSection).getByText(/已成功写入 1 张 SM-2 记忆卡/)).toBeTruthy();
    });

    // Both GroundedAskCard save and FeynmanQuizCard save fired goalroute:data-mutated
    expect(mutatedSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
    window.removeEventListener('goalroute:data-mutated', mutatedSpy);
  });
});
