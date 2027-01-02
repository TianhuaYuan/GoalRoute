import { useEffect, useRef, useState } from 'react';
import type { FormEvent, MouseEvent } from 'react';
import { flushSync } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router';
import { useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Compass,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { Alert } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import { Label } from '../../components/ui/label';
import { DEMO_USER_LABEL } from '../../labels';
import { useDemoSession } from '../../session';
import { useThemeMode } from '../../theme';
import { LoginAtmosphereStage } from './LoginAtmosphereStage';
import './login.css';

type ViewTransitionLike = {
  ready?: Promise<void>;
  finished?: Promise<void>;
};

type ViewTransitionDocument = Document & {
  startViewTransition?: (updateCallback: () => void | Promise<void>) => ViewTransitionLike;
};

function readDocumentDark(fallbackDark: boolean): boolean {
  if (typeof document === 'undefined') return fallbackDark;
  const root = document.documentElement;
  if (root.dataset.theme === 'light' || root.classList.contains('light')) return false;
  if (root.dataset.theme === 'dark' || root.classList.contains('dark')) return true;
  return fallbackDark;
}

function applyDocumentTheme(nextMode: 'dark' | 'light') {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = nextMode;
  root.classList.toggle('dark', nextMode === 'dark');
  root.classList.toggle('light', nextMode === 'light');
  root.style.colorScheme = nextMode;
}

export function LoginPage() {
  const session = useDemoSession();
  const theme = useThemeMode();
  const navigate = useNavigate();
  const location = useLocation();
  const reduced = useReducedMotion();

  const [isDark, setIsDark] = useState<boolean>(() => readDocumentDark(theme.dark));
  const prevThemeDarkRef = useRef<boolean>(theme.dark);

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

  /* 与 ThemeModeProvider 及外部 documentElement 主题切换保持实时同步 */
  useEffect(() => {
    if (theme.dark !== prevThemeDarkRef.current) {
      prevThemeDarkRef.current = theme.dark;
      setIsDark(theme.dark);
    }
  }, [theme.dark]);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const root = document.documentElement;
    const observer = new MutationObserver(() => {
      const next = readDocumentDark(theme.dark);
      setIsDark((prev) => (prev === next ? prev : next));
    });
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    return () => observer.disconnect();
  }, [theme.dark]);

  const handleToggleTheme = (event: MouseEvent<HTMLButtonElement>) => {
    const nextDark = !isDark;
    const nextMode: 'dark' | 'light' = nextDark ? 'dark' : 'light';

    const commitTheme = () => {
      if (isDark === theme.dark) {
        theme.toggle();
      } else {
        theme.setPreference(nextMode);
      }
      applyDocumentTheme(nextMode);
      setIsDark(nextDark);
    };

    const doc = document as ViewTransitionDocument;
    const prefersReduced =
      Boolean(reduced) ||
      Boolean(
        typeof window !== 'undefined' &&
          window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
      );

    if (prefersReduced || typeof doc.startViewTransition !== 'function') {
      commitTheme();
      return;
    }

    const root = document.documentElement;
    const rect = event.currentTarget.getBoundingClientRect();
    const hasCoords =
      Number.isFinite(event.clientX) &&
      Number.isFinite(event.clientY) &&
      (event.clientX !== 0 || event.clientY !== 0);
    const originX = hasCoords ? event.clientX : rect.left + rect.width / 2;
    const originY = hasCoords ? event.clientY : rect.top + rect.height / 2;
    const maxRadius = Math.hypot(
      Math.max(originX, window.innerWidth - originX),
      Math.max(originY, window.innerHeight - originY),
    );

    root.style.setProperty('--vt-x', `${Math.round(originX)}px`);
    root.style.setProperty('--vt-y', `${Math.round(originY)}px`);
    root.style.setProperty('--vt-r', `${Math.ceil(maxRadius)}px`);

    try {
      const transition = doc.startViewTransition(() => {
        flushSync(() => {
          commitTheme();
        });
      });
      void transition?.finished?.catch(() => {
        // 连续点击中断过渡时静默忽略
      });
    } catch {
      commitTheme();
    }
  };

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

  return (
    <div className="gr-login-shell">
      <LoginAtmosphereStage />

      <main className="gr-login-panel">
        <div className="gr-login-seam" aria-hidden="true" />
        <header className="gr-login-topbar">
          <Link to="/showcase" className="gr-login-top-control gr-login-showcase-link">
            <Compass className="size-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            <span>逛产品全览</span>
            <ArrowUpRight className="size-3.5 shrink-0 opacity-80" strokeWidth={1.6} aria-hidden="true" />
          </Link>

          <button
            type="button"
            className="gr-login-top-control"
            onClick={handleToggleTheme}
            aria-label={isDark ? '切换至浅色模式' : '切换至深色模式'}
            aria-pressed={isDark}
          >
            {isDark ? (
              <>
                <Sun className="size-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                <span>浅色</span>
              </>
            ) : (
              <>
                <Moon className="size-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                <span>深色</span>
              </>
            )}
          </button>
        </header>

        <div className="gr-login-main">
          <section aria-label="GoalRoute" className="gr-login-card">
            <div className="gr-login-card-header">
              <h2 className="gr-login-title">{real ? '欢迎回到工作台' : '直接开启体验'}</h2>
              <p className="gr-login-subtitle">
                {real
                  ? '登录后同步你的目标路线、每日排期与多端日历。'
                  : '无需繁琐配置，立即体验目标拆解、排期平衡与执行复盘。'}
              </p>
            </div>

            <div className="gr-login-divider" />

            {real ? (
              <>
                <form className="grid gap-5" onSubmit={submit} noValidate>
                  <div className="grid gap-2">
                    <Label htmlFor="login-email" className="gr-login-label">
                      邮箱
                    </Label>
                    <div className="gr-login-field-wrap">
                      <Mail
                        className="gr-login-field-icon size-4"
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                      <input
                        ref={emailRef}
                        id="login-email"
                        data-slot="input"
                        type="email"
                        autoComplete="username"
                        placeholder="you@example.com"
                        className="gr-login-input w-full"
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
                      <div className="gr-login-error-row">
                        <AlertCircle
                          className="size-4 shrink-0"
                          strokeWidth={1.6}
                          aria-hidden="true"
                        />
                        <p id="login-email-error" role="alert" className="m-0">
                          {fieldErrors.email}
                        </p>
                      </div>
                    ) : null}
                  </div>

                  <div className="grid gap-2">
                    <Label htmlFor="login-password" className="gr-login-label">
                      密码
                    </Label>
                    <div className="gr-login-field-wrap">
                      <Lock
                        className="gr-login-field-icon size-4"
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                      <input
                        ref={passwordRef}
                        id="login-password"
                        data-slot="input"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        placeholder="输入账户密码"
                        className="gr-login-input gr-login-input--with-toggle w-full"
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
                          <EyeOff className="size-4" strokeWidth={1.5} aria-hidden="true" />
                        ) : (
                          <Eye className="size-4" strokeWidth={1.5} aria-hidden="true" />
                        )}
                      </button>
                    </div>
                    {fieldErrors.password ? (
                      <div className="gr-login-error-row">
                        <AlertCircle
                          className="size-4 shrink-0"
                          strokeWidth={1.6}
                          aria-hidden="true"
                        />
                        <p id="login-password-error" role="alert" className="m-0">
                          {fieldErrors.password}
                        </p>
                      </div>
                    ) : null}
                  </div>

                  <div className="grid gap-3 pt-1">
                    <Button type="submit" className="gr-login-submit w-full" disabled={!!busy}>
                      <span>{busy === 'signIn' ? '登录中…' : '登录'}</span>
                      {busy !== 'signIn' ? (
                        <ArrowRight className="size-4" strokeWidth={1.7} aria-hidden="true" />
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
              <div className="grid gap-5">
                <p className="gr-login-demo-note">
                  不需要账号或密码。体验中的修改仅保留在当前浏览器，不会写入真实账户，可放心尝试每一项功能。
                </p>

                <div className="gr-login-identity">
                  <span className="truncate text-[13.5px] text-[var(--gr-login-ink-2)]">
                    当前身份：
                    <strong className="font-semibold text-[var(--gr-login-ink-1)]">
                      {DEMO_USER_LABEL}
                    </strong>
                  </span>
                  <span
                    className="gr-login-status-pill"
                    data-entered={session.entered ? 'true' : 'false'}
                  >
                    <span className="gr-login-status-dot" aria-hidden="true" />
                    <span>{session.entered ? '已进入' : '就绪'}</span>
                  </span>
                </div>

                {session.entered ? (
                  <div className="grid gap-3 pt-1">
                    <Button className="gr-login-submit w-full" onClick={continueToWorkspace}>
                      <span>进入工作台</span>
                      <ArrowRight className="size-4" strokeWidth={1.7} aria-hidden="true" />
                    </Button>
                    <Button
                      variant="outline"
                      className="gr-login-secondary w-full"
                      onClick={() => {
                        void session.leave();
                      }}
                    >
                      <LogOut className="size-4" strokeWidth={1.5} aria-hidden="true" />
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
                      <ArrowRight className="size-4" strokeWidth={1.7} aria-hidden="true" />
                    </Button>
                  </div>
                )}
              </div>
            )}

            <div className="gr-login-foot">
              <span>
                {real
                  ? '所有排期变更均由你确认后才生效，支持随时撤销'
                  : '点击右上角可随时切换深浅外观，或先逛逛产品全览'}
              </span>
            </div>
          </section>
        </div>

        <footer className="gr-login-panel-footer">
          <span className="gr-login-panel-note">
            <ShieldCheck className="size-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
            <span>
              {real
                ? '安全会话 · 所有改动仅同步至本人工作空间'
                : '本地独立体验 · 所有记录仅保留在当前浏览器'}
            </span>
          </span>
          <span className="gr-login-panel-meta">个人目标与日程工作台</span>
        </footer>
      </main>
    </div>
  );
}
