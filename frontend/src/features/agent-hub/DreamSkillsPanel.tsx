import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Check,
  Code2,
  Copy,
  Moon,
  Pencil,
  RefreshCw,
  Sparkles,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  deletePersonalSkill,
  listPersonalSkills,
  runDreamConsolidate,
  updatePersonalSkill,
  type DreamConsolidateResultDto,
  type PersonalSkillDto,
} from './api';

export interface DreamSkillsPanelProps {
  goalId?: string | null;
  onSkillsChanged?: () => void;
}

interface OrbitParticle {
  id: number;
  startX: number;
  startY: number;
  midX: number;
  midY: number;
  size: number;
  delay: number;
  tone: 'cyan' | 'ai' | 'text';
}

const CORE_X = 180;
const CORE_Y = 78;

const ORBIT_PARTICLES: ReadonlyArray<OrbitParticle> = [
  { id: 1, startX: 46, startY: 54, midX: 112, midY: 36, size: 3.4, delay: 0.0, tone: 'cyan' },
  { id: 2, startX: 314, startY: 102, midX: 252, midY: 118, size: 3.2, delay: 0.06, tone: 'ai' },
  { id: 3, startX: 78, startY: 122, midX: 130, midY: 110, size: 2.8, delay: 0.12, tone: 'text' },
  { id: 4, startX: 290, startY: 36, midX: 236, midY: 42, size: 3.4, delay: 0.08, tone: 'cyan' },
  { id: 5, startX: 142, startY: 18, midX: 162, midY: 42, size: 2.6, delay: 0.16, tone: 'ai' },
  { id: 6, startX: 222, startY: 140, midX: 202, midY: 114, size: 2.8, delay: 0.2, tone: 'cyan' },
  { id: 7, startX: 36, startY: 96, midX: 104, midY: 94, size: 2.4, delay: 0.24, tone: 'text' },
  { id: 8, startX: 326, startY: 66, midX: 258, midY: 72, size: 2.6, delay: 0.18, tone: 'ai' },
  { id: 9, startX: 114, startY: 26, midX: 146, midY: 48, size: 2.2, delay: 0.28, tone: 'cyan' },
  { id: 10, startX: 250, startY: 128, midX: 218, midY: 104, size: 2.4, delay: 0.3, tone: 'text' },
  { id: 11, startX: 98, startY: 134, midX: 144, midY: 108, size: 2.2, delay: 0.14, tone: 'ai' },
  { id: 12, startX: 266, startY: 24, midX: 222, midY: 50, size: 2.5, delay: 0.22, tone: 'cyan' },
];

const PARTICLE_COLORS: Record<OrbitParticle['tone'], string> = {
  cyan: 'var(--gr-cyan)',
  ai: 'var(--gr-ai)',
  text: 'var(--gr-text)',
};

function readXrayFlag(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.dataset.xray === 'true';
}

function useXrayMode(): boolean {
  const [xray, setXray] = useState<boolean>(readXrayFlag);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const sync = () => setXray(readXrayFlag());
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-xray'],
    });
    return () => observer.disconnect();
  }, []);

  return xray;
}

function isJsdomEnv(): boolean {
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand below
  }
  if (typeof document !== 'undefined') {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    try {
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      return copied;
    } catch {
      document.body.removeChild(textarea);
      return false;
    }
  }
  return false;
}

function formatUpdatedTime(raw: string): string {
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const day = String(parsed.getDate()).padStart(2, '0');
  const hour = String(parsed.getHours()).padStart(2, '0');
  const minute = String(parsed.getMinutes()).padStart(2, '0');
  return `${month}-${day} ${hour}:${minute}`;
}

