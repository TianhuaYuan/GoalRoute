import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DemoSessionProvider } from '../../session';
import { XRayProvider } from '../../shared/xray/XRayContext';
import { ThemeModeProvider } from '../../theme';
import { GoalRouteFlowCanvas } from '../goals/GoalRouteFlowCanvas';
import { INITIAL_V2_PROPOSAL } from './demoData';
import {
  registerAgentHubSlot,
  registerGlassboxStudioSlot,
  resetSlotRegistry,
} from './slotRegistry';
import { parseNaturalTaskInput } from './TodayBentoCockpit';
import { DemoWorkspace } from './WorkspaceShell';

const renderWorkspace = (initialEntries: string[] = ['/']) =>
  render(
    <MemoryRouter initialEntries={initialEntries}>
      <ThemeModeProvider>
        <XRayProvider>
          <DemoSessionProvider>
            <DemoWorkspace />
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

describe('WorkspaceShell 3.0 (48px Top Bar + Human Copy + Living Route + Studio/Hub Slots + X-Ray & Focus Easter Eggs)', () => {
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

  it('lands on Today Focus with 48px 5-item top bar, single sidebar Cmd+K, natural quick capture, and synced document.title', async () => {
    renderWorkspace();

    expect(document.title).toBe('今日聚焦 · GoalRoute');
    expect(screen.getByRole('heading', { name: '今日聚焦' })).toBeTruthy();
    expect(screen.queryByText(/2026年12月/)).toBeNull();

    // Only 1 Cmd+K trigger exists globally (in the left sidebar, none in the 48px top bar)
    const header = document.querySelector('header');
    expect(header?.className).toContain('h-12');
    expect(header?.querySelector('[aria-label="打开 ⌘K 命令面板"]')).toBeNull();
    expect(header?.querySelector('[aria-label="打开 Agent Hub"]')).toBeNull();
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

    // Submit via quick capture button
    fireEvent.compositionEnd(captureInput);
    const submitCaptureBtn =
      screen.queryByRole('button', { name: '记入草案' }) ??
      screen.getByRole('button', { name: '回车直建' });
    fireEvent.click(submitCaptureBtn);
    await waitFor(() => {
      expect(screen.getAllByText(/补全异步超时单测/).length).toBeGreaterThan(0);
    });
  });

  it('renders React Flow route graph, applies AI proposal atomically, and supports undo', () => {
    renderWorkspace(['/?space=route']);

    expect(document.title).toBe('路线与日程 · GoalRoute');
    expect(screen.getByLabelText('交互式路线星图画布')).toBeTruthy();
    expect(screen.getAllByText('应用变更').length).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByText('应用变更')[0]);
    expect(screen.getByText('已应用排期调整，已完成任务保持不变')).toBeTruthy();

    fireEvent.click(screen.getByText('撤销'));
    expect(screen.getAllByText('应用变更').length).toBeGreaterThan(0);
  });

  it('auto-hides bottom route prompt input when right AI copilot split opens', async () => {
    renderWorkspace(['/?space=route']);

    expect(screen.getByPlaceholderText(/输入指令调整排期/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '展开 AI 副驾分屏' }));
    await waitFor(() => {
      expect(screen.getByLabelText('AI 副驾分屏')).toBeTruthy();
      expect(screen.queryByPlaceholderText(/输入指令调整排期/)).toBeNull();
    });

    fireEvent.click(screen.getByRole('button', { name: '收起 AI 副驾分屏' }));
    await waitFor(() => {
      expect(screen.getByPlaceholderText(/输入指令调整排期/)).toBeTruthy();
    });
  });

  it('switches cleanly between 路线星图, 排期时间轴 (with quick-add), 全局日程, and 效能复盘', () => {
    renderWorkspace(['/?space=route']);

    fireEvent.click(screen.getByRole('tab', { name: '排期时间轴' }));
    expect(screen.getByLabelText('目标路线时间轴')).toBeTruthy();

    fireEvent.click(screen.getByText('添加任务'));
    const input = screen.getByPlaceholderText('输入新任务标题，按回车添加到时间轴…');
    fireEvent.change(input, { target: { value: '补充接口超时重试用例' } });
    fireEvent.click(screen.getByText('添加'));
    expect(screen.getAllByText('补充接口超时重试用例').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('tab', { name: '全局日程' }));
    expect(screen.getByRole('tab', { name: '全局日程' }).getAttribute('aria-selected')).toBe('true');

    fireEvent.click(screen.getByRole('tab', { name: '效能复盘' }));
    expect(screen.getByText('每周计划与实际投入趋势')).toBeTruthy();
    expect(screen.getByText('任务状态分布')).toBeTruthy();
  });

  it('supports Schedule Sandbox & Personal Agent Hub slots with human Chinese copy and dynamic registration', () => {
    renderWorkspace();

    fireEvent.click(screen.getByRole('button', { name: '排期沙盘' }));
    expect(document.title).toBe('排期沙盘 · GoalRoute');
    expect(screen.queryByText('PORTFOLIO OVERVIEW')).toBeNull();
    expect(screen.queryByText('GLASS-BOX STUDIO')).toBeNull();
    expect(screen.getByLabelText('排期推演与冲突诊断')).toBeTruthy();
    expect(screen.getAllByText('方案试算').length).toBeGreaterThan(0);
    expect(screen.getByText('冲突诊断')).toBeTruthy();
    expect(screen.getByText('规划轨迹')).toBeTruthy();
    expect(screen.getByText('版本回溯')).toBeTruthy();
    expect(screen.getByText('变更确认')).toBeTruthy();

    // Switch preview module
    fireEvent.click(screen.getByRole('button', { name: /冲突诊断/ }));
    expect(screen.getByText(/受阻或逾期高风险约束|暂无冲突/)).toBeTruthy();

    // Navigate to Personal Agent Hub via left sidebar
    fireEvent.click(screen.getByRole('button', { name: '个人副脑' }));
    expect(document.title).toBe('个人副脑 · GoalRoute');
    expect(screen.queryByText('PERSONAL AGENT HUB')).toBeNull();
    expect(screen.getByLabelText('个人副脑')).toBeTruthy();
    expect(screen.getAllByText('习惯画像').length).toBeGreaterThan(0);
    expect(screen.getByText('我的方法卡')).toBeTruthy();
    expect(screen.getByText('微信助手')).toBeTruthy();
    expect(screen.getByText('外部进展收件箱')).toBeTruthy();
    expect(screen.getByText('间隔复习')).toBeTruthy();

    // Dynamically mount custom slots via slotRegistry
    act(() => {
      registerGlassboxStudioSlot(({ activeGoal }) => (
        <div data-testid="custom-studio-slot">沙盘已挂载：{activeGoal?.title}</div>
      ));
      registerAgentHubSlot(({ goals }) => (
        <div data-testid="custom-hub-slot">副脑已挂载：{goals.length}</div>
      ));
    });
    expect(screen.getByTestId('custom-hub-slot')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '排期沙盘' }));
    expect(screen.getByTestId('custom-studio-slot')).toBeTruthy();
  });

  it('toggles X-Ray hood mode from the 48px top bar button and syncs data-xray attribute', async () => {
    renderWorkspace();

    const xrayBtn = screen.getByRole('button', { name: '开启引擎盖透视' });
    fireEvent.click(xrayBtn);

    await waitFor(() => {
      expect(document.documentElement.dataset.xray).toBe('true');
      expect(screen.getByRole('button', { name: '关闭引擎盖透视' })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: '关闭引擎盖透视' }));
    await waitFor(() => {
      expect(document.documentElement.dataset.xray).toBeUndefined();
    });
  });

  it('opens Cmd+K with Chinese IME guard, URL-synced task drawer, 1-click logging, and ⌘J/⌘I copilot split', async () => {
    renderWorkspace(['/?space=route']);

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    const cmdInput = screen.getByPlaceholderText(/搜索目标/);
    expect(cmdInput).toBeTruthy();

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
    expect(screen.getByText('负荷 60/240 分钟')).toBeTruthy();
    expect(screen.queryByText('负荷 270/240 分钟')).toBeNull();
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

  it('opens DirectorBar via sidebar bottom toggle and ?director=1 deep link, driving all 6 steps', async () => {
    renderWorkspace(['/?director=1']);

    expect(screen.getByLabelText('答辩导览控制条')).toBeTruthy();
    expect(document.title).toBe('今日聚焦 · GoalRoute');

    // Sidebar bottom toggle closes and re-opens DirectorBar
    fireEvent.click(screen.getByRole('button', { name: '关闭答辩导览' }));
    await waitFor(() => {
      expect(screen.queryByLabelText('答辩导览控制条')).toBeNull();
    });

    fireEvent.click(screen.getByRole('button', { name: '开启答辩导览' }));
    await waitFor(() => {
      expect(screen.getByLabelText('答辩导览控制条')).toBeTruthy();
    });

    // Step 02: 路线星图与全局日程
    fireEvent.click(screen.getByRole('button', { name: '02 路线星图与全局日程' }));
    expect(screen.getByLabelText('交互式路线星图画布')).toBeTruthy();
    expect(document.title).toBe('路线与日程 · GoalRoute');
    fireEvent.click(screen.getByRole('button', { name: '全局日程' }));
    expect(screen.getByRole('tab', { name: '全局日程' }).getAttribute('aria-selected')).toBe('true');

    // Step 03: 规划轨迹与副驾联动
    fireEvent.click(screen.getByRole('button', { name: '03 规划轨迹与副驾联动' }));
    expect(screen.getByLabelText('排期推演与冲突诊断')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '联动 AI 副驾' }));
    await waitFor(() => {
      expect(screen.getByLabelText('AI 副驾分屏')).toBeTruthy();
    });

    // Step 04: 方案试算与冲突诊断
    fireEvent.click(screen.getByRole('button', { name: '04 方案试算与冲突诊断' }));
    fireEvent.click(screen.getByRole('button', { name: '冲突诊断' }));
    expect(screen.getByText(/受阻或逾期高风险约束|暂无冲突/)).toBeTruthy();

    // Step 05: 版本回溯与变更确认
    fireEvent.click(screen.getByRole('button', { name: '05 版本回溯与变更确认' }));
    fireEvent.click(screen.getByRole('button', { name: '变更确认' }));
    expect(screen.getAllByText('变更确认').length).toBeGreaterThan(0);

    // Step 06: 个人副脑与外部连接
    fireEvent.click(screen.getByRole('button', { name: '06 个人副脑与外部连接' }));
    expect(screen.getByLabelText('个人副脑')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '微信助手' }));
    expect(screen.getAllByText('微信助手').length).toBeGreaterThan(0);

    // Step 01: Back to Today Focus
    fireEvent.click(screen.getByRole('button', { name: '01 今日聚焦与速记' }));
    expect(screen.getByRole('heading', { name: '今日聚焦' })).toBeTruthy();
  });
});
