import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
  type ReactElement,
} from 'react';
import {
  MessageSquareText,
  Minimize2,
  Network,
  Pause,
  Play,
  Presentation,
  Timer,
  X,
} from 'lucide-react';
import { ArchitectureLiveMap } from './ArchitectureLiveMap';
import {
  DEFENSE_ACTS,
  type DefenseNavigateHandler,
  type DefenseStageTab,
  type DefenseThemeMode,
} from './defenseScripts';
import {
  DefenseTeleprompterBar,
  formatDefenseClock,
} from './DefenseTeleprompterBar';
import { JudgeQaArsenal } from './JudgeQaArsenal';
import './defenseStage.css';

export interface DefenseStageOverlayProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  defaultView?: DefenseStageTab;
  defaultDocked?: boolean;
  onNavigate?: DefenseNavigateHandler;
  healthEndpoint?: string;
  theme?: DefenseThemeMode;
}

interface TeleprompterTimerState {
  actIndex: number;
  remainingSeconds: number;
  isRunning: boolean;
}

const VIEW_TABS: readonly {
  id: DefenseStageTab;
  label: string;
  icon: typeof Timer;
}[] = [
  { id: 'teleprompter', label: '3 分钟现场演示遥控', icon: Timer },
  { id: 'architecture', label: '活体系统架构图', icon: Network },
  { id: 'qa', label: '评委 Q&A 速查', icon: MessageSquareText },
];

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tagName = target.tagName.toLowerCase();
  if (tagName === 'input' || tagName === 'textarea' || tagName === 'select') {
    return true;
  }
  if (target.isContentEditable) {
    return true;
  }
  const ceAttr = target.getAttribute('contenteditable');
  if (ceAttr !== null && ceAttr.toLowerCase() !== 'false') {
    return true;
  }
  return Boolean(target.closest('[contenteditable="true"], [contenteditable=""]'));
}

function readDocumentTheme(): DefenseThemeMode {
  if (typeof document === 'undefined') {
    return 'dark';
  }
  const root = document.documentElement;
  const attr = root.getAttribute('data-theme');
  if (attr === 'light' || attr === 'dark') {
    return attr;
  }
  if (root.classList.contains('light')) {
    return 'light';
  }
  return 'dark';
}

