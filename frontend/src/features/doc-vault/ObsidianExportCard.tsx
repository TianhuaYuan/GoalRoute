import dayjs from 'dayjs';
import {
  Archive,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  FileText,
  Loader2,
  RefreshCw,
  Send,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import {
  copyTextSafely,
  DATA_MUTATED_EVENT,
  downloadObsidianZipVault,
  fetchObsidianMarkdownExport,
  formatFriendlyError,
  pushFlomoMemo,
  triggerTextDownload,
} from './api';
import type { FlomoPushResult, ObsidianExportCardProps, ObsidianExportMarkdownResult } from './types';

function buildDefaultFlomoSummary(exportData: ObsidianExportMarkdownResult | null): string {
  const todayStr = dayjs().format('YYYY-MM-DD');
  const statsPart =
    exportData && typeof exportData.goalCount === 'number' && typeof exportData.taskCount === 'number'
      ? `当前同步了 ${exportData.goalCount} 个活跃目标与 ${exportData.taskCount} 项关键任务。`
      : '已完成今日重点任务复盘与知识库归档。';

  return [
    `${todayStr} 今日推进复盘`,
    `- 进展记录：${statsPart}`,
    '- 关键收获：将大块文档拆解为可执行的 25 分钟微步，减少启动阻力。',
    '- 明日首位行动：上午黄金时段优先收敛关键里程碑并同步笔记双链。',
  ].join('\n');
}

function parseTagInput(raw: string): string[] {
  const tokens = raw
    .split(/[\s,，]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
    .map((item) => (item.startsWith('#') ? item : `#${item}`));
  return Array.from(new Set(tokens));
}

export function ObsidianExportCard({ goalId, className }: ObsidianExportCardProps) {
  const tabGroupId = useId();
  const copyTimerRef = useRef<number | null>(null);
  const flomoTouchedRef = useRef(false);

  const [activeTab, setActiveTab] = useState<'markdown' | 'mermaid'>('markdown');
  const [exportData, setExportData] = useState<ObsidianExportMarkdownResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [copied, setCopied] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  // Flomo 浮墨今日复盘推送状态
  const [webhookUrl, setWebhookUrl] = useState('');
  const [flomoContent, setFlomoContent] = useState(() => buildDefaultFlomoSummary(null));
  const [flomoTagsText, setFlomoTagsText] = useState('#GoalRoute #复盘');
  const [pushingFlomo, setPushingFlomo] = useState(false);
  const [flomoError, setFlomoError] = useState<string | null>(null);
  const [flomoReceipt, setFlomoReceipt] = useState<FlomoPushResult | null>(null);

  const loadMarkdownExport = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const result = await fetchObsidianMarkdownExport(goalId);
      setExportData(result);
      if (!flomoTouchedRef.current) {
        setFlomoContent(buildDefaultFlomoSummary(result));
      }
    } catch (err) {
      setLoadError(formatFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [goalId]);

  useEffect(() => {
    void loadMarkdownExport();
  }, [loadMarkdownExport]);

  useEffect(() => {
    const handleMutated = () => {
      void loadMarkdownExport();
    };
    window.addEventListener(DATA_MUTATED_EVENT, handleMutated);
    return () => {
      window.removeEventListener(DATA_MUTATED_EVENT, handleMutated);
    };
  }, [loadMarkdownExport]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const displayedContent =
    activeTab === 'markdown'
      ? exportData?.markdown ?? ''
      : exportData?.mermaidGantt ?? '';

  const handleCopyCurrent = async () => {
    if (!displayedContent) {
      setExportError('当前暂无可复制的导出内容');
      return;
    }
    setExportError(null);
    const ok = await copyTextSafely(displayedContent);
    if (ok) {
      setCopied(true);
      setExportNotice(activeTab === 'markdown' ? '已复制 Obsidian / 思源 Markdown 源码' : '已复制 Mermaid 甘特图代码');
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
    } else {
      setExportError('复制未能写入剪贴板，请手动选中代码区域复制');
    }
  };

  const handleDownloadMd = () => {
    const content = exportData?.markdown ?? '';
    if (!content) {
      setExportError('当前暂无可下载的 Markdown 内容');
      return;
    }
    setExportError(null);
    const filename = exportData?.filename || `GoalRoute-知识库-${dayjs().format('YYYY-MM-DD')}.md`;
    triggerTextDownload(content, filename);
    setExportNotice(`已生成并下载 ${filename}`);
  };

  const handleDownloadZip = async () => {
    if (downloadingZip) return;
    setDownloadingZip(true);
    setExportError(null);
    setExportNotice(null);
    try {
      const result = await downloadObsidianZipVault(goalId);
      setExportNotice(`已打包下载完整知识库 ${result.filename}`);
    } catch (err) {
      setExportError(formatFriendlyError(err));
    } finally {
      setDownloadingZip(false);
    }
  };

  const handlePushFlomo = async () => {
    if (pushingFlomo) return;
    const trimmedUrl = webhookUrl.trim();
    const trimmedContent = flomoContent.trim();

    if (!trimmedUrl) {
      setFlomoError('请先填写你的个人 Flomo API Webhook 地址（以 https://flomoapp.com/iwh/ 开头）');
      return;
    }
    if (!trimmedUrl.startsWith('https://flomoapp.com/iwh/')) {
      setFlomoError('为了保护账号安全，仅支持标准 https://flomoapp.com/iwh/ 开头的 Flomo 专属地址');
      return;
    }
    if (!trimmedContent) {
      setFlomoError('请先填写今日复盘正文后再推送');
      return;
    }

    setPushingFlomo(true);
    setFlomoError(null);
    setFlomoReceipt(null);
    try {
      const tags = parseTagInput(flomoTagsText);
      const receipt = await pushFlomoMemo({
        webhookUrl: trimmedUrl,
        content: trimmedContent,
        tags: tags.length > 0 ? tags : ['#GoalRoute', '#复盘'],
      });
      setFlomoReceipt(receipt);
    } catch (err) {
      setFlomoError(formatFriendlyError(err));
    } finally {
      setPushingFlomo(false);
    }
  };

  return (
    <section
      aria-label="Obsidian 思源知识库导出与 Flomo 推送"
      data-testid="obsidian-export-card"
      className={cn(
        'flex h-full min-w-0 flex-col rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-6 shadow-[var(--gr-shadow-card)]',
        className,
      )}
    >
      {/* 头部标题与双标签 */}
      <div className="flex flex-col gap-3.5 border-b border-[var(--gr-border)] pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2">
            <FileText
              className="h-4 w-4 shrink-0 text-[var(--gr-accent-text)]"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <h2 className="text-[19px] font-semibold leading-[26px] tracking-[-0.015em] text-[var(--gr-ink-1)]">
              Obsidian / 思源知识库与 Mermaid 导出
            </h2>
          </div>
          <p className="text-[14px] leading-[1.6] text-[var(--gr-ink-2)]">
            双链笔记本地优先格式，支持导出 Markdown、Mermaid 甘特图与整库 ZIP。
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadMarkdownExport()}
          disabled={loading}
          aria-label="刷新知识库导出预览"
          className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3 text-[13px] font-medium text-[var(--gr-ink-1)] transition-colors hover:bg-[var(--gr-surface-hover)]"
        >
          <RefreshCw
            className={cn('h-4 w-4 shrink-0', loading && 'animate-spin')}
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <span>刷新预览</span>
        </button>
      </div>

      {/* 顶部双标签与操作条 */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex items-center rounded-[8px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-1"
          role="tablist"
          aria-label="知识库预览格式切换"
        >
          {(
            [
              { key: 'markdown', label: 'Obsidian / 思源 Markdown', icon: FileText },
              { key: 'mermaid', label: 'Mermaid 甘特图代码', icon: FileCode2 },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.key;
            const Icon = tab.icon;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setActiveTab(tab.key);
                  setCopied(false);
                }}
                className={cn(
                  'relative inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] px-3 py-1.5 text-[13px] font-medium transition-colors',
                  active ? 'text-[var(--gr-ink-1)]' : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]',
                )}
              >
                {active && (
                  <motion.span
                    layoutId={`${tabGroupId}-obsidian-tab`}
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-[6px] bg-[var(--bg-surface)] shadow-[var(--gr-shadow-control)]"
                  />
                )}
                <Icon className="relative z-10 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* 操作条：复制 / 下载 .md / 下载 .zip */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopyCurrent()}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3 text-[13px] font-medium text-[var(--gr-ink-1)] transition-colors hover:bg-[var(--gr-surface-hover)]"
          >
            {copied ? (
              <Check className="h-4 w-4 shrink-0 text-[var(--gr-emerald)]" strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <Copy className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            )}
            <span>{copied ? '已复制' : '复制当前内容'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadMd}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3 text-[13px] font-medium text-[var(--gr-ink-1)] transition-colors hover:bg-[var(--gr-surface-hover)]"
          >
            <Download className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            <span>下载 .md</span>
          </button>

          <button
            type="button"
            onClick={() => void handleDownloadZip()}
            disabled={downloadingZip}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--gr-cta-bg)] px-3.5 text-[13px] font-semibold text-[var(--gr-cta-fg)] transition-colors hover:bg-[var(--gr-cta-bg-hover)]"
          >
            {downloadingZip ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <Archive className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            )}
            <span>{downloadingZip ? '打包中…' : '下载完整 .zip 知识库'}</span>
          </button>
        </div>
      </div>

      {/* 预览源码区 */}
      <div className="mt-3.5 min-w-0">
        {loading && !exportData ? (
          <div className="flex h-[220px] items-center justify-center rounded-[8px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] text-[14px] text-[var(--gr-ink-2)]">
            正在生成 Obsidian / 思源双链笔记与甘特图预览…
          </div>
        ) : loadError && !exportData ? (
          <div
            role="alert"
            className="flex h-[180px] flex-col items-center justify-center gap-2 rounded-[8px] border border-[var(--gr-rose-border)] bg-[var(--gr-rose-soft)] px-5 text-center text-[14px] text-[var(--gr-ink-1)]"
          >
            <span>{loadError}</span>
          </div>
        ) : (
          <div className="overflow-hidden rounded-[8px] border border-[var(--gr-border)] bg-[var(--bg-elevated)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] px-3.5 py-2 text-[13px] text-[var(--gr-ink-2)]">
              <span className="truncate font-mono text-[13px]">
                {activeTab === 'markdown' ? exportData?.filename ?? 'GoalRoute-知识库.md' : 'timeline-gantt.mmd'}
              </span>
              {exportData && (
                <div className="flex shrink-0 items-center gap-3 tabular-nums text-[13px] text-[var(--gr-ink-2)]">
                  {typeof exportData.goalCount === 'number' && <span>{exportData.goalCount} 个目标</span>}
                  {typeof exportData.taskCount === 'number' && <span>{exportData.taskCount} 项任务</span>}
                  {typeof exportData.skillCount === 'number' && <span>{exportData.skillCount} 张方法卡</span>}
                </div>
              )}
            </div>

            <pre
              data-testid="obsidian-preview-code"
              className={cn(
                'max-h-[248px] overflow-auto px-4 py-3.5 font-mono text-[13px] leading-[1.65] text-[var(--gr-ink-1)]',
                activeTab === 'markdown' ? 'whitespace-pre-wrap break-words' : 'whitespace-pre',
              )}
            >
              {displayedContent ||
                (activeTab === 'mermaid'
                  ? '当前导出的 Markdown 尚未包含 Mermaid 甘特图代码块，请先创建带排期任务的目标。'
                  : '当前暂无可导出的知识库笔记，导入文档或创建目标后会自动生成。')}
            </pre>
          </div>
        )}

        {exportError && (
          <p role="alert" className="mt-2.5 text-[13px] text-[var(--gr-rose)]">
            {exportError}
          </p>
        )}
        {exportNotice && !exportError && (
          <p role="status" className="mt-2.5 text-[13px] text-[var(--gr-emerald)]">
            {exportNotice}
          </p>
        )}
      </div>

      {/* 下方简洁分区：Flomo 浮墨今日复盘推送 */}
      <div className="mt-6 border-t border-[var(--gr-border)] pt-5" data-testid="flomo-push-section">
        <div className="mb-3.5 flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-2">
            <Send className="h-4 w-4 shrink-0 text-[var(--gr-emerald)]" strokeWidth={1.5} aria-hidden="true" />
            <h3 className="text-[16px] font-semibold text-[var(--gr-ink-1)]">
              Flomo 浮墨今日复盘推送
            </h3>
          </div>
          <span className="text-[13px] text-[var(--gr-ink-3)]">
            仅直连你本人的专属 API 地址，不保存密钥
          </span>
        </div>

        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <label className="block space-y-1.5 sm:col-span-7">
              <span className="block text-[13px] font-medium text-[var(--gr-ink-2)]">
                个人 Flomo Webhook 地址
              </span>
              <input
                type="url"
                value={webhookUrl}
                onChange={(event) => {
                  setWebhookUrl(event.target.value);
                  setFlomoError(null);
                }}
                placeholder="https://flomoapp.com/iwh/你的专属路径"
                className="h-9 w-full rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3 text-[13.5px] text-[var(--gr-ink-1)] placeholder:text-[var(--gr-ink-3)] focus:border-[var(--gr-accent)] focus:outline-none"
              />
            </label>

            <label className="block space-y-1.5 sm:col-span-5">
              <span className="block text-[13px] font-medium text-[var(--gr-ink-2)]">
                复盘标签（空格分隔）
              </span>
              <input
                type="text"
                value={flomoTagsText}
                onChange={(event) => setFlomoTagsText(event.target.value)}
                placeholder="#GoalRoute #复盘"
                className="h-9 w-full rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3 text-[13.5px] text-[var(--gr-ink-1)] placeholder:text-[var(--gr-ink-3)] focus:border-[var(--gr-accent)] focus:outline-none"
              />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="block text-[13px] font-medium text-[var(--gr-ink-2)]">
              今日复盘摘要
            </span>
            <textarea
              rows={4}
              value={flomoContent}
              onChange={(event) => {
                flomoTouchedRef.current = true;
                setFlomoContent(event.target.value);
                setFlomoError(null);
              }}
              className="min-h-[112px] w-full resize-y rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-[14px] leading-[1.65] text-[var(--gr-ink-1)] focus:border-[var(--gr-accent)] focus:outline-none"
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="min-w-0 flex-1">
              {flomoError && (
                <p role="alert" className="text-[13px] leading-[20px] text-[var(--gr-rose)]">
                  {flomoError}
                </p>
              )}
              {flomoReceipt && !flomoError && (
                <div
                  role="status"
                  data-testid="flomo-push-receipt"
                  className="inline-flex flex-wrap items-center gap-2 rounded-[8px] border border-[var(--gr-emerald-border)] bg-[var(--gr-emerald-soft)] px-3 py-1.5 text-[13px] leading-[20px] text-[var(--gr-ink-1)]"
                >
                  <CheckCircle2
                    className="h-4 w-4 shrink-0 text-[var(--gr-emerald)]"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <span>{flomoReceipt.message}</span>
                  <span className="font-mono text-[13px] font-semibold tabular-nums text-[var(--gr-emerald)]">
                    {flomoReceipt.latencyMs} ms
                  </span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => void handlePushFlomo()}
              disabled={pushingFlomo}
              className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-4 text-[13.5px] font-medium text-[var(--gr-ink-1)] transition-colors hover:bg-[var(--gr-surface-hover)]"
            >
              {pushingFlomo ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Send className="h-4 w-4 shrink-0 text-[var(--gr-emerald)]" strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>{pushingFlomo ? '推送中…' : '推送到 Flomo'}</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
