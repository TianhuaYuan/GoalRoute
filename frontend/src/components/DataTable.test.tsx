import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DataTable } from './DataTable';

// jsdom 不实现 matchMedia，部分 UI 组件在挂载时需要它。
if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

interface Row {
  id: string;
  name: string;
}

const columns = [
  { title: '编号', dataIndex: 'id' },
  { title: '名称', dataIndex: 'name' },
];

afterEach(() => cleanup());

describe('DataTable', () => {
  it('首次加载给行列表打开错峰', () => {
    render(<DataTable<Row> rowKey="id" columns={columns} dataSource={[{ id: 'A', name: '目标 A' }]} pagination={false} />);
    const table = screen.getByRole('table');
    expect(table.closest('.gr-table')).toBeTruthy();
    expect(table.querySelector('tbody[data-stagger="true"]')).toBeTruthy();
    expect(screen.getByText('目标 A')).toBeTruthy();
  });

  it('可关闭错峰，不改动表格内容', () => {
    render(
      <DataTable<Row>
        rowKey="id"
        columns={columns}
        dataSource={[{ id: 'B', name: '目标 B' }]}
        pagination={false}
        stagger={false}
      />,
    );
    expect(screen.getByRole('table').querySelector('tbody[data-stagger="true"]')).toBeNull();
    expect(screen.getByText('目标 B')).toBeTruthy();
  });

  it('defaultHidden 的列默认不出现在表头，入口留在「显示列」', () => {
    render(
      <DataTable<Row>
        rowKey="id"
        columns={[
          ...columns,
          { title: '备注', dataIndex: 'note', defaultHidden: true },
        ]}
        dataSource={[{ id: 'C', name: '目标 C', note: '备注 C' } as Row & { note: string }]}
        pagination={false}
      />,
    );

    expect(screen.queryByRole('columnheader', { name: '备注' })).toBeNull();
    expect(screen.getByRole('button', { name: '选择显示列' })).toBeTruthy();
  });
});
