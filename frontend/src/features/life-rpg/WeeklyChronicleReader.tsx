import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileText,
  Headphones,
  Play,
  Printer,
  RefreshCw,
  Square,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AMBIENT_AUDIO_PRESETS,
  downloadAmbientFocusWav,
  formatWeeklyChronicleSocialCopy,
  getAmbientPreset,
} from './api';
import './chronicle.css';
import type { AmbientPresetId, WeeklyChronicleReaderProps } from './types';

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to hidden textarea selection copy
    }
  }

  if (typeof document === 'undefined') return false;

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);

  let copied = false;
  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    copied = typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
  } catch {
    copied = false;
  } finally {
    document.body.removeChild(textarea);
  }
  return copied;
}

function formatTwoDigitIndex(index: number): string {
  return String(index + 1).padStart(2, '0');
}

export function WeeklyChronicleReader({
  chronicle,
  profile,
  theme,
  onRefresh,
  refreshing = false,
}: WeeklyChronicleReaderProps) {
  const [selectedPresetId, setSelectedPresetId] = useState<AmbientPresetId>(
    chronicle.recommendedAudioPreset,
  );
  const [copyConfirmed, setCopyConfirmed] = useState<boolean>(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [showCopyPreview, setShowCopyPreview] = useState<boolean>(false);

  const [downloadingWav, setDownloadingWav] = useState<boolean>(false);
  const [wavNotice, setWavNotice] = useState<string | null>(null);

  const [auditionLoading, setAuditionLoading] = useState<boolean>(false);
  const [isAuditioning, setIsAuditioning] = useState<boolean>(false);
  const [auditionNotice, setAuditionNotice] = useState<string | null>(null);

  const copyTimerRef = useRef<number | null>(null);
  const wavTimerRef = useRef<number | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const auditionUrlRef = useRef<string | null>(null);

  const selectedPreset = useMemo(
    () => getAmbientPreset(selectedPresetId),
    [selectedPresetId],
  );

  const socialCopy = useMemo(
    () => formatWeeklyChronicleSocialCopy(chronicle, profile),
    [chronicle, profile],
  );

  const { leadFirstChar, leadRest } = useMemo(() => {
    const trimmed = chronicle.editorNote.trim();
    const chars = Array.from(trimmed);
    return {
      leadFirstChar: chars[0] ?? '',
      leadRest: chars.slice(1).join(''),
    };
  }, [chronicle.editorNote]);

  const stopAudition = useCallback(() => {
    const audio = audioElRef.current;
    if (audio) {
      try {
        audio.pause();
        audio.currentTime = 0;
        audio.removeAttribute('src');
        audio.load();
      } catch {
        // Ignore media reset errors in restricted environments
      }
      audioElRef.current = null;
    }
    if (
      auditionUrlRef.current &&
      typeof URL !== 'undefined' &&
      typeof URL.revokeObjectURL === 'function'
    ) {
      URL.revokeObjectURL(auditionUrlRef.current);
      auditionUrlRef.current = null;
    }
    setIsAuditioning(false);
    setAuditionLoading(false);
  }, []);

  useEffect(() => {
    setSelectedPresetId(chronicle.recommendedAudioPreset);
  }, [chronicle.issueNumber, chronicle.recommendedAudioPreset]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(copyTimerRef.current);
      }
      if (wavTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(wavTimerRef.current);
      }
      stopAudition();
    };
  }, [stopAudition]);

  const handleSelectPreset = useCallback(
    (presetId: AmbientPresetId) => {
      if (presetId === selectedPresetId) return;
      stopAudition();
      setAuditionNotice(null);
      setSelectedPresetId(presetId);
    },
    [selectedPresetId, stopAudition],
  );

  const handleCopySocialCopy = useCallback(async () => {
    setCopyError(null);
    const ok = await copyTextWithFallback(socialCopy);
    if (!ok) {
      setCopyError('当前环境暂不支持自动剪贴板，可展开下方预览手动复制。');
      setShowCopyPreview(true);
      return;
    }
    setCopyConfirmed(true);
    if (typeof window !== 'undefined') {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopyConfirmed(false);
      }, 3200);
    }
  }, [socialCopy]);

  const handleDownloadWav = useCallback(async () => {
    if (downloadingWav) return;
    setDownloadingWav(true);
    setWavNotice(null);
    try {
      const result = await downloadAmbientFocusWav(selectedPresetId);
      if (
        typeof window !== 'undefined' &&
        typeof document !== 'undefined' &&
        typeof URL !== 'undefined' &&
        typeof URL.createObjectURL === 'function'
      ) {
        const objectUrl = URL.createObjectURL(result.blob);
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = result.filename;
        anchor.rel = 'noopener';
        anchor.style.display = 'none';
        document.body.appendChild(anchor);
        try {
          anchor.click();
        } finally {
          document.body.removeChild(anchor);
          if (typeof URL.revokeObjectURL === 'function') {
            URL.revokeObjectURL(objectUrl);
          }
        }
      }
      setWavNotice(
        `已导出 ${result.preset.beatHz} Hz 双耳节拍 WAV · ${result.preset.durationSeconds} 秒`,
      );
      if (typeof window !== 'undefined') {
        if (wavTimerRef.current !== null) {
          window.clearTimeout(wavTimerRef.current);
        }
        wavTimerRef.current = window.setTimeout(() => {
          setWavNotice(null);
        }, 4500);
      }
    } catch {
      setWavNotice('声场文件导出未完成，请稍后重试。');
    } finally {
      setDownloadingWav(false);
    }
  }, [downloadingWav, selectedPresetId]);

  const handleToggleAudition = useCallback(async () => {
    if (isAuditioning) {
      stopAudition();
      setAuditionNotice(null);
      return;
    }
    if (auditionLoading) return;

    setAuditionLoading(true);
    setAuditionNotice(null);
    try {
      const result = await downloadAmbientFocusWav(selectedPresetId);
      if (
        typeof Audio === 'undefined' ||
        typeof URL === 'undefined' ||
        typeof URL.createObjectURL !== 'function'
      ) {
        setAuditionNotice('当前浏览环境不支持音频试听，可直接下载 WAV 收听。');
        setAuditionLoading(false);
        return;
      }

      stopAudition();
      const objectUrl = URL.createObjectURL(result.blob);
      const audio = new Audio(objectUrl);
      audio.loop = true;
      audio.volume = 0.72;
      auditionUrlRef.current = objectUrl;
      audioElRef.current = audio;

      audio.addEventListener('ended', () => {
        setIsAuditioning(false);
      });
      audio.addEventListener('error', () => {
        stopAudition();
        setAuditionNotice('音频试听暂时受限，可直接下载 WAV 播放。');
      });

      const playResult = audio.play();
      if (playResult && typeof playResult.then === 'function') {
        await playResult;
      }
      setIsAuditioning(true);
      setAuditionNotice(
        `正在试听 ${result.preset.label}（${result.preset.beatHz} Hz），建议佩戴耳机感受双耳节拍。`,
      );
    } catch {
      stopAudition();
      setAuditionNotice('浏览器限制自动播放，可直接点击下载 WAV 聆听。');
    } finally {
      setAuditionLoading(false);
    }
  }, [auditionLoading, isAuditioning, selectedPresetId, stopAudition]);

  const handlePrint = useCallback(() => {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  }, []);

  const unlockedBadgeCount = useMemo(
    () => profile.badges.filter((badge) => badge.unlocked).length,
    [profile.badges],
  );

  const hasFeedbackNotice = Boolean(copyConfirmed || copyError || wavNotice || auditionNotice);

  return (
    <section
      aria-label="个人成长周刊杂志阅读器"
      className="lrpg-chronicle-root space-y-4"
      data-theme={theme}
      data-chronicle-theme={theme}
      data-testid="weekly-chronicle-reader"
    >
      {/* 精炼双排编辑部工作台与双耳声场条（打印时自动隐藏） */}
      <div
        className="lrpg-studio-bar lrpg-no-print lr-print-hidden"
        data-testid="chronicle-studio-bar"
      >
        {/* 第一排：三大旗舰分享/导出动作 + 文案预览 + 可选刷新 */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-5 py-3 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopySocialCopy()}
              data-testid="chronicle-copy-btn"
              className="lrpg-chr-btn-primary inline-flex h-9 cursor-pointer items-center gap-2 px-3.5 font-medium"
            >
              {copyConfirmed ? (
                <Check className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>{copyConfirmed ? '已复制周刊文案' : '复制小红书 / 朋友圈周刊文案'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleDownloadWav()}
              disabled={downloadingWav}
              data-testid="chronicle-download-wav-btn"
              className="lrpg-chr-btn-secondary inline-flex h-9 cursor-pointer items-center gap-2 px-3.5 font-medium"
            >
              <Download className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              <span>{downloadingWav ? '正在导出 WAV…' : '下载专注双耳节拍 WAV'}</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              data-testid="chronicle-print-btn"
              className="lrpg-chr-btn-secondary inline-flex h-9 cursor-pointer items-center gap-2 px-3.5 font-medium"
            >
              <Printer className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              <span>打印 / 存为 PDF</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCopyPreview((prev) => !prev)}
              aria-expanded={showCopyPreview}
              aria-controls="chronicle-social-copy-preview"
              data-testid="chronicle-preview-copy-toggle"
              className="lrpg-chr-btn-ghost inline-flex h-8 cursor-pointer items-center gap-1.5 px-3 font-medium"
            >
              <FileText className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              <span>{showCopyPreview ? '收起文案' : '预览文案'}</span>
              {showCopyPreview ? (
                <ChevronUp className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              )}
            </button>

            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={refreshing}
                data-testid="chronicle-refresh-btn"
                className="lrpg-chr-btn-ghost inline-flex h-8 cursor-pointer items-center gap-1.5 px-3 font-medium"
              >
                <RefreshCw
                  className={`h-4 w-4 shrink-0 ${refreshing ? 'animate-spin' : ''}`}
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span>{refreshing ? '同步中…' : '更新本期'}</span>
              </button>
            )}
          </div>
        </div>

        {/* 第二排：纯净双耳节拍声场频段、行内频率注记与一键试听 */}
        <div className="lrpg-studio-row flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-2.5 sm:px-6">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
            <span className="inline-flex shrink-0 items-center gap-1.5 text-[13px] font-medium text-[var(--gr-ink-2)]">
              <Headphones
                className="h-4 w-4 shrink-0 text-[var(--gr-accent-text)]"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>专注双耳声场</span>
            </span>

            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="专注双耳节拍频段选择"
            >
              {AMBIENT_AUDIO_PRESETS.map((preset) => {
                const isSelected = preset.id === selectedPresetId;
                const isRecommended = preset.id === chronicle.recommendedAudioPreset;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => handleSelectPreset(preset.id)}
                    data-testid={`chronicle-audio-preset-${preset.id}`}
                    className="lrpg-chr-preset-btn inline-flex h-8 cursor-pointer items-center gap-1.5 px-2.5 font-medium tabular-nums"
                  >
                    <span>
                      {preset.label} {preset.beatHz} Hz
                    </span>
                    {isRecommended && (
                      <span className="text-[13px] text-[var(--gr-accent-text)]">· 推荐</span>
                    )}
                  </button>
                );
              })}
            </div>

            <span
              className="hidden h-3.5 w-px shrink-0 bg-[var(--gr-border-strong)] xl:inline-block"
              aria-hidden="true"
            />
            <span className="min-w-0 text-[13px] text-[var(--gr-ink-3)] tabular-nums">
              {selectedPreset.description}
            </span>
          </div>

          <button
            type="button"
            onClick={() => void handleToggleAudition()}
            disabled={auditionLoading}
            aria-pressed={isAuditioning}
            data-testid="chronicle-audition-btn"
            className="lrpg-chr-btn-ghost inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 px-3 font-medium"
          >
            {isAuditioning ? (
              <>
                <Square className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                <span>停止试听</span>
                <span className="lrpg-wave-indicator ml-0.5" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </span>
              </>
            ) : (
              <>
                <Play className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                <span>{auditionLoading ? '载入声场…' : '试听声场'}</span>
              </>
            )}
          </button>
        </div>

        {/* 交互状态回执条：仅在复制、导出或试听触发时按需展开，平时零占位 */}
        <div aria-live="polite">
          {hasFeedbackNotice && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[var(--gr-border)] px-5 py-2 text-[13px] sm:px-6">
              {copyConfirmed && (
                <span
                  className="font-medium text-[var(--gr-accent-text)]"
                  data-testid="chronicle-copy-status"
                >
                  已复制周刊文案
                </span>
              )}
              {copyError && <span className="font-medium text-[var(--gr-danger)]">{copyError}</span>}
              {wavNotice && (
                <span
                  className="font-medium text-[var(--gr-accent-text)] tabular-nums"
                  data-testid="chronicle-wav-status"
                >
                  {wavNotice}
                </span>
              )}
              {auditionNotice && (
                <span
                  className="font-medium text-[var(--gr-ink-1)] tabular-nums"
                  data-testid="chronicle-audition-status"
                >
                  {auditionNotice}
                </span>
              )}
            </div>
          )}
        </div>

        {/* 可折叠小红书 / 朋友圈文案预览抽屉 */}
        {showCopyPreview && (
          <div
            id="chronicle-social-copy-preview"
            data-testid="chronicle-copy-preview-drawer"
            className="lrpg-copy-drawer px-5 py-4 sm:px-6"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] pb-2.5">
              <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--gr-ink-1)]">
                <span>小红书 / 朋友圈周刊分享文案预览</span>
                <span className="text-[var(--gr-ink-3)] tabular-nums">
                  共 {socialCopy.length} 字
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleCopySocialCopy()}
                className="lrpg-chr-btn-ghost inline-flex h-8 cursor-pointer items-center gap-1.5 px-3 font-medium"
              >
                {copyConfirmed ? (
                  <Check className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <Copy className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                )}
                <span>{copyConfirmed ? '已复制全文' : '一键复制全文'}</span>
              </button>
            </div>
            <pre className="lrpg-copy-pre">{socialCopy}</pre>
          </div>
        )}
      </div>

      {/* 《个人成长周刊》核心杂志纸面版心（打印与截图核心主体） */}
      <article
        className="lrpg-chronicle-sheet px-6 py-7 sm:px-10 sm:py-9 lg:px-12 lg:py-11"
        aria-labelledby="chronicle-issue-headline"
        data-testid="chronicle-magazine-sheet"
      >
        {/* 1. 报头 Masthead：经典 2px + 1px 双细线与三段式中文刊头 */}
        <header>
          <div className="lrpg-masthead-double-rule" aria-hidden="true" />
          <div className="lrpg-masthead-bottom-rule grid grid-cols-1 items-baseline gap-1.5 py-4 sm:grid-cols-[1fr_auto_1fr] sm:gap-4">
            <span className="lrpg-masthead-title">个人成长周刊</span>
            <span className="text-[13.5px] font-medium text-[var(--gr-ink-2)] tabular-nums sm:text-center">
              {chronicle.volumeLabel}
            </span>
            <span className="text-[13.5px] text-[var(--gr-ink-2)] tabular-nums sm:text-right">
              {chronicle.dateRange}
            </span>
          </div>

          {/* 2. 主标题与导读副题 */}
          <div className="pt-7 pb-6 sm:pt-8 sm:pb-7">
            <div className="mb-3.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[var(--gr-ink-3)] tabular-nums">
              <span className="font-medium text-[var(--gr-accent-text)]">
                第 {String(chronicle.issueNumber).padStart(3, '0')} 期特辑
              </span>
              <span aria-hidden="true">·</span>
              <span>刊发于 {chronicle.publishedDate}</span>
              <span aria-hidden="true">·</span>
              <span>
                档案主人 {profile.title}（Lv.{profile.level}）
              </span>
              <span aria-hidden="true">·</span>
              <span>
                已铭刻 {unlockedBadgeCount} / {profile.badges.length} 枚印记
              </span>
            </div>

            <h2 id="chronicle-issue-headline" className="lrpg-headline max-w-[26ch]">
              {chronicle.headline}
            </h2>

            <p className="lrpg-deck mt-4 max-w-[68ch]">{chronicle.subheadline}</p>
          </div>
        </header>

        {/* 3. 四栏编辑部实绩刻度带 */}
        <section
          aria-label="本周核心成长指标"
          className="lrpg-chronicle-telemetry grid grid-cols-2 md:grid-cols-4"
        >
          {chronicle.metrics.map((metric) => (
            <div
              key={metric.label}
              className="lrpg-telemetry-cell flex min-w-0 flex-col justify-between"
            >
              <span className="text-[13px] font-medium text-[var(--gr-ink-3)]">{metric.label}</span>
              <div className="mt-2 flex items-baseline gap-1.5">
                <span className="lrpg-telemetry-value">{metric.value}</span>
                {metric.unit && (
                  <span className="text-[13.5px] font-normal text-[var(--gr-ink-3)]">
                    {metric.unit}
                  </span>
                )}
              </div>
              {metric.delta && (
                <span className="mt-1.5 text-[13px] font-medium text-[var(--gr-accent-text)] tabular-nums">
                  {metric.delta}
                </span>
              )}
            </div>
          ))}
        </section>

        {/* 4. 卷首语 + 雕塑感摘句非对称双栏展开 */}
        <section
          aria-label="卷首语与本期摘句"
          className="lrpg-chronicle-lead grid grid-cols-1 items-start gap-7 py-8 lg:grid-cols-[1.35fr_0.65fr] lg:gap-10"
        >
          <div className="min-w-0 space-y-3">
            <div className="flex items-center gap-2.5">
              <span className="text-[13px] font-semibold text-[var(--gr-accent-text)]">卷首语</span>
              <span className="h-px flex-1 bg-[var(--gr-border)]" aria-hidden="true" />
            </div>
            <p className="lrpg-chronicle-lead-prose">
              {leadFirstChar && <span className="lrpg-dropcap">{leadFirstChar}</span>}
              {leadRest}
            </p>
          </div>

          <blockquote className="lrpg-chronicle-pullquote min-w-0">
            <div className="mb-3 flex items-center gap-2">
              <span className="lrpg-pullquote-ornament shrink-0" aria-hidden="true">
                “
              </span>
              <span className="shrink-0 text-[13px] font-semibold text-[var(--gr-accent-text)]">
                本期摘句
              </span>
              <span className="h-px flex-1 bg-[var(--gr-border)]" aria-hidden="true" />
            </div>
            <p className="lrpg-pullquote-text">{chronicle.pullQuote}</p>
            <footer className="mt-4 text-[13px] text-[var(--gr-ink-3)] tabular-nums">
              — 记于 {chronicle.publishedDate} · 稳态节律第 {profile.streakDays} 天
            </footer>
          </blockquote>
        </section>

        {/* 5. 双栏深度文章专栏（15px / line-height 1.72 中文书刊阅读体验） */}
        <section
          aria-label="本期深度专栏"
          className={`lrpg-chronicle-columns grid grid-cols-1 ${
            chronicle.articles.length > 1 ? 'lrpg-chronicle-columns--paired lg:grid-cols-2' : ''
          }`}
        >
          {chronicle.articles.map((article, index) => (
            <article key={article.id} className="lrpg-chronicle-article flex flex-col">
              <div className="mb-2 flex items-center gap-2 text-[13px] tabular-nums">
                <span className="font-semibold text-[var(--gr-accent-text)]">
                  {article.sectionTag}
                </span>
                <span className="text-[var(--gr-ink-3)]" aria-hidden="true">
                  /
                </span>
                <span className="lrpg-serif text-[13.5px] text-[var(--gr-ink-3)]">
                  {formatTwoDigitIndex(index)}
                </span>
              </div>

              <h3 className="lrpg-article-title">{article.title}</h3>

              <div className="mt-3.5 flex-1 space-y-3.5 pb-5">
                {article.paragraphs.map((paragraph, pIdx) => (
                  <p key={`${article.id}-p-${pIdx}`} className="lrpg-chronicle-prose">
                    {paragraph}
                  </p>
                ))}
              </div>

              {article.takeaway && (
                <div className="lrpg-article-takeaway mt-auto flex items-baseline gap-3">
                  <span className="lrpg-takeaway-label shrink-0">编辑摘注</span>
                  <span className="min-w-0 text-[var(--gr-ink-1)]">{article.takeaway}</span>
                </div>
              )}
            </article>
          ))}
        </section>

        {/* 6. 封底两栏：本周高光印记 & 下周只做减法 */}
        <section
          aria-label="本周高光印记与下周行动减法"
          className="lrpg-chronicle-colophon mt-8 grid grid-cols-1 gap-7 pt-8 lg:grid-cols-2 lg:gap-0"
        >
          <div className="lrpg-colophon-left min-w-0">
            <div className="mb-4 flex items-baseline justify-between gap-2">
              <h3 className="lrpg-serif text-[18px] font-semibold text-[var(--gr-ink-1)]">
                本周高光印记
              </h3>
              <span className="text-[13px] text-[var(--gr-ink-3)] tabular-nums">
                共 {chronicle.highlights.length} 则纪事
              </span>
            </div>

            <ul className="divide-y divide-[var(--gr-border)]">
              {chronicle.highlights.map((item) => (
                <li
                  key={`${item.date}-${item.title}`}
                  className="grid grid-cols-1 gap-1.5 py-3.5 first:pt-0 last:pb-0 sm:grid-cols-[88px_1fr] sm:gap-4"
                >
                  <span className="text-[13px] font-medium text-[var(--gr-accent-text)] tabular-nums">
                    {item.date}
                  </span>
                  <div className="min-w-0 space-y-1">
                    <div className="text-[14.5px] font-medium leading-[1.5] text-[var(--gr-ink-1)]">
                      {item.title}
                    </div>
                    <p className="text-[13.5px] leading-[1.65] text-[var(--gr-ink-2)]">
                      {item.detail}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="lrpg-colophon-right min-w-0">
            <div className="mb-4 flex items-baseline justify-between gap-2">
              <h3 className="lrpg-serif text-[18px] font-semibold text-[var(--gr-ink-1)]">
                下周只做减法
              </h3>
              <span className="text-[13px] text-[var(--gr-ink-3)] tabular-nums">
                精选 {chronicle.nextWeekFocus.length} 项主航道
              </span>
            </div>

            <ol className="divide-y divide-[var(--gr-border)]">
              {chronicle.nextWeekFocus.map((item, idx) => (
                <li
                  key={`${idx}-${item}`}
                  className="grid grid-cols-[36px_1fr] items-start gap-3 py-3.5 first:pt-0 last:pb-0"
                >
                  <span className="lrpg-focus-numeral">{formatTwoDigitIndex(idx)}</span>
                  <p className="text-[14.5px] leading-[1.68] text-[var(--gr-ink-1)]">{item}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* 纸面版权尾注 */}
        <footer className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gr-border)] pt-4 text-[13px] text-[var(--gr-ink-3)] tabular-nums">
          <span>个人成长周刊 · 静水流深，以周为尺</span>
          <span>
            第 {String(chronicle.issueNumber).padStart(3, '0')} 期 · {chronicle.dateRange}
          </span>
        </footer>
      </article>
    </section>
  );
}
