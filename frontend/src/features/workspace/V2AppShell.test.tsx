import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { V2WorkspacePreview } from './V2AppShell';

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
  cleanup();
});

describe('V2WorkspacePreview (React Flow + ECharts + Motion + cmdk Flagship)', () => {
  it('renders React Flow route graph, applies AI proposal atomically, and supports undo', () => {
    render(<V2WorkspacePreview />);

    expect(screen.getByLabelText('交互式路线星图画布')).toBeTruthy();
    expect(screen.getAllByText('应用变更').length).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByText('应用变更')[0]);
    expect(screen.getByText('已应用排期调整，已完成任务保持不变')).toBeTruthy();

    fireEvent.click(screen.getByText('撤销'));
    expect(screen.getAllByText('应用变更').length).toBeGreaterThan(0);
  });

  it('switches cleanly between 路线星图, 排期时间轴 (with quick-add), and 效能复盘', () => {
    render(<V2WorkspacePreview />);

    fireEvent.click(screen.getByText('排期时间轴'));
    expect(screen.getByLabelText('目标路线时间轴')).toBeTruthy();

    fireEvent.click(screen.getByText('添加任务'));
    const input = screen.getByPlaceholderText('输入新任务标题，按回车添加到时间轴…');
    fireEvent.change(input, { target: { value: '补充接口超时重试用例' } });
    fireEvent.click(screen.getByText('添加'));
    expect(screen.getAllByText('补充接口超时重试用例').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByText('效能复盘'));
    expect(screen.getByText('每周计划与实际投入趋势')).toBeTruthy();
    expect(screen.getByText('任务状态分布')).toBeTruthy();
  });

  it('opens cmdk command palette with Cmd+K and floating task drawer with 1-click logging', () => {
    render(<V2WorkspacePreview />);

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(screen.getByPlaceholderText('搜索目标、切换视图或执行快捷命令…')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });

    fireEvent.click(screen.getAllByText('梳理 Alembic 迁移可逆性脚本并验证降级路径')[0]);
    fireEvent.click(screen.getByText('记录 30 分钟'));
    expect(screen.getByText(/推进 30 分钟/)).toBeTruthy();
  });
});
