import { Breadcrumb, Flex, Typography } from 'antd';
import type { BreadcrumbProps } from 'antd';
import type { ReactNode } from 'react';

interface PageContainerProps {
  title: string;
  breadcrumb: BreadcrumbProps['items'];
  kicker?: string;
  summary?: ReactNode;
  extra?: ReactNode;
  children: ReactNode;
}

export function PageContainer({ title, breadcrumb, kicker = 'GoalRoute', summary, extra, children }: PageContainerProps) {
  return (
    <div className="page-container">
      <Breadcrumb items={breadcrumb} />
      <div className="page-kicker">{kicker}</div>
      <Flex justify="space-between" align="flex-start" gap={16} wrap className="page-heading">
        <div>
          <Typography.Title level={1} className="page-title">
            {title}
          </Typography.Title>
          {summary ? <div className="page-summary">{summary}</div> : null}
        </div>
        {extra}
      </Flex>
      {children}
    </div>
  );
}
