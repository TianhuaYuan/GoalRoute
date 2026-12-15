import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GoalCreateDialog } from './GoalCreateDialog';

afterEach(() => {
  cleanup();
});

function fillValidForm() {
  fireEvent.change(screen.getByLabelText('目标名称'), { target: { value: '八周 Python 基础' } });
  fireEvent.change(screen.getByLabelText('分类'), { target: { value: '学习' } });
  fireEvent.change(screen.getByLabelText('截止日期'), { target: { value: '2027-02-01' } });
  fireEvent.change(screen.getByLabelText('每周可投入小时数'), { target: { value: '2.5' } });
  fireEvent.change(screen.getByLabelText('完成标准'), { target: { value: '能独立完成一个小项目' } });
}

describe('GoalCreateDialog', () => {
  it('空表单提交时逐项提示必填，不调用保存', async () => {
    const onCreate = vi.fn();
    render(<GoalCreateDialog open onClose={() => {}} onCreate={onCreate} />);
    fireEvent.submit(screen.getByRole('dialog').querySelector('form') as HTMLFormElement);
    expect(await screen.findAllByRole('alert')).toHaveLength(5);
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('按接口字段提交：小时换算成分钟，优先级取所选值', async () => {
    const onCreate = vi.fn().mockResolvedValue(true);
    const onClose = vi.fn();
    render(<GoalCreateDialog open onClose={onClose} onCreate={onCreate} />);
    fillValidForm();
    fireEvent.click(screen.getByRole('button', { name: '高' }));
    fireEvent.click(screen.getByRole('button', { name: '创建目标' }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate).toHaveBeenCalledWith({
      title: '八周 Python 基础',
      category: '学习',
      priority: '高',
      dueDate: '2027-02-01',
      weeklyAvailableMinutes: 150,
      completionCriteria: '能独立完成一个小项目',
    });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('保存失败时保持打开，不清空已填内容', async () => {
    const onCreate = vi.fn().mockResolvedValue(false);
    const onClose = vi.fn();
    render(<GoalCreateDialog open onClose={onClose} onCreate={onCreate} />);
    fillValidForm();
    fireEvent.click(screen.getByRole('button', { name: '创建目标' }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onClose).not.toHaveBeenCalled();
    expect((screen.getByLabelText('目标名称') as HTMLInputElement).value).toBe('八周 Python 基础');
  });

  it('未打开时不渲染', () => {
    render(<GoalCreateDialog open={false} onClose={() => {}} onCreate={vi.fn()} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
