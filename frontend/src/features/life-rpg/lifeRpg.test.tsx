import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  COUNTDOWN_STORAGE_KEY,
  buildFallbackRpgProfile,
  buildFallbackWeeklyChronicle,
  downloadAmbientFocusWav,
  fetchRpgProfile,
  fetchWeeklyChronicle,
  formatWeeklyChronicleSocialCopy,
  loadCustomCountdown,
  saveCustomCountdown,
  synthesizeBinauralWavBlob,
  toggleDailyMicroQuest,
} from './api';
import { BadgeCabinet } from './BadgeCabinet';
import { LifeProgressGrid } from './LifeProgressGrid';
import { LifeRpgPanel } from './LifeRpgPanel';
import { WeeklyChronicleReader } from './WeeklyChronicleReader';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('life-rpg API & audio synthesis', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.cookie = 'gr_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
  });

  it('fetchRpgProfile 在后端返回 200 时直接采用真实数据，404 时平滑降级', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse({
          level: 11,
          rank_title: '长风行者',
          current_xp: 4120,
          next_level_xp: 5000,
          streak_days: 34,
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ detail: 'Not Found' }, 404));

    const live = await fetchRpgProfile();
    expect(live.source).toBe('api');
    expect(live.data.level).toBe(11);
    expect(live.data.title).toBe('长风行者');
    expect(live.data.currentXp).toBe(4120);
    expect(fetchSpy.mock.calls[0]?.[1]).toMatchObject({ credentials: 'include' });

    const fallback = await fetchRpgProfile();
    expect(fallback.source).toBe('local');
    expect(fallback.data.badges).toHaveLength(8);
    expect(fallback.data.radar).toHaveLength(5);
    expect(fallback.data.dailyQuests).toHaveLength(3);
  });

  it('fetchWeeklyChronicle 在 404 时平滑降级且返回完整周刊内容', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(jsonResponse({ detail: 'Not Found' }, 404));

    const result = await fetchWeeklyChronicle();
    expect(result.source).toBe('local');
    expect(result.data.articles.length).toBeGreaterThanOrEqual(4);
    expect(result.data.metrics).toHaveLength(4);
    expect(result.data.headline.length).toBeGreaterThan(6);
  });

  it('synthesizeBinauralWavBlob 生成合法 RIFF/WAVE 立体声 16-bit PCM WAV', async () => {
    const blob = synthesizeBinauralWavBlob({ baseHz: 200, beatHz: 10, durationSeconds: 2 }, 8000);
    expect(blob.type).toBe('audio/wav');
    const arrayBuffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(blob);
    });
    const bytes = new Uint8Array(arrayBuffer);
    const ascii = (start: number, end: number) =>
      String.fromCharCode(...bytes.slice(start, end));
    expect(ascii(0, 4)).toBe('RIFF');
    expect(ascii(8, 12)).toBe('WAVE');
    expect(ascii(12, 16)).toBe('fmt ');
    expect(ascii(36, 40)).toBe('data');
    expect(bytes.byteLength).toBeGreaterThan(44 + 8000 * 4);
  });

  it('downloadAmbientFocusWav 优先请求 /api/v1/audio/ambient-wav，未合并时无缝合成 WAV', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ detail: 'Not Found' }, 404));

    const res = await downloadAmbientFocusWav('gamma-40hz');
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain('/api/v1/audio/ambient-wav');
    expect(fetchSpy.mock.calls[0]?.[1]).toMatchObject({ credentials: 'include' });
    expect(res.source).toBe('synthesized');
    expect(res.filename).toContain('40Hz.wav');
    expect(res.blob.size).toBeGreaterThan(44);
  });

  it('toggleDailyMicroQuest 携带 credentials 与 X-XSRF-TOKEN 并派发 goalroute:data-mutated', async () => {
    document.cookie = 'gr_csrf=csrf-token-window14; path=/';
    const mutatedListener = vi.fn();
    window.addEventListener('goalroute:data-mutated', mutatedListener);

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ detail: 'Not Found' }, 404));

    await toggleDailyMicroQuest('quest-micro-unblock', true);

    const call = fetchSpy.mock.calls[0];
    expect(String(call?.[0])).toContain('/api/v1/rpg/quests/quest-micro-unblock');
    expect(call?.[1]).toMatchObject({
      method: 'PATCH',
      credentials: 'include',
    });
    const headers = call?.[1]?.headers as Record<string, string>;
    expect(headers['X-XSRF-TOKEN']).toBe('csrf-token-window14');
    expect(mutatedListener).toHaveBeenCalledTimes(1);

    window.removeEventListener('goalroute:data-mutated', mutatedListener);
  });

  it('loadCustomCountdown 与 saveCustomCountdown 正确读写 localStorage', () => {
    const initial = loadCustomCountdown();
    expect(initial.title).toBe('毕业答辩倒计时');

    saveCustomCountdown({
      title: '秋季马拉松冲线',
      targetDate: '2027-10-18',
      note: '每周稳步拉练',
    });
    const stored = loadCustomCountdown();
    expect(stored.title).toBe('秋季马拉松冲线');
    expect(stored.targetDate).toBe('2027-10-18');
    expect(window.localStorage.getItem(COUNTDOWN_STORAGE_KEY)).toContain('秋季马拉松冲线');
  });

  it('formatWeeklyChronicleSocialCopy 生成无 Emoji 无黑话的精致中文周刊文案', () => {
    const copy = formatWeeklyChronicleSocialCopy(
      buildFallbackWeeklyChronicle(),
      buildFallbackRpgProfile(),
    );
    expect(copy).toContain('《个人成长周刊》');
    expect(copy).toContain('Lv.7 沉潜策士');
    expect(copy).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(copy).not.toMatch(/mock|ULID|Confirm Apply|模拟器/i);
  });
});

