import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button } from './ui/button';

/**
 * DataTable —— 列定义 + 排序 + 行选择 + 空态 + 分页 + 工具栏。
 * 来源：satnaing/shadcn-admin（MIT，Copyright Sat Naing 2024），
 * 原路径 src/components/data-table/data-table.tsx（DataTable 模式与工具栏/分页写法）；
 * 改动：改为受控的 antd 风格列 API，视觉换成原生 table + --gr-* token，加入行错峰与
 * reduced-motion 降级。组件只负责「怎么排、怎么翻页、怎么选」，列内容仍由页面定义。
 */
export interface DataTableColumn<T> {
  key?: string;
  title: ReactNode;
  dataIndex?: keyof T & string;
  /** 列宽（像素）；不传时由表格自动分配。 */
  width?: number;
  align?: 'left' | 'right' | 'center';
  ellipsis?: boolean;
  render?: (value: unknown, record: T, index: number) => ReactNode;
  /** 返回用于排序的值；不传则该列不可排序。 */
  sortValue?: (record: T) => string | number;
  fixed?: 'right';
}

export interface DataTablePagination {
  pageSize?: number;
  showSizeChanger?: boolean;
}

interface DataTableProps<T> {
  rowKey: keyof T & string;
  columns: DataTableColumn<T>[];
  dataSource: T[];
  pagination?: false | DataTablePagination;
  size?: 'small' | 'middle';
  stagger?: boolean;
  loading?: boolean;
  className?: string;
  scroll?: { x?: number };
  tableLayout?: 'fixed' | 'auto';
  locale?: { emptyText?: ReactNode };
  toolbar?: ReactNode;
  rowSelection?: {
    selectedRowKeys: string[];
    onChange: (keys: string[]) => void;
  };
  onRowClick?: (record: T) => void;
}

function cellValue<T>(column: DataTableColumn<T>, record: T): unknown {
  return column.dataIndex ? record[column.dataIndex] : undefined;
}

