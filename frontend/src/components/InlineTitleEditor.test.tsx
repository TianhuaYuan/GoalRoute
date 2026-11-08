import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InlineTitleEditor } from './InlineTitleEditor';

const ok = (message = '已保存') => Promise.resolve({ ok: true, message });

afterEach(cleanup);

const triggerName = '修改「原任务」的标题';
const inputName = '「原任务」的标题';

describe('InlineTitleEditor', () => {
  it('点标题进入编辑，Enter 保存去掉首尾空格的新标题', async () => {
    const onSave = vi.fn(ok);
    const { rerender } = render(<InlineTitleEditor title="原任务" onSave={onSave} />);

    fireEvent.click(screen.getByRole('button', { name: triggerName }));
    const input = screen.getByLabelText(inputName) as HTMLInputElement;
    expect(input.value).toBe('原任务');

    fireEvent.change(input, { target: { value: '  新标题  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(onSave).toHaveBeenCalledWith('新标题'));
    await waitFor(() => expect(screen.queryByLabelText(inputName)).toBeNull());

    rerender(<InlineTitleEditor title="新标题" onSave={onSave} />);
    expect(screen.getByRole('button', { name: '修改「新标题」的标题' })).toBeTruthy();
  });

  it('Esc 取消：不保存，值仍是原标题', () => {
    const onSave = vi.fn(ok);
    render(<InlineTitleEditor title="原任务" onSave={onSave} />);

    fireEvent.click(screen.getByRole('button', { name: triggerName }));
    const input = screen.getByLabelText(inputName);
    fireEvent.change(input, { target: { value: '临时输入' } });
    fireEvent.keyDown(input, { key: 'Escape' });

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: triggerName })).toBeTruthy();
    expect(screen.queryByText('临时输入')).toBeNull();
  });

  it('失焦保存', async () => {
    const onSave = vi.fn(ok);
    render(<InlineTitleEditor title="原任务" onSave={onSave} />);

    fireEvent.click(screen.getByRole('button', { name: triggerName }));
    const input = screen.getByLabelText(inputName);
    fireEvent.change(input, { target: { value: '新标题' } });
    fireEvent.blur(input);

    await waitFor(() => expect(onSave).toHaveBeenCalledWith('新标题'));
  });

  it('保存失败时退出编辑并显示原标题，不留半截输入', async () => {
    const onSave = vi.fn(async () => ({ ok: false, message: '版本已变化，请刷新。' }));
    render(<InlineTitleEditor title="原任务" onSave={onSave} />);

    fireEvent.click(screen.getByRole('button', { name: triggerName }));
    const input = screen.getByLabelText(inputName);
    fireEvent.change(input, { target: { value: '被拒绝的标题' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(onSave).toHaveBeenCalledWith('被拒绝的标题'));
    await waitFor(() => expect(screen.queryByLabelText(inputName)).toBeNull());
    expect(screen.getByRole('button', { name: triggerName })).toBeTruthy();
    expect(screen.queryByText('被拒绝的标题')).toBeNull();
  });
});
