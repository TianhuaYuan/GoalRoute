import {
  Check,
  Copy,
  Cpu,
  KeyRound,
  RefreshCw,
  Smartphone,
  Terminal,
  Workflow,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import { copyTextSafely, fetchAutomationBlueprints, formatFriendlyError } from './api';
import type {
  AutomationBlueprintKey,
  AutomationBlueprintsCardProps,
  AutomationBlueprintsResult,
} from './types';

const TAB_ICONS: Record<AutomationBlueprintKey, typeof Terminal> = {
  openclaw: Terminal,
  cherry_studio: Cpu,
  n8n: Workflow,
  ios_shortcut: Smartphone,
};

export function AutomationBlueprintsCard({ className }: AutomationBlueprintsCardProps) {
  const tabGroupId = useId();
  const copyTimerRef = useRef<number | null>(null);

  const [data, setData] = useState<AutomationBlueprintsResult | null>(null);
  const [activeKey, setActiveKey] = useState<AutomationBlueprintKey>('openclaw');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<AutomationBlueprintKey | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);

  const loadBlueprints = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchAutomationBlueprints();
      setData(result);
    } catch (err) {
      setError(formatFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBlueprints();
  }, [loadBlueprints]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const items = data?.items ?? [];
  const activeItem = items.find((item) => item.key === activeKey) ?? items[0] ?? null;

  const handleCopyBlueprint = async () => {
    if (!activeItem || !activeItem.code) {
      setCopyError('当前蓝图内容为空，无法复制');
      return;
    }
    setCopyError(null);
    const ok = await copyTextSafely(activeItem.code);
    if (ok) {
      setCopiedKey(activeItem.key);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedKey(null), 2000);
    } else {
      setCopyError('复制未能写入剪贴板，请手动选中代码复制');
    }
  };

  const isCopied = activeItem !== null && copiedKey === activeItem.key;

  return (
    <section
      aria-label="自动化与客户端接入蓝图"
      data-testid="automation-blueprints-card"
      className={cn(
        'flex h-full min-w-0 flex-col rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-6 shadow-[var(--gr-shadow-card)]',
        className,
      )}
    >
      {/* 头部标题 */}
      <div className="flex items-start justify-between gap-3 border-b border-[var(--gr-border)] pb-4">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2">
            <Workflow
              className="h-4 w-4 shrink-0 text-[var(--gr-ai)]"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <h2 className="text-[19px] font-semibold leading-[26px] tracking-[-0.015em] text-[var(--gr-ink-1)]">
              一键自动化与客户端蓝图
            </h2>
          </div>
          <p className="text-[14px] leading-[1.6] text-[var(--gr-ink-2)]">
            自动拼入当前服务地址，直接复制即可接入桌面客户端、工作流与手机端快捷指令。
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadBlueprints()}
          disabled={loading}
          aria-label="重新加载自动化蓝图"
          className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-2.5 text-[13px] font-medium text-[var(--gr-ink-1)] transition-colors hover:bg-[var(--gr-surface-hover)]"
        >
          <RefreshCw
            className={cn('h-4 w-4 shrink-0', loading && 'animate-spin')}
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <span>刷新</span>
        </button>
      </div>

      {/* 4 标签切换 */}
      <div
        className="mt-4 grid grid-cols-2 gap-1.5 rounded-[8px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-1"
        role="tablist"
        aria-label="自动化蓝图类型切换"
      >
        {(
          [
            { key: 'openclaw', label: 'OpenClaw Skill' },
            { key: 'cherry_studio', label: 'Cherry Studio MCP' },
            { key: 'n8n', label: 'n8n 自动化' },
            { key: 'ios_shortcut', label: 'iOS 快捷指令' },
          ] as const
        ).map((tab) => {
          const active = activeKey === tab.key;
          const Icon = TAB_ICONS[tab.key];
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setActiveKey(tab.key);
                setCopyError(null);
              }}
              className={cn(
                'relative inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[6px] px-2.5 py-2 text-[13px] font-medium transition-colors',
                active ? 'text-[var(--gr-ink-1)]' : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]',
              )}
            >
              {active && (
                <motion.span
                  layoutId={`${tabGroupId}-blueprint-tab`}
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className="absolute inset-0 rounded-[6px] bg-[var(--bg-surface)] shadow-[var(--gr-shadow-control)]"
                />
              )}
              <Icon className="relative z-10 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              <span className="relative z-10 truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* 内容区 */}
      <div className="mt-4 flex min-h-0 flex-1 flex-col">
        {loading && !data ? (
          <div className="flex flex-1 min-h-[260px] items-center justify-center rounded-[8px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] text-[14px] text-[var(--gr-ink-2)]">
            正在拉取最新自动化蓝图配置…
          </div>
        ) : error && !activeItem ? (
          <div
            role="alert"
            className="flex flex-1 min-h-[220px] flex-col items-center justify-center gap-3 rounded-[8px] border border-[var(--gr-rose-border)] bg-[var(--gr-rose-soft)] p-5 text-center text-[14px] text-[var(--gr-ink-1)]"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void loadBlueprints()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-3 text-[13px] font-medium text-[var(--gr-ink-1)]"
            >
              重新加载
            </button>
          </div>
        ) : activeItem ? (
          <div className="flex min-h-0 flex-1 flex-col space-y-3.5">
            {/* 配置说明与步骤 */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-[15px] font-semibold text-[var(--gr-ink-1)]">
                  {activeItem.shortTitle}
                </h3>
                {data?.origin && (
                  <span className="truncate font-mono text-[13px] text-[var(--gr-ink-3)]">
                    服务地址：{data.origin}
                  </span>
                )}
              </div>
              <p className="text-[13.5px] leading-[1.6] text-[var(--gr-ink-2)]">
                {activeItem.description}
              </p>

              {activeItem.steps.length > 0 && (
                <ol className="space-y-1 pt-0.5 text-[13px] leading-[1.6] text-[var(--gr-ink-2)]">
                  {activeItem.steps.map((step, index) => (
                    <li key={step} className="flex items-baseline gap-2">
                      <span className="shrink-0 tabular-nums font-semibold text-[var(--gr-accent-text)]">
                        {index + 1}.
                      </span>
                      <span className="min-w-0 break-words">{step}</span>
                    </li>
                  ))}
                </ol>
              )}
            </div>

            {/* 等宽蓝图代码框与一键复制 */}
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[8px] border border-[var(--gr-border)] bg-[var(--bg-elevated)]">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--gr-border)] px-3.5 py-2">
                <span className="truncate font-mono text-[13px] text-[var(--gr-ink-2)]">
                  {activeItem.filenameHint}
                </span>
                <button
                  type="button"
                  data-testid="copy-blueprint-btn"
                  onClick={() => void handleCopyBlueprint()}
                  className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-[6px] bg-[var(--bg-surface)] px-3 text-[13px] font-medium text-[var(--gr-ink-1)] shadow-[var(--gr-shadow-control)] transition-colors hover:bg-[var(--gr-surface-hover)]"
                >
                  {isCopied ? (
                    <Check
                      className="h-4 w-4 shrink-0 text-[var(--gr-emerald)]"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                  ) : (
                    <Copy className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                  )}
                  <span>{isCopied ? '已复制' : '一键复制'}</span>
                </button>
              </div>

              <pre
                data-testid="blueprint-code-block"
                className="min-h-[300px] max-h-[420px] flex-1 overflow-auto px-4 py-3.5 font-mono text-[13px] leading-[1.65] whitespace-pre-wrap break-words text-[var(--gr-ink-1)]"
              >
                {activeItem.code || '当前蓝图暂无内容，请确认后端服务已返回该项配置。'}
              </pre>
            </div>

            {copyError && (
              <p role="alert" className="text-[13px] text-[var(--gr-rose)]">
                {copyError}
              </p>
            )}

            {/* 底部轻量令牌管理提示（均衡双列 Bento 底边节奏） */}
            <div className="mt-auto flex items-start gap-2 border-t border-[var(--gr-border)] pt-3.5 text-[13px] leading-[20px] text-[var(--gr-ink-2)]">
              <KeyRound
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gr-ink-3)]"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>
                个人访问令牌仅在创建时展示一次，复制蓝图后请在设置中生成专属令牌并替换配置占位值。
              </span>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