export function DataTable<T extends object>({
  rowKey,
  columns,
  dataSource,
  pagination = { pageSize: 20 },
  size = 'middle',
  stagger = true,
  loading = false,
  className,
  scroll,
  tableLayout = 'auto',
  locale,
  toolbar,
  rowSelection,
  onRowClick,
}: DataTableProps<T>) {
  const [sort, setSort] = useState<{ key: string; direction: 'asc' | 'desc' } | null>(null);
  const [page, setPage] = useState(1);

  const ordered = useMemo(() => {
    if (!sort) return dataSource;
    const column = columns.find((item) => (item.key ?? item.dataIndex) === sort.key);
    if (!column?.sortValue) return dataSource;
    return [...dataSource].sort((a, b) => {
      const av = column.sortValue!(a);
      const bv = column.sortValue!(b);
      const result = av < bv ? -1 : av > bv ? 1 : 0;
      return sort.direction === 'asc' ? result : -result;
    });
  }, [dataSource, columns, sort]);

  const pageSize = pagination ? pagination.pageSize ?? 20 : ordered.length;
  const pageCount = Math.max(1, Math.ceil(ordered.length / pageSize));
  const current = Math.min(page, pageCount);
  const visible = pagination ? ordered.slice((current - 1) * pageSize, current * pageSize) : ordered;

  const keyOf = (record: T) => String(record[rowKey]);
  const allSelected =
    rowSelection && visible.length > 0 && visible.every((record) => rowSelection.selectedRowKeys.includes(keyOf(record)));

  const toggleAll = () => {
    if (!rowSelection) return;
    if (allSelected) {
      rowSelection.onChange(rowSelection.selectedRowKeys.filter((key) => !visible.some((r) => keyOf(r) === key)));
    } else {
      rowSelection.onChange([...new Set([...rowSelection.selectedRowKeys, ...visible.map(keyOf)])]);
    }
  };

  return (
    <div className={cn('gr-table flex flex-col gap-2', className)}>
      {toolbar ? <div className="flex flex-wrap items-center gap-2">{toolbar}</div> : null}
      <div className="overflow-x-auto rounded-lg border border-[var(--gr-hairline)] bg-[var(--gr-surface)]">
        <table
          className={cn(
            'w-full border-collapse text-left',
            tableLayout === 'fixed' && 'table-fixed',
            size === 'small' ? 'text-xs' : 'text-sm',
          )}
          style={scroll?.x ? { minWidth: scroll.x } : undefined}
        >
          <thead>
            <tr className="border-b border-[var(--gr-hairline)]">
              {rowSelection ? (
                <th scope="col" className="w-10 px-3 py-2">
                  <input
                    type="checkbox"
                    aria-label="选择本页全部行"
                    checked={Boolean(allSelected)}
                    onChange={toggleAll}
                    className="size-3.5 accent-[var(--gr-accent)]"
                  />
                </th>
              ) : null}
              {columns.map((column) => {
                const id = column.key ?? column.dataIndex ?? String(column.title);
                const sorted = sort?.key === id ? sort.direction : null;
                return (
                  <th
                    key={id}
                    scope="col"
                    style={column.width ? { width: column.width } : undefined}
                    aria-sort={sorted ? (sorted === 'asc' ? 'ascending' : 'descending') : undefined}
                    className={cn(
                      'h-9 px-3 text-xs font-medium text-[var(--gr-muted)] tabular-nums',
                      column.align === 'right' && 'text-right',
                      column.align === 'center' && 'text-center',
                      column.fixed === 'right' && 'sticky right-0 z-10 bg-[var(--gr-surface)]',
                    )}
                  >
                    {column.sortValue ? (
                      <button
                        type="button"
                        onClick={() =>
                          setSort((prev) =>
                            prev?.key !== id
                              ? { key: id, direction: 'asc' }
                              : prev.direction === 'asc'
                                ? { key: id, direction: 'desc' }
                                : null,
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-sm text-xs font-medium text-[var(--gr-muted)] transition-colors hover:text-foreground"
                      >
                        {column.title}
                        <span aria-hidden="true" className="font-mono text-[10px]">
                          {sorted === 'asc' ? '↑' : sorted === 'desc' ? '↓' : '↕'}
                        </span>
                      </button>
                    ) : (
                      column.title
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className={stagger ? 'gr-stagger' : undefined}>
            {visible.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length + (rowSelection ? 1 : 0)}
                  className="px-3 py-10 text-center text-sm text-muted-foreground"
                >
                  {loading ? '正在读取…' : locale?.emptyText ?? '暂无数据'}
                </td>
              </tr>
            ) : (
              visible.map((record, index) => {
                const key = keyOf(record);
                const selected = rowSelection?.selectedRowKeys.includes(key) ?? false;
                return (
                  <tr
                    key={key}
                    data-state={selected ? 'selected' : undefined}
                    onClick={() => onRowClick?.(record)}
                    className={cn(
                      'border-b border-[var(--gr-hairline)] transition-colors duration-100 last:border-b-0',
                      'hover:bg-[var(--hover)]',
                      selected && 'bg-[var(--gr-neutral-bg)]',
                      onRowClick && 'cursor-pointer',
                    )}
                    style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }}
                  >
                    {rowSelection ? (
                      <td className="px-3 py-2" onClick={(event) => event.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`选择 ${key}`}
                          checked={selected}
                          onChange={() => {
                            rowSelection.onChange(
                              selected
                                ? rowSelection.selectedRowKeys.filter((item) => item !== key)
                                : [...rowSelection.selectedRowKeys, key],
                            );
                          }}
                          className="size-3.5 accent-[var(--gr-accent)]"
                        />
                      </td>
                    ) : null}
                    {columns.map((column) => {
                      const id = column.key ?? column.dataIndex ?? String(column.title);
                      const raw = cellValue(column, record);
                      const content = column.render
                        ? column.render(raw, record, index)
                        : ((raw ?? '—') as ReactNode);
                      return (
                        <td
                          key={id}
                          className={cn(
                            'px-3',
                            size === 'small' ? 'py-1.5' : 'py-2',
                            column.align === 'right' && 'text-right',
                            column.align === 'center' && 'text-center',
                            column.ellipsis && 'max-w-0 truncate',
                            column.fixed === 'right' && 'sticky right-0 z-10 bg-[var(--gr-surface)]',
                          )}
                          title={column.ellipsis ? String(raw ?? '') : undefined}
                        >
                          {content}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {pagination ? (
        <div className="flex items-center justify-between gap-3 px-0.5 text-xs text-muted-foreground">
          <span className="tabular-nums">
            {ordered.length === 0
              ? '0 条'
              : `${(current - 1) * pageSize + 1}-${Math.min(current * pageSize, ordered.length)} / ${ordered.length} 条`}
          </span>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2"
              disabled={current <= 1}
              onClick={() => setPage((value) => Math.max(1, value - 1))}
            >
              <ChevronLeft className="size-3.5" />
              上一页
            </Button>
            <span className="tabular-nums">
              {current} / {pageCount}
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2"
              disabled={current >= pageCount}
              onClick={() => setPage((value) => Math.min(pageCount, value + 1))}
            >
              下一页
              <ChevronRight className="size-3.5" />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