export function DefenseStageOverlay({
  open,
  defaultOpen = false,
  onOpenChange,
  defaultView = 'teleprompter',
  defaultDocked = false,
  onNavigate,
  healthEndpoint = '/api/v1/health',
  theme,
}: DefenseStageOverlayProps): ReactElement | null {
  const isControlled = open !== undefined;
  const [internalOpen, setInternalOpen] = useState<boolean>(defaultOpen);
  const isOpen = isControlled ? open : internalOpen;

  const [activeView, setActiveView] = useState<DefenseStageTab>(defaultView);
  const [isDocked, setIsDocked] = useState<boolean>(defaultDocked);
  const [docTheme, setDocTheme] = useState<DefenseThemeMode>(() => readDocumentTheme());

  const [timerState, setTimerState] = useState<TeleprompterTimerState>(() => ({
    actIndex: 0,
    remainingSeconds: DEFENSE_ACTS[0].durationSeconds,
    isRunning: false,
  }));
  const [completedSteps, setCompletedSteps] = useState<Record<string, boolean>>({});

  const resolvedTheme: DefenseThemeMode = theme ?? docTheme;

  const openRef = useRef(isOpen);
  openRef.current = isOpen;

  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleTabKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
      const count = VIEW_TABS.length;
      let nextIndex: number | null = null;
      if (event.key === 'ArrowRight') {
        nextIndex = (currentIndex + 1) % count;
      } else if (event.key === 'ArrowLeft') {
        nextIndex = (currentIndex - 1 + count) % count;
      } else if (event.key === 'Home') {
        nextIndex = 0;
      } else if (event.key === 'End') {
        nextIndex = count - 1;
      }

      if (nextIndex === null) {
        return;
      }
      event.preventDefault();
      const nextTab = VIEW_TABS[nextIndex];
      setActiveView(nextTab.id);
      tabRefs.current[nextIndex]?.focus();
    },
    [],
  );

  const setOpenState = useCallback(
    (next: boolean) => {
      if (!isControlled) {
        setInternalOpen(next);
      }
      onOpenChangeRef.current?.(next);
    },
    [isControlled],
  );

  // Sync theme with document.documentElement when theme prop is omitted
  useEffect(() => {
    if (theme !== undefined || typeof document === 'undefined') {
      return;
    }
    setDocTheme(readDocumentTheme());
    const observer = new MutationObserver(() => {
      setDocTheme(readDocumentTheme());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class'],
    });
    return () => observer.disconnect();
  }, [theme]);

  // Global Shift+D toggle (blocked in editable controls) and Esc to close
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) {
        return;
      }

      if (event.key === 'Escape' && openRef.current) {
        event.preventDefault();
        setOpenState(false);
        return;
      }

      const isShiftD =
        event.shiftKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        event.key.toLowerCase() === 'd';

      if (!isShiftD) {
        return;
      }

      if (
        isEditableElement(event.target) ||
        isEditableElement(document.activeElement)
      ) {
        return;
      }

      event.preventDefault();
      setOpenState(!openRef.current);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [setOpenState]);

  // Unified countdown timer shared across full overlay and floating dock
  useEffect(() => {
    if (!timerState.isRunning) {
      return;
    }
    const intervalId = window.setInterval(() => {
      setTimerState((prev) => {
        if (!prev.isRunning) {
          return prev;
        }
        if (prev.remainingSeconds > 1) {
          return {
            ...prev,
            remainingSeconds: prev.remainingSeconds - 1,
          };
        }
        if (prev.actIndex < DEFENSE_ACTS.length - 1) {
          const nextIndex = prev.actIndex + 1;
          return {
            actIndex: nextIndex,
            remainingSeconds: DEFENSE_ACTS[nextIndex].durationSeconds,
            isRunning: true,
          };
        }
        return {
          ...prev,
          remainingSeconds: 0,
          isRunning: false,
        };
      });
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [timerState.isRunning]);

  const handleSelectAct = useCallback((index: number) => {
    const clamped = Math.min(Math.max(0, index), DEFENSE_ACTS.length - 1);
    setTimerState((prev) => ({
      ...prev,
      actIndex: clamped,
      remainingSeconds: DEFENSE_ACTS[clamped].durationSeconds,
    }));
  }, []);

  const handleToggleRun = useCallback(() => {
    setTimerState((prev) => {
      const atEnd =
        prev.actIndex === DEFENSE_ACTS.length - 1 && prev.remainingSeconds === 0;
      if (!prev.isRunning && atEnd) {
        return {
          actIndex: 0,
          remainingSeconds: DEFENSE_ACTS[0].durationSeconds,
          isRunning: true,
        };
      }
      return {
        ...prev,
        isRunning: !prev.isRunning,
      };
    });
  }, []);

  const handlePrevAct = useCallback(() => {
    setTimerState((prev) => {
      const nextIndex = Math.max(0, prev.actIndex - 1);
      return {
        ...prev,
        actIndex: nextIndex,
        remainingSeconds: DEFENSE_ACTS[nextIndex].durationSeconds,
      };
    });
  }, []);

  const handleNextAct = useCallback(() => {
    setTimerState((prev) => {
      const nextIndex = Math.min(DEFENSE_ACTS.length - 1, prev.actIndex + 1);
      return {
        ...prev,
        actIndex: nextIndex,
        remainingSeconds: DEFENSE_ACTS[nextIndex].durationSeconds,
      };
    });
  }, []);

  const handleResetAct = useCallback(() => {
    setTimerState((prev) => ({
      ...prev,
      remainingSeconds: DEFENSE_ACTS[prev.actIndex].durationSeconds,
      isRunning: false,
    }));
  }, []);

  const handleResetAll = useCallback(() => {
    setTimerState({
      actIndex: 0,
      remainingSeconds: DEFENSE_ACTS[0].durationSeconds,
      isRunning: false,
    });
    setCompletedSteps({});
  }, []);

  const handleToggleStep = useCallback((stepKey: string) => {
    setCompletedSteps((prev) => ({
      ...prev,
      [stepKey]: !prev[stepKey],
    }));
  }, []);

  const handleClose = useCallback(() => {
    setOpenState(false);
  }, [setOpenState]);

  const handleBackdropClick = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (event.target === event.currentTarget) {
        setOpenState(false);
      }
    },
    [setOpenState],
  );

  // 100% hidden when closed: zero DOM footprint
  if (!isOpen) {
    return null;
  }

  const currentAct = DEFENSE_ACTS[timerState.actIndex] ?? DEFENSE_ACTS[0];
  const isFinished =
    timerState.actIndex === DEFENSE_ACTS.length - 1 &&
    timerState.remainingSeconds === 0 &&
    !timerState.isRunning;
  const isUrgent = timerState.remainingSeconds > 0 && timerState.remainingSeconds <= 5;
  const miniTone = isFinished
    ? 'done'
    : isUrgent
      ? 'urgent'
      : timerState.isRunning
        ? 'running'
        : 'idle';

  if (isDocked) {
    return (
      <div
        className={`ds-root ds-dock-host ${resolvedTheme}`}
        data-theme={resolvedTheme}
      >
        <DefenseTeleprompterBar
          mode="dock"
          acts={DEFENSE_ACTS}
          activeActIndex={timerState.actIndex}
          remainingSeconds={timerState.remainingSeconds}
          isRunning={timerState.isRunning}
          completedSteps={completedSteps}
          onSelectAct={handleSelectAct}
          onToggleRun={handleToggleRun}
          onPrevAct={handlePrevAct}
          onNextAct={handleNextAct}
          onResetAct={handleResetAct}
          onResetAll={handleResetAll}
          onToggleStep={handleToggleStep}
          onNavigate={onNavigate}
          onExpandOverlay={() => setIsDocked(false)}
          onClose={handleClose}
        />
      </div>
    );
  }

  return (
    <div
      className={`ds-root ds-backdrop ${resolvedTheme}`}
      data-theme={resolvedTheme}
      data-testid="defense-stage-overlay"
      onClick={handleBackdropClick}
    >
      <div
        className="ds-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ds-stage-dialog-title"
      >
        <header className="ds-header">
          <div className="ds-brand">
            <span className="ds-brand-mark" aria-hidden="true">
              <Presentation size={16} strokeWidth={1.5} />
            </span>
            <div className="ds-brand-text">
              <h1 id="ds-stage-dialog-title" className="ds-brand-title">
                GoalRoute 毕业答辩现场演播台
              </h1>
              <span className="ds-kbd" title="全局快捷键开关">
                Shift+D
              </span>
            </div>
          </div>

          <nav
            className="ds-tabs"
            role="tablist"
            aria-label="演播台视角切换"
          >
            {VIEW_TABS.map((tab, index) => {
              const Icon = tab.icon;
              const isSelected = activeView === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(node) => {
                    tabRefs.current[index] = node;
                  }}
                  id={`ds-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-controls={`ds-panel-${tab.id}`}
                  tabIndex={isSelected ? 0 : -1}
                  className="ds-tab-btn"
                  data-active={isSelected ? 'true' : 'false'}
                  onClick={() => setActiveView(tab.id)}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                >
                  <Icon size={16} strokeWidth={1.5} aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="ds-header-actions">
            <div
              className="ds-mini-timer"
              data-tone={miniTone}
              data-testid="defense-mini-timer"
            >
              <button
                type="button"
                className="ds-mini-play-btn"
                onClick={handleToggleRun}
                aria-label={timerState.isRunning ? '暂停倒计时' : '开始倒计时'}
                title={timerState.isRunning ? '暂停倒计时' : '开始倒计时'}
              >
                {timerState.isRunning ? (
                  <Pause size={14} strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Play size={14} strokeWidth={1.75} aria-hidden="true" />
                )}
              </button>
              <span className="ds-mini-act ds-nums">
                第 {currentAct.actNumber} 幕
              </span>
              <span className="ds-mini-clock ds-nums">
                {formatDefenseClock(timerState.remainingSeconds)}
              </span>
            </div>

            <button
              type="button"
              className="ds-btn-secondary ds-header-dock-btn"
              onClick={() => setIsDocked(true)}
            >
              <Minimize2 size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>收折底栏</span>
            </button>

            <button
              type="button"
              className="ds-icon-btn"
              onClick={handleClose}
              aria-label="关闭演播台"
              title="关闭演播台 (Esc)"
            >
              <X size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        </header>

        <main className="ds-body">
          {activeView === 'teleprompter' ? (
            <div
              id="ds-panel-teleprompter"
              role="tabpanel"
              aria-labelledby="ds-tab-teleprompter"
              className="ds-scroll-pane"
            >
              <DefenseTeleprompterBar
                mode="full"
                acts={DEFENSE_ACTS}
                activeActIndex={timerState.actIndex}
                remainingSeconds={timerState.remainingSeconds}
                isRunning={timerState.isRunning}
                completedSteps={completedSteps}
                onSelectAct={handleSelectAct}
                onToggleRun={handleToggleRun}
                onPrevAct={handlePrevAct}
                onNextAct={handleNextAct}
                onResetAct={handleResetAct}
                onResetAll={handleResetAll}
                onToggleStep={handleToggleStep}
                onNavigate={onNavigate}
              />
            </div>
          ) : null}

          {activeView === 'architecture' ? (
            <div
              id="ds-panel-architecture"
              role="tabpanel"
              aria-labelledby="ds-tab-architecture"
              className="ds-arch-pane"
            >
              <ArchitectureLiveMap
                theme={resolvedTheme}
                onNavigate={onNavigate}
                healthEndpoint={healthEndpoint}
              />
            </div>
          ) : null}

          {activeView === 'qa' ? (
            <div
              id="ds-panel-qa"
              role="tabpanel"
              aria-labelledby="ds-tab-qa"
              className="ds-qa-pane"
            >
              <JudgeQaArsenal onNavigate={onNavigate} />
            </div>
          ) : null}
        </main>
      </div>
    </div>
  );
}
