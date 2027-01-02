import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ChevronRight,
  Command,
  Compass,
  Keyboard,
  Layers,
  Search,
  X,
} from 'lucide-react';
import { useImeGuard } from '../../shared/hooks/useImeGuard';
import { GR_EASE, GR_REDUCED_FADE, GR_SPRINGS } from '../../shared/motion/motionTokens';
import type { ShortcutAtlasModalProps, ShortcutItem } from './types';

export const GOALROUTE_SHORTCUTS: readonly ShortcutItem[] = [
  {
    id: 'global-command',
    keys: ['⌘', 'K'],
    label: '全局指挥',
    description: '随时搜索任务、目标或直达操作',
    category: 'command',
  },
  {
    id: 'personal-copilot',
    keys: ['⌘', 'J'],
    label: '个人副驾',
    description: '唤起随身助手，边聊边微调计划',
    category: 'command',
  },
  {
    id: 'schedule-xray',
    keys: ['⇧', 'X'],
    label: '查看排期依据透视',
    description: '展开每项任务的排期依据与依赖',
    category: 'command',
  },
  {
    id: 'defense-studio',
    keys: ['⇧', 'D'],
    label: '3 分钟毕业答辩演播台',
    description: '一键切入答辩展示与成果回放',
    category: 'command',
  },
  {
    id: 'nav-assistant',
    keys: ['G', 'H'],
    label: '个人助手',
    description: '回到对话首页，梳理今日重点',
    category: 'navigation',
  },
  {
    id: 'nav-plan',
    keys: ['G', 'P'],
    label: '计划与执行',
    description: '直达排期日程与专注执行视图',
    category: 'navigation',
  },
  {
    id: 'nav-memory',
    keys: ['G', 'M'],
    label: '记忆与技能',
    description: '浏览个人习惯偏好与复盘方法',
    category: 'navigation',
  },
  {
    id: 'nav-connect',
    keys: ['G', 'C'],
    label: '多端连接',
    description: '管理数据迁移、备份与同步',
    category: 'navigation',
  },
  {
    id: 'shortcut-atlas',
    keys: ['?'],
    label: '快捷键总览',
    description: '在任意页面随时打开或收起图谱',
    category: 'workspace',
  },
  {
    id: 'dismiss-layer',
    keys: ['Esc'],
    label: '层级关闭',
    description: '按顺序逐层收起弹窗与抽屉浮层',
    category: 'workspace',
  },
] as const;

const KEY_SEARCH_ALIASES: Record<string, string[]> = {
  '⌘': ['cmd', 'command', 'meta', 'ctrl'],
  '⇧': ['shift'],
  '?': ['?', '？', 'help', '问号', '帮助'],
  Esc: ['esc', 'escape', '退出', '关闭'],
};

const KEYCAP_STYLE: CSSProperties = {
  backgroundColor: 'var(--gr-kbd-bg)',
  borderColor: 'var(--gr-kbd-border)',
  color: 'var(--gr-kbd-fg)',
  boxShadow: 'var(--gr-kbd-shadow)',
};

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const tagName = target.tagName.toLowerCase();
  if (tagName === 'input' || tagName === 'textarea' || tagName === 'select') {
    return true;
  }
  const htmlEl = target as HTMLElement;
  if (htmlEl.isContentEditable) return true;
  const contentEditableAttr = target.getAttribute('contenteditable');
  if (contentEditableAttr !== null && contentEditableAttr.toLowerCase() !== 'false') {
    return true;
  }
  if (
    target.closest(
      'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]',
    )
  ) {
    return true;
  }
  return false;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(', ');
  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => !el.hasAttribute('hidden') && el.getAttribute('aria-hidden') !== 'true',
  );
}

function matchesShortcutQuery(item: ShortcutItem, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  const compactQuery = normalizedQuery.replace(/\s+/g, '');
  const joinedKeys = item.keys.join(' ').toLowerCase();
  const compactKeys = item.keys.join('').toLowerCase();
  const aliasTokens = item.keys
    .flatMap((key) => KEY_SEARCH_ALIASES[key] ?? [])
    .join(' ')
    .toLowerCase();

  const haystack = `${item.label} ${item.description} ${joinedKeys} ${compactKeys} ${aliasTokens}`.toLowerCase();
  return haystack.includes(normalizedQuery) || haystack.includes(compactQuery);
}

