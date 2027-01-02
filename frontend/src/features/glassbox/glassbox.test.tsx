import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import {
  AtomicDiffVault,
  AuditTimelineScrubber,
  COGNITIVE_STEP_ORDER,
  ChronoSimSandbox,
  CognitiveTopologyCanvas,
  ConflictMusXray,
  CriticArenaPanel,
  DEMO_REPLAY_SEQUENCE,
  GLASSBOX_DATA_MUTATED_EVENT,
  GlassboxConflictError,
  GlassboxStudioPanel,
  confirmProposal,
  createCompletedDemoState,
  createInitialGlassboxState,
  createProposalFromSimulation,
  createRollbackProposal,
  formatHumanVersion,
  generateUuidV4,
  getDefaultDemoProposal,
  getGoalTimeline,
  getRebasePreview,
  getTimelineSnapshot,
  glassboxEventReducer,
  listGoals,
  normalizeProposalOut,
  resetGlassboxDemoCache,
  resolveDefaultDemoMode,
  simulateLocalPareto,
  simulatePareto,
} from './index';
import type { GoalRouteCustomEvent, VerificationTrace } from './types';

const FORBIDDEN_EMOJI_RE = /[🧠⏱️🛡️🎞️🧪⚡🔒🔁✨★]/u;
const FORBIDDEN_JARGON_RE = /\b(CAS|CP-SAT|MUS|ULID|Confirm Apply)\b/i;
const FORBIDDEN_SV_RE = /\bsv-\d+\b/i;
const FORBIDDEN_DEMO_PREFIX_RE = /演示\s*·/;
const MICRO_FONT_CLASS_RE = /\b(?:text-xs|text-\[(?:10|11|12)(?:\.\d+)?px\])\b/;

function assertZeroNormalModeLeaks(text: string): void {
  expect(FORBIDDEN_EMOJI_RE.test(text)).toBe(false);
  expect(FORBIDDEN_JARGON_RE.test(text)).toBe(false);
  expect(FORBIDDEN_SV_RE.test(text)).toBe(false);
  expect(FORBIDDEN_DEMO_PREFIX_RE.test(text)).toBe(false);
}

