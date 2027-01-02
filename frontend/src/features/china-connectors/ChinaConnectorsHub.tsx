import { Blocks, FileText, LayoutGrid, PlaySquare, Radio } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useState, type ComponentType } from 'react';
import { cn } from '../../lib/utils';
import { BilibiliCourseImporter } from './BilibiliCourseImporter';
import { ChinaMcpPresetGallery } from './ChinaMcpPresetGallery';
import { ChinaPushAndDevRadarPanel } from './ChinaPushAndDevRadarPanel';
import { WebClipperCard } from './WebClipperCard';
import type {
  ChinaConnectorsHubProps,
  ChinaHubSectionId,
  ChinaHubThemeMode,
} from './types';

interface HubSectionTab {
  id: ChinaHubSectionId;
  label: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number; 'aria-hidden'?: boolean }>;
}

const HUB_SECTIONS: readonly HubSectionTab[] = [
  { id: 'all', label: '全部连接', icon: LayoutGrid },
  { id: 'bilibili', label: 'B站网课导入', icon: PlaySquare },
  { id: 'clipper', label: '网页剪藏', icon: FileText },
  { id: 'push-radar', label: '推送与代码雷达', icon: Radio },
  { id: 'mcp', label: '魔搭 MCP 商店', icon: Blocks },
];

function readHostTheme(): ChinaHubThemeMode {
  if (typeof document === 'undefined') return 'dark';
  const root = document.documentElement;
  if (root.dataset.theme === 'light' || root.classList.contains('light')) {
    return 'light';
  }
  return 'dark';
}

export function ChinaConnectorsHub({
  goalId,
  theme,
  className,
}: ChinaConnectorsHubProps) {
  const prefersReducedMotion = useReducedMotion();
  const [activeSection, setActiveSection] = useState<ChinaHubSectionId>('all');
  const [hostTheme, setHostTheme] = useState<ChinaHubThemeMode>(readHostTheme);

  useEffect(() => {
    if (theme !== undefined || typeof document === 'undefined') {
      return undefined;
    }

    const syncTheme = () => setHostTheme(readHostTheme());
    syncTheme();

    if (typeof MutationObserver === 'undefined') {
      return undefined;
    }

    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });
    return () => observer.disconnect();
  }, [theme]);

  const resolvedTheme: ChinaHubThemeMode = theme ?? hostTheme;

  return (
    <section
      data-theme={resolvedTheme}
      className={cn(
        'w-full space-y-6 text-[var(--gr-ink-1)]',
        className,
      )}
      aria-label="中国原生连接与投喂中心"
    >
      <header className="flex flex-col gap-4 border-b border-[var(--gr-border)] pb-5 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0 space-y-1.5">
          <h1 className="text-[28px] leading-[1.25] font-semibold tracking-[-0.025em] text-[var(--gr-ink-1)]">
            中国原生连接与投喂中心
          </h1>
          <p className="max-w-[520px] text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
            把 B站网课、网页资料、国内推送与代码动态平滑接入你的目标工作流。
          </p>
        </div>

        <nav
          role="tablist"
          aria-label="连接中心分区切换"
          className="inline-flex h-10 w-fit max-w-full shrink-0 items-center gap-0.5 overflow-x-auto rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-1"
        >
          {HUB_SECTIONS.map((section) => {
            const Icon = section.icon;
            const active = activeSection === section.id;
            return (
              <button
                key={section.id}
                type="button"
                role="tab"
                id={`china-hub-tab-${section.id}`}
                aria-selected={active}
                aria-controls={`china-hub-panel-${section.id}`}
                onClick={() => setActiveSection(section.id)}
                className={cn(
                  'relative inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-[6px] px-2.5 text-[13.5px] font-medium whitespace-nowrap transition-colors',
                  active
                    ? 'text-[var(--gr-ink-1)]'
                    : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]',
                )}
              >
                {active && (
                  <motion.span
                    layoutId="china-hub-section-pill"
                    transition={
                      prefersReducedMotion
                        ? { duration: 0.01 }
                        : { type: 'spring', bounce: 0.16, duration: 0.34 }
                    }
                    className="absolute inset-0 rounded-[6px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] shadow-[var(--gr-shadow-control)]"
                  />
                )}
                <span className="relative z-10 inline-flex items-center gap-1.5">
                  <Icon className="h-4 w-4" strokeWidth={1.5} aria-hidden={true} />
                  <span>{section.label}</span>
                </span>
              </button>
            );
          })}
        </nav>
      </header>

      <motion.div
        key={activeSection}
        role="tabpanel"
        id={`china-hub-panel-${activeSection}`}
        aria-labelledby={`china-hub-tab-${activeSection}`}
        initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={prefersReducedMotion ? { duration: 0.01 } : { duration: 0.18 }}
        className="space-y-6"
      >
        {activeSection === 'all' && (
          <>
            <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
              <BilibiliCourseImporter />
              <WebClipperCard goalId={goalId} />
            </div>
            <ChinaPushAndDevRadarPanel goalId={goalId} />
            <ChinaMcpPresetGallery />
          </>
        )}

        {activeSection === 'bilibili' && <BilibiliCourseImporter />}

        {activeSection === 'clipper' && <WebClipperCard goalId={goalId} />}

        {activeSection === 'push-radar' && <ChinaPushAndDevRadarPanel goalId={goalId} />}

        {activeSection === 'mcp' && <ChinaMcpPresetGallery />}
      </motion.div>
    </section>
  );
}
