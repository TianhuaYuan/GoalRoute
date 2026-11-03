import { Alert, Button, Drawer, Flex, Layout, Menu, Tag, Typography, theme } from 'antd';
import type { MenuProps } from 'antd';
import { useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { API_TAG_TEXT, MOCK_TAG_TEXT } from '../labels';
import { useDemoSession } from '../session';
import { useDemoStore } from '../store';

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
        { key: `/goals/${goalId}/board`, label: '任务看板' },
        { key: `/goals/${goalId}/execution`, label: '执行记录' },
        { key: `/goals/${goalId}/planning`, label: '方案预览' },
      ],
    });
  }
  items.push({
    type: 'group',
    label: '视图',
    children: [
      {
        key: goalId ? `/goals/${goalId}/calendar` : '/calendar-unavailable',
        label: '日历',
        disabled: !goalId,
      },
      { key: '/dashboard', label: '统计' },
    ],
  });
  return items;
}

export function AppShell() {
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams();
  const { leave, userLabel, mode } = useDemoSession();
  const { loading, error, refresh } = useDemoStore();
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
      <a className="skip-link" href="#main-content">
        跳到主要内容
      </a>
      {narrow ? null : (
        <Sider width={232} theme="light" style={{ borderInlineEnd: `1px solid ${token.colorBorderSecondary}` }}>
          <Flex align="center" style={{ height: 64, paddingInline: 16 }}>
            <Typography.Text strong>GoalRoute</Typography.Text>
          </Flex>
          <nav aria-label="主导航">{menu}</nav>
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
            <Typography.Text strong>{narrow ? 'GoalRoute' : mode === 'api' ? '正式接口开发环境' : '演示'}</Typography.Text>
          </Flex>
          <Flex align="center" gap={12}>
            <Tag color={mode === 'api' ? 'blue' : 'gold'} style={{ marginInlineEnd: 0 }}>
              {mode === 'api' ? API_TAG_TEXT : MOCK_TAG_TEXT}
            </Tag>
            <Typography.Text>{userLabel}</Typography.Text>
            <Button
              onClick={() => {
                void leave();
                navigate('/login', { replace: true });
              }}
            >
              退出
            </Button>
          </Flex>
        </Header>
        <Content
          id="main-content"
          role="main"
          aria-busy={loading}
          tabIndex={-1}
          style={{ padding: 16, background: token.colorBgLayout }}
        >
          {error ? (
            <Alert
              type="error"
              showIcon
              role="alert"
              style={{ marginBottom: 16 }}
              title="加载失败"
              description={error}
              action={
                <Button size="small" onClick={() => void refresh()}>
                  重试
                </Button>
              }
            />
          ) : null}
          <Outlet />
        </Content>
      </Layout>
      <Drawer
        title="导航"
        placement="left"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        size={280}
        destroyOnHidden
      >
        <nav aria-label="移动端导航">{menu}</nav>
      </Drawer>
    </Layout>
  );
}
