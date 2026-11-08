import { useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Alert } from '../components/ui/alert';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { API_TAG_TEXT, DEMO_USER_LABEL, MOCK_TAG_TEXT } from '../labels';
import { useDemoSession } from '../session';

export function LoginPage() {
  const session = useDemoSession();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const real = session.mode === 'api';

  const run = async (kind: 'signIn' | 'signUp') => {
    if (!email.trim()) return setFormError('请填写邮箱');
    if (!password) return setFormError('请填写口令');
    setFormError(null);
    setBusy(true);
    setMessage(null);
    const result =
      kind === 'signIn'
        ? await session.signIn(email, password)
        : await session.signUp(email, password);
    setBusy(false);
    setMessage(result.message);
    if (result.ok) navigate('/goals');
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run('signIn');
  };

  return (
    <div className="flex min-h-full items-center justify-center bg-muted p-6 dark:bg-background">
      <Card className="w-full max-w-[460px]">
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            <span className="text-2xl font-semibold tracking-tight">GoalRoute</span>
            <Badge
              variant="outline"
              className={real ? 'border-accent-strong/40 text-accent-strong' : 'text-muted-foreground'}
            >
              {real ? API_TAG_TEXT : MOCK_TAG_TEXT}
            </Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          {real ? (
            <>
              <p className="text-sm leading-6 text-muted-foreground">
                数据源：真实 API（`/api/v1`）。登录使用本机后端的会话 Cookie；口令只在请求体里传输，不写入本地存储。
              </p>
              <form className="grid gap-3" onSubmit={submit} noValidate>
                <div className="grid gap-1.5">
                  <Label htmlFor="login-email">邮箱</Label>
                  <Input
                    id="login-email"
                    type="email"
                    autoComplete="username"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="login-password">口令</Label>
                  <Input
                    id="login-password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                </div>
                {formError ? (
                  <p className="text-sm text-destructive" role="alert">
                    {formError}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={busy}>
                    {busy ? '登录中…' : '登录'}
                  </Button>
                  <Button type="button" variant="outline" disabled={busy} onClick={() => void run('signUp')}>
                    注册并登录
                  </Button>
                </div>
              </form>
              {message ? <Alert tone="info" title={message} /> : null}
            </>
          ) : (
            <>
              <p className="text-sm leading-6">
                这是原型的演示入口。不收集口令，不实现注册，也不会把口令写入本地存储。真实注册与登录留到后续。
              </p>
              <p className="text-sm text-muted-foreground">当前演示身份：{DEMO_USER_LABEL}</p>
              {session.entered ? (
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => navigate('/goals')}>前往目标</Button>
                  <Button
                    variant="outline"
                    onClick={() => {
                      void session.leave();
                    }}
                  >
                    离开演示
                  </Button>
                </div>
              ) : (
                <div>
                  <Button
                    onClick={() => {
                      session.enter();
                      navigate('/goals');
                    }}
                  >
                    进入演示
                  </Button>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
