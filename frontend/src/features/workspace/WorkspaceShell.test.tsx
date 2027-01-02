import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DemoSessionProvider } from '../../session';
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
        <DemoSessionProvider>
          <DemoWorkspace />
        </DemoSessionProvider>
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
  vi.useRealTimers();
  cleanup();
});

describe('WorkspaceShell 2.0 (Bento Cockpit + Living Route & Calendar + Studio/Hub Slots + 3-Tier Cmd+K + Copilot Split)', () => {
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

  it('lands on Today Bento Cockpit with natural language quick capture, dismissible chips, and patrol alerts', async () => {
    renderWorkspace();

    expect(screen.getByRole('heading', { name: '今日驾驶舱' })).toBeTruthy();
    expect(screen.queryByText(/2026年12月/)).toBeNull();
    expect(screen.getByText('跨目标进度环')).toBeTruthy();
    expect(screen.getByText('认知巡检提醒')).toBeTruthy();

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
    const captureInput = screen.getByPlaceholderText(/一句话速记行动/);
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

    // Normal Enter after composition ends creates task immediately
    fireEvent.compositionEnd(captureInput);
    // Bypass 60ms Safari cooldown by advancing or clicking submit
    fireEvent.click(screen.getByRole('button', { name: '回车直建' }));
    await waitFor(() => {
      expect(screen.getAllByText(/补全异步超时单测/).length).toBeGreaterThan(0);
    });
  });

  it('renders React Flow route graph, applies AI proposal atomically, and supports undo', () => {
    renderWorkspace(['/?space=route']);

    expect(screen.getByLabelText('交互式路线星图画布')).toBeTruthy();
    expect(screen.getAllByText('应用变更').length).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByText('应用变更')[0]);
    expect(screen.getByText('已应用排期调整，已完成任务保持不变')).toBeTruthy();

    fireEvent.click(screen.getByText('撤销'));
    expect(screen.getAllByText('应用变更').length).toBeGreaterThan(0);
  });

  it('switches cleanly between 路线星图, 排期时间轴 (with quick-add), 全局日历, and 效能复盘', () => {
    renderWorkspace(['/?space=route']);

    fireEvent.click(screen.getByRole('tab', { name: '排期时间轴' }));
    expect(screen.getByLabelText('目标路线时间轴')).toBeTruthy();

    fireEvent.click(screen.getByText('添加任务'));
    const input = screen.getByPlaceholderText('输入新任务标题，按回车添加到时间轴…');
    fireEvent.change(input, { target: { value: '补充接口超时重试用例' } });
    fireEvent.click(screen.getByText('添加'));
    expect(screen.getAllByText('补充接口超时重试用例').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('tab', { name: '全局日历' }));
    expect(screen.getByRole('tab', { name: '全局日历' }).getAttribute('aria-selected')).toBe('true');

    fireEvent.click(screen.getByRole('tab', { name: '效能复盘' }));
    expect(screen.getByText('每周计划与实际投入趋势')).toBeTruthy();
    expect(screen.getByText('任务状态分布')).toBeTruthy();
  });

  it('supports Portfolio & White-Box Studio slot, Agent Hub slot, and dynamic F2/F3 registration', () => {
    renderWorkspace();

    fireEvent.click(screen.getByRole('button', { name: '目标组合与演播室' }));
    expect(screen.getByLabelText('白盒可视化演播室')).toBeTruthy();
    expect(screen.getAllByText('帕累托沙盘').length).toBeGreaterThan(0);
    expect(screen.getByText('MUS 冲突 X-Ray')).toBeTruthy();
    expect(screen.getByText('认知拓扑')).toBeTruthy();
    expect(screen.getByText('计划时光机')).toBeTruthy();
    expect(screen.getByText('Diff 审查库')).toBeTruthy();

    // Switch preview module
    fireEvent.click(screen.getByRole('button', { name: /MUS 冲突 X-Ray/ }));
    expect(screen.getByText(/MUS · Minimal/)).toBeTruthy();

    // Navigate to Agent Hub
    fireEvent.click(screen.getByRole('button', { name: '打开 Agent Hub' }));
    expect(screen.getByLabelText('个人智能体中枢')).toBeTruthy();
    expect(screen.getAllByText('认知孪生').length).toBeGreaterThan(0);
    expect(screen.getByText('情景记忆图谱')).toBeTruthy();
    expect(screen.getByText('微信模拟器')).toBeTruthy();
    expect(screen.getByText('遥测雷达')).toBeTruthy();
    expect(screen.getByText('SM-2 复习')).toBeTruthy();

    // Dynamically mount custom F2/F3 slots via slotRegistry
    act(() => {
      registerGlassboxStudioSlot(({ activeGoal }) => (
        <div data-testid="custom-f2-slot">F2 已挂载：{activeGoal?.title}</div>
      ));
      registerAgentHubSlot(({ goals }) => (
        <div data-testid="custom-f3-slot">F3 已挂载：{goals.length}</div>
      ));
    });
    expect(screen.getByTestId('custom-f3-slot')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '目标组合与演播室' }));
    expect(screen.getByTestId('custom-f2-slot')).toBeTruthy();
  });

  it('opens 3-tier Cmd+K with Chinese IME guard, URL-synced task drawer, 1-click logging, and ⌘J/⌘I copilot split', async () => {
    renderWorkspace(['/?space=route']);

    // Open Cmd+K
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    const cmdInput = screen.getByPlaceholderText('搜索目标、切换视图或执行快捷命令…');
    expect(cmdInput).toBeTruthy();
    expect(screen.getAllByText('帕累托沙盘').length).toBeGreaterThan(0);
    expect(screen.getByText('跨目标全局日历')).toBeTruthy();
    expect(screen.getAllByText('认知孪生').length).toBeGreaterThan(0);

    // Chinese IME Guard: Escape with keyCode 229 or during composition must NOT close palette
    fireEvent.compositionStart(cmdInput);
    fireEvent.keyDown(window, { key: 'Escape', keyCode: 229 });
    expect(screen.getByPlaceholderText('搜索目标、切换视图或执行快捷命令…')).toBeTruthy();
    fireEvent.compositionEnd(cmdInput);

    // Wait past Safari 60ms cooldown before real Escape closes palette
    await new Promise((r) => setTimeout(r, 80));
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByPlaceholderText('搜索目标、切换视图或执行快捷命令…')).toBeNull();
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
      expect(screen.getByText(/关联任务/)).toBeTruthy();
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

    // First Esc closes task drawer, keeping copilot split open
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByLabelText('任务详情与执行记录')).toBeNull();
    });
    expect(screen.getByLabelText('AI 副驾分屏')).toBeTruthy();

    // Second Esc closes copilot split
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

  it('shows an actionable empty state for a goal that has no tasks yet', () => {
    renderWorkspace(['/?space=route']);

    fireEvent.click(screen.getByRole('button', { name: '新建目标' }));
    const input = screen.getByPlaceholderText('输入新目标名称后回车…');
    fireEvent.change(input, { target: { value: '备考雅思 7 分' } });
    fireEvent.submit(input.closest('form') as HTMLFormElement);

    expect(screen.getByText('这个目标还没有排期任务')).toBeTruthy();
    expect(screen.queryByLabelText('交互式路线星图画布')).toBeNull();
    expect(screen.queryByText('当前路线已锁定同步 · 全部不变量守护中')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '添加第一个任务' }));
    expect(screen.getByPlaceholderText('输入新任务标题，按回车添加到时间轴…')).toBeTruthy();
  });

  it('stacks tasks beyond the fourth and the ghost branch on separate rows', () => {
    renderWorkspace(['/?space=route']);

    fireEvent.click(screen.getByRole('tab', { name: '排期时间轴' }));
    fireEvent.click(screen.getByText('添加任务'));
    fireEvent.change(screen.getByPlaceholderText('输入新任务标题，按回车添加到时间轴…'), {
      target: { value: '补充接口超时重试用例' },
    });
    fireEvent.click(screen.getByText('添加'));
    fireEvent.click(screen.getByRole('tab', { name: '路线星图' }));

    const canvas = screen.getByLabelText('交互式路线星图画布');
    const ghost = canvas.querySelector<HTMLElement>('.react-flow__node[data-id="ghost-diff-2"]');
    const extraTask = canvas.querySelector<HTMLElement>('.react-flow__node[data-id^="task-manual-"]');
    expect(ghost).not.toBeNull();
    expect(extraTask).not.toBeNull();
    expect(ghost?.style.transform).not.toBe(extraTask?.style.transform);
  });

  it('opens DirectorBar via top bar capsule, ?director=1 deep link, and ⌘K, and drives all 6 defense tour steps + copilot handoff', async () => {
    renderWorkspace(['/?director=1']);

    // ?director=1 opens DirectorBar immediately and syncs document.title
    expect(screen.getByLabelText('答辩导览控制条')).toBeTruthy();
    expect(document.title).toBe('今日驾驶舱 · GoalRoute 2.0');

    // Top bar toggle closes and re-opens DirectorBar
    fireEvent.click(screen.getByRole('button', { name: '关闭答辩导览' }));
    await waitFor(() => {
      expect(screen.queryByLabelText('答辩导览控制条')).toBeNull();
    });

    // ⌘K opens DirectorBar via 「开启答辩导览模式」 and also exposes 「载入 2.0 演示数据」
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(screen.getByText('载入 2.0 演示数据')).toBeTruthy();
    fireEvent.click(screen.getByText('开启答辩导览模式'));
    await waitFor(() => {
      expect(screen.getByLabelText('答辩导览控制条')).toBeTruthy();
    });

    // Step 02: 路线星图 & 全局日历 + sub-view switch
    fireEvent.click(screen.getByRole('button', { name: '02 路线星图 & 全局日历' }));
    expect(screen.getByLabelText('交互式路线星图画布')).toBeTruthy();
    expect(document.title).toBe('路线与日历 · GoalRoute 2.0');
    fireEvent.click(screen.getByRole('button', { name: '全局日历' }));
    expect(screen.getByRole('tab', { name: '全局日历' }).getAttribute('aria-selected')).toBe('true');

    // Step 03: 白盒拓扑 & 红蓝审稿庭 + sub-action opens right 380px AI copilot split
    fireEvent.click(screen.getByRole('button', { name: '03 白盒拓扑 & 红蓝审稿庭' }));
    expect(screen.getByLabelText('白盒可视化演播室')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '联动 AI 副驾' }));
    await waitFor(() => {
      expect(screen.getByLabelText('AI 副驾分屏')).toBeTruthy();
    });

    // Step 04: 沙盘 & MUS X-Ray
    fireEvent.click(screen.getByRole('button', { name: '04 沙盘 & MUS X-Ray' }));
    fireEvent.click(screen.getByRole('button', { name: 'MUS 冲突' }));
    expect(screen.getByText(/MUS · Minimal/)).toBeTruthy();

    // Step 05: 时光机 & Diff 落锁
    fireEvent.click(screen.getByRole('button', { name: '05 时光机 & Diff 落锁' }));
    fireEvent.click(screen.getByRole('button', { name: 'Diff 审查' }));
    expect(screen.getAllByText('Diff 审查库').length).toBeGreaterThan(0);

    // Step 06: 认知记忆 & 微信/遥测
    fireEvent.click(screen.getByRole('button', { name: '06 认知记忆 & 微信/遥测' }));
    expect(screen.getByLabelText('个人智能体中枢')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '微信模拟' }));
    expect(screen.getAllByText('微信模拟器').length).toBeGreaterThan(0);

    // Step 01: Back to Today Bento
    fireEvent.click(screen.getByRole('button', { name: '01 今日 Bento 速记' }));
    expect(screen.getByRole('heading', { name: '今日驾驶舱' })).toBeTruthy();
  });
});
