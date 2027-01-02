import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PodcastPlayerCard } from './PodcastPlayerCard';
import {
  PODCAST_PLAYBACK_RATES,
  SPEAKER_VOICE_PRESETS,
  createPodcastSpeechEngine,
  getSpeakerVoiceConfig,
  pickDualChineseVoices,
} from './speechEngine';
import type { DojoConcept, PodcastTurn } from './types';

function makeVoice(
  name: string,
  lang: string,
  extra: Partial<SpeechSynthesisVoice> = {},
): SpeechSynthesisVoice {
  return {
    default: false,
    lang,
    localService: true,
    name,
    voiceURI: name,
    ...extra,
  };
}

class MockUtterance {
  text: string;
  lang = '';
  pitch = 1;
  rate = 1;
  volume = 1;
  voice: SpeechSynthesisVoice | null = null;
  onstart: ((this: SpeechSynthesisUtterance, ev: SpeechSynthesisEvent) => unknown) | null = null;
  onend: ((this: SpeechSynthesisUtterance, ev: SpeechSynthesisEvent) => unknown) | null = null;
  onerror: ((this: SpeechSynthesisUtterance, ev: SpeechSynthesisErrorEvent) => unknown) | null =
    null;
  onpause: ((this: SpeechSynthesisUtterance, ev: SpeechSynthesisEvent) => unknown) | null = null;
  onresume: ((this: SpeechSynthesisUtterance, ev: SpeechSynthesisEvent) => unknown) | null = null;
  onmark: ((this: SpeechSynthesisUtterance, ev: SpeechSynthesisEvent) => unknown) | null = null;
  onboundary: ((this: SpeechSynthesisUtterance, ev: SpeechSynthesisEvent) => unknown) | null = null;

  constructor(text = '') {
    this.text = text;
  }
}

interface MockSynthControls {
  synth: SpeechSynthesis;
  spoken: MockUtterance[];
  cancelCalls: () => number;
  pauseCalls: () => number;
  resumeCalls: () => number;
  setVoices: (next: SpeechSynthesisVoice[]) => void;
  triggerVoicesChanged: () => void;
  finishCurrent: () => void;
  errorCurrent: (error: SpeechSynthesisErrorCode) => void;
  throwOnSpeak: (shouldThrow: boolean) => void;
}

function createMockSynth(initialVoices: SpeechSynthesisVoice[] = []): MockSynthControls {
  let voices = [...initialVoices];
  let speaking = false;
  let paused = false;
  let cancelCount = 0;
  let pauseCount = 0;
  let resumeCount = 0;
  let shouldThrowOnSpeak = false;
  const spoken: MockUtterance[] = [];
  const voicesChangedListeners = new Set<() => void>();

  const synth: Partial<SpeechSynthesis> = {
    get speaking() {
      return speaking;
    },
    get pending() {
      return false;
    },
    get paused() {
      return paused;
    },
    onvoiceschanged: null,
    getVoices: () => voices,
    speak: (utterance: SpeechSynthesisUtterance) => {
      if (shouldThrowOnSpeak) {
        throw new Error('Speech synthesis engine unavailable');
      }
      const mockU = utterance as unknown as MockUtterance;
      spoken.push(mockU);
      speaking = true;
      paused = false;
      mockU.onstart?.call(utterance, {} as SpeechSynthesisEvent);
    },
    cancel: () => {
      cancelCount += 1;
      const active = spoken[spoken.length - 1];
      const wasSpeaking = speaking;
      speaking = false;
      paused = false;
      if (wasSpeaking && active?.onerror) {
        active.onerror.call(
          active as unknown as SpeechSynthesisUtterance,
          { error: 'canceled' } as SpeechSynthesisErrorEvent,
        );
      }
    },
    pause: () => {
      pauseCount += 1;
      paused = true;
    },
    resume: () => {
      resumeCount += 1;
      paused = false;
    },
    addEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
      if (type === 'voiceschanged' && typeof listener === 'function') {
        voicesChangedListeners.add(listener as () => void);
      }
    },
    removeEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
      if (type === 'voiceschanged' && typeof listener === 'function') {
        voicesChangedListeners.delete(listener as () => void);
      }
    },
  };

  return {
    synth: synth as SpeechSynthesis,
    spoken,
    cancelCalls: () => cancelCount,
    pauseCalls: () => pauseCount,
    resumeCalls: () => resumeCount,
    setVoices: (next) => {
      voices = [...next];
    },
    triggerVoicesChanged: () => {
      for (const listener of voicesChangedListeners) {
        listener();
      }
      if (typeof synth.onvoiceschanged === 'function') {
        synth.onvoiceschanged.call(synth as SpeechSynthesis, new Event('voiceschanged'));
      }
    },
    finishCurrent: () => {
      const current = spoken[spoken.length - 1];
      speaking = false;
      paused = false;
      if (current?.onend) {
        current.onend.call(
          current as unknown as SpeechSynthesisUtterance,
          {} as SpeechSynthesisEvent,
        );
      }
    },
    errorCurrent: (error) => {
      const current = spoken[spoken.length - 1];
      speaking = false;
      paused = false;
      if (current?.onerror) {
        current.onerror.call(
          current as unknown as SpeechSynthesisUtterance,
          { error } as SpeechSynthesisErrorEvent,
        );
      }
    },
    throwOnSpeak: (flag) => {
      shouldThrowOnSpeak = flag;
    },
  };
}

