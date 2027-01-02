import {
  ArrowRight,
  Award,
  BookOpen,
  Bot,
  Brain,
  Briefcase,
  Check,
  ChevronDown,
  ChevronUp,
  CircleCheck,
  FileText,
  Footprints,
  GraduationCap,
  Languages,
  Search,
  Server,
  Sigma,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
} from 'react';
import { calculateEstimatedWeeks, fetchBlueprints, installBlueprint } from './api';
import {
  BLUEPRINT_CATALOG,
  BLUEPRINT_CATEGORIES,
  filterBlueprintCatalog,
  getBlueprintTaskCount,
} from './blueprintsData';
import './blueprintsMarket.css';
import type {
  BlueprintCategory,
  BlueprintIconKey,
  BlueprintMarketModalProps,
  BlueprintTemplate,
  InstallBlueprintResult,
} from './types';

interface IconProps {
  size?: number;
  strokeWidth?: number;
  'aria-hidden'?: boolean;
}

const BLUEPRINT_ICON_MAP: Record<BlueprintIconKey, ComponentType<IconProps>> = {
  'graduation-cap': GraduationCap,
  sigma: Sigma,
  'book-open': BookOpen,
  briefcase: Briefcase,
  bot: Bot,
  server: Server,
  languages: Languages,
  award: Award,
  brain: Brain,
  footprints: Footprints,
};

function formatHoursFromMinutes(minutes: number): string {
  const hours = minutes / 60;
  return Number.isInteger(hours) ? `${hours} 小时` : `${hours.toFixed(1)} 小时`;
}

function getPaceTone(paceLabel: string): 'calm' | 'balanced' | 'focused' | 'sprint' {
  if (paceLabel === '从容稳进') return 'calm';
  if (paceLabel === '高效聚焦') return 'focused';
  if (paceLabel === '高强冲刺') return 'sprint';
  return 'balanced';
}

