import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Check,
  Copy,
  Layers,
  Mic,
  RotateCcw,
  Search,
  SearchX,
  Tag,
  X,
} from 'lucide-react';
import type { DefenseNavigateHandler, JudgeQaItem, QaCategory } from './defenseScripts';
import { JUDGE_QA_ITEMS, QA_CATEGORIES } from './qaData';

export interface JudgeQaArsenalProps {
  items?: readonly JudgeQaItem[];
  onNavigate?: DefenseNavigateHandler;
}

type CategoryFilter = '全部' | QaCategory;

const CATEGORY_DOT_VAR: Record<QaCategory, string> = {
  架构创新: 'var(--gr-ai)',
  算法与数学: 'var(--gr-cyan)',
  安全与并发: 'var(--gr-rose)',
  产品与工程: 'var(--gr-emerald)',
};

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

function formatQuestionNumber(num: number): string {
  return String(num).padStart(2, '0');
}

function matchesItem(item: JudgeQaItem, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  const haystack = [
    formatQuestionNumber(item.number),
    item.category,
    item.question,
    item.quickAnswer15s,
    item.thesisRef,
    item.targetLabel,
    ...item.keywords,
    ...item.deepDiveBullets,
    ...item.evidenceMetrics.flatMap((m) => [m.label, m.value]),
  ]
    .join(' ')
    .toLowerCase();

  return normalizedQuery
    .split(/\s+/)
    .filter(Boolean)
    .every((token) => haystack.includes(token));
}

function renderHighlightedText(text: string, query: string): ReactNode {
  const tokens = query
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0);
  if (tokens.length === 0) return text;

  const escaped = tokens
    .map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .sort((a, b) => b.length - a.length);
  const matcher = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(matcher);

  return parts.map((part, index) => {
    const isMatch = tokens.some((token) => token.toLowerCase() === part.toLowerCase());
    if (!isMatch) {
      return <Fragment key={index}>{part}</Fragment>;
    }
    return (
      <mark
        key={index}
        className="rounded-[4px] px-1 py-0.5 font-semibold"
        style={{
          backgroundColor: 'var(--gr-accent-soft)',
          color: 'var(--gr-ink-1)',
          boxShadow: 'inset 0 -1.5px 0 var(--gr-accent)',
        }}
      >
        {part}
      </mark>
    );
  });
}

function splitLeadSentence(bullet: string): { lead: string; rest: string } | null {
  const sepIndex = bullet.indexOf('：');
  if (sepIndex <= 0 || sepIndex > 28) return null;
  return {
    lead: bullet.slice(0, sepIndex + 1),
    rest: bullet.slice(sepIndex + 1),
  };
}