function isModifierSymbol(key: string): boolean {
  return key === '⌘' || key === '⇧' || key === '⌥' || key === '⌃';
}

function KeycapSequence({
  keys,
  sequential,
}: {
  keys: string[];
  sequential: boolean;
}) {
  const ariaLabel =
    keys.length === 1
      ? `按键 ${keys[0]}`
      : sequential
        ? `依次按 ${keys.join(' 和 ')}`
        : `组合键 ${keys.join(' ')}`;

  return (
    <span className="inline-flex shrink-0 items-center gap-1.5" aria-label={ariaLabel}>
      {keys.map((key, idx) => {
        const isSymbol = isModifierSymbol(key);
        return (
          <span key={`${key}-${idx}`} className="inline-flex items-center gap-1.5">
            {idx > 0 && sequential ? (
              <>
                <ChevronRight
                  className="h-3.5 w-3.5 shrink-0"
                  strokeWidth={1.75}
                  style={{ color: 'var(--gr-ink-3)' }}
                  aria-hidden="true"
                />
                <span className="sr-only">然后按</span>
              </>
            ) : null}
            <kbd
              className={`inline-flex h-[27px] items-center justify-center rounded-[6px] border border-b-2 leading-none select-none tabular-nums ${
                isSymbol
                  ? 'min-w-[27px] px-1.5 font-sans text-[15px] font-semibold'
                  : key.length > 1
                    ? 'min-w-[38px] px-2 font-mono text-[13px] font-semibold'
                    : 'min-w-[27px] px-1.5 font-mono text-[13.5px] font-semibold'
              }`}
              style={KEYCAP_STYLE}
            >
              {key}
            </kbd>
          </span>
        );
      })}
    </span>
  );
}

function ShortcutRow({
  item,
  onTrigger,
}: {
  item: ShortcutItem;
  onTrigger?: (shortcutId: string) => void;
}) {
  const sequential = item.category === 'navigation' && item.keys.length > 1;
  const content = (
    <>
      <span className="min-w-0 flex-1 pr-3 text-left">
        <span
          className="block text-[14.5px] font-medium leading-[1.45]"
          style={{ color: 'var(--gr-ink-1)' }}
        >
          {item.label}
        </span>
        <span
          className="mt-0.5 block text-[13px] leading-[1.55]"
          style={{ color: 'var(--gr-ink-2)' }}
        >
          {item.description}
        </span>
      </span>
      <KeycapSequence keys={item.keys} sequential={sequential} />
    </>
  );

  if (onTrigger) {
    return (
      <li>
        <button
          type="button"
          onClick={() => onTrigger(item.id)}
          className="flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-[8px] px-2 py-2.5 transition-colors hover:bg-[var(--gr-row-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gr-accent)] md:gap-3 md:px-3"
        >
          {content}
        </button>
      </li>
    );
  }

  return (
    <li className="flex items-center justify-between gap-2.5 rounded-[8px] px-2 py-2.5 transition-colors hover:bg-[var(--gr-row-hover)] md:gap-3 md:px-3">
      {content}
    </li>
  );
}