function StarOrbitConvergenceStage({ reducedMotion }: { reducedMotion: boolean }) {
  return (
    <motion.div
      data-dream-stage="converging"
      initial={reducedMotion ? { opacity: 0.4 } : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
      transition={{ duration: reducedMotion ? 0.14 : 0.24, ease: [0.22, 1, 0.36, 1] }}
      className="relative overflow-hidden rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-5 py-6"
      role="status"
      aria-live="polite"
      aria-label="正在进行深度复盘与星轨凝结"
    >
      <div className="mx-auto flex max-w-[440px] flex-col items-center">
        <svg
          viewBox="0 0 360 156"
          className="h-[144px] w-full"
          aria-hidden="true"
        >
          <defs>
            <radialGradient id="gr-dream-core-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="var(--gr-cyan)" stopOpacity="0.28" />
              <stop offset="52%" stopColor="var(--gr-ai)" stopOpacity="0.12" />
              <stop offset="100%" stopColor="var(--gr-ai)" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Subtle orbital rings readable in both Obsidian dark & Alabaster light */}
          <ellipse
            cx={CORE_X}
            cy={CORE_Y}
            rx="142"
            ry="56"
            transform={`rotate(-11 ${CORE_X} ${CORE_Y})`}
            fill="none"
            stroke="var(--gr-border-strong)"
            strokeWidth="0.9"
            strokeDasharray="3 5"
          />
          <ellipse
            cx={CORE_X}
            cy={CORE_Y}
            rx="102"
            ry="40"
            transform={`rotate(12 ${CORE_X} ${CORE_Y})`}
            fill="none"
            stroke="var(--gr-border)"
            strokeWidth="0.9"
          />
          <ellipse
            cx={CORE_X}
            cy={CORE_Y}
            rx="58"
            ry="24"
            fill="none"
            stroke="var(--gr-border-strong)"
            strokeWidth="0.8"
          />

          {/* Soft core aura */}
          <motion.circle
            cx={CORE_X}
            cy={CORE_Y}
            fill="url(#gr-dream-core-glow)"
            initial={{ r: 38, opacity: 0.35 }}
            animate={
              reducedMotion
                ? { r: 44, opacity: [0.45, 0.75, 0.55] }
                : { r: [38, 54, 46], opacity: [0.28, 0.85, 0.65] }
            }
            transition={{
              duration: reducedMotion ? 0.6 : 1.9,
              ease: [0.22, 1, 0.36, 1],
            }}
          />

          {/* Converging starlight particles along orbital trajectories */}
          {ORBIT_PARTICLES.map((particle) =>
            reducedMotion ? (
              <circle
                key={particle.id}
                cx={particle.midX}
                cy={particle.midY}
                r={particle.size}
                fill={PARTICLE_COLORS[particle.tone]}
                opacity={0.75}
              />
            ) : (
              <motion.circle
                key={particle.id}
                fill={PARTICLE_COLORS[particle.tone]}
                initial={{
                  cx: particle.startX,
                  cy: particle.startY,
                  r: particle.size * 0.7,
                  opacity: 0,
                }}
                animate={{
                  cx: [particle.startX, particle.midX, CORE_X],
                  cy: [particle.startY, particle.midY, CORE_Y],
                  r: [particle.size * 0.7, particle.size * 1.15, particle.size * 0.45],
                  opacity: [0, 0.95, 0.85, 0],
                }}
                transition={{
                  duration: 1.65,
                  delay: particle.delay,
                  ease: [0.22, 1, 0.36, 1],
                }}
              />
            ),
          )}

          {/* Expanding hairline ripple when particles reach nucleus */}
          {!reducedMotion ? (
            <motion.circle
              cx={CORE_X}
              cy={CORE_Y}
              fill="none"
              stroke="var(--gr-cyan)"
              strokeWidth="1"
              initial={{ r: 8, opacity: 0 }}
              animate={{ r: [8, 52], opacity: [0, 0.6, 0] }}
              transition={{ duration: 1.15, delay: 0.78, ease: [0.22, 1, 0.36, 1] }}
            />
          ) : null}

          {/* Luminous 4-point star nucleus */}
          <motion.g
            initial={{ opacity: 0.65, scale: 0.82 }}
            animate={
              reducedMotion
                ? { opacity: 1, scale: 1 }
                : { opacity: [0.65, 1, 0.95], scale: [0.82, 1.18, 1] }
            }
            transition={{ duration: reducedMotion ? 0.2 : 1.85, ease: [0.22, 1, 0.36, 1] }}
            style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
          >
            <circle cx={CORE_X} cy={CORE_Y} r="4.5" fill="var(--gr-text)" />
            <path
              d={`M ${CORE_X} ${CORE_Y - 13} L ${CORE_X + 2.6} ${CORE_Y - 2.6} L ${CORE_X + 13} ${CORE_Y} L ${CORE_X + 2.6} ${CORE_Y + 2.6} L ${CORE_X} ${CORE_Y + 13} L ${CORE_X - 2.6} ${CORE_Y + 2.6} L ${CORE_X - 13} ${CORE_Y} L ${CORE_X - 2.6} ${CORE_Y - 2.6} Z`}
              fill="var(--gr-cyan)"
              opacity="0.88"
            />
          </motion.g>
        </svg>

        <div className="mt-1 flex flex-col items-center gap-1 text-center">
          <p className="text-[13px] font-medium text-[var(--gr-text)]">
            正在整理最近完成的记录，凝结新的个人方法...
          </p>
          <p className="text-[11.5px] text-[var(--gr-text-muted)]">
            沉淀有效节奏 · 淘汰过期习惯 · 生成明日晨报
          </p>
        </div>
      </div>
    </motion.div>
  );
}

