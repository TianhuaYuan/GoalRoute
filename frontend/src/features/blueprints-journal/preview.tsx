import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity,
  CheckCircle2,
  Compass,
  LayoutGrid,
  Moon,
  PanelTopOpen,
  Sun,
} from 'lucide-react';
import '../../index.css';
import {
  BlueprintMarketModal,
  DailyCheckinWidget,
  GOALROUTE_DATA_MUTATED_EVENT,
  type DailyCheckinRecord,
  type InstallBlueprintResult,
} from './index';

type PreviewTheme = 'dark' | 'light';
type MarketDisplayMode = 'inline' | 'modal';

interface CapturedMutation {
  id: string;
  time: string;
  summary: string;
}

function resolveInitialTheme(): PreviewTheme {
  if (typeof window === 'undefined') return 'dark';
  return new URLSearchParams(window.location.search).get('theme') === 'light' ? 'light' : 'dark';
}

function resolveInitialMarketMode(): MarketDisplayMode {
  if (typeof window === 'undefined') return 'inline';
  return new URLSearchParams(window.location.search).get('mode') === 'modal' ? 'modal' : 'inline';
}

function resolveInitialModalOpen(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('mode') === 'modal' || params.get('open') === 'true';
}

function formatNowTime(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function describeMutationDetail(detail: unknown): string {
  if (!detail || typeof detail !== 'object') {
    return '收到数据变更联动事件';
  }
  const rec = detail as Record<string, unknown>;
  if (rec.type === 'blueprint-installed') {
    const slug = typeof rec.slug === 'string' ? rec.slug : '未知蓝图';
    const goalId = typeof rec.goalId === 'string' ? rec.goalId : '';
    return `蓝图已克隆（${slug} · 计划编号 ${goalId}）`;
  }
  if (rec.type === 'daily-checkin-created') {
    const mood = typeof rec.mood === 'string' ? rec.mood : '状态';
    const energy = typeof rec.energyLevel === 'number' ? `${rec.energyLevel}/5 格` : '';
    return `状态打卡已同步（${mood} · ${energy}）`;
  }
  return '数据联动事件已触发';
}

function BlueprintsJournalPreviewHost() {
  const [hostTheme, setHostTheme] = useState<PreviewTheme>(resolveInitialTheme);
  const [marketMode, setMarketMode] = useState<MarketDisplayMode>(resolveInitialMarketMode);
  const [modalOpen, setModalOpen] = useState<boolean>(resolveInitialModalOpen);
  const [lastInstalled, setLastInstalled] = useState<InstallBlueprintResult | null>(null);
  const [lastCheckin, setLastCheckin] = useState<DailyCheckinRecord | null>(null);
  const [mutationLog, setMutationLog] = useState<CapturedMutation[]>([]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = hostTheme;
    root.classList.toggle('dark', hostTheme === 'dark');
    root.classList.toggle('light', hostTheme === 'light');
  }, [hostTheme]);

  useEffect(() => {
    const handleDataMutated = (event: Event) => {
      const customEvent = event as CustomEvent<unknown>;
      setMutationLog((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          time: formatNowTime(),
          summary: describeMutationDetail(customEvent.detail),
        },
        ...prev.slice(0, 4),
      ]);
    };

    window.addEventListener(GOALROUTE_DATA_MUTATED_EVENT, handleDataMutated);
    return () => {
      window.removeEventListener(GOALROUTE_DATA_MUTATED_EVENT, handleDataMutated);
    };
  }, []);

  const handleInstalled = (_goalId: string, result: InstallBlueprintResult) => {
    setLastInstalled(result);
  };

  const handleCheckinSaved = (record: DailyCheckinRecord) => {
    setLastCheckin(record);
  };

  const switchToModal = () => {
    setMarketMode('modal');
    setModalOpen(true);
  };

  const switchToInline = () => {
    setMarketMode('inline');
    setModalOpen(false);
  };

  const toggleBtnStyle = (active: boolean) => ({
    backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
    borderColor: active ? 'var(--gr-border-strong)' : 'transparent',
    color: active ? 'var(--gr-ink-1)' : 'var(--gr-ink-2)',
  });

  return (
    <div
      className="min-h-screen w-full px-4 py-6 transition-colors duration-200 sm:px-6 lg:px-8"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        color: 'var(--gr-ink-1)',
      }}
    >
      <div className="mx-auto flex w-full max-w-[1380px] flex-col gap-6">
        {/* Top Minimal Preview Control Strip */}
        <header
          aria-label="预览宿主控制栏"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--gr-r-card)] border px-4 py-3"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--gr-border)',
            boxShadow: 'var(--gr-shadow-card)',
          }}
        >
          <div className="flex items-center gap-2.5">
            <Compass
              size={18}
              strokeWidth={1.5}
              style={{ color: 'var(--gr-accent-text)' }}
              aria-hidden={true}
            />
            <span
              className="text-[14.5px] font-semibold tracking-tight"
              style={{ color: 'var(--gr-ink-1)' }}
            >
              蓝图市场与晨晚状态打卡 · 独立预览
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Theme Switcher */}
            <div
              role="group"
              aria-label="界面主题切换"
              className="inline-flex items-center gap-1 rounded-[var(--gr-r-control)] border p-1"
              style={{
                backgroundColor: 'var(--bg-sidebar)',
                borderColor: 'var(--gr-border)',
              }}
            >
              <button
                type="button"
                aria-pressed={hostTheme === 'dark'}
                onClick={() => setHostTheme('dark')}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] border px-3 py-1.5 text-[13px] font-medium transition-colors"
                style={toggleBtnStyle(hostTheme === 'dark')}
              >
                <Moon size={15} strokeWidth={1.5} aria-hidden={true} />
                <span>暗夜 Midnight Atelier</span>
              </button>
              <button
                type="button"
                aria-pressed={hostTheme === 'light'}
                onClick={() => setHostTheme('light')}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] border px-3 py-1.5 text-[13px] font-medium transition-colors"
                style={toggleBtnStyle(hostTheme === 'light')}
              >
                <Sun size={15} strokeWidth={1.5} aria-hidden={true} />
                <span>暖瓷 Editorial Warm Ivory</span>
              </button>
            </div>

            {/* Market Display Mode Switcher */}
            <div
              role="group"
              aria-label="蓝图市场展示形态"
              className="inline-flex items-center gap-1 rounded-[var(--gr-r-control)] border p-1"
              style={{
                backgroundColor: 'var(--bg-sidebar)',
                borderColor: 'var(--gr-border)',
              }}
            >
              <button
                type="button"
                aria-pressed={marketMode === 'inline' && !modalOpen}
                onClick={switchToInline}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] border px-3 py-1.5 text-[13px] font-medium transition-colors"
                style={toggleBtnStyle(marketMode === 'inline' && !modalOpen)}
              >
                <LayoutGrid size={15} strokeWidth={1.5} aria-hidden={true} />
                <span>内联画廊预览</span>
              </button>
              <button
                type="button"
                aria-pressed={modalOpen}
                onClick={switchToModal}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] border px-3 py-1.5 text-[13px] font-medium transition-colors"
                style={toggleBtnStyle(modalOpen)}
              >
                <PanelTopOpen size={15} strokeWidth={1.5} aria-hidden={true} />
                <span>打开蓝图抽屉弹窗</span>
              </button>
            </div>
          </div>
        </header>

        {/* Live Callback & Event Verification Strip */}
        <section
          aria-label="事件联动与回调状态栏"
          className="grid grid-cols-1 gap-3 rounded-[var(--gr-r-card)] border px-4 py-3 md:grid-cols-3"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--gr-border)',
          }}
        >
          <div className="flex flex-col gap-1">
            <span className="text-[13px] font-medium" style={{ color: 'var(--gr-ink-3)' }}>
              最近克隆回调（onInstalled）
            </span>
            <div
              className="flex items-center gap-1.5 text-[13.5px] tabular-nums"
              style={{ color: 'var(--gr-ink-1)' }}
              data-testid="preview-last-installed"
            >
              <CheckCircle2
                size={15}
                strokeWidth={1.5}
                style={{
                  color: lastInstalled ? 'var(--gr-emerald)' : 'var(--gr-ink-3)',
                  flexShrink: 0,
                }}
                aria-hidden={true}
              />
              <span>
                {lastInstalled
                  ? `${lastInstalled.title} · ${lastInstalled.goalId}（约 ${lastInstalled.estimatedWeeks} 周）`
                  : '尚未触发克隆，可在蓝图详情底部点击主按钮验证'}
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[13px] font-medium" style={{ color: 'var(--gr-ink-3)' }}>
              最近状态打卡回调（onCheckinSaved）
            </span>
            <div
              className="flex items-center gap-1.5 text-[13.5px] tabular-nums"
              style={{ color: 'var(--gr-ink-1)' }}
              data-testid="preview-last-checkin"
            >
              <CheckCircle2
                size={15}
                strokeWidth={1.5}
                style={{
                  color: lastCheckin ? 'var(--gr-emerald)' : 'var(--gr-ink-3)',
                  flexShrink: 0,
                }}
                aria-hidden={true}
              />
              <span>
                {lastCheckin
                  ? `已记录 · 精力 ${lastCheckin.energyLevel}/5 格${lastCheckin.note ? ` · ${lastCheckin.note}` : ''}`
                  : '尚未提交新打卡，可在下方卡片体验 15 秒记录'}
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[13px] font-medium" style={{ color: 'var(--gr-ink-3)' }}>
              实时捕获的联动事件（goalroute:data-mutated）
            </span>
            <div
              className="flex items-center gap-1.5 text-[13.5px] tabular-nums"
              style={{ color: 'var(--gr-ink-1)' }}
              data-testid="preview-mutation-feed"
            >
              <Activity
                size={15}
                strokeWidth={1.5}
                style={{
                  color: mutationLog.length > 0 ? 'var(--gr-accent-text)' : 'var(--gr-ink-3)',
                  flexShrink: 0,
                }}
                aria-hidden={true}
              />
              <span>
                {mutationLog.length > 0
                  ? `${mutationLog[0].time} · ${mutationLog[0].summary}（累计 ${mutationLog.length} 条）`
                  : '等待蓝图克隆或状态打卡派发联动通知'}
              </span>
            </div>
          </div>
        </section>

        {/* Section 1: DailyCheckinWidget Full + Compact 400px Sidebar Side-by-Side */}
        <section
          aria-label="晨晚状态打卡双形态对比"
          className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_400px]"
        >
          <div className="flex min-w-0 flex-col gap-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="m-0 text-[18px] font-semibold" style={{ color: 'var(--gr-ink-1)' }}>
                晨晚状态打卡 · 完整画布形态
              </h2>
              <span className="text-[13px]" style={{ color: 'var(--gr-ink-3)' }}>
                自适应宽栏 · 展示情绪与效率横向胶囊条图
              </span>
            </div>
            <DailyCheckinWidget
              defaultPeriod="morning"
              onCheckinSaved={handleCheckinSaved}
              theme={hostTheme}
            />
          </div>

          <aside className="flex w-full max-w-[400px] min-w-0 flex-col gap-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="m-0 text-[18px] font-semibold" style={{ color: 'var(--gr-ink-1)' }}>
                紧凑侧栏形态（400px）
              </h2>
              <span className="text-[13px] tabular-nums" style={{ color: 'var(--gr-ink-3)' }}>
                模拟空间侧栏嵌入
              </span>
            </div>
            <DailyCheckinWidget
              compact
              defaultPeriod="evening"
              onCheckinSaved={handleCheckinSaved}
              theme={hostTheme}
            />
          </aside>
        </section>

        {/* Section 2: BlueprintMarketModal Inline Gallery or Trigger Card */}
        <section aria-label="精选蓝图市场画廊区域" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <h2 className="m-0 text-[20px] font-semibold" style={{ color: 'var(--gr-ink-1)' }}>
                精选蓝图市场 · {marketMode === 'inline' ? '内联双栏画廊' : '模态抽屉弹窗'}
              </h2>
              <p className="m-0 text-[14.5px] leading-[1.65]" style={{ color: 'var(--gr-ink-2)' }}>
                覆盖 10 套实战阶段路线，可实时调节每周投入重算完成周数，并按需同步防遗忘闪卡
              </p>
            </div>

            <button
              type="button"
              onClick={switchToModal}
              className="inline-flex cursor-pointer items-center gap-2 rounded-[var(--gr-r-control)] px-4 py-2 text-[14px] font-semibold transition-colors"
              style={{
                backgroundColor: 'var(--gr-cta-bg)',
                color: 'var(--gr-cta-fg)',
                boxShadow: 'var(--gr-shadow-control)',
              }}
            >
              <PanelTopOpen size={16} strokeWidth={1.6} aria-hidden={true} />
              <span>以抽屉弹窗打开蓝图市场</span>
            </button>
          </div>

          {marketMode === 'inline' ? (
            <BlueprintMarketModal open inline onInstalled={handleInstalled} />
          ) : (
            <div
              className="flex flex-wrap items-center justify-between gap-4 rounded-[var(--gr-r-card)] border px-5 py-6"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--gr-border)',
              }}
            >
              <p className="m-0 text-[14.5px] leading-[1.65]" style={{ color: 'var(--gr-ink-2)' }}>
                当前为弹窗预览模式。点击右上角或右侧按钮可随时唤起蓝图市场抽屉，按 Esc 或点击遮罩即可关闭。
              </p>
              <button
                type="button"
                onClick={switchToInline}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--gr-r-control)] border px-3.5 py-2 text-[13.5px] font-medium"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--gr-border-strong)',
                  color: 'var(--gr-ink-1)',
                }}
              >
                <LayoutGrid size={15} strokeWidth={1.5} aria-hidden={true} />
                <span>切回内联画廊</span>
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Modal Instance */}
      <BlueprintMarketModal
        open={modalOpen}
        onOpenChange={(nextOpen) => setModalOpen(nextOpen)}
        onClose={() => setModalOpen(false)}
        onInstalled={handleInstalled}
      />
    </div>
  );
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <BlueprintsJournalPreviewHost />
    </StrictMode>,
  );
}
