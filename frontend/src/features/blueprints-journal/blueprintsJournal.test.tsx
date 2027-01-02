import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BLUEPRINT_CATALOG,
  BLUEPRINT_CATEGORIES,
  BlueprintMarketModal,
  DailyCheckinWidget,
  ENERGY_LEVEL_LABELS,
  GOALROUTE_DATA_MUTATED_EVENT,
  MOOD_META,
  MOOD_ORDER,
  calculateEstimatedWeeks,
  fetchBlueprints,
  fetchDailyCheckins,
  installBlueprint,
  submitDailyCheckin,
} from './index';
import { buildMoodEfficiencyChartOption } from './journalChartOption';

const EMOJI_PATTERN = /[\p{Extended_Pictographic}\u{1F300}-\u{1FAFF}]/u;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function clearCookies() {
  document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  document.cookie = 'gr_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
}

describe('blueprints-journal API & data contracts', () => {
  beforeEach(() => {
    clearCookies();
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    clearCookies();
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('内置 10 套中国实战蓝图且覆盖 5 枚分类胶囊，不含任何 Emoji 字符', () => {
    expect(BLUEPRINT_CATALOG).toHaveLength(10);
    expect(BLUEPRINT_CATEGORIES.map((item) => item.label)).toEqual([
      '全部',
      '毕业与学术',
      '求职与技术',
      '考证与语言',
      '精力与生活',
    ]);

    for (const bp of BLUEPRINT_CATALOG) {
      const stageSum = bp.stages.reduce(
        (sum, stage) => sum + stage.tasks.reduce((inner, task) => inner + task.estimatedMinutes, 0),
        0,
      );
      expect(stageSum).toBe(bp.totalEstimatedMinutes);
      expect(EMOJI_PATTERN.test(bp.title + bp.subtitle + bp.summary)).toBe(false);
    }
  });

  it('fetchBlueprints 在 404 与离线网络故障时均平滑降级至 10 套精选蓝图', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(jsonResponse({ detail: 'Not found' }, 404));
    const from404 = await fetchBlueprints();
    expect(from404.source).toBe('local');
    expect(from404.items).toHaveLength(10);

    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const fromOffline = await fetchBlueprints({ category: 'career' });
    expect(fromOffline.source).toBe('local');
    expect(fromOffline.items).toHaveLength(3);
    expect(fromOffline.items.every((item) => item.category === 'career')).toBe(true);
  });

  it('calculateEstimatedWeeks 随每周投入分钟实时重算预计周数与日均分钟', () => {
    const slow = calculateEstimatedWeeks(3600, 180);
    const medium = calculateEstimatedWeeks(3600, 360);
    const sprint = calculateEstimatedWeeks(3600, 900);

    expect(slow.weeks).toBe(20);
    expect(medium.weeks).toBe(10);
    expect(sprint.weeks).toBe(4);
    expect(slow.dailyAvgMinutes).toBeLessThan(medium.dailyAvgMinutes);
    expect(medium.dailyAvgMinutes).toBeLessThan(sprint.dailyAvgMinutes);
  });

  it('installBlueprint 携带 credentials: include 与 X-XSRF-TOKEN，缺 cookie 时拉取 /auth/csrf 并派发 goalroute:data-mutated', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/auth/csrf')) {
        document.cookie = 'XSRF-TOKEN=csrf_bp_token_123; path=/';
        return jsonResponse({ ok: true }, 200);
      }
      if (url.includes('/blueprints/grad-thesis-90d/install')) {
        return jsonResponse(
          {
            goal_id: 'goal_api_thesis_001',
            slug: 'grad-thesis-90d',
            weekly_minutes: 450,
            estimated_weeks: 8,
            imported_flashcard_count: 36,
          },
          200,
        );
      }
      return jsonResponse({}, 404);
    });

    const mutatedEvents: CustomEvent[] = [];
    const listener = (event: Event) => mutatedEvents.push(event as CustomEvent);
    window.addEventListener(GOALROUTE_DATA_MUTATED_EVENT, listener);

    const result = await installBlueprint('grad-thesis-90d', {
      weeklyMinutes: 450,
      importFlashcards: true,
    });

    window.removeEventListener(GOALROUTE_DATA_MUTATED_EVENT, listener);

    expect(result.goalId).toBe('goal_api_thesis_001');
    expect(result.persistedVia).toBe('api');
    expect(result.importedFlashcardCount).toBe(36);

    const csrfCall = fetchSpy.mock.calls.find(([url]) => String(url).includes('/auth/csrf'));
    expect(csrfCall).toBeDefined();

    const postCall = fetchSpy.mock.calls.find(([url]) =>
      String(url).includes('/blueprints/grad-thesis-90d/install'),
    );
    expect(postCall).toBeDefined();
    const init = postCall?.[1] as RequestInit;
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    const headers = init.headers as Record<string, string>;
    expect(headers['X-XSRF-TOKEN']).toBe('csrf_bp_token_123');

    expect(mutatedEvents).toHaveLength(1);
    expect(mutatedEvents[0].detail).toMatchObject({
      type: 'blueprint-installed',
      goalId: 'goal_api_thesis_001',
      slug: 'grad-thesis-90d',
    });
  });

  it('submitDailyCheckin 携带 credentials: include 与 X-XSRF-TOKEN（读取 gr_csrf）并派发联动事件', async () => {
    document.cookie = 'gr_csrf=csrf_journal_999; path=/';

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/journal/checkins')) {
        return jsonResponse({ detail: 'Not implemented yet' }, 404);
      }
      return jsonResponse({}, 404);
    });

    const mutatedEvents: CustomEvent[] = [];
    const listener = (event: Event) => mutatedEvents.push(event as CustomEvent);
    window.addEventListener(GOALROUTE_DATA_MUTATED_EVENT, listener);

    const { record, summary } = await submitDailyCheckin({
      mood: 'breakthrough',
      energyLevel: 5,
      period: 'morning',
      note: '把核心状态机边界全部跑通了',
    });

    window.removeEventListener(GOALROUTE_DATA_MUTATED_EVENT, listener);

    expect(record.mood).toBe('breakthrough');
    expect(record.energyLevel).toBe(5);
    expect(record.persistedVia).toBe('local');
    expect(summary.checkins[0]?.note).toBe('把核心状态机边界全部跑通了');
    expect(summary.insightText.length).toBeGreaterThan(10);

    const postCall = fetchSpy.mock.calls.find(([url]) => String(url).includes('/journal/checkins'));
    expect(postCall).toBeDefined();
    const init = postCall?.[1] as RequestInit;
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    const headers = init.headers as Record<string, string>;
    expect(headers['X-XSRF-TOKEN']).toBe('csrf_journal_999');

    expect(mutatedEvents).toHaveLength(1);
    expect(mutatedEvents[0].detail).toMatchObject({
      type: 'daily-checkin-created',
      checkinId: record.id,
      mood: 'breakthrough',
      energyLevel: 5,
    });
  });

  it('fetchDailyCheckins 404 降级返回 14 天中文基线，ECharts 配置双主题所有字号均 >= 13px', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(jsonResponse({}, 404));
    const summary = await fetchDailyCheckins();
    expect(summary.source).toBe('local');
    expect(summary.checkins.length).toBeGreaterThanOrEqual(14);
    expect(summary.moodStats).toHaveLength(5);

    for (const theme of ['dark', 'light'] as const) {
      const option = buildMoodEfficiencyChartOption(summary.moodStats, theme);
      expect((option.textStyle as { fontSize?: number })?.fontSize).toBeGreaterThanOrEqual(13);
      const yAxis = option.yAxis as { axisLabel?: { fontSize?: number } };
      expect(yAxis.axisLabel?.fontSize).toBeGreaterThanOrEqual(13);
      const xAxes = option.xAxis as Array<{ axisLabel?: { fontSize?: number } }>;
      for (const axis of xAxes) {
        if (axis.axisLabel?.fontSize !== undefined) {
          expect(axis.axisLabel.fontSize).toBeGreaterThanOrEqual(13);
        }
      }
      const series = option.series as Array<{ label?: { fontSize?: number } }>;
      for (const item of series) {
        expect(item.label?.fontSize).toBeGreaterThanOrEqual(13);
      }
    }
  });
});