describe('F2 Glassbox 4.0 Flagship Decision Studio (Midnight Atelier + Warm Ivory + P1-3/5/6)', () => {
  beforeEach(() => {
    resetGlassboxDemoCache();
    document.documentElement.dataset.xray = 'false';
    document.documentElement.dataset.theme = 'dark';
    document.cookie = 'gr_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    document.documentElement.dataset.xray = 'false';
  });

  describe('1. GoalRoute 4.0 Iron Rules: Zero <=12px Fonts, Zero --gb-* Tokens, Zero antd, CSRF gr_csrf', () => {
    it('verifies zero <=12px typography rules, zero --gb-* tokens, and zero antd imports across all glassbox source files', () => {
      const dir = __dirname;
      const entries = fs
        .readdirSync(dir)
        .filter(
          (f) =>
            /\.(ts|tsx|css)$/.test(f) &&
            f !== 'glassbox.test.tsx',
        );

      expect(entries.length).toBeGreaterThanOrEqual(12);

      for (const file of entries) {
        const content = fs.readFileSync(path.join(dir, file), 'utf8');
        expect(content, `${file} must not reference --gb-*`).not.toMatch(/--gb-/);
        expect(content, `${file} must not import antd`).not.toMatch(/\bantd\b/);
        expect(
          content,
          `${file} must not contain text-xs or <=12px font classes`,
        ).not.toMatch(MICRO_FONT_CLASS_RE);
        expect(
          content,
          `${file} must not use fontSize 10/11/12`,
        ).not.toMatch(/fontSize\s*[:=]\s*["']?(?:10|11|12)(?:\.\d+)?(?:px)?["']?(?!\d)/);
      }
    });

    it('prioritizes gr_csrf cookie as X-XSRF-TOKEN with credentials: include on write requests', async () => {
      document.cookie = 'XSRF-TOKEN=legacy_fallback_token; path=/';
      document.cookie = 'gr_csrf=gr_csrf_priority_40; path=/';

      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              goalId: 'goal_csrf_1',
              sourceVersion: 'sv-3',
              solverStatus: 'OPTIMAL',
              solveTimeMs: 18,
              optimalityGap: 0,
              weeklyCapacityMinutes: 300,
              calibrationApplied: true,
              optimismRatio: 1.25,
              weeklyLoad: [],
              bindingConstraints: [],
              conflict: null,
              variants: [],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              confirmationId: 'conf_csrf_1',
              proposalId: 'prop_csrf_1',
              status: 'APPLIED',
              replayed: false,
              sourceVersion: 'sv-3',
              currentVersion: 'sv-4',
              telemetry: {
                idempotencyMs: 2,
                lockAndCasMs: 10,
                auditMs: 4,
                readbackMs: 5,
                versionBefore: 'sv-3',
                versionAfter: 'sv-4',
                replayed: false,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );

      await simulatePareto(
        'goal_csrf_1',
        {
          weeklyAvailableMinutes: 300,
          deadlineShiftDays: 0,
          dailyCapMinutes: 120,
          applyCognitiveCalibration: true,
          relaxedAssumptions: [],
        },
        { demoMode: false },
      );

      await confirmProposal(
        'prop_csrf_1',
        {
          sourceVersion: 'sv-3',
          proposalRevision: 1,
          summary: '测试确认',
          commands: [],
        },
        { demoMode: false },
      );

      expect(fetchSpy).toHaveBeenCalledTimes(2);
      for (const call of fetchSpy.mock.calls) {
        const init = call[1];
        expect(init?.credentials).toBe('include');
        const headers = init?.headers as Headers;
        expect(headers.get('X-XSRF-TOKEN')).toBe('gr_csrf_priority_40');
      }
    });
  });

  describe('2. AG-UI 6 Custom Events Reducer (glassboxEventReducer)', () => {
    it('consumes all 6 goalroute.* custom events and tracks multi-round critic revisions', () => {
      let state = createInitialGlassboxState();
      expect(Object.keys(state.nodes)).toEqual([...COGNITIVE_STEP_ORDER]);
      expect(state.nodes.snapshot_read.status).toBe('idle');

      const events: GoalRouteCustomEvent[] = [
        {
          name: 'goalroute.control_step',
          value: {
            stepKey: 'snapshot_read',
            label: '读取当前计划',
            status: 'passed',
            durationMs: 18,
            detail: { sourceVersion: 'sv-5' },
          },
        },
        {
          name: 'goalroute.memory_recall',
          value: {
            memoryIds: ['mem_1', 'mem_2'],
            optimismRatio: 1.38,
            items: [
              { memoryId: 'mem_1', kind: 'HABIT', content: '周四晚间深度专注效率最高' },
              { memoryId: 'mem_2', kind: 'LESSON', content: '复杂任务预估常偏乐观 ×1.38' },
            ],
          },
        },
        {
          name: 'goalroute.solver_telemetry',
          value: {
            solverStatus: 'OPTIMAL',
            solveTimeMs: 34,
            optimalityGap: 0.0,
            conflict: null,
            variantsCount: 3,
          },
        },
        {
          name: 'goalroute.critic_eval',
          value: {
            round: 1,
            maxRounds: 2,
            overallScore: 68,
            passScore: 78,
            status: 'revise',
            scores: { feasibility: 64, capacity: 56, clarity: 76, dependency: 70, realism: 72 },
            findings: [
              {
                scenario: '第 2 周容量过载校验',
                score: 56,
                vulnerability: '第 2 周规划工时超出上限',
                minimumChange: '拆分大任务并后移次要项',
              },
            ],
          },
        },
        {
          name: 'goalroute.critic_eval',
          value: {
            round: 2,
            maxRounds: 2,
            overallScore: 89,
            passScore: 78,
            status: 'approve',
            scores: { feasibility: 91, capacity: 88, clarity: 90, dependency: 87, realism: 89 },
            findings: [],
          },
        },
        {
          name: 'goalroute.guardrail_eval',
          value: {
            overall: 'pass',
            checks: [
              {
                id: 'completed_lock',
                label: '已完成进度已锁定',
                tier: 'L3',
                status: 'pass',
                message: '零历史改写',
              },
            ],
          },
        },
        {
          name: 'goalroute.gen_ui_card',
          value: {
            cardType: 'approval_diff',
            title: '安全确认单已就绪',
            data: { diffCount: 6 },
          },
        },
      ];

      for (const evt of events) {
        state = glassboxEventReducer(state, evt);
      }

      expect(state.nodes.snapshot_read.status).toBe('passed');
      expect(state.nodes.snapshot_read.durationMs).toBe(18);
      expect(state.memoryRecall?.optimismRatio).toBe(1.38);
      expect(state.memoryRecall?.items).toHaveLength(2);
      expect(state.solverTelemetry?.solverStatus).toBe('OPTIMAL');
      expect(state.solverTelemetry?.variantsCount).toBe(3);
      expect(state.revisionLoops).toBe(1);
      expect(state.criticRounds).toHaveLength(2);
      expect(state.latestCritic?.overallScore).toBe(89);
      expect(state.nodes.critic_arena.status).toBe('passed');
      expect(state.guardrails?.overall).toBe('pass');
      expect(state.genUiCards).toHaveLength(1);
      expect(state.eventLog).toHaveLength(7);

      const resetState = glassboxEventReducer(state, { type: 'RESET' });
      expect(resetState.eventLog).toHaveLength(0);
      expect(resetState.nodes.critic_arena.status).toBe('idle');
    });

    it('folds DEMO_REPLAY_SEQUENCE into a complete multi-round approval state', () => {
      let state = createInitialGlassboxState();
      for (const step of DEMO_REPLAY_SEQUENCE) {
        state = glassboxEventReducer(state, step.event);
      }
      expect(state.revisionLoops).toBeGreaterThanOrEqual(1);
      expect(state.criticRounds.length).toBeGreaterThanOrEqual(2);
      expect(state.latestCritic?.status).toBe('approve');
      expect(state.latestCritic?.overallScore).toBeGreaterThanOrEqual(78);
      expect(state.guardrails?.overall).toBe('pass');
      expect(state.nodes.proposal_stage.status).toBe('passed');
    });
  });

  describe('3. Deterministic Local Math, Conflict Core, Idempotency & Timeline Engine (api.ts)', () => {
    it('computes 3 Pareto variants with verificationTrace, triggers conflict core under stress, and recovers on relaxation', () => {
      const normal = simulateLocalPareto('goal_python_8w', {
        weeklyAvailableMinutes: 300,
        deadlineShiftDays: 0,
        dailyCapMinutes: 120,
        applyCognitiveCalibration: true,
        relaxedAssumptions: [],
        reasoningDepth: 'deep',
      });

      expect(normal.solverStatus).not.toBe('INFEASIBLE');
      expect(normal.optimismRatio).toBe(1.38);
      expect(normal.conflict).toBeNull();
      expect(normal.variants).toHaveLength(3);
      expect(normal.weeklyLoad).toHaveLength(4);
      expect(normal.verificationTrace?.depth).toBe('deep');
      expect(normal.verificationTrace?.roundsRun).toBe(5);
      expect(normal.verificationTrace?.scoreProgression.length).toBe(5);

      const [cons, bal, third] = normal.variants;
      expect(cons.key).toBe('conservative');
      expect(bal.key).toBe('balanced');
      expect(bal.label).toBe('均衡推进');
      expect(['sprint', 'aggressive']).toContain(third.key);
      expect(cons.riskScore).toBeLessThan(third.riskScore);
      expect(cons.peakWeeklyMinutes).toBeLessThan(third.peakWeeklyMinutes);

      for (const variant of normal.variants) {
        const completedTasks = variant.tasks.filter((t) => t.status === 'COMPLETED');
        expect(completedTasks.length).toBeGreaterThan(0);
        for (const task of completedTasks) {
          expect(task.operation).toBe('KEEP');
          expect(task.lockedKeep).toBe(true);
        }
      }

      const stressed = simulateLocalPareto('goal_python_8w', {
        weeklyAvailableMinutes: 150,
        deadlineShiftDays: -7,
        dailyCapMinutes: 120,
        applyCognitiveCalibration: true,
        relaxedAssumptions: [],
      });
      expect(stressed.solverStatus).toBe('INFEASIBLE');
      expect(stressed.conflict).not.toBeNull();
      expect(stressed.conflict?.minimal).toBe(true);
      expect(stressed.conflict?.coreSize).toBe(3);
      expect(stressed.conflict?.involves).toHaveLength(3);
      expect(stressed.conflict?.counterfactuals).toHaveLength(3);

      const recovered = simulateLocalPareto('goal_python_8w', {
        weeklyAvailableMinutes: 150,
        deadlineShiftDays: -7,
        dailyCapMinutes: 120,
        applyCognitiveCalibration: true,
        relaxedAssumptions: [stressed.conflict!.counterfactuals[0].relaxedAssumptions[0]],
      });
      expect(recovered.solverStatus).toBe('OPTIMAL');
      expect(recovered.conflict).toBeNull();
      expect(recovered.variants).toHaveLength(3);
      expect(formatHumanVersion('sv-6')).toBe('第 6 版排期');
    });

    it('enforces idempotency replay, 409 conflict throwing, and L3 COMPLETED lock on rollback', async () => {
      const proposal = getDefaultDemoProposal('goal_python_8w');
      const idemKey = 'idem_test_glassbox_001';

      const first = await confirmProposal(
        proposal.proposalId,
        {
          sourceVersion: proposal.sourceVersion,
          proposalRevision: proposal.proposalRevision,
          idempotencyKey: idemKey,
        },
        { demoMode: true },
      );
      expect(first.replayed).toBe(false);
      expect(first.telemetry.versionBefore).toBe('sv-5');
      expect(first.telemetry.versionAfter).toBe('sv-6');
      expect(first.telemetry.lockAndCasMs).toBeGreaterThan(0);

      const replay = await confirmProposal(
        proposal.proposalId,
        {
          sourceVersion: proposal.sourceVersion,
          proposalRevision: proposal.proposalRevision,
          idempotencyKey: idemKey,
        },
        { demoMode: true },
      );
      expect(replay.replayed).toBe(true);
      expect(replay.telemetry.replayed).toBe(true);
      expect(replay.telemetry.lockAndCasMs).toBe(0);

      await expect(
        confirmProposal(
          proposal.proposalId,
          {
            sourceVersion: 'sv-5',
            proposalRevision: 1,
            idempotencyKey: 'idem_409_case',
            simulateConflict409: true,
          },
          { demoMode: true },
        ),
      ).rejects.toBeInstanceOf(GlassboxConflictError);

      const rebase = await getRebasePreview(proposal.proposalId, { demoMode: true });
      expect(rebase.conflicts.length).toBeGreaterThan(0);
      expect(rebase.autoApplicable.length).toBeGreaterThan(0);

      const timeline = await getGoalTimeline('goal_python_8w', { demoMode: true });
      expect(timeline.frames).toHaveLength(6);

      const snap2 = await getTimelineSnapshot('goal_python_8w', 2, { demoMode: true });
      expect(snap2.sourceVersion).toBe('sv-2');

      const rollbackProposal = await createRollbackProposal('goal_python_8w', 2, {
        demoMode: true,
      });
      const completedDiffs = rollbackProposal.diffs.filter((d) => d.status === 'COMPLETED');
      expect(completedDiffs.length).toBeGreaterThanOrEqual(2);
      for (const diff of completedDiffs) {
        expect(diff.operation).toBe('KEEP');
        expect(diff.lockedKeep).toBe(true);
      }
      expect(rollbackProposal.guardrails.overall).toBe('pass');
    });

    it('forces COMPLETED tasks to KEEP when creating a proposal from simulation', async () => {
      const sim = simulateLocalPareto('goal_python_8w', {
        weeklyAvailableMinutes: 300,
        deadlineShiftDays: 0,
        dailyCapMinutes: 120,
        applyCognitiveCalibration: true,
        relaxedAssumptions: [],
      });
      const proposal = await createProposalFromSimulation(
        'goal_python_8w',
        {
          sourceVersion: sim.sourceVersion,
          variantKey: sim.variants[1].key,
          summary: sim.variants[1].summary,
          tasks: sim.variants[1].tasks,
        },
        { demoMode: true },
      );
      expect(proposal.status).toBe('PENDING_REVIEW');
      expect(proposal.guardrails.checks).toHaveLength(6);
      const completedDiffs = proposal.diffs.filter((d) => d.status === 'COMPLETED');
      expect(completedDiffs.every((d) => d.operation === 'KEEP' && d.lockedKeep)).toBe(true);
    });
  });

  describe('4. Dual-Layer Narrative (Zero Jargon/sv-/Emoji Normally, ⇧X Blueprint Hood) & P1-6 Real Topology Binding', () => {
    it('renders zero jargon, zero sv-N, zero Emojis, zero <=12px classes across all 4 tabs in normal mode, and reveals blueprint badges on ⇧X', async () => {
      const { container } = render(
        <GlassboxStudioPanel goalId="goal_python_8w" demoMode />,
      );

      // Zero duplicate theme switcher inside Studio
      expect(screen.queryByRole('button', { name: '曜石暗色' })).toBeNull();
      expect(screen.queryByRole('button', { name: '明亮浅色' })).toBeNull();
      expect(screen.queryByRole('button', { name: '跟随主站' })).toBeNull();

      const studioRoot = screen.getByTestId('glassbox-studio-root');
      expect(studioRoot.getAttribute('data-xray')).toBe('false');

      const studioTablist = screen.getByRole('tablist', { name: '推演工作台视图切换' });
      expect(within(studioTablist).getAllByRole('tab')).toHaveLength(4);

      const assertNoMicroFontClassesInDom = () => {
        const allEls = container.querySelectorAll('*');
        for (const el of allEls) {
          const cls = typeof el.className === 'string' ? el.className : '';
          expect(cls).not.toMatch(MICRO_FONT_CLASS_RE);
        }
      };

      // Tab 1: Topology & Critic Arena (Normal Mode)
      assertZeroNormalModeLeaks(container.textContent ?? '');
      assertNoMicroFontClassesInDom();
      expect(screen.queryByTestId('critic-xray-proofs')).toBeNull();

      // Tab 2: ChronoSim Sandbox (Normal Mode)
      fireEvent.click(screen.getByRole('tab', { name: /排期推演沙盘/ }));
      await waitFor(() => {
        expect(screen.getAllByText('均衡推进').length).toBeGreaterThan(0);
      });
      assertZeroNormalModeLeaks(container.textContent ?? '');
      assertNoMicroFontClassesInDom();

      // Tab 3: AtomicDiffVault (Normal Mode)
      fireEvent.click(screen.getByRole('tab', { name: /安全确认单/ }));
      await waitFor(() => {
        expect(screen.getByRole('tabpanel', { name: '安全确认单' })).toBeTruthy();
        expect(screen.getByLabelText('变更明细列表')).toBeTruthy();
      });
      assertZeroNormalModeLeaks(container.textContent ?? '');
      assertNoMicroFontClassesInDom();

      // Tab 4: AuditTimelineScrubber (Normal Mode -> 第 N 版排期, ZERO sv-6)
      fireEvent.click(screen.getByRole('tab', { name: /历史版本时光机/ }));
      await waitFor(() => {
        expect(screen.getByLabelText('计划版本时间轴滑轨')).toBeTruthy();
      });
      expect(container.textContent).toContain('第 6 版排期');
      assertZeroNormalModeLeaks(container.textContent ?? '');
      assertNoMicroFontClassesInDom();

      // Toggle Shift+X -> Reveals translucent X-Ray engineering badges across tabs
      fireEvent.keyDown(window, { key: 'X', shiftKey: true });
      await waitFor(() => {
        expect(document.documentElement.dataset.xray).toBe('true');
        expect(studioRoot.getAttribute('data-xray')).toBe('true');
      });

      expect(await screen.findByTestId('timeline-xray-badge')).toBeTruthy();

      fireEvent.click(screen.getByRole('tab', { name: /推演过程/ }));
      expect(await screen.findByTestId('topology-xray-badge')).toBeTruthy();
      const xrayProofs = await screen.findByTestId('critic-xray-proofs');
      expect(xrayProofs.textContent).toContain('COMPLETED_IMMUTABLE');

      fireEvent.click(screen.getByRole('tab', { name: /排期推演沙盘/ }));
      const simXray = await screen.findByTestId('chronosim-xray-telemetry');
      expect(simXray.textContent).toContain('求解耗时');
      expect(simXray.textContent).toContain('CP-SAT');

      fireEvent.click(screen.getByRole('tab', { name: /安全确认单/ }));
      expect(await screen.findByTestId('vault-xray-badge')).toBeTruthy();
      const microscope = await screen.findByLabelText('4 阶段安全落锁明细');
      expect(microscope.textContent).toContain('CAS');
      expect(microscope.textContent).toContain('幂等校验');
      expect(microscope.textContent).toContain('行锁更新');
      expect(microscope.textContent).toContain('审计记录');
      expect(microscope.textContent).toContain('读回核验');

      // External data-xray mutation closes X-Ray
      document.documentElement.dataset.xray = 'false';
      await waitFor(() => {
        expect(studioRoot.getAttribute('data-xray')).toBe('false');
      });
    });

    it('P1-6: CognitiveTopologyCanvas dynamically renders live completedLockedCount=5 and roundsRun=3 (never hardcoded 2 or 1)', () => {
      const completedState = createCompletedDemoState();
      const liveTrace: VerificationTrace = {
        depth: 'balanced',
        roundsRun: 3,
        scoreProgression: [71, 84, 93],
        challengerFindings: [
          {
            round: 1,
            scenario: '周三容量尖峰',
            issue: '单日投入达到 150 分钟上限',
            fix: '拆分并平移 45 分钟至周六上午',
          },
        ],
        constraintProofs: [
          { rule: 'COMPLETED_IMMUTABLE', status: 'verified', checkedCount: 5 },
          { rule: 'WEEKLY_CAPACITY_CAP', status: 'verified', checkedCount: 4 },
        ],
        musSteps: ['初始硬约束 12 条', '全部可满足'],
      };

      const { container } = render(
        <div>
          <CognitiveTopologyCanvas
            state={completedState}
            selectedStepKey="snapshot_read"
            completedLockedCount={5}
            totalTaskCount={11}
            verificationTrace={liveTrace}
            xray={false}
          />
          <CriticArenaPanel
            state={completedState}
            reasoningDepth="balanced"
            verificationTrace={liveTrace}
            xray={false}
          />
        </div>,
      );

      expect(screen.getByTestId('topology-locked-summary').textContent).toContain(
        '已完成进度已锁定 5 项',
      );
      expect(screen.getByTestId('topology-rounds-summary').textContent).toContain(
        '已完成 3 轮校验',
      );
      expect(screen.getByTestId('topology-node-snapshot_read').textContent).toContain(
        '共 11 项 · 已完成进度已锁定 5 项',
      );
      expect(screen.getByTestId('topology-node-critic_arena').textContent).toContain(
        '已完成 3 轮校验 · 93 分',
      );
      expect(container.textContent).not.toContain('锁定 2 项');
      expect(container.textContent).not.toContain('自检修订 1 轮');
      expect(screen.getByTestId('critic-headline-score').textContent).toContain('71 → 93 分');
      expect(
        screen.getByRole('img', { name: '评分跃迁曲线：71 到 84 到 93 分' }),
      ).toBeTruthy();
      expect(screen.getByRole('img', { name: '五维质量评估雷达图' })).toBeTruthy();
      assertZeroNormalModeLeaks(container.textContent ?? '');
    });
  });

  describe('5. P1-3 ChronoSimSandbox: 1-Line Multi-Goal Capsule, Smooth Waveform & ConflictMusXray', () => {
    it('renders 1-line multi-goal capsule switcher, smooth weekly waveform, 3 Pareto cards, and crimson causal unblock', async () => {
      const demoGoals = await listGoals({ demoMode: true });
      const onSelectGoal = vi.fn();
      const onProposalCreated = vi.fn();
      const { container } = render(
        <ChronoSimSandbox
          goalId="goal_python_8w"
          goals={demoGoals}
          activeGoalId="goal_python_8w"
          onSelectGoal={onSelectGoal}
          demoMode
          onProposalCreated={onProposalCreated}
        />,
      );

      // 1-line multi-goal capsule switcher
      const capsuleStrip = screen.getByTestId('goal-capsule-strip');
      expect(capsuleStrip.className).toContain('gr-gb-capsule-strip');
      expect(within(capsuleStrip).getByTestId('goal-capsule-goal_python_8w')).toBeTruthy();
      expect(within(capsuleStrip).getByTestId('goal-capsule-goal_thesis_polish')).toBeTruthy();
      expect(within(capsuleStrip).getByTestId('goal-capsule-goal_english_interview')).toBeTruthy();

      fireEvent.click(within(capsuleStrip).getByTestId('goal-capsule-goal_thesis_polish'));
      expect(onSelectGoal).toHaveBeenCalledWith('goal_thesis_polish');

      // 3 Pareto cards in anti-orphan grid + smooth weekly load waveform
      await waitFor(() => {
        expect(screen.getAllByText('稳健保底').length).toBeGreaterThan(0);
        expect(screen.getAllByText('均衡推进').length).toBeGreaterThan(0);
        expect(screen.getAllByText('提速冲刺').length).toBeGreaterThan(0);
      });
      expect(screen.getByTestId('pareto-cards-grid').className).toContain('gr-gb-pareto-grid');
      expect(screen.getByTestId('weekly-load-waveform')).toBeTruthy();
      expect(container.querySelectorAll('.gr-gb-slider-wrap').length).toBe(3);
      assertZeroNormalModeLeaks(container.textContent ?? '');

      // Trigger overload conflict -> crimson causal lines with ZERO MUS/ULID in normal mode
      fireEvent.click(screen.getByRole('button', { name: /模拟超载冲突/ }));

      const xrayPanel = await screen.findByTestId('conflict-mus-xray');
      expect(xrayPanel.textContent).toContain('冲突透视：为什么排不下');
      expect(xrayPanel.textContent).toContain('冲突根源');
      assertZeroNormalModeLeaks(xrayPanel.textContent ?? '');
      expect(
        within(xrayPanel).getByRole('img', { name: '任务与约束冲突因果连线图' }),
      ).toBeTruthy();
      expect(xrayPanel.querySelectorAll('[data-causal-edge]').length).toBeGreaterThan(0);
      expect(within(xrayPanel).getAllByRole('switch')).toHaveLength(3);

      // Apply Counterfactual via 一键帮我解套 -> recovers cleanly
      const unblockButtons = within(xrayPanel).getAllByRole('button', {
        name: /一键帮我解套/,
      });
      fireEvent.click(unblockButtons[0]);

      await waitFor(() => {
        expect(screen.queryByTestId('conflict-mus-xray')).toBeNull();
        expect(screen.getAllByText('均衡推进').length).toBeGreaterThan(0);
      });

      // Lock plan -> emits proposal
      fireEvent.click(screen.getByRole('button', { name: /锁定此方案生成确认单/ }));
      await waitFor(() => {
        expect(onProposalCreated).toHaveBeenCalledTimes(1);
      });
      expect(onProposalCreated.mock.calls[0][0].status).toBe('PENDING_REVIEW');
    });

    it('renders ConflictMusXray X-Ray deletion-filter proof steps ONLY when xray=true', () => {
      const stressed = simulateLocalPareto('goal_python_8w', {
        weeklyAvailableMinutes: 150,
        deadlineShiftDays: -7,
        dailyCapMinutes: 120,
        applyCognitiveCalibration: true,
        relaxedAssumptions: [],
      });

      const { rerender, container } = render(
        <ConflictMusXray
          conflict={stressed.conflict!}
          relaxedAssumptions={[]}
          onToggleRelax={vi.fn()}
          onApplyCounterfactual={vi.fn()}
          musSteps={['初始硬约束 12 条', '二分删减至 5 条', '收敛最小冲突核 3 条']}
          xray={false}
        />,
      );

      assertZeroNormalModeLeaks(container.textContent ?? '');
      expect(screen.queryByTestId('conflict-xray-badge')).toBeNull();

      rerender(
        <ConflictMusXray
          conflict={stressed.conflict!}
          relaxedAssumptions={[]}
          onToggleRelax={vi.fn()}
          onApplyCounterfactual={vi.fn()}
          musSteps={['初始硬约束 12 条', '二分删减至 5 条', '收敛最小冲突核 3 条']}
          xray
        />,
      );

      expect(screen.getByTestId('conflict-xray-badge')).toBeTruthy();
      expect(screen.getByText('收敛最小冲突核 3 条')).toBeTruthy();
    });
  });

  describe('6. P1-5 AtomicDiffVault Connectivity, Global Data Sync & Human/X-Ray Dual Narrative', () => {
    it('P1-5: auto-fetches GET /proposals?status=PENDING_REVIEW&limit=1, reacts to goalroute:data-mutated, and dispatches goalroute:data-mutated on confirm', async () => {
      const mutatedEvents: Array<Record<string, unknown> | undefined> = [];
      const listener = (evt: Event) => {
        mutatedEvents.push((evt as CustomEvent).detail as Record<string, unknown> | undefined);
      };
      window.addEventListener(GLASSBOX_DATA_MUTATED_EVENT, listener);

      const serverPendingProposal = {
        proposalId: 'prop_live_p15',
        goalId: 'goal_p15',
        status: 'PENDING_REVIEW',
        proposalRevision: 1,
        sourceVersion: 'sv-4',
        summary: '服务端实时待确认排期变更',
        isStale: false,
        createdAt: '2027-01-02T12:00:00Z',
        diffs: [
          {
            operation: 'KEEP',
            entityType: 'STAGE',
            targetId: 'stg_1',
            localRef: null,
            before: { title: '阶段一 · 真实目标' },
            after: null,
            fieldChanges: [],
            reason: null,
          },
          {
            operation: 'UPDATE',
            entityType: 'TASK',
            targetId: 't_live_1',
            localRef: null,
            before: {
              title: '推进真实里程碑任务',
              stageRef: 'stg_1',
              status: 'TODO',
              dueDate: '2027-01-12',
              plannedMinutes: 60,
            },
            after: {
              title: '推进真实里程碑任务',
              stageRef: 'stg_1',
              status: 'TODO',
              dueDate: '2027-01-15',
              plannedMinutes: 90,
            },
            fieldChanges: [
              { path: 'dueDate', before: '2027-01-12', after: '2027-01-15' },
              { path: 'plannedMinutes', before: 60, after: 90 },
            ],
            reason: '避免周中负荷尖峰',
          },
        ],
      };

      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ items: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ items: [serverPendingProposal] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              confirmationId: 'conf_p15_ok',
              proposalId: 'prop_live_p15',
              status: 'APPLIED',
              replayed: false,
              sourceVersion: 'sv-4',
              currentVersion: 'sv-5',
              telemetry: {
                idempotencyMs: 3,
                lockAndCasMs: 11,
                auditMs: 5,
                readbackMs: 6,
                versionBefore: 'sv-4',
                versionAfter: 'sv-5',
                replayed: false,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );

      const onNavigateTab = vi.fn();
      const onConfirmed = vi.fn();
      const { container } = render(
        <AtomicDiffVault
          goalId="goal_p15"
          demoMode={false}
          proposal={null}
          onNavigateTab={onNavigateTab}
          onConfirmed={onConfirmed}
        />,
      );

      // Step 1: Initial empty fetch -> honest empty state, ZERO fake Python tasks
      expect(await screen.findByText('暂无待确认的安全确认单')).toBeTruthy();
      expect(fetchSpy.mock.calls[0][0]).toBe(
        '/api/v1/goals/goal_p15/proposals?status=PENDING_REVIEW&limit=1',
      );
      expect(container.textContent).not.toMatch(/Python|Poetry|prop_gb_demo_01/i);
      assertZeroNormalModeLeaks(container.textContent ?? '');

      fireEvent.click(screen.getByRole('button', { name: /前往排期推演沙盘/ }));
      expect(onNavigateTab).toHaveBeenCalledWith('chronosim');

      // Step 2: External goalroute:data-mutated event -> auto re-fetches pending proposal
      window.dispatchEvent(
        new CustomEvent(GLASSBOX_DATA_MUTATED_EVENT, {
          detail: { goalId: 'goal_p15', reason: 'proposal_created' },
        }),
      );

      expect(await screen.findByText('推进真实里程碑任务')).toBeTruthy();
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      assertZeroNormalModeLeaks(container.textContent ?? '');

      // Step 3: Confirm -> dispatches goalroute:data-mutated with confirm_applied + calls onConfirmed
      fireEvent.click(screen.getByRole('button', { name: /确认并生效/ }));
      await waitFor(() => {
        expect(onConfirmed).toHaveBeenCalledTimes(1);
      });
      expect(
        mutatedEvents.some(
          (d) =>
            d?.goalId === 'goal_p15' &&
            d?.proposalId === 'prop_live_p15' &&
            d?.reason === 'confirm_applied',
        ),
      ).toBe(true);
      expect(container.textContent).toContain('已生效 · 第 5 版排期');
      assertZeroNormalModeLeaks(container.textContent ?? '');

      window.removeEventListener(GLASSBOX_DATA_MUTATED_EVENT, listener);
    });

    it('supports expandable safety rule bar, L3 block/repair, 409 rebase, and X-Ray 4-stage CAS telemetry replay', async () => {
      const onConfirmed = vi.fn();
      const onProposalUpdated = vi.fn();
      const { container, rerender } = render(
        <AtomicDiffVault
          goalId="goal_python_8w"
          demoMode
          xray={false}
          onConfirmed={onConfirmed}
          onProposalUpdated={onProposalUpdated}
        />,
      );

      assertZeroNormalModeLeaks(container.textContent ?? '');

      expect(screen.getByText('全部 6 项安全规则已通过')).toBeTruthy();
      expect(screen.queryByText('防误删保护规则')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: /展开规则/ }));
      expect(screen.getByText('防误删保护规则')).toBeTruthy();

      const diffList = screen.getByLabelText('变更明细列表');
      expect(diffList.querySelectorAll('li').length).toBeGreaterThan(0);
      expect(within(diffList).getAllByText('已完成进度已锁定').length).toBeGreaterThan(0);

      expect(screen.queryByLabelText('4 阶段安全落锁明细')).toBeNull();

      // Simulate L3 security block -> Confirm button disabled
      fireEvent.click(screen.getByRole('button', { name: /演练安全拦截/ }));
      expect(screen.getByText(/安全拦截：存在违规变更，无法生效/)).toBeTruthy();
      const confirmBtn = screen.getByRole('button', { name: /确认并生效/ });
      expect((confirmBtn as HTMLButtonElement).disabled).toBe(true);

      // Repair violation -> Confirm button enabled again
      fireEvent.click(screen.getByRole('button', { name: /一键修复违规/ }));
      expect((confirmBtn as HTMLButtonElement).disabled).toBe(false);

      // Trigger 409 version conflict -> 3-way rebase drawer
      fireEvent.click(screen.getByRole('button', { name: /演练版本冲突/ }));
      const rebaseDrawer = await screen.findByLabelText('版本冲突合并');
      expect(within(rebaseDrawer).getAllByText(/保留当前版本/).length).toBeGreaterThan(0);
      expect(within(rebaseDrawer).getAllByText(/采用新方案/).length).toBeGreaterThan(0);

      fireEvent.click(
        within(rebaseDrawer).getByRole('button', { name: /应用合并并更新确认单/ }),
      );
      await waitFor(() => {
        expect(screen.queryByLabelText('版本冲突合并')).toBeNull();
      });
      expect(onProposalUpdated).toHaveBeenCalled();
      const latestUpdated =
        onProposalUpdated.mock.calls[onProposalUpdated.mock.calls.length - 1][0];
      expect(latestUpdated.proposalRevision).toBeGreaterThanOrEqual(2);
      expect(latestUpdated.sourceVersion).toBe('sv-6');

      // Confirm Apply -> reveals 4-stage breakdown cleanly in human mode (ZERO CAS/sv-N!)
      fireEvent.click(screen.getByRole('button', { name: /确认并生效/ }));
      const microscope = await screen.findByLabelText('4 阶段安全落锁明细');
      expect(onConfirmed).toHaveBeenCalledTimes(1);
      expect(within(microscope).getByText('首次原子生效')).toBeTruthy();
      assertZeroNormalModeLeaks(container.textContent ?? '');

      // Enable X-Ray -> reveals CAS, Idempotency-Key, Fingerprint & replay button
      rerender(
        <AtomicDiffVault
          goalId="goal_python_8w"
          demoMode
          xray
          onConfirmed={onConfirmed}
          onProposalUpdated={onProposalUpdated}
        />,
      );
      expect(screen.getByText(/Idempotency-Key:/)).toBeTruthy();
      expect(screen.getByText(/Fingerprint:/)).toBeTruthy();
      expect(microscope.textContent).toContain('CAS');

      fireEvent.click(screen.getByRole('button', { name: /重放幂等校验/ }));
      await waitFor(() => {
        expect(screen.getByText(/replayed: true/)).toBeTruthy();
      });
    });
  });

  describe('7. AuditTimelineScrubber (Human 第 N 版排期, Event Bus Sync & Studio Wiring)', () => {
    it('renders human 第 N 版排期 normally, reveals sv-N in X-Ray, and syncs to real backend frames.length', async () => {
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              goalId: 'goal_real_2f',
              currentVersion: 'sv-2',
              frames: [
                {
                  revision: 1,
                  sourceVersion: 'sv-1',
                  actor: 'USER',
                  label: '初始目标建立',
                  summary: '创建阶段与核心任务',
                  changedCount: 3,
                  createdAt: '2027-01-01T09:00:00Z',
                },
                {
                  revision: 2,
                  sourceVersion: 'sv-2',
                  actor: 'CONFIRMATION',
                  label: '均衡方案确认',
                  summary: '完成第 1 次排期微调',
                  changedCount: 2,
                  createdAt: '2027-01-02T10:30:00Z',
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              goalId: 'goal_real_2f',
              revision: 2,
              sourceVersion: 'sv-2',
              stages: [{ stageId: 'stg_1', title: '核心阶段', order: 1 }],
              tasks: [
                {
                  taskId: 't_1',
                  stageRef: 'stg_1',
                  title: '已完成基线任务',
                  status: 'COMPLETED',
                  dueDate: '2027-01-05',
                  plannedMinutes: 45,
                  priority: 'HIGH',
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );

      const { container, rerender } = render(
        <AuditTimelineScrubber goalId="goal_real_2f" demoMode={false} xray={false} />,
      );

      expect(await screen.findByText('共 2 个版本 · 当前 第 2 版排期')).toBeTruthy();
      const nodeList = screen.getByRole('list', { name: '历史版本节点列表' });
      expect(within(nodeList).getAllByRole('listitem')).toHaveLength(2);
      assertZeroNormalModeLeaks(container.textContent ?? '');

      // Toggle X-Ray -> reveals raw sv-2 and CONFIRMATION actor
      rerender(<AuditTimelineScrubber goalId="goal_real_2f" demoMode={false} xray />);
      expect(screen.getByTestId('timeline-xray-badge').textContent).toContain('sv-2');
      expect(screen.getByText('CONFIRMATION')).toBeTruthy();
    });

    it('scrubs historical snapshots, emits goalroute:data-mutated on rollback, and wires Studio handoffs', async () => {
      const onRollbackProposalCreated = vi.fn();
      const mutatedReasons: Array<string | undefined> = [];
      const onMutated = (evt: Event) => {
        mutatedReasons.push((evt as CustomEvent<{ reason?: string }>).detail?.reason);
      };
      window.addEventListener(GLASSBOX_DATA_MUTATED_EVENT, onMutated);

      render(
        <AuditTimelineScrubber
          goalId="goal_python_8w"
          demoMode
          onRollbackProposalCreated={onRollbackProposalCreated}
        />,
      );

      const scrubber = await screen.findByLabelText('计划版本时间轴滑轨');
      const rollbackBtn = screen.getByRole('button', {
        name: /安全回滚到此版本（保留全部已完成进度）/,
      });
      expect((rollbackBtn as HTMLButtonElement).disabled).toBe(true);

      fireEvent.change(scrubber, { target: { value: '1' } });
      await waitFor(() => {
        expect((rollbackBtn as HTMLButtonElement).disabled).toBe(false);
      });

      fireEvent.click(rollbackBtn);
      await waitFor(() => {
        expect(onRollbackProposalCreated).toHaveBeenCalledTimes(1);
      });
      expect(mutatedReasons).toContain('rollback_created');
      const rollbackProp = onRollbackProposalCreated.mock.calls[0][0];
      expect(
        rollbackProp.diffs
          .filter((d: { status: string }) => d.status === 'COMPLETED')
          .every(
            (d: { operation: string; lockedKeep: boolean }) =>
              d.operation === 'KEEP' && d.lockedKeep,
          ),
      ).toBe(true);

      window.removeEventListener(GLASSBOX_DATA_MUTATED_EVENT, onMutated);
      cleanup();

      // Verify full Studio cross-tab handoffs (ChronoSim -> Diff Vault & Timeline -> Diff Vault)
      render(<GlassboxStudioPanel goalId="goal_python_8w" demoMode />);

      fireEvent.click(screen.getByRole('tab', { name: /排期推演沙盘/ }));
      await waitFor(() => {
        const lockBtn = screen.getByRole('button', {
          name: /锁定此方案生成确认单/,
        }) as HTMLButtonElement;
        expect(lockBtn.disabled).toBe(false);
      });
      fireEvent.click(screen.getByRole('button', { name: /锁定此方案生成确认单/ }));
      await waitFor(() => {
        expect(screen.getByRole('tabpanel', { name: '安全确认单' })).toBeTruthy();
        expect(screen.getByRole('status').textContent).toContain('已生成安全确认单');
      });

      fireEvent.click(screen.getByRole('tab', { name: /历史版本时光机/ }));
      const studioScrubber = await screen.findByLabelText('计划版本时间轴滑轨');
      fireEvent.change(studioScrubber, { target: { value: '1' } });
      await waitFor(() => {
        const btn = screen.getByRole('button', {
          name: /安全回滚到此版本（保留全部已完成进度）/,
        }) as HTMLButtonElement;
        expect(btn.disabled).toBe(false);
      });
      fireEvent.click(
        screen.getByRole('button', {
          name: /安全回滚到此版本（保留全部已完成进度）/,
        }),
      );
      await waitFor(() => {
        expect(screen.getByRole('tabpanel', { name: '安全确认单' })).toBeTruthy();
        expect(screen.getByRole('status').textContent).toContain('已生成安全回滚确认单');
      });
    });
  });

  describe('8. Real-API Contract Normalization, 422 reasoningDepth Retry & Graceful Degradation', () => {
    const UUID_V4_REGEX =
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

    it('sends reasoningDepth and automatically retries once without reasoningDepth on 422 extra_forbidden', async () => {
      const legacyBackendResponse = {
        goalId: 'goal_legacy_1',
        sourceVersion: 'sv-4',
        solverStatus: 'OPTIMAL',
        solveTimeMs: 21,
        optimalityGap: 0,
        weeklyCapacityMinutes: 300,
        calibrationApplied: true,
        optimismRatio: 1.3,
        weeklyLoad: [
          {
            weekStart: '2027-01-04',
            plannedMinutes: 180,
            capacityMinutes: 300,
            ratio: 0.6,
            level: 'ok',
          },
        ],
        bindingConstraints: [],
        conflict: null,
        variants: [
          {
            key: 'balanced',
            label: '均衡推进',
            summary: '兼容旧版服务端返回',
            estimatedFinishDate: '2027-01-20',
            peakWeeklyMinutes: 180,
            bufferDays: 3,
            riskScore: 28,
            changedTaskCount: 1,
            tasks: [],
          },
        ],
      };

      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              detail: [
                {
                  type: 'extra_forbidden',
                  loc: ['body', 'reasoningDepth'],
                  msg: 'Extra inputs are not permitted',
                },
              ],
            }),
            { status: 422, headers: { 'Content-Type': 'application/json' } },
          ),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify(legacyBackendResponse), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );

      const res = await simulatePareto(
        'goal_legacy_1',
        {
          weeklyAvailableMinutes: 300,
          deadlineShiftDays: 0,
          dailyCapMinutes: 120,
          applyCognitiveCalibration: true,
          relaxedAssumptions: [],
          reasoningDepth: 'deep',
        },
        { demoMode: false },
      );

      expect(fetchSpy).toHaveBeenCalledTimes(2);
      const firstBody = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body)) as Record<
        string,
        unknown
      >;
      const secondBody = JSON.parse(String(fetchSpy.mock.calls[1][1]?.body)) as Record<
        string,
        unknown
      >;
      expect(firstBody.reasoningDepth).toBe('deep');
      expect(secondBody).not.toHaveProperty('reasoningDepth');

      expect(res._degradedFallback).toBeUndefined();
      expect(res.sourceVersion).toBe('sv-4');
      expect(res.verificationTrace?.depth).toBe('deep');
      expect(res.verificationTrace?.roundsRun).toBe(5);
    });

    it('normalizes real backend simulatePareto sprint key, ok level, stageRef, nullable dates, and backend verificationTrace', async () => {
      const realBackendSim = {
        goalId: 'goal_real_1',
        sourceVersion: 'sv-7',
        solverStatus: 'OPTIMAL',
        solveTimeMs: 27,
        optimalityGap: 0,
        weeklyCapacityMinutes: 240,
        calibrationApplied: true,
        optimismRatio: 1.25,
        weeklyLoad: [
          {
            weekStart: '2027-01-04',
            plannedMinutes: 150,
            capacityMinutes: 240,
            ratio: 0.625,
            level: 'ok',
          },
          {
            weekStart: '2027-01-11',
            plannedMinutes: 210,
            capacityMinutes: 240,
            ratio: 0.875,
            level: 'warning',
          },
          {
            weekStart: '2027-01-18',
            plannedMinutes: 280,
            capacityMinutes: 240,
            ratio: 1.17,
            level: 'overload',
          },
        ],
        bindingConstraints: [
          { id: 'bc_1', family: 'weekly_capacity', label: 'W3 超载' },
        ],
        conflict: null,
        verificationTrace: {
          depth: 'balanced',
          roundsRun: 3,
          scoreProgression: [69, 82, 92],
          challengerFindings: [
            {
              round: 1,
              scenario: '周三尖峰压力',
              issue: '单日超出 120m',
              fix: '平移至周六上午',
            },
          ],
          constraintProofs: [
            { rule: 'COMPLETED_IMMUTABLE', status: 'verified', checkedCount: 2 },
          ],
          musSteps: ['硬约束 8 条', '全部可满足'],
        },
        variants: [
          {
            key: 'conservative',
            label: '稳健保底',
            summary: '低峰稳态',
            estimatedFinishDate: '2027-01-30',
            peakWeeklyMinutes: 180,
            bufferDays: 5,
            riskScore: 18,
            changedTaskCount: 1,
            tasks: [],
          },
          {
            key: 'balanced',
            label: '均衡推进',
            summary: '推荐方案',
            estimatedFinishDate: '2027-01-25',
            peakWeeklyMinutes: 220,
            bufferDays: 2,
            riskScore: 34,
            changedTaskCount: 2,
            tasks: [],
          },
          {
            key: 'sprint',
            label: '',
            summary: '前置冲刺',
            estimatedFinishDate: '2027-01-20',
            peakWeeklyMinutes: 260,
            bufferDays: 0,
            riskScore: 68,
            changedTaskCount: 2,
            tasks: [
              {
                taskId: 't_done',
                stageRef: 'stg_be_1',
                title: '已完成基建',
                status: 'COMPLETED',
                oldDueDate: null,
                newDueDate: null,
                oldMinutes: 45,
                newMinutes: 45,
                operation: 'KEEP',
              },
              {
                taskId: 't_unsched',
                stageRef: 'stg_be_2',
                title: '待排期核心冲刺',
                status: 'TODO',
                oldDueDate: null,
                newDueDate: '2027-01-14',
                oldMinutes: 60,
                newMinutes: 90,
                operation: 'UPDATE',
                lockedKeep: false,
              },
            ],
          },
        ],
      };

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify(realBackendSim), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      const res = await simulatePareto(
        'goal_real_1',
        {
          weeklyAvailableMinutes: 240,
          deadlineShiftDays: 0,
          dailyCapMinutes: 120,
          applyCognitiveCalibration: true,
          relaxedAssumptions: [],
        },
        { demoMode: false },
      );

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy.mock.calls[0][0]).toBe('/api/v1/goals/goal_real_1/simulate-pareto');
      expect(res._degradedFallback).toBeUndefined();
      expect(res.weeklyLoad.map((w) => w.level)).toEqual(['safe', 'warning', 'overload']);
      expect(res.verificationTrace?.scoreProgression).toEqual([69, 82, 92]);

      const sprint = res.variants.find((v) => v.key === 'sprint');
      expect(sprint).toBeDefined();
      expect(sprint?.label).toBe('提速冲刺');
      expect(sprint?.tasks[0]).toMatchObject({
        taskId: 't_done',
        stageId: 'stg_be_1',
        oldDueDate: null,
        newDueDate: null,
        lockedKeep: true,
      });
    });

    it('normalizes real ProposalOut (STAGE+TASK diffs, fieldChanges.path, rawCommands) and surfaces 422 NO_EFFECTIVE_CHANGE cleanly', async () => {
      const realProposalOut = {
        proposalId: 'prop_be_901',
        attemptId: 'att_1',
        goalId: 'goal_real_1',
        mode: 'REPLAN',
        status: 'PENDING_REVIEW',
        proposalRevision: 1,
        sourceVersion: 'sv-7',
        summary: '提速冲刺重排提案',
        isStale: false,
        createdAt: '2027-01-02T16:00:00Z',
        updatedAt: '2027-01-02T16:00:00Z',
        confirmation: null,
        diffs: [
          {
            operation: 'KEEP',
            entityType: 'STAGE',
            targetId: 'stg_be_1',
            localRef: null,
            before: { title: '阶段一 · 服务端真实基座', order: 1 },
            after: null,
            fieldChanges: [],
            reason: null,
          },
          {
            operation: 'KEEP',
            entityType: 'TASK',
            targetId: 't_done',
            localRef: null,
            before: {
              title: '已完成基建',
              stageRef: 'stg_be_1',
              status: 'COMPLETED',
              dueDate: '2027-01-05',
              plannedMinutes: 45,
            },
            after: null,
            fieldChanges: [],
            reason: null,
          },
          {
            operation: 'UPDATE',
            entityType: 'TASK',
            targetId: 't_edit',
            localRef: null,
            before: {
              title: '核心求解联调',
              stageRef: 'stg_be_1',
              status: 'TODO',
              dueDate: '2027-01-10',
              plannedMinutes: 60,
            },
            after: {
              title: '核心求解联调',
              stageRef: 'stg_be_1',
              status: 'TODO',
              dueDate: '2027-01-14',
              plannedMinutes: 90,
            },
            fieldChanges: [
              { path: 'dueDate', before: '2027-01-10', after: '2027-01-14' },
              { path: 'plannedMinutes', before: 60, after: 90 },
            ],
            reason: '平滑峰值周负荷',
          },
        ],
      };

      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(JSON.stringify(realProposalOut), {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              error: {
                code: 'INVALID_PROPOSAL',
                message: 'Proposal has no effective change',
                details: {
                  violations: [
                    {
                      path: 'commands',
                      code: 'NO_EFFECTIVE_CHANGE',
                      message: '所选方案与现网正式计划完全一致',
                    },
                  ],
                },
              },
            }),
            { status: 422, headers: { 'Content-Type': 'application/json' } },
          ),
        );

      const proposal = await createProposalFromSimulation(
        'goal_real_1',
        {
          sourceVersion: 'sv-7',
          variantKey: 'aggressive',
          summary: '提速冲刺重排提案',
          tasks: [
            {
              taskId: 't_done',
              stageId: 'stg_be_1',
              title: '已完成基建',
              status: 'COMPLETED',
              oldDueDate: '2027-01-05',
              newDueDate: '2027-01-09',
              oldMinutes: 45,
              newMinutes: 60,
              operation: 'UPDATE',
              lockedKeep: false,
            },
          ],
        },
        { demoMode: false },
      );

      const sentBody = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body)) as {
        variantKey: string;
        tasks: Array<Record<string, unknown>>;
      };
      expect(sentBody.variantKey).toBe('sprint');
      expect(sentBody.tasks[0]).toMatchObject({
        taskId: 't_done',
        operation: 'KEEP',
        lockedKeep: true,
      });
      expect(proposal.diffs).toHaveLength(2);
      expect(proposal.rawCommands).toHaveLength(3);

      await expect(
        createProposalFromSimulation(
          'goal_real_1',
          {
            sourceVersion: 'sv-7',
            variantKey: 'balanced',
            summary: '无变更方案',
            tasks: [],
          },
          { demoMode: false },
        ),
      ).rejects.toMatchObject({
        status: 422,
        code: 'NO_EFFECTIVE_CHANGE',
      });
    });

    it('sends RFC 4122 UUID Idempotency-Key & strict 4-key ConfirmRequest body and polls 202 confirmation', async () => {
      expect(resolveDefaultDemoMode()).toBe(false);
      expect(generateUuidV4()).toMatch(UUID_V4_REGEX);

      const normalized = normalizeProposalOut(
        {
          proposalId: 'prop_strict_confirm',
          goalId: 'goal_real_1',
          status: 'PENDING_REVIEW',
          proposalRevision: 2,
          sourceVersion: 'sv-7',
          summary: '严格确认摘要',
          isStale: false,
          diffs: [
            {
              operation: 'KEEP',
              entityType: 'STAGE',
              targetId: 'stg_1',
              localRef: null,
              before: { title: '阶段一' },
              after: null,
              fieldChanges: [],
              reason: null,
            },
            {
              operation: 'UPDATE',
              entityType: 'TASK',
              targetId: 't_1',
              localRef: null,
              before: { title: '核心任务', stageRef: 'stg_1', status: 'TODO' },
              after: {
                title: '核心任务',
                stageRef: 'stg_1',
                status: 'TODO',
                dueDate: '2027-01-16',
                plannedMinutes: 75,
              },
              fieldChanges: [],
              reason: '顺延缓冲',
            },
          ],
        },
        'goal_real_1',
      );

      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              confirmationId: 'conf_202_poll',
              proposalId: 'prop_strict_confirm',
              status: 'RESULT_PENDING_CHECK',
              retryAfterSeconds: 0.01,
              replayed: false,
              sourceVersion: 'sv-7',
              currentVersion: 'sv-7',
            }),
            { status: 202, headers: { 'Content-Type': 'application/json' } },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              confirmationId: 'conf_202_poll',
              proposalId: 'prop_strict_confirm',
              status: 'APPLIED',
              replayed: false,
              sourceVersion: 'sv-7',
              currentVersion: 'sv-8',
              telemetry: {
                idempotencyMs: 3,
                lockAndCasMs: 14,
                auditMs: 5,
                readbackMs: 8,
                versionBefore: 'sv-7',
                versionAfter: 'sv-8',
                replayed: false,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );

      const result = await confirmProposal(
        normalized.proposalId,
        {
          sourceVersion: 'sv-7',
          proposalRevision: 2,
          forceReplay: true,
        },
        { demoMode: false },
      );

      expect(fetchSpy).toHaveBeenCalledTimes(2);
      const reqHeaders = fetchSpy.mock.calls[0][1]?.headers as Headers;
      expect(reqHeaders.get('Idempotency-Key') ?? '').toMatch(UUID_V4_REGEX);

      const sentBody = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body)) as Record<
        string,
        unknown
      >;
      expect(Object.keys(sentBody).sort()).toEqual([
        'commands',
        'proposalRevision',
        'sourceVersion',
        'summary',
      ]);
      expect(result.status).toBe('APPLIED');
      expect(result.fingerprint).toMatch(/^sha256:[0-9a-f]{32}$/);
    });

    it('renders actionable 422 NO_EFFECTIVE_CHANGE alert and graceful 503 degradation banner with retry', async () => {
      const realSimPayload = {
        goalId: 'goal_real_1',
        sourceVersion: 'sv-7',
        solverStatus: 'OPTIMAL',
        solveTimeMs: 19,
        optimalityGap: 0,
        weeklyCapacityMinutes: 300,
        calibrationApplied: true,
        optimismRatio: 1.38,
        weeklyLoad: [
          {
            weekStart: '2027-01-04',
            plannedMinutes: 120,
            capacityMinutes: 300,
            ratio: 0.4,
            level: 'ok',
          },
        ],
        bindingConstraints: [],
        conflict: null,
        variants: [
          {
            key: 'sprint',
            label: '提速冲刺',
            summary: '测试零改动方案',
            estimatedFinishDate: '2027-01-12',
            peakWeeklyMinutes: 120,
            bufferDays: 1,
            riskScore: 42,
            changedTaskCount: 0,
            tasks: [
              {
                taskId: 't_null_date',
                stageRef: 'stg_1',
                title: '待排期任务',
                status: 'TODO',
                oldDueDate: null,
                newDueDate: null,
                oldMinutes: 60,
                newMinutes: 60,
                operation: 'KEEP',
                lockedKeep: false,
              },
            ],
          },
        ],
      };

      vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/simulate-pareto')) {
          return Promise.resolve(
            new Response(JSON.stringify(realSimPayload), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
          );
        }
        if (url.includes('/proposals/from-simulation')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                error: {
                  code: 'NO_EFFECTIVE_CHANGE',
                  message: 'No effective change',
                  details: {
                    violations: [
                      {
                        path: 'commands',
                        code: 'NO_EFFECTIVE_CHANGE',
                        message: 'No effective change',
                      },
                    ],
                  },
                },
              }),
              { status: 422, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        return Promise.resolve(
          new Response(JSON.stringify({ items: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      });

      const onProposalCreated = vi.fn();
      render(
        <ChronoSimSandbox
          goalId="goal_real_1"
          goals={[]}
          demoMode={false}
          onProposalCreated={onProposalCreated}
        />,
      );

      await waitFor(() => {
        expect(screen.getAllByText('提速冲刺').length).toBeGreaterThan(0);
      });
      fireEvent.click(screen.getByRole('button', { name: /锁定此方案生成确认单/ }));
      const alertBanner = await screen.findByRole('alert');
      expect(alertBanner.textContent).toContain('该方案与当前正式计划无实质差异');
      expect(onProposalCreated).not.toHaveBeenCalled();

      cleanup();
      vi.restoreAllMocks();

      // Graceful 503 degradation with retry
      let simAttempts = 0;
      vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/simulate-pareto')) {
          simAttempts += 1;
          return Promise.resolve(
            new Response('Service Unavailable', { status: 503 }),
          );
        }
        return Promise.resolve(
          new Response(JSON.stringify({ items: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      });

      render(
        <ChronoSimSandbox
          goalId="goal_real_offline"
          goals={[]}
          demoMode={false}
        />,
      );
      const simBanner = await screen.findByRole('status');
      expect(simBanner.textContent).toContain('实时服务暂不可达');
      fireEvent.click(within(simBanner).getByRole('button', { name: /重试连接/ }));
      await waitFor(() => {
        expect(simAttempts).toBe(2);
      });

      cleanup();

      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
      render(<AuditTimelineScrubber goalId="goal_real_offline" demoMode={false} />);
      const timelineBanner = await screen.findByRole('status');
      expect(timelineBanner.textContent).toContain('实时服务暂不可达');
      expect(screen.getByLabelText('计划版本时间轴滑轨')).toBeTruthy();
    });
  });
});