describe('life-rpg UI components', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
  });

  it('LifeProgressGrid 渲染真实等级、三项实时进度与可编辑倒计时并落盘 localStorage', () => {
    const profile = buildFallbackRpgProfile();
    render(
      <LifeProgressGrid
        profile={profile}
        theme="dark"
        now={new Date('2027-01-02T14:30:00+08:00')}
      />,
    );

    expect(screen.getByText('Lv.7')).toBeTruthy();
    expect(screen.getByText('沉潜策士')).toBeTruthy();
    expect(screen.getByText('2027 年度已过')).toBeTruthy();
    expect(screen.getByText('本月进度')).toBeTruthy();
    expect(screen.getByText('今日精力窗口')).toBeTruthy();
    expect(screen.getByText('毕业答辩倒计时')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /设置目标日/ }));
    const titleInput = screen.getByPlaceholderText('例如：毕业答辩倒计时');
    fireEvent.change(titleInput, { target: { value: '系统验收答辩' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(screen.getByText('系统验收答辩')).toBeTruthy();
    expect(window.localStorage.getItem(COUNTDOWN_STORAGE_KEY)).toContain('系统验收答辩');
  });

  it('BadgeCabinet 渲染 8 枚几何金属徽章、五维指标与 3 条微任务，支持点选详情与勾选', () => {
    const profile = buildFallbackRpgProfile();
    const onToggleQuest = vi.fn();

    render(
      <BadgeCabinet
        badges={profile.badges}
        radar={profile.radar}
        dailyQuests={profile.dailyQuests}
        theme="light"
        onToggleQuest={onToggleQuest}
      />,
    );

    const badgeGroup = screen.getByRole('group', { name: '八枚成就徽章' });
    expect(badgeGroup.querySelectorAll('svg').length).toBeGreaterThanOrEqual(8);

    // 点选未解锁徽章「静水流深」查看真实进度与达成依据
    fireEvent.click(screen.getByRole('button', { name: /静水流深/ }));
    expect(screen.getByText('达成条件')).toBeTruthy();
    expect(screen.getByText('真实依据')).toBeTruthy();
    expect(screen.getByText(/再坚持 12 天/)).toBeTruthy();

    // 五维成长指标文案全部可见
    for (const dim of ['执行力', '专注深度', '知识沉淀', '估时准度', '破阻韧性']) {
      expect(screen.getByText(dim)).toBeTruthy();
    }

    // 勾选未完成的副本微任务
    const questButtons = screen.getAllByRole('checkbox');
    expect(questButtons).toHaveLength(3);
    fireEvent.click(questButtons[1]);
    expect(onToggleQuest).toHaveBeenCalledWith(profile.dailyQuests[1].id);
  });

  it('WeeklyChronicleReader 支持复制文案、展开预览、下载双耳节拍 WAV 与打印 PDF', async () => {
    const profile = buildFallbackRpgProfile();
    const chronicle = buildFallbackWeeklyChronicle();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const createObjectURL = vi.fn().mockReturnValue('blob:life-rpg-wav');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL,
      revokeObjectURL,
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ detail: 'Not Found' }, 404));

    render(<WeeklyChronicleReader chronicle={chronicle} profile={profile} theme="dark" />);

    expect(screen.getByText(chronicle.headline)).toBeTruthy();

    // 复制文案
    fireEvent.click(screen.getByRole('button', { name: /复制小红书/ }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    expect(writeText.mock.calls[0]?.[0]).toContain('《个人成长周刊》');

    // 展开文案预览
    fireEvent.click(screen.getByRole('button', { name: /预览文案/ }));
    expect(screen.getByRole('button', { name: /收起文案/ })).toBeTruthy();

    // 下载双耳节拍 WAV
    fireEvent.click(screen.getByRole('button', { name: /下载专注双耳节拍 WAV/ }));
    await waitFor(() => {
      expect(createObjectURL).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText(/已导出 10 Hz 双耳节拍 WAV/)).toBeTruthy();

    // 打印 / 存为 PDF
    fireEvent.click(screen.getByRole('button', { name: /打印 \/ 存为 PDF/ }));
    expect(printSpy).toHaveBeenCalledTimes(1);
  });

  it('LifeRpgPanel 整体渲染无 Emoji、无研发黑话，且支持微任务勾选与视图切换', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ detail: 'Not Found' }, 404));

    const { container } = render(<LifeRpgPanel theme="dark" />);

    await waitFor(() => {
      expect(screen.getByText('个人成长殿堂')).toBeTruthy();
      expect(screen.getByText('2027 年度已过')).toBeTruthy();
    });

    const fullText = container.textContent ?? '';
    expect(fullText).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(fullText).not.toMatch(/provider=mock|Confirm Apply|\bULID\b|\bCAS\b|Alabaster|Obsidian|模拟器|演示 · /i);

    // 勾选微任务后即时更新经验与状态提示
    const checkboxes = screen.getAllByRole('checkbox');
    const secondQuest = checkboxes[1];
    expect(secondQuest.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(secondQuest);
    await waitFor(() => {
      expect(secondQuest.getAttribute('aria-checked')).toBe('true');
    });

    // 切换视图到仅展示周刊
    fireEvent.click(screen.getByRole('tab', { name: '个人成长周刊' }));
    expect(screen.queryByText('2027 年度已过')).toBeNull();
    expect(screen.getByText(/在跨年交替的间隙/)).toBeTruthy();
  });
});
