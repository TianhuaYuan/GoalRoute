import { ChevronLeft, ChevronRight, Columns3, Search, X } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useMemo, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import { Input } from './ui/input';

/**
 * DataTable —— 列定义 + 排序 + 行选择 + 空态 + 分页 + 工具栏。
 * 来源：satnaing/shadcn-admin（MIT，Copyright Sat Naing 2024），
 * 原路径 src/components/data-table/data-table.tsx 与 data-table-toolbar.tsx；
 * 改动：改为受控的 antd 风格列 API，视觉换成原生 table + shadcn token，
 * 内置「搜索 / 列显隐 / 已选条数」工具条；行错峰交给 motion 的 stagger。
 */
export interface DataTableColumn<T> {
  key?: string;
  title: ReactNode;
  dataIndex?: keyof T & string;
  /** 列宽（像素）；不传时由表格自动分配。 */
  width?: number;
  /** 自适应列的下限（像素）：只在计算表格最小宽时使用，配合不传 width 的列。 */
  minWidth?: number;
  align?: 'left' | 'right' | 'center';
  ellipsis?: boolean;
  render?: (value: unknown, record: T, index: number) => ReactNode;
  /** 返回用于排序的值；不传则该列不可排序。 */
  sortValue?: (record: T) => string | number;
  fixed?: 'right';
  /** 默认收起，可从「显示列」打开；用于把低频列移出首屏。 */
  defaultHidden?: boolean;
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
  footer?: ReactNode;
  /** 工具条搜索框；不传则不显示。 */
  search?: {
    placeholder?: string;
    value: string;
    onChange: (value: string) => void;
  };
  rowSelection?: {
    selectedRowKeys: string[];
    onChange: (keys: string[]) => void;
    /** 行复选框的可访问名，传任务标题这类人类可读字段；缺省退化为行号。 */
    rowLabel?: (record: T, index: number) => string;
  };
  onRowClick?: (record: T) => void;
}

function cellValue<T>(column: DataTableColumn<T>, record: T): unknown {
  return column.dataIndex ? record[column.dataIndex] : undefined;
}

