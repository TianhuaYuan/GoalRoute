import { useRef, useState } from 'react';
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
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const emailRef = useRef<HTMLInputElement | null>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);
  const real = session.mode === 'api';

  const run = async (kind: 'signIn' | 'signUp') => {
    const next: { email?: string; password?: string } = {};
    if (!email.trim()) next.email = '填写邮箱';
    else if (!password) next.password = '填写密码';
    if (next.email || next.password) {
      setFieldErrors(next);
      (next.email ? emailRef : passwordRef).current?.focus();
      return;
    }
    setFieldErrors({});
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
        </section>

        <Card className="w-full max-w-[420px] lg:justify-self-end">
          <CardHeader>
            <CardTitle>{real ? '登录' : '进入演示'}</CardTitle>
            {real ? null : (
              <p className="text-sm text-muted-foreground">当前演示身份：{DEMO_USER_LABEL}</p>
            )}
          </CardHeader>
          <CardContent className="grid gap-4">
            {real ? (
              <>
                <form className="grid gap-4" onSubmit={submit} noValidate>
                  <div className="grid gap-1.5">
                    <Label htmlFor="login-email">邮箱</Label>
                    <Input
                      ref={emailRef}
                      id="login-email"
                      type="email"
                      autoComplete="username"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(event) => {
                        setEmail(event.target.value);
                        if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: undefined }));
                      }}
                      aria-invalid={fieldErrors.email ? true : undefined}
                      aria-describedby={fieldErrors.email ? 'login-email-error' : undefined}
                    />
                    {fieldErrors.email ? (
                      <p id="login-email-error" role="alert" className="text-sm text-destructive">
                        {fieldErrors.email}
                      </p>
                    ) : null}
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="login-password">密码</Label>
                    <Input
                      ref={passwordRef}
                      id="login-password"
                      type="password"
                      autoComplete="current-password"
                      value={password}
                      onChange={(event) => {
                        setPassword(event.target.value);
                        if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: undefined }));
                      }}
                      aria-invalid={fieldErrors.password ? true : undefined}
                      aria-describedby={fieldErrors.password ? 'login-password-error' : undefined}
                    />
                    {fieldErrors.password ? (
                      <p id="login-password-error" role="alert" className="text-sm text-destructive">
                        {fieldErrors.password}
                      </p>
                    ) : null}
                  </div>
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
                      注册
                    </Button>
                  </div>
                </form>
                {message ? <Alert tone="info" title={message} /> : null}
              </>
            ) : (
              <>
                <p className="text-sm leading-6">
                  这是原型的演示入口。不收集密码，不实现注册，也不会把密码写入本地存储。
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
