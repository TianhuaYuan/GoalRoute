import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Alert } from '../components/ui/alert';
import { Button } from '../components/ui/button';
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
      kind === 'signIn' ? await session.signIn(email, password) : await session.signUp(email, password);
    setBusy(false);
    setMessage(result.message);
    if (result.ok) navigate('/goals');
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run('signIn');
  };

  return (
    <main className="flex min-h-full items-center justify-center bg-background px-6 py-16">
      <div className="w-full max-w-[360px]">
        <p className="m-0 text-[15px] font-semibold tracking-[-0.02em] text-foreground">GoalRoute</p>
        <h1 className="m-0 mt-8 text-2xl font-semibold tracking-[-0.02em] text-foreground">
          {real ? '登录' : '进入演示'}
        </h1>
        <p className="m-0 mt-2 text-sm leading-6 text-muted-foreground">把长期目标拆成每天能推进的一步</p>

        <div className="mt-8 border-t border-[var(--gr-hairline)] pt-6">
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
                <div className="grid gap-2 pt-1">
                  <Button type="submit" className="w-full" disabled={busy}>
                    {busy ? '登录中…' : '登录'}
                  </Button>
                  <Button type="button" variant="ghost" className="w-full" disabled={busy} onClick={() => void run('signUp')}>
                    注册
                  </Button>
                </div>
              </form>
              {message ? (
                <div className="mt-4">
                  <Alert tone="info" title={message} />
                </div>
              ) : null}
            </>
          ) : (
            <div className="grid gap-4">
              <p className="m-0 text-sm leading-6 text-foreground">
                这是原型的演示入口。不收集密码，不实现注册，也不会把密码写入本地存储。
              </p>
              <p className="m-0 text-sm text-muted-foreground">当前演示身份：{DEMO_USER_LABEL}</p>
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
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