const SAMPLE_SCRIPT: PodcastTurn[] = [
  {
    index: 0,
    speaker: 'host_a',
    speakerName: '林深（主讲）',
    text: '先从事件循环切入，为什么单线程也能承载高并发连接？',
    durationSec: 10,
    conceptId: 'c1',
  },
  {
    index: 1,
    speaker: 'host_b',
    speakerName: '苏澄（追问）',
    text: '如果中途调用了同步阻塞函数，是不是整个事件循环都会被卡住？',
    durationSec: 8,
    conceptId: 'c1',
  },
  {
    index: 2,
    speaker: 'host_a',
    speakerName: '林深（主讲）',
    text: '没错，所以高吞吐系统还需要信号量和有界队列形成背压。',
    durationSec: 12,
    conceptId: 'c2',
  },
];

describe('pickDualChineseVoices & getSpeakerVoiceConfig', () => {
  it('assigns male zh-CN voice to host_a and distinct female zh-CN voice to host_b', () => {
    const voices = [
      makeVoice('Samantha', 'en-US'),
      makeVoice('Microsoft Xiaoxiao Online (Natural) - Chinese (Mainland)', 'zh-CN'),
      makeVoice('Microsoft Yunjian Online (Natural) - Chinese (Mainland)', 'zh-CN'),
      makeVoice('Tingting', 'zh-CN'),
    ];

    const picked = pickDualChineseVoices(voices);
    expect(picked.chineseVoiceCount).toBe(3);
    expect(picked.distinctVoices).toBe(true);
    expect(picked.host_a?.name).toContain('Yunjian');
    expect(picked.host_b?.name).toContain('Xiaoxiao');
    expect(picked.host_a).not.toBe(picked.host_b);
  });

  it('still picks two distinct Chinese voices when only generic or same-gender voices exist', () => {
    const voices = [
      makeVoice('Tingting', 'zh-CN'),
      makeVoice('Meijia', 'zh-TW'),
    ];

    const picked = pickDualChineseVoices(voices);
    expect(picked.distinctVoices).toBe(true);
    expect(picked.host_a).not.toBe(picked.host_b);
  });

  it('differentiates speakers via pitch and rate multipliers even with a single Chinese voice', () => {
    const soleVoice = makeVoice('Google 普通话（中国大陆）', 'zh-CN');
    const picked = pickDualChineseVoices([soleVoice]);

    expect(picked.chineseVoiceCount).toBe(1);
    expect(picked.distinctVoices).toBe(false);
    expect(picked.host_a).toBe(soleVoice);
    expect(picked.host_b).toBe(soleVoice);

    const hostAConfig = getSpeakerVoiceConfig('host_a', 1.0, picked);
    const hostBConfig = getSpeakerVoiceConfig('host_b', 1.0, picked);

    expect(hostAConfig.pitch).toBe(SPEAKER_VOICE_PRESETS.host_a.pitch);
    expect(hostBConfig.pitch).toBe(SPEAKER_VOICE_PRESETS.host_b.pitch);
    expect(hostAConfig.pitch).toBeLessThan(hostBConfig.pitch);
    expect(hostAConfig.rate).toBeCloseTo(0.98, 2);
    expect(hostBConfig.rate).toBeCloseTo(1.05, 2);
    expect(hostAConfig.rate).toBeLessThan(hostBConfig.rate);
  });

  it('prioritizes Chinese-named natural voices (婷婷/美嘉/云健) over macOS Eloquence novelty voices (Eddy/Flo)', () => {
    const voices = [
      makeVoice('Eddy (中文（中国大陆）)', 'zh-CN'),
      makeVoice('Flo (中文（中国大陆）)', 'zh-CN'),
      makeVoice('Grandpa (中文（中国大陆）)', 'zh-CN'),
      makeVoice('Reed (中文（中国大陆）)', 'zh-CN'),
      makeVoice('Rocko (中文（中国大陆）)', 'zh-CN'),
      makeVoice('Shelley (中文（中国大陆）)', 'zh-CN'),
      makeVoice('婷婷', 'zh-CN'),
      makeVoice('美嘉', 'zh-TW'),
      makeVoice('善怡', 'zh-HK'),
    ];

    const picked = pickDualChineseVoices(voices);
    expect(picked.distinctVoices).toBe(true);
    expect(picked.host_a?.name).not.toMatch(/Eddy|Flo|Grandpa|Reed|Rocko|Shelley/i);
    expect(picked.host_b?.name).not.toMatch(/Eddy|Flo|Grandpa|Reed|Rocko|Shelley/i);
    expect([picked.host_a?.name, picked.host_b?.name]).toContain('婷婷');
    expect([picked.host_a?.name, picked.host_b?.name]).toContain('美嘉');

    // When a Chinese-named male natural voice is also present, host_a picks male and host_b picks 婷婷
    const withMale = [...voices, makeVoice('Microsoft 云健 Online (Natural)', 'zh-CN')];
    const pickedWithMale = pickDualChineseVoices(withMale);
    expect(pickedWithMale.host_a?.name).toContain('云健');
    expect(pickedWithMale.host_b?.name).toBe('婷婷');
  });

  it('returns null voices gracefully when no Chinese voice is installed', () => {
    const picked = pickDualChineseVoices([makeVoice('Alex', 'en-US')]);
    expect(picked.chineseVoiceCount).toBe(0);
    expect(picked.host_a).toBeNull();
    expect(picked.host_b).toBeNull();
    expect(picked.distinctVoices).toBe(false);
  });
});

