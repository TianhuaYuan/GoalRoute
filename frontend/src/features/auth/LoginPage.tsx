import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  Mail,
} from 'lucide-react';
import { Alert } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { DEMO_USER_LABEL } from '../../labels';
import { useDemoSession } from '../../session';
import { GR_EASE, GR_REDUCED_FADE } from '../../shared/motion/motionTokens';
import { ThemeToggle } from '../../shared/motion/Primitives';
import './login.css';

function GoalRouteMark() {
  return (
    <span className="gr-login-mark" aria-hidden="true">
      <svg
        width="16"
        height="16"
        viewBox="0 0 20 20"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M4.5 14.5L9.5 9.5L15.5 5.5"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="4.5" cy="14.5" r="2" fill="currentColor" opacity="0.55" />
        <circle cx="9.5" cy="9.5" r="2" fill="var(--bg-surface)" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="15.5" cy="5.5" r="2" fill="currentColor" />
      </svg>
    </span>
  );
}

export function LoginPage() {
  const session = useDemoSession();
  const navigate = useNavigate();
  const location = useLocation();
  const reduced = useReducedMotion();

  const [busy, setBusy] = useState<'signIn' | 'signUp' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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
      kind === 'signIn'
        ? await session.signIn(email, password)
        : await session.signUp(email, password);
    setBusy(null);
    setMessage(result.message);
    if (result.ok) continueToWorkspace();
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run('signIn');
  };

  const cardTransition = reduced
    ? GR_REDUCED_FADE
    : { duration: 0.28, ease: GR_EASE.breath };

  return (
    <div className="gr-login-shell">
      <div className="gr-login-toolbar">
        <ThemeToggle compact />
      </div>

      <main className="gr-login-main">
        <motion.section
          aria-label="GoalRoute"
          className="gr-login-card"
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={cardTransition}
        >
          <div className="gr-login-brand">
            <GoalRouteMark />
            <span className="gr-login-wordmark">GoalRoute</span>
          </div>

          <h1 className="gr-login-title">{real ? '登录' : '进入演示'}</h1>
          <p className="gr-login-subtitle">
            {real
              ? '把长期目标拆成每天能推进的清晰日程。'
              : '直接体验目标拆解、日程排期与执行复盘。'}
          </p>

          <div className="gr-login-divider" />

          {real ? (
            <>
              <form className="grid gap-4" onSubmit={submit} noValidate>
                <div className="grid gap-1.5">
                  <Label
                    htmlFor="login-email"
                    className="text-[12.5px] font-medium text-[var(--gr-text)]"
                  >
                    邮箱
                  </Label>
                  <div className="gr-login-field-wrap">
                    <Mail className="gr-login-field-icon size-4" strokeWidth={1.5} aria-hidden="true" />
                    <Input
                      ref={emailRef}
                      id="login-email"
                      type="email"
                      autoComplete="username"
                      placeholder="you@example.com"
                      className="gr-login-input"
                      value={email}
                      onChange={(event) => {
                        setEmail(event.target.value);
                        if (fieldErrors.email) {
                          setFieldErrors((prev) => ({ ...prev, email: undefined }));
                        }
                      }}
                      aria-invalid={fieldErrors.email ? true : undefined}
                      aria-describedby={fieldErrors.email ? 'login-email-error' : undefined}
                    />
                  </div>
                  {fieldErrors.email ? (
                    <div className="flex items-center gap-1.5 text-[12px] text-[var(--gr-danger)]">
                      <AlertCircle className="size-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                      <p id="login-email-error" role="alert" className="m-0">
                        {fieldErrors.email}
                      </p>
                    </div>
                  ) : null}
                </div>

                <div className="grid gap-1.5">
                  <Label
                    htmlFor="login-password"
                    className="text-[12.5px] font-medium text-[var(--gr-text)]"
                  >
                    密码
                  </Label>
                  <div className="gr-login-field-wrap">
                    <Lock className="gr-login-field-icon size-4" strokeWidth={1.5} aria-hidden="true" />
                    <Input
                      ref={passwordRef}
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      placeholder="输入账户密码"
                      className="gr-login-input gr-login-input--with-toggle"
                      value={password}
                      onChange={(event) => {
                        setPassword(event.target.value);
                        if (fieldErrors.password) {
                          setFieldErrors((prev) => ({ ...prev, password: undefined }));
                        }
                      }}
                      aria-invalid={fieldErrors.password ? true : undefined}
                      aria-describedby={fieldErrors.password ? 'login-password-error' : undefined}
                    />
                    <button
                      type="button"
                      className="gr-login-pw-toggle"
                      aria-label={showPassword ? '隐藏密码' : '显示密码'}
                      aria-pressed={showPassword}
                      onClick={() => setShowPassword((prev) => !prev)}
                    >
                      {showPassword ? (
                        <EyeOff className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
                      ) : (
                        <Eye className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  {fieldErrors.password ? (
                    <div className="flex items-center gap-1.5 text-[12px] text-[var(--gr-danger)]">
                      <AlertCircle className="size-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                      <p id="login-password-error" role="alert" className="m-0">
                        {fieldErrors.password}
                      </p>
                    </div>
                  ) : null}
                </div>

                <div className="grid gap-2 pt-1">
                  <Button type="submit" className="gr-login-submit w-full" disabled={!!busy}>
                    <span>{busy === 'signIn' ? '登录中…' : '登录'}</span>
                    {busy !== 'signIn' ? (
                      <ArrowRight className="size-4" strokeWidth={1.5} aria-hidden="true" />
                    ) : null}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="gr-login-secondary w-full"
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
              <p className="gr-login-demo-note">
                不需要账号或密码。演示中的修改仅保留在本地，不会写入真实账户。
              </p>

              <div className="gr-login-identity">
                <span className="truncate text-[13px] text-[var(--gr-text-secondary)]">
                  演示身份：<strong className="font-medium text-[var(--gr-text)]">{DEMO_USER_LABEL}</strong>
                </span>
                <span className="gr-login-status-pill">
                  <span
                    className="size-1.5 rounded-full"
                    aria-hidden="true"
                    style={{
                      backgroundColor: session.entered ? 'var(--gr-success)' : 'var(--gr-text-muted)',
                    }}
                  />
                  {session.entered ? '已进入' : '就绪'}
                </span>
              </div>

              {session.entered ? (
                <div className="grid gap-2 pt-1">
                  <Button className="gr-login-submit w-full" onClick={continueToWorkspace}>
                    <span>进入工作台</span>
                    <ArrowRight className="size-4" strokeWidth={1.5} aria-hidden="true" />
                  </Button>
                  <Button
                    variant="outline"
                    className="gr-login-secondary w-full"
                    onClick={() => {
                      void session.leave();
                    }}
                  >
                    <LogOut className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
                    <span>离开演示</span>
                  </Button>
                </div>
              ) : (
                <div className="pt-1">
                  <Button
                    className="gr-login-submit w-full"
                    onClick={() => {
                      session.enter();
                      continueToWorkspace();
                    }}
                  >
                    <span>进入演示</span>
                    <ArrowRight className="size-4" strokeWidth={1.5} aria-hidden="true" />
                  </Button>
                </div>
              )}
            </div>
          )}

          <div className="gr-login-foot">
            <span>{real ? '所有排期变更均由你确认后生效' : '支持随时在右上角切换明暗主题'}</span>
          </div>
        </motion.section>
      </main>
    </div>
  );
}
