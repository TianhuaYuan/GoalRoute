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
  GlassboxConflictError,
  GlassboxStudioPanel,
  GlassboxValidationError,
  confirmProposal,
  createCompletedDemoState,
  createInitialGlassboxState,
  createProposalFromSimulation,
  createRollbackProposal,
  generateUuidV4,
  getDefaultDemoProposal,
  getGoalTimeline,
  getRebasePreview,
  getTimelineSnapshot,
  glassboxEventReducer,
  normalizeProposalOut,
  resetGlassboxDemoCache,
  resolveDefaultDemoMode,
  simulateLocalPareto,
  simulatePareto,
} from './index';
import type { GoalRouteCustomEvent, VerificationTrace } from './types';

const FORBIDDEN_EMOJI_RE = /[🧠⏱️🛡️🎞️🧪⚡🔒🔁✨★]/u;

describe('F2 Glassbox Neuro-Symbolic Studio (Round 3 De-AI + §6.1 + Real API)', () => {
  beforeEach(() => {
    resetGlassboxDemoCache();
    document.documentElement.dataset.xray = 'false';
    document.documentElement.dataset.theme = 'dark';
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    document.documentElement.dataset.xray = 'false';
  });

  describe('1. AG-UI 6 Custom Events Reducer (glassboxEventReducer)', () => {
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
                label: '已完成任务强锁',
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
            title: '待审提案变更摘要',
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

  describe('2. Deterministic Local Math, MUS, Idempotency & Timeline Engine (api.ts)', () => {
    it('computes 3 Pareto variants with §6.1 verificationTrace, triggers MUS under stress, and recovers on relaxation', () => {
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
      expect(['sprint', 'aggressive']).toContain(third.key);
      expect(cons.riskScore).toBeLessThan(third.riskScore);
      expect(cons.peakWeeklyMinutes).toBeLessThan(third.peakWeeklyMinutes);

      // Every COMPLETED task must stay locked KEEP
      for (const variant of normal.variants) {
        const completedTasks = variant.tasks.filter((t) => t.status === 'COMPLETED');
        expect(completedTasks.length).toBeGreaterThan(0);
        for (const task of completedTasks) {
          expect(task.operation).toBe('KEEP');
          expect(task.lockedKeep).toBe(true);
        }
      }

      // Stress test -> INFEASIBLE with 3-item MUS + 3 counterfactuals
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

      // Relaxing one MUS assumption recovers cleanly to OPTIMAL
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

  describe('3. De-AI Studio Shell, Zero Emojis, §6.1 Reasoning Depth & ⇧X X-Ray Glass Hood', () => {
    it('renders zero Emojis across all 4 tabs and removes the duplicate theme switcher inside Studio', async () => {
      const { container } = render(
        <GlassboxStudioPanel goalId="goal_python_8w" demoMode />,
      );

      // Zero duplicate theme switcher inside Studio
      expect(screen.queryByRole('button', { name: '曜石暗色' })).toBeNull();
      expect(screen.queryByRole('button', { name: '明亮浅色' })).toBeNull();
      expect(screen.queryByRole('button', { name: '跟随主站' })).toBeNull();

      // Verify all 4 calm Chinese tabs
      const studioTablist = screen.getByRole('tablist', { name: '推演工作台视图切换' });
      const tabs = within(studioTablist).getAllByRole('tab');
      expect(tabs).toHaveLength(4);
      expect(FORBIDDEN_EMOJI_RE.test(container.textContent ?? '')).toBe(false);

      // Walk through all 4 tabs and verify ZERO Emojis anywhere
      fireEvent.click(screen.getByRole('tab', { name: /排期推演沙盘/ }));
      await waitFor(() => {
        expect(screen.getAllByText('均衡推荐').length).toBeGreaterThan(0);
      });
      expect(FORBIDDEN_EMOJI_RE.test(container.textContent ?? '')).toBe(false);

      fireEvent.click(screen.getByRole('tab', { name: /变更确认/ }));
      await waitFor(() => {
        expect(screen.getByRole('tabpanel', { name: '变更确认' })).toBeTruthy();
        expect(screen.getByLabelText('变更明细列表')).toBeTruthy();
      });
      expect(FORBIDDEN_EMOJI_RE.test(container.textContent ?? '')).toBe(false);

      fireEvent.click(screen.getByRole('tab', { name: /历史版本时光机/ }));
      await waitFor(() => {
        expect(screen.getByLabelText('计划版本时间轴滑轨')).toBeTruthy();
      });
      expect(FORBIDDEN_EMOJI_RE.test(container.textContent ?? '')).toBe(false);
    });

    it('switches §6.1 reasoningDepth (极速 / 均衡 / 深度推演) with single-source score progression consistency', () => {
      const completedState = createCompletedDemoState();
      const onDepthChange = vi.fn();

      const { rerender } = render(
        <div>
          <CognitiveTopologyCanvas
            state={completedState}
            selectedStepKey="cpsat_solve"
            xray={false}
          />
          <CriticArenaPanel
            state={completedState}
            reasoningDepth="balanced"
            onReasoningDepthChange={onDepthChange}
            xray={false}
          />
        </div>,
      );

      // 6 calm Chinese topology steps + bottom-left controls
      expect(screen.getAllByText('读取当前计划').length).toBeGreaterThan(0);
      expect(screen.getAllByText('校准历史节奏').length).toBeGreaterThan(0);
      expect(screen.getAllByText('生成候选排程').length).toBeGreaterThan(0);
      expect(screen.getAllByText('校验时间与依赖').length).toBeGreaterThan(0);
      expect(screen.getAllByText('红蓝对抗自检').length).toBeGreaterThan(0);
      expect(screen.getAllByText('整理待确认变更').length).toBeGreaterThan(0);
      expect(screen.getByRole('group', { name: '画布缩放控制' })).toBeTruthy();
      expect(screen.getByRole('img', { name: '红蓝审稿五维质量雷达图' })).toBeTruthy();

      const depthGroup = screen.getByRole('radiogroup', { name: 'AI 思考深度' });
      expect(within(depthGroup).getByRole('radio', { name: '极速' })).toBeTruthy();
      expect(within(depthGroup).getByRole('radio', { name: '均衡' })).toBeTruthy();
      expect(within(depthGroup).getByRole('radio', { name: '深度推演' })).toBeTruthy();

      // Switch to 深度推演
      fireEvent.click(within(depthGroup).getByRole('radio', { name: '深度推演' }));
      expect(onDepthChange).toHaveBeenCalledWith('deep');

      // Verify custom single-source verificationTrace drives headline & progression curve identically
      const customTrace: VerificationTrace = {
        depth: 'deep',
        roundsRun: 3,
        scoreProgression: [70, 83, 95],
        challengerFindings: [
          {
            round: 1,
            scenario: '周三容量尖峰',
            issue: '单日投入达到 150 分钟上限',
            fix: '拆分并平移 45 分钟至周六上午',
          },
        ],
        constraintProofs: [
          { rule: 'COMPLETED_IMMUTABLE', status: 'verified', checkedCount: 3 },
        ],
        musSteps: ['初始硬约束 12 条', '二分删减至 5 条', '收敛最小冲突核 3 条'],
      };

      rerender(
        <CriticArenaPanel
          state={completedState}
          reasoningDepth="deep"
          verificationTrace={customTrace}
          xray={false}
        />,
      );

      expect(screen.getByTestId('critic-headline-score').textContent).toContain('70 → 95 分');
      expect(
        screen.getByRole('img', { name: '评分跃迁曲线：70 到 83 到 95 分' }),
      ).toBeTruthy();
      expect(screen.getByText('周三容量尖峰')).toBeTruthy();
      expect(screen.queryByTestId('critic-xray-proofs')).toBeNull();
    });

    it('toggles ⇧X / data-xray="true" to reveal constraintProofs, musSteps, and 4-stage telemetry', async () => {
      render(<GlassboxStudioPanel goalId="goal_python_8w" demoMode />);

      const studioRoot = screen.getByTestId('glassbox-studio-root');
      expect(studioRoot.getAttribute('data-xray')).toBe('false');
      expect(screen.queryByTestId('critic-xray-proofs')).toBeNull();

      // Press Shift+X to open X-Ray glass hood
      fireEvent.keyDown(window, { key: 'X', shiftKey: true });
      await waitFor(() => {
        expect(document.documentElement.dataset.xray).toBe('true');
        expect(studioRoot.getAttribute('data-xray')).toBe('true');
      });

      const xrayProofs = await screen.findByTestId('critic-xray-proofs');
      expect(xrayProofs.textContent).toContain('COMPLETED_IMMUTABLE');
      expect(xrayProofs.textContent).toContain('数学约束证明轨迹');
      expect(xrayProofs.textContent).toContain('约束收敛步序');

      // Switch to ChronoSim -> X-Ray telemetry panel reveals CP-SAT & constraintProofs
      fireEvent.click(screen.getByRole('tab', { name: /排期推演沙盘/ }));
      const simXray = await screen.findByTestId('chronosim-xray-telemetry');
      expect(simXray.textContent).toContain('solveTimeMs:');
      expect(simXray.textContent).toContain('constraintProofs:');

      // Switch to Diff Vault -> 4-stage transaction lock microscope reveals immediately in X-Ray
      fireEvent.click(screen.getByRole('tab', { name: /变更确认/ }));
      const microscope = await screen.findByLabelText('4 阶段事务落锁显微镜');
      expect(microscope.textContent).toContain('幂等校验');
      expect(microscope.textContent).toContain('行锁 CAS');
      expect(microscope.textContent).toContain('审计写入');
      expect(microscope.textContent).toContain('读回确认');

      // External data-xray mutation closes X-Ray via MutationObserver
      document.documentElement.dataset.xray = 'false';
      await waitFor(() => {
        expect(studioRoot.getAttribute('data-xray')).toBe('false');
      });
    });
  });

  describe('4. 21st.dev Effort Slider, Easter Egg ② Crimson Causal Lines & Unblock Recovery', () => {
    it('renders Effort Slider ticks/bubbles, triggers crimson causal MUS graph, recovers via 一键帮我解套, and emits proposal', async () => {
      const onProposalCreated = vi.fn();
      const { container } = render(
        <ChronoSimSandbox
          goalId="goal_python_8w"
          demoMode
          onProposalCreated={onProposalCreated}
        />,
      );

      await waitFor(() => {
        expect(screen.getAllByText('稳健保底').length).toBeGreaterThan(0);
        expect(screen.getAllByText('均衡推荐').length).toBeGreaterThan(0);
        expect(screen.getAllByText('提速冲刺').length).toBeGreaterThan(0);
      });

      // Verify 21st.dev Effort Slider ticks & floating bubbles
      expect(container.querySelectorAll('.gb-effort-slider').length).toBe(3);
      expect(container.querySelectorAll('.gb-effort-ticks').length).toBe(3);
      expect(container.querySelectorAll('.gb-effort-bubble').length).toBe(3);
      expect(screen.getByRole('img', { name: '帕累托前沿权衡图' })).toBeTruthy();

      // Trigger MUS conflict via 模拟超载冲突
      fireEvent.click(screen.getByRole('button', { name: /模拟超载冲突/ }));

      const xrayPanel = await screen.findByTestId('conflict-mus-xray');
      expect(xrayPanel.textContent).toContain('冲突透视：为什么排不下');
      expect(
        within(xrayPanel).getByRole('img', { name: '任务与约束冲突因果连线图' }),
      ).toBeTruthy();
      expect(xrayPanel.querySelectorAll('[data-causal-edge]').length).toBeGreaterThan(0);
      expect(within(xrayPanel).getAllByRole('switch')).toHaveLength(3);

      // Apply Counterfactual via 一键帮我解套 -> recovers back to feasible Pareto schedule
      const unblockButtons = within(xrayPanel).getAllByRole('button', {
        name: /一键帮我解套/,
      });
      expect(unblockButtons.length).toBeGreaterThanOrEqual(3);
      fireEvent.click(unblockButtons[0]);

      await waitFor(() => {
        expect(screen.queryByTestId('conflict-mus-xray')).toBeNull();
        expect(screen.getAllByText('均衡推荐').length).toBeGreaterThan(0);
      });

      // Lock selected plan with mist-white CTA 锁定该方案
      fireEvent.click(screen.getByRole('button', { name: /锁定该方案/ }));
      await waitFor(() => {
        expect(onProposalCreated).toHaveBeenCalledTimes(1);
      });
      const created = onProposalCreated.mock.calls[0][0];
      expect(created.goalId).toBe('goal_python_8w');
      expect(created.status).toBe('PENDING_REVIEW');
    });

    it('renders ConflictMusXray X-Ray proof steps when xray is enabled', () => {
      const stressed = simulateLocalPareto('goal_python_8w', {
        weeklyAvailableMinutes: 150,
        deadlineShiftDays: -7,
        dailyCapMinutes: 120,
        applyCognitiveCalibration: true,
        relaxedAssumptions: [],
      });
      render(
        <ConflictMusXray
          conflict={stressed.conflict!}
          relaxedAssumptions={[]}
          onToggleRelax={vi.fn()}
          onApplyCounterfactual={vi.fn()}
          musSteps={['初始硬约束 12 条', '二分删减至 5 条', '收敛最小冲突核 3 条']}
          xray
        />,
      );

      expect(screen.getByText('MUS 最小不可满足核证明步')).toBeTruthy();
      expect(screen.getByText('收敛最小冲突核 3 条')).toBeTruthy();
    });
  });

  describe('5. AtomicDiffVault (Zero Fake Python Leak, Incident Guardrail Bar, 44px Rows & X-Ray Telemetry)', () => {
    it('renders clean empty state with ZERO fake Python Poetry tasks when demoMode=false and proposal=null', () => {
      const onNavigateTab = vi.fn();
      const { container } = render(
        <AtomicDiffVault
          goalId="goal_real_empty"
          demoMode={false}
          proposal={null}
          onNavigateTab={onNavigateTab}
        />,
      );

      expect(screen.getByText('暂无待确认的变更提案')).toBeTruthy();
      expect(container.textContent).not.toMatch(/Python|Poetry|prop_gb_demo_01/i);
      expect(FORBIDDEN_EMOJI_RE.test(container.textContent ?? '')).toBe(false);

      fireEvent.click(screen.getByRole('button', { name: /前往排期推演沙盘/ }));
      expect(onNavigateTab).toHaveBeenCalledWith('chronosim');

      fireEvent.click(screen.getByRole('button', { name: /查看历史版本时光机/ }));
      expect(onNavigateTab).toHaveBeenCalledWith('timeline');
    });

    it('supports single-row expandable guardrail bar, 44px diff rows, L3 block/repair, 409 rebase & X-Ray telemetry replay', async () => {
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

      expect(FORBIDDEN_EMOJI_RE.test(container.textContent ?? '')).toBe(false);

      // Collapsed single-row guardrail bar -> click 展开规则 to expand 6 checks
      expect(screen.getByText('全部 6 项安全校验已通过')).toBeTruthy();
      expect(screen.queryByText('禁删保护红线')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: /展开规则/ }));
      expect(screen.getByText('禁删保护红线')).toBeTruthy();

      // 44px compact comparison rows with monochrome Lock badge
      const diffList = screen.getByLabelText('变更明细列表');
      expect(diffList.querySelectorAll('li').length).toBeGreaterThan(0);
      expect(within(diffList).getAllByText('已完成锁定').length).toBeGreaterThan(0);

      // Before confirm & xray=false -> 4-stage microscope hidden
      expect(screen.queryByLabelText('4 阶段事务落锁显微镜')).toBeNull();

      // Simulate L3 security block -> Confirm button disabled & bar turns blocked
      fireEvent.click(screen.getByRole('button', { name: /演练安全拦截/ }));
      expect(screen.getByText(/拦截：存在违规变更，无法提交/)).toBeTruthy();
      const confirmBtn = screen.getByRole('button', { name: /确认并应用变更/ });
      expect((confirmBtn as HTMLButtonElement).disabled).toBe(true);

      // Repair violation -> Confirm button enabled again
      fireEvent.click(screen.getByRole('button', { name: /一键修复违规/ }));
      expect((confirmBtn as HTMLButtonElement).disabled).toBe(false);

      // Trigger 409 version conflict -> 3-way rebase drawer with human labels
      fireEvent.click(screen.getByRole('button', { name: /演练版本冲突/ }));
      const rebaseDrawer = await screen.findByLabelText('版本冲突合并');
      expect(within(rebaseDrawer).getAllByText(/保留当前版本/).length).toBeGreaterThan(0);
      expect(within(rebaseDrawer).getAllByText(/采用新提案/).length).toBeGreaterThan(0);

      fireEvent.click(
        within(rebaseDrawer).getByRole('button', { name: /应用合并并更新提案/ }),
      );
      await waitFor(() => {
        expect(screen.queryByLabelText('版本冲突合并')).toBeNull();
      });
      expect(onProposalUpdated).toHaveBeenCalled();
      const latestUpdated =
        onProposalUpdated.mock.calls[onProposalUpdated.mock.calls.length - 1][0];
      expect(latestUpdated.proposalRevision).toBeGreaterThanOrEqual(2);
      expect(latestUpdated.sourceVersion).toBe('sv-6');

      // Confirm Apply -> reveals 4-stage transaction lock microscope
      fireEvent.click(screen.getByRole('button', { name: /确认并应用变更/ }));
      const microscope = await screen.findByLabelText('4 阶段事务落锁显微镜');
      expect(onConfirmed).toHaveBeenCalledTimes(1);
      expect(within(microscope).getByText(/replayed: false/)).toBeTruthy();

      // Enable X-Ray -> reveals Idempotency-Key, Fingerprint, and 重放幂等校验 button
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

      fireEvent.click(screen.getByRole('button', { name: /重放幂等校验/ }));
      await waitFor(() => {
        expect(screen.getByText(/replayed: true/)).toBeTruthy();
      });
    });
  });

  describe('6. AuditTimelineScrubber (Minimal Rail, Real Frame Count Sync & Studio Wiring)', () => {
    it('syncs Timeline Rail exactly to real backend frames.length (e.g. 2 frames -> 共 2 个版本)', async () => {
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

      const { container } = render(
        <AuditTimelineScrubber goalId="goal_real_2f" demoMode={false} xray />,
      );

      expect(await screen.findByText('共 2 个版本 · 当前 sv-2')).toBeTruthy();
      const nodeList = screen.getByRole('list', { name: '历史版本节点列表' });
      expect(within(nodeList).getAllByRole('listitem')).toHaveLength(2);
      // X-Ray shows raw actor & sourceVersion
      expect(screen.getByText('CONFIRMATION')).toBeTruthy();
      expect(FORBIDDEN_EMOJI_RE.test(container.textContent ?? '')).toBe(false);
    });

    it('scrubs historical snapshots, generates safe rollback preserving COMPLETED tasks, and wires Studio handoffs', async () => {
      const onRollbackProposalCreated = vi.fn();
      render(
        <AuditTimelineScrubber
          goalId="goal_python_8w"
          demoMode
          onRollbackProposalCreated={onRollbackProposalCreated}
        />,
      );

      const scrubber = await screen.findByLabelText('计划版本时间轴滑轨');
      const rollbackBtn = screen.getByRole('button', {
        name: /安全回滚到此版本（保留全部已完成任务）/,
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
      const rollbackProp = onRollbackProposalCreated.mock.calls[0][0];
      expect(
        rollbackProp.diffs
          .filter((d: { status: string }) => d.status === 'COMPLETED')
          .every(
            (d: { operation: string; lockedKeep: boolean }) =>
              d.operation === 'KEEP' && d.lockedKeep,
          ),
      ).toBe(true);

      cleanup();

      // Verify full Studio cross-tab handoffs (ChronoSim -> Diff Vault & Timeline -> Diff Vault)
      render(<GlassboxStudioPanel goalId="goal_python_8w" demoMode />);

      fireEvent.click(screen.getByRole('tab', { name: /排期推演沙盘/ }));
      await waitFor(() => {
        const lockBtn = screen.getByRole('button', {
          name: /锁定该方案/,
        }) as HTMLButtonElement;
        expect(lockBtn.disabled).toBe(false);
      });
      fireEvent.click(screen.getByRole('button', { name: /锁定该方案/ }));
      await waitFor(() => {
        expect(screen.getByRole('tabpanel', { name: '变更确认' })).toBeTruthy();
        expect(screen.getByRole('status').textContent).toContain('已生成待确认排程变更');
      });

      fireEvent.click(screen.getByRole('tab', { name: /历史版本时光机/ }));
      const studioScrubber = await screen.findByLabelText('计划版本时间轴滑轨');
      fireEvent.change(studioScrubber, { target: { value: '1' } });
      await waitFor(() => {
        const btn = screen.getByRole('button', {
          name: /安全回滚到此版本（保留全部已完成任务）/,
        }) as HTMLButtonElement;
        expect(btn.disabled).toBe(false);
      });
      fireEvent.click(
        screen.getByRole('button', {
          name: /安全回滚到此版本（保留全部已完成任务）/,
        }),
      );
      await waitFor(() => {
        expect(screen.getByRole('tabpanel', { name: '变更确认' })).toBeTruthy();
        expect(screen.getByRole('status').textContent).toContain('已生成安全回滚提案');
      });
    });
  });

  describe('7. Round 2 & Round 3 Real-API Contract Normalization, 422 reasoningDepth Retry & Graceful Degradation', () => {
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
            label: '均衡推荐',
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
            label: '均衡推荐',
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
      expect(sprint?.tasks[1]).toMatchObject({
        taskId: 't_unsched',
        stageId: 'stg_be_2',
        oldDueDate: null,
        newDueDate: '2027-01-14',
        operation: 'UPDATE',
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
          {
            operation: 'CREATE',
            entityType: 'TASK',
            targetId: null,
            localRef: 'tmp_micro_1',
            before: null,
            after: {
              title: '新增破冰微步',
              stageRef: 'stg_be_1',
              status: 'TODO',
              dueDate: '2027-01-09',
              plannedMinutes: 15,
            },
            fieldChanges: [],
            reason: '降低启动摩擦',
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
            {
              taskId: 't_edit',
              stageId: 'stg_be_1',
              title: '核心求解联调',
              status: 'TODO',
              oldDueDate: null,
              newDueDate: '2027-01-14',
              oldMinutes: 60,
              newMinutes: 90,
              operation: 'ADD',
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
        newDueDate: '2027-01-05',
        newMinutes: 45,
      });

      expect(proposal._degradedFallback).toBeUndefined();
      expect(proposal.proposalId).toBe('prop_be_901');
      expect(proposal.rawCommands).toHaveLength(4);
      expect(proposal.diffs).toHaveLength(3);
      expect(proposal.diffs[1].fieldChanges).toEqual([
        { field: 'dueDate', label: '截止日期', before: '2027-01-10', after: '2027-01-14' },
        { field: 'plannedMinutes', label: '计划时长', before: 60, after: 90 },
      ]);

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
      const sentIdemKey = reqHeaders.get('Idempotency-Key') ?? '';
      expect(sentIdemKey).toMatch(UUID_V4_REGEX);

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
      expect(sentBody).not.toHaveProperty('idempotencyKey');
      expect(sentBody).not.toHaveProperty('forceReplay');
      expect(sentBody).not.toHaveProperty('simulateConflict409');
      expect(result.status).toBe('APPLIED');
      expect(result.fingerprint).toMatch(/^sha256:[0-9a-f]{32}$/);
    });

    it('normalizes real getTimelineSnapshot (stageRef -> stageId), getRebasePreview, and rollback ProposalOut', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              goalId: 'goal_real_1',
              revision: 8,
              sourceVersion: 'sv-8',
              stages: [{ stageId: 'stg_be_1', title: '阶段一 · 现网阶段', order: 1 }],
              tasks: [
                {
                  taskId: 't_81',
                  stageRef: 'stg_be_1',
                  title: '无截止日期任务',
                  status: 'IN_PROGRESS',
                  dueDate: null,
                  plannedMinutes: 45,
                  priority: 'HIGH',
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              proposalId: 'prop_rebase_1',
              baseVersion: 'sv-7',
              currentVersion: 'sv-8',
              autoApplicable: [
                {
                  entityType: 'TASK',
                  operation: 'UPDATE',
                  taskId: 't_5',
                  stageId: null,
                  localRef: null,
                  field: 'dueDate',
                  baseValue: '2027-01-10',
                  currentValue: '2027-01-10',
                  proposalValue: '2027-01-15',
                  reason: null,
                },
              ],
              conflicts: [
                {
                  taskId: 't_3',
                  field: 'plannedMinutes',
                  baseValue: 90,
                  currentValue: 120,
                  proposalValue: null,
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              proposalId: 'prop_rb_real',
              goalId: 'goal_real_1',
              status: 'PENDING_REVIEW',
              proposalRevision: 1,
              sourceVersion: 'sv-8',
              summary: '回滚至 sv-2',
              isStale: false,
              diffs: [
                {
                  operation: 'KEEP',
                  entityType: 'STAGE',
                  targetId: 'stg_be_1',
                  localRef: null,
                  before: { title: '阶段一 · 现网阶段' },
                  after: null,
                  fieldChanges: [],
                  reason: null,
                },
                {
                  operation: 'KEEP',
                  entityType: 'TASK',
                  targetId: 't_completed',
                  localRef: null,
                  before: {
                    title: '已完成里程碑',
                    stageRef: 'stg_be_1',
                    status: 'COMPLETED',
                    dueDate: '2027-01-05',
                    plannedMinutes: 60,
                  },
                  after: null,
                  fieldChanges: [],
                  reason: null,
                },
              ],
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } },
          ),
        );

      const snap = await getTimelineSnapshot('goal_real_1', 8, { demoMode: false });
      expect(fetchSpy.mock.calls[0][0]).toBe('/api/v1/goals/goal_real_1/timeline/8');
      expect(snap.tasks[0]).toMatchObject({
        taskId: 't_81',
        stageId: 'stg_be_1',
        dueDate: '',
      });

      const rebase = await getRebasePreview('prop_rebase_1', { demoMode: false });
      expect(rebase.conflicts[0]).toEqual({
        taskId: 't_3',
        taskTitle: undefined,
        field: 'plannedMinutes',
        baseValue: '90',
        currentValue: '120',
        proposalValue: '—',
      });

      const rbProposal = await createRollbackProposal('goal_real_1', 2, { demoMode: false });
      expect(rbProposal.proposalId).toBe('prop_rb_real');
      expect(rbProposal.diffs[0]).toMatchObject({
        taskId: 't_completed',
        operation: 'KEEP',
        lockedKeep: true,
      });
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

      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(JSON.stringify(realSimPayload), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
        .mockResolvedValueOnce(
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

      const onProposalCreated = vi.fn();
      render(
        <ChronoSimSandbox
          goalId="goal_real_1"
          demoMode={false}
          onProposalCreated={onProposalCreated}
        />,
      );

      await waitFor(() => {
        expect(screen.getAllByText('提速冲刺').length).toBeGreaterThan(0);
      });
      fireEvent.click(screen.getByRole('button', { name: /锁定该方案/ }));
      const alertBanner = await screen.findByRole('alert');
      expect(alertBanner.textContent).toContain('该方案与当前正式计划无实质差异');
      expect(onProposalCreated).not.toHaveBeenCalled();

      cleanup();
      vi.restoreAllMocks();

      // Graceful 503 degradation with retry
      const retrySpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(new Response('Service Unavailable', { status: 503 }))
        .mockResolvedValueOnce(new Response('Service Unavailable', { status: 503 }));

      render(<ChronoSimSandbox goalId="goal_real_offline" demoMode={false} />);
      const simBanner = await screen.findByRole('status');
      expect(simBanner.textContent).toContain('实时接口暂不可达，已优雅回退至演示数据');
      fireEvent.click(within(simBanner).getByRole('button', { name: /重试连接/ }));
      await waitFor(() => {
        expect(retrySpy).toHaveBeenCalledTimes(2);
      });

      cleanup();

      // Verify AuditTimelineScrubber also degrades gracefully
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
      render(<AuditTimelineScrubber goalId="goal_real_offline" demoMode={false} />);
      const timelineBanner = await screen.findByRole('status');
      expect(timelineBanner.textContent).toContain('实时接口暂不可达，已优雅回退至演示数据');
      expect(screen.getByLabelText('计划版本时间轴滑轨')).toBeTruthy();
    });
  });
});
