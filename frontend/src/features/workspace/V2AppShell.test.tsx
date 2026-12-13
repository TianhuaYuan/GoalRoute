import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { V2WorkspacePreview } from './V2AppShell';

afterEach(() => {
  cleanup();
});

describe('V2WorkspacePreview (Google × Linear Roadmap)', () => {
  it('applies proposal atomically: adds CREATE row and updates UPDATE dates on timeline', () => {
    render(<V2WorkspacePreview />);

    expect(screen.getByText('确认应用到路线')).toBeTruthy();
    expect(screen.getByText('新增预览')).toBeTruthy();

    fireEvent.click(screen.getByText('确认应用到路线'));
    expect(screen.getByText(/新路线已原子应用并回读核对/)).toBeTruthy();
    expect(screen.queryByText('新增预览')).toBeNull();
    expect(screen.getByText('编写 SSE 流式响应断开重试与异常信封单测')).toBeTruthy();
    expect(screen.getByText(/截止 12-15 · 75 分钟/)).toBeTruthy();
    expect(screen.getByText(/截止 12-18 · 75 分钟/)).toBeTruthy();

    fireEvent.click(screen.getAllByText('今天')[0]);
    expect(screen.queryByText('逾期或受阻')).toBeNull();
  });

  it('switches timeline comparison modes cleanly between 原计划, 对比变更, and 新排期', () => {
    render(<V2WorkspacePreview />);

    expect(screen.getByText('原 12-10')).toBeTruthy();
    expect(screen.getByText('12-15 · 75分')).toBeTruthy();

    fireEvent.click(screen.getByText('原计划'));
    expect(screen.getByText('受阻逾期 · 12-10')).toBeTruthy();
    expect(screen.queryByText('12-15 · 75分')).toBeNull();

    fireEvent.click(screen.getByText('新排期'));
    expect(screen.getByText('12-15 · 75分')).toBeTruthy();
    expect(screen.queryByText('原 12-10')).toBeNull();
  });

  it('opens execution sheet and resets draft when switching roadmap rows', () => {
    render(<V2WorkspacePreview />);

    fireEvent.click(screen.getByText('梳理 Alembic 迁移可逆性脚本并验证降级路径'));
    const textarea = screen.getByPlaceholderText('记下本次具体进展…') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: '临时草稿内容' } });
    expect(textarea.value).toBe('临时草稿内容');

    fireEvent.click(screen.getByText('完成 SQLAlchemy 2.0 异步会话与乐观锁单元测试'));
    const nextTextarea = screen.getByPlaceholderText('记下本次具体进展…') as HTMLTextAreaElement;
    expect(nextTextarea.value).toBe('');
  });

  it('supports creating a new plan chat with starters and switching back to prior sessions', () => {
    render(<V2WorkspacePreview />);

    fireEvent.click(screen.getByText('新规划'));
    expect(screen.getByText('你好，Tianhua')).toBeTruthy();
    expect(screen.getByText('帮我从零规划一条 3 个月技术学习路线')).toBeTruthy();

    fireEvent.click(screen.getByText('重排本周受阻的 Alembic 与并发测试任务'));
    expect(screen.getByText('在路线图上预览差异')).toBeTruthy();
  });
});
