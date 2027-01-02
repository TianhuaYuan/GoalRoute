import dayjs from 'dayjs';
import {
  AlertCircle,
  BellRing,
  CheckCircle2,
  Code2,
  GitBranch,
  Loader2,
  Radar,
  RefreshCw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useState, type FormEvent } from 'react';
import { cn } from '../../lib/utils';
import {
  ChinaConnectorApiError,
  pullGiteeActivity,
  pullLeetCodeCn,
  testChinaPushChannel,
} from './api';
import type {
  ChinaPushAndDevRadarPanelProps,
  ChinaPushChannel,
  ChinaPushTestResponse,
  DevRadarPlatform,
  DevRadarPullResponse,
} from './types';

interface PushChannelMeta {
  id: ChinaPushChannel;
  label: string;
  inputLabel: string;
  placeholder: string;
  formatHint: string;
}

export const CHINA_PUSH_CHANNELS: readonly PushChannelMeta[] = [
  {
    id: 'bark',
    label: 'Bark iPhone',
    inputLabel: 'Bark 设备密钥或推送地址',
    placeholder: '输入设备密钥，或 https://api.day.app/你的设备密钥',
    formatHint: '格式：纯设备密钥或 https://api.day.app/{密钥}（不会在前端保存硬编码密钥）。',
  },
  {
    id: 'wecom',
    label: '企业微信',
    inputLabel: '企业微信群机器人地址',
    placeholder: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...',
    formatHint: '格式：在企业微信群添加机器人后复制的完整推送地址。',
  },
  {
    id: 'serverchan',
    label: 'Server酱个人微信',
    inputLabel: 'Server酱 SendKey 或推送地址',
    placeholder: '输入 SendKey，或 https://sctapi.ftqq.com/你的SendKey.send',
    formatHint: '格式：支持直接填个人 SendKey，或完整 sctapi.ftqq.com 地址。',
  },
  {
    id: 'feishu',
    label: '飞书',
    inputLabel: '飞书自定义机器人地址',
    placeholder: 'https://open.feishu.cn/open-apis/bot/v2/hook/...',
    formatHint: '格式：飞书群设置中自定义机器人生成的完整推送地址。',
  },
  {
    id: 'dingtalk',
    label: '钉钉',
    inputLabel: '钉钉自定义机器人地址',
    placeholder: 'https://oapi.dingtalk.com/robot/send?access_token=...',
    formatHint: '格式：钉钉群机器人含访问令牌的完整推送地址。',
  },
];

const DEV_RADAR_PLATFORMS: ReadonlyArray<{
  id: DevRadarPlatform;
  label: string;
  inputLabel: string;
  placeholder: string;
  actionLabel: string;
}> = [
  {
    id: 'leetcode-cn',
    label: '力扣中国（leetcode.cn）',
    inputLabel: '力扣中国用户名',
    placeholder: '输入力扣中国个人主页用户名（/u/ 后的标识）',
    actionLabel: '拉取刷题进度',
  },
  {
    id: 'gitee',
    label: 'Gitee 码云',
    inputLabel: 'Gitee 码云用户名',
    placeholder: '输入 Gitee 个人空间用户名',
    actionLabel: '拉取提交动态',
  },
];

function difficultyLabel(difficulty?: 'easy' | 'medium' | 'hard'): string | null {
  if (difficulty === 'easy') return '简单';
  if (difficulty === 'medium') return '中等';
  if (difficulty === 'hard') return '困难';
  return null;
}

