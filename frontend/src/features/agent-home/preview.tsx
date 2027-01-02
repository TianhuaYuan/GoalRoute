import { LayoutPanelLeft, Monitor, Moon, Sparkles, Sun, Users } from 'lucide-react';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import { CouncilTheaterPanel } from '../council-theater';
import { AgentHomeCanvas } from './AgentHomeCanvas';
import type { AgentMissionResponseDto } from './types';

type PreviewTheme = 'dark' | 'light';
type PreviewViewport = 'full' | 'copilot';
type PreviewView = 'home' | 'mission' | 'council';

const SAMPLE_PREVIEW_MISSION: AgentMissionResponseDto = {
  missionId: 'mis_preview_rebalance',
  intent: 'replan',
  headline: '已结合 3 张个人方法卡与 1.28 倍真实节奏完成本周排期重平衡',
  summary:
    '围绕答辩排练新增负荷，助手锁定了全部已完成进度，将 2 项次要整理顺延至下周一，为本周核心联调与演练腾出 3.5 小时干净专注块；变更单已备好，等你确认后统一生效。',
  durationMs: 64,
  recalledMemories: [
    { memoryId: 'mem_p1', content: '上午 09:30–11:30 处理核心研发与架构任务的完成率高达 91%' },
    { memoryId: 'mem_p2', content: '临近截止前保留每日 1.5 小时缓冲，返工率明显下降' },
  ],
  appliedSkills: [
    { skillId: 'sk_p1', title: '1.28 倍真实耗时纠偏' },
    { skillId: 'sk_p2', title: '已完成进度强锁定' },
    { skillId: 'sk_p3', title: '周主干优先排布' },
  ],
  steps: [
    {
      key: 'context',
      label: '读取 3 个活跃目标与本周真实负荷',
      status: 'done',
      durationMs: 11,
      detail: '本周已排 14.5 小时 / 预算 18.5 小时，周四存在小高峰',
    },
    {
      key: 'memory',
      label: '加载个人执行习惯与 3 张已启用方法卡',
      status: 'done',
      durationMs: 8,
      detail: '估时已按 1.28 倍真实节奏自动留出缓冲',
    },
    {
      key: 'solve',
      label: '测算平衡排期方案并逐条自检硬约束',
      status: 'done',
      durationMs: 36,
      detail: '峰值负荷由 96% 降至 76%，核心截止日全部稳守',
    },
    {
      key: 'stage',
      label: '起草待审变更单，等待你逐项确认',
      status: 'done',
      durationMs: 9,
      detail: '已安全暂存，确认前不会改动你的现有计划',
    },
  ],
  proposalId: 'prop_preview_rebalance_01',
  microSteps: [],
  suggestedActions: [
    {
      type: 'review_proposal',
      label: '审阅并确认变更',
      payload: { proposalId: 'prop_preview_rebalance_01', goalId: 'goal_flagship_delivery' },
    },
    { type: 'start_5min', label: '立刻专注 5 分钟', payload: { plannedMinutes: 5 } },
    { type: 'open_sandbox', label: '进入时间沙盘', payload: { goalId: 'goal_flagship_delivery' } },
  ],
  notifiedWechat: false,
};

function readInitialParams(): {
  theme: PreviewTheme;
  viewport: PreviewViewport;
  view: PreviewView;
} {
  if (typeof window === 'undefined') {
    return { theme: 'dark', viewport: 'full', view: 'home' };
  }
  const params = new URLSearchParams(window.location.search);
  const theme: PreviewTheme = params.get('theme') === 'light' ? 'light' : 'dark';
  const viewport: PreviewViewport = params.get('viewport') === 'copilot' ? 'copilot' : 'full';
  const rawView = params.get('view');
  const view: PreviewView =
    rawView === 'council' ? 'council' : rawView === 'mission' ? 'mission' : 'home';
  return { theme, viewport, view };
}

