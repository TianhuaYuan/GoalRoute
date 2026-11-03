import { Breadcrumb, Flex, Typography } from 'antd';
import type { BreadcrumbProps } from 'antd';
import type { ReactNode } from 'react';

interface PageContainerProps {
  title: string;
  breadcrumb: BreadcrumbProps['items'];
  extra?: ReactNode;
  children: ReactNode;
}

export function PageContainer({ title, breadcrumb, extra, children }: PageContainerProps) {
  return (
    <div className="page-container">
      <Breadcrumb items={breadcrumb} />
      <Flex justify="space-between" align="flex-start" gap={16} wrap className="page-heading">
        <Typography.Title level={2} className="page-title">
          {title}
        </Typography.Title>
        {extra}
      </Flex>
      {children}
    </div>
  );
}
