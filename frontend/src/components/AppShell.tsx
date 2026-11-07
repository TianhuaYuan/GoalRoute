import { Alert, Button, Drawer, Flex, Layout, Menu, Tag, Typography, theme } from 'antd';
import type { MenuProps } from 'antd';
import { useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { API_TAG_TEXT, MOCK_TAG_TEXT } from '../labels';
import { useDemoSession } from '../session';
import { useDemoStore } from '../store';
import { useThemeMode } from '../theme';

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
  const { dark, toggle } = useThemeMode();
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
      className="app-menu"
      mode="inline"
      selectedKeys={[selectedKey]}
      items={items}
      onClick={({ key }) => {
        if (key.startsWith('/')) {
          navigate(key);
          setDrawerOpen(false);
        }
      }}
      style={{ borderInlineEnd: 0, background: 'transparent' }}
    />
  );

  return (
    <Layout style={{ minHeight: '100%' }}>
      <a className="skip-link" href="#main-content">
        跳到主要内容
      </a>
      {narrow ? null : (
        <Sider width={232} theme="light" className="app-sider" style={{ borderInlineEnd: `1px solid ${token.colorBorderSecondary}` }}>
          <Flex align="center" gap={8} style={{ height: 64, paddingInline: 16 }}>
            <span
              aria-hidden
              style={{
                width: 10,
                height: 10,
                borderRadius: 4,
                background: token.colorPrimary,
                transform: 'rotate(45deg)',
                flex: '0 0 auto',
              }}
            />
            <Typography.Text strong style={{ fontSize: 16, letterSpacing: '-0.02em' }}>
              GoalRoute
            </Typography.Text>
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
            {narrow ? (
              <span
                aria-hidden
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: 4,
                  background: token.colorPrimary,
                  transform: 'rotate(45deg)',
                }}
              />
            ) : null}
            <Typography.Text strong style={{ letterSpacing: '-0.01em' }}>
              {narrow ? 'GoalRoute' : mode === 'api' ? '正式接口开发环境' : '演示'}
            </Typography.Text>
          </Flex>
          <Flex align="center" gap={12}>
            <Tag color={mode === 'api' ? 'blue' : 'gold'} style={{ marginInlineEnd: 0 }}>
              {mode === 'api' ? API_TAG_TEXT : MOCK_TAG_TEXT}
            </Tag>
            <Typography.Text>{userLabel}</Typography.Text>
            <Button
              aria-label={dark ? '切换到浅色模式' : '切换到深色模式'}
              onClick={toggle}
            >
              {dark ? '浅色' : '深色'}
            </Button>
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
          style={{ background: token.colorBgLayout }}
        >
          {/* 目标列表页内自带「读取失败 + 重试」，这里不再叠加第二条错误条（2026-11-07 体检） */}
          {error && location.pathname !== '/goals' ? (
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
          <div key={location.pathname} className="gr-route-in">
            <Outlet />
          </div>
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
