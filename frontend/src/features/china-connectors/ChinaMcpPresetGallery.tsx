import {
  AlertCircle,
  Blocks,
  Check,
  ChevronDown,
  Copy,
  Cpu,
  Loader2,
  Plug,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { cn } from '../../lib/utils';
import { ChinaConnectorApiError, fetchChinaPresets, importMcpPresetServer } from './api';
import type {
  ChinaLlmProviderPreset,
  ChinaMcpPreset,
  ChinaMcpPresetGalleryProps,
} from './types';

async function copyTextSafely(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 降级到隐藏 textarea 复制，绝不触发 clipboard-read 权限弹窗
    }
  }
  if (typeof document === 'undefined') return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', 'true');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  textarea.style.pointerEvents = 'none';
  document.body.appendChild(textarea);
  textarea.select();
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  } finally {
    document.body.removeChild(textarea);
  }
  return copied;
}

export function ChinaMcpPresetGallery({
  onServerImported,
  className,
}: ChinaMcpPresetGalleryProps) {
  const [mcpPresets, setMcpPresets] = useState<ChinaMcpPreset[]>([]);
  const [llmProviders, setLlmProviders] = useState<ChinaLlmProviderPreset[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [importingIds, setImportingIds] = useState<Record<string, boolean>>({});
  const [importedIds, setImportedIds] = useState<Record<string, boolean>>({});
  const [importError, setImportError] = useState<string | null>(null);
  const [llmExpanded, setLlmExpanded] = useState(false);
  const [copiedProviderId, setCopiedProviderId] = useState<string | null>(null);

  const loadPresets = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await fetchChinaPresets();
      setMcpPresets(response.mcpPresets);
      setLlmProviders(response.llmProviders);
    } catch (error) {
      setLoadError(
        error instanceof ChinaConnectorApiError
          ? error.message
          : '无法加载魔搭 MCP 预设目录，请稍后重试。',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPresets();
  }, [loadPresets]);

  async function handleImport(preset: ChinaMcpPreset) {
    if (importingIds[preset.id] || importedIds[preset.id]) return;

    setImportingIds((prev) => ({ ...prev, [preset.id]: true }));
    setImportError(null);
    try {
      const server = await importMcpPresetServer({
        name: preset.name,
        endpointUrl: preset.endpointUrl,
        authHeaderName: preset.authHeaderName ?? null,
        enabled: true,
      });
      setImportedIds((prev) => ({ ...prev, [preset.id]: true }));
      onServerImported?.(server);
    } catch (error) {
      setImportError(
        error instanceof ChinaConnectorApiError
          ? error.message
          : `导入「${preset.name}」未能完成，请稍后重试。`,
      );
    } finally {
      setImportingIds((prev) => ({ ...prev, [preset.id]: false }));
    }
  }

  async function handleCopyBaseUrl(provider: ChinaLlmProviderPreset) {
    const ok = await copyTextSafely(provider.baseUrl);
    if (!ok) return;
    setCopiedProviderId(provider.id);
    window.setTimeout(() => {
      setCopiedProviderId((current) => (current === provider.id ? null : current));
    }, 1800);
  }

  return (
    <section className={cn('space-y-5', className)} aria-label="魔搭 ModelScope MCP 预设商店">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex items-start gap-3.5">
          <span
            className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] text-[var(--gr-ink-1)]"
            aria-hidden="true"
          >
            <Blocks className="h-4 w-4" strokeWidth={1.5} />
          </span>
          <div className="space-y-1">
            <h2 className="text-[18px] leading-[1.35] font-semibold tracking-[-0.015em] text-[var(--gr-ink-1)]">
              魔搭 ModelScope MCP 预设商店
            </h2>
            <p className="text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
              精选国内直连可用的云端扩展能力，点击即可加入你的个人 MCP 工具列表。
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void loadPresets()}
          className={cn(
            'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-3.5 text-[13.5px] font-medium text-[var(--gr-ink-2)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-ink-1)]',
            loading && 'cursor-not-allowed text-[var(--gr-ink-3)]',
          )}
        >
          <RefreshCw
            className={cn('h-4 w-4', loading && 'animate-spin')}
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <span>刷新目录</span>
        </button>
      </header>

      {importError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[var(--gr-r-control)] border border-[var(--gr-danger-border)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-[13.5px] leading-[1.6] text-[var(--gr-ink-1)]"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gr-danger)]"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <span>{importError}</span>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2" aria-busy="true">
          {[1, 2, 3, 4].map((index) => (
            <div
              key={index}
              className="space-y-3 rounded-[var(--gr-r-card)] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-5"
            >
              <div className="h-5 w-40 rounded bg-[var(--bg-elevated)]" />
              <div className="h-4 w-full rounded bg-[var(--bg-elevated)]" />
              <div className="h-9 w-44 rounded-[var(--gr-r-control)] bg-[var(--bg-elevated)]" />
            </div>
          ))}
        </div>
      ) : loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--gr-r-card)] border border-[var(--gr-danger-border)] bg-[var(--bg-surface)] p-5 text-[14px] text-[var(--gr-ink-1)]"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle
              className="h-4 w-4 shrink-0 text-[var(--gr-danger)]"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadPresets()}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[var(--gr-r-control)] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3.5 text-[13.5px] font-medium text-[var(--gr-ink-1)] hover:bg-[var(--gr-surface-hover)]"
          >
            重新加载
          </button>
        </div>
      ) : mcpPresets.length === 0 ? (
        <div className="rounded-[var(--gr-r-card)] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-6 text-[14.5px] text-[var(--gr-ink-2)]">
          当前目录暂未返回可导入的魔搭 MCP 预设，可点击右上角「刷新目录」重试。
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2" data-testid="mcp-preset-grid">
          {mcpPresets.map((preset) => {
            const isImporting = Boolean(importingIds[preset.id]);
            const isImported = Boolean(importedIds[preset.id]);
            return (
              <article
                key={preset.id}
                className="flex flex-col justify-between gap-4 rounded-[var(--gr-r-card)] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-5 shadow-[var(--gr-shadow-card)] transition-colors hover:border-[var(--gr-border-strong)]"
              >
                <div className="space-y-2.5">
                  {/* 要素 1：图标 + 名称 + 极简协议标识 */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] text-[var(--gr-ink-1)]"
                        aria-hidden="true"
                      >
                        <Plug className="h-4 w-4" strokeWidth={1.5} />
                      </span>
                      <h3 className="text-[16px] leading-[1.35] font-semibold text-[var(--gr-ink-1)]">
                        {preset.name}
                      </h3>
                    </div>
                    <span className="shrink-0 font-mono text-[13px] text-[var(--gr-ink-3)]">
                      {preset.protocol}
                    </span>
                  </div>

                  {/* 要素 2：一句简明中文用途说明 */}
                  <p className="text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
                    {preset.description}
                  </p>
                  {preset.setupHint && (
                    <p className="text-[13px] leading-[1.55] text-[var(--gr-ink-3)]">
                      {preset.setupHint}
                    </p>
                  )}
                </div>

                {/* 要素 3：一键导入行动按钮 */}
                <div className="flex items-center justify-between gap-3 border-t border-[var(--gr-border)] pt-3.5">
                  <span className="truncate font-mono text-[13px] text-[var(--gr-ink-3)]">
                    {preset.category}
                  </span>
                  <button
                    type="button"
                    disabled={isImporting || isImported}
                    onClick={() => void handleImport(preset)}
                    className={cn(
                      'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[var(--gr-r-control)] border px-3.5 text-[13.5px] font-medium transition-colors',
                      isImported
                        ? 'cursor-default border-[var(--gr-emerald-border)] bg-[var(--gr-emerald-soft)] text-[var(--gr-emerald)]'
                        : isImporting
                          ? 'cursor-not-allowed border-[var(--gr-border)] bg-[var(--bg-elevated)] text-[var(--gr-ink-2)]'
                          : 'cursor-pointer border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] text-[var(--gr-ink-1)] hover:border-[var(--gr-cta-bg)] hover:bg-[var(--gr-cta-bg)] hover:text-[var(--gr-cta-fg)]',
                    )}
                  >
                    {isImported ? (
                      <>
                        <Check className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                        <span>已加入我的列表</span>
                      </>
                    ) : isImporting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden="true" />
                        <span>正在导入…</span>
                      </>
                    ) : (
                      <>
                        <Plus className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                        <span>一键导入我的 MCP 列表</span>
                      </>
                    )}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* 底部克制折叠条：国产大模型兼容接口速览 */}
      {llmProviders.length > 0 && (
        <div
          className="rounded-[var(--gr-r-card)] border border-[var(--gr-border)] bg-[var(--bg-surface)] shadow-[var(--gr-shadow-card)]"
          data-testid="china-llm-providers-bar"
        >
          <button
            type="button"
            aria-expanded={llmExpanded}
            onClick={() => setLlmExpanded((prev) => !prev)}
            className="flex w-full cursor-pointer items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-[var(--gr-row-hover)]"
          >
            <div className="flex items-center gap-2.5">
              <Cpu className="h-4 w-4 text-[var(--gr-ink-2)]" strokeWidth={1.5} aria-hidden="true" />
              <span className="text-[14.5px] font-medium text-[var(--gr-ink-1)]">
                国产大模型兼容接口速览
              </span>
              <span className="text-[13px] text-[var(--gr-ink-3)] tabular-nums">
                共 {llmProviders.length} 家常用服务
              </span>
            </div>
            <ChevronDown
              className={cn(
                'h-4 w-4 text-[var(--gr-ink-2)] transition-transform duration-200',
                llmExpanded && 'rotate-180',
              )}
              strokeWidth={1.5}
              aria-hidden="true"
            />
          </button>

          {llmExpanded && (
            <ul className="divide-y divide-[var(--gr-border)] border-t border-[var(--gr-border)] px-5">
              {llmProviders.map((provider) => {
                const isCopied = copiedProviderId === provider.id;
                return (
                  <li
                    key={provider.id}
                    className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="text-[14.5px] font-semibold text-[var(--gr-ink-1)]">
                          {provider.name}
                        </span>
                        {provider.recommendedModels.length > 0 && (
                          <span className="font-mono text-[13px] text-[var(--gr-ink-2)]">
                            推荐：{provider.recommendedModels.slice(0, 2).join(' / ')}
                          </span>
                        )}
                      </div>
                      <p className="truncate font-mono text-[13px] text-[var(--gr-ink-3)]">
                        {provider.baseUrl}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleCopyBaseUrl(provider)}
                      className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3 text-[13px] font-medium text-[var(--gr-ink-2)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-ink-1)]"
                    >
                      {isCopied ? (
                        <>
                          <Check className="h-4 w-4 text-[var(--gr-emerald)]" strokeWidth={1.5} aria-hidden="true" />
                          <span className="text-[var(--gr-emerald)]">已复制地址</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                          <span>复制接口地址</span>
                        </>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