export function ChinaPushAndDevRadarPanel({
  goalId,
  className,
}: ChinaPushAndDevRadarPanelProps) {
  const prefersReducedMotion = useReducedMotion();

  // 上半区：5 通道实时推送状态
  const [channel, setChannel] = useState<ChinaPushChannel>('bark');
  const [endpointsByChannel, setEndpointsByChannel] = useState<Record<ChinaPushChannel, string>>({
    bark: '',
    wecom: '',
    serverchan: '',
    feishu: '',
    dingtalk: '',
  });
  const [pushTitle, setPushTitle] = useState('GoalRoute 个人助手提醒');
  const [pushBody, setPushBody] = useState('今天上午黄金专注时段已开启，先用 25 分钟推进最关键的一步。');
  const [sendingPush, setSendingPush] = useState(false);
  const [pushResult, setPushResult] = useState<ChinaPushTestResponse | null>(null);
  const [pushError, setPushError] = useState<string | null>(null);

  // 下半区：开发者学习与代码雷达状态
  const [platform, setPlatform] = useState<DevRadarPlatform>('leetcode-cn');
  const [usernames, setUsernames] = useState<Record<DevRadarPlatform, string>>({
    'leetcode-cn': '',
    gitee: '',
  });
  const [pullingRadar, setPullingRadar] = useState(false);
  const [radarResults, setRadarResults] = useState<
    Partial<Record<DevRadarPlatform, DevRadarPullResponse>>
  >({});
  const [radarError, setRadarError] = useState<string | null>(null);

  const activeChannelMeta =
    CHINA_PUSH_CHANNELS.find((item) => item.id === channel) ?? CHINA_PUSH_CHANNELS[0];
  const activePlatformMeta =
    DEV_RADAR_PLATFORMS.find((item) => item.id === platform) ?? DEV_RADAR_PLATFORMS[0];
  const activeRadarResult = radarResults[platform] ?? null;

  async function handleSendPush(event: FormEvent) {
    event.preventDefault();
    const endpointOrKey = endpointsByChannel[channel].trim();
    if (!endpointOrKey) {
      setPushError(`请先填写你的${activeChannelMeta.inputLabel}。`);
      return;
    }

    setSendingPush(true);
    setPushError(null);
    try {
      const response = await testChinaPushChannel({
        channel,
        endpointOrKey,
        title: pushTitle.trim() || 'GoalRoute 个人助手提醒',
        body: pushBody.trim() || '这是一条来自 GoalRoute 的实时连通性测试提醒。',
      });
      setPushResult(response);
    } catch (error) {
      setPushError(
        error instanceof ChinaConnectorApiError
          ? error.message
          : '测试推送未能发出，请核对地址格式或网络连接后重试。',
      );
    } finally {
      setSendingPush(false);
    }
  }

  async function handlePullRadar(event: FormEvent) {
    event.preventDefault();
    const username = usernames[platform].trim();
    if (!username) {
      setRadarError(`请先填写${activePlatformMeta.inputLabel}。`);
      return;
    }

    setPullingRadar(true);
    setRadarError(null);
    try {
      const response =
        platform === 'leetcode-cn'
          ? await pullLeetCodeCn({ username, goalId: goalId ?? null })
          : await pullGiteeActivity({ username, goalId: goalId ?? null });
      setRadarResults((prev) => ({ ...prev, [platform]: response }));
    } catch (error) {
      setRadarError(
        error instanceof ChinaConnectorApiError
          ? error.message
          : '拉取外部记录未能完成，请检查用户名后重试。',
      );
    } finally {
      setPullingRadar(false);
    }
  }

  return (
    <div className={cn('space-y-6', className)}>
      {/* 上半区：手机与团队 5 通道实时推送 */}
      <article
        className="rounded-[var(--gr-r-card)] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-6 shadow-[var(--gr-shadow-card)] transition-colors hover:border-[var(--gr-border-strong)]"
        aria-label="手机与团队实时推送"
      >
        <header className="flex items-start gap-3.5">
          <span
            className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] text-[var(--gr-ink-1)]"
            aria-hidden="true"
          >
            <BellRing className="h-4 w-4" strokeWidth={1.5} />
          </span>
          <div className="min-w-0 space-y-1">
            <h2 className="text-[18px] leading-[1.35] font-semibold tracking-[-0.015em] text-[var(--gr-ink-1)]">
              手机与团队实时推送
            </h2>
            <p className="text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
              支持国内主流个人与团队提醒通道，填入你自己的密钥或机器人地址即可实时验证送达速度。
            </p>
          </div>
        </header>

        <div className="mt-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="手机与团队推送通道"
              className="inline-flex h-10 max-w-full items-center gap-1 overflow-x-auto rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-1"
            >
              {CHINA_PUSH_CHANNELS.map((item) => {
                const active = channel === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setChannel(item.id);
                      setPushError(null);
                    }}
                    className={cn(
                      'relative inline-flex h-8 shrink-0 cursor-pointer items-center rounded-[6px] px-3.5 text-[13.5px] font-medium whitespace-nowrap transition-colors',
                      active
                        ? 'text-[var(--gr-ink-1)]'
                        : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]',
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="china-push-channel-pill"
                        transition={
                          prefersReducedMotion
                            ? { duration: 0.01 }
                            : { type: 'spring', bounce: 0.16, duration: 0.32 }
                        }
                        className="absolute inset-0 rounded-[6px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] shadow-[var(--gr-shadow-control)]"
                      />
                    )}
                    <span className="relative z-10">{item.label}</span>
                  </button>
                );
              })}
            </div>

            <span className="inline-flex items-center gap-1.5 text-[13px] text-[var(--gr-ink-3)]">
              <ShieldCheck
                className="h-4 w-4 shrink-0 text-[var(--gr-emerald)]"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>直连个人推送地址，不留存明文密钥</span>
            </span>
          </div>

          <form onSubmit={handleSendPush} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="china-push-endpoint"
                  className="block text-[13.5px] font-medium text-[var(--gr-ink-2)]"
                >
                  {activeChannelMeta.inputLabel}
                </label>
                <input
                  id="china-push-endpoint"
                  type="text"
                  value={endpointsByChannel[channel]}
                  onChange={(event) => {
                    const value = event.target.value;
                    setEndpointsByChannel((prev) => ({ ...prev, [channel]: value }));
                    if (pushError) setPushError(null);
                  }}
                  placeholder={activeChannelMeta.placeholder}
                  className="h-10 w-full rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3.5 font-mono text-[13.5px] text-[var(--gr-ink-1)] placeholder:font-sans placeholder:text-[var(--gr-ink-3)] transition-colors focus:border-[var(--gr-border-strong)] focus:outline-none"
                />
                <p className="text-[13px] leading-[1.55] text-[var(--gr-ink-3)]">
                  {activeChannelMeta.formatHint}
                </p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="china-push-title"
                  className="block text-[13.5px] font-medium text-[var(--gr-ink-2)]"
                >
                  推送标题
                </label>
                <input
                  id="china-push-title"
                  type="text"
                  value={pushTitle}
                  onChange={(event) => setPushTitle(event.target.value)}
                  placeholder="输入提醒标题"
                  className="h-10 w-full rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3.5 text-[14.5px] text-[var(--gr-ink-1)] placeholder:text-[var(--gr-ink-3)] transition-colors focus:border-[var(--gr-border-strong)] focus:outline-none"
                />
                <p className="text-[13px] leading-[1.55] text-[var(--gr-ink-3)]">
                  将显示在手机锁屏通知或群消息首行。
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1 space-y-1.5">
                <label
                  htmlFor="china-push-body"
                  className="block text-[13.5px] font-medium text-[var(--gr-ink-2)]"
                >
                  测试消息内容
                </label>
                <input
                  id="china-push-body"
                  type="text"
                  value={pushBody}
                  onChange={(event) => setPushBody(event.target.value)}
                  placeholder="输入要发送到手机的提醒正文"
                  className="h-10 w-full rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3.5 text-[14.5px] text-[var(--gr-ink-1)] placeholder:text-[var(--gr-ink-3)] transition-colors focus:border-[var(--gr-border-strong)] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={sendingPush}
                className={cn(
                  'inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-[var(--gr-r-control)] px-5 text-[14.5px] font-medium transition-colors',
                  sendingPush
                    ? 'cursor-not-allowed border border-[var(--gr-border)] bg-[var(--bg-elevated)] text-[var(--gr-ink-2)]'
                    : 'bg-[var(--gr-cta-bg)] text-[var(--gr-cta-fg)] hover:bg-[var(--gr-cta-bg-hover)]',
                )}
              >
                {sendingPush ? (
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <Send className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                )}
                <span>{sendingPush ? '正在发送…' : '立刻发到我手机'}</span>
              </button>
            </div>
          </form>

          {pushError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-[var(--gr-r-control)] border border-[var(--gr-danger-border)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-[13.5px] leading-[1.6] text-[var(--gr-ink-1)]"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gr-danger)]"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>{pushError}</span>
            </div>
          )}

          {pushResult && (
            <div
              role="status"
              data-testid="push-receipt"
              className={cn(
                'flex flex-wrap items-center justify-between gap-3 border-t border-[var(--gr-border)] pt-4',
              )}
            >
              <div className="flex items-center gap-2.5 text-[14px] text-[var(--gr-ink-1)]">
                {pushResult.ok ? (
                  <CheckCircle2
                    className="h-4 w-4 shrink-0 text-[var(--gr-emerald)]"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                ) : (
                  <AlertCircle
                    className="h-4 w-4 shrink-0 text-[var(--gr-danger)]"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                )}
                <span>{pushResult.message}</span>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <span
                  data-testid="push-latency-ms"
                  className="inline-flex items-center rounded-[var(--gr-r-control)] border border-[var(--gr-emerald-border)] bg-[var(--gr-emerald-soft)] px-2.5 py-1 font-mono text-[13.5px] font-semibold text-[var(--gr-emerald)] tabular-nums"
                >
                  {pushResult.latencyMs} ms
                </span>
                <span className="font-mono text-[13px] text-[var(--gr-ink-3)] tabular-nums">
                  {dayjs(pushResult.sentAt).format('HH:mm:ss')}
                </span>
              </div>
            </div>
          )}
        </div>
      </article>

      {/* 下半区：开发者学习与代码雷达（力扣中国 / Gitee 码云） */}
      <article
        className="rounded-[var(--gr-r-card)] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-6 shadow-[var(--gr-shadow-card)] transition-colors hover:border-[var(--gr-border-strong)]"
        aria-label="开发者学习与代码雷达"
      >
        <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3.5">
            <span
              className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] text-[var(--gr-ink-1)]"
              aria-hidden="true"
            >
              <Radar className="h-4 w-4" strokeWidth={1.5} />
            </span>
            <div className="min-w-0 space-y-1">
              <h2 className="text-[18px] leading-[1.35] font-semibold tracking-[-0.015em] text-[var(--gr-ink-1)]">
                开发者学习与代码雷达
              </h2>
              <p className="text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
                直连国内力扣与 Gitee 码云动态，拉取后先暂存等待你确认，绝不静默改写正式进度。
              </p>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="开发者雷达平台切换"
            className="inline-flex h-10 w-fit max-w-full shrink-0 items-center gap-1 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-1"
          >
            {DEV_RADAR_PLATFORMS.map((item) => {
              const active = platform === item.id;
              const Icon = item.id === 'leetcode-cn' ? Code2 : GitBranch;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setPlatform(item.id);
                    setRadarError(null);
                  }}
                  className={cn(
                    'relative inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-[6px] px-3.5 text-[13.5px] font-medium whitespace-nowrap transition-colors',
                    active
                      ? 'text-[var(--gr-ink-1)]'
                      : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]',
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="china-radar-platform-pill"
                      transition={
                        prefersReducedMotion
                          ? { duration: 0.01 }
                          : { type: 'spring', bounce: 0.16, duration: 0.32 }
                      }
                      className="absolute inset-0 rounded-[6px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] shadow-[var(--gr-shadow-control)]"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <Icon className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                    <span>{item.label}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </header>

        <div className="mt-5 space-y-4">
          <form onSubmit={handlePullRadar} className="flex flex-col gap-2.5 sm:flex-row">
            <input
              type="text"
              aria-label={activePlatformMeta.inputLabel}
              value={usernames[platform]}
              onChange={(event) => {
                const value = event.target.value;
                setUsernames((prev) => ({ ...prev, [platform]: value }));
                if (radarError) setRadarError(null);
              }}
              placeholder={activePlatformMeta.placeholder}
              className="h-10 min-w-0 flex-1 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3.5 text-[14.5px] text-[var(--gr-ink-1)] placeholder:text-[var(--gr-ink-3)] transition-colors focus:border-[var(--gr-border-strong)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={pullingRadar}
              className={cn(
                'inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-[var(--gr-r-control)] px-4 text-[14.5px] font-medium transition-colors',
                pullingRadar
                  ? 'cursor-not-allowed border border-[var(--gr-border)] bg-[var(--bg-elevated)] text-[var(--gr-ink-2)]'
                  : 'bg-[var(--gr-cta-bg)] text-[var(--gr-cta-fg)] hover:bg-[var(--gr-cta-bg-hover)]',
              )}
            >
              {pullingRadar ? (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <RefreshCw className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>{pullingRadar ? '正在拉取…' : activePlatformMeta.actionLabel}</span>
            </button>
          </form>

          {radarError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-[var(--gr-r-control)] border border-[var(--gr-danger-border)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-[13.5px] leading-[1.6] text-[var(--gr-ink-1)]"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gr-danger)]"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>{radarError}</span>
            </div>
          )}

          {activeRadarResult && (
            <div
              className="space-y-4 border-t border-[var(--gr-border)] pt-5"
              data-testid={`radar-result-${platform}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-[13.5px] text-[var(--gr-ink-2)]">
                <div className="flex items-center gap-2">
                  <ShieldCheck
                    className="h-4 w-4 shrink-0 text-[var(--gr-emerald)]"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <span>
                    已将 <strong className="font-semibold text-[var(--gr-ink-1)] tabular-nums">{activeRadarResult.pulledCount}</strong> 条记录安全收入待确认暂存箱，需经你人工确认后才计入正式进度。
                  </span>
                </div>
                <span className="text-[13px] text-[var(--gr-ink-3)]">
                  账号：{activeRadarResult.username}
                </span>
              </div>

              {platform === 'leetcode-cn' && activeRadarResult.difficultyStats && (
                <dl
                  className="grid grid-cols-2 gap-4 border-y border-[var(--gr-border)] py-3.5 sm:grid-cols-4"
                  data-testid="leetcode-difficulty-stats"
                >
                  <div className="space-y-0.5">
                    <dt className="text-[13px] text-[var(--gr-ink-3)]">累计通过</dt>
                    <dd className="text-[20px] font-semibold text-[var(--gr-ink-1)] tabular-nums">
                      {activeRadarResult.difficultyStats.total} 题
                    </dd>
                  </div>
                  <div className="space-y-0.5">
                    <dt className="text-[13px] text-[var(--gr-ink-3)]">简单</dt>
                    <dd className="text-[20px] font-semibold text-[var(--gr-emerald)] tabular-nums">
                      {activeRadarResult.difficultyStats.easy}
                    </dd>
                  </div>
                  <div className="space-y-0.5">
                    <dt className="text-[13px] text-[var(--gr-ink-3)]">中等</dt>
                    <dd className="text-[20px] font-semibold text-[var(--gr-accent-text)] tabular-nums">
                      {activeRadarResult.difficultyStats.medium}
                    </dd>
                  </div>
                  <div className="space-y-0.5">
                    <dt className="text-[13px] text-[var(--gr-ink-3)]">困难</dt>
                    <dd className="text-[20px] font-semibold text-[var(--gr-danger)] tabular-nums">
                      {activeRadarResult.difficultyStats.hard}
                    </dd>
                  </div>
                </dl>
              )}

              {activeRadarResult.records.length > 0 ? (
                <ul className="divide-y divide-[var(--gr-border)]">
                  {activeRadarResult.records.map((record) => {
                    const diffText = difficultyLabel(record.difficulty);
                    return (
                      <li
                        key={record.recordId}
                        className="flex flex-col gap-1.5 py-3 first:pt-1 last:pb-1 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[14.5px] font-medium text-[var(--gr-ink-1)]">
                              {record.title}
                            </span>
                            {record.repo && (
                              <span className="font-mono text-[13px] text-[var(--gr-ink-3)]">
                                {record.repo}
                              </span>
                            )}
                            {diffText && (
                              <span className="text-[13px] font-medium text-[var(--gr-accent-text)]">
                                {diffText}
                              </span>
                            )}
                          </div>
                          {record.summary && (
                            <p className="text-[13.5px] leading-[1.6] text-[var(--gr-ink-2)]">
                              {record.summary}
                            </p>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-2.5">
                          <span className="font-mono text-[13px] text-[var(--gr-ink-2)] tabular-nums">
                            约 {record.observedMinutes} 分钟
                          </span>
                          <span className="inline-flex items-center rounded-[var(--gr-r-control)] border border-[var(--gr-accent-border)] bg-[var(--gr-accent-soft)] px-2.5 py-0.5 text-[13px] font-medium text-[var(--gr-accent-hover)]">
                            {record.status === 'CONFIRMED' ? '已确认' : '待确认'}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-[14px] text-[var(--gr-ink-3)]">
                  暂未检测到新的公开记录，可稍后再次同步。
                </p>
              )}
            </div>
          )}
        </div>
      </article>
    </div>
  );
}
