import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DirectorBarProps, DirectorNavigationTarget } from './DirectorBar';

const mockState = vi.hoisted(() => ({
  isApi: true,
  seedDemoData: vi.fn(),
  resetMock20State: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('../../data/source', () => ({
  get IS_API() {
    return mockState.isApi;
  },
  get DATA_SOURCE() {
    return mockState.isApi ? 'api' : 'mock';
  },
}));

vi.mock('../../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/client')>();
  return {
    ...actual,
    seedDemoData: (...args: unknown[]) => mockState.seedDemoData(...args),
  };
});

vi.mock('../../api/mock20', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/mock20')>();
  return {
    ...actual,
    resetMock20State: (...args: unknown[]) => mockState.resetMock20State(...args),
  };
});

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    success: (...args: unknown[]) => mockState.toastSuccess(...args),
    error: (...args: unknown[]) => mockState.toastError(...args),
  }),
}));

import { HttpError } from '../../api/client';
import { DIRECTOR_STEPS, DirectorBar } from './DirectorBar';

function createDefaultProps(overrides: Partial<DirectorBarProps> = {}): DirectorBarProps {
  return {
    open: true,
    activeSpace: 'home',
    activePlanTab: 'route',
    activeMemoryTab: 'cognitive',
    activeConnectTab: 'wechat',
    activeSubTab: 'graph',
    activeStudioView: 'sandbox',
    activeAgentHubTab: 'cognitive',
    dark: true,
    onClose: vi.fn(),
    onNavigate: vi.fn(),
    onDataSeeded: vi.fn(),
    ...overrides,
  };
}