function columnId<T>(column: DataTableColumn<T>): string {
  return column.key ?? column.dataIndex ?? String(column.title);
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
  footer,
  search,
  rowSelection,
  onRowClick,
}: DataTableProps<T>) {
  const reduce = useReducedMotion();
  const [sort, setSort] = useState<{ key: string; direction: 'asc' | 'desc' } | null>(null);
  const [page, setPage] = useState(1);
  const [hiddenColumns, setHiddenColumns] = useState<string[]>(() =>
    columns.filter((column) => column.defaultHidden).map(columnId),
  );

  const activeColumns = columns.filter((column) => !hiddenColumns.includes(columnId(column)));

  // 表格最小宽 = 勾选列 + 各显式列宽 + 自适应列下限：列显隐变化时自动重算，
  // 低于它就在表格容器内横向滚动，自适应列不会被压成 0。
  const minTableWidth =
    (rowSelection ? 32 : 0) +
    activeColumns.reduce((sum, column) => sum + (column.width ?? column.minWidth ?? 0), 0);

  const ordered = useMemo(() => {
    if (!sort) return dataSource;
    const column = columns.find((item) => columnId(item) === sort.key);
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
    rowSelection &&
    visible.length > 0 &&
    visible.every((record) => rowSelection.selectedRowKeys.includes(keyOf(record)));

  const toggleAll = () => {
    if (!rowSelection) return;
    if (allSelected) {
      rowSelection.onChange(rowSelection.selectedRowKeys.filter((key) => !visible.some((r) => keyOf(r) === key)));
    } else {
      rowSelection.onChange([...new Set([...rowSelection.selectedRowKeys, ...visible.map(keyOf)])]);
    }
  };

  const showToolbar = Boolean(toolbar || search || rowSelection || columns.length > 2);

  return (
    <div className={cn('gr-table flex flex-col gap-2', className)}>
      {showToolbar ? (
        <div className="flex flex-wrap items-center gap-2">
          {toolbar}
          {rowSelection && rowSelection.selectedRowKeys.length > 0 ? (
            <span className="text-xs tabular-nums text-muted-foreground">
              已选 {rowSelection.selectedRowKeys.length} 项
              <Button
                variant="ghost"
                size="sm"
                className="ml-1 h-7 px-2"
                onClick={() => rowSelection.onChange([])}
              >
                清除
              </Button>
            </span>
          ) : null}
          <div className="ml-auto flex items-center gap-2">
            {search ? (
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search.value}
                  onChange={(event) => {
                    search.onChange(event.target.value);
                    setPage(1);
                  }}
                  placeholder={search.placeholder ?? '搜索…'}
                  aria-label={search.placeholder ?? '搜索'}
                  className="h-8 max-lg:h-10 w-[200px] pr-7 pl-8"
                />
                {search.value ? (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="absolute top-1/2 right-0.5 -translate-y-1/2 text-muted-foreground"
                    aria-label="清空搜索"
                    onClick={() => search.onChange('')}
                  >
                    <X className="size-3" />
                  </Button>
                ) : null}
              </div>
            ) : null}
            {columns.length > 2 ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 max-lg:h-10 gap-1.5"
                    aria-label="选择显示列"
                    title="显示列"
                  >
                    <Columns3 className="size-3.5" aria-hidden="true" />
                    显示列
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-44">
                  <DropdownMenuLabel className="text-xs text-muted-foreground">显示列</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {columns.map((column) => {
                    const id = columnId(column);
                    return (
                      <DropdownMenuCheckboxItem
                        key={id}
                        checked={!hiddenColumns.includes(id)}
                        onSelect={(event) => event.preventDefault()}
                        onCheckedChange={(checked) =>
                          setHiddenColumns((currentHidden) =>
                            checked ? currentHidden.filter((item) => item !== id) : [...currentHidden, id],
                          )
                        }
                        className="text-xs capitalize"
                      >
                        {column.title}
                      </DropdownMenuCheckboxItem>
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        </div>
      ) : null}
      <div className="gr-card gr-hscroll overflow-x-auto rounded-lg">
        <table
          className={cn(
            'w-full border-collapse text-left text-xs leading-5',
            tableLayout === 'fixed' && 'table-fixed',
          )}
          style={{ minWidth: Math.max(scroll?.x ?? 0, minTableWidth) }}
        >
          <thead>
            <tr className="border-b border-[var(--gr-row-line)]">
              {rowSelection ? (
                <th scope="col" className="relative w-8 p-0">
                  <span
                    data-hit="40"
                    className="absolute inset-y-0 -left-1 flex w-10 cursor-pointer items-center justify-center"
                    onClick={toggleAll}
                  >
                    <Checkbox
                      className="pointer-events-none"
                      aria-label="选择本页全部行"
                      checked={Boolean(allSelected)}
                      onCheckedChange={toggleAll}
                    />
                  </span>
                </th>
              ) : null}
              {activeColumns.map((column) => {
                const id = columnId(column);
                const sorted = sort?.key === id ? sort.direction : null;
                return (
                  <th
                    key={id}
                    scope="col"
                    style={column.width ? { width: column.width } : undefined}
                    aria-sort={sorted ? (sorted === 'asc' ? 'ascending' : 'descending') : undefined}
                    className={cn(
                      'h-10 px-3 text-2xs font-medium whitespace-nowrap text-muted-foreground tabular-nums',
                      column.align === 'right' && 'text-right',
                      column.align === 'center' && 'text-center',
                      column.fixed === 'right' && 'gr-sticky-right sticky right-0 z-10 bg-card text-right',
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
                        className="gr-hit -mx-1.5 -my-2 inline-flex min-h-8 items-center gap-1 rounded-sm px-1.5 py-2 text-2xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                      >
                        {column.title}
                        <span aria-hidden="true" className="font-mono text-2xs">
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
          <tbody data-stagger={stagger ? 'true' : undefined}>
            {visible.length === 0 ? (
              <tr>
                <td
                  colSpan={activeColumns.length + (rowSelection ? 1 : 0)}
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
                  <motion.tr
                    key={key}
                    initial={stagger && !reduce ? { opacity: 0, y: 4 } : false}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: reduce ? 0 : 0.3,
                      delay: reduce ? 0 : Math.min(index, 8) * 0.03,
                      ease: [0.3, 0.8, 0.6, 1],
                    }}
                    data-state={selected ? 'selected' : undefined}
                    onClick={() => onRowClick?.(record)}
                    className={cn(
                      'group border-b border-[var(--gr-row-line)] transition-colors duration-100 last:border-b-0',
                      size === 'small' ? 'h-10' : 'h-11',
                      'hover:bg-row-hover',
                      selected && 'bg-muted',
                      onRowClick && 'cursor-pointer',
                    )}
                  >
                    {rowSelection ? (
                      <td className="relative w-8 p-0" onClick={(event) => event.stopPropagation()}>
                        <span
                          data-hit="40"
                          className="absolute inset-y-0 -left-1 flex w-10 cursor-pointer items-center justify-center"
                          onClick={() =>
                            rowSelection.onChange(
                              selected
                                ? rowSelection.selectedRowKeys.filter((item) => item !== key)
                                : [...rowSelection.selectedRowKeys, key],
                            )
                          }
                        >
                          <Checkbox
                            className="pointer-events-none"
                            aria-label={`选择${rowSelection.rowLabel?.(record, index) ?? `第 ${index + 1} 行`}`}
                            checked={selected}
                            onCheckedChange={() =>
                              rowSelection.onChange(
                                selected
                                  ? rowSelection.selectedRowKeys.filter((item) => item !== key)
                                  : [...rowSelection.selectedRowKeys, key],
                              )
                            }
                          />
                        </span>
                      </td>
                    ) : null}
                    {activeColumns.map((column) => {
                      const id = columnId(column);
                      const raw = cellValue(column, record);
                      const content = column.render
                        ? column.render(raw, record, index)
                        : ((raw ?? '—') as ReactNode);
                      return (
                        <td
                          key={id}
                          className={cn(
                            'px-3 leading-5',
                            size === 'small' ? 'py-1.5' : 'py-2',
                            column.align === 'right' && 'text-right',
                            column.align === 'center' && 'text-center',
                            column.ellipsis && 'max-w-0 truncate',
                            column.fixed === 'right' &&
                              'gr-sticky-right sticky right-0 z-10 bg-card text-right group-hover:bg-row-hover',
                          )}
                          title={column.ellipsis ? String(raw ?? '') : undefined}
                        >
                          {content}
                        </td>
                      );
                    })}
                  </motion.tr>
                );
              })
            )}
          </tbody>
        </table>
        {footer ? (
          <div className="border-t border-[var(--gr-row-line)] px-3 py-3 text-xs text-muted-foreground">
            {footer}
          </div>
        ) : null}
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
