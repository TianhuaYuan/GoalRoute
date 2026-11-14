import { useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Alert } from '../components/ui/alert';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { DEMO_USER_LABEL } from '../labels';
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
    <main className="flex min-h-full items-center justify-center bg-muted px-6 py-12 dark:bg-background">
      <div className="grid w-full max-w-[960px] items-center gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16">
        <section className="max-w-[440px]">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="inline-flex size-8 items-center justify-center rounded-lg bg-primary text-sm font-semibold text-primary-foreground"
            >
              G
            </span>
            <span className="text-xl font-semibold tracking-tight text-foreground">GoalRoute</span>
          </div>
          <h1 className="mt-6 text-3xl font-semibold tracking-tight text-foreground">
            把长期目标拆成每天能推进的一步
          </h1>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            阶段、任务、执行记录和日历读同一份数据；调整计划先看差异，再决定是否应用。
          </p>
        </section>

        <Card className="w-full max-w-[420px] lg:justify-self-end">
          <CardHeader>
            <CardTitle>{real ? '登录' : '进入演示'}</CardTitle>
            <p className="text-sm text-muted-foreground">
              {real ? '用邮箱和口令继续。' : `当前演示身份：${DEMO_USER_LABEL}`}
            </p>
          </CardHeader>
          <CardContent className="grid gap-4">
            {real ? (
              <>
                <form className="grid gap-4" onSubmit={submit} noValidate>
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
                  <div className="grid gap-2">
                    <Button type="submit" className="w-full" disabled={busy}>
                      {busy ? '登录中…' : '登录'}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      className="w-full"
                      disabled={busy}
                      onClick={() => void run('signUp')}
                    >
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
                {session.entered ? (
                  <div className="grid gap-2">
                    <Button className="w-full" onClick={() => navigate('/goals')}>
                      前往目标
                    </Button>
                    <Button
                      variant="ghost"
                      className="w-full"
                      onClick={() => {
                        void session.leave();
                      }}
                    >
                      离开演示
                    </Button>
                  </div>
                ) : (
                  <Button
                    className="w-full"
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
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
