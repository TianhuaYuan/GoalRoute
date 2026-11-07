import { Table } from 'antd';
import type { TableProps } from 'antd';

interface DataTableProps<RecordType extends object> extends TableProps<RecordType> {
  /** 关闭首屏行错峰；默认开启，仅用于同路由内的分页/筛选重渲染不重播动画。 */
  stagger?: boolean;
}

/**
 * 表格统一入口：一处给表头、行高、分割线、数字对齐与首屏错峰定规则。
 * 页面不再各自拼 `className="dash-table"` / `execution-table`。
 * 依据 docs/design/07-component-specifications.md §0 与 12-* 的 M2。
 */
export function DataTable<RecordType extends object>({
  className,
  stagger = true,
  ...rest
}: DataTableProps<RecordType>) {
  const classes = ['gr-table', stagger ? 'gr-stagger' : '', className].filter(Boolean).join(' ');
  return <Table<RecordType> {...rest} className={classes} />;
}
