import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { V2WorkspacePreview } from './V2AppShell';

describe('V2WorkspacePreview (De-AI Claude Warm Paper shell)', () => {
  it('renders document-first proposal canvas and applies proposal atomically', () => {
    render(<V2WorkspacePreview />);

    expect(screen.getByText('第 2 周排期调整')).toBeTruthy();
    expect(screen.getByText('确认应用')).toBeTruthy();

    fireEvent.click(screen.getByText('确认应用'));
    expect(screen.getByText('已应用并回读核对')).toBeTruthy();
  });

  it('switches to Today view and opens the minimalist execution drawer', () => {
    render(<V2WorkspacePreview />);

    fireEvent.click(screen.getAllByTitle('今天')[0]);
    expect(screen.getByText('逾期或受阻')).toBeTruthy();

    fireEvent.click(screen.getAllByText('梳理 Alembic 迁移可逆性脚本并验证降级路径')[0]);
    expect(screen.getByText('记录投入')).toBeTruthy();
  });
});
