import type {
  PodcastPlaybackRate,
  PodcastSpeakerKey,
  PodcastTurn,
} from './types';

export type PodcastEngineMode = 'speech' | 'subtitle_timer';

export type PodcastPlaybackStatus = 'idle' | 'playing' | 'paused' | 'ended';

export const PODCAST_PLAYBACK_RATES: readonly PodcastPlaybackRate[] = [
  0.9,
  1.0,
  1.25,
  1.5,
] as const;

export const SPEAKER_VOICE_PRESETS: Record<
  PodcastSpeakerKey,
  { readonly pitch: number; readonly rateMultiplier: number }
> = {
  host_a: { pitch: 0.9, rateMultiplier: 0.98 },
  host_b: { pitch: 1.14, rateMultiplier: 1.05 },
};

export type SpeechVoiceLike = Pick<SpeechSynthesisVoice, 'name' | 'lang'> &
  Partial<SpeechSynthesisVoice>;

export interface DualChineseVoiceSelection<
  TVoice extends SpeechVoiceLike = SpeechSynthesisVoice,
> {
  host_a: TVoice | null;
  host_b: TVoice | null;
  distinctVoices: boolean;
  chineseVoiceCount: number;
}

export interface SpeakerVoiceConfig<
  TVoice extends SpeechVoiceLike = SpeechSynthesisVoice,
> {
  speaker: PodcastSpeakerKey;
  voice: TVoice | null;
  lang: string;
  pitch: number;
  rate: number;
}

export interface PodcastEngineSnapshot {
  status: PodcastPlaybackStatus;
  playing: boolean;
  paused: boolean;
  mode: PodcastEngineMode;
  activeIndex: number;
  turnProgress: number;
  elapsedSec: number;
  totalDurationSec: number;
  rate: PodcastPlaybackRate;
  activeSpeaker: PodcastSpeakerKey | null;
  activeConceptId: string | null;
  voicesReady: boolean;
  voiceSummary: {
    hostA: string | null;
    hostB: string | null;
    distinctVoices: boolean;
  };
}

export interface PodcastSpeechEngine {
  getSnapshot(): PodcastEngineSnapshot;
  subscribe(listener: (snapshot: PodcastEngineSnapshot) => void): () => void;
  setScript(script: PodcastTurn[]): void;
  play(startIndex?: number): void;
  pause(): void;
  resume(): void;
  togglePlayPause(): void;
  prev(): void;
  next(): void;
  jumpTo(index: number, autoPlay?: boolean): void;
  setRate(rate: PodcastPlaybackRate): void;
  stop(): void;
  dispose(): void;
}

export interface PodcastSpeechEngineOptions {
  script?: PodcastTurn[];
  initialRate?: PodcastPlaybackRate;
  speechSynthesis?: SpeechSynthesis | null;
  UtteranceCtor?: typeof SpeechSynthesisUtterance | null;
  tickIntervalMs?: number;
  stallWatchdogMs?: number;
  onSnapshot?: (snapshot: PodcastEngineSnapshot) => void;
  onTurnChange?: (index: number, turn: PodcastTurn | null) => void;
}

const MALE_VOICE_KEYWORDS = [
  'yunjian',
  'yunxi',
  'yunyang',
  'kangkang',
  'yunze',
  'yunfeng',
  'yunhao',
  '云健',
  '云希',
  '云扬',
  '康康',
  '云泽',
  '云枫',
  '云皓',
  'male',
  '男声',
  '男',
];

const FEMALE_VOICE_KEYWORDS = [
  'tingting',
  'ting-ting',
  '婷婷',
  'xiaoxiao',
  '晓晓',
  'xiaoyi',
  '晓伊',
  'meijia',
  'mei-jia',
  '美嘉',
  'sinji',
  'sin-ji',
  '善怡',
  'yaoyao',
  '瑶瑶',
  'xiaochen',
  '晓辰',
  'xiaohan',
  '晓涵',
  'xiaomo',
  '晓墨',
  'xiaorui',
  '晓睿',
  'xiaoshuang',
  '晓双',
  'xiaoxuan',
  '晓萱',
  'huihui',
  '慧慧',
  'lili',
  '丽丽',
  'yu-shu',
  'shanshan',
  'female',
  '女声',
  '女',
];