function AgentHomePreviewHost() {
  const initial = readInitialParams();
  const [theme, setTheme] = useState<PreviewTheme>(initial.theme);
  const [viewport, setViewport] = useState<PreviewViewport>(initial.viewport);
  const [view, setView] = useState<PreviewView>(initial.view);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.classList.toggle('dark', theme === 'dark');
    root.classList.toggle('light', theme === 'light');
    document.body.style.backgroundColor = theme === 'dark' ? '#0B0D12' : '#FAF8F5';
    document.body.style.color = theme === 'dark' ? '#F4F6FA' : '#181716';
  }, [theme]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.set('theme', theme);
    url.searchParams.set('viewport', viewport);
    url.searchParams.set('view', view);
    window.history.replaceState({}, '', url.toString());
  }, [theme, viewport, view]);

  const showFeedback = (message: string) => {
    setStatusFeedback(message);
  };

  return (
    <div
      className="min-h-screen w-full transition-colors duration-200"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--gr-ink-1)' }}
    >
      {/* 顶部精简浮动预览控制条（全中文 >= 13px，高对比） */}
      <div className="sticky top-0 z-30 border-b border-[var(--gr-border)] bg-[var(--bg-overlay)] backdrop-blur-md">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="h-2 w-2 rounded-full bg-[var(--gr-accent)]" aria-hidden="true" />
            <span className="text-[14px] font-semibold text-[var(--gr-ink-1)]">
              GoalRoute 个人助手预览台
            </span>
            <span className="text-[var(--gr-ink-3)]" aria-hidden="true">
              ·
            </span>
            <span className="text-[13px] text-[var(--gr-ink-2)]">
              {theme === 'dark' ? '暗夜画室' : '暖瓷纸感'} ·{' '}
              {viewport === 'full' ? '全宽视口' : '副驾展开窄区'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* 视图切换 */}
            <div
              role="group"
              aria-label="预览视图切换"
              className="gr-home-mode-rail inline-flex items-center rounded-[10px] p-1"
            >
              {(
                [
                  { id: 'home', label: '空间 1 首页', icon: Sparkles },
                  { id: 'mission', label: '任务轨迹', icon: Sparkles },
                  { id: 'council', label: '圆桌剧场', icon: Users },
                ] as const
              ).map((item) => {
                const active = view === item.id;
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setView(item.id)}
                    className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[7px] px-2.5 text-[13px] font-medium transition-colors ${
                      active
                        ? 'gr-home-mode-pill text-[var(--gr-ink-1)]'
                        : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            {/* 视口宽度模拟 */}
            <div
              role="group"
              aria-label="视口宽度切换"
              className="gr-home-mode-rail inline-flex items-center rounded-[10px] p-1"
            >
              <button
                type="button"
                aria-pressed={viewport === 'full'}
                onClick={() => setViewport('full')}
                className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[7px] px-2.5 text-[13px] font-medium transition-colors ${
                  viewport === 'full'
                    ? 'gr-home-mode-pill text-[var(--gr-ink-1)]'
                    : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]'
                }`}
              >
                <Monitor className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                <span>全宽</span>
              </button>
              <button
                type="button"
                aria-pressed={viewport === 'copilot'}
                onClick={() => setViewport('copilot')}
                className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[7px] px-2.5 text-[13px] font-medium transition-colors ${
                  viewport === 'copilot'
                    ? 'gr-home-mode-pill text-[var(--gr-ink-1)]'
                    : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]'
                }`}
              >
                <LayoutPanelLeft className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                <span>副驾窄栏</span>
              </button>
            </div>

            {/* 主题切换 */}
            <div
              role="group"
              aria-label="明暗主题切换"
              className="gr-home-mode-rail inline-flex items-center rounded-[10px] p-1"
            >
              <button
                type="button"
                aria-pressed={theme === 'dark'}
                onClick={() => setTheme('dark')}
                className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[7px] px-2.5 text-[13px] font-medium transition-colors ${
                  theme === 'dark'
                    ? 'gr-home-mode-pill text-[var(--gr-ink-1)]'
                    : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]'
                }`}
              >
                <Moon className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                <span>暗夜</span>
              </button>
              <button
                type="button"
                aria-pressed={theme === 'light'}
                onClick={() => setTheme('light')}
                className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[7px] px-2.5 text-[13px] font-medium transition-colors ${
                  theme === 'light'
                    ? 'gr-home-mode-pill text-[var(--gr-ink-1)]'
                    : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]'
                }`}
              >
                <Sun className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                <span>暖瓷</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 交互回执轻提示 */}
      {statusFeedback && (
        <div className="mx-auto mt-3 max-w-[1040px] px-4 sm:px-6">
          <div className="flex items-center justify-between gap-3 rounded-[10px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-4 py-2.5 text-[13.5px] text-[var(--gr-ink-1)]">
            <span>{statusFeedback}</span>
            <button
              type="button"
              onClick={() => setStatusFeedback(null)}
              className="cursor-pointer text-[13px] font-medium text-[var(--gr-accent-text)] hover:underline"
            >
              知道了
            </button>
          </div>
        </div>
      )}

      {/* 主舞台：全宽 vs 模拟展开 380px 副驾后的主区（约 1020px 宽，自适应无溢出） */}
      <main
        className={`mx-auto w-full transition-all duration-200 ${
          viewport === 'copilot' ? 'max-w-[1020px] px-3 sm:px-5' : 'max-w-[1280px]'
        }`}
      >
        {view === 'council' ? (
          <div className="py-8 px-4 sm:px-6">
            <CouncilTheaterPanel
              initialTopic="这周多了答辩排练，到底先保核心代码还是先写论文？"
              autoStart={true}
              dark={theme === 'dark'}
              onProposalCreated={(result) =>
                showFeedback(`已生成待审变更单：${result.headline}`)
              }
              onReviewProposal={(proposalId) =>
                showFeedback(`正在前往审阅变更单（编号 ${proposalId}）`)
              }
            />
          </div>
        ) : (
          <AgentHomeCanvas
            dark={theme === 'dark'}
            initialMission={view === 'mission' ? SAMPLE_PREVIEW_MISSION : null}
            onReviewProposal={(proposalId) =>
              showFeedback(`已打开变更单审阅（编号 ${proposalId}）`)
            }
            onStartFocus={(task) =>
              showFeedback(`已进入 5 分钟专注：${task.title}`)
            }
            onOpenSandbox={() => showFeedback('已切换至时间沙盘试算视图')}
            onOpenConnect={() => showFeedback('已打开外部连接与收件箱')}
            onOpenInbox={() => showFeedback('已展开外部收件箱待确认列表')}
            onOpenRoutines={() => showFeedback('已打开定时例行守护配置')}
          />
        )}
      </main>
    </div>
  );
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <AgentHomePreviewHost />
    </StrictMode>,
  );
}
