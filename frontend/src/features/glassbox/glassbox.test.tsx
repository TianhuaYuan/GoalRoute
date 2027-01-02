import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  AtomicDiffVault,
  AuditTimelineScrubber,
  COGNITIVE_STEP_ORDER,
  ChronoSimSandbox,
  CognitiveTopologyCanvas,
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
import type { GoalRouteCustomEvent } from './types';

describe('F2 Glassbox Neuro-Symbolic Studio', () => {
  beforeEach(() => {
    resetGlassboxDemoCache();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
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
            label: '快照读取',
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
              { memoryId: 'mem_2', kind: 'LESSON', content: '异步任务预估常偏乐观 ×1.38' },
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
                scenario: 'W2 过载压测',
                score: 56,
                vulnerability: '第 2 周规划工时 126% 突破上限',
                minimumChange: '拆分 180m 大任务并后移次要项',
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
                label: '已完成强锁',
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

    it('folds DEMO_REPLAY_SEQUENCE into a complete 2-round adversarial approval state', () => {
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
    it('computes 3 Pareto variants, triggers real INFEASIBLE MUS under stress, and recovers on relaxation', () => {
      const normal = simulateLocalPareto('goal_python_8w', {
        weeklyAvailableMinutes: 300,
        deadlineShiftDays: 0,
        dailyCapMinutes: 120,
        applyCognitiveCalibration: true,
        relaxedAssumptions: [],
      });

      expect(normal.solverStatus).not.toBe('INFEASIBLE');
      expect(normal.optimismRatio).toBe(1.38);
      expect(normal.conflict).toBeNull();
      expect(normal.variants).toHaveLength(3);
      expect(normal.weeklyLoad).toHaveLength(4);

      const [cons, bal, agg] = normal.variants;
      expect(cons.key).toBe('conservative');
      expect(bal.key).toBe('balanced');
      expect(agg.key).toBe('aggressive');
      expect(cons.riskScore).toBeLessThan(agg.riskScore);
      expect(cons.peakWeeklyMinutes).toBeLessThan(agg.peakWeeklyMinutes);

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

      const rollbackProposal = await createRollbackProposal('goal_python_8w', 2, { demoMode: true });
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

    it('calls /api/v1 endpoints when demoMode is false, falls back smoothly on 404, and preserves 409 errors', async () => {
      // vitest.config.ts pins __DATA_SOURCE__ to 'api', so default demo mode resolves to false
      expect(resolveDefaultDemoMode()).toBe(false);

      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(new Response(JSON.stringify({ detail: 'Not Found' }), { status: 404 }))
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ code: 'SOURCE_VERSION_CONFLICT', message: 'version drifted' }),
            { status: 409, headers: { 'Content-Type': 'application/json' } },
          ),
        );

      const simResult = await simulatePareto(
        'goal_python_8w',
        {
          weeklyAvailableMinutes: 300,
          deadlineShiftDays: 0,
          dailyCapMinutes: 120,
          applyCognitiveCalibration: true,
          relaxedAssumptions: [],
        },
        { demoMode: false },
      );

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy.mock.calls[0][0]).toBe('/api/v1/goals/goal_python_8w/simulate-pareto');
      expect(fetchSpy.mock.calls[0][1]?.credentials).toBe('include');
      expect(simResult.variants).toHaveLength(3);
      expect(simResult.solverStatus).not.toBe('INFEASIBLE');

      // HTTP 409 on confirm must throw GlassboxConflictError rather than falling back
      await expect(
        confirmProposal(
          'prop_api_409',
          {
            sourceVersion: 'sv-5',
            proposalRevision: 1,
            idempotencyKey: 'idem_http_409',
          },
          { demoMode: false },
        ),
      ).rejects.toBeInstanceOf(GlassboxConflictError);

      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(fetchSpy.mock.calls[1][0]).toBe('/api/v1/proposals/prop_api_409/confirm');
      const headers = fetchSpy.mock.calls[1][1]?.headers as Headers;
      expect(headers.get('Idempotency-Key')).toBe('idem_http_409');
    });
  });

  describe('3. CognitiveTopologyCanvas & CriticArenaPanel', () => {
    it('renders all 6 cognitive steps, inspects selected node telemetry, and renders Critic radar & findings', () => {
      const completedState = createCompletedDemoState();
      const onSelectStep = vi.fn();

      render(
        <div>
          <CognitiveTopologyCanvas
            state={completedState}
            selectedStepKey="cpsat_solve"
            onSelectStep={onSelectStep}
          />
          <CriticArenaPanel state={completedState} />
        </div>,
      );

      // All 6 node labels present
      expect(screen.getAllByText('快照读取').length).toBeGreaterThan(0);
      expect(screen.getAllByText('记忆校准').length).toBeGreaterThan(0);
      expect(screen.getAllByText('LLM 草案').length).toBeGreaterThan(0);
      expect(screen.getAllByText('CP-SAT 求解').length).toBeGreaterThan(0);
      expect(screen.getAllByText('红蓝 Critic 审稿').length).toBeGreaterThan(0);
      expect(screen.getAllByText('提案暂存').length).toBeGreaterThan(0);

      // Inspector & Radar chart regions
      expect(screen.getByLabelText('节点遥测透视器')).toBeTruthy();
      expect(screen.getByRole('img', { name: '红蓝审稿五维质量雷达图' })).toBeTruthy();
      expect(screen.getByLabelText('审稿轮次切换')).toBeTruthy();
    });
  });

  describe('4. ChronoSimSandbox & ConflictMusXray', () => {
    it('runs Pareto simulation, triggers MUS X-Ray on stress test, recovers via counterfactual, and emits proposal', async () => {
      const onProposalCreated = vi.fn();
      render(
        <ChronoSimSandbox
          goalId="goal_python_8w"
          demoMode
          onProposalCreated={onProposalCreated}
        />,
      );

      await waitFor(() => {
        expect(screen.getAllByText('稳健保底').length).toBeGreaterThan(0);
        expect(screen.getAllByText('均衡推进').length).toBeGreaterThan(0);
        expect(screen.getAllByText('极限冲刺').length).toBeGreaterThan(0);
      });

      expect(screen.getByRole('img', { name: '帕累托前沿权衡图' })).toBeTruthy();

      // Trigger MUS conflict via 1-click stress test
      fireEvent.click(screen.getByRole('button', { name: /一键压测触发 MUS 冲突/ }));

      const xrayPanel = await screen.findByLabelText('MUS 最小冲突核 X-Ray 诊断仪');
      expect(xrayPanel).toBeTruthy();
      const switches = within(xrayPanel).getAllByRole('switch');
      expect(switches).toHaveLength(3);

      // Apply Counterfactual A to recover to OPTIMAL
      const unblockButtons = within(xrayPanel).getAllByRole('button', { name: /一键解套/ });
      expect(unblockButtons.length).toBeGreaterThanOrEqual(3);
      fireEvent.click(unblockButtons[0]);

      await waitFor(() => {
        expect(screen.queryByLabelText('MUS 最小冲突核 X-Ray 诊断仪')).toBeNull();
        expect(screen.getAllByText('均衡推进').length).toBeGreaterThan(0);
      });

      // Lock selected plan to generate proposal
      fireEvent.click(screen.getByRole('button', { name: /锁定该方案生成待审提案/ }));
      await waitFor(() => {
        expect(onProposalCreated).toHaveBeenCalledTimes(1);
      });
      const created = onProposalCreated.mock.calls[0][0];
      expect(created.goalId).toBe('goal_python_8w');
      expect(created.status).toBe('PENDING_REVIEW');
    });
  });

  describe('5. AtomicDiffVault (L3 Block, 409 Rebase, Confirm Microscope & Idempotency Replay)', () => {
    it('supports L3 hard-block simulation & fix, 409 3-way rebase, Confirm Apply microscope & replay', async () => {
      const onConfirmed = vi.fn();
      const onProposalUpdated = vi.fn();
      render(
        <AtomicDiffVault
          goalId="goal_python_8w"
          demoMode
          onConfirmed={onConfirmed}
          onProposalUpdated={onProposalUpdated}
        />,
      );

      // Simulate L3 hard block -> Confirm button disabled
      fireEvent.click(screen.getByRole('button', { name: /模拟 L3 违规拦截/ }));
      const confirmBtn = screen.getByRole('button', { name: /原子确认写入 \(Confirm Apply\)/ });
      expect((confirmBtn as HTMLButtonElement).disabled).toBe(true);

      // Fix violation -> Confirm button enabled
      fireEvent.click(screen.getAllByRole('button', { name: /一键修复违规/ })[0]);
      expect((confirmBtn as HTMLButtonElement).disabled).toBe(false);

      // Trigger 409 conflict -> 3-way Rebase drawer appears
      fireEvent.click(screen.getByRole('button', { name: /演练 409 版本冲突/ }));
      const rebaseDrawer = await screen.findByLabelText('409 三方版本冲突合并面板');
      expect(rebaseDrawer).toBeTruthy();

      fireEvent.click(within(rebaseDrawer).getByRole('button', { name: /应用三方合并并更新提案/ }));
      await waitFor(() => {
        expect(screen.queryByLabelText('409 三方版本冲突合并面板')).toBeNull();
      });
      expect(onProposalUpdated).toHaveBeenCalled();
      const latestUpdated =
        onProposalUpdated.mock.calls[onProposalUpdated.mock.calls.length - 1][0];
      expect(latestUpdated.proposalRevision).toBeGreaterThanOrEqual(2);
      expect(latestUpdated.sourceVersion).toBe('sv-6');

      // Execute clean Confirm Apply -> 4-stage transaction lock microscope renders
      fireEvent.click(screen.getByRole('button', { name: /原子确认写入 \(Confirm Apply\)/ }));
      const microscope = await screen.findByLabelText('4 阶段事务落锁显微镜');
      expect(microscope).toBeTruthy();
      expect(onConfirmed).toHaveBeenCalledTimes(1);
      expect(within(microscope).getByText(/replayed: false/)).toBeTruthy();

      // Re-submit with same Idempotency-Key -> replayed: true
      fireEvent.click(within(microscope).getByRole('button', { name: /幂等重放演练/ }));
      await waitFor(() => {
        expect(screen.getByText(/replayed: true/)).toBeTruthy();
      });
    });
  });

  describe('6. AuditTimelineScrubber & GlassboxStudioPanel Full Cross-Module Wiring', () => {
    it('scrubs historical snapshots and generates safe rollback proposal preserving COMPLETED tasks', async () => {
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
        name: /安全回滚到此版本（强制保留全部已完成任务）/,
      });
      // Starts on HEAD (sv-6), rollback disabled
      expect((rollbackBtn as HTMLButtonElement).disabled).toBe(true);

      // Scrub back to sv-2 (index 1)
      fireEvent.change(scrubber, { target: { value: '1' } });
      await waitFor(() => {
        expect((rollbackBtn as HTMLButtonElement).disabled).toBe(false);
      });

      fireEvent.click(rollbackBtn);
      await waitFor(() => {
        expect(onRollbackProposalCreated).toHaveBeenCalledTimes(1);
      });
      const rollbackProp = onRollbackProposalCreated.mock.calls[0][0];
      expect(rollbackProp.diffs.filter((d: { status: string; lockedKeep: boolean }) => d.status === 'COMPLETED').every((d: { operation: string; lockedKeep: boolean }) => d.operation === 'KEEP' && d.lockedKeep)).toBe(true);
    });

    it('wires all 4 tabs, theme switcher, and ChronoSim -> Diff Vault handoff inside GlassboxStudioPanel', async () => {
      render(<GlassboxStudioPanel goalId="goal_python_8w" demoMode />);

      const root = screen.getByTestId('glassbox-studio-root');
      expect(root.getAttribute('data-gb-theme')).toBe('obsidian');

      // Switch theme to light & auto
      fireEvent.click(screen.getByRole('button', { name: '明亮浅色' }));
      expect(root.getAttribute('data-gb-theme')).toBe('light');
      fireEvent.click(screen.getByRole('button', { name: '跟随主站' }));
      expect(root.getAttribute('data-gb-theme')).toBe('auto');

      // Verify all 4 top studio tabs exist inside the studio tablist
      const studioTablist = screen.getByRole('tablist', { name: '白盒演播室引擎切换' });
      const tabs = within(studioTablist).getAllByRole('tab');
      expect(tabs).toHaveLength(4);

      // Switch to ChronoSim tab, wait until simulation finishes and Lock CTA is enabled
      fireEvent.click(screen.getByRole('tab', { name: /时间坍缩沙盘/ }));
      await waitFor(() => {
        const lockBtn = screen.getByRole('button', {
          name: /锁定该方案生成待审提案/,
        }) as HTMLButtonElement;
        expect(lockBtn.disabled).toBe(false);
      });

      fireEvent.click(screen.getByRole('button', { name: /锁定该方案生成待审提案/ }));

      await waitFor(() => {
        expect(screen.getByLabelText('原子 Diff 审查库')).toBeTruthy();
        expect(screen.getByRole('status')).toBeTruthy();
      });

      // Also verify Timeline -> Diff Vault safe rollback handoff
      fireEvent.click(screen.getByRole('tab', { name: /计划时光机/ }));
      const scrubber = await screen.findByLabelText('计划版本时间轴滑轨');
      fireEvent.change(scrubber, { target: { value: '1' } });
      await waitFor(() => {
        const rollbackBtn = screen.getByRole('button', {
          name: /安全回滚到此版本（强制保留全部已完成任务）/,
        }) as HTMLButtonElement;
        expect(rollbackBtn.disabled).toBe(false);
      });
      fireEvent.click(
        screen.getByRole('button', {
          name: /安全回滚到此版本（强制保留全部已完成任务）/,
        }),
      );
      await waitFor(() => {
        expect(screen.getByLabelText('原子 Diff 审查库')).toBeTruthy();
        expect(screen.getAllByText(/安全回滚提案/).length).toBeGreaterThanOrEqual(2);
      });
    });
  });

  describe('7. Round 2 Real-API Contract Normalization & Graceful Degradation', () => {
    const UUID_V4_REGEX =
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

    it('normalizes real backend simulatePareto sprint key, ok level, stageRef, and nullable dates', async () => {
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

      const sprint = res.variants.find((v) => v.key === 'sprint');
      expect(sprint).toBeDefined();
      expect(sprint?.label).toBe('极限冲刺');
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
        summary: '极限冲刺重排提案',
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
          summary: '极限冲刺重排提案',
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

      // Verify sanitized strict request body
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
      expect(sentBody.tasks[1]).toMatchObject({
        taskId: 't_edit',
        operation: 'UPDATE',
        oldDueDate: null,
        newDueDate: '2027-01-14',
      });

      // Verify ProposalOut normalization & rawCommands preservation
      expect(proposal._degradedFallback).toBeUndefined();
      expect(proposal.proposalId).toBe('prop_be_901');
      expect(proposal.rawCommands).toHaveLength(4);
      expect(proposal.rawCommands?.[0]).toMatchObject({
        operation: 'KEEP',
        entityType: 'STAGE',
        targetId: 'stg_be_1',
        after: null,
      });
      expect(proposal.rawCommands?.[3]).toMatchObject({
        operation: 'CREATE',
        entityType: 'TASK',
        targetId: null,
        localRef: 'tmp_micro_1',
      });

      expect(proposal.diffs).toHaveLength(3);
      expect(proposal.diffs[0]).toMatchObject({
        taskId: 't_done',
        stageTitle: '阶段一 · 服务端真实基座',
        operation: 'KEEP',
        lockedKeep: true,
      });
      expect(proposal.diffs[1].fieldChanges).toEqual([
        { field: 'dueDate', label: '截止日期', before: '2027-01-10', after: '2027-01-14' },
        { field: 'plannedMinutes', label: '计划时长', before: 60, after: 90 },
      ]);
      expect(proposal.diffs[2]).toMatchObject({
        taskId: 'tmp_micro_1',
        operation: 'ADD',
        stageTitle: '阶段一 · 服务端真实基座',
      });
      expect(proposal.guardrails.checks).toHaveLength(6);
      expect(proposal.guardrails.overall).toBe('pass');

      // 422 NO_EFFECTIVE_CHANGE must reject with GlassboxValidationError (never silent mock swap)
      let caught: unknown = null;
      try {
        await createProposalFromSimulation(
          'goal_real_1',
          {
            sourceVersion: 'sv-7',
            variantKey: 'balanced',
            summary: '无变更方案',
            tasks: [],
          },
          { demoMode: false },
        );
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(GlassboxValidationError);
      const validationErr = caught as GlassboxValidationError;
      expect(validationErr.status).toBe(422);
      expect(validationErr.code).toBe('NO_EFFECTIVE_CHANGE');
      expect(validationErr.violations[0]?.code).toBe('NO_EFFECTIVE_CHANGE');
    });

    it('renders actionable inline banner on 422 NO_EFFECTIVE_CHANGE inside ChronoSimSandbox (demoMode=false)', async () => {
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
            label: '极限冲刺',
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
        expect(screen.getAllByText('极限冲刺').length).toBeGreaterThan(0);
      });
      expect(screen.getByText('待排期 · 未设日期')).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: /锁定该方案生成待审提案/ }));

      const alertBanner = await screen.findByRole('alert');
      expect(alertBanner.textContent).toContain('该方案与当前正式计划无实质差异');
      expect(onProposalCreated).not.toHaveBeenCalled();
    });

    it('sends RFC 4122 UUID Idempotency-Key & strict ConfirmRequest body (zero extra keys) and normalizes backend telemetry', async () => {
      expect(generateUuidV4()).toMatch(UUID_V4_REGEX);

      // Seed proposal with real STAGE+TASK rawCommands into store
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

      // Deliberately pass client-only forceReplay flag and omit idempotencyKey to verify auto UUID + strict stripping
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
      expect(fetchSpy.mock.calls[0][0]).toBe('/api/v1/proposals/prop_strict_confirm/confirm');
      expect(fetchSpy.mock.calls[1][0]).toBe(
        '/api/v1/proposals/prop_strict_confirm/confirmations/conf_202_poll',
      );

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
      expect(sentBody.proposalRevision).toBe(2);
      expect(sentBody.sourceVersion).toBe('sv-7');
      expect(sentBody.summary).toBe('严格确认摘要');
      expect(sentBody.commands).toEqual(normalized.rawCommands);

      expect(result._degradedFallback).toBeUndefined();
      expect(result.status).toBe('APPLIED');
      expect(result.idempotencyKey).toBe(sentIdemKey);
      expect(result.fingerprint).toMatch(/^sha256:[0-9a-f]{32}$/);
      expect(result.telemetry).toEqual({
        idempotencyMs: 3,
        lockAndCasMs: 14,
        auditMs: 5,
        readbackMs: 8,
        versionBefore: 'sv-7',
        versionAfter: 'sv-8',
        replayed: false,
      });
    });

    it('normalizes real getTimelineSnapshot (stageRef -> stageId, nullable dueDate), getRebasePreview, and rollback ProposalOut', async () => {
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
                {
                  entityType: 'STAGE',
                  operation: 'CREATE',
                  taskId: null,
                  stageId: null,
                  localRef: 'stg_new',
                  field: null,
                  baseValue: null,
                  currentValue: null,
                  proposalValue: { title: '新增压测阶段' },
                  reason: '扩展里程碑',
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
      expect(snap._degradedFallback).toBeUndefined();
      expect(snap.revision).toBe(8);
      expect(snap.sourceVersion).toBe('sv-8');
      expect(snap.tasks[0]).toMatchObject({
        taskId: 't_81',
        stageId: 'stg_be_1',
        dueDate: '',
        plannedMinutes: 45,
      });

      const rebase = await getRebasePreview('prop_rebase_1', { demoMode: false });
      expect(rebase._degradedFallback).toBeUndefined();
      expect(rebase.autoApplicable).toHaveLength(2);
      expect(rebase.autoApplicable[0]).toMatchObject({
        taskId: 't_5',
        summary: expect.stringContaining('截止日期 2027-01-10 → 2027-01-15'),
      });
      expect(rebase.autoApplicable[1]).toMatchObject({
        taskId: 'stg_new',
        taskTitle: '新增压测阶段',
        summary: expect.stringContaining('无冲突新增阶段'),
      });
      expect(rebase.conflicts[0]).toEqual({
        taskId: 't_3',
        taskTitle: undefined,
        field: 'plannedMinutes',
        baseValue: '90',
        currentValue: '120',
        proposalValue: '—',
      });

      const rbProposal = await createRollbackProposal('goal_real_1', 2, { demoMode: false });
      expect(fetchSpy.mock.calls[2][0]).toBe(
        '/api/v1/goals/goal_real_1/timeline/2/rollback-proposal',
      );
      expect(rbProposal.proposalId).toBe('prop_rb_real');
      expect(rbProposal.rawCommands).toHaveLength(2);
      expect(rbProposal.diffs[0]).toMatchObject({
        taskId: 't_completed',
        stageTitle: '阶段一 · 现网阶段',
        operation: 'KEEP',
        lockedKeep: true,
      });
    });

    it('shows graceful degradation notice with retry when real endpoints fail (no crash / white screen)', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(new Response('Service Unavailable', { status: 503 }))
        .mockResolvedValueOnce(new Response('Service Unavailable', { status: 503 }));

      render(<ChronoSimSandbox goalId="goal_real_offline" demoMode={false} />);

      const simBanner = await screen.findByRole('status');
      expect(simBanner.textContent).toContain('实时接口暂不可达，已优雅回退至演示数据');
      expect(simBanner.textContent).toContain('HTTP 503');
      expect(screen.getAllByText('均衡推进').length).toBeGreaterThan(0);

      fireEvent.click(within(simBanner).getByRole('button', { name: /重试连接/ }));
      await waitFor(() => {
        expect(fetchSpy).toHaveBeenCalledTimes(2);
      });

      cleanup();

      // Also verify AuditTimelineScrubber degrades gracefully on network error without crashing
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
      render(<AuditTimelineScrubber goalId="goal_real_offline" demoMode={false} />);

      const timelineBanner = await screen.findByRole('status');
      expect(timelineBanner.textContent).toContain('实时接口暂不可达，已优雅回退至演示数据');
      expect(screen.getByLabelText('计划版本时间轴滑轨')).toBeTruthy();
      expect(within(timelineBanner).getByRole('button', { name: /重试连接/ })).toBeTruthy();
    });
  });
});
