import { Button, Drawer, Flex, Layout, Menu, Typography, theme } from 'antd';
import type { MenuProps } from 'antd';
import { useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { DEMO_USER_LABEL } from '../labels';
import { useDemoSession } from '../session';

const { Header, Sider, Content } = Layout;

function menuItems(goalId: string | undefined): MenuProps['items'] {
  const items: MenuProps['items'] = [
    {
      type: 'group',
      label: '目标',
      children: [
        { key: '/goals', label: '目标列表' },
        { key: '/goals/new', label: '新建目标' },
      ],
    },
  ];
  if (goalId) {
    items.push({
      type: 'group',
      label: '当前目标',
      children: [
        { key: `/goals/${goalId}`, label: '概览' },
        { key: `/goals/${goalId}/tasks`, label: '阶段任务' },
        { key: `/goals/${goalId}/execution`, label: '执行记录' },
        { key: `/goals/${goalId}/planning`, label: '方案预览' },
      ],
    });
  }
  items.push({
    type: 'group',
    label: '后续视图',
    children: [
      {
        key: goalId ? `/goals/${goalId}/calendar` : '/calendar-unavailable',
        label: '日历（原型可后置）',
        disabled: !goalId,
      },
      { key: '/dashboard', label: '统计（原型可后置）' },
    ],
  });
  return items;
}

export function AppShell() {
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams();
  const { leave } = useDemoSession();
  const { token } = theme.useToken();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 767px)').matches);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px)');
    const onChange = () => setNarrow(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  const goalId = params.goalId;
  const items = menuItems(goalId);
  const selectedKey = location.pathname;

  const menu = (
    <Menu
      mode="inline"
      selectedKeys={[selectedKey]}
      items={items}
      onClick={({ key }) => {
        if (key.startsWith('/')) {
          navigate(key);
          setDrawerOpen(false);
        }
      }}
      style={{ borderInlineEnd: 0 }}
    />
  );

  return (
    <Layout style={{ minHeight: '100%' }}>
      {narrow ? null : (
        <Sider width={232} theme="light" style={{ borderInlineEnd: `1px solid ${token.colorBorderSecondary}` }}>
          <Flex align="center" style={{ height: 64, paddingInline: 16 }}>
            <Typography.Text strong>GoalRoute</Typography.Text>
          </Flex>
          {menu}
        </Sider>
      )}
      <Layout>
        <Header
          style={{
            background: token.colorBgContainer,
            borderBottom: `1px solid ${token.colorBorderSecondary}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingInline: 16,
          }}
        >
          <Flex align="center" gap={12}>
            {narrow ? (
              <Button onClick={() => setDrawerOpen(true)} aria-label="打开导航">
                菜单
              </Button>
            ) : null}
            <Typography.Text strong>{narrow ? 'GoalRoute' : '演示'}</Typography.Text>
          </Flex>
          <Flex align="center" gap={12}>
            <Typography.Text>{DEMO_USER_LABEL}</Typography.Text>
            <Button
              onClick={() => {
                leave();
                navigate('/login', { replace: true });
              }}
            >
              退出
            </Button>
          </Flex>
        </Header>
        <Content style={{ padding: 16, background: token.colorBgLayout }}>
          <Outlet />
        </Content>
      </Layout>
      <Drawer
        title="导航"
        placement="left"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={280}
        destroyOnHidden
      >
        {menu}
      </Drawer>
    </Layout>
  );
}