// macOS Eloquence / novelty robotic voices that frequently fail silently in Chromium Web Speech.
const NOVELTY_VOICE_KEYWORDS = [
  'eddy',
  'flo',
  'grandma',
  'grandpa',
  'reed',
  'rocko',
  'sandy',
  'shelley',
  'eloquence',
  'bahh',
  'albert',
  'bells',
  'boing',
  'bubbles',
  'cellos',
  'fred',
  'junior',
  'kathy',
  'ralph',
  'good news',
  'bad news',
  'jester',
  'organ',
  'superstar',
  'trinoids',
  'whisper',
  'wobble',
  'zarvox',
];

const HIGH_QUALITY_KEYWORDS = ['natural', 'neural', 'enhanced', 'premium', 'online', 'siri'];

const MANDARIN_MAINLAND_PATTERN = /^zh([-_](cn|hans|sg))?$/i;
const CHINESE_LANG_PATTERN = /^zh([-_]|$)/i;
const CHINESE_NAME_PATTERN = /(chinese|mandarin|putonghua|中文|普通话|國語|国语)/i;

function normalizeText(value: string | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

function hasAnyKeyword(text: string, keywords: readonly string[]): boolean {
  for (const keyword of keywords) {
    if (text.includes(keyword)) {
      return true;
    }
  }
  return false;
}

function isChineseVoice(voice: SpeechVoiceLike): boolean {
  const lang = (voice.lang ?? '').trim();
  const name = (voice.name ?? '').trim();
  return CHINESE_LANG_PATTERN.test(lang) || CHINESE_NAME_PATTERN.test(name);
}

function scoreBaseChineseQuality(voice: SpeechVoiceLike): number {
  const lang = normalizeText(voice.lang);
  const name = normalizeText(voice.name);
  let score = 0;

  if (MANDARIN_MAINLAND_PATTERN.test(lang)) {
    score += 40;
  } else if (lang.startsWith('zh-tw') || lang.startsWith('zh_tw') || lang.startsWith('zh-hant')) {
    score += 22;
  } else if (lang.startsWith('zh')) {
    score += 14;
  } else {
    score += 8;
  }

  if (hasAnyKeyword(name, NOVELTY_VOICE_KEYWORDS)) {
    score -= 140;
  }
  if (hasAnyKeyword(name, HIGH_QUALITY_KEYWORDS)) {
    score += 12;
  }
  if (voice.localService) {
    score += 4;
  }
  return score;
}

function scoreVoiceForHostA(voice: SpeechVoiceLike): number {
  const name = normalizeText(voice.name);
  let score = scoreBaseChineseQuality(voice);
  if (hasAnyKeyword(name, MALE_VOICE_KEYWORDS)) {
    score += 120;
  }
  if (hasAnyKeyword(name, FEMALE_VOICE_KEYWORDS)) {
    score -= 60;
  }
  return score;
}

function scoreVoiceForHostB(voice: SpeechVoiceLike): number {
  const name = normalizeText(voice.name);
  let score = scoreBaseChineseQuality(voice);
  if (hasAnyKeyword(name, FEMALE_VOICE_KEYWORDS)) {
    score += 120;
  }
  if (hasAnyKeyword(name, MALE_VOICE_KEYWORDS)) {
    score -= 60;
  }
  return score;
}

function pickHighestScored<TVoice extends SpeechVoiceLike>(
  candidates: readonly TVoice[],
  scorer: (voice: TVoice) => number,
): TVoice | null {
  let best: TVoice | null = null;
  let bestScore = -Infinity;
  for (const candidate of candidates) {
    const score = scorer(candidate);
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

/**
 * Intelligently selects distinct Chinese voices for the two podcast hosts:
 * - host_a ("林深"): grounded male voice preference (Yunjian / Yunxi / Yunyang / Kangkang / Male / 男)
 * - host_b ("苏澄"): bright female voice preference (Tingting / Xiaoxiao / Xiaoyi / Meijia / Sinji / Yaoyao / Female / 女),
 *   strictly preferring a voice different from host_a whenever >= 2 Chinese voices exist.
 */
export function pickDualChineseVoices<
  TVoice extends SpeechVoiceLike = SpeechSynthesisVoice,
>(voices: readonly TVoice[]): DualChineseVoiceSelection<TVoice> {
  const chineseVoices = voices.filter((voice) => isChineseVoice(voice));
  if (chineseVoices.length === 0) {
    return {
      host_a: null,
      host_b: null,
      distinctVoices: false,
      chineseVoiceCount: 0,
    };
  }

  if (chineseVoices.length === 1) {
    const sole = chineseVoices[0];
    return {
      host_a: sole,
      host_b: sole,
      distinctVoices: false,
      chineseVoiceCount: 1,
    };
  }

  const hostA = pickHighestScored(chineseVoices, scoreVoiceForHostA) ?? chineseVoices[0];
  const remaining = chineseVoices.filter((voice) => voice !== hostA);
  const hostB = pickHighestScored(remaining, scoreVoiceForHostB) ?? remaining[0] ?? hostA;

  return {
    host_a: hostA,
    host_b: hostB,
    distinctVoices: hostA !== hostB,
    chineseVoiceCount: chineseVoices.length,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function roundTo2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function getSpeakerVoiceConfig<
  TVoice extends SpeechVoiceLike = SpeechSynthesisVoice,
>(
  speaker: PodcastSpeakerKey,
  playbackRate: PodcastPlaybackRate,
  selection: DualChineseVoiceSelection<TVoice>,
): SpeakerVoiceConfig<TVoice> {
  const preset = SPEAKER_VOICE_PRESETS[speaker];
  const voice = speaker === 'host_b' ? selection.host_b : selection.host_a;
  const effectiveRate = roundTo2(clamp(playbackRate * preset.rateMultiplier, 0.5, 2.0));
  const lang = voice?.lang?.trim() || 'zh-CN';

  return {
    speaker,
    voice,
    lang,
    pitch: preset.pitch,
    rate: effectiveRate,
  };
}

function sanitizeTurnDuration(turn: PodcastTurn | undefined): number {
  if (!turn) return 1;
  if (typeof turn.durationSec === 'number' && Number.isFinite(turn.durationSec) && turn.durationSec > 0) {
    return turn.durationSec;
  }
  return Math.max(6, Math.round((turn.text?.length || 36) / 4.2));
}

function isUsableSpeechSynthesis(candidate: SpeechSynthesis | null | undefined): candidate is SpeechSynthesis {
  return Boolean(
    candidate &&
      typeof candidate.speak === 'function' &&
      typeof candidate.cancel === 'function',
  );
}

function resolveDefaultSpeechSynthesis(): SpeechSynthesis | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return null;
  }
  try {
    const synth = window.speechSynthesis;
    return isUsableSpeechSynthesis(synth) ? synth : null;
  } catch {
    return null;
  }
}

function resolveDefaultUtteranceCtor(): typeof SpeechSynthesisUtterance | null {
  if (typeof window !== 'undefined' && typeof window.SpeechSynthesisUtterance === 'function') {
    return window.SpeechSynthesisUtterance;
  }
  if (typeof SpeechSynthesisUtterance === 'function') {
    return SpeechSynthesisUtterance;
  }
  return null;
}

function isExpectedCancelError(errorCode: string | undefined): boolean {
  return errorCode === 'canceled' || errorCode === 'interrupted';
}

export function createPodcastSpeechEngine(
  options: PodcastSpeechEngineOptions = {},
): PodcastSpeechEngine {
  const synth: SpeechSynthesis | null =
    options.speechSynthesis !== undefined
      ? isUsableSpeechSynthesis(options.speechSynthesis)
        ? options.speechSynthesis
        : null
      : resolveDefaultSpeechSynthesis();

  const UtteranceCtor: typeof SpeechSynthesisUtterance | null =
    options.UtteranceCtor !== undefined
      ? options.UtteranceCtor
      : resolveDefaultUtteranceCtor();

  const tickIntervalMs = Math.max(25, options.tickIntervalMs ?? 100);
  const stallWatchdogMs = Math.max(300, options.stallWatchdogMs ?? 1500);

  let script: PodcastTurn[] = Array.isArray(options.script) ? [...options.script] : [];
  let rate: PodcastPlaybackRate = options.initialRate ?? 1.0;
  let mode: PodcastEngineMode = synth && UtteranceCtor ? 'speech' : 'subtitle_timer';
  let status: PodcastPlaybackStatus = 'idle';
  let activeIndex = 0;
  let turnProgress = 0;
  let voicesReady = false;
  let voiceSelection: DualChineseVoiceSelection<SpeechSynthesisVoice> = {
    host_a: null,
    host_b: null,
    distinctVoices: false,
    chineseVoiceCount: 0,
  };

  let speechToken = 0;
  let disposed = false;
  let restartUtteranceOnResume = false;
  let progressTimer: ReturnType<typeof setInterval> | null = null;
  let turnEndTimer: ReturnType<typeof setTimeout> | null = null;
  let stallWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
  let lastProgressTimestamp = 0;
  let lastReportedTurnIndex = script.length > 0 ? 0 : -1;

  const listeners = new Set<(snapshot: PodcastEngineSnapshot) => void>();
  if (options.onSnapshot) {
    listeners.add(options.onSnapshot);
  }

  let attachedWithEventListener = false;
  let attachedToOnVoicesChanged = false;

  const clearTimers = () => {
    if (progressTimer !== null) {
      clearInterval(progressTimer);
      progressTimer = null;
    }
    if (turnEndTimer !== null) {
      clearTimeout(turnEndTimer);
      turnEndTimer = null;
    }
    if (stallWatchdogTimer !== null) {
      clearTimeout(stallWatchdogTimer);
      stallWatchdogTimer = null;
    }
  };

  const safeCancelSynth = () => {
    if (!synth) return;
    try {
      synth.cancel();
    } catch {
      // Ignore speechSynthesis cancel errors in restricted environments
    }
  };

  const computeDurations = () => {
    let totalDurationSec = 0;
    let beforeActiveSec = 0;
    for (let i = 0; i < script.length; i += 1) {
      const dur = sanitizeTurnDuration(script[i]);
      totalDurationSec += dur;
      if (i < activeIndex) {
        beforeActiveSec += dur;
      }
    }
    const currentDur = script[activeIndex] ? sanitizeTurnDuration(script[activeIndex]) : 0;
    const elapsedSec =
      script.length === 0
        ? 0
        : status === 'ended'
          ? totalDurationSec
          : clamp(beforeActiveSec + turnProgress * currentDur, 0, totalDurationSec);
    return { totalDurationSec, elapsedSec };
  };

  const buildSnapshot = (): PodcastEngineSnapshot => {
    const activeTurn = script[activeIndex] ?? null;
    const { totalDurationSec, elapsedSec } = computeDurations();
    return {
      status,
      playing: status === 'playing',
      paused: status === 'paused',
      mode,
      activeIndex: script.length === 0 ? 0 : activeIndex,
      turnProgress: clamp(turnProgress, 0, 1),
      elapsedSec,
      totalDurationSec,
      rate,
      activeSpeaker: activeTurn ? activeTurn.speaker : null,
      activeConceptId: activeTurn ? activeTurn.conceptId || null : null,
      voicesReady,
      voiceSummary: {
        hostA: voiceSelection.host_a?.name ?? null,
        hostB: voiceSelection.host_b?.name ?? null,
        distinctVoices: voiceSelection.distinctVoices,
      },
    };
  };

  const emitSnapshot = (forceTurnNotify = false) => {
    if (disposed) return;
    const currentTurnIndex = script.length === 0 ? -1 : activeIndex;
    if (forceTurnNotify || currentTurnIndex !== lastReportedTurnIndex) {
      lastReportedTurnIndex = currentTurnIndex;
      options.onTurnChange?.(
        currentTurnIndex >= 0 ? currentTurnIndex : 0,
        currentTurnIndex >= 0 ? script[currentTurnIndex] ?? null : null,
      );
    }
    const snapshot = buildSnapshot();
    for (const listener of listeners) {
      listener(snapshot);
    }
  };

  const refreshVoices = () => {
    if (!synth || typeof synth.getVoices !== 'function') {
      return;
    }
    try {
      const voices = synth.getVoices();
      if (Array.isArray(voices) && voices.length > 0) {
        voiceSelection = pickDualChineseVoices(voices);
        voicesReady = true;
        emitSnapshot();
      }
    } catch {
      // Ignore getVoices failure; runtime fallback handles synthesis errors
    }
  };

  const handleVoicesChanged = () => {
    if (disposed) return;
    refreshVoices();
  };

  if (synth) {
    refreshVoices();
    try {
      if (typeof synth.addEventListener === 'function') {
        synth.addEventListener('voiceschanged', handleVoicesChanged);
        attachedWithEventListener = true;
      } else if ('onvoiceschanged' in synth) {
        synth.onvoiceschanged = handleVoicesChanged;
        attachedToOnVoicesChanged = true;
      }
    } catch {
      // Non-fatal if browser blocks voiceschanged registration
    }
  }

  const getEffectiveTurnDurationMs = (turn: PodcastTurn): number => {
    const baseSec = sanitizeTurnDuration(turn);
    return Math.max(250, (baseSec / rate) * 1000);
  };

  const handleTurnCompleted = (token: number) => {
    if (disposed || token !== speechToken || status !== 'playing') {
      return;
    }
    clearTimers();

    if (activeIndex < script.length - 1) {
      activeIndex += 1;
      turnProgress = 0;
      startCurrentTurn();
    } else {
      turnProgress = 1;
      status = 'ended';
      restartUtteranceOnResume = false;
      emitSnapshot();
    }
  };

  const startSubtitleTimerForCurrentTurn = (token: number, initialProgress: number) => {
    const turn = script[activeIndex];
    if (!turn || disposed || token !== speechToken) return;

    clearTimers();
    turnProgress = clamp(initialProgress, 0, 0.99);
    const totalMs = getEffectiveTurnDurationMs(turn);
    const remainingMs = Math.max(16, Math.round(totalMs * (1 - turnProgress)));
    lastProgressTimestamp = Date.now();

    progressTimer = setInterval(() => {
      if (disposed || token !== speechToken || status !== 'playing') {
        clearTimers();
        return;
      }
      const now = Date.now();
      const deltaMs = Math.max(0, now - lastProgressTimestamp);
      lastProgressTimestamp = now;
      turnProgress = clamp(turnProgress + deltaMs / totalMs, 0, 0.995);
      emitSnapshot();
    }, tickIntervalMs);

    turnEndTimer = setTimeout(() => {
      handleTurnCompleted(token);
    }, remainingMs);

    emitSnapshot();
  };

  const downgradeToSubtitleTimer = (token: number) => {
    if (disposed || token !== speechToken) return;
    const nextToken = ++speechToken;
    mode = 'subtitle_timer';
    clearTimers();
    safeCancelSynth();
    if (status === 'playing') {
      startSubtitleTimerForCurrentTurn(nextToken, turnProgress);
    } else {
      emitSnapshot();
    }
  };

  const startSpeechForCurrentTurn = (token: number) => {
    const turn = script[activeIndex];
    if (!turn || disposed || token !== speechToken) return;

    if (!synth || !UtteranceCtor) {
      downgradeToSubtitleTimer(token);
      return;
    }

    if (!voicesReady) {
      refreshVoices();
    }

    clearTimers();
    safeCancelSynth();

    let utterance: SpeechSynthesisUtterance;
    try {
      utterance = new UtteranceCtor(turn.text);
    } catch {
      downgradeToSubtitleTimer(token);
      return;
    }

    const voiceConfig = getSpeakerVoiceConfig(turn.speaker, rate, voiceSelection);
    utterance.lang = voiceConfig.lang;
    utterance.pitch = voiceConfig.pitch;
    utterance.rate = voiceConfig.rate;
    if (voiceConfig.voice) {
      utterance.voice = voiceConfig.voice;
    }

    const estimatedMs = getEffectiveTurnDurationMs(turn);
    const speakStartedAt = Date.now();
    const trimmedLength = turn.text.trim().length;
    let speechStarted = false;
    lastProgressTimestamp = speakStartedAt;

    utterance.onstart = () => {
      if (disposed || token !== speechToken) return;
      speechStarted = true;
      if (stallWatchdogTimer !== null) {
        clearTimeout(stallWatchdogTimer);
        stallWatchdogTimer = null;
      }
      lastProgressTimestamp = Date.now();
    };

    utterance.onboundary = (event: SpeechSynthesisEvent) => {
      if (disposed || token !== speechToken || status !== 'playing') return;
      speechStarted = true;
      if (stallWatchdogTimer !== null) {
        clearTimeout(stallWatchdogTimer);
        stallWatchdogTimer = null;
      }
      if (typeof event.charIndex === 'number' && turn.text.length > 0) {
        const charRatio = clamp(event.charIndex / turn.text.length, 0, 0.96);
        if (charRatio > turnProgress) {
          turnProgress = charRatio;
          emitSnapshot();
        }
      }
    };

    utterance.onend = () => {
      if (disposed || token !== speechToken || status !== 'playing') return;
      const elapsedMs = Math.max(0, Date.now() - speakStartedAt);
      // Guard against silent macOS/Chromium TTS failures where onend fires immediately
      // (often 2-20ms without onstart) and would otherwise skip the entire script in <100ms.
      const isSuspiciousInstantEnd =
        trimmedLength >= 6 &&
        ((!speechStarted && elapsedMs < 450) || elapsedMs < 250);

      if (isSuspiciousInstantEnd) {
        downgradeToSubtitleTimer(token);
        return;
      }

      handleTurnCompleted(token);
    };

    utterance.onerror = (event: SpeechSynthesisErrorEvent) => {
      if (disposed || token !== speechToken) return;
      if (isExpectedCancelError(event?.error)) {
        return;
      }
      downgradeToSubtitleTimer(token);
    };

    progressTimer = setInterval(() => {
      if (disposed || token !== speechToken || status !== 'playing') {
        clearTimers();
        return;
      }
      const now = Date.now();
      const deltaMs = Math.max(0, now - lastProgressTimestamp);
      lastProgressTimestamp = now;
      turnProgress = clamp(turnProgress + deltaMs / estimatedMs, 0, 0.96);
      emitSnapshot();
    }, tickIntervalMs);

    try {
      synth.speak(utterance);
    } catch {
      downgradeToSubtitleTimer(token);
      return;
    }

    // Unconditionally guard against silent TTS hangs even when OS reports installed voices.
    stallWatchdogTimer = setTimeout(() => {
      if (disposed || token !== speechToken || status !== 'playing' || speechStarted) {
        return;
      }
      const synthBusy = Boolean(synth.speaking || synth.pending);
      if (!synthBusy) {
        downgradeToSubtitleTimer(token);
        return;
      }
      // If synth reports speaking/pending yet still never fires onstart, give one grace window before fallback.
      stallWatchdogTimer = setTimeout(() => {
        if (disposed || token !== speechToken || status !== 'playing' || speechStarted) {
          return;
        }
        downgradeToSubtitleTimer(token);
      }, stallWatchdogMs);
    }, stallWatchdogMs);

    emitSnapshot();
  };

  const startCurrentTurn = (preserveProgressInTimer = false, forceTurnNotify = true) => {
    if (disposed || script.length === 0) {
      status = 'idle';
      emitSnapshot(forceTurnNotify);
      return;
    }

    activeIndex = clamp(activeIndex, 0, script.length - 1);
    status = 'playing';
    restartUtteranceOnResume = false;
    const token = ++speechToken;

    if (forceTurnNotify) {
      lastReportedTurnIndex = -1;
    }

    if (mode === 'speech') {
      turnProgress = 0;
      startSpeechForCurrentTurn(token);
    } else {
      startSubtitleTimerForCurrentTurn(token, preserveProgressInTimer ? turnProgress : 0);
    }
  };

  const stopInternal = (resetIndex: boolean) => {
    speechToken += 1;
    clearTimers();
    safeCancelSynth();
    status = 'idle';
    turnProgress = 0;
    restartUtteranceOnResume = false;
    if (resetIndex) {
      activeIndex = 0;
    }
    emitSnapshot();
  };

  const play = (startIndex?: number) => {
    if (disposed || script.length === 0) return;

    if (typeof startIndex === 'number' && Number.isFinite(startIndex)) {
      activeIndex = clamp(Math.floor(startIndex), 0, script.length - 1);
      turnProgress = 0;
      startCurrentTurn(false);
      return;
    }

    if (status === 'paused') {
      resume();
      return;
    }

    if (status === 'ended') {
      activeIndex = 0;
      turnProgress = 0;
      startCurrentTurn(false);
      return;
    }

    if (status === 'playing') {
      return;
    }

    startCurrentTurn(false);
  };

  const pause = () => {
    if (disposed || status !== 'playing') return;

    clearTimers();
    status = 'paused';

    if (mode === 'speech' && synth) {
      try {
        if (typeof synth.pause === 'function') {
          synth.pause();
          restartUtteranceOnResume = false;
        } else {
          speechToken += 1;
          safeCancelSynth();
          restartUtteranceOnResume = true;
        }
      } catch {
        speechToken += 1;
        safeCancelSynth();
        restartUtteranceOnResume = true;
      }
    }

    emitSnapshot();
  };

  const resume = () => {
    if (disposed || script.length === 0) return;

    if (status !== 'paused') {
      if (status === 'idle' || status === 'ended') {
        play();
      }
      return;
    }

    if (mode === 'subtitle_timer') {
      startCurrentTurn(true);
      return;
    }

    if (mode === 'speech' && synth && !restartUtteranceOnResume && typeof synth.resume === 'function') {
      const currentTurn = script[activeIndex];
      const token = speechToken;
      try {
        synth.resume();
        status = 'playing';
        lastProgressTimestamp = Date.now();
        const estimatedMs = currentTurn ? getEffectiveTurnDurationMs(currentTurn) : 10000;
        clearTimers();
        progressTimer = setInterval(() => {
          if (disposed || token !== speechToken || status !== 'playing') {
            clearTimers();
            return;
          }
          const now = Date.now();
          const deltaMs = Math.max(0, now - lastProgressTimestamp);
          lastProgressTimestamp = now;
          turnProgress = clamp(turnProgress + deltaMs / estimatedMs, 0, 0.96);
          emitSnapshot();
        }, tickIntervalMs);
        emitSnapshot();
        return;
      } catch {
        // Fallback to clean re-speak of current turn
      }
    }

    startCurrentTurn(false);
  };

  const togglePlayPause = () => {
    if (status === 'playing') {
      pause();
    } else if (status === 'paused') {
      resume();
    } else {
      play();
    }
  };

  const jumpTo = (index: number, autoPlay?: boolean) => {
    if (disposed || script.length === 0) return;
    const clamped = clamp(Math.floor(index), 0, script.length - 1);
    const shouldPlay = autoPlay !== undefined ? autoPlay : status === 'playing';

    activeIndex = clamped;
    turnProgress = 0;

    if (shouldPlay) {
      startCurrentTurn(false, true);
    } else {
      speechToken += 1;
      clearTimers();
      safeCancelSynth();
      status = 'idle';
      restartUtteranceOnResume = false;
      emitSnapshot(true);
    }
  };

  const prev = () => {
    if (disposed || script.length === 0) return;
    const target = Math.max(0, activeIndex - 1);
    jumpTo(target, status === 'playing');
  };

  const next = () => {
    if (disposed || script.length === 0) return;
    const target = Math.min(script.length - 1, activeIndex + 1);
    jumpTo(target, status === 'playing');
  };

  const setRate = (nextRate: PodcastPlaybackRate) => {
    if (disposed) return;
    if (!PODCAST_PLAYBACK_RATES.includes(nextRate)) return;
    if (rate === nextRate) return;

    rate = nextRate;

    if (status === 'playing') {
      startCurrentTurn(mode === 'subtitle_timer', false);
    } else {
      if (status === 'paused' && mode === 'speech') {
        speechToken += 1;
        safeCancelSynth();
        restartUtteranceOnResume = true;
      }
      emitSnapshot();
    }
  };

  const setScript = (nextScript: PodcastTurn[]) => {
    if (disposed) return;
    script = Array.isArray(nextScript) ? [...nextScript] : [];
    speechToken += 1;
    clearTimers();
    safeCancelSynth();
    activeIndex = 0;
    turnProgress = 0;
    status = 'idle';
    restartUtteranceOnResume = false;
    emitSnapshot(true);
  };

  const stop = () => {
    if (disposed) return;
    stopInternal(true);
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    speechToken += 1;
    clearTimers();
    safeCancelSynth();

    if (synth) {
      try {
        if (attachedWithEventListener && typeof synth.removeEventListener === 'function') {
          synth.removeEventListener('voiceschanged', handleVoicesChanged);
        }
        if (attachedToOnVoicesChanged && synth.onvoiceschanged === handleVoicesChanged) {
          synth.onvoiceschanged = null;
        }
      } catch {
        // Non-fatal cleanup error
      }
    }

    listeners.clear();
  };

  const subscribe = (listener: (snapshot: PodcastEngineSnapshot) => void): (() => void) => {
    if (disposed) {
      return () => {};
    }
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return {
    getSnapshot: buildSnapshot,
    subscribe,
    setScript,
    play,
    pause,
    resume,
    togglePlayPause,
    prev,
    next,
    jumpTo,
    setRate,
    stop,
    dispose,
  };
}