describe('BlueprintMarketModal 交互集成测试', () => {
  beforeEach(() => {
    clearCookies();
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/auth/csrf')) {
        document.cookie = 'XSRF-TOKEN=ui_bp_csrf_42; path=/';
        return jsonResponse({ ok: true }, 200);
      }
      return jsonResponse({ detail: 'Not found' }, 404);
    });
  });

  afterEach(() => {
    cleanup();
    clearCookies();
    vi.restoreAllMocks();
  });

  it('支持 5 分类胶囊筛选、搜索过滤与清空恢复', async () => {
    render(<BlueprintMarketModal open inline />);

    await waitFor(() => {
      expect(screen.getByText('当前展示 10 套蓝图')).toBeTruthy();
    });

    // 切换到「考证与语言」分类（应为 2 套）
    const certBtn = screen.getByRole('button', { name: /考证与语言/ });
    fireEvent.click(certBtn);
    expect(certBtn.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('当前展示 2 套蓝图')).toBeTruthy();
    expect(screen.getByRole('button', { name: /雅思 7\.0 听说读写 8 周通关/ })).toBeTruthy();

    // 切回「全部」并用搜索框过滤「秋招」
    fireEvent.click(screen.getByRole('button', { name: /全部/ }));
    const searchInput = screen.getByRole('searchbox', { name: '搜索蓝图路线' });
    fireEvent.change(searchInput, { target: { value: '秋招' } });
    expect(screen.getByText('匹配 1 套蓝图')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '秋招大厂研发 8 周突击路线' })).toBeTruthy();

    // 清空搜索
    fireEvent.click(screen.getByRole('button', { name: '清空搜索关键词' }));
    expect(screen.getByText('当前展示 10 套蓝图')).toBeTruthy();
  });

  it('拖动每周投入滑块实时重算完成周数，支持防遗忘闪卡开关与示例展开，并一键克隆触发回调与事件', async () => {
    const onInstalled = vi.fn();
    const mutatedEvents: CustomEvent[] = [];
    const listener = (event: Event) => mutatedEvents.push(event as CustomEvent);
    window.addEventListener(GOALROUTE_DATA_MUTATED_EVENT, listener);

    render(<BlueprintMarketModal open onInstalled={onInstalled} />);

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeTruthy();
    });

    // 默认选中「毕业论文 90 天冲刺路线」（3600 分钟，默认 300 分钟/周 -> 约 12 周）
    const slider = screen.getByRole('slider', { name: '我每周可投入分钟数' }) as HTMLInputElement;
    expect(slider.value).toBe('300');
    expect(slider.getAttribute('aria-valuetext')).toContain('12 周');

    // 拖动滑块到 600 分钟/周 -> 约 6 周
    fireEvent.change(slider, { target: { value: '600' } });
    expect(slider.value).toBe('600');
    expect(slider.getAttribute('aria-valuetext')).toContain('6 周');

    // 展开示例闪卡并切换开关关闭
    const expandBtn = screen.getByRole('button', { name: /预览示例闪卡/ });
    fireEvent.click(expandBtn);
    expect(expandBtn.getAttribute('aria-expanded')).toBe('true');

    const flashcardSwitch = screen.getByRole('switch', { name: '同步导入配套防遗忘闪卡' });
    expect(flashcardSwitch.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(flashcardSwitch);
    expect(flashcardSwitch.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText(/暂不导入闪卡/)).toBeTruthy();

    // 再切回开启后一键克隆
    fireEvent.click(flashcardSwitch);
    expect(flashcardSwitch.getAttribute('aria-checked')).toBe('true');

    const installBtn = screen.getByRole('button', { name: /一键克隆进我的计划/ });
    fireEvent.click(installBtn);

    await waitFor(() => {
      expect(onInstalled).toHaveBeenCalledTimes(1);
    });

    const [goalId, installResult] = onInstalled.mock.calls[0];
    expect(typeof goalId).toBe('string');
    expect(goalId).toContain('grad-thesis-90d');
    expect(installResult.weeklyMinutes).toBe(600);
    expect(installResult.estimatedWeeks).toBe(6);
    expect(installResult.importedFlashcardCount).toBe(36);

    expect(mutatedEvents.length).toBeGreaterThanOrEqual(1);
    expect(mutatedEvents[0].detail).toMatchObject({
      type: 'blueprint-installed',
      goalId,
      slug: 'grad-thesis-90d',
    });

    window.removeEventListener(GOALROUTE_DATA_MUTATED_EVENT, listener);
  });
});

