import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DemoSessionProvider } from '../../session';
import { XRayProvider, XRAY_EXIT_LABEL, XRAY_TRIGGER_LABEL } from '../../shared/xray/XRayContext';
import { ThemeModeProvider } from '../../theme';
import { GoalRouteFlowCanvas } from '../goals/GoalRouteFlowCanvas';
import { INITIAL_V2_PROPOSAL } from './demoData';
import {
  registerAgentHomeStageSlot,
  registerAgentHubSlot,
  registerChinaConnectorsSlot,
  registerDocVaultSlot,
  registerGlassboxStudioSlot,
  registerKnowledgeDojoSlot,
  resetSlotRegistry,
} from './slotRegistry';
import { parseNaturalTaskInput } from './TodayBentoCockpit';
import { DemoWorkspace } from './WorkspaceShell';

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="location-probe">{`${loc.pathname}${loc.search}`}</output>;
}

const renderWorkspace = (initialEntries: string[] = ['/']) =>
  render(
    <MemoryRouter initialEntries={initialEntries}>
      <ThemeModeProvider>
        <XRayProvider>
          <DemoSessionProvider>
            <DemoWorkspace />
            <LocationProbe />
          </DemoSessionProvider>
        </XRayProvider>
      </ThemeModeProvider>
    </MemoryRouter>,
  );

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

afterEach(() => {
  resetSlotRegistry();
  delete document.documentElement.dataset.xray;
  vi.useRealTimers();
  cleanup();
});

