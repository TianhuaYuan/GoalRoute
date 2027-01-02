import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  BrainCircuit,
  CalendarRange,
  CheckCircle2,
  Compass,
  Cpu,
  Eye,
  EyeOff,
  GitCompareArrows,
  KeyRound,
  Layers,
  Lock,
  LogOut,
  Mail,
  ShieldCheck,
  Sparkles,
  UserCheck,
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

interface PipelineNode {
  index: string;
  title: string;
  description: string;
  metric: string;
  metricSub: string;
  tone: 'cyan' | 'ai' | 'emerald';
  icon: typeof Cpu;
}

const WHITEBOX_PIPELINE: PipelineNode[] = [
  {
    index: '01',
    title: 'CP-SAT 帕累托求解',
    description: '多目标工时与截止期硬约束求解，零冲突排布最优路径',
    metric: 'OPT 99.4%',
    metricSub: '0 conflict',
    tone: 'cyan',
    icon: Cpu,
  },
  {
    index: '02',
    title: '认知孪生校准',
    description: 'GraphRAG 情景记忆注入，自动修正个人工时预估偏差',
    metric: '×1.18 cal',
    metricSub: '3 memories',
    tone: 'ai',
    icon: BrainCircuit,
  },
  {
    index: '03',
    title: 'Ghost Diff 先审后写确认',
    description: '结构化变更对比预览，经你确认审批后才正式写入计划',
    metric: '+2 / ~1',
    metricSub: 'GATE OK',
    tone: 'emerald',
    icon: GitCompareArrows,
  },
];