describe('DirectorBar (GoalRoute 4.0)', () => {
  beforeEach(() => {
    mockState.isApi = true;
    mockState.seedDemoData.mockReset();
    mockState.resetMock20State.mockReset();
    mockState.toastSuccess.mockReset();
    mockState.toastError.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('renders nothing when open is false', () => {
    const { container } = render(<DirectorBar {...createDefaultProps({ open: false })} />);
    expect(container.firstChild).toBeNull();
    expect(screen.queryByLabelText('答辩导览控制条')).toBeNull();
  });

  it('navigates across all 6 GoalRoute 4.0 steps covering all 4 core spaces with jargon-free Chinese copy', () => {
    const onNavigate = vi.fn();
    render(<DirectorBar {...createDefaultProps({ onNavigate })} />);

    expect(DIRECTOR_STEPS).toHaveLength(6);
    expect(screen.getByText('01/06')).toBeTruthy();
    expect(screen.getByText(/今日首要行动焦点、一句话自然语言速记与主动巡检提醒/)).toBeTruthy();

    const expectedTargets: DirectorNavigationTarget[] = [
      { space: 'home' },
      { space: 'plan', planTab: 'route', subTab: 'graph' },
      { space: 'plan', planTab: 'simulate', studioView: 'sandbox' },
      { space: 'plan', planTab: 'dojo' },
      { space: 'memory', memoryTab: 'cognitive', agentHubTab: 'cognitive' },
      { space: 'connect', connectTab: 'wechat', agentHubTab: 'wechat' },
    ];

    DIRECTOR_STEPS.forEach((step, idx) => {
      const btn = screen.getByRole('button', { name: `${step.code} ${step.label}` });
      fireEvent.click(btn);
      expect(onNavigate).toHaveBeenNthCalledWith(idx + 1, expectedTargets[idx]);
    });
  });

  it('auto-highlights active step and triggers same-screen sub-view capsules across all 4 spaces', () => {
    const onNavigate = vi.fn();
    const { rerender } = render(
      <DirectorBar
        {...createDefaultProps({
          activeSpace: 'plan',
          activePlanTab: 'route',
          activeSubTab: 'graph',
          onNavigate,
        })}
      />,
    );

    expect(screen.getByText('02/06')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: '02 计划与执行 · 路线与日程' }).getAttribute('aria-current'),
    ).toBe('step');

    fireEvent.click(screen.getByRole('button', { name: '全局日程' }));
    expect(onNavigate).toHaveBeenCalledWith({ space: 'plan', planTab: 'route', subTab: 'calendar' });

    fireEvent.click(screen.getByRole('button', { name: '排期时间轴' }));
    expect(onNavigate).toHaveBeenCalledWith({ space: 'plan', planTab: 'route', subTab: 'timeline' });

    rerender(
      <DirectorBar
        {...createDefaultProps({
          activeSpace: 'plan',
          activePlanTab: 'route',
          activeSubTab: 'calendar',
          onNavigate,
        })}
      />,
    );
    expect(screen.getByRole('button', { name: '全局日程' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: /返回主视角/ }));
    expect(onNavigate).toHaveBeenLastCalledWith({ space: 'plan', planTab: 'route', subTab: 'graph' });

    rerender(
      <DirectorBar
        {...createDefaultProps({
          activeSpace: 'plan',
          activePlanTab: 'simulate',
          activeStudioView: 'mus',
          onNavigate,
        })}
      />,
    );
    expect(screen.getByText('03/06')).toBeTruthy();
    expect(screen.getByRole('button', { name: '冲突诊断' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: '联动 AI 副驾' }));
    expect(onNavigate).toHaveBeenLastCalledWith({
      space: 'plan',
      planTab: 'simulate',
      studioView: 'topology',
      openCopilot: true,
    });

    rerender(
      <DirectorBar
        {...createDefaultProps({
          activeSpace: 'plan',
          activePlanTab: 'dojo',
          onNavigate,
        })}
      />,
    );
    expect(screen.getByText('04/06')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '专注与复盘' }));
    expect(onNavigate).toHaveBeenLastCalledWith({ space: 'plan', planTab: 'focus' });

    rerender(
      <DirectorBar
        {...createDefaultProps({
          activeSpace: 'memory',
          activeMemoryTab: 'cognitive',
          onNavigate,
        })}
      />,
    );
    expect(screen.getByText('05/06')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '方法卡与例行' }));
    expect(onNavigate).toHaveBeenLastCalledWith({
      space: 'memory',
      memoryTab: 'skills',
      agentHubTab: 'skills',
    });

    rerender(
      <DirectorBar
        {...createDefaultProps({
          activeSpace: 'connect',
          activeConnectTab: 'wechat',
          onNavigate,
        })}
      />,
    );
    expect(screen.getByText('06/06')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '开放 MCP 与外部 AI' }));
    expect(onNavigate).toHaveBeenLastCalledWith({
      space: 'connect',
      connectTab: 'mcp',
      agentHubTab: 'mcp',
    });
    fireEvent.click(screen.getByRole('button', { name: '导入与同步' }));
    expect(onNavigate).toHaveBeenLastCalledWith({
      space: 'connect',
      connectTab: 'import',
      agentHubTab: 'telemetry',
    });
  });

  it('supports previous / next step navigation with boundary guards', () => {
    const onNavigate = vi.fn();
    const { rerender } = render(
      <DirectorBar {...createDefaultProps({ activeSpace: 'home', onNavigate })} />,
    );

    const prevBtn = screen.getByRole('button', { name: '上一步' }) as HTMLButtonElement;
    const nextBtn = screen.getByRole('button', { name: '下一步' }) as HTMLButtonElement;
    expect(prevBtn.disabled).toBe(true);
    expect(nextBtn.disabled).toBe(false);

    fireEvent.click(nextBtn);
    expect(onNavigate).toHaveBeenCalledWith({ space: 'plan', planTab: 'route', subTab: 'graph' });

    rerender(
      <DirectorBar
        {...createDefaultProps({
          activeSpace: 'plan',
          activePlanTab: 'simulate',
          activeStudioView: 'sandbox',
          onNavigate,
        })}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '上一步' }));
    expect(onNavigate).toHaveBeenLastCalledWith({ space: 'plan', planTab: 'route', subTab: 'graph' });
    fireEvent.click(screen.getByRole('button', { name: '下一步' }));
    expect(onNavigate).toHaveBeenLastCalledWith({ space: 'plan', planTab: 'dojo' });

    rerender(
      <DirectorBar
        {...createDefaultProps({
          activeSpace: 'connect',
          activeConnectTab: 'wechat',
          onNavigate,
        })}
      />,
    );
    expect((screen.getByRole('button', { name: '下一步' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: '上一步' }) as HTMLButtonElement).disabled).toBe(false);

    rerender(
      <DirectorBar
        {...createDefaultProps({
          activeSpace: 'settings',
          onNavigate,
        })}
      />,
    );
    expect(screen.getByText('--/06')).toBeTruthy();
    expect((screen.getByRole('button', { name: '上一步' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '下一步' }));
    expect(onNavigate).toHaveBeenLastCalledWith({ space: 'home' });
  });

  it('collapses into the compact floating pill, supports embedded mode inside BottomDockStack, and triggers onClose', async () => {
    const onClose = vi.fn();
    const onNavigate = vi.fn();
    render(
      <DirectorBar
        {...createDefaultProps({
          activeSpace: 'home',
          dark: false,
          embedded: true,
          onClose,
          onNavigate,
        })}
      />,
    );

    const dock = screen.getByLabelText('答辩导览控制条');
    expect(dock.getAttribute('data-director-theme')).toBe('light');
    expect(dock.className).toContain('relative');
    expect(dock.className).not.toContain('fixed');

    fireEvent.click(screen.getByRole('button', { name: '收起为微型药丸' }));
    await waitFor(() => {
      expect(screen.getByText('答辩导览 · 01/06')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: '下一步' }));
    expect(onNavigate).toHaveBeenCalledWith({ space: 'plan', planTab: 'route', subTab: 'graph' });

    fireEvent.click(screen.getByRole('button', { name: '展开答辩导览控制条' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '一键载入演示数据' })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: '关闭答辩导览条' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('calls seedDemoData in API mode, refreshes shell via onDataSeeded, and surfaces summary toast', async () => {
    mockState.isApi = true;
    mockState.seedDemoData.mockResolvedValueOnce({
      seeded: true,
      goalIds: ['g-1', 'g-2', 'g-3'],
      goalCount: 3,
      taskCount: 18,
      logCount: 9,
    });
    const onDataSeeded = vi.fn().mockResolvedValue(undefined);

    render(<DirectorBar {...createDefaultProps({ onDataSeeded })} />);
    fireEvent.click(screen.getByRole('button', { name: '一键载入演示数据' }));

    await waitFor(() => {
      expect(mockState.seedDemoData).toHaveBeenCalledTimes(1);
      expect(onDataSeeded).toHaveBeenCalledTimes(1);
      expect(mockState.toastSuccess).toHaveBeenCalledWith(
        '已载入演示数据：3 个目标、18 项任务、9 条执行日志',
        { position: 'top-right' },
      );
    });
    expect(mockState.resetMock20State).not.toHaveBeenCalled();
  });

  it('surfaces clear error toast when seedDemoData fails in API mode', async () => {
    mockState.isApi = true;
    mockState.seedDemoData.mockRejectedValueOnce(new HttpError(401, 'UNAUTHORIZED', '未登录'));
    const onDataSeeded = vi.fn();

    render(<DirectorBar {...createDefaultProps({ onDataSeeded })} />);
    fireEvent.click(screen.getByRole('button', { name: '一键载入演示数据' }));

    await waitFor(() => {
      expect(mockState.toastError).toHaveBeenCalledWith(
        '载入演示数据失败：当前未登录或会话已过期，请登录后重试',
        { position: 'top-right' },
      );
    });
    expect(onDataSeeded).not.toHaveBeenCalled();
  });

  it('calls resetMock20State and onDataSeeded in mock mode with success toast', async () => {
    mockState.isApi = false;
    const onDataSeeded = vi.fn().mockResolvedValue(undefined);

    render(<DirectorBar {...createDefaultProps({ onDataSeeded })} />);
    fireEvent.click(screen.getByRole('button', { name: '一键载入演示数据' }));

    await waitFor(() => {
      expect(mockState.resetMock20State).toHaveBeenCalledTimes(1);
      expect(onDataSeeded).toHaveBeenCalledTimes(1);
      expect(mockState.toastSuccess).toHaveBeenCalledWith('已载入演示数据', {
        position: 'top-right',
      });
    });
    expect(mockState.seedDemoData).not.toHaveBeenCalled();
  });
});
