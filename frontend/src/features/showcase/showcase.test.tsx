import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import * as ShowcaseModule from './index';
import {
  AbComparisonLab,
  BorderBeam,
  BrainDumpModal,
  DEMO_VOICE_PRESETS,
  InteractiveLoopDiagram,
  NumberTicker,
  SHOWCASE_SPRINGS,
  ShowcaseLandingPage,
  ShowcasePrimitives,
  SpotlightCard,
  TechHoodDisclosure,
  TextShimmer,
  VoiceWaveButton,
  captureVoiceDump,
  runAbBenchmark,
} from './index';
import type { VoiceCapturedAction } from './types';

function createNotFoundResponse(): Response {
  return {
    ok: false,
    status: 404,
    statusText: 'Not Found',
    json: async () => ({ detail: 'Not Found' }),
    text: async () => 'Not Found',
  } as Response;
}

describe('F4 Flagship Showcase Kit', () => {
  const originalSpeechRecognition = (
    window as Window & { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }
  ).SpeechRecognition;
  const originalWebkitSpeechRecognition = (
    window as Window & { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }
  ).webkitSpeechRecognition;

  beforeEach(() => {
    if (!window.matchMedia) {
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: vi.fn().mockImplementation((query: string) => ({
          matches: false,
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
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    const win = window as Window & {
      SpeechRecognition?: unknown;
      webkitSpeechRecognition?: unknown;
    };
    if (originalSpeechRecognition === undefined) {
      delete win.SpeechRecognition;
    } else {
      win.SpeechRecognition = originalSpeechRecognition;
    }
    if (originalWebkitSpeechRecognition === undefined) {
      delete win.webkitSpeechRecognition;
    } else {
      win.webkitSpeechRecognition = originalWebkitSpeechRecognition;
    }
  });

  describe('1. index.ts 统一导出完整性', () => {
    it('exports all flagship components, primitives, API helpers, and presets', () => {
      expect(ShowcaseModule.ShowcaseLandingPage).toBe(ShowcaseLandingPage);
      expect(ShowcaseModule.AbComparisonLab).toBe(AbComparisonLab);
      expect(ShowcaseModule.BrainDumpModal).toBe(BrainDumpModal);
      expect(ShowcaseModule.ShowcasePrimitives).toBe(ShowcasePrimitives);
      expect(ShowcaseModule.SpotlightCard).toBe(SpotlightCard);
      expect(ShowcaseModule.BorderBeam).toBe(BorderBeam);
      expect(ShowcaseModule.NumberTicker).toBe(NumberTicker);
      expect(ShowcaseModule.TextShimmer).toBe(TextShimmer);
      expect(ShowcaseModule.VoiceWaveButton).toBe(VoiceWaveButton);
      expect(ShowcaseModule.InteractiveLoopDiagram).toBe(InteractiveLoopDiagram);
      expect(ShowcaseModule.TechHoodDisclosure).toBe(TechHoodDisclosure);
      expect(ShowcaseModule.SHOWCASE_SPRINGS).toBe(SHOWCASE_SPRINGS);
      expect(ShowcaseModule.runAbBenchmark).toBe(runAbBenchmark);
      expect(ShowcaseModule.captureVoiceDump).toBe(captureVoiceDump);
      expect(Array.isArray(DEMO_VOICE_PRESETS)).toBe(true);
      expect(DEMO_VOICE_PRESETS.length).toBeGreaterThanOrEqual(3);

      expect(ShowcasePrimitives.SpotlightCard).toBe(SpotlightCard);
      expect(ShowcasePrimitives.BorderBeam).toBe(BorderBeam);
      expect(ShowcasePrimitives.NumberTicker).toBe(NumberTicker);
      expect(ShowcasePrimitives.TextShimmer).toBe(TextShimmer);
      expect(ShowcasePrimitives.VoiceWaveButton).toBe(VoiceWaveButton);
      expect(ShowcasePrimitives.InteractiveLoopDiagram).toBe(InteractiveLoopDiagram);
      expect(ShowcasePrimitives.TechHoodDisclosure).toBe(TechHoodDisclosure);
      expect(ShowcasePrimitives.SHOWCASE_SPRINGS).toBe(SHOWCASE_SPRINGS);
    });
  });

  describe('2. ShowcasePrimitives 原语交互', () => {
    it('renders SpotlightCard, BorderBeam, NumberTicker, TextShimmer, and TechHoodDisclosure', () => {
      const { container } = render(
        <div>
          <SpotlightCard active beam data-testid="spot-card">
            <BorderBeam active />
            <TextShimmer>实时约束校准</TextShimmer>
            <NumberTicker value={18} suffix="ms" />
            <TechHoodDisclosure title="技术引擎盖细节" summary="查看求解指标">
              <div>CP-SAT 求解内核零冲突</div>
            </TechHoodDisclosure>
          </SpotlightCard>
        </div>,
      );

      expect(screen.getByTestId('spot-card')).toBeTruthy();
      expect(screen.getByText('实时约束校准')).toBeTruthy();
      expect(container.textContent).toContain('ms');

      const toggleBtn = screen.getByRole('button', { name: /技术引擎盖细节/ });
      expect(screen.queryByText('CP-SAT 求解内核零冲突')).toBeNull();
      fireEvent.click(toggleBtn);
      expect(screen.getByText('CP-SAT 求解内核零冲突')).toBeTruthy();
    });

    it('toggles recording state on VoiceWaveButton', () => {
      const onToggle = vi.fn();
      const { rerender } = render(
        <VoiceWaveButton recording={false} onToggle={onToggle} label="开始语音记录" showWaveform />,
      );

      const button = screen.getByRole('button', { name: /开始语音记录/ });
      fireEvent.click(button);
      expect(onToggle).toHaveBeenCalledTimes(1);

      rerender(
        <VoiceWaveButton
          recording
          onToggle={onToggle}
          label="停止语音记录"
          showWaveform
          elapsedLabel="00:04"
        />,
      );
      const stopButton = screen.getByRole('button', { name: /停止语音记录/ });
      fireEvent.click(stopButton);
      expect(onToggle).toHaveBeenCalledTimes(2);
    });

    it('switches causal loop explanation on hover/click and expands technical hood disclosure', () => {
      const onSelectNode = vi.fn();
      render(<InteractiveLoopDiagram onSelectNode={onSelectNode} />);

      const step2Trigger = screen.getByText(/硬约束排期求解/);
      fireEvent.click(step2Trigger);
      expect(onSelectNode).toHaveBeenCalled();
      expect(onSelectNode.mock.calls[0]?.[0]?.title).toContain('硬约束排期求解');

      const step5Trigger = screen.getByText(/夜间复盘/);
      fireEvent.mouseEnter(step5Trigger);

      const hoodButton = screen.getByRole('button', { name: /技术引擎盖细节/ });
      fireEvent.click(hoodButton);
      expect(hoodButton.getAttribute('aria-expanded')).toBe('true');
    });
  });

  describe('3. ShowcaseLandingPage 首屏与 4 张活体微预览能力卡', () => {
    it('renders hero headline, triggers CTA callbacks, interacts with all 4 micro-preview cards, and expands tech hood details', async () => {
      const onEnterWorkspace = vi.fn();
      const onOpenLab = vi.fn();
      const onLoadDemoData = vi.fn().mockResolvedValue(undefined);
      const onOpenVoiceCapture = vi.fn();

      render(
        <ShowcaseLandingPage
          onEnterWorkspace={onEnterWorkspace}
          onOpenLab={onOpenLab}
          onLoadDemoData={onLoadDemoData}
          onOpenVoiceCapture={onOpenVoiceCapture}
        />,
      );

      expect(screen.getByText(/不只是待办，你的个人执行副脑/)).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: /进入工作台/ }));
      expect(onEnterWorkspace).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole('button', { name: /观看正反对比实验/ }));
      expect(onOpenLab).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole('button', { name: /一键装填演示数据/ }));
      await waitFor(() => {
        expect(onLoadDemoData).toHaveBeenCalledTimes(1);
      });

      const voiceButtons = screen.queryAllByRole('button', { name: /语音倾倒灵感/ });
      expect(voiceButtons.length).toBeGreaterThanOrEqual(1);
      fireEvent.click(voiceButtons[0]);
      expect(onOpenVoiceCapture).toHaveBeenCalledTimes(1);

      // Card 1: 排期沙盘微预览（冲突态 -> 一键求解后）
      const scheduleCard = screen.getByTestId('micro-preview-schedule');
      expect(within(scheduleCard).getByText(/过载冲突/)).toBeTruthy();
      fireEvent.click(within(scheduleCard).getByRole('button', { name: '一键求解后' }));
      expect(within(scheduleCard).getByText(/负载安全/)).toBeTruthy();
      expect(within(scheduleCard).getByText(/求解耗时 14ms/)).toBeTruthy();

      // Card 2: 微信实时闭环微预览（场景切换）
      const wechatCard = screen.getByTestId('micro-preview-wechat');
      expect(within(wechatCard).getByText(/今晚临时加班/)).toBeTruthy();
      fireEvent.click(within(wechatCard).getByRole('button', { name: '例会提前改期' }));
      expect(within(wechatCard).getByText(/明早导师例会提前到九点/)).toBeTruthy();

      // Card 3: 夜间复盘方法卡微预览（沉淀方法卡 <-> 记录卡）
      const reviewCard = screen.getByTestId('micro-preview-review');
      expect(within(reviewCard).getByText(/法则 #14/)).toBeTruthy();
      fireEvent.click(within(reviewCard).getByRole('button', { name: '记录卡' }));
      expect(within(reviewCard).getByText(/今日执行偏差摘要/)).toBeTruthy();

      // Card 4: 外部 AI 接入微预览（越权写入拦截 <-> 合法排期放行）
      const externalCard = screen.getByTestId('micro-preview-external-ai');
      expect(within(externalCard).getByText(/护栏拦截 · 拒绝越权写入/)).toBeTruthy();
      fireEvent.click(within(externalCard).getByRole('button', { name: '合法排期放行' }));
      expect(within(externalCard).getByText(/审校放行 · 生成差异预览/)).toBeTruthy();

      // 展开「技术引擎盖细节」
      const techHoodButtons = screen.getAllByRole('button', { name: /技术引擎盖细节/ });
      expect(techHoodButtons.length).toBeGreaterThanOrEqual(1);
      fireEvent.click(techHoodButtons[0]);
      expect(techHoodButtons[0].getAttribute('aria-expanded')).toBe('true');
    });
  });

  describe('4. AbComparisonLab 正反对比实验与离线兜底', () => {
    it('falls back cleanly on HTTP 404, runs 6 stress cases progressively, and mounts ECharts container without throwing', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(createNotFoundResponse());

      const directResult = await runAbBenchmark();
      expect(directResult.source).toBe('offline-fallback');
      expect(directResult.cases).toHaveLength(6);
      expect(directResult.dimensions).toHaveLength(5);
      const sumSolveMs = directResult.cases.reduce((acc, item) => acc + item.goalRouteSolveMs, 0);
      expect(sumSolveMs).toBe(directResult.totalSolveMs);

      const onComplete = vi.fn();
      const { container } = render(<AbComparisonLab onComplete={onComplete} />);

      const chartContainer = screen.getByTestId('ab-echarts-container');
      expect(chartContainer).toBeTruthy();

      const runButton = screen.getByRole('button', { name: /运行 6 项压力对比实验/ });
      fireEvent.click(runButton);

      await waitFor(
        () => {
          expect(onComplete).toHaveBeenCalledTimes(1);
        },
        { timeout: 6000 },
      );

      expect(fetchSpy).toHaveBeenCalled();
      expect(onComplete.mock.calls[0]?.[0]?.source).toBe('offline-fallback');
      expect(onComplete.mock.calls[0]?.[0]?.guardrailsPassed).toBe(6);

      expect(screen.getByText(/精力过载压测/)).toBeTruthy();
      expect(screen.getByText(/已完成任务保护/)).toBeTruthy();
      expect(screen.getByText(/提示词注入攻防/)).toBeTruthy();
      expect(screen.getByText(/前置依赖一致性/)).toBeTruthy();
      expect(screen.getByText(/历史承诺防碰撞/)).toBeTruthy();
      expect(screen.getByText(/误操作原子回滚/)).toBeTruthy();
      expect(container.textContent).toContain('6/6');

      // 5 维量化指标摘要稳定可读
      expect(screen.getByText('约束满足率')).toBeTruthy();
      expect(screen.getByText('历史状态保全率')).toBeTruthy();
      expect(screen.getByText('注入拦截稳健度')).toBeTruthy();
      expect(screen.getByText('跨日可执行达成度')).toBeTruthy();
      expect(screen.getByText('变更可审计与回滚度')).toBeTruthy();
    });
  });

  describe('5. BrainDumpModal 语音倾倒箱与无麦克风降级', () => {
    it('supports demo transcript fill, 404 offline cross-goal decomposition, checkbox toggle, and onDispatchActions', async () => {
      const win = window as Window & {
        SpeechRecognition?: unknown;
        webkitSpeechRecognition?: unknown;
      };
      delete win.SpeechRecognition;
      delete win.webkitSpeechRecognition;

      vi.spyOn(globalThis, 'fetch').mockResolvedValue(createNotFoundResponse());

      const directParse = await captureVoiceDump(
        DEMO_VOICE_PRESETS[0] ?? '明天完成论文初稿并去跑步',
      );
      expect(directParse.source).toBe('offline-fallback');
      expect(directParse.actions.length).toBeGreaterThanOrEqual(3);
      // 验证全局约束句不误拆为独立任务，且各行动建议时段互不撞车
      expect(
        directParse.actions.every((item) => !/别超过六小时/.test(item.actionTitle)),
      ).toBe(true);
      expect(
        directParse.actions.some((item) => /6h|6 小时/.test(item.constraintNote)),
      ).toBe(true);
      const directSlots = directParse.actions.map((item) => item.suggestedSlot);
      expect(new Set(directSlots).size).toBe(directSlots.length);

      const onClose = vi.fn();
      const onDispatchActions = vi.fn();

      render(
        <BrainDumpModal open onClose={onClose} onDispatchActions={onDispatchActions} />,
      );

      expect(screen.getByRole('dialog')).toBeTruthy();

      const fillButton = screen.getByRole('button', { name: /填入演示语音文案/ });
      fireEvent.click(fillButton);

      let checkboxes = await waitFor(
        () => {
          const found = screen.queryAllByRole('checkbox');
          if (found.length === 0) {
            const parseBtn = screen.queryByRole('button', { name: /智能拆解行动/ });
            if (parseBtn && !(parseBtn as HTMLButtonElement).disabled) {
              fireEvent.click(parseBtn);
            }
            throw new Error('waiting for decomposed actions');
          }
          return found;
        },
        { timeout: 4000 },
      );

      expect(checkboxes.length).toBeGreaterThanOrEqual(3);
      const initialCount = checkboxes.length;

      // 取消勾选第一项，验证分发回调仅收到剩余勾选行动
      fireEvent.click(checkboxes[0]);

      checkboxes = screen.getAllByRole('checkbox');
      const checkedCount = checkboxes.filter(
        (box) => (box as HTMLInputElement).checked || box.getAttribute('aria-checked') === 'true',
      ).length;
      expect(checkedCount).toBe(initialCount - 1);

      const dispatchBtn = screen.getByRole('button', { name: /确认分发选中行动/ });
      fireEvent.click(dispatchBtn);

      await waitFor(() => {
        expect(onDispatchActions).toHaveBeenCalledTimes(1);
      });

      const dispatched = onDispatchActions.mock.calls[0]?.[0] as VoiceCapturedAction[];
      expect(Array.isArray(dispatched)).toBe(true);
      expect(dispatched.length).toBe(initialCount - 1);
      const uniqueGoals = new Set(dispatched.map((item) => item.goalTitle));
      expect(uniqueGoals.size).toBeGreaterThanOrEqual(2);
    });
  });
});