function GoalRouteLogoMark() {
  return (
    <span className="gr-login-mark" aria-hidden="true">
      <svg
        width="18"
        height="18"
        viewBox="0 0 20 20"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M4.5 14.5L9.5 9.5L15.5 5.5"
          stroke="var(--gr-cyan)"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M9.5 9.5L14.5 14"
          stroke="var(--gr-ai)"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeDasharray="2 2.4"
        />
        <circle cx="4.5" cy="14.5" r="2.2" fill="var(--gr-cyan)" />
        <circle
          cx="9.5"
          cy="9.5"
          r="2.2"
          fill="var(--bg-surface)"
          stroke="var(--gr-text)"
          strokeWidth="1.6"
        />
        <circle cx="15.5" cy="5.5" r="2.2" fill="var(--gr-ai)" />
        <circle cx="14.5" cy="14" r="1.6" fill="var(--gr-emerald)" />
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

  const showcaseTransition = reduced
    ? GR_REDUCED_FADE
    : { duration: 0.34, ease: GR_EASE.breath };

  const cardTransition = reduced
    ? GR_REDUCED_FADE
    : { duration: 0.36, delay: 0.05, ease: GR_EASE.breath };

  return (
    <div className="gr-login-shell">
      <header className="gr-login-header">
        <div className="gr-login-header-inner">
          <div className="gr-login-brand">
            <GoalRouteLogoMark />
            <span className="gr-login-wordmark">GoalRoute</span>
            <span className="gr-login-version">2.0</span>
            <span className="gr-login-brand-sep" aria-hidden="true" />
            <span className="gr-login-brand-sub">神经符号目标路由 × Personal Agent</span>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="gr-login-mode-pill">
              <span
                className="gr-login-mode-dot"
                aria-hidden="true"
                style={{ backgroundColor: real ? 'var(--gr-emerald)' : 'var(--gr-cyan)' }}
              />
              {real ? '本地 API 通道' : '沙盒演示模式'}
            </span>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="gr-login-main">
        <motion.section
          className="gr-login-showcase"
          aria-label="GoalRoute"
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={showcaseTransition}
        >
          <p className="gr-login-eyebrow">
            <span className="gr-login-eyebrow-dot" aria-hidden="true" />
            Neuro-Symbolic Engine · Personal Agent
          </p>

          <h2 className="gr-login-headline">
            把宏大目标，
            <br />
            求解为<span className="gr-login-headline-accent">白盒可验证</span>的每一步。
          </h2>

          <p className="gr-login-lead">
            面向复杂长期目标的神经符号工作台。融合 CP-SAT 帕累托排期、个人认知孪生校准与
            Ghost Diff 先审后写门禁，让每一次方案演进清晰可见、由你拍板。
          </p>

          <figure className="gr-surface-card gr-arch-card">
            <figcaption className="gr-arch-head">
              <span className="gr-arch-head-title">
                <Activity className="size-3.5 text-[var(--gr-cyan)]" aria-hidden="true" />
                <span>白盒推演流水线</span>
              </span>
              <span className="gr-arch-head-meta">
                <span>3 NODES</span>
                <span aria-hidden="true">·</span>
                <span>14.2 ms</span>
              </span>
            </figcaption>

            <ol className="gr-arch-list">
              {WHITEBOX_PIPELINE.map((node, index) => {
                const Icon = node.icon;
                return (
                  <motion.li
                    key={node.index}
                    className="gr-arch-node"
                    initial={reduced ? { opacity: 0 } : { opacity: 0, x: -6 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={
                      reduced
                        ? GR_REDUCED_FADE
                        : {
                            duration: 0.28,
                            delay: 0.1 + index * 0.06,
                            ease: GR_EASE.breath,
                          }
                    }
                  >
                    <span className="gr-arch-icon" data-tone={node.tone} aria-hidden="true">
                      <Icon className="size-4" />
                    </span>

                    <div className="gr-arch-body">
                      <div className="gr-arch-title-row">
                        <span className="gr-arch-index">{node.index}</span>
                        <span className="gr-arch-title">{node.title}</span>
                      </div>
                      <p className="gr-arch-desc">{node.description}</p>
                    </div>

                    <div className="gr-arch-metric">
                      <span className="gr-arch-metric-value">{node.metric}</span>
                      <span className="gr-arch-metric-sub">{node.metricSub}</span>
                    </div>
                  </motion.li>
                );
              })}
            </ol>

            <div className="gr-arch-foot">
              <div className="gr-arch-stat">
                <span className="gr-arch-stat-label">求解策略</span>
                <span className="gr-arch-stat-val">Pareto / MUS</span>
              </div>
              <div className="gr-arch-stat">
                <span className="gr-arch-stat-label">变更门禁</span>
                <span className="gr-arch-stat-val">Zero Silent Write</span>
              </div>
              <div className="gr-arch-stat">
                <span className="gr-arch-stat-label">交互协议</span>
                <span className="gr-arch-stat-val">AG-UI · ⌘K</span>
              </div>
            </div>
          </figure>

          <ul className="gr-login-pillars" aria-label="核心特性">
            <li>
              <ShieldCheck className="size-3.5 text-[var(--gr-cyan)]" aria-hidden="true" />
              <span>硬约束零违背</span>
            </li>
            <li>
              <CheckCircle2 className="size-3.5 text-[var(--gr-emerald)]" aria-hidden="true" />
              <span>计划由你确认</span>
            </li>
            <li>
              <Layers className="size-3.5 text-[var(--gr-ai)]" aria-hidden="true" />
              <span>跨目标协同排期</span>
            </li>
          </ul>
        </motion.section>

        <motion.div
          className="gr-login-card-wrap"
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.99 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={cardTransition}
        >
          <div className="gr-glass-float gr-login-card">
            <span className="gr-login-kicker">
              {real ? (
                <>
                  <KeyRound className="size-3 text-[var(--gr-cyan)]" aria-hidden="true" />
                  <span>Workspace Auth</span>
                </>
              ) : (
                <>
                  <Sparkles className="size-3 text-[var(--gr-ai)]" aria-hidden="true" />
                  <span>Sandbox Access</span>
                </>
              )}
            </span>

            <h1 className="m-0 text-[24px] leading-[1.2] font-semibold tracking-[-0.028em] text-[var(--gr-text)]">
              {real ? '登录' : '进入演示'}
            </h1>
            <p className="m-0 mt-2 text-[13.5px] leading-[1.6] text-[var(--gr-text-secondary)]">
              {real
                ? '登录后继续你的多目标路线、日历排期与白盒演播室。'
                : '在演示工作区体验神经符号规划、审阅 Ghost Diff 方案和记录进展。'}
            </p>

            <div className="mt-6 border-t border-[var(--gr-border)] pt-6">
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
                        <Mail className="gr-login-field-icon size-4" aria-hidden="true" />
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
                        <div className="flex items-center gap-1.5 text-[12.5px] text-[var(--gr-danger)]">
                          <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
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
                        <Lock className="gr-login-field-icon size-4" aria-hidden="true" />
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
                          aria-describedby={
                            fieldErrors.password ? 'login-password-error' : undefined
                          }
                        />
                        <button
                          type="button"
                          className="gr-login-pw-toggle"
                          aria-label={showPassword ? '隐藏密码' : '显示密码'}
                          aria-pressed={showPassword}
                          onClick={() => setShowPassword((prev) => !prev)}
                        >
                          {showPassword ? (
                            <EyeOff className="size-3.5" aria-hidden="true" />
                          ) : (
                            <Eye className="size-3.5" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                      {fieldErrors.password ? (
                        <div className="flex items-center gap-1.5 text-[12.5px] text-[var(--gr-danger)]">
                          <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
                          <p id="login-password-error" role="alert" className="m-0">
                            {fieldErrors.password}
                          </p>
                        </div>
                      ) : null}
                    </div>

                    <div className="grid gap-2.5 pt-1.5">
                      <Button type="submit" className="gr-login-submit w-full" disabled={!!busy}>
                        <span>{busy === 'signIn' ? '登录中…' : '登录'}</span>
                        {busy !== 'signIn' ? (
                          <ArrowRight className="size-4" aria-hidden="true" />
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
                  <div className="gr-login-sandbox-note">
                    <ShieldCheck
                      className="mt-0.5 size-4 shrink-0 text-[var(--gr-accent-ink)]"
                      aria-hidden="true"
                    />
                    <p className="m-0 text-[13px] leading-[1.58] text-[var(--gr-text)]">
                      不需要账号或密码。演示中的修改不会写入真实账户。
                    </p>
                  </div>

                  <div className="gr-login-identity">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="gr-login-avatar" aria-hidden="true">
                        <UserCheck className="size-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="m-0 truncate text-[13px] font-medium text-[var(--gr-text)]">
                          当前演示身份：{DEMO_USER_LABEL}
                        </p>
                        <p className="gr-v2-mono m-0 mt-0.5 text-[11px] text-[var(--gr-text-muted)]">
                          LOCAL MOCK WORKSPACE
                        </p>
                      </div>
                    </div>
                    <span
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-[var(--gr-r-full)] border px-2 py-0.5 text-[11px] font-medium"
                      style={{
                        borderColor: session.entered
                          ? 'var(--gr-emerald-border)'
                          : 'var(--gr-cyan-border)',
                        backgroundColor: session.entered
                          ? 'var(--gr-emerald-soft)'
                          : 'var(--gr-cyan-soft)',
                        color: session.entered ? 'var(--gr-emerald)' : 'var(--gr-accent-ink)',
                      }}
                    >
                      <span
                        className="size-1.5 rounded-full"
                        aria-hidden="true"
                        style={{
                          backgroundColor: session.entered
                            ? 'var(--gr-emerald)'
                            : 'var(--gr-cyan)',
                        }}
                      />
                      {session.entered ? '已进入' : '就绪'}
                    </span>
                  </div>

                  <div className="gr-login-caps" aria-label="演示工作区包含模块">
                    <span className="gr-login-cap-chip">
                      <Compass className="size-3 text-[var(--gr-cyan)]" aria-hidden="true" />
                      今日驾驶舱 Bento
                    </span>
                    <span className="gr-login-cap-chip">
                      <CalendarRange className="size-3 text-[var(--gr-ai)]" aria-hidden="true" />
                      跨目标全局日历
                    </span>
                    <span className="gr-login-cap-chip">
                      <Cpu className="size-3 text-[var(--gr-emerald)]" aria-hidden="true" />
                      白盒演播室
                    </span>
                  </div>

                  {session.entered ? (
                    <div className="grid gap-2.5 pt-1">
                      <Button className="gr-login-submit w-full" onClick={continueToWorkspace}>
                        <span>进入工作台</span>
                        <ArrowRight className="size-4" aria-hidden="true" />
                      </Button>
                      <Button
                        variant="outline"
                        className="gr-login-secondary w-full"
                        onClick={() => {
                          void session.leave();
                        }}
                      >
                        <LogOut className="size-3.5" aria-hidden="true" />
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
                        <ArrowRight className="size-4" aria-hidden="true" />
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="gr-login-card-foot">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="size-3.5 text-[var(--gr-text-muted)]" aria-hidden="true" />
                <span>{real ? '人机确认门禁保护' : '支持暗 / 亮主题一键切换'}</span>
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span>{real ? '登录后支持' : '进入后支持'}</span>
                <kbd className="gr-kbd">⌘</kbd>
                <kbd className="gr-kbd">K</kbd>
              </span>
            </div>
          </div>
        </motion.div>
      </main>

      <footer className="gr-login-footer">
        <div className="gr-login-footer-inner">
          <span>GOALROUTE 2.0 · NEURO-SYMBOLIC GOAL OPERATING SYSTEM</span>
          <span>OBSIDIAN PRECISION / ALABASTER EDITORIAL</span>
        </div>
      </footer>
    </div>
  );
}
