import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import * as ShowcaseModule from './index';
import {
  AB_LAB_STORAGE_KEY,
  AbComparisonLab,
  AnimatedTabs,
  BorderBeam,
  BrainDumpModal,
  DEMO_VOICE_PRESETS,
  HeroProductStage,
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
  readShowcaseCsrfToken,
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

function clearAuthCookies() {
  document.cookie = 'gr_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
}

describe('F4 Flagship Showcase Kit (GoalRoute 4.0)', () => {
  const originalSpeechRecognition = (
    window as Window & { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }
  ).SpeechRecognition;
  const originalWebkitSpeechRecognition = (
    window as Window & { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }
  ).webkitSpeechRecognition;

  beforeEach(() => {
    window.sessionStorage.clear();
    clearAuthCookies();
    document.documentElement.dataset.theme = 'dark';
    document.documentElement.classList.add('dark');
    document.documentElement.classList.remove('light');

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
    window.sessionStorage.clear();
    clearAuthCookies();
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
    it('exports all flagship components, craft bridges, API helpers, and presets', () => {
      expect(ShowcaseModule.ShowcaseLandingPage).toBe(ShowcaseLandingPage);
      expect(ShowcaseModule.AbComparisonLab).toBe(AbComparisonLab);
      expect(ShowcaseModule.BrainDumpModal).toBe(BrainDumpModal);
      expect(ShowcaseModule.HeroProductStage).toBe(HeroProductStage);
      expect(ShowcaseModule.ShowcasePrimitives).toBe(ShowcasePrimitives);
      expect(ShowcaseModule.SpotlightCard).toBe(SpotlightCard);
      expect(ShowcaseModule.BorderBeam).toBe(BorderBeam);
      expect(ShowcaseModule.NumberTicker).toBe(NumberTicker);
      expect(ShowcaseModule.AnimatedTabs).toBe(AnimatedTabs);
      expect(ShowcaseModule.TextShimmer).toBe(TextShimmer);
      expect(ShowcaseModule.VoiceWaveButton).toBe(VoiceWaveButton);
      expect(ShowcaseModule.InteractiveLoopDiagram).toBe(InteractiveLoopDiagram);
      expect(ShowcaseModule.TechHoodDisclosure).toBe(TechHoodDisclosure);
      expect(ShowcaseModule.SHOWCASE_SPRINGS).toBe(SHOWCASE_SPRINGS);
      expect(ShowcaseModule.runAbBenchmark).toBe(runAbBenchmark);
      expect(ShowcaseModule.captureVoiceDump).toBe(captureVoiceDump);
      expect(ShowcaseModule.readShowcaseCsrfToken).toBe(readShowcaseCsrfToken);
      expect(Array.isArray(DEMO_VOICE_PRESETS)).toBe(true);
      expect(DEMO_VOICE_PRESETS.length).toBeGreaterThanOrEqual(3);

      expect(ShowcasePrimitives.SpotlightCard).toBe(SpotlightCard);
      expect(ShowcasePrimitives.BorderBeam).toBe(BorderBeam);
      expect(ShowcasePrimitives.NumberTicker).toBe(NumberTicker);
      expect(ShowcasePrimitives.AnimatedTabs).toBe(AnimatedTabs);
      expect(ShowcasePrimitives.TextShimmer).toBe(TextShimmer);
      expect(ShowcasePrimitives.VoiceWaveButton).toBe(VoiceWaveButton);
      expect(ShowcasePrimitives.InteractiveLoopDiagram).toBe(InteractiveLoopDiagram);
      expect(ShowcasePrimitives.TechHoodDisclosure).toBe(TechHoodDisclosure);
      expect(ShowcasePrimitives.SHOWCASE_SPRINGS).toBe(SHOWCASE_SPRINGS);
    });
  });

  describe('2. P0-1 CSRF 与 Cookie 凭据修复（benchmarkApi.ts）', () => {
    it('sends credentials: include and X-XSRF-TOKEN extracted from gr_csrf cookie on runAbBenchmark POST', async () => {
      document.cookie = 'gr_csrf=gr-token-9988; path=/';
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(createNotFoundResponse());

      const result = await runAbBenchmark();
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
      expect(url).toBe('/api/v1/benchmark/run-ab');
      expect(init.method).toBe('POST');
      expect(init.credentials).toBe('include');
      expect((init.headers as Record<string, string>)['X-XSRF-TOKEN']).toBe('gr-token-9988');

      // 离线 404 平滑降级，6 项压测单次求解均 <= 18ms 且无 14ms 冲突口径
      expect(result.source).toBe('offline-fallback');
      expect(result.cases).toHaveLength(6);
      expect(result.dimensions).toHaveLength(5);
      expect(result.cases.every((c) => c.goalRouteSolveMs <= 18 && c.goalRouteSolveMs !== 14)).toBe(
        true,
      );
      const sumSolveMs = result.cases.reduce((acc, item) => acc + item.goalRouteSolveMs, 0);
      expect(sumSolveMs).toBe(result.totalSolveMs);
    });

    it('falls back to XSRF-TOKEN cookie when gr_csrf is absent on captureVoiceDump POST', async () => {
      document.cookie = 'XSRF-TOKEN=xsrf-fallback-42; path=/';
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(createNotFoundResponse());

      const result = await captureVoiceDump(DEMO_VOICE_PRESETS[0]);
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
      expect(url).toBe('/api/v1/benchmark/voice-capture');
      expect(init.method).toBe('POST');
      expect(init.credentials).toBe('include');
      expect((init.headers as Record<string, string>)['X-XSRF-TOKEN']).toBe('xsrf-fallback-42');

      expect(result.source).toBe('offline-fallback');
      expect(result.actions.length).toBeGreaterThanOrEqual(3);
      expect(result.parseLatencyMs).toBeLessThanOrEqual(18);
    });
  });

  describe('3. ShowcasePrimitives 原语与 6 环能力卡交互', () => {
    it('renders SpotlightCard, BorderBeam, NumberTicker, TextShimmer, and TechHoodDisclosure', () => {
      const { container } = render(
        <div>
          <SpotlightCard active beam data-testid="spot-card">
            <BorderBeam active tone="amber" />
            <TextShimmer>实时约束校准</TextShimmer>
            <NumberTicker value={18} suffix="ms" />
            <TechHoodDisclosure title="展开技术明细" summary="查看求解指标">
              <div>CP-SAT 求解内核零冲突</div>
            </TechHoodDisclosure>
          </SpotlightCard>
        </div>,
      );

      expect(screen.getByTestId('spot-card')).toBeTruthy();
      expect(screen.getByText('实时约束校准')).toBeTruthy();
      expect(container.textContent).toContain('18ms');

      const toggleBtn = screen.getByRole('button', { name: /展开技术明细/ });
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

    it('switches causal loop explanation on click/hover and expands technical details', () => {
      const onSelectNode = vi.fn();
      render(<InteractiveLoopDiagram onSelectNode={onSelectNode} />);

      const step2Trigger = screen.getByText(/防过载智能排期/);
      fireEvent.click(step2Trigger);
      expect(onSelectNode).toHaveBeenCalled();
      expect(onSelectNode.mock.calls[0]?.[0]?.title).toContain('防过载智能排期');

      const step5Trigger = screen.getByText(/夜间复盘与播客伴学/);
      fireEvent.mouseEnter(step5Trigger);

      const hoodButton = screen.getByRole('button', { name: /展开技术明细/ });
      fireEvent.click(hoodButton);
      expect(hoodButton.getAttribute('aria-expanded')).toBe('true');
    });
  });

  describe('4. P1-14 ShowcaseLandingPage 悬浮导航、5 场景产品舞台与 4 项人话指标', () => {
    it('renders floating brand nav, theme toggle, 5 interactive product stage scenes, 4 human metrics, and zero banned jargon', async () => {
      const onEnterWorkspace = vi.fn();
      const onOpenLab = vi.fn();
      const onLoadDemoData = vi.fn().mockResolvedValue(undefined);
      const onOpenVoiceCapture = vi.fn();

      const { container } = render(
        <ShowcaseLandingPage
          onEnterWorkspace={onEnterWorkspace}
          onOpenLab={onOpenLab}
          onLoadDemoData={onLoadDemoData}
          onOpenVoiceCapture={onOpenVoiceCapture}
        />,
      );

      // 首屏主标题与悬浮导航锚点
      expect(screen.getByRole('heading', { level: 1 }).textContent).toContain(
        '不只是待办，你的个人执行副脑',
      );
      expect(screen.getByRole('link', { name: '产品舞台' })).toBeTruthy();
      expect(screen.getByRole('link', { name: '六环能力' })).toBeTruthy();
      expect(screen.getByRole('link', { name: '对比实验' })).toBeTruthy();

      // 深浅主题切换（无 Provider 时亦同步 document.documentElement）
      const themeToggle = screen.getByTestId('showcase-theme-toggle');
      expect(themeToggle.textContent).toContain('浅色');
      fireEvent.click(themeToggle);
      expect(document.documentElement.dataset.theme).toBe('light');
      expect(themeToggle.textContent).toContain('深色');

      // CTA 回调验证
      fireEvent.click(screen.getByTestId('hero-enter-workspace'));
      expect(onEnterWorkspace).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByTestId('hero-open-lab'));
      expect(onOpenLab).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByTestId('hero-voice-capture'));
      expect(onOpenVoiceCapture).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByTestId('hero-load-demo'));
      await waitFor(() => {
        expect(onLoadDemoData).toHaveBeenCalledTimes(1);
      });

      // 4 项人话实测指标带
      const metricsBand = screen.getByTestId('hero-metrics-band');
      expect(within(metricsBand).getByText('绝不过载排期')).toBeTruthy();
      expect(within(metricsBand).getByText('18ms 瞬时重排')).toBeTruthy();
      expect(within(metricsBand).getByText('随时一键撤销')).toBeTruthy();
      expect(within(metricsBand).getByText('全端实时同步')).toBeTruthy();

      // 5 场景双层磨砂产品舞台切换
      const stage = screen.getByTestId('hero-product-stage');
      // 场景 1：个人助手
      expect(within(stage).getByTestId('stage-scene-assistant')).toBeTruthy();
      fireEvent.click(within(stage).getByRole('button', { name: '检查本周负荷' }));
      expect(within(stage).getByText(/周四傍晚负荷偏紧/)).toBeTruthy();

      // 场景 2：排期沙盘
      fireEvent.click(within(stage).getByRole('tab', { name: /排期沙盘/ }));
      expect(within(stage).getByTestId('stage-scene-sandbox')).toBeTruthy();
      fireEvent.click(within(stage).getByRole('button', { name: /冲突过载态/ }));
      expect(within(stage).getByText(/检测到时间撞车与精力过载/)).toBeTruthy();
      fireEvent.click(within(stage).getByRole('button', { name: /18ms 重排平衡态/ }));
      expect(within(stage).getByText(/18ms 完成重排/)).toBeTruthy();

      // 场景 3：双人播客
      fireEvent.click(within(stage).getByRole('tab', { name: /双人播客/ }));
      expect(within(stage).getByTestId('stage-scene-podcast')).toBeTruthy();
      expect(within(stage).getByText(/中文双人伴学播客/)).toBeTruthy();

      // 场景 4：专家圆桌
      fireEvent.click(within(stage).getByRole('tab', { name: /专家圆桌/ }));
      expect(within(stage).getByTestId('stage-scene-roundtable')).toBeTruthy();
      fireEvent.click(within(stage).getByRole('button', { name: /一键转为排期提案/ }));
      expect(within(stage).getByText(/已转为可执行提案/)).toBeTruthy();

      // 场景 5：B站与微信
      fireEvent.click(within(stage).getByRole('tab', { name: /B站与微信/ }));
      expect(within(stage).getByTestId('stage-scene-ecosystem')).toBeTruthy();
      fireEvent.click(within(stage).getByRole('button', { name: '周末集中冲刺' }));
      expect(within(stage).getByText(/周六上午 3.5h/)).toBeTruthy();

      // 默认视图严禁研发黑话与 14ms 冲突值
      const visibleText = container.textContent ?? '';
      for (const banned of [
        '硬护栏零击穿',
        '原子快照',
        '离线高保真模拟器',
        'Alabaster',
        'Obsidian',
        'Confirm Apply',
        '14ms',
      ]) {
        expect(visibleText).not.toContain(banned);
      }

      // 展开技术明细折叠面板
      const detailButtons = screen.getAllByRole('button', { name: /展开技术明细/ });
      expect(detailButtons.length).toBeGreaterThanOrEqual(1);
      fireEvent.click(detailButtons[0]);
      expect(detailButtons[0].getAttribute('aria-expanded')).toBe('true');
    });
  });

  describe('5. P1-12 AbComparisonLab 持久化恢复与重置清理', () => {
    it('persists completed benchmark results to sessionStorage across unmount/remount and clears only on reset', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(createNotFoundResponse());

      const onComplete = vi.fn();
      const firstMount = render(<AbComparisonLab onComplete={onComplete} />);

      expect(screen.getByTestId('ab-echarts-container')).toBeTruthy();

      fireEvent.click(screen.getByTestId('ab-run-button'));

      await waitFor(
        () => {
          expect(onComplete).toHaveBeenCalledTimes(1);
        },
        { timeout: 6000 },
      );

      // 确认写入 sessionStorage
      const savedRaw = window.sessionStorage.getItem(AB_LAB_STORAGE_KEY);
      expect(savedRaw).toBeTruthy();
      expect(firstMount.container.textContent).toContain('6/6');

      // 模拟切页卸载再重挂载：无需点击运行即自动恢复完整结果
      firstMount.unmount();

      const secondMount = render(<AbComparisonLab />);
      expect(secondMount.container.textContent).toContain('6/6');
      expect(secondMount.container.textContent).toContain('结果已保存');
      expect(screen.getByText('排期合规率')).toBeTruthy();
      expect(screen.getByText('历史保全率')).toBeTruthy();
      expect(screen.getByText('安全拦截率')).toBeTruthy();
      expect(screen.getByText('跨日达成度')).toBeTruthy();
      expect(screen.getByText('撤销还原度')).toBeTruthy();

      // 仅点击「重置实验」时才清空持久化缓存
      fireEvent.click(screen.getByTestId('ab-reset-button'));
      expect(window.sessionStorage.getItem(AB_LAB_STORAGE_KEY)).toBeNull();
      expect(secondMount.container.textContent).toContain('6 项典型场景就绪');
    });
  });

  describe('6. BrainDumpModal 语音倾倒箱与 goalroute:data-mutated 事件派发', () => {
    it('decomposes voice text offline, supports checkbox toggling, invokes onDispatchActions, and dispatches goalroute:data-mutated', async () => {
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
      expect(
        directParse.actions.every((item) => !/别超过六小时/.test(item.actionTitle)),
      ).toBe(true);
      const directSlots = directParse.actions.map((item) => item.suggestedSlot);
      expect(new Set(directSlots).size).toBe(directSlots.length);

      const onClose = vi.fn();
      const onDispatchActions = vi.fn();
      const mutatedListener = vi.fn();
      window.addEventListener('goalroute:data-mutated', mutatedListener);

      try {
        render(
          <BrainDumpModal open onClose={onClose} onDispatchActions={onDispatchActions} />,
        );

        expect(screen.getByRole('dialog')).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: /填入示例语音文案/ }));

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

        // 取消勾选第一项
        fireEvent.click(checkboxes[0]);

        checkboxes = screen.getAllByRole('checkbox');
        const checkedCount = checkboxes.filter(
          (box) => (box as HTMLInputElement).checked || box.getAttribute('aria-checked') === 'true',
        ).length;
        expect(checkedCount).toBe(initialCount - 1);

        fireEvent.click(screen.getByRole('button', { name: /确认分发选中行动/ }));

        await waitFor(() => {
          expect(onDispatchActions).toHaveBeenCalledTimes(1);
        });

        const dispatched = onDispatchActions.mock.calls[0]?.[0] as VoiceCapturedAction[];
        expect(dispatched.length).toBe(initialCount - 1);
        const uniqueGoals = new Set(dispatched.map((item) => item.goalTitle));
        expect(uniqueGoals.size).toBeGreaterThanOrEqual(2);

        // 验证派发全局刷新事件 goalroute:data-mutated
        expect(mutatedListener).toHaveBeenCalledTimes(1);
        const dispatchedEvent = mutatedListener.mock.calls[0]?.[0] as CustomEvent<{
          source: string;
          count: number;
        }>;
        expect(dispatchedEvent.detail.source).toBe('brain-dump');
        expect(dispatchedEvent.detail.count).toBe(initialCount - 1);
      } finally {
        window.removeEventListener('goalroute:data-mutated', mutatedListener);
      }
    });
  });
});