describe('createPodcastSpeechEngine - real Web Speech dual-host synthesis', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('speaks host_a and host_b with distinct voice, pitch, and rate and auto-advances across turns', () => {
    const mock = createMockSynth([]);
    const turnChanges: Array<{ index: number; conceptId: string | null }> = [];

    const engine = createPodcastSpeechEngine({
      script: SAMPLE_SCRIPT,
      speechSynthesis: mock.synth,
      UtteranceCtor: MockUtterance as unknown as typeof SpeechSynthesisUtterance,
      onTurnChange: (index, turn) => {
        turnChanges.push({ index, conceptId: turn?.conceptId ?? null });
      },
    });

    expect(engine.getSnapshot().mode).toBe('speech');
    expect(engine.getSnapshot().voicesReady).toBe(false);

    // Simulate Chrome async voiceschanged event
    mock.setVoices([
      makeVoice('Microsoft Yunxi', 'zh-CN'),
      makeVoice('Tingting', 'zh-CN'),
    ]);
    mock.triggerVoicesChanged();

    expect(engine.getSnapshot().voicesReady).toBe(true);
    expect(engine.getSnapshot().voiceSummary.distinctVoices).toBe(true);

    engine.play();
    expect(engine.getSnapshot().playing).toBe(true);
    expect(mock.spoken).toHaveLength(1);
    expect(mock.spoken[0].voice?.name).toBe('Microsoft Yunxi');
    expect(mock.spoken[0].pitch).toBe(0.9);
    expect(mock.spoken[0].rate).toBeCloseTo(0.98, 2);

    // Finish turn 0 after realistic speaking time -> auto-advance to turn 1 (host_b)
    vi.advanceTimersByTime(600);
    mock.finishCurrent();
    expect(engine.getSnapshot().activeIndex).toBe(1);
    expect(mock.spoken).toHaveLength(2);
    expect(mock.spoken[1].voice?.name).toBe('Tingting');
    expect(mock.spoken[1].pitch).toBe(1.14);
    expect(mock.spoken[1].rate).toBeCloseTo(1.05, 2);

    // Finish turn 1 -> turn 2 -> ended
    vi.advanceTimersByTime(600);
    mock.finishCurrent();
    expect(engine.getSnapshot().activeIndex).toBe(2);
    expect(engine.getSnapshot().activeConceptId).toBe('c2');
    expect(turnChanges.at(-1)).toEqual({ index: 2, conceptId: 'c2' });

    vi.advanceTimersByTime(600);
    mock.finishCurrent();
    expect(engine.getSnapshot().status).toBe('ended');
    expect(engine.getSnapshot().playing).toBe(false);

    engine.dispose();
  });

  it('re-speaks immediately at updated speed for all 4 playback rates and handles prev/next/jump/pause/resume', () => {
    const mock = createMockSynth([
      makeVoice('Kangkang', 'zh-CN'),
      makeVoice('Yaoyao', 'zh-CN'),
    ]);

    const engine = createPodcastSpeechEngine({
      script: SAMPLE_SCRIPT,
      speechSynthesis: mock.synth,
      UtteranceCtor: MockUtterance as unknown as typeof SpeechSynthesisUtterance,
    });

    engine.play();
    expect(mock.spoken).toHaveLength(1);

    // Switch through all 4 speeds while playing
    for (const rate of PODCAST_PLAYBACK_RATES) {
      engine.setRate(rate);
      const latest = mock.spoken[mock.spoken.length - 1];
      expect(engine.getSnapshot().rate).toBe(rate);
      expect(latest.rate).toBeCloseTo(rate * 0.98, 2);
    }

    // Next & Prev while playing
    engine.next();
    expect(engine.getSnapshot().activeIndex).toBe(1);
    expect(mock.spoken[mock.spoken.length - 1].voice?.name).toBe('Yaoyao');

    engine.prev();
    expect(engine.getSnapshot().activeIndex).toBe(0);
    expect(mock.spoken[mock.spoken.length - 1].voice?.name).toBe('Kangkang');

    // Jump to turn 2
    engine.jumpTo(2);
    expect(engine.getSnapshot().activeIndex).toBe(2);
    expect(engine.getSnapshot().playing).toBe(true);

    // Pause & Resume
    engine.pause();
    expect(engine.getSnapshot().paused).toBe(true);
    expect(engine.getSnapshot().playing).toBe(false);
    expect(mock.pauseCalls()).toBe(1);

    engine.resume();
    expect(engine.getSnapshot().playing).toBe(true);
    expect(mock.resumeCalls()).toBe(1);

    // Stop & Dispose must cancel synthesis cleanly
    const cancelsBeforeDispose = mock.cancelCalls();
    engine.dispose();
    expect(mock.cancelCalls()).toBeGreaterThan(cancelsBeforeDispose);
  });

  it('seamlessly falls back to subtitle_timer when utterance emits a real error (while ignoring canceled)', () => {
    const mock = createMockSynth([makeVoice('Tingting', 'zh-CN')]);

    const engine = createPodcastSpeechEngine({
      script: SAMPLE_SCRIPT,
      speechSynthesis: mock.synth,
      UtteranceCtor: MockUtterance as unknown as typeof SpeechSynthesisUtterance,
    });

    engine.play();
    expect(engine.getSnapshot().mode).toBe('speech');

    // Triggering jump causes cancel -> 'canceled' error MUST NOT downgrade mode
    engine.jumpTo(1, true);
    expect(engine.getSnapshot().mode).toBe('speech');
    expect(engine.getSnapshot().activeIndex).toBe(1);

    // A genuine synthesis failure must downgrade seamlessly and continue advancing by timer
    mock.errorCurrent('synthesis-failed');
    expect(engine.getSnapshot().mode).toBe('subtitle_timer');
    expect(engine.getSnapshot().playing).toBe(true);
    expect(engine.getSnapshot().activeIndex).toBe(1);

    // Turn 1 is 8s at 1.0x -> advancing 8100ms moves smoothly into Turn 2
    vi.advanceTimersByTime(8100);
    expect(engine.getSnapshot().activeIndex).toBe(2);
    expect(engine.getSnapshot().activeConceptId).toBe('c2');

    engine.dispose();
  });

  it('falls back cleanly when synth.speak throws synchronously', () => {
    const mock = createMockSynth([makeVoice('Yunjian', 'zh-CN')]);
    mock.throwOnSpeak(true);

    const engine = createPodcastSpeechEngine({
      script: SAMPLE_SCRIPT,
      speechSynthesis: mock.synth,
      UtteranceCtor: MockUtterance as unknown as typeof SpeechSynthesisUtterance,
    });

    expect(() => engine.play()).not.toThrow();
    expect(engine.getSnapshot().mode).toBe('subtitle_timer');
    expect(engine.getSnapshot().playing).toBe(true);

    engine.dispose();
  });

  it('falls back cleanly when constructing SpeechSynthesisUtterance throws', () => {
    const mock = createMockSynth([makeVoice('Yunjian', 'zh-CN')]);
    const ThrowingUtterance = function ThrowingUtteranceCtor() {
      throw new Error('Utterance construction blocked');
    } as unknown as typeof SpeechSynthesisUtterance;

    const engine = createPodcastSpeechEngine({
      script: SAMPLE_SCRIPT,
      speechSynthesis: mock.synth,
      UtteranceCtor: ThrowingUtterance,
    });

    expect(() => engine.play()).not.toThrow();
    expect(engine.getSnapshot().mode).toBe('subtitle_timer');
    expect(engine.getSnapshot().playing).toBe(true);

    engine.dispose();
  });

  it('downgrades to subtitle_timer and stays playing on turn 0 when onend fires within 10ms without onstart', () => {
    const spokenUtterances: MockUtterance[] = [];
    const instantEndSynth = {
      speaking: false,
      pending: false,
      paused: false,
      onvoiceschanged: null,
      getVoices: () => [
        makeVoice('Eddy (中文（中国大陆）)', 'zh-CN'),
        makeVoice('Flo (中文（中国大陆）)', 'zh-CN'),
      ],
      speak: (utterance: SpeechSynthesisUtterance) => {
        const mockU = utterance as unknown as MockUtterance;
        spokenUtterances.push(mockU);
        // Simulate macOS Eloquence silent instant-onend without ever calling onstart
        setTimeout(() => {
          mockU.onend?.call(utterance, {} as SpeechSynthesisEvent);
        }, 10);
      },
      cancel: vi.fn(),
    } as unknown as SpeechSynthesis;

    const engine = createPodcastSpeechEngine({
      script: SAMPLE_SCRIPT,
      speechSynthesis: instantEndSynth,
      UtteranceCtor: MockUtterance as unknown as typeof SpeechSynthesisUtterance,
    });

    engine.play();
    expect(engine.getSnapshot().mode).toBe('speech');
    expect(engine.getSnapshot().activeIndex).toBe(0);

    // After 10ms silent onend -> MUST NOT skip to turn 1 or end; must stay playing on turn 0 in subtitle_timer
    vi.advanceTimersByTime(50);
    expect(spokenUtterances).toHaveLength(1);
    expect(engine.getSnapshot().mode).toBe('subtitle_timer');
    expect(engine.getSnapshot().playing).toBe(true);
    expect(engine.getSnapshot().status).toBe('playing');
    expect(engine.getSnapshot().activeIndex).toBe(0);
    expect(engine.getSnapshot().activeConceptId).toBe('c1');

    // Subtitle timer then smoothly advances to turn 1 after Turn 0's 10s duration
    vi.advanceTimersByTime(10100);
    expect(engine.getSnapshot().activeIndex).toBe(1);
    expect(engine.getSnapshot().playing).toBe(true);

    engine.dispose();
  });

  it('downgrades to subtitle_timer unconditionally if TTS stalls even when Chinese voices exist', () => {
    const silentSynth = {
      speaking: false,
      pending: false,
      paused: false,
      onvoiceschanged: null,
      getVoices: () => [makeVoice('婷婷', 'zh-CN'), makeVoice('美嘉', 'zh-TW')],
      speak: vi.fn(),
      cancel: vi.fn(),
    } as unknown as SpeechSynthesis;

    const engine = createPodcastSpeechEngine({
      script: SAMPLE_SCRIPT,
      speechSynthesis: silentSynth,
      UtteranceCtor: MockUtterance as unknown as typeof SpeechSynthesisUtterance,
      stallWatchdogMs: 800,
    });

    engine.play();
    expect(engine.getSnapshot().mode).toBe('speech');

    vi.advanceTimersByTime(900);
    expect(engine.getSnapshot().mode).toBe('subtitle_timer');
    expect(engine.getSnapshot().playing).toBe(true);
    expect(engine.getSnapshot().activeIndex).toBe(0);

    engine.dispose();
  });
});

