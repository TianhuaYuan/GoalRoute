import type { JSX, ReactNode } from 'react';
import { cn } from '../../lib/utils';

export interface BottomDockStackProps {
  /** 5 分钟微步专注倒计时胶囊 */
  focusTimer?: ReactNode;
  /** 答辩导览控制条 */
  directorBar?: ReactNode;
  /** 当前是否有活跃的专注计时 */
  hasFocusTimer?: boolean;
  /** 当前答辩导览控制条是否开启 */
  hasDirectorBar?: boolean;
  /** 右侧 380px AI 副驾分屏是否展开（用于安全避让标记与窄屏偏移） */
  copilotOpen?: boolean;
  /** 当未放置在自动收缩的 <main> 容器内时，启用显式 380px 右侧避让 */
  explicitCopilotOffset?: boolean;
  className?: string;
}

const EMBEDDED_SLOT_OVERRIDE_CSS = `
[data-testid="bottom-dock-stack"] [data-dock-slot="focus-timer"] > aside,
[data-testid="bottom-dock-stack"] [data-dock-slot="director-bar"] > aside {
  position: static !important;
  inset: auto !important;
  left: auto !important;
  right: auto !important;
  bottom: auto !important;
  top: auto !important;
  translate: none !important;
  z-index: auto !important;
  max-width: 100% !important;
}
`;

/**
 * P0-2 统一底部悬浮控制坞：
 * - 固定层级 `z-30`，严格低于 `⌘K` 命令面板与 Radix Popover 的 `z-50`；
 * - 统一托管 `FocusTimerPill` 与 `DirectorBar`，二者共存时以纵向安全间距分层排布，零重叠；
 * - 挂载于主内容舞台 `<main>` 内，右侧 380px AI 副驾展开时自动居中于主内容区，绝不压左栏、副驾或透视角标。
 */
export function BottomDockStack({
  focusTimer,
  directorBar,
  hasFocusTimer = false,
  hasDirectorBar = false,
  copilotOpen = false,
  explicitCopilotOffset = false,
  className,
}: BottomDockStackProps): JSX.Element | null {
  const showFocus = Boolean(hasFocusTimer && focusTimer);
  const showDirector = Boolean(hasDirectorBar && directorBar);
  const activeCount = (showFocus ? 1 : 0) + (showDirector ? 1 : 0);

  if (activeCount === 0) return null;

  return (
    <div
      role="region"
      aria-label="底部悬浮控制坞"
      data-testid="bottom-dock-stack"
      data-copilot-open={copilotOpen ? 'true' : 'false'}
      data-dock-count={String(activeCount)}
      data-dock-layout={activeCount === 2 ? 'stacked-safe' : 'single'}
      className={cn(
        'pointer-events-none absolute inset-x-0 bottom-4 z-30 flex flex-col items-center justify-end gap-2.5 px-4 transition-[padding] duration-200',
        explicitCopilotOffset && copilotOpen && 'lg:pr-[396px]',
        className,
      )}
    >
      <style>{EMBEDDED_SLOT_OVERRIDE_CSS}</style>

      {showFocus && (
        <div
          data-dock-slot="focus-timer"
          className="pointer-events-auto flex w-full max-w-[min(100%,640px)] justify-center"
        >
          {focusTimer}
        </div>
      )}

      {showDirector && (
        <div
          data-dock-slot="director-bar"
          className="pointer-events-auto flex w-full max-w-[min(100%,1080px)] justify-center"
        >
          {directorBar}
        </div>
      )}
    </div>
  );
}
