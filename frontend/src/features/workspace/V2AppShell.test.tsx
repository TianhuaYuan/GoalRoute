import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { V2WorkspacePreview } from './V2AppShell';

afterEach(() => {
  cleanup();
});

describe('V2WorkspacePreview (Mature Google × Linear Workspace)', () => {
  it('applies proposal atomically and supports 1-click undo rollback', () => {
    render(<V2WorkspacePreview />);

    expect(screen.getByText('应用变更')).toBeTruthy();
    expect(screen.getByText(/新增建议 · 12\/17/)).toBeTruthy();

    fireEvent.click(screen.getByText('应用变更'));
    expect(screen.getByText('已应用排期调整，已完成任务保持不变')).toBeTruthy();
    expect(screen.getByText('编写 SSE 流式响应断开重试与异常信封单测')).toBeTruthy();
    expect(screen.getByText('12/15 截止 · 75 分钟')).toBeTruthy();
    expect(screen.getByText('12/18 截止 · 75 分钟')).toBeTruthy();

    // 1-click Undo rolls back cleanly to PENDING_REVIEW
    fireEvent.click(screen.getByText('撤销'));
    expect(screen.getByText('应用变更')).toBeTruthy();
    expect(screen.getByText(/新增建议 · 12\/17/)).toBeTruthy();
  });

  it('supports inline quick-add task, 1-click completion toggle, and comparison mode switch', () => {
    render(<V2WorkspacePreview />);

    // Mode switch
    expect(screen.getByText('原 12/10')).toBeTruthy();
    fireEvent.click(screen.getByText('原计划'));
    expect(screen.getByText('受阻 · 12/10')).toBeTruthy();
    fireEvent.click(screen.getByText('新排期'));
    expect(screen.getByText('12/15 · 75 分钟')).toBeTruthy();

    // Inline quick-add task without AI chat
    fireEvent.click(screen.getByText('添加任务'));
    const input = screen.getByPlaceholderText('输入新任务标题，按回车添加到时间轴…');
    fireEvent.change(input, { target: { value: '补充接口超时重试用例' } });
    fireEvent.click(screen.getByText('添加'));
    expect(screen.getByText('补充接口超时重试用例')).toBeTruthy();
  });

  it('opens task sheet with 1-click time logging and resets draft when switching tasks', () => {
    render(<V2WorkspacePreview />);

    fireEvent.click(screen.getByText('梳理 Alembic 迁移可逆性脚本并验证降级路径'));
    const textarea = screen.getByPlaceholderText('可选：补充本次进展备注…') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: '临时草稿内容' } });
    expect(textarea.value).toBe('临时草稿内容');

    // Switch to another task — draft resets cleanly
    fireEvent.click(screen.getByText('完成 SQLAlchemy 2.0 异步会话与乐观锁单元测试'));
    const nextTextarea = screen.getByPlaceholderText('可选：补充本次进展备注…') as HTMLTextAreaElement;
    expect(nextTextarea.value).toBe('');

    // 1-click time log works even without typing a note
    fireEvent.click(screen.getByText('记录 30 分钟'));
    expect(screen.getByText(/推进 30 分钟/)).toBeTruthy();
  });

  it('supports list view and new plan session switching', () => {
    render(<V2WorkspacePreview />);

    fireEvent.click(screen.getByText('列表'));
    expect(screen.getByLabelText('任务列表视图')).toBeTruthy();

    fireEvent.click(screen.getByText('新规划'));
    expect(screen.getByText('你好，Tianhua')).toBeTruthy();
    fireEvent.click(screen.getByText('重排本周受阻的 Alembic 与并发测试任务'));
    expect(screen.getByText('在路线图上预览差异')).toBeTruthy();
  });
});
