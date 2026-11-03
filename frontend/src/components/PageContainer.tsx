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
    <div style={{ maxWidth: 1080, margin: '0 auto' }}>
      <Breadcrumb items={breadcrumb} />
      <Flex justify="space-between" align="flex-start" gap={12} wrap style={{ margin: '12px 0 16px' }}>
        <Typography.Title level={3} style={{ margin: 0 }}>
          {title}
        </Typography.Title>
        {extra}
      </Flex>
      {children}
    </div>
  );
}