export function ShortcutAtlasModal({
  open,
  defaultOpen = false,
  onOpenChange,
  enableGlobalHotkey = true,
  onTriggerShortcut,
  className = '',
}: ShortcutAtlasModalProps) {
  const isControlled = open !== undefined;
  const [uncontrolledOpen, setUncontrolledOpen] = useState<boolean>(defaultOpen);
  const isOpen = isControlled ? open : uncontrolledOpen;

  const [query, setQuery] = useState('');
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const titleId = useId();
  const descriptionId = useId();
  const prefersReducedMotion = useReducedMotion();
  const { isImeEvent, onCompositionStart, onCompositionEnd } = useImeGuard();

  const setOpenState = useCallback(
    (nextOpen: boolean) => {
      if (!isControlled) {
        setUncontrolledOpen(nextOpen);
      }
      onOpenChange?.(nextOpen);
    },
    [isControlled, onOpenChange],
  );

  const closeModal = useCallback(() => {
    setOpenState(false);
  }, [setOpenState]);

  const handleTrigger = useCallback(
    (shortcutId: string) => {
      onTriggerShortcut?.(shortcutId);
      setOpenState(false);
    },
    [onTriggerShortcut, setOpenState],
  );

  // 全局 `?` 唤起监听、Esc 关闭与 Tab 焦点环控制
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isImeEvent(event)) return;

      if (isOpen && event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeModal();
        return;
      }

      if (isOpen && event.key === 'Tab' && dialogRef.current) {
        const focusables = getFocusableElements(dialogRef.current);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (event.shiftKey && (active === first || !dialogRef.current.contains(active))) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
        return;
      }

      if (!enableGlobalHotkey) return;
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.key === '?') {
        if (
          isEditableElement(event.target) ||
          isEditableElement(document.activeElement)
        ) {
          return;
        }
        event.preventDefault();
        setOpenState(!isOpen);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [closeModal, enableGlobalHotkey, isImeEvent, isOpen, setOpenState]);

  // 弹窗开启聚焦搜索框，关闭恢复原焦点并清空筛选词
  useEffect(() => {
    if (isOpen) {
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      const frame = window.requestAnimationFrame(() => {
        searchInputRef.current?.focus({ preventScroll: true });
      });
      return () => window.cancelAnimationFrame(frame);
    }

    setQuery('');
    const previous = previousFocusRef.current;
    previousFocusRef.current = null;
    if (previous && previous.isConnected) {
      previous.focus({ preventScroll: true });
    }
    return undefined;
  }, [isOpen]);

  const normalizedQuery = query.trim().toLowerCase();

  const filteredGroups = useMemo(() => {
    const matched = GOALROUTE_SHORTCUTS.filter((item) =>
      matchesShortcutQuery(item, normalizedQuery),
    );
    return {
      total: matched.length,
      command: matched.filter((item) => item.category === 'command'),
      navigation: matched.filter((item) => item.category === 'navigation'),
      workspace: matched.filter((item) => item.category === 'workspace'),
    };
  }, [normalizedQuery]);

  const modalTransition = prefersReducedMotion
    ? GR_REDUCED_FADE
    : GR_SPRINGS.popover;

  const backdropTransition = prefersReducedMotion
    ? GR_REDUCED_FADE
    : { duration: 0.16, ease: GR_EASE.breath };

  if (!isOpen) {
    return null;
  }

  return (
    <motion.div
      key="shortcut-atlas-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={backdropTransition}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 md:p-6"
      style={{ backgroundColor: 'var(--gr-overlay)' }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          closeModal();
        }
      }}
    >
      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 8 }}
        animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
        transition={modalTransition}
        className={`gr-glass-float flex max-h-[calc(100vh-2.5rem)] w-full max-w-[880px] flex-col overflow-hidden rounded-[16px] ${className}`}
        style={{ color: 'var(--gr-ink-1)' }}
      >
            {/* 头部：标题与即时筛选框 */}
            <div
              className="border-b px-6 pt-5 pb-4"
              style={{ borderColor: 'var(--gr-border)' }}
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <span
                    className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--gr-border)',
                      color: 'var(--gr-accent-text)',
                    }}
                    aria-hidden="true"
                  >
                    <Keyboard className="h-4 w-4" strokeWidth={1.5} />
                  </span>
                  <div>
                    <h2
                      id={titleId}
                      className="text-[20px] font-semibold leading-[1.35] tracking-[-0.02em]"
                      style={{ color: 'var(--gr-ink-1)' }}
                    >
                      快捷键图谱
                    </h2>
                    <p
                      id={descriptionId}
                      className="mt-0.5 text-[14.5px] leading-[1.65]"
                      style={{ color: 'var(--gr-ink-2)' }}
                    >
                      双手不离键盘，快速唤起助手、切换空间或透视排期依据
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={closeModal}
                  aria-label="关闭快捷键图谱"
                  className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] transition-colors hover:bg-[var(--gr-row-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gr-accent)]"
                  style={{ color: 'var(--gr-ink-2)' }}
                >
                  <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                </button>
              </div>

              {/* 搜索筛选输入 */}
              <div className="relative mt-4">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2"
                  strokeWidth={1.5}
                  style={{ color: 'var(--gr-ink-3)' }}
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onCompositionStart={onCompositionStart}
                  onCompositionEnd={onCompositionEnd}
                  aria-label="筛选快捷键"
                  placeholder="输入功能名称或键位筛选，例如：排期、副驾、G P"
                  className="h-10 w-full rounded-[8px] border pr-24 pl-10 text-[14.5px] leading-[1.5] transition-colors placeholder:text-[var(--gr-ink-3)] focus:outline-none focus-visible:border-[var(--gr-accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--gr-accent-soft)]"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--gr-border-strong)',
                    color: 'var(--gr-ink-1)',
                  }}
                />
                <div className="absolute top-1/2 right-2.5 flex -translate-y-1/2 items-center gap-2">
                  <span
                    className="text-[13px] tabular-nums"
                    style={{ color: 'var(--gr-ink-3)' }}
                  >
                    {normalizedQuery
                      ? `匹配 ${filteredGroups.total} 项`
                      : `共 ${filteredGroups.total} 项`}
                  </span>
                  {query ? (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery('');
                        searchInputRef.current?.focus();
                      }}
                      aria-label="清空筛选条件"
                      className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[6px] transition-colors hover:bg-[var(--gr-row-hover)]"
                      style={{ color: 'var(--gr-ink-2)' }}
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </div>
            </div>

            {/* 主体双栏分组列表 */}
            <div className="flex-1 overflow-y-auto px-5 py-4 md:px-6 md:py-5">
              {filteredGroups.total === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 text-center">
                  <p
                    className="text-[14.5px] leading-[1.65]"
                    style={{ color: 'var(--gr-ink-2)' }}
                  >
                    未找到与「{query.trim()}」相关的快捷键
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      searchInputRef.current?.focus();
                    }}
                    className="mt-3 inline-flex cursor-pointer items-center rounded-[8px] border px-3.5 py-1.5 text-[13.5px] font-medium transition-colors hover:bg-[var(--gr-row-hover)]"
                    style={{
                      borderColor: 'var(--gr-border-strong)',
                      color: 'var(--gr-ink-1)',
                    }}
                  >
                    查看全部快捷键
                  </button>
                </div>
              ) : (
                <div className="space-y-4 md:space-y-5">
                  {/* 上半区：双栏对称布局（720px 起即双栏，确保全部 10 项一屏完整可见） */}
                  {(filteredGroups.command.length > 0 ||
                    filteredGroups.navigation.length > 0) && (
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-4 md:gap-7">
                      {filteredGroups.command.length > 0 && (
                        <section aria-label="核心指令与视角">
                          <div className="mb-2 flex items-center justify-between px-2 md:mb-2.5 md:px-3">
                            <h3
                              className="inline-flex items-center gap-2 text-[13.5px] font-semibold"
                              style={{ color: 'var(--gr-ink-2)' }}
                            >
                              <Command
                                className="h-4 w-4"
                                strokeWidth={1.5}
                                style={{ color: 'var(--gr-accent-text)' }}
                                aria-hidden="true"
                              />
                              核心指令与视角
                            </h3>
                            <span
                              className="text-[13px] tabular-nums"
                              style={{ color: 'var(--gr-ink-3)' }}
                            >
                              {filteredGroups.command.length} 项
                            </span>
                          </div>
                          <ul className="space-y-0.5 md:space-y-1">
                            {filteredGroups.command.map((item) => (
                              <ShortcutRow
                                key={item.id}
                                item={item}
                                onTrigger={onTriggerShortcut ? handleTrigger : undefined}
                              />
                            ))}
                          </ul>
                        </section>
                      )}

                      {filteredGroups.navigation.length > 0 && (
                        <section
                          aria-label="四大空间直达"
                          className={
                            filteredGroups.command.length > 0
                              ? 'sm:border-l sm:border-[var(--gr-border)] sm:pl-4 md:pl-7'
                              : ''
                          }
                        >
                          <div className="mb-2 flex items-center justify-between px-2 md:mb-2.5 md:px-3">
                            <h3
                              className="inline-flex items-center gap-2 text-[13.5px] font-semibold"
                              style={{ color: 'var(--gr-ink-2)' }}
                            >
                              <Compass
                                className="h-4 w-4"
                                strokeWidth={1.5}
                                style={{ color: 'var(--gr-ai)' }}
                                aria-hidden="true"
                              />
                              四大空间直达
                            </h3>
                            <span
                              className="text-[13px] tabular-nums"
                              style={{ color: 'var(--gr-ink-3)' }}
                            >
                              {filteredGroups.navigation.length} 项
                            </span>
                          </div>
                          <ul className="space-y-0.5 md:space-y-1">
                            {filteredGroups.navigation.map((item) => (
                              <ShortcutRow
                                key={item.id}
                                item={item}
                                onTrigger={onTriggerShortcut ? handleTrigger : undefined}
                              />
                            ))}
                          </ul>
                        </section>
                      )}
                    </div>
                  )}

                  {/* 下半区：工作台帮助与浮层层级控制（对称双栏） */}
                  {filteredGroups.workspace.length > 0 && (
                    <section
                      aria-label="图谱与层级控制"
                      className={
                        filteredGroups.command.length > 0 ||
                        filteredGroups.navigation.length > 0
                          ? 'border-t pt-4 md:pt-5'
                          : ''
                      }
                      style={{ borderColor: 'var(--gr-border)' }}
                    >
                      <div className="mb-2 flex items-center justify-between px-2 md:mb-2.5 md:px-3">
                        <h3
                          className="inline-flex items-center gap-2 text-[13.5px] font-semibold"
                          style={{ color: 'var(--gr-ink-2)' }}
                        >
                          <Layers
                            className="h-4 w-4"
                            strokeWidth={1.5}
                            style={{ color: 'var(--gr-emerald)' }}
                            aria-hidden="true"
                          />
                          图谱与层级控制
                        </h3>
                        <span
                          className="text-[13px] tabular-nums"
                          style={{ color: 'var(--gr-ink-3)' }}
                        >
                          {filteredGroups.workspace.length} 项
                        </span>
                      </div>
                      <ul className="grid grid-cols-1 gap-y-0.5 sm:grid-cols-2 sm:gap-x-4 md:gap-x-7 md:gap-y-1">
                        {filteredGroups.workspace.map((item) => (
                          <ShortcutRow
                            key={item.id}
                            item={item}
                            onTrigger={onTriggerShortcut ? handleTrigger : undefined}
                          />
                        ))}
                      </ul>
                    </section>
                  )}
                </div>
              )}
            </div>

            {/* 底部说明条 */}
            <div
              className="flex flex-wrap items-center justify-between gap-3 border-t px-6 py-3.5 text-[13px]"
              style={{
                borderColor: 'var(--gr-border)',
                backgroundColor: 'var(--bg-elevated)',
                color: 'var(--gr-ink-2)',
              }}
            >
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <span className="inline-flex items-center gap-1.5">
                  <kbd
                    className="inline-flex h-[23px] min-w-[23px] items-center justify-center rounded-[5px] border border-b-2 px-1 font-mono text-[13px] font-semibold leading-none"
                    style={KEYCAP_STYLE}
                  >
                    G
                  </kbd>
                  <ChevronRight
                    className="h-3.5 w-3.5"
                    strokeWidth={1.75}
                    style={{ color: 'var(--gr-ink-3)' }}
                    aria-hidden="true"
                  />
                  <kbd
                    className="inline-flex h-[23px] min-w-[23px] items-center justify-center rounded-[5px] border border-b-2 px-1 font-mono text-[13px] font-semibold leading-none"
                    style={KEYCAP_STYLE}
                  >
                    P
                  </kbd>
                  <span>表示依次按下两个键</span>
                </span>
                <span aria-hidden="true" style={{ color: 'var(--gr-ink-3)' }}>
                  ·
                </span>
                <span style={{ color: 'var(--gr-ink-2)' }}>
                  输入框打字期间自动屏蔽单键唤起
                </span>
              </div>

              <span className="inline-flex items-center gap-1.5">
                <span>按</span>
                <kbd
                  className="inline-flex h-[23px] min-w-[34px] items-center justify-center rounded-[5px] border border-b-2 px-1.5 font-mono text-[13px] font-semibold leading-none"
                  style={KEYCAP_STYLE}
                >
                  Esc
                </kbd>
                <span>关闭</span>
              </span>
            </div>
      </motion.div>
    </motion.div>
  );
}
