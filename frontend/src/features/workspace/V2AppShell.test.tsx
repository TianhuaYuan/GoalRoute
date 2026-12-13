import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { V2WorkspacePreview } from './V2AppShell';

afterEach(() => {
  cleanup();
});

describe('V2WorkspacePreview (Mature Flagship Workspace)', () => {
  it('applies proposal atomically and supports 1-click undo rollback', () => {
    render(<V2WorkspacePreview />);

    expect(screen.getByText('应用变更')).toBeTruthy();
    expect(screen.getAllByText(/新增建议 · 12\/17/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByText('应用变更'));
    expect(screen.getByText('已应用排期调整，已完成任务保持不变')).toBeTruthy();
    expect(screen.getAllByText('编写 SSE 流式响应断开重试与异常信封单测').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByText('撤销'));
    expect(screen.getByText('应用变更')).toBeTruthy();
  });

  it('supports inline quick-add task, direct date shift, and real review analytics tab', () => {
    render(<V2WorkspacePreview />);

    // Direct 1-day shift right on timeline bar
    fireEvent.click(screen.getByLabelText('顺延「完成 SQLAlchemy 2.0 异步会话与乐观锁单元测试」1天'));
    expect(screen.getAllByText(/12\/13 截止/).length).toBeGreaterThan(0);

    // Inline quick-add task without AI chat
    fireEvent.click(screen.getByText('添加任务'));
    const input = screen.getByPlaceholderText('输入新任务标题，按回车添加到时间轴…');
    fireEvent.change(input, { target: { value: '补充接口超时重试用例' } });
    fireEvent.click(screen.getByText('添加'));
    expect(screen.getAllByText('补充接口超时重试用例').length).toBeGreaterThan(0);

    // Real functional Review tab (no fake placeholder!)
    fireEvent.click(screen.getByText('复盘'));
    expect(screen.getByText('近期执行与受阻记录')).toBeTruthy();
  });

  it('opens floating task sheet, logs time in 1 click, resets draft on switch, and closes on Escape', () => {
    render(<V2WorkspacePreview />);

    fireEvent.click(screen.getAllByText('梳理 Alembic 迁移可逆性脚本并验证降级路径')[0]);
    const textarea = screen.getByPlaceholderText('可选：补充本次进展备注…') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: '临时草稿内容' } });
    expect(textarea.value).toBe('临时草稿内容');

    fireEvent.click(screen.getAllByText('完成 SQLAlchemy 2.0 异步会话与乐观锁单元测试')[0]);
    const nextTextarea = screen.getByPlaceholderText('可选：补充本次进展备注…') as HTMLTextAreaElement;
    expect(nextTextarea.value).toBe('');

    fireEvent.click(screen.getByText('记录 30 分钟'));
    expect(screen.getByText(/推进 30 分钟/)).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByLabelText('任务详情与执行记录')).toBeNull();
  });

  it('supports sidebar inline goal creation and new planning conversation', () => {
    render(<V2WorkspacePreview />);

    fireEvent.click(screen.getByLabelText('新建目标'));
    const goalInput = screen.getByPlaceholderText('输入新目标名称后回车…');
    fireEvent.change(goalInput, { target: { value: '备考系统架构设计师认证' } });
    fireEvent.submit(goalInput.closest('form')!);
    expect(screen.getAllByText('备考系统架构设计师认证').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByLabelText('新建规划对话'));
    expect(screen.getByText('你好，Tianhua')).toBeTruthy();
    fireEvent.click(screen.getByText('重排本周受阻的 Alembic 与并发测试任务'));
    expect(screen.getByText('在路线图上预览差异')).toBeTruthy();
  });
});