describe('WorkspaceShell 4.0 (4 Core Spaces + 3 Quiet Anchors + Radix Bell + BottomDockStack + dataBus + 4.0 Cmd+K)', () => {
  it('shows a pending initial plan on a goal without tasks instead of the empty state', () => {
    const goal = {
      id: 'goal-empty',
      title: '空目标',
      category: '学习',
      dueDate: '2027-03-31',
      weeklyCapacityMinutes: 240,
      sourceVersion: 'sv-1',
      completedTasks: 0,
      totalTasks: 0,
    };
    const pending = {
      ...INITIAL_V2_PROPOSAL,
      goalId: goal.id,
      diffs: INITIAL_V2_PROPOSAL.diffs.filter((diff) => diff.operation === 'CREATE'),
    };
    const noop = () => {};
    render(
      <GoalRouteFlowCanvas
        goal={goal}
        tasks={[]}
        proposal={pending}
        dark
        selectedTaskId={null}
        onSelectTask={noop}
        onToggleComplete={noop}
        onRemoveGhostDiff={noop}
        onConfirmProposal={noop}
        onRejectProposal={noop}
      />,
    );
    expect(screen.queryByText('这个目标还没有排期任务')).toBeNull();
    expect(document.querySelectorAll('.react-flow__node[data-id^="ghost-"]')).toHaveLength(1);
    expect(document.querySelector('.react-flow__node[data-id="goal-destination"]')).not.toBeNull();
  });

  it('lands on 个人助手 (home) with 4 core spaces, 3 quiet bottom anchors, single sidebar Cmd+K, and natural quick capture', async () => {
    renderWorkspace();

    expect(document.title).toBe('个人助手 · GoalRoute');
    expect(screen.getByRole('heading', { name: '今日聚焦' })).toBeTruthy();

    // 4 Core spaces in main navigation
    const mainNav = screen.getByRole('navigation', { name: '主导航' });
    expect(mainNav.textContent).toContain('个人助手');
    expect(mainNav.textContent).toContain('计划与执行');
    expect(mainNav.textContent).toContain('记忆与技能');
    expect(mainNav.textContent).toContain('多端连接');

    // 3 Quiet bottom anchors
    const auxNav = screen.getByRole('navigation', { name: '辅助入口' });
    expect(auxNav.textContent).toContain('对比实验室');
    expect(auxNav.textContent).toContain('产品全览');
    expect(auxNav.textContent).toContain('模型与设置');

    // Single Cmd+K trigger in left sidebar
    const header = document.querySelector('header');
    expect(header?.className).toContain('h-12');
    expect(screen.getByRole('button', { name: '打开命令面板' })).toBeTruthy();

    // Pure parser verification
    const sampleParsed = parseNaturalTaskInput('补全异步超时单测 明天 ~45m #Python !高', [
      {
        id: 'goal-python-fastapi',
        title: '三个月掌握 Python 与 FastAPI 工程实战',
        category: '技术学习',
        dueDate: '2027-02-28',
        weeklyCapacityMinutes: 300,
        sourceVersion: 'sv-7',
        completedTasks: 3,
        totalTasks: 7,
      },
    ]);
    expect(sampleParsed.cleanTitle).toBe('补全异步超时单测');
    expect(sampleParsed.plannedMinutes).toBe(45);
    expect(sampleParsed.priority).toBe('高');
    expect(sampleParsed.goalId).toBe('goal-python-fastapi');

    // Interactive quick capture with escape-hatch chip dismissal
    const captureInput = screen.getByPlaceholderText(/一句话速记|速记/);
    fireEvent.change(captureInput, {
      target: { value: '补全异步超时单测 明天 ~45m #Python !高' },
    });
    expect(screen.getByText('45 分钟')).toBeTruthy();
    expect(screen.getByText('高优先级')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '撤销优先级识别' }));
    expect(screen.queryByText('高优先级')).toBeNull();

    // IME composing Enter must NOT submit
    fireEvent.compositionStart(captureInput);
    fireEvent.keyDown(captureInput, { key: 'Enter', isComposing: true });
    expect(screen.queryByText('补全异步超时单测')).toBeNull();

    fireEvent.compositionEnd(captureInput);
    const submitCaptureBtn =
      screen.queryByRole('button', { name: '记入草案' }) ??
      screen.getByRole('button', { name: '回车直建' });
    fireEvent.click(submitCaptureBtn);
    await waitFor(() => {
      expect(screen.getAllByText(/补全异步超时单测/).length).toBeGreaterThan(0);
    });
  });

  it('maps legacy ?space= URLs cleanly and fixes P1-11 by clearing stale &tab= when switching spaces', async () => {
    renderWorkspace(['/?space=studio']);
    expect(document.title).toBe('计划与执行 · GoalRoute');
    expect(screen.getByRole('heading', { name: '推演与变更' })).toBeTruthy();

    // Switch to 记忆与技能 -> clears ?tab= and updates ?space=memory
    fireEvent.click(screen.getByRole('button', { name: '记忆与技能' }));
    await waitFor(() => {
      expect(document.title).toBe('记忆与技能 · GoalRoute');
      expect(screen.getByTestId('location-probe').textContent).toBe('/?space=memory');
    });

    // Switch to skills subtab -> ?space=memory&tab=skills
    fireEvent.click(screen.getByRole('tab', { name: '方法卡与例行' }));
    await waitFor(() => {
      expect(screen.getByTestId('location-probe').textContent).toBe('/?space=memory&tab=skills');
    });

    // Switch to 多端连接 -> stale &tab=skills MUST be cleared!
    fireEvent.click(screen.getByRole('button', { name: '多端连接' }));
    await waitFor(() => {
      expect(document.title).toBe('多端连接 · GoalRoute');
      expect(screen.getByTestId('location-probe').textContent).toBe('/?space=connect');
    });

    // Switch back to 个人助手 -> clears both ?space= and ?tab=
    fireEvent.click(screen.getByRole('button', { name: /^个人助手/ }));
    await waitFor(() => {
      expect(screen.getByTestId('location-probe').textContent).toBe('/');
    });
  });

  it('renders Radix Popover patrol Bell via Portal into document.body without clipping (P0-4)', async () => {
    renderWorkspace();

    const bellBtn = await waitFor(() =>
      screen.getByRole('button', { name: /巡检提醒：/ }),
    );
    fireEvent.click(bellBtn);

    const dialog = await waitFor(() => screen.getByLabelText('巡检提醒列表'));
    expect(dialog.className).toContain('z-50');
    // Portal must mount outside WorkspaceShell's overflow-hidden root (direct child of body wrapper)
    expect(dialog.closest('.gr-v2')).toBeNull();
    expect(screen.getByText(/待留意提醒|巡检状态平稳/)).toBeTruthy();
  });

  it('renders React Flow route graph via legacy ?space=route, applies AI proposal atomically, and supports undo', () => {
    renderWorkspace(['/?space=route']);

    expect(document.title).toBe('计划与执行 · GoalRoute');
    expect(screen.getByLabelText('交互式路线星图画布')).toBeTruthy();
    expect(screen.getAllByText('应用变更').length).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByText('应用变更')[0]);
    expect(screen.getByText('已应用排期调整，已完成任务保持不变')).toBeTruthy();

    fireEvent.click(screen.getByText('撤销'));
    expect(screen.getAllByText('应用变更').length).toBeGreaterThan(0);
  });

  it('supports all 4 Plan tabs, 2 Memory tabs, 3 Connect tabs, and dynamic 4.0 slot registration', async () => {
    renderWorkspace(['/?space=plan&tab=simulate']);

    expect(screen.getByLabelText('排期推演与冲突诊断')).toBeTruthy();
    expect(screen.getAllByText('方案试算').length).toBeGreaterThan(0);
    expect(screen.getByText('冲突诊断')).toBeTruthy();

    // Plan tab 3: 伴学与播客 (knowledge-dojo slot fallback)
    fireEvent.click(screen.getByRole('tab', { name: '伴学与播客' }));
    expect(screen.getByLabelText('伴学与播客工作室')).toBeTruthy();
    expect(screen.getByText('双人伴学播客讲稿')).toBeTruthy();

    // Connect tab 3: 现实世界导入与同步 (china-connectors + doc-vault fallbacks)
    fireEvent.click(screen.getByRole('button', { name: '多端连接' }));
    fireEvent.click(screen.getByRole('tab', { name: '现实世界导入与同步' }));
    expect(screen.getByLabelText('中国原生连接器')).toBeTruthy();
    expect(screen.getByLabelText('文档拆计划与知识库同步')).toBeTruthy();

    // Dynamically register all 4.0 slots
    act(() => {
      registerAgentHomeStageSlot(({ goals }) => (
        <div data-testid="custom-agent-home">旗舰首页已挂载：{goals.length}</div>
      ));
      registerGlassboxStudioSlot(({ activeGoal }) => (
        <div data-testid="custom-studio-slot">推演已挂载：{activeGoal?.title}</div>
      ));
      registerAgentHubSlot(({ initialTab }) => (
        <div data-testid="custom-hub-slot">副脑已挂载：{initialTab}</div>
      ));
      registerKnowledgeDojoSlot(({ activeGoal }) => (
        <div data-testid="custom-dojo-slot">伴学已挂载：{activeGoal?.title}</div>
      ));
      registerChinaConnectorsSlot(() => (
        <div data-testid="custom-china-slot">中国连接器已挂载</div>
      ));
      registerDocVaultSlot(() => (
        <div data-testid="custom-vault-slot">文档库已挂载</div>
      ));
    });

    expect(screen.getByTestId('custom-china-slot')).toBeTruthy();
    expect(screen.getByTestId('custom-vault-slot')).toBeTruthy();
    expect(screen.getByTestId('custom-hub-slot')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^个人助手/ }));
    expect(screen.getByTestId('custom-agent-home')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '计划与执行' }));
    fireEvent.click(screen.getByRole('tab', { name: '推演与变更' }));
    expect(screen.getByTestId('custom-studio-slot')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: '伴学与播客' }));
    expect(screen.getByTestId('custom-dojo-slot')).toBeTruthy();
  });

  it('toggles X-Ray blueprint mode with human-language trigger label and syncs data-xray attribute', async () => {
    renderWorkspace();

    const xrayBtn = screen.getByRole('button', { name: XRAY_TRIGGER_LABEL });
    fireEvent.click(xrayBtn);

    await waitFor(() => {
      expect(document.documentElement.dataset.xray).toBe('true');
      expect(screen.getAllByRole('button', { name: XRAY_EXIT_LABEL }).length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getAllByRole('button', { name: XRAY_EXIT_LABEL })[0]);
    await waitFor(() => {
      expect(document.documentElement.dataset.xray).toBeUndefined();
    });
  });

  it('opens Cmd+K with 4.0 capabilities, IME guard, URL-synced task drawer, and ⌘J/⌘I copilot split', async () => {
    renderWorkspace(['/?space=plan&tab=route']);

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    const cmdInput = screen.getByPlaceholderText(/搜索目标/);
    expect(cmdInput).toBeTruthy();

    // Verify all 4.0 capabilities are searchable inside Cmd+K
    expect(screen.getByText('圆桌智囊团')).toBeTruthy();
    expect(screen.getByText('伴学播客')).toBeTruthy();
    expect(screen.getByText('B站导入')).toBeTruthy();
    expect(screen.getByText('文档拆计划')).toBeTruthy();
    expect(screen.getByText('手机推送')).toBeTruthy();
    expect(screen.getByText('战报海报')).toBeTruthy();

    // Chinese IME Guard: Escape with keyCode 229 or during composition must NOT close palette
    fireEvent.compositionStart(cmdInput);
    fireEvent.keyDown(window, { key: 'Escape', keyCode: 229 });
    expect(screen.getByPlaceholderText(/搜索目标/)).toBeTruthy();
    fireEvent.compositionEnd(cmdInput);

    await new Promise((r) => setTimeout(r, 80));
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByPlaceholderText(/搜索目标/)).toBeNull();
    });

    // Click task -> non-modal URL-driven drawer -> 1-click log 30 minutes
    fireEvent.click(screen.getAllByText('梳理 Alembic 迁移可逆性脚本并验证降级路径')[0]);
    expect(screen.getByLabelText('任务详情与执行记录')).toBeTruthy();
    fireEvent.click(screen.getByText('记录 30 分钟'));
    expect(screen.getByText(/推进 30 分钟/)).toBeTruthy();

    // Hand task over to persistent 380px right AI copilot split
    fireEvent.click(screen.getByText('带此任务进入规划助手'));
    await waitFor(() => {
      expect(screen.getByLabelText('AI 副驾分屏')).toBeTruthy();
      expect(screen.getByText(/围绕任务|关联任务/)).toBeTruthy();
    });

    // ⌘I toggles copilot closed; ⌘J toggles it open
    fireEvent.keyDown(window, { key: 'i', metaKey: true });
    await waitFor(() => {
      expect(screen.queryByLabelText('AI 副驾分屏')).toBeNull();
    });
    fireEvent.keyDown(window, { key: 'j', metaKey: true });
    await waitFor(() => {
      expect(screen.getByLabelText('AI 副驾分屏')).toBeTruthy();
    });
  });

  it('restores URL-synced task drawer and copilot split from deep link and closes them layer by layer with Esc', async () => {
    renderWorkspace(['/?space=route&task=task-2&copilot=1']);

    expect(screen.getByLabelText('任务详情与执行记录')).toBeTruthy();
    expect(screen.getByLabelText('AI 副驾分屏')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByLabelText('任务详情与执行记录')).toBeNull();
    });
    expect(screen.getByLabelText('AI 副驾分屏')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByLabelText('AI 副驾分屏')).toBeNull();
    });
  });

  it('keeps the applied banner and weekly load scoped to their own goal', () => {
    renderWorkspace(['/?space=route']);

    fireEvent.click(screen.getAllByText('应用变更')[0]);
    expect(screen.getByText('已应用排期调整，已完成任务保持不变')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /完成毕业设计论文定稿与答辩演练/ }));
    expect(screen.queryByText('已应用排期调整，已完成任务保持不变')).toBeNull();
    expect(screen.getByText(/负荷 60\/240/)).toBeTruthy();
    expect(screen.queryByText(/负荷 270\/240/)).toBeNull();
  });

  it('triggers real planning progress when clicking 请规划助手排期 on an empty goal', async () => {
    renderWorkspace(['/?space=route']);

    fireEvent.click(screen.getByRole('button', { name: '新建目标' }));
    const input = screen.getByPlaceholderText('输入新目标名称后回车…');
    fireEvent.change(input, { target: { value: '备考雅思 7 分' } });
    fireEvent.submit(input.closest('form') as HTMLFormElement);

    expect(screen.getByText('这个目标还没有排期任务')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '请规划助手排期' }));

    await waitFor(() => {
      expect(screen.getByLabelText('AI 副驾分屏')).toBeTruthy();
      expect(screen.getByText(/请为目标「备考雅思 7 分」起草初始排期方案/)).toBeTruthy();
    });
  });

  it('opens DirectorBar inside z-30 BottomDockStack via sidebar toggle and ?director=1 deep link, driving all 6 steps', async () => {
    renderWorkspace(['/?director=1']);

    const dock = screen.getByTestId('bottom-dock-stack');
    expect(dock.className).toContain('z-30');
    expect(screen.getByLabelText('答辩导览控制条')).toBeTruthy();
    expect(document.title).toBe('个人助手 · GoalRoute');

    fireEvent.click(screen.getByRole('button', { name: '关闭答辩导览' }));
    await waitFor(() => {
      expect(screen.queryByLabelText('答辩导览控制条')).toBeNull();
    });

    fireEvent.click(screen.getByRole('button', { name: '开启答辩导览' }));
    await waitFor(() => {
      expect(screen.getByLabelText('答辩导览控制条')).toBeTruthy();
    });

    // Step 02: 计划与执行 · 路线与日程
    fireEvent.click(screen.getByRole('button', { name: '02 计划与执行 · 路线与日程' }));
    expect(screen.getByLabelText('交互式路线星图画布')).toBeTruthy();
    expect(document.title).toBe('计划与执行 · GoalRoute');

    // Step 03: 计划与执行 · 推演与变更
    fireEvent.click(screen.getByRole('button', { name: '03 计划与执行 · 推演与变更' }));
    expect(screen.getByLabelText('排期推演与冲突诊断')).toBeTruthy();

    // Step 04: 计划与执行 · 伴学与播客
    fireEvent.click(screen.getByRole('button', { name: '04 计划与执行 · 伴学与播客' }));
    expect(screen.getByLabelText('伴学与播客工作室')).toBeTruthy();

    // Step 05: 记忆与技能
    fireEvent.click(screen.getByRole('button', { name: '05 记忆与技能 · 认知与方法卡' }));
    expect(document.title).toBe('记忆与技能 · GoalRoute');

    // Step 06: 多端连接
    fireEvent.click(screen.getByRole('button', { name: '06 多端连接 · 微信、外部 AI 与导入' }));
    expect(document.title).toBe('多端连接 · GoalRoute');

    // Step 01: Back to 个人助手
    fireEvent.click(screen.getByRole('button', { name: '01 个人助手与今日焦点' }));
    expect(document.title).toBe('个人助手 · GoalRoute');
  });
});