describe('createPodcastSpeechEngine - subtitle_timer graceful fallback without speechSynthesis', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('advances turns accurately by durationSec / rate with fine-grained progress ticks, pause/resume, and cleanup', () => {
    const engine = createPodcastSpeechEngine({
      script: SAMPLE_SCRIPT,
      speechSynthesis: null,
      UtteranceCtor: null,
      tickIntervalMs: 100,
    });

    expect(engine.getSnapshot().mode).toBe('subtitle_timer');
    expect(engine.getSnapshot().totalDurationSec).toBe(30);

    // Play at 1.25x -> Turn 0 (10s) should finish in 8000ms
    engine.setRate(1.25);
    engine.play();
    expect(engine.getSnapshot().playing).toBe(true);

    // Advance halfway (4000ms) -> ~50% progress within Turn 0
    vi.advanceTimersByTime(4000);
    expect(engine.getSnapshot().activeIndex).toBe(0);
    expect(engine.getSnapshot().turnProgress).toBeGreaterThan(0.45);
    expect(engine.getSnapshot().turnProgress).toBeLessThan(0.55);

    // Pause freezes progress completely
    engine.pause();
    const pausedProgress = engine.getSnapshot().turnProgress;
    vi.advanceTimersByTime(5000);
    expect(engine.getSnapshot().paused).toBe(true);
    expect(engine.getSnapshot().turnProgress).toBe(pausedProgress);

    // Resume finishes the remaining ~4000ms of Turn 0 -> advances to Turn 1
    engine.resume();
    vi.advanceTimersByTime(4100);
    expect(engine.getSnapshot().activeIndex).toBe(1);
    expect(engine.getSnapshot().playing).toBe(true);

    // Switch to 1.5x during Turn 1 (8s / 1.5 = 5333ms) -> advances to Turn 2
    engine.setRate(1.5);
    vi.advanceTimersByTime(5500);
    expect(engine.getSnapshot().activeIndex).toBe(2);
    expect(engine.getSnapshot().activeConceptId).toBe('c2');

    // Dispose clears all active timers so advancing time causes zero mutations
    engine.dispose();
    const snapshotAfterDispose = engine.getSnapshot();
    vi.advanceTimersByTime(20000);
    expect(engine.getSnapshot()).toEqual(snapshotAfterDispose);
  });

  it('supports prev, next, jumpTo, stop, and safe play-from-ended restart in subtitle_timer mode', () => {
    const engine = createPodcastSpeechEngine({
      script: SAMPLE_SCRIPT,
      speechSynthesis: null,
      UtteranceCtor: null,
    });

    engine.jumpTo(2, false);
    expect(engine.getSnapshot().activeIndex).toBe(2);
    expect(engine.getSnapshot().playing).toBe(false);

    engine.play();
    // Turn 2 is 12s at 1.0x
    vi.advanceTimersByTime(12100);
    expect(engine.getSnapshot().status).toBe('ended');
    expect(engine.getSnapshot().playing).toBe(false);

    // Calling play() after ended restarts smoothly from Turn 0
    engine.play();
    expect(engine.getSnapshot().playing).toBe(true);
    expect(engine.getSnapshot().activeIndex).toBe(0);

    engine.next();
    expect(engine.getSnapshot().activeIndex).toBe(1);
    expect(engine.getSnapshot().playing).toBe(true);

    engine.prev();
    expect(engine.getSnapshot().activeIndex).toBe(0);

    engine.stop();
    expect(engine.getSnapshot().status).toBe('idle');
    expect(engine.getSnapshot().activeIndex).toBe(0);
    expect(engine.getSnapshot().elapsedSec).toBe(0);

    engine.dispose();
  });
});

