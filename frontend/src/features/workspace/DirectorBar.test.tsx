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
    activeSpace: 'today',
    activeSubTab: 'graph',
    activeStudioView: 'topology',
    activeAgentHubTab: 'memory',
    dark: true,
    onClose: vi.fn(),
    onNavigate: vi.fn(),
    onDataSeeded: vi.fn(),
    ...overrides,
  };
}

describe('DirectorBar', () => {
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

  it('navigates across all 6 director steps and displays step-specific defense cues', () => {
    const onNavigate = vi.fn();
    render(<DirectorBar {...createDefaultProps({ onNavigate })} />);

    expect(DIRECTOR_STEPS).toHaveLength(6);
    expect(screen.getByText('01/06')).toBeTruthy();
    expect(screen.getByText(/自然语言速记捕获、北极星优先行动与主动巡检/)).toBeTruthy();

    const expectedTargets: DirectorNavigationTarget[] = [
      { space: 'today' },
      { space: 'route', subTab: 'graph' },
      { space: 'studio', studioView: 'topology' },
      { space: 'studio', studioView: 'sandbox' },
      { space: 'studio', studioView: 'timeline' },
      { space: 'agent-hub', agentHubTab: 'memory' },
    ];

    DIRECTOR_STEPS.forEach((step, idx) => {
      const btn = screen.getByRole('button', { name: `${step.code} ${step.label}` });
      fireEvent.click(btn);
      expect(onNavigate).toHaveBeenNthCalledWith(idx + 1, expectedTargets[idx]);
    });
  });

  it('auto-highlights active step and triggers same-screen sub-view capsules', () => {
    const onNavigate = vi.fn();
    const { rerender } = render(
      <DirectorBar
        {...createDefaultProps({
          activeSpace: 'route',
          activeSubTab: 'graph',
          onNavigate,
        })}
      />,
    );

    expect(screen.getByText('02/06')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: '02 路线星图 & 全局日历' }).getAttribute('aria-current'),
    ).toBe('step');

    fireEvent.click(screen.getByRole('button', { name: '全局日历' }));
    expect(onNavigate).toHaveBeenCalledWith({ space: 'route', subTab: 'calendar' });

    fireEvent.click(screen.getByRole('button', { name: '时间轴' }));
    expect(onNavigate).toHaveBeenCalledWith({ space: 'route', subTab: 'timeline' });

    // Active sub-view highlights its capsule and offers primary return
    rerender(
      <DirectorBar
        {...createDefaultProps({
          activeSpace: 'route',
          activeSubTab: 'calendar',
          onNavigate,
        })}
      />,
    );
    expect(screen.getByRole('button', { name: '全局日历' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: /返回主视角/ }));
    expect(onNavigate).toHaveBeenLastCalledWith({ space: 'route', subTab: 'graph' });

    // Step 04: Sandbox & MUS X-Ray
    rerender(
      <DirectorBar
        {...createDefaultProps({
          activeSpace: 'studio',
          activeStudioView: 'mus',
          onNavigate,
        })}
      />,
    );
    expect(screen.getByText('04/06')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'MUS 冲突' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'MUS 冲突' }));
    expect(onNavigate).toHaveBeenLastCalledWith({ space: 'studio', studioView: 'mus' });

    // Step 05: Timeline & Diff
    rerender(
      <DirectorBar
        {...createDefaultProps({
          activeSpace: 'studio',
          activeStudioView: 'timeline',
          onNavigate,
        })}
      />,
    );
    expect(screen.getByText('05/06')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Diff 审查' }));
    expect(onNavigate).toHaveBeenLastCalledWith({ space: 'studio', studioView: 'diff' });

    // Step 06: Agent Hub (Memory / WeChat / Telemetry)
    rerender(
      <DirectorBar
        {...createDefaultProps({
          activeSpace: 'agent-hub',
          activeAgentHubTab: 'memory',
          onNavigate,
        })}
      />,
    );
    expect(screen.getByText('06/06')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '微信模拟' }));
    expect(onNavigate).toHaveBeenLastCalledWith({ space: 'agent-hub', agentHubTab: 'wechat' });
    fireEvent.click(screen.getByRole('button', { name: '遥测雷达' }));
    expect(onNavigate).toHaveBeenLastCalledWith({ space: 'agent-hub', agentHubTab: 'telemetry' });
  });

  it('supports previous / next step navigation with boundary guards', () => {
    const onNavigate = vi.fn();
    const { rerender } = render(
      <DirectorBar {...createDefaultProps({ activeSpace: 'today', onNavigate })} />,
    );

    const prevBtn = screen.getByRole('button', { name: '上一步' }) as HTMLButtonElement;
    const nextBtn = screen.getByRole('button', { name: '下一步' }) as HTMLButtonElement;
    expect(prevBtn.disabled).toBe(true);
    expect(nextBtn.disabled).toBe(false);

    fireEvent.click(nextBtn);
    expect(onNavigate).toHaveBeenCalledWith({ space: 'route', subTab: 'graph' });

    rerender(
      <DirectorBar
        {...createDefaultProps({
          activeSpace: 'studio',
          activeStudioView: 'topology',
          onNavigate,
        })}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '上一步' }));
    expect(onNavigate).toHaveBeenLastCalledWith({ space: 'route', subTab: 'graph' });
    fireEvent.click(screen.getByRole('button', { name: '下一步' }));
    expect(onNavigate).toHaveBeenLastCalledWith({ space: 'studio', studioView: 'sandbox' });

    rerender(
      <DirectorBar
        {...createDefaultProps({
          activeSpace: 'agent-hub',
          activeAgentHubTab: 'memory',
          onNavigate,
        })}
      />,
    );
    expect((screen.getByRole('button', { name: '下一步' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: '上一步' }) as HTMLButtonElement).disabled).toBe(false);

    // Non-guided space ('settings') keeps prev disabled and next jumps to step 01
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
    expect(onNavigate).toHaveBeenLastCalledWith({ space: 'today' });
  });

  it('triggers copilot-linked sub-action on step 03 whitebox topology', () => {
    const onNavigate = vi.fn();
    render(
      <DirectorBar
        {...createDefaultProps({
          activeSpace: 'studio',
          activeStudioView: 'topology',
          onNavigate,
        })}
      />,
    );

    expect(screen.getByText('03/06')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '联动 AI 副驾' }));
    expect(onNavigate).toHaveBeenCalledWith({
      space: 'studio',
      studioView: 'topology',
      openCopilot: true,
    });
  });

  it('collapses into the compact floating pill, expands back, and triggers onClose', async () => {
    const onClose = vi.fn();
    const onNavigate = vi.fn();
    render(
      <DirectorBar
        {...createDefaultProps({
          activeSpace: 'today',
          dark: false,
          onClose,
          onNavigate,
        })}
      />,
    );

    const dock = screen.getByLabelText('答辩导览控制条');
    expect(dock.getAttribute('data-director-theme')).toBe('light');
    expect(dock.className).toContain('absolute');
    expect(dock.className).not.toContain('fixed');

    // Collapse to compact pill
    fireEvent.click(screen.getByRole('button', { name: '收起为微型药丸' }));
    await waitFor(() => {
      expect(screen.getByText('答辩导览 · 01/06')).toBeTruthy();
    });

    // Next step still works directly from collapsed pill
    fireEvent.click(screen.getByRole('button', { name: '下一步' }));
    expect(onNavigate).toHaveBeenCalledWith({ space: 'route', subTab: 'graph' });

    // Expand back to full dock
    fireEvent.click(screen.getByRole('button', { name: '展开答辩导览控制条' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '一键载入 2.0 数据' })).toBeTruthy();
    });

    // Close button calls onClose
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
    fireEvent.click(screen.getByRole('button', { name: '一键载入 2.0 数据' }));

    await waitFor(() => {
      expect(mockState.seedDemoData).toHaveBeenCalledTimes(1);
      expect(onDataSeeded).toHaveBeenCalledTimes(1);
      expect(mockState.toastSuccess).toHaveBeenCalledWith(
        '已载入 2.0 演示数据：3 个目标、18 项任务、9 条执行日志',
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
    fireEvent.click(screen.getByRole('button', { name: '一键载入 2.0 数据' }));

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
    fireEvent.click(screen.getByRole('button', { name: '一键载入 2.0 数据' }));

    await waitFor(() => {
      expect(mockState.resetMock20State).toHaveBeenCalledTimes(1);
      expect(onDataSeeded).toHaveBeenCalledTimes(1);
      expect(mockState.toastSuccess).toHaveBeenCalledWith('已载入 2.0 演示数据', {
        position: 'top-right',
      });
    });
    expect(mockState.seedDemoData).not.toHaveBeenCalled();
  });
});