export function BlueprintMarketModal({
  open,
  onClose,
  onOpenChange,
  onInstalled,
  initialCategory = 'all',
  initialSlug,
  inline = false,
  className,
}: BlueprintMarketModalProps) {
  const titleId = useId();
  const sliderId = useId();
  const searchInputId = useId();

  const shellRef = useRef<HTMLDivElement>(null);
  const detailScrollRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [catalog, setCatalog] = useState<readonly BlueprintTemplate[]>(BLUEPRINT_CATALOG);
  const [activeCategory, setActiveCategory] = useState<BlueprintCategory>(initialCategory);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSlug, setSelectedSlug] = useState<string>(
    initialSlug ?? BLUEPRINT_CATALOG[0]?.slug ?? '',
  );
  const [weeklyMinutesBySlug, setWeeklyMinutesBySlug] = useState<Record<string, number>>({});
  const [importFlashcards, setImportFlashcards] = useState(true);
  const [samplesExpanded, setSamplesExpanded] = useState(false);

  const [installing, setInstalling] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);
  const [installedMap, setInstalledMap] = useState<Record<string, InstallBlueprintResult>>({});

  const requestClose = useCallback(() => {
    onClose?.();
    onOpenChange?.(false);
  }, [onClose, onOpenChange]);

  useEffect(() => {
    setActiveCategory(initialCategory);
  }, [initialCategory]);

  useEffect(() => {
    if (initialSlug) {
      setSelectedSlug(initialSlug);
    }
  }, [initialSlug]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    fetchBlueprints()
      .then((result) => {
        if (!cancelled && result.items.length > 0) {
          setCatalog(result.items);
        }
      })
      .catch(() => {
        // 保持内置精选蓝图目录，不打断浏览体验
      });

    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open || inline) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const frameId = window.requestAnimationFrame(() => {
      shellRef.current?.focus();
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        requestClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frameId);
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
      previousFocusRef.current?.focus();
    };
  }, [open, inline, requestClose]);

  const categoryCounts = useMemo(() => {
    const counts: Record<BlueprintCategory, number> = {
      all: catalog.length,
      academic: 0,
      career: 0,
      certification: 0,
      vitality: 0,
    };
    for (const item of catalog) {
      counts[item.category] += 1;
    }
    return counts;
  }, [catalog]);

  const filteredBlueprints = useMemo(
    () => filterBlueprintCatalog(catalog, activeCategory, searchQuery),
    [catalog, activeCategory, searchQuery],
  );

  const selectedBlueprint = useMemo(() => {
    if (filteredBlueprints.length === 0) return null;
    return (
      filteredBlueprints.find((item) => item.slug === selectedSlug) ??
      filteredBlueprints[0] ??
      null
    );
  }, [filteredBlueprints, selectedSlug]);

  useEffect(() => {
    if (selectedBlueprint && selectedBlueprint.slug !== selectedSlug) {
      setSelectedSlug(selectedBlueprint.slug);
    }
  }, [selectedBlueprint, selectedSlug]);

  useEffect(() => {
    if (detailScrollRef.current) {
      detailScrollRef.current.scrollTop = 0;
    }
  }, [selectedBlueprint?.slug]);

  const currentWeeklyMinutes = useMemo(() => {
    if (!selectedBlueprint) return 300;
    const custom = weeklyMinutesBySlug[selectedBlueprint.slug];
    return custom ?? selectedBlueprint.defaultWeeklyMinutes;
  }, [selectedBlueprint, weeklyMinutesBySlug]);

  const currentEstimate = useMemo(() => {
    if (!selectedBlueprint) {
      return calculateEstimatedWeeks(1800, 300);
    }
    return calculateEstimatedWeeks(selectedBlueprint.totalEstimatedMinutes, currentWeeklyMinutes);
  }, [selectedBlueprint, currentWeeklyMinutes]);

  const sliderMin = selectedBlueprint?.minWeeklyMinutes ?? 120;
  const sliderMax = selectedBlueprint?.maxWeeklyMinutes ?? 1200;
  const sliderPct = Math.max(
    0,
    Math.min(100, ((currentWeeklyMinutes - sliderMin) / Math.max(1, sliderMax - sliderMin)) * 100),
  );
  const sliderTicks = useMemo(() => {
    const span = Math.max(30, sliderMax - sliderMin);
    const snap30 = (value: number) => Math.round(value / 30) * 30;
    const mid1 = Math.max(sliderMin, Math.min(sliderMax, snap30(sliderMin + span / 3)));
    const mid2 = Math.max(sliderMin, Math.min(sliderMax, snap30(sliderMin + (span * 2) / 3)));
    return [sliderMin, mid1, mid2, sliderMax];
  }, [sliderMin, sliderMax]);

  const selectedTaskCount = selectedBlueprint ? getBlueprintTaskCount(selectedBlueprint) : 0;
  const installedResult = selectedBlueprint ? installedMap[selectedBlueprint.slug] : undefined;

  const handleSelectBlueprint = (slug: string) => {
    setSelectedSlug(slug);
    setInstallError(null);
    setSamplesExpanded(false);
  };

  const handleWeeklyMinutesChange = (nextMinutes: number) => {
    if (!selectedBlueprint) return;
    setWeeklyMinutesBySlug((prev) => ({
      ...prev,
      [selectedBlueprint.slug]: nextMinutes,
    }));
    setInstallError(null);
  };

  const handleInstall = async () => {
    if (!selectedBlueprint || installing) return;
    setInstalling(true);
    setInstallError(null);

    try {
      const result = await installBlueprint(selectedBlueprint.slug, {
        weeklyMinutes: currentWeeklyMinutes,
        importFlashcards,
      });
      setInstalledMap((prev) => ({
        ...prev,
        [selectedBlueprint.slug]: result,
      }));
      onInstalled?.(result.goalId, result);
    } catch (error) {
      setInstallError(
        error instanceof Error && error.message ? error.message : '克隆计划失败，请稍后重试。',
      );
    } finally {
      setInstalling(false);
    }
  };

  if (!open) return null;

  const ActiveIcon = selectedBlueprint
    ? BLUEPRINT_ICON_MAP[selectedBlueprint.iconKey]
    : GraduationCap;

  const content = (
    <div
      ref={shellRef}
      tabIndex={inline ? undefined : -1}
      role={inline ? 'region' : 'dialog'}
      aria-modal={inline ? undefined : true}
      aria-labelledby={titleId}
      className={[
        'bm-shell',
        inline ? 'bm-shell--inline' : 'bm-shell--modal',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {/* Top Header */}
      <header className="bm-header">
        <div className="bm-header-copy">
          <h2 id={titleId} className="bm-title">
            精选计划蓝图
          </h2>
          <p className="bm-subtitle">
            挑一套经过实践验证的阶段路线，按你的真实周投入一键开始
          </p>
        </div>

        <div className="bm-header-actions">
          <span className="bm-total-pill">共 {catalog.length} 套实战路线</span>
          {!inline && (
            <button
              type="button"
              className="bm-close-btn"
              onClick={requestClose}
              aria-label="关闭蓝图市场"
            >
              <X size={18} strokeWidth={1.5} aria-hidden={true} />
            </button>
          )}
        </div>
      </header>

      {/* Category Pills & Search */}
      <div className="bm-toolbar">
        <div className="bm-categories" role="group" aria-label="蓝图分类筛选">
          {BLUEPRINT_CATEGORIES.map((category) => {
            const isActive = activeCategory === category.key;
            return (
              <button
                key={category.key}
                type="button"
                aria-pressed={isActive}
                className={`bm-cat-pill${isActive ? ' bm-cat-pill--active' : ''}`}
                onClick={() => {
                  setActiveCategory(category.key);
                  setInstallError(null);
                }}
              >
                <span>{category.label}</span>
                <span className="bm-cat-count">{categoryCounts[category.key]}</span>
              </button>
            );
          })}
        </div>

        <div className="bm-search-wrap">
          <Search size={16} strokeWidth={1.5} className="bm-search-icon" aria-hidden={true} />
          <label htmlFor={searchInputId} className="sr-only">
            搜索蓝图路线
          </label>
          <input
            id={searchInputId}
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="搜索蓝图、阶段或关键词…"
            className="bm-search-input"
            aria-label="搜索蓝图路线"
          />
          {searchQuery && (
            <button
              type="button"
              className="bm-search-clear"
              onClick={() => setSearchQuery('')}
              aria-label="清空搜索关键词"
            >
              <X size={15} strokeWidth={1.5} aria-hidden={true} />
            </button>
          )}
        </div>
      </div>

      {/* Dual-Column Body */}
      <div className="bm-body">
        {/* Left List */}
        <aside className="bm-list-pane" aria-label="蓝图路线列表">
          <div className="bm-list-meta" aria-live="polite">
            <span>
              {searchQuery.trim()
                ? `匹配 ${filteredBlueprints.length} 套蓝图`
                : `当前展示 ${filteredBlueprints.length} 套蓝图`}
            </span>
            <span>按阶段与周投入测算</span>
          </div>

          <div className="bm-list-scroll">
            {filteredBlueprints.length === 0 ? (
              <div className="bm-empty">
                <p className="bm-empty-title">
                  没有找到与「{searchQuery.trim()}」匹配的路线
                </p>
                <p className="bm-empty-desc">
                  试试切换分类，或用更简短的关键词搜索，例如“论文”“秋招”“雅思”。
                </p>
                <button
                  type="button"
                  className="bm-ghost-btn"
                  onClick={() => {
                    setActiveCategory('all');
                    setSearchQuery('');
                  }}
                >
                  查看全部蓝图
                </button>
              </div>
            ) : (
              filteredBlueprints.map((item) => {
                const ItemIcon = BLUEPRINT_ICON_MAP[item.iconKey];
                const isSelected = selectedBlueprint?.slug === item.slug;
                const itemWeekly = weeklyMinutesBySlug[item.slug] ?? item.defaultWeeklyMinutes;
                const itemEstimate = calculateEstimatedWeeks(item.totalEstimatedMinutes, itemWeekly);
                const taskCount = getBlueprintTaskCount(item);

                return (
                  <button
                    key={item.slug}
                    type="button"
                    aria-pressed={isSelected}
                    className={`bm-card${isSelected ? ' bm-card--active' : ''}`}
                    onClick={() => handleSelectBlueprint(item.slug)}
                  >
                    <div className="bm-card-top">
                      <span className="bm-icon-gem" data-tone={item.tone} aria-hidden={true}>
                        <ItemIcon size={17} strokeWidth={1.5} aria-hidden={true} />
                      </span>

                      <div className="bm-card-title-group">
                        <div className="bm-card-title-row">
                          <span className="bm-card-title">{item.title}</span>
                          <span className="bm-card-weeks">约 {itemEstimate.weeks} 周</span>
                        </div>
                        <p className="bm-card-subtitle">{item.subtitle}</p>
                      </div>
                    </div>

                    <div className="bm-card-stats">
                      <span>{item.stages.length} 阶段</span>
                      <span className="bm-dot" aria-hidden="true">
                        ·
                      </span>
                      <span>{taskCount} 项任务</span>
                      <span className="bm-dot" aria-hidden="true">
                        ·
                      </span>
                      <span>{item.flashcardDeckCount} 张闪卡</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Detail Stage */}
        <section className="bm-detail-pane" aria-label="蓝图路线详情">
          {selectedBlueprint ? (
            <>
              <div ref={detailScrollRef} className="bm-detail-scroll">
                {/* Blueprint Hero */}
                <div className="bm-hero">
                  <div className="bm-hero-badges">
                    <span className="bm-category-tag">{selectedBlueprint.categoryLabel}</span>
                    <span className="bm-audience-text">
                      适合：{selectedBlueprint.audience}
                    </span>
                  </div>

                  <div className="bm-hero-head">
                    <span
                      className="bm-icon-gem"
                      data-tone={selectedBlueprint.tone}
                      aria-hidden={true}
                    >
                      <ActiveIcon size={18} strokeWidth={1.5} aria-hidden={true} />
                    </span>
                    <h3 className="bm-hero-title">{selectedBlueprint.title}</h3>
                  </div>

                  <p className="bm-hero-summary">{selectedBlueprint.summary}</p>

                  <div className="bm-hero-metrics">
                    <div className="bm-metric-item">
                      <span className="bm-metric-label">总计投入估算</span>
                      <span className="bm-metric-value">
                        {formatHoursFromMinutes(selectedBlueprint.totalEstimatedMinutes)}（
                        {selectedBlueprint.totalEstimatedMinutes} 分钟）
                      </span>
                    </div>
                    <div className="bm-metric-item">
                      <span className="bm-metric-label">路线拆解规模</span>
                      <span className="bm-metric-value">
                        {selectedBlueprint.stages.length} 阶段 · {selectedTaskCount} 项任务
                      </span>
                    </div>
                    <div className="bm-metric-item">
                      <span className="bm-metric-label">核心完成交付</span>
                      <span className="bm-metric-value">{selectedBlueprint.outcome}</span>
                    </div>
                  </div>
                </div>

                {/* Pace Slider & Flashcard Sync Controls */}
                <div className="bm-controls">
                  <div className="bm-slider-block">
                    <div className="bm-slider-header">
                      <label htmlFor={sliderId} className="bm-slider-label">
                        <span>我每周可投入</span>
                        <span className="bm-slider-value">{currentWeeklyMinutes} 分钟</span>
                        <span className="bm-slider-hours">
                          （约 {(currentWeeklyMinutes / 60).toFixed(1)} 小时/周）
                        </span>
                      </label>

                      {currentWeeklyMinutes !== selectedBlueprint.defaultWeeklyMinutes && (
                        <button
                          type="button"
                          className="bm-reset-link"
                          onClick={() =>
                            handleWeeklyMinutesChange(selectedBlueprint.defaultWeeklyMinutes)
                          }
                        >
                          恢复推荐 {selectedBlueprint.defaultWeeklyMinutes} 分钟
                        </button>
                      )}
                    </div>

                    <input
                      id={sliderId}
                      type="range"
                      min={sliderMin}
                      max={sliderMax}
                      step={30}
                      value={currentWeeklyMinutes}
                      onChange={(event) => handleWeeklyMinutesChange(Number(event.target.value))}
                      className="bm-range"
                      style={{ '--bm-slider-pct': `${sliderPct}%` } as CSSProperties}
                      aria-label="我每周可投入分钟数"
                      aria-valuetext={`每周 ${currentWeeklyMinutes} 分钟，预计约 ${currentEstimate.weeks} 周完成`}
                    />

                    <div className="bm-slider-ticks" aria-hidden="true">
                      {sliderTicks.map((tick, index) => (
                        <span key={`${tick}-${index}`}>{tick} 分钟</span>
                      ))}
                    </div>

                    <div className="bm-pace-bar" aria-live="polite">
                      <div className="bm-pace-primary">
                        <span>
                          预计约{' '}
                          <strong className="bm-pace-weeks">{currentEstimate.weeks} 周</strong>
                          完成
                        </span>
                        <span className="bm-dot" aria-hidden="true">
                          ·
                        </span>
                        <span>日均 {currentEstimate.dailyAvgMinutes} 分钟</span>
                      </div>
                      <span
                        className="bm-pace-badge"
                        data-pace={getPaceTone(currentEstimate.paceLabel)}
                      >
                        <span className="bm-pace-dot" aria-hidden={true} />
                        <span>节奏评估：{currentEstimate.paceLabel}</span>
                      </span>
                    </div>
                  </div>

                  {/* Flashcard Sync Switch */}
                  <div
                    className="bm-flashcard-block"
                    data-enabled={importFlashcards ? 'true' : 'false'}
                  >
                    <div className="bm-switch-row">
                      <div className="bm-switch-copy">
                        <div className="bm-switch-title-line">
                          <span className="bm-switch-title">
                            同步导入配套防遗忘闪卡（含 {selectedBlueprint.flashcardDeckCount}{' '}
                            张核心卡）
                          </span>
                          {selectedBlueprint.flashcardSamples.length > 0 && (
                            <button
                              type="button"
                              className="bm-samples-toggle"
                              aria-expanded={samplesExpanded}
                              onClick={() => setSamplesExpanded((prev) => !prev)}
                            >
                              <span>
                                {samplesExpanded
                                  ? '收起示例闪卡'
                                  : `预览示例闪卡（${selectedBlueprint.flashcardSamples.length} 张）`}
                              </span>
                              {samplesExpanded ? (
                                <ChevronUp size={15} strokeWidth={1.5} aria-hidden={true} />
                              ) : (
                                <ChevronDown size={15} strokeWidth={1.5} aria-hidden={true} />
                              )}
                            </button>
                          )}
                        </div>
                        <span className="bm-switch-desc">
                          {importFlashcards
                            ? '克隆后自动按间隔重复排入复习队列，强化关键概念与高频避坑点'
                            : '当前已关闭，仅克隆分阶段任务路线；随时可重新开启同步'}
                        </span>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={importFlashcards}
                        aria-label="同步导入配套防遗忘闪卡"
                        className="bm-switch"
                        onClick={() => setImportFlashcards((prev) => !prev)}
                      >
                        <span className="bm-switch-thumb" aria-hidden={true} />
                      </button>
                    </div>

                    {samplesExpanded && selectedBlueprint.flashcardSamples.length > 0 && (
                      <div className="bm-samples-list">
                        {selectedBlueprint.flashcardSamples.map((sample) => (
                          <div key={sample.id} className="bm-sample-row">
                            <div className="bm-sample-head">
                              <span className="bm-sample-tag">{sample.tag}</span>
                            </div>
                            <p className="bm-sample-prompt">{sample.prompt}</p>
                            <p className="bm-sample-answer">{sample.answer}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Staged Roadmap Timeline */}
                <div className="bm-roadmap">
                  <div className="bm-roadmap-header">
                    <h4 className="bm-section-title">分阶段执行路线</h4>
                    <span className="bm-roadmap-meta">
                      共 {selectedBlueprint.stages.length} 阶段 · {selectedTaskCount} 项具体产出
                    </span>
                  </div>

                  <ol className="bm-stage-list">
                    {selectedBlueprint.stages.map((stage) => {
                      const stageMinutes = stage.tasks.reduce(
                        (sum, task) => sum + task.estimatedMinutes,
                        0,
                      );
                      return (
                        <li key={stage.id} className="bm-stage">
                          <div className="bm-stage-rail" aria-hidden={true}>
                            <span className="bm-stage-index">
                              {String(stage.order).padStart(2, '0')}
                            </span>
                          </div>

                          <div className="bm-stage-content">
                            <div className="bm-stage-head">
                              <h5 className="bm-stage-title">
                                第 {stage.order} 阶段 · {stage.title}
                              </h5>
                              <span className="bm-stage-duration">
                                {formatHoursFromMinutes(stageMinutes)}（{stageMinutes} 分钟）
                              </span>
                            </div>

                            <p className="bm-stage-summary">{stage.summary}</p>

                            <ul className="bm-task-list">
                              {stage.tasks.map((task) => (
                                <li key={task.id} className="bm-task-row">
                                  <div className="bm-task-top">
                                    <span className="bm-task-title">{task.title}</span>
                                    <span className="bm-task-minutes">
                                      {task.estimatedMinutes} 分钟
                                    </span>
                                  </div>
                                  <div className="bm-task-deliverable">
                                    <FileText
                                      size={14}
                                      strokeWidth={1.5}
                                      className="bm-task-deliverable-icon"
                                      aria-hidden={true}
                                    />
                                    <span>交付物：{task.deliverable}</span>
                                  </div>
                                </li>
                              ))}
                            </ul>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              </div>

              {/* Sticky Bottom Action Footer */}
              <footer className="bm-footer">
                <div
                  className={[
                    'bm-footer-status',
                    installError
                      ? 'bm-footer-status--error'
                      : installedResult
                        ? 'bm-footer-status--success'
                        : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  aria-live="polite"
                >
                  {installError ? (
                    <span>{installError}</span>
                  ) : installedResult ? (
                    <>
                      <CircleCheck
                        size={17}
                        strokeWidth={1.5}
                        className="bm-status-icon-success"
                        aria-hidden={true}
                      />
                      <span>
                        已克隆进「我的计划」· 预计 {installedResult.estimatedWeeks} 周完成
                        {installedResult.importedFlashcardCount > 0
                          ? ` · 已同步 ${installedResult.importedFlashcardCount} 张闪卡`
                          : ''}
                      </span>
                    </>
                  ) : (
                    <span>
                      将创建 {selectedBlueprint.stages.length} 阶段 · {selectedTaskCount} 项任务 ·{' '}
                      {importFlashcards
                        ? `同步 ${selectedBlueprint.flashcardDeckCount} 张闪卡`
                        : '暂不导入闪卡'}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  className="bm-cta-btn"
                  disabled={installing}
                  onClick={handleInstall}
                >
                  {installing ? (
                    <>
                      <span className="bm-spinner" aria-hidden={true} />
                      <span>正在克隆路线…</span>
                    </>
                  ) : installedResult ? (
                    <>
                      <Check size={17} strokeWidth={1.75} aria-hidden={true} />
                      <span>已克隆 · 再次克隆一份</span>
                    </>
                  ) : (
                    <>
                      <span>一键克隆进我的计划</span>
                      <ArrowRight
                        size={17}
                        strokeWidth={1.75}
                        className="bm-cta-arrow"
                        aria-hidden={true}
                      />
                    </>
                  )}
                </button>
              </footer>
            </>
          ) : (
            <div className="bm-empty">
              <p className="bm-empty-title">请先从左侧选择一套蓝图路线</p>
              <p className="bm-empty-desc">
                选中后可查看分阶段任务拆解、调节每周投入时长并一键克隆。
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );

  if (inline) {
    return content;
  }

  return (
    <div
      className="bm-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          requestClose();
        }
      }}
    >
      {content}
    </div>
  );
}

export default BlueprintMarketModal;