const SAMPLE_CONCEPTS: DojoConcept[] = [
  {
    id: 'c1',
    label: '事件循环与非阻塞 I/O',
    stageTitle: '阶段一',
    mastery: 0.86,
    summary: '事件循环机制',
    sourceRef: '任务 01',
    relatedIds: ['c2'],
  },
  {
    id: 'c2',
    label: '信号量与有界队列背压',
    stageTitle: '阶段二',
    mastery: 0.58,
    summary: '背压保护机制',
    sourceRef: '任务 03',
    relatedIds: ['c1'],
  },
];

describe('PodcastPlayerCard interactive integration', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('syncs active concept on transcript click, external jumpRequest, rate switch, and cleans up on unmount', () => {
    const onActiveConceptChange = vi.fn();
    const onPlayingChange = vi.fn();

    const { rerender, unmount } = render(
      createElement(PodcastPlayerCard, {
        goalTitle: 'Python 异步架构与高并发实战',
        script: SAMPLE_SCRIPT,
        concepts: SAMPLE_CONCEPTS,
        jumpRequest: null,
        onActiveConceptChange,
        onPlayingChange,
      }),
    );

    expect(screen.getByText('双人语音播客')).toBeTruthy();
    expect(screen.getByTestId('podcast-status-pill').textContent).toContain('待播放');

    // Click turn 2 bubble -> starts playback (in jsdom without speechSynthesis -> 字幕演播) & notifies concept c2
    const turnButtons = screen
      .getByTestId('podcast-transcript-list')
      .querySelectorAll('button[data-turn-index]');
    expect(turnButtons).toHaveLength(3);

    const container = screen.getByTestId('podcast-transcript-list');
    const scrollToSpy = vi.fn();
    container.scrollTo = scrollToSpy;

    fireEvent.click(turnButtons[2]);
    expect(onActiveConceptChange).toHaveBeenCalledWith('c2');
    expect(onPlayingChange).toHaveBeenCalledWith(true);
    expect(screen.getByTestId('podcast-status-pill').textContent).toContain('字幕演播');
    expect(turnButtons[2].getAttribute('data-active')).toBe('true');
    expect(scrollToSpy).toHaveBeenCalled();

    // Switch playback speed to 1.25×
    const speedBtn = screen.getByRole('button', { name: '1.25×' });
    fireEvent.click(speedBtn);
    expect(speedBtn.getAttribute('aria-pressed')).toBe('true');

    // External jumpRequest from ConceptMapCanvas back to turn 0 (c1)
    rerender(
      createElement(PodcastPlayerCard, {
        goalTitle: 'Python 异步架构与高并发实战',
        script: SAMPLE_SCRIPT,
        concepts: SAMPLE_CONCEPTS,
        jumpRequest: { turnIndex: 0, nonce: 1001 },
        onActiveConceptChange,
        onPlayingChange,
      }),
    );
    expect(onActiveConceptChange).toHaveBeenLastCalledWith('c1');
    expect(turnButtons[0].getAttribute('data-active')).toBe('true');

    // Unmount resets playing state cleanly
    unmount();
    expect(onPlayingChange).toHaveBeenLastCalledWith(false);
  });
});
