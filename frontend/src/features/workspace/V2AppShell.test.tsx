import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { V2WorkspacePreview } from './V2AppShell';

afterEach(() => {
  cleanup();
});

describe('V2WorkspacePreview (Google M3 / Gemini Living Route)', () => {
  it('applies proposal atomically: adds CREATE station and updates UPDATE stations', () => {
    render(<V2WorkspacePreview />);

    expect(screen.getByText('确认应用到路线')).toBeTruthy();
    expect(screen.getByText('新增预览')).toBeTruthy();

    fireEvent.click(screen.getByText('确认应用到路线'));
    expect(screen.getByText(/新路线已原子应用并回读核对/)).toBeTruthy();
    expect(screen.queryByText('新增预览')).toBeNull();
    // Newly created station persists in the real route
    expect(screen.getByText('编写 SSE 流式响应断开重试与异常信封单测')).toBeTruthy();
    // Updated station reflects new due date and planned minutes
    expect(screen.getByText(/截止 2026-12-15 · 已投 30 \/ 预计 75 分钟/)).toBeTruthy();
    expect(screen.getByText(/截止 2026-12-18 · 已投 0 \/ 预计 75 分钟/)).toBeTruthy();

    // Today view hides empty blocked section once resolved
    fireEvent.click(screen.getAllByText('今天')[0]);
    expect(screen.queryByText('逾期或受阻')).toBeNull();
  });

  it('opens tonal execution sheet and resets draft when switching stations', () => {
    render(<V2WorkspacePreview />);

    fireEvent.click(screen.getByText('梳理 Alembic 迁移可逆性脚本并验证降级路径'));
    const textarea = screen.getByPlaceholderText('记下本次具体进展…') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: '临时草稿内容' } });
    expect(textarea.value).toBe('临时草稿内容');

    // Switch to another station — draft must reset cleanly
    fireEvent.click(screen.getAllByText('完成 SQLAlchemy 2.0 异步会话与乐观锁单元测试')[0]);
    const nextTextarea = screen.getByPlaceholderText('记下本次具体进展…') as HTMLTextAreaElement;
    expect(nextTextarea.value).toBe('');
  });

  it('supports interactive parallel-future split curtain, pace dial, and focus clock', () => {
    render(<V2WorkspacePreview />);

    // Split curtain slider exists and snaps between modes
    const curtain = screen.getByRole('slider', { name: '拖动对比原计划与 AI 改道方案' });
    expect(curtain.getAttribute('aria-valuenow')).toBe('44');
    fireEvent.click(screen.getByText('AI 改道'));
    expect(curtain.getAttribute('aria-valuenow')).toBe('14');

    // Pace dial reacts live when compressed below planned load
    const dial = screen.getByLabelText('调节本周可用时间预算') as HTMLInputElement;
    fireEvent.change(dial, { target: { value: '210' } });
    expect(screen.getByText(/超出预算 60 分/)).toBeTruthy();

    // Focus clock toggles cleanly
    fireEvent.click(screen.getByText('开始专注'));
    expect(screen.getByText('暂停')).toBeTruthy();
  });

  it('supports creating a new plan chat with starters and switching back to prior sessions', () => {
    render(<V2WorkspacePreview />);

    fireEvent.click(screen.getByText('新规划'));
    expect(screen.getByText('你好，Tianhua')).toBeTruthy();
    expect(screen.getByText('帮我从零规划一条 3 个月技术学习路线')).toBeTruthy();

    // Switch back to previous session via session switcher
    fireEvent.click(screen.getByText('重排本周受阻的 Alembic 与并发测试任务'));
    expect(screen.getByText('在路线图上预览差异')).toBeTruthy();
  });
});