export function JudgeQaArsenal({
  items = JUDGE_QA_ITEMS,
  onNavigate,
}: JudgeQaArsenalProps): ReactElement {
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<CategoryFilter>('全部');
  const [selectedId, setSelectedId] = useState<string>(() => items[0]?.id ?? '');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const itemButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const normalizedQuery = query.trim().toLowerCase();

  // Search-filtered pool used to compute live per-category counts
  const searchMatchedItems = useMemo(
    () => items.filter((item) => matchesItem(item, normalizedQuery)),
    [items, normalizedQuery],
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<CategoryFilter, number> = {
      全部: searchMatchedItems.length,
      架构创新: 0,
      算法与数学: 0,
      安全与并发: 0,
      产品与工程: 0,
    };
    for (const item of searchMatchedItems) {
      counts[item.category] += 1;
    }
    return counts;
  }, [searchMatchedItems]);

  const filteredItems = useMemo(() => {
    if (selectedCategory === '全部') return searchMatchedItems;
    return searchMatchedItems.filter((item) => item.category === selectedCategory);
  }, [searchMatchedItems, selectedCategory]);

  // Keep active selection valid whenever filters change
  const activeItem = useMemo<JudgeQaItem | null>(() => {
    if (filteredItems.length === 0) return null;
    const found = filteredItems.find((item) => item.id === selectedId);
    return found ?? filteredItems[0];
  }, [filteredItems, selectedId]);

  useEffect(() => {
    if (activeItem && activeItem.id !== selectedId) {
      setSelectedId(activeItem.id);
    }
  }, [activeItem, selectedId]);

  // '/' quick-focuses search input without interfering with Shift+D or typing
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== '/' ||
        event.shiftKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      ) {
        return;
      }
      if (isEditableTarget(event.target) || isEditableTarget(document.activeElement)) {
        return;
      }
      event.preventDefault();
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleResetFilters = () => {
    setQuery('');
    setSelectedCategory('全部');
    if (items[0]) {
      setSelectedId(items[0].id);
    }
  };

  const handleCopyQuickAnswer = async (item: JudgeQaItem) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(item.quickAnswer15s);
      }
    } catch {
      // Clipboard API may be unavailable in non-HTTPS or test environments; still show confirmation
    }
    setCopiedId(item.id);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedId((current) => (current === item.id ? null : current));
    }, 2000);
  };

  const handleListKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) => {
    if (filteredItems.length === 0) return;
    let nextIndex: number | null = null;
    if (event.key === 'ArrowDown') {
      nextIndex = Math.min(filteredItems.length - 1, currentIndex + 1);
    } else if (event.key === 'ArrowUp') {
      nextIndex = Math.max(0, currentIndex - 1);
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = filteredItems.length - 1;
    }
    if (nextIndex === null || nextIndex === currentIndex) return;
    event.preventDefault();
    const targetItem = filteredItems[nextIndex];
    if (!targetItem) return;
    setSelectedId(targetItem.id);
    const targetEl = itemButtonRefs.current[targetItem.id];
    targetEl?.focus();
    targetEl?.scrollIntoView?.({ block: 'nearest' });
  };

  const filterOptions: readonly CategoryFilter[] = ['全部', ...QA_CATEGORIES];

  const focusRingClass =
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gr-accent)]';

  return (
    <section
      aria-label="评委尖锐提问反杀弹药库"
      data-testid="judge-qa-arsenal"
      className="flex min-h-0 w-full flex-col gap-3 xl:gap-3.5 lg:h-full lg:overflow-hidden"
    >
      {/* Top Bar: Search + 4 Category Filter Capsules */}
      <div
        className="flex shrink-0 flex-col gap-2 rounded-[var(--gr-r-card)] border px-3.5 py-2.5 xl:gap-2.5 xl:p-3.5"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--gr-border)',
          boxShadow: 'var(--gr-shadow-card)',
        }}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[220px] flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2"
              strokeWidth={1.5}
              style={{ color: 'var(--gr-ink-3)' }}
            />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label="搜索评委提问与技术关键词"
              placeholder="搜索问题、算法术语、15 秒口径或开题章节（按 / 聚焦）"
              className={`h-9.5 w-full rounded-[var(--gr-r-control)] border pr-20 pl-10 text-[14.5px] transition-colors outline-none placeholder:text-[var(--gr-ink-3)] focus:border-[var(--gr-accent)] xl:h-10 ${focusRingClass}`}
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--gr-border-strong)',
                color: 'var(--gr-ink-1)',
              }}
            />
            <div className="absolute top-1/2 right-2.5 flex -translate-y-1/2 items-center gap-1.5">
              {query.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="清空搜索"
                  className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-[var(--gr-r-xs)] border px-2 text-[13px] font-medium transition-colors hover:bg-[var(--gr-surface-hover)] ${focusRingClass}`}
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--gr-border-strong)',
                    color: 'var(--gr-ink-2)',
                  }}
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.5} />
                  清空
                </button>
              ) : (
                <kbd
                  aria-hidden="true"
                  className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-[var(--gr-r-xs)] border px-1.5 font-mono text-[13px]"
                  style={{
                    backgroundColor: 'var(--gr-kbd-bg)',
                    borderColor: 'var(--gr-kbd-border)',
                    color: 'var(--gr-kbd-fg)',
                    boxShadow: 'var(--gr-kbd-shadow)',
                  }}
                >
                  /
                </kbd>
              )}
            </div>
          </div>

          <div
            role="status"
            aria-live="polite"
            data-testid="qa-match-count"
            className="inline-flex h-9.5 shrink-0 items-center rounded-[var(--gr-r-control)] border px-3.5 text-[13.5px] font-medium tabular-nums xl:h-10"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--gr-border)',
              color: 'var(--gr-ink-2)',
            }}
          >
            已匹配
            <span
              className="mx-1.5 font-semibold tabular-nums"
              style={{ color: 'var(--gr-ink-1)' }}
            >
              {filteredItems.length}
            </span>
            / {items.length} 题
          </div>
        </div>

        {/* Category Filter Pills */}
        <div
          role="group"
          aria-label="问答分类筛选"
          className="flex flex-wrap items-center gap-2"
        >
          {filterOptions.map((category) => {
            const isActive = selectedCategory === category;
            const count = categoryCounts[category];
            return (
              <button
                key={category}
                type="button"
                aria-pressed={isActive}
                onClick={() => setSelectedCategory(category)}
                className={`inline-flex h-8.5 cursor-pointer items-center gap-2 rounded-[var(--gr-r-full)] border px-3 text-[13.5px] font-medium transition-colors xl:h-9 xl:px-3.5 ${focusRingClass}`}
                style={{
                  backgroundColor: isActive ? 'var(--gr-accent-soft)' : 'var(--bg-elevated)',
                  borderColor: isActive ? 'var(--gr-accent-border)' : 'var(--gr-border)',
                  color: isActive ? 'var(--gr-ink-1)' : 'var(--gr-ink-2)',
                }}
              >
                {category !== '全部' && (
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: CATEGORY_DOT_VAR[category] }}
                  />
                )}
                <span>{category}</span>
                <span
                  className="font-mono text-[13px] font-semibold tabular-nums"
                  style={{
                    color: isActive ? 'var(--gr-accent-text)' : 'var(--gr-ink-3)',
                  }}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content Area: Empty State or Editorial Two-Column Layout */}
      {filteredItems.length === 0 || !activeItem ? (
        <div
          data-testid="qa-empty-state"
          className="flex flex-1 flex-col items-center justify-center rounded-[var(--gr-r-card)] border px-6 py-14 text-center"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--gr-border)',
            boxShadow: 'var(--gr-shadow-card)',
          }}
        >
          <div
            className="flex h-12 w-12 items-center justify-center rounded-[var(--gr-r-card)] border"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--gr-border-strong)',
              color: 'var(--gr-ink-2)',
            }}
          >
            <SearchX className="h-5 w-5" strokeWidth={1.5} />
          </div>
          <h3
            className="mt-4 text-[16px] font-semibold"
            style={{ color: 'var(--gr-ink-1)' }}
          >
            未找到匹配的评委问答条目
          </h3>
          <p
            className="mt-2 max-w-[440px] text-[14.5px] leading-[1.65]"
            style={{ color: 'var(--gr-ink-2)' }}
          >
            当前筛选条件下暂无命中项，可尝试更换技术关键词（如 CP-SAT、CAS、MCP、SM-2）或一键重置全部筛选条件。
          </p>
          <button
            type="button"
            onClick={handleResetFilters}
            className={`mt-5 inline-flex h-10 cursor-pointer items-center gap-2 rounded-[var(--gr-r-control)] px-4 text-[14px] font-semibold transition-colors ${focusRingClass}`}
            style={{
              backgroundColor: 'var(--gr-cta-bg)',
              color: 'var(--gr-cta-fg)',
            }}
          >
            <RotateCcw className="h-4 w-4" strokeWidth={1.5} />
            重置筛选
          </button>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3.5 lg:grid-cols-[296px_minmax(0,1fr)] lg:gap-4 lg:overflow-hidden xl:grid-cols-[368px_minmax(0,1fr)]">
          {/* Left Column: Clean 12-Question Directory List (Framed scroll tray on <1024px) */}
          <div
            role="list"
            aria-label="高频问答清单"
            data-testid="qa-question-list"
            className="flex max-h-[224px] min-h-0 flex-col gap-2 overflow-y-auto rounded-[var(--gr-r-card)] border border-[var(--gr-border)] bg-[var(--bg-canvas)] p-2.5 lg:h-full lg:max-h-none lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0 lg:pr-1"
          >
            {filteredItems.map((item, idx) => {
              const isSelected = item.id === activeItem.id;
              const numLabel = formatQuestionNumber(item.number);
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    itemButtonRefs.current[item.id] = el;
                  }}
                  type="button"
                  role="listitem"
                  aria-current={isSelected ? 'true' : undefined}
                  data-testid={`qa-item-${item.id}`}
                  onClick={() => setSelectedId(item.id)}
                  onKeyDown={(event) => handleListKeyDown(event, idx)}
                  className={`group relative flex w-full shrink-0 cursor-pointer flex-col gap-1.5 rounded-[var(--gr-r-card)] border p-3 text-left transition-colors xl:p-3.5 ${focusRingClass}`}
                  style={{
                    backgroundColor: isSelected ? 'var(--bg-elevated)' : 'var(--bg-surface)',
                    borderColor: isSelected ? 'var(--gr-accent-border)' : 'var(--gr-border)',
                    boxShadow: isSelected
                      ? 'inset 3px 0 0 var(--gr-accent)'
                      : 'var(--gr-shadow-control)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="font-mono text-[13px] font-semibold tabular-nums"
                      style={{
                        color: isSelected ? 'var(--gr-accent-text)' : 'var(--gr-ink-3)',
                      }}
                    >
                      Q{numLabel}
                    </span>
                    <span
                      className="inline-flex items-center gap-1.5 rounded-[var(--gr-r-full)] px-2.5 py-0.5 text-[13px] font-medium"
                      style={{
                        backgroundColor: isSelected
                          ? 'var(--bg-surface)'
                          : 'var(--bg-elevated)',
                        color: 'var(--gr-ink-2)',
                      }}
                    >
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: CATEGORY_DOT_VAR[item.category] }}
                      />
                      {item.category}
                    </span>
                  </div>

                  <p
                    className="text-[14.5px] leading-[1.52] font-medium"
                    style={{ color: 'var(--gr-ink-1)' }}
                  >
                    {renderHighlightedText(item.question, query)}
                  </p>

                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {item.keywords.slice(0, 3).map((keyword) => (
                      <span
                        key={keyword}
                        className="rounded-[var(--gr-r-xs)] px-2 py-0.5 text-[13px]"
                        style={{
                          backgroundColor: isSelected
                            ? 'var(--bg-surface)'
                            : 'var(--bg-elevated)',
                          color: 'var(--gr-ink-2)',
                        }}
                      >
                        {renderHighlightedText(keyword, query)}
                      </span>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Column: Active Deep Defense Answer Card */}
          <article
            aria-label="当前选中题目的深度答辩卡"
            data-testid="qa-detail-card"
            className="flex min-h-0 flex-col gap-3 rounded-[var(--gr-r-card)] border p-4 lg:h-full lg:overflow-y-auto xl:gap-3.5 xl:p-5"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--gr-border)',
              boxShadow: 'var(--gr-shadow-card)',
            }}
          >
            {/* Card Header + Upfront Thesis Provenance Strip */}
            <header
              className="flex flex-col gap-2 border-b pb-3 xl:gap-2.5 xl:pb-3.5"
              style={{ borderColor: 'var(--gr-border)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 xl:gap-2">
                  <span
                    className="inline-flex h-7 items-center rounded-[var(--gr-r-xs)] border px-2 font-mono text-[13px] font-semibold tabular-nums xl:px-2.5"
                    style={{
                      backgroundColor: 'var(--gr-accent-soft)',
                      borderColor: 'var(--gr-accent-border)',
                      color: 'var(--gr-accent-text)',
                    }}
                  >
                    第 {formatQuestionNumber(activeItem.number)} 题
                  </span>
                  <span
                    className="inline-flex h-7 items-center gap-1.5 rounded-[var(--gr-r-xs)] px-2 text-[13px] font-medium xl:px-2.5"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      color: 'var(--gr-ink-2)',
                    }}
                  >
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: CATEGORY_DOT_VAR[activeItem.category] }}
                    />
                    {activeItem.category}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 xl:gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyQuickAnswer(activeItem)}
                    data-testid="qa-copy-button"
                    className={`inline-flex h-8.5 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-control)] border px-2.5 text-[13px] font-medium transition-colors hover:bg-[var(--gr-surface-hover)] xl:h-9 xl:px-3 xl:text-[13.5px] ${focusRingClass}`}
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--gr-border-strong)',
                      color: 'var(--gr-ink-1)',
                    }}
                  >
                    {copiedId === activeItem.id ? (
                      <>
                        <Check
                          className="h-4 w-4"
                          strokeWidth={1.5}
                          style={{ color: 'var(--gr-emerald)' }}
                        />
                        已复制 15 秒口径
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" strokeWidth={1.5} />
                        复制 15 秒口径
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    data-testid="qa-navigate-button"
                    onClick={() => onNavigate?.(activeItem.targetSpace, activeItem.targetTab)}
                    className={`inline-flex h-8.5 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-control)] px-3 text-[13px] font-semibold transition-colors xl:h-9 xl:px-3.5 xl:text-[13.5px] ${focusRingClass}`}
                    style={{
                      backgroundColor: 'var(--gr-cta-bg)',
                      color: 'var(--gr-cta-fg)',
                    }}
                  >
                    <span>实景自证 · {activeItem.targetLabel}</span>
                    <ArrowUpRight className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                  </button>
                </div>
              </div>

              <h3
                className="text-[18px] leading-[1.36] font-semibold tracking-[-0.015em] xl:text-[19px]"
                style={{ color: 'var(--gr-ink-1)' }}
              >
                {renderHighlightedText(activeItem.question, query)}
              </h3>

              {/* Compact Thesis Provenance Line Directly Below Title */}
              <div
                data-testid="qa-thesis-ref"
                className="flex flex-wrap items-center gap-2 text-[13.5px] leading-[1.45]"
              >
                <BookOpen
                  className="h-4 w-4 shrink-0"
                  strokeWidth={1.5}
                  style={{ color: 'var(--gr-accent-text)' }}
                />
                <span style={{ color: 'var(--gr-ink-2)' }}>开题与论文对应章节：</span>
                <span
                  className="font-semibold"
                  style={{ color: 'var(--gr-ink-1)' }}
                >
                  {renderHighlightedText(activeItem.thesisRef, query)}
                </span>
              </div>
            </header>

            {/* 15-Second Direct Golden Answer Callout */}
            <div
              className="rounded-r-[var(--gr-r-control)] border-l-[3px] px-4 py-2.5 xl:py-3"
              style={{
                backgroundColor: 'var(--gr-accent-soft)',
                borderLeftColor: 'var(--gr-accent)',
              }}
            >
              <div
                className="mb-1 flex items-center gap-2 text-[13.5px] font-semibold xl:mb-1.5"
                style={{ color: 'var(--gr-accent-text)' }}
              >
                <Mic className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                <span>15 秒直击要害回答（可直接口播）</span>
              </div>
              <p
                className="text-[14.5px] leading-[1.65] font-medium xl:text-[15px]"
                style={{ color: 'var(--gr-ink-1)' }}
              >
                {renderHighlightedText(activeItem.quickAnswer15s, query)}
              </p>
            </div>

            {/* Quantified Self-Proof Metrics */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 xl:gap-2.5">
              {activeItem.evidenceMetrics.map((metric) => (
                <div
                  key={metric.label}
                  className="flex flex-col gap-0.5 rounded-[var(--gr-r-control)] border px-3 py-2 xl:px-3.5 xl:py-2.5"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--gr-border)',
                  }}
                >
                  <span
                    className="text-[13px] leading-[1.4]"
                    style={{ color: 'var(--gr-ink-2)' }}
                  >
                    {metric.label}
                  </span>
                  <span
                    className="text-[15px] leading-[1.35] font-semibold tabular-nums xl:text-[15.5px]"
                    style={{ color: 'var(--gr-ink-1)' }}
                  >
                    {metric.value}
                  </span>
                </div>
              ))}
            </div>

            {/* Technical Deep Dive Bullets */}
            <div className="flex flex-col gap-2">
              <div
                className="flex items-center gap-2 text-[14.5px] font-semibold"
                style={{ color: 'var(--gr-ink-1)' }}
              >
                <Layers
                  className="h-4 w-4 shrink-0"
                  strokeWidth={1.5}
                  style={{ color: 'var(--gr-accent-text)' }}
                />
                <span>深挖技术细节</span>
              </div>

              <ol className="flex flex-col gap-2">
                {activeItem.deepDiveBullets.map((bullet, index) => {
                  const split = splitLeadSentence(bullet);
                  return (
                    <li
                      key={index}
                      className="flex items-start gap-2.5 rounded-[var(--gr-r-control)] border px-3.5 py-2.5"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--gr-border)',
                      }}
                    >
                      <span
                        className="mt-0.5 shrink-0 font-mono text-[13px] font-semibold tabular-nums"
                        style={{ color: 'var(--gr-accent-text)' }}
                      >
                        {formatQuestionNumber(index + 1)}
                      </span>
                      <p
                        className="text-[14.5px] leading-[1.65]"
                        style={{ color: 'var(--gr-ink-2)' }}
                      >
                        {split ? (
                          <>
                            <span
                              className="font-semibold"
                              style={{ color: 'var(--gr-ink-1)' }}
                            >
                              {renderHighlightedText(split.lead, query)}
                            </span>
                            {renderHighlightedText(split.rest, query)}
                          </>
                        ) : (
                          renderHighlightedText(bullet, query)
                        )}
                      </p>
                    </li>
                  );
                })}
              </ol>
            </div>

            {/* Footer: Full Keyword Tags */}
            <footer
              className="mt-auto flex flex-wrap items-center gap-2 border-t pt-3"
              style={{ borderColor: 'var(--gr-border)' }}
            >
              <Tag
                aria-hidden="true"
                className="h-4 w-4 shrink-0"
                strokeWidth={1.5}
                style={{ color: 'var(--gr-ink-3)' }}
              />
              {activeItem.keywords.map((keyword) => (
                <button
                  key={keyword}
                  type="button"
                  onClick={() => setQuery(keyword)}
                  className={`cursor-pointer rounded-[var(--gr-r-xs)] px-2.5 py-0.5 text-[13px] transition-colors hover:bg-[var(--gr-surface-hover)] ${focusRingClass}`}
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    color: 'var(--gr-ink-2)',
                  }}
                >
                  {renderHighlightedText(keyword, query)}
                </button>
              ))}
            </footer>
          </article>
        </div>
      )}
    </section>
  );
}
