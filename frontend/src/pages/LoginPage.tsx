import { Button, Card, Flex, Typography } from 'antd';
import { useNavigate } from 'react-router';
import { DEMO_USER_LABEL } from '../labels';
import { useDemoSession } from '../session';

export function LoginPage() {
  const { entered, enter, leave } = useDemoSession();
  const navigate = useNavigate();

  return (
    <Flex align="center" justify="center" style={{ minHeight: '100%', padding: 24 }}>
      <Card style={{ width: '100%', maxWidth: 440 }}>
        <Typography.Title level={3} style={{ marginTop: 0 }}>
          GoalRoute
        </Typography.Title>
        <Typography.Paragraph>
          这是原型的演示入口。不收集口令，不实现注册，也不会把口令写入本地存储。真实注册与登录留到后续。
        </Typography.Paragraph>
        <Typography.Paragraph type="secondary">当前演示身份：{DEMO_USER_LABEL}</Typography.Paragraph>
        {entered ? (
          <Flex gap={8} wrap>
            <Button type="primary" onClick={() => navigate('/goals')}>
              前往目标
            </Button>
            <Button
              onClick={() => {
                leave();
              }}
            >
              离开演示
            </Button>
          </Flex>
        ) : (
          <Button
            type="primary"
            onClick={() => {
              enter();
              navigate('/goals');
            }}
          >
            进入演示
          </Button>
        )}
      </Card>
    </Flex>
  );
}
