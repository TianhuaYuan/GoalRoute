import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssistantPreferences } from './AssistantPreferences';

const mocks = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn() }));
vi.mock('../api/client', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api/client')>(),
  getAssistantPreferences: mocks.get, updateAssistantPreferences: mocks.update,
}));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('AssistantPreferences', () => {
  it('保存个人提醒范围并支持恢复默认', async () => {
    mocks.get.mockResolvedValue({ dueSoonDays: null, effectiveDueSoonDays: 3 });
    mocks.update.mockResolvedValueOnce({ dueSoonDays: 7, effectiveDueSoonDays: 7 })
      .mockResolvedValueOnce({ dueSoonDays: null, effectiveDueSoonDays: 3 });
    const onSaved = vi.fn();
    render(<AssistantPreferences onSaved={onSaved} />);
    fireEvent.click(screen.getByText('提醒设置'));
    const input = await screen.findByLabelText('提前天数（0–30）') as HTMLInputElement;
    expect(input.value).toBe('3');
    fireEvent.change(input, { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(7));
    expect(await screen.findByText('提醒范围已保存。')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '恢复默认' }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(null));
    await waitFor(() => expect(input.value).toBe('3'));
    expect(onSaved).toHaveBeenCalledTimes(2);
  });
});
