import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { V2WorkspacePreview } from './V2AppShell';

afterEach(() => {
  cleanup();
});

describe('V2WorkspacePreview (Google M3 / Gemini Living Route)', () => {
  it('renders living route with inline ghost diff and applies proposal atomically', () => {
    render(<V2WorkspacePreview />);

    expect(screen.getByText('确认应用到路线')).toBeTruthy();
    expect(screen.getByText('新增预览')).toBeTruthy();

    fireEvent.click(screen.getByText('确认应用到路线'));
    expect(screen.getByText(/新路线已原子应用并回读核对/)).toBeTruthy();
  });

  it('opens the tonal execution sheet when clicking a route station', () => {
    render(<V2WorkspacePreview />);

    fireEvent.click(screen.getByText('梳理 Alembic 迁移可逆性脚本并验证降级路径'));
    expect(screen.getByText('记录本次投入')).toBeTruthy();
  });
});