describe('DailyCheckinWidget 交互与紧凑态测试', () => {
  beforeEach(() => {
    clearCookies();
    window.localStorage.clear();
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/auth/csrf')) {
        document.cookie = 'XSRF-TOKEN=ui_journal_csrf_88; path=/';
        return jsonResponse({ ok: true }, 200);
      }
      return jsonResponse({ detail: 'Not found' }, 404);
    });
  });

  afterEach(() => {
    cleanup();
    clearCookies();
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('完整态渲染 5 种无 Emoji 情绪、5 格精力能量槽，提交「记下此刻」携带 CSRF 并实时刷新统计与精力建议', async () => {
    const onCheckinSaved = vi.fn();
    const mutatedEvents: CustomEvent[] = [];
    const listener = (event: Event) => mutatedEvents.push(event as CustomEvent);
    window.addEventListener(GOALROUTE_DATA_MUTATED_EVENT, listener);

    const { container } = render(
      <DailyCheckinWidget defaultPeriod="morning" onCheckinSaved={onCheckinSaved} />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('checkin-energy-insight')).toBeTruthy();
    });

    // 验证零 Emoji 且 5 种状态完整存在
    expect(EMOJI_PATTERN.test(container.textContent ?? '')).toBe(false);
    for (const mood of MOOD_ORDER) {
      expect(screen.getByRole('radio', { name: MOOD_META[mood].label })).toBeTruthy();
    }

    // 切换情绪为「高能」，点击第 5 格精力能量槽
    const energizedRadio = screen.getByRole('radio', { name: '高能' });
    fireEvent.click(energizedRadio);
    expect(energizedRadio.getAttribute('aria-checked')).toBe('true');

    const slot5 = screen.getByRole('radio', { name: `精力 5 格 · ${ENERGY_LEVEL_LABELS[5]}` });
    fireEvent.click(slot5);
    expect(slot5.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('checkin-energy-readout').textContent).toContain('5 / 5 格');

    // 输入一句中文并点击「记下此刻」
    const input = screen.getByLabelText('一句话记下此刻状态') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '上午精力很稳，先拿下系统设计章节' } });

    const submitBtn = screen.getByRole('button', { name: '记下此刻' });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(onCheckinSaved).toHaveBeenCalledTimes(1);
    });

    // 验证确认态、输入框清空、统计和精力建议实时更新、事件派发
    expect(input.value).toBe('');
    expect(screen.getByRole('status').textContent).toContain('上午精力很稳，先拿下系统设计章节');
    expect(screen.getByTestId('checkin-energy-insight').textContent).toContain('高能');
    expect(screen.getByTestId('mood-efficiency-summary').textContent).toContain('高能');
    expect(mutatedEvents.length).toBeGreaterThanOrEqual(1);
    expect(mutatedEvents[0].detail).toMatchObject({
      type: 'daily-checkin-created',
      mood: 'energized',
      energyLevel: 5,
    });

    // 核实 POST 请求携带 credentials: include 与 X-XSRF-TOKEN
    const fetchSpy = vi.mocked(globalThis.fetch);
    const postCall = fetchSpy.mock.calls.find(
      ([url, init]) =>
        String(url).includes('/journal/checkins') && (init as RequestInit)?.method === 'POST',
    );
    expect(postCall).toBeDefined();
    const postInit = postCall?.[1] as RequestInit;
    expect(postInit.credentials).toBe('include');
    expect((postInit.headers as Record<string, string>)['X-XSRF-TOKEN']).toBe('ui_journal_csrf_88');

    window.removeEventListener(GOALROUTE_DATA_MUTATED_EVENT, listener);
  });

  it('compact 紧凑模式保留 5 态选择、5 格能量槽、输入与统计建议并隐藏冗余副标题', async () => {
    const { container } = render(<DailyCheckinWidget compact defaultPeriod="evening" />);

    await waitFor(() => {
      expect(screen.getByTestId('checkin-energy-insight')).toBeTruthy();
    });

    const section = container.querySelector('section[data-compact="true"]');
    expect(section).toBeTruthy();
    expect(screen.getByRole('heading', { name: '晚间沉淀 · 状态打卡' })).toBeTruthy();
    expect(screen.queryByText(/15 秒记下当下状态/)).toBeNull();

    const moodRadios = within(section as HTMLElement).getAllByRole('radio');
    // 5 种情绪 + 5 格精力 = 10 个 radio
    expect(moodRadios).toHaveLength(10);
    expect(screen.getByRole('button', { name: '记下此刻' })).toBeTruthy();
    expect(screen.getByTestId('mood-efficiency-summary')).toBeTruthy();
  });
});
