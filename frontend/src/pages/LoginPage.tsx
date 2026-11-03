import { Alert, Button, Card, Flex, Form, Input, Tag, Typography } from 'antd';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { API_TAG_TEXT, DEMO_USER_LABEL, MOCK_TAG_TEXT } from '../labels';
import { useDemoSession } from '../session';

interface Credentials {
  email: string;
  password: string;
}

export function LoginPage() {
  const session = useDemoSession();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [form] = Form.useForm<Credentials>();
  const real = session.mode === 'api';

  const run = async (kind: 'signIn' | 'signUp') => {
    let values: Credentials;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setBusy(true);
    setMessage(null);
    const result = kind === 'signIn' ? await session.signIn(values.email, values.password) : await session.signUp(values.email, values.password);
    setBusy(false);
    setMessage(result.message);
    if (result.ok) navigate('/goals');
  };

  return (
    <Flex align="center" justify="center" style={{ minHeight: '100%', padding: 24 }}>
      <Card style={{ width: '100%', maxWidth: 460 }}>
        <Flex gap={8} align="center" style={{ marginBottom: 8 }}>
          <Typography.Title level={3} style={{ margin: 0 }}>
            GoalRoute
          </Typography.Title>
          <Tag color={real ? 'blue' : 'gold'}>{real ? API_TAG_TEXT : MOCK_TAG_TEXT}</Tag>
        </Flex>
        {real ? (
          <>
            <Typography.Paragraph type="secondary">
              数据源：真实 API（`/api/v1`）。登录使用本机后端的会话 Cookie；口令只在请求体里传输，不写入本地存储。
            </Typography.Paragraph>
            <Form form={form} layout="vertical" requiredMark={false} onFinish={() => void run('signIn')}>
              <Form.Item name="email" label="邮箱" rules={[{ required: true, message: '请填写邮箱' }]}>
                <Input autoComplete="username" placeholder="you@example.com" />
              </Form.Item>
              <Form.Item name="password" label="口令" rules={[{ required: true, message: '请填写口令' }]}>
                <Input.Password autoComplete="current-password" />
              </Form.Item>
              <Flex gap={8} wrap>
                <Button type="primary" htmlType="submit" loading={busy}>
                  登录
                </Button>
                <Button htmlType="button" loading={busy} onClick={() => void run('signUp')}>
                  注册并登录
                </Button>
              </Flex>
            </Form>
            {message ? <Alert style={{ marginTop: 12 }} type="info" showIcon message={message} /> : null}
          </>
        ) : (
          <>
            <Typography.Paragraph>
              这是原型的演示入口。不收集口令，不实现注册，也不会把口令写入本地存储。真实注册与登录留到后续。
            </Typography.Paragraph>
            <Typography.Paragraph type="secondary">当前演示身份：{DEMO_USER_LABEL}</Typography.Paragraph>
            {session.entered ? (
              <Flex gap={8} wrap>
                <Button type="primary" onClick={() => navigate('/goals')}>
                  前往目标
                </Button>
                <Button
                  onClick={() => {
                    void session.leave();
                  }}
                >
                  离开演示
                </Button>
              </Flex>
            ) : (
              <Button
                type="primary"
                onClick={() => {
                  session.enter();
                  navigate('/goals');
                }}
              >
                进入演示
              </Button>
            )}
          </>
        )}
      </Card>
    </Flex>
  );
}
