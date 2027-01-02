import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Check, Flag, Route as RouteMark } from 'lucide-react';
import { Alert } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { DEMO_USER_LABEL } from '../../labels';
import { useDemoSession } from '../../session';
import './login.css';

export function LoginPage() {
  const session = useDemoSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [busy, setBusy] = useState<'signIn' | 'signUp' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const emailRef = useRef<HTMLInputElement | null>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);
  const real = session.mode === 'api';
  const from = location.state?.from;
  const destination =
    typeof from?.pathname === 'string' &&
    from.pathname.startsWith('/') &&
    !from.pathname.startsWith('//') &&
    from.pathname !== '/login'
      ? {
          pathname: from.pathname,
          search: typeof from.search === 'string' ? from.search : '',
          hash: typeof from.hash === 'string' ? from.hash : '',
        }
      : null;

  const continueToWorkspace = () => {
    if (destination) navigate(destination, { replace: true, state: from.state });
    else navigate('/', { replace: true });
  };

  useEffect(() => {
    document.title = (real ? '登录' : '进入演示') + ' · GoalRoute';
  }, [real]);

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
    setBusy(kind);
    setMessage(null);
    const result =
      kind === 'signIn' ? await session.signIn(email, password) : await session.signUp(email, password);
    setBusy(null);
    setMessage(result.message);
    if (result.ok) continueToWorkspace();
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run('signIn');
  };

  return (
    <main className="gr-login">
      <section className="gr-login-art" aria-label="GoalRoute">
        <span className="gr-wordmark">
          <span>
            <RouteMark size={18} aria-hidden="true" />
          </span>
          GoalRoute
        </span>
        <div className="gr-login-story">
          <p className="gr-login-eyebrow">Your goal companion</p>
          <h2>
            说出你的目标，
            <br />
            一起找到下一步。
          </h2>
          <p className="gr-login-lead">
            聊聊想法和进展，让助手帮你理清计划、留意需要关注的事。每次修改都由你确认。
          </p>
          <figure className="gr-login-sample">
            <figcaption>
              <span className="inline-flex items-center gap-1.5">
                <Flag size={14} aria-hidden="true" />
                规划示例
              </span>
              <span className="tabular-nums opacity-80">3 个阶段</span>
            </figcaption>
            <strong>完成第一个 Python 项目</strong>
            <ol>
              <li>
                <Check size={12} aria-hidden="true" />
                <div>
                  搭好开发环境<small>阶段 01 · 已完成</small>
                </div>
              </li>
              <li>
                <span aria-hidden="true" />
                <div>
                  写一个可运行的脚本<small>阶段 02 · 当前推进</small>
                </div>
              </li>
              <li>
                <span aria-hidden="true" />
                <div>
                  整理项目说明<small>阶段 03 · 成果交付</small>
                </div>
              </li>
            </ol>
          </figure>
          <ul className="gr-login-pillars" aria-label="核心特性">
            <li>聊出下一步</li>
            <li>计划由你确认</li>
            <li>记录每次进展</li>
          </ul>
        </div>
      </section>
      <div className="gr-login-form">
        <h1 className="m-0 text-2xl font-semibold tracking-[-0.02em] text-foreground">
          {real ? '登录' : '进入演示'}
        </h1>
        <p className="m-0 mt-2 text-sm leading-6 text-muted-foreground">
          {real ? '登录后继续你的目标与计划。' : '在演示工作区体验规划、审阅方案和记录进展。'}
        </p>

        <div className="mt-8 border-t border-[var(--gr-border)] pt-6">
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
                  <Button type="submit" className="w-full" disabled={!!busy}>
                    {busy === 'signIn' ? '登录中…' : '登录'}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="w-full"
                    disabled={!!busy}
                    onClick={() => void run('signUp')}
                  >
                    {busy === 'signUp' ? '注册中…' : '注册'}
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
                不需要账号或密码。演示中的修改不会写入真实账户。
              </p>
              <p className="m-0 text-sm text-muted-foreground">当前演示身份：{DEMO_USER_LABEL}</p>
              {session.entered ? (
                <div className="grid gap-2">
                  <Button className="w-full" onClick={continueToWorkspace}>
                    进入工作台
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
                    continueToWorkspace();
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
