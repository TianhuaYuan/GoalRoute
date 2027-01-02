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
  confirmProposal,
  createCompletedDemoState,
  createInitialGlassboxState,
  createProposalFromSimulation,
  createRollbackProposal,
  getDefaultDemoProposal,
  getGoalTimeline,
  getRebasePreview,
  getTimelineSnapshot,
  glassboxEventReducer,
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
});
