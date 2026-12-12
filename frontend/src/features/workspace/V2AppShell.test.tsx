import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { V2WorkspacePreview } from './V2AppShell';

describe('V2WorkspacePreview (Slice 0 Claude Warm Paper shell)', () => {
  it('renders chat workspace with open proposal canvas and applies proposal atomically', () => {
    render(<V2WorkspacePreview />);

    expect(screen.getByText('方案审阅画布')).toBeTruthy();
    expect(screen.getByText('确认并原子写入')).toBeTruthy();

    fireEvent.click(screen.getByText('确认并原子写入'));
    expect(screen.getByText('已原子写入并回读核对')).toBeTruthy();
  });

  it('switches to Today view and opens the 3-second task execution drawer', () => {
    render(<V2WorkspacePreview />);

    fireEvent.click(screen.getAllByText('今日焦点')[0]);
    expect(screen.getByText('优先处理（逾期或受阻）')).toBeTruthy();

    fireEvent.click(screen.getAllByText('梳理 Alembic 迁移可逆性脚本并验证降级路径')[0]);
    expect(screen.getByText('3 秒记一笔投入')).toBeTruthy();
  });
});