export function DreamSkillsPanel({
  goalId = null,
  onSkillsChanged,
}: DreamSkillsPanelProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const xrayMode = useXrayMode();

  const [skills, setSkills] = useState<PersonalSkillDto[]>([]);
  const [dataSource, setDataSource] = useState<'api' | 'demo'>('api');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Dream consolidation state
  const [consolidating, setConsolidating] = useState(false);
  const [dreamResult, setDreamResult] = useState<DreamConsolidateResultDto | null>(null);

  // Per-card interaction state
  const [togglingIds, setTogglingIds] = useState<Record<string, boolean>>({});
  const [deletingIds, setDeletingIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Inline editing state
  const [editingSkillId, setEditingSkillId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editTrigger, setEditTrigger] = useState('');
  const [editStrategy, setEditStrategy] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const unmountedRef = useRef(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const loadSkills = useCallback(async (isManual = false) => {
    if (isManual) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setErrorMessage(null);
    try {
      const res = await listPersonalSkills();
      if (unmountedRef.current) return;
      setSkills(res.data.items);
      setDataSource(res.source);
      if (isManual) {
        toast.success(
          res.source === 'api' ? '已同步最新个人方法卡' : '已刷新本地演示方法卡',
        );
      }
    } catch (err) {
      if (unmountedRef.current) return;
      setErrorMessage(err instanceof Error ? err.message : '加载个人方法卡失败');
    } finally {
      if (!unmountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadSkills(false);
  }, [goalId, loadSkills]);

  const enabledCount = useMemo(
    () => skills.filter((item) => item.enabled).length,
    [skills],
  );

  const handleRunDreamConsolidate = async () => {
    if (consolidating) return;
    setConsolidating(true);
    const orbitDurationMs = prefersReducedMotion ? 20 : isJsdomEnv() ? 40 : 2000;

    try {
      const [res] = await Promise.all([
        runDreamConsolidate(),
        waitMs(orbitDurationMs),
      ]);
      if (unmountedRef.current) return;
      setDreamResult(res.data);
      setDataSource(res.source);
      if (res.data.distilledSkills.length > 0) {
        setSkills(res.data.distilledSkills);
      } else {
        const refreshed = await listPersonalSkills();
        if (!unmountedRef.current) {
          setSkills(refreshed.data.items);
        }
      }
      onSkillsChanged?.();
      toast.success(
        `深度复盘完成：整理 ${res.data.consolidatedMemories} 条记录，更新 ${res.data.distilledSkills.length} 张个人方法卡`,
      );
    } catch (err) {
      if (!unmountedRef.current) {
        toast.error(err instanceof Error ? err.message : '深度复盘暂时失败，请稍后重试');
      }
    } finally {
      if (!unmountedRef.current) {
        setConsolidating(false);
      }
    }
  };

  const handleToggleEnabled = async (skill: PersonalSkillDto) => {
    if (togglingIds[skill.skillId]) return;
    const nextEnabled = !skill.enabled;
    setTogglingIds((prev) => ({ ...prev, [skill.skillId]: true }));
    try {
      const res = await updatePersonalSkill(skill.skillId, { enabled: nextEnabled });
      if (unmountedRef.current) return;
      setDataSource(res.source);
      setSkills((prev) =>
        prev.map((item) => (item.skillId === skill.skillId ? res.data : item)),
      );
      onSkillsChanged?.();
      toast.success(
        nextEnabled ? `已启用方法卡「${res.data.title}」` : `已停用方法卡「${res.data.title}」`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '切换启用状态失败');
    } finally {
      if (!unmountedRef.current) {
        setTogglingIds((prev) => {
          const next = { ...prev };
          delete next[skill.skillId];
          return next;
        });
      }
    }
  };

  const handleStartEdit = (skill: PersonalSkillDto) => {
    setEditingSkillId(skill.skillId);
    setEditTitle(skill.title);
    setEditTrigger(skill.triggerCondition);
    setEditStrategy(skill.strategy);
    setEditError(null);
  };

  const handleCancelEdit = () => {
    setEditingSkillId(null);
    setEditError(null);
  };

  const handleSaveEdit = async (event: FormEvent<HTMLFormElement>, skillId: string) => {
    event.preventDefault();
    const trimmedTitle = editTitle.trim();
    const trimmedTrigger = editTrigger.trim();
    const trimmedStrategy = editStrategy.trim();

    if (!trimmedTitle) {
      setEditError('请填写方法卡标题');
      return;
    }
    if (!trimmedStrategy) {
      setEditError('请填写具体做法');
      return;
    }

    setSavingEdit(true);
    setEditError(null);
    try {
      const res = await updatePersonalSkill(skillId, {
        title: trimmedTitle,
        triggerCondition: trimmedTrigger || '在相似任务情境下触发',
        strategy: trimmedStrategy,
      });
      if (unmountedRef.current) return;
      setDataSource(res.source);
      setSkills((prev) =>
        prev.map((item) => (item.skillId === skillId ? res.data : item)),
      );
      setEditingSkillId(null);
      onSkillsChanged?.();
      toast.success(`已保存方法卡「${res.data.title}」`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存修改失败');
    } finally {
      if (!unmountedRef.current) {
        setSavingEdit(false);
      }
    }
  };

  const handleDeleteSkill = async (skill: PersonalSkillDto) => {
    if (deletingIds[skill.skillId]) return;
    setDeletingIds((prev) => ({ ...prev, [skill.skillId]: true }));
    try {
      const res = await deletePersonalSkill(skill.skillId);
      if (unmountedRef.current) return;
      setDataSource(res.source);
      setSkills((prev) => prev.filter((item) => item.skillId !== skill.skillId));
      if (editingSkillId === skill.skillId) {
        setEditingSkillId(null);
      }
      onSkillsChanged?.();
      toast.success(`已删除方法卡「${skill.title}」`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '删除方法卡失败');
    } finally {
      if (!unmountedRef.current) {
        setDeletingIds((prev) => {
          const next = { ...prev };
          delete next[skill.skillId];
          return next;
        });
      }
    }
  };

  const handleCopySkillMd = async (skill: PersonalSkillDto) => {
    const ok = await copyTextToClipboard(skill.markdownBody);
    if (ok) {
      setCopiedId(skill.skillId);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        if (!unmountedRef.current) {
          setCopiedId((prev) => (prev === skill.skillId ? null : prev));
        }
      }, 2200);
      toast.success('已复制为 SKILL.md，可直接给 Cursor、Claude 等其他 AI 使用');
    } else {
      toast.error('剪贴板写入失败，请手动复制');
    }
  };

  if (loading && skills.length === 0) {
    return (
      <section aria-label="个人方法卡加载中" className="space-y-6">
        <div className="h-16 animate-pulse rounded-[12px] bg-[var(--bg-surface)]" />
        <div className="space-y-3 border-t border-[var(--gr-border)] pt-6">
          <div className="h-32 animate-pulse rounded-[12px] bg-[var(--bg-surface)]" />
          <div className="h-32 animate-pulse rounded-[12px] bg-[var(--bg-surface)]" />
        </div>
      </section>
    );
  }

  if (errorMessage && skills.length === 0) {
    return (
      <section
        aria-label="个人方法卡加载失败"
        className="flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-5"
      >
        <div className="space-y-1">
          <p className="text-[13.5px] font-semibold text-[var(--gr-danger)]">
            个人方法卡暂时无法加载
          </p>
          <p className="text-[12.5px] text-[var(--gr-text-secondary)]">{errorMessage}</p>
        </div>
        <button
          type="button"
          onClick={() => void loadSkills(false)}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-transparent px-3 py-1.5 text-[12px] font-medium text-[var(--gr-text)] transition-colors hover:bg-[var(--gr-surface-hover)]"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>重试加载</span>
        </button>
      </section>
    );
  }

  return (
    <section aria-label="夜间复盘与我的个人方法卡" className="space-y-6">
      {/* Section 1: 夜间复盘与明日晨报 */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Moon className="h-4 w-4 text-[var(--gr-ai)]" aria-hidden="true" />
              <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--gr-text)]">
                夜间复盘与明日晨报
              </h2>
              <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--gr-text-muted)]">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full"
                  style={{
                    backgroundColor:
                      dataSource === 'api' ? 'var(--gr-emerald)' : 'var(--gr-text-muted)',
                  }}
                />
                <span>{dataSource === 'api' ? '实时同步' : '本地演示'}</span>
              </span>
            </div>
            <p className="text-[12.5px] leading-relaxed text-[var(--gr-text-secondary)]">
              像睡前静心复盘一样，从你最近的完成记录里总结顺手的做法，自动更新个人方法卡并生成明日晨报。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-label="刷新个人方法卡"
              disabled={refreshing || consolidating}
              onClick={() => void loadSkills(true)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-transparent px-3 py-1.5 text-[12px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing && !prefersReducedMotion ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>刷新</span>
            </button>

            <button
              type="button"
              onClick={() => void handleRunDreamConsolidate()}
              disabled={consolidating}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--gr-text)] px-3.5 py-1.5 text-[12px] font-semibold text-[var(--gr-bg)] transition-all hover:opacity-90 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{consolidating ? '正在星轨凝结...' : '立即做一次深度复盘'}</span>
            </button>
          </div>
        </div>

        {/* Star-Orbit Convergence Stage OR Morning Brief Result */}
        <AnimatePresence mode="wait" initial={false}>
          {consolidating ? (
            <StarOrbitConvergenceStage
              key="dream-converging"
              reducedMotion={prefersReducedMotion}
            />
          ) : dreamResult ? (
            <motion.div
              key="dream-result"
              initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: prefersReducedMotion ? 0.01 : 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-5"
            >
              {/* Consolidated stats line */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--gr-text)]">
                  <Sun className="h-4 w-4 text-[var(--gr-amber)]" aria-hidden="true" />
                  <span>明日晨报与最新习惯更新</span>
                </div>
                <div className="gr-v2-mono gr-nums flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[var(--gr-text-secondary)]">
                  <span>整理记忆 {dreamResult.consolidatedMemories} 条</span>
                  <span aria-hidden="true" className="text-[var(--gr-border-strong)]">
                    ·
                  </span>
                  <span>迭代旧习惯 {dreamResult.supersededMemories} 条</span>
                  <span aria-hidden="true" className="text-[var(--gr-border-strong)]">
                    ·
                  </span>
                  <span>耗时 {dreamResult.durationMs}ms</span>
                </div>
              </div>

              {/* Morning Brief */}
              <div className="mt-3.5 border-t border-[var(--gr-border)] pt-3.5">
                <p className="text-[13px] leading-[1.7] text-[var(--gr-text)]">
                  {dreamResult.morningBrief || '已完成今日记录整理，所有个人方法卡均处于最新状态。'}
                </p>
              </div>

              {/* X-Ray engine telemetry for sleep-time compute */}
              {xrayMode ? (
                <div className="gr-v2-mono gr-nums mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-dashed border-[var(--gr-border-strong)] pt-3 text-[11px] text-[var(--gr-text-muted)]">
                  <span>mode=sleep_time_compute</span>
                  <span>durationMs={dreamResult.durationMs}</span>
                  <span>
                    optimismRatio=
                    {dreamResult.optimismRatio !== null ? dreamResult.optimismRatio.toFixed(2) : 'null'}
                  </span>
                  <span>consolidatedMemories={dreamResult.consolidatedMemories}</span>
                  <span>supersededMemories={dreamResult.supersededMemories}</span>
                  <span>distilledSkills={dreamResult.distilledSkills.length}</span>
                </div>
              ) : null}
            </motion.div>
          ) : (
            <motion.div
              key="dream-idle-hint"
              initial={{ opacity: 0.9 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex flex-wrap items-center justify-between gap-2 border-l-2 border-[var(--gr-border-strong)] pl-3.5 text-[12px] text-[var(--gr-text-secondary)]"
            >
              <span>
                点击右上角「立即做一次深度复盘」，即可把最近的执行记录沉淀为新的个人方法卡，并生成一份明日行动晨报。
              </span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Section 2: 我的个人方法卡 */}
      <div className="space-y-4 border-t border-[var(--gr-border)] pt-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
              我的个人方法卡
            </h3>
            <span className="gr-v2-mono gr-nums text-[12px] text-[var(--gr-text-muted)]">
              共 {skills.length} 张 · 已启用 {enabledCount} 张
            </span>
          </div>
          <span className="text-[11.5px] text-[var(--gr-text-muted)]">
            启用的方法卡会自动用于日常排期，也可一键复制给其他 AI 工具
          </span>
        </div>

        {skills.length === 0 ? (
          <div className="rounded-[12px] border border-dashed border-[var(--gr-border-strong)] px-5 py-10 text-center">
            <p className="text-[13.5px] font-medium text-[var(--gr-text)]">
              还没有沉淀出个人方法卡
            </p>
            <p className="mt-1.5 text-[12px] text-[var(--gr-text-secondary)]">
              点击上方「立即做一次深度复盘」，我会从你的执行记录中提炼第一张可复用的方法卡。
            </p>
          </div>
        ) : (
          <div className="space-y-3" role="list" aria-label="个人方法卡列表">
            <AnimatePresence initial={false}>
              {skills.map((skill) => {
                const isEditing = editingSkillId === skill.skillId;
                const isToggling = Boolean(togglingIds[skill.skillId]);
                const isDeleting = Boolean(deletingIds[skill.skillId]);
                const isCopied = copiedId === skill.skillId;
                const confidencePct = Math.round(skill.confidence * 100);

                return (
                  <motion.article
                    key={skill.skillId}
                    role="listitem"
                    layout={!prefersReducedMotion}
                    initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, x: 18, scale: 0.97 }
                    }
                    transition={{ duration: prefersReducedMotion ? 0.01 : 0.22, ease: [0.22, 1, 0.36, 1] }}
                    className={`rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-4 transition-colors hover:border-[var(--gr-border-strong)] sm:p-5 ${
                      !skill.enabled && !isEditing ? 'opacity-70' : ''
                    }`}
                  >
                    {isEditing ? (
                      <form
                        onSubmit={(e) => void handleSaveEdit(e, skill.skillId)}
                        aria-label={`编辑方法卡：${skill.title}`}
                        className="space-y-3.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12px] font-semibold text-[var(--gr-text)]">
                            编辑个人方法卡
                          </span>
                          <button
                            type="button"
                            onClick={handleCancelEdit}
                            aria-label="取消编辑"
                            className="inline-flex cursor-pointer items-center gap-1 rounded-[6px] px-2 py-1 text-[11.5px] text-[var(--gr-text-muted)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>取消</span>
                          </button>
                        </div>

                        <div className="space-y-1">
                          <label
                            htmlFor={`skill-title-${skill.skillId}`}
                            className="block text-[11.5px] font-medium text-[var(--gr-text-secondary)]"
                          >
                            方法标题
                          </label>
                          <input
                            id={`skill-title-${skill.skillId}`}
                            type="text"
                            value={editTitle}
                            onChange={(e) => {
                              setEditTitle(e.target.value);
                              if (editError) setEditError(null);
                            }}
                            className="w-full rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px] text-[var(--gr-text)] focus:border-[var(--gr-text)] focus:outline-none"
                          />
                        </div>

                        <div className="space-y-1">
                          <label
                            htmlFor={`skill-trigger-${skill.skillId}`}
                            className="block text-[11.5px] font-medium text-[var(--gr-text-secondary)]"
                          >
                            什么时候生效
                          </label>
                          <input
                            id={`skill-trigger-${skill.skillId}`}
                            type="text"
                            value={editTrigger}
                            onChange={(e) => setEditTrigger(e.target.value)}
                            className="w-full rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-[12.5px] text-[var(--gr-text)] focus:border-[var(--gr-text)] focus:outline-none"
                          />
                        </div>

                        <div className="space-y-1">
                          <label
                            htmlFor={`skill-strategy-${skill.skillId}`}
                            className="block text-[11.5px] font-medium text-[var(--gr-text-secondary)]"
                          >
                            具体怎么做
                          </label>
                          <textarea
                            id={`skill-strategy-${skill.skillId}`}
                            rows={3}
                            value={editStrategy}
                            onChange={(e) => {
                              setEditStrategy(e.target.value);
                              if (editError) setEditError(null);
                            }}
                            className="w-full resize-none rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-[12.5px] leading-relaxed text-[var(--gr-text)] focus:border-[var(--gr-text)] focus:outline-none"
                          />
                        </div>

                        {editError ? (
                          <p className="text-[12px] font-medium text-[var(--gr-danger)]">
                            {editError}
                          </p>
                        ) : null}

                        <div className="flex items-center justify-end gap-2 border-t border-[var(--gr-border)] pt-3">
                          <button
                            type="button"
                            onClick={handleCancelEdit}
                            className="cursor-pointer rounded-[8px] border border-[var(--gr-border-strong)] bg-transparent px-3 py-1.5 text-[12px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                          >
                            取消
                          </button>
                          <button
                            type="submit"
                            disabled={savingEdit}
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--gr-text)] px-3.5 py-1.5 text-[12px] font-semibold text-[var(--gr-bg)] transition-all hover:opacity-90 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{savingEdit ? '保存中...' : '保存修改'}</span>
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div>
                        {/* Header row: Title + Meta + Enable Switch */}
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0 space-y-1">
                            <h4 className="text-[14px] font-semibold leading-snug tracking-[-0.01em] text-[var(--gr-text)]">
                              {skill.title}
                            </h4>
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] text-[var(--gr-text-muted)]">
                              <span
                                className="inline-flex items-center gap-1 font-medium"
                                style={{
                                  color: skill.enabled
                                    ? 'var(--gr-emerald)'
                                    : 'var(--gr-text-muted)',
                                }}
                              >
                                <span
                                  aria-hidden="true"
                                  className="h-1.5 w-1.5 rounded-full"
                                  style={{
                                    backgroundColor: skill.enabled
                                      ? 'var(--gr-emerald)'
                                      : 'var(--gr-text-muted)',
                                  }}
                                />
                                <span>{skill.enabled ? '已启用' : '已停用'}</span>
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="gr-v2-mono gr-nums">
                                来源 {skill.sourceLogCount} 条记录
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="gr-v2-mono gr-nums">
                                可信度 {confidencePct}%
                              </span>
                              <span aria-hidden="true" className="hidden sm:inline">
                                ·
                              </span>
                              <span className="gr-v2-mono gr-nums hidden sm:inline">
                                更新于 {formatUpdatedTime(skill.updatedAt)}
                              </span>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            <button
                              type="button"
                              role="switch"
                              aria-checked={skill.enabled}
                              aria-label={`启用方法卡：${skill.title}`}
                              disabled={isToggling}
                              onClick={() => void handleToggleEnabled(skill)}
                              className="relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                              style={{
                                backgroundColor: skill.enabled
                                  ? 'var(--gr-text)'
                                  : 'var(--bg-elevated)',
                                borderColor: skill.enabled
                                  ? 'var(--gr-text)'
                                  : 'var(--gr-border-strong)',
                              }}
                            >
                              <span
                                aria-hidden="true"
                                className="pointer-events-none block h-3.5 w-3.5 rounded-full transition-transform"
                                style={{
                                  backgroundColor: skill.enabled
                                    ? 'var(--gr-bg)'
                                    : 'var(--gr-text-muted)',
                                  transform: skill.enabled ? 'translateX(18px)' : 'translateX(2px)',
                                }}
                              />
                            </button>
                          </div>
                        </div>

                        {/* Body: Human Trigger & Strategy (flat hairline structure, zero inner boxes) */}
                        <dl className="mt-3.5 space-y-2.5 text-[12.5px] leading-relaxed">
                          <div className="grid gap-1 sm:grid-cols-[96px_1fr] sm:gap-3">
                            <dt className="text-[11.5px] font-medium text-[var(--gr-text-muted)]">
                              什么时候生效
                            </dt>
                            <dd className="text-[var(--gr-text-secondary)]">
                              {skill.triggerCondition}
                            </dd>
                          </div>
                          <div className="grid gap-1 sm:grid-cols-[96px_1fr] sm:gap-3">
                            <dt className="text-[11.5px] font-medium text-[var(--gr-text-muted)]">
                              具体怎么做
                            </dt>
                            <dd className="text-[var(--gr-text)]">{skill.strategy}</dd>
                          </div>
                        </dl>

                        {/* Footer Actions */}
                        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gr-border)] pt-3">
                          <button
                            type="button"
                            onClick={() => void handleCopySkillMd(skill)}
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-transparent px-2.5 py-1 text-[11.5px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] active:scale-[0.98]"
                          >
                            {isCopied ? (
                              <Check
                                className="h-3.5 w-3.5 text-[var(--gr-emerald)]"
                                aria-hidden="true"
                              />
                            ) : (
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span>
                              {isCopied
                                ? '已复制 SKILL.md'
                                : '一键复制为 SKILL.md 给其他 AI 用'}
                            </span>
                          </button>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleStartEdit(skill)}
                              aria-label={`编辑方法卡：${skill.title}`}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-[8px] px-2.5 py-1 text-[11.5px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>编辑</span>
                            </button>

                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => void handleDeleteSkill(skill)}
                              aria-label={`删除方法卡：${skill.title}`}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-[8px] px-2.5 py-1 text-[11.5px] font-medium text-[var(--gr-text-muted)] transition-colors hover:bg-[var(--gr-rose-soft)] hover:text-[var(--gr-rose)] disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{isDeleting ? '删除中...' : '删除'}</span>
                            </button>
                          </div>
                        </div>

                        {/* X-Ray Mode: Underlying slug, skillId, metrics & raw SKILL.md preview */}
                        {xrayMode ? (
                          <div className="mt-3.5 space-y-2.5 border-t border-dashed border-[var(--gr-border-strong)] pt-3">
                            <div className="gr-v2-mono gr-nums flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[11px] text-[var(--gr-text-muted)]">
                              <span className="inline-flex items-center gap-1 text-[var(--gr-cyan)]">
                                <Code2 className="h-3 w-3" aria-hidden="true" />
                                <span>X-RAY</span>
                              </span>
                              <span>slug={skill.slug}</span>
                              <span>skillId={skill.skillId}</span>
                              <span>confidence={skill.confidence.toFixed(2)}</span>
                              <span>sourceLogCount={skill.sourceLogCount}</span>
                            </div>
                            <pre className="gr-v2-mono max-h-44 overflow-auto whitespace-pre-wrap break-words rounded-[8px] border border-[var(--gr-border)] bg-[var(--bg-canvas)] p-3 text-[11px] leading-relaxed text-[var(--gr-text-secondary)]">
                              {skill.markdownBody}
                            </pre>
                          </div>
                        ) : null}
                      </div>
                    )}
                  </motion.article>
                );
              })}
            </AnimatePresence>
          </div>
        )}
      </div>
    </section>
  );
}
