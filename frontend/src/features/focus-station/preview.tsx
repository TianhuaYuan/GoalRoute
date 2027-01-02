import dayjs from 'dayjs';
import {
  Compass,
  FolderKanban,
  Moon,
  Sun,
  Timer,
} from 'lucide-react';
import { StrictMode, useEffect, useState, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import { ChinaConnectorsHub } from '../china-connectors';
import { DocVaultStudio } from '../doc-vault';
import { FocusStationPanel } from './FocusStationPanel';
import './focusStation.css';
import type { FocusThemeMode } from './types';

type PreviewDomain = 'focus' | 'china' | 'vault';

interface PreviewDomainTab {
  id: PreviewDomain;
  label: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number; 'aria-hidden'?: boolean }>;
}

const DOMAIN_TABS: readonly PreviewDomainTab[] = [
  { id: 'focus', label: '专注与成长站', icon: Timer },
  { id: 'china', label: '中国连接中心', icon: Compass },
  { id: 'vault', label: '文档知识库', icon: FolderKanban },
];

// ---------------------------------------------------------------------------
// 仅限 :5178 独立预览页生效的本地请求层（生产组件 0 写死假数据）
// ---------------------------------------------------------------------------

interface PreviewState {
  emptyMode: boolean;
  extraFocusMinutes: number;
  extraSessions: number;
  extraHighlights: string[];
  importedMcpIds: string[];
}

const previewState: PreviewState = {
  emptyMode: false,
  extraFocusMinutes: 0,
  extraSessions: 0,
  extraHighlights: [],
  importedMcpIds: [],
};

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function buildPreviewHeatmap84Days(extraTodayMinutes: number, extraTodayCount: number) {
  const today = dayjs();
  const points: Array<{ date: string; minutes: number; count: number }> = [];
  for (let offset = 83; offset >= 0; offset -= 1) {
    const day = today.subtract(offset, 'day');
    const dow = day.day();
    const seed = (offset * 11 + dow * 7) % 13;
    let minutes = 0;
    if (offset <= 7) {
      const curve = [55, 70, 45, 90, 60, 105, 50, 75];
      minutes = curve[7 - offset] ?? 50;
    } else if (dow === 0) {
      minutes = seed % 3 === 0 ? 25 : 0;
    } else if (dow === 6) {
      minutes = seed % 4 === 0 ? 0 : 35 + (seed % 3) * 15;
    } else if (seed === 1 || seed === 10) {
      minutes = 0;
    } else {
      minutes = 30 + (seed % 5) * 20;
    }
    if (offset === 0) {
      minutes += extraTodayMinutes;
    }
    const count =
      minutes === 0
        ? 0
        : Math.max(1, Math.round(minutes / 30)) + (offset === 0 ? extraTodayCount : 0);
    points.push({
      date: day.format('YYYY-MM-DD'),
      minutes,
      count,
    });
  }
  return points;
}

function buildPreviewUpcomingSchedule() {
  const today = dayjs();
  const goals = [
    {
      goalId: 'goal_async_py',
      title: 'Python 异步工程实战',
      category: '工程研发',
      taskCount: 6,
      completedTaskCount: 4,
      progressPercent: 67,
    },
    {
      goalId: 'goal_thesis_ch4',
      title: '毕业设计第 4 章实验与写作',
      category: '学术研究',
      taskCount: 5,
      completedTaskCount: 3,
      progressPercent: 60,
    },
    {
      goalId: 'goal_sys_design',
      title: '系统设计与高频算法复习',
      category: '专业进阶',
      taskCount: 4,
      completedTaskCount: 2,
      progressPercent: 50,
    },
  ];

  const items = [
    {
      taskId: 'task_async_edge',
      goalId: 'goal_async_py',
      goalTitle: 'Python 异步工程实战',
      stageTitle: '测试与排错验收',
      title: '补齐异步调度器并发取消与边界回归测试',
      status: 'IN_PROGRESS',
      dueDate: today.format('YYYY-MM-DD'),
      dayLabel: '今天',
      timeRange: '09:30 – 10:15',
      plannedMinutes: 45,
      priority: 'HIGH',
    },
    {
      taskId: 'task_thesis_ablation',
      goalId: 'goal_thesis_ch4',
      goalTitle: '毕业设计第 4 章实验与写作',
      stageTitle: '消融分析与图表定稿',
      title: '整理第 4 章消融对比表格与核心结论段落',
      status: 'TODO',
      dueDate: today.add(1, 'day').format('YYYY-MM-DD'),
      dayLabel: '明天',
      timeRange: '10:00 – 10:45',
      plannedMinutes: 45,
      priority: 'HIGH',
    },
    {
      taskId: 'task_sys_cache',
      goalId: 'goal_sys_design',
      goalTitle: '系统设计与高频算法复习',
      stageTitle: '高并发缓存专题',
      title: '复盘缓存一致性与热点击穿防护架构笔记',
      status: 'TODO',
      dueDate: today.add(2, 'day').format('YYYY-MM-DD'),
      dayLabel: '后天',
      timeRange: '20:00 – 20:30',
      plannedMinutes: 30,
      priority: 'MEDIUM',
    },
    {
      taskId: 'task_async_perf',
      goalId: 'goal_async_py',
      goalTitle: 'Python 异步工程实战',
      stageTitle: '性能基准压测',
      title: '运行 asyncio 连接池吞吐压测并输出对比指标',
      status: 'TODO',
      dueDate: today.add(3, 'day').format('YYYY-MM-DD'),
      dayLabel: today.add(3, 'day').format('MM 月 DD 日'),
      timeRange: '14:30 – 15:15',
      plannedMinutes: 45,
      priority: 'MEDIUM',
    },
  ];

  return { goals, items };
}

function buildPreviewWeeklyBrief() {
  const today = dayjs();
  const start = today.subtract(6, 'day');
  const periodLabel = `${start.format('YYYY-MM-DD')} ~ ${today.format('YYYY-MM-DD')}`;
  const totalActualMinutes = 485 + previewState.extraFocusMinutes;
  const completedSessions = 13 + previewState.extraSessions;
  const heatmap = buildPreviewHeatmap84Days(
    previewState.extraFocusMinutes,
    previewState.extraSessions,
  );

  const highlights = [
    ...previewState.extraHighlights,
    `本周期累计沉心投入 ${totalActualMinutes} 分钟（共 ${completedSessions} 次专注），上午 09:00–11:30 保持最高产出密度。`,
    'Python 异步工程实战主干链路与边界测试全部通过，阶段完成度达到 67%。',
    '将毕业设计第 4 章实验数据整理成可直接引用的结构化表格，减少了返工摩擦。',
  ];

  const risks = [
    '当前估算乐观系数为 1.24×，复杂排错任务建议按实际节奏多预留约 20% 缓冲时间。',
  ];

  const nextWeekFocus = [
    '优先利用上午黄金窗口完成异步调度器并发取消回归用例（计划 45 分钟）。',
    '推进毕业设计第 4 章消融对比段落初稿，避免临近截止日集中赶工。',
    '每天保留一段 25 分钟轻复盘，及时核对 GitHub 与力扣收件箱记录。',
  ];

  const sankey = {
    nodes: [
      { name: 'Python 异步工程实战', category: 'goal' },
      { name: '毕业设计第 4 章实验与写作', category: 'goal' },
      { name: '系统设计与高频算法复习', category: 'goal' },
      { name: '核心模块开发', category: 'stage' },
      { name: '测试与排错验收', category: 'stage' },
      { name: '消融分析与写作', category: 'stage' },
      { name: '高并发缓存专题', category: 'stage' },
      { name: '已完成', category: 'outcome' },
      { name: '进行中', category: 'outcome' },
      { name: '待推进', category: 'outcome' },
    ],
    links: [
      { source: 'Python 异步工程实战', target: '核心模块开发', value: 130 + previewState.extraFocusMinutes },
      { source: 'Python 异步工程实战', target: '测试与排错验收', value: 85 },
      { source: '毕业设计第 4 章实验与写作', target: '消融分析与写作', value: 155 },
      { source: '系统设计与高频算法复习', target: '高并发缓存专题', value: 115 },
      { source: '核心模块开发', target: '已完成', value: 110 + previewState.extraFocusMinutes },
      { source: '核心模块开发', target: '进行中', value: 20 },
      { source: '测试与排错验收', target: '已完成', value: 55 },
      { source: '测试与排错验收', target: '进行中', value: 30 },
      { source: '消融分析与写作', target: '已完成', value: 115 },
      { source: '消融分析与写作', target: '待推进', value: 40 },
      { source: '高并发缓存专题', target: '已完成', value: 85 },
      { source: '高并发缓存专题', target: '待推进', value: 30 },
    ],
  };

  const markdown = [
    '# GoalRoute 个人执行周报',
    '',
    `- 统计周期：\`${periodLabel}\``,
    `- 生成时间：\`${today.format('YYYY-MM-DD HH:mm')}\``,
    '',
    '## 核心指标',
    `- 本周期累计专注：${totalActualMinutes} 分钟（共 ${completedSessions} 次）`,
    '- 已完成任务：9 项',
    '- 连续专注天数：8 天',
    '- 估算乐观系数：1.24×',
    '- 黄金专注时段：09:00 – 11:30',
    '',
    '## 本周亮点',
    ...highlights.map((h) => `- ${h}`),
    '',
    '## 下周聚焦',
    ...nextWeekFocus.map((n) => `- ${n}`),
  ].join('\n');

  return {
    periodLabel,
    generatedAt: today.toISOString(),
    topFocusWindow: '09:00–11:30',
    metrics: {
      totalPlannedMinutes: 600,
      totalActualMinutes,
      completedSessions,
      completedTasks: 9,
      blockedTasks: 0,
      optimismRatio: 1.24,
      streakDays: 8,
    },
    sankey,
    heatmap,
    highlights,
    risks,
    nextWeekFocus,
    markdown,
  };
}

function buildMinimalZipBlob(): Blob {
  // Valid empty ZIP end-of-central-directory record (22 bytes)
  const eocd = new Uint8Array([
    0x50, 0x4b, 0x05, 0x06, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  ]);
  return new Blob([eocd], { type: 'application/zip' });
}

function installPreviewFetchSimulator(): void {
  if (typeof window === 'undefined') return;
  const win = window as Window & { __grPreviewFetchInstalled?: boolean };
  if (win.__grPreviewFetchInstalled) return;
  win.__grPreviewFetchInstalled = true;

  const previewCsrfValue = 'preview-csrf';
  // Ensure preview page carries a standard CSRF cookie for all write requests
  try {
    document.cookie = `gr_csrf=${previewCsrfValue}; path=/`;
    document.cookie = `XSRF-TOKEN=${previewCsrfValue}; path=/`;
  } catch {
    // Ignore restricted cookie contexts
  }

  const nativeFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!rawUrl.includes('/api/v1/')) {
      return nativeFetch(input, init);
    }

    const parsedUrl = new URL(rawUrl, window.location.origin);
    const pathname = parsedUrl.pathname;
    const method = (init?.method ?? 'GET').toUpperCase();
    let parsedBody: Record<string, unknown> = {};
    if (typeof init?.body === 'string' && init.body.trim()) {
      try {
        parsedBody = JSON.parse(init.body) as Record<string, unknown>;
      } catch {
        parsedBody = {};
      }
    }

    // CSRF
    if (pathname.endsWith('/api/v1/auth/csrf')) {
      document.cookie = `gr_csrf=${previewCsrfValue}; path=/`;
      document.cookie = `XSRF-TOKEN=${previewCsrfValue}; path=/`;
      return makeJsonResponse({ ok: true, csrfToken: previewCsrfValue });
    }

    // Domain A: Weekly brief
    if (pathname.endsWith('/api/v1/export/weekly-brief') && method === 'GET') {
      if (previewState.emptyMode) {
        return makeJsonResponse({
          periodLabel: `${dayjs().subtract(6, 'day').format('YYYY-MM-DD')} ~ ${dayjs().format('YYYY-MM-DD')}`,
          generatedAt: new Date().toISOString(),
          metrics: {
            totalPlannedMinutes: 0,
            totalActualMinutes: 0,
            completedTasks: 0,
            blockedTasks: 0,
            optimismRatio: 1.0,
            streakDays: 0,
          },
          sankey: { nodes: [], links: [] },
          heatmap: [],
          highlights: [],
          risks: [],
          nextWeekFocus: [],
          markdown: '# 个人执行周报\n\n当前周期尚未记录专注时长。',
        });
      }
      return makeJsonResponse(buildPreviewWeeklyBrief());
    }

    // Domain A: Upcoming schedule
    if (pathname.endsWith('/api/v1/export/upcoming-schedule') && method === 'GET') {
      if (previewState.emptyMode) {
        return makeJsonResponse({ goals: [], items: [] });
      }
      return makeJsonResponse(buildPreviewUpcomingSchedule());
    }

    // Domain A: Focus execution log
    if (/\/api\/v1\/tasks\/[^/]+\/execution-logs$/.test(pathname) && method === 'POST') {
      const mins = Math.max(1, Number(parsedBody.actualMinutes ?? 25));
      const content = String(parsedBody.content ?? '');
      previewState.extraFocusMinutes += mins;
      previewState.extraSessions += 1;
      previewState.extraHighlights.unshift(
        content || `完成一轮 ${mins} 分钟心流专注并已同步入账。`,
      );
      return makeJsonResponse(
        {
          log: {
            logId: `log_prev_${Date.now().toString(36)}`,
            recordedAt: new Date().toISOString(),
            actualMinutes: mins,
          },
        },
        201,
      );
    }

    // Domain A: Calendar .ics export
    if (pathname.endsWith('/api/v1/export/calendar.ics') && method === 'GET') {
      const schedule = buildPreviewUpcomingSchedule();
      const goalIdsParam = parsedUrl.searchParams.get('goalIds');
      const allowed = goalIdsParam
        ? new Set(goalIdsParam.split(',').map((s) => s.trim()).filter(Boolean))
        : null;
      const filtered = allowed
        ? schedule.items.filter((item) => allowed.has(item.goalId))
        : schedule.items;
      const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//GoalRoute//Calendar//ZH',
        'X-WR-CALNAME:GoalRoute 个人目标日程',
      ];
      for (const item of filtered) {
        const d = dayjs(item.dueDate).format('YYYYMMDD');
        const dEnd = dayjs(item.dueDate).add(1, 'day').format('YYYYMMDD');
        lines.push(
          'BEGIN:VEVENT',
          `UID:task-${item.taskId}@goalroute.local`,
          `DTSTART;VALUE=DATE:${d}`,
          `DTEND;VALUE=DATE:${dEnd}`,
          `SUMMARY:${item.title}`,
          `DESCRIPTION:目标：${item.goalTitle}（计划 ${item.plannedMinutes} 分钟）`,
          'END:VEVENT',
        );
      }
      lines.push('END:VCALENDAR', '');
      return new Response(lines.join('\r\n'), {
        status: 200,
        headers: {
          'Content-Type': 'text/calendar; charset=utf-8',
          'Content-Disposition': 'attachment; filename="goalroute-calendar.ics"',
        },
      });
    }

    // Domain A: PAT token for calendar_ics
    if (pathname.endsWith('/api/v1/integrations/tokens') && method === 'POST') {
      const suffix = Math.random().toString(36).slice(2, 10);
      const plainToken = `gr_pat_cal_${suffix}9x2k`;
      return makeJsonResponse(
        {
          tokenId: `pat_${suffix}`,
          name: String(parsedBody.name ?? '日历永久订阅令牌'),
          scope: String(parsedBody.scope ?? 'calendar_ics'),
          tokenPrefix: plainToken.slice(0, 12),
          plainToken,
          createdAt: new Date().toISOString(),
        },
        201,
      );
    }

    // Domain A: GitHub public pull
    if (pathname.endsWith('/api/v1/connectors/github/pull') && method === 'POST') {
      const username = String(parsedBody.username ?? 'TianhuaYuan').trim() || 'TianhuaYuan';
      const now = dayjs();
      return makeJsonResponse({
        username,
        source: 'github_live',
        fetched: 3,
        stagedNew: 3,
        duplicates: 0,
        items: [
          {
            recordId: `gh_${username}_1`,
            source: 'github',
            title: `GitHub Push · ${username}/GoalRoute (main)`,
            summary: '完善心流专注计时环与战报海报高清导出链路',
            observedMinutes: 45,
            status: 'PENDING',
            createdAt: now.subtract(34, 'minute').toISOString(),
            payload: {
              repository: `${username}/GoalRoute`,
              headSha: 'a4c92f1',
              firstCommitMessage: 'feat(focus): 升级 8px 暖金呼吸环与 1080x1440 战报海报',
              eventCreatedAt: now.subtract(34, 'minute').toISOString(),
            },
          },
          {
            recordId: `gh_${username}_2`,
            source: 'github',
            title: `GitHub Push · ${username}/async-task-lab (main)`,
            summary: '补齐异步任务取消与并发边界单元测试',
            observedMinutes: 35,
            status: 'PENDING',
            createdAt: now.subtract(4, 'hour').toISOString(),
            payload: {
              repository: `${username}/async-task-lab`,
              headSha: '7e18d0b',
              firstCommitMessage: 'test(scheduler): 覆盖并发取消与幂等重试路径',
              eventCreatedAt: now.subtract(4, 'hour').toISOString(),
            },
          },
          {
            recordId: `gh_${username}_3`,
            source: 'github',
            title: `GitHub PR #42 · ${username}/thesis-experiments`,
            summary: '更新第 4 章消融对比数据脚本与复现说明',
            observedMinutes: 30,
            status: 'PENDING',
            createdAt: now.subtract(1, 'day').toISOString(),
            payload: {
              repository: `${username}/thesis-experiments`,
              headSha: 'c8210af',
              firstCommitMessage: 'docs(eval): 整理第 4 章消融对比指标表',
              eventCreatedAt: now.subtract(1, 'day').toISOString(),
            },
          },
        ],
      });
    }

    // Domain B: Bilibili course parse
    if (pathname.endsWith('/api/v1/importers/bilibili/parse') && method === 'POST') {
      const urlOrBvid = String(parsedBody.urlOrBvid ?? 'BV1xx411c7mD');
      const bvidMatch = urlOrBvid.match(/BV[0-9A-Za-z]+/);
      const bvid = bvidMatch ? bvidMatch[0] : 'BV1xx411c7mD';
      const weekly = Number(parsedBody.weeklyAvailableMinutes ?? 360);
      const calibrated = Boolean(parsedBody.applyCognitiveCalibration ?? true);
      const createGoal = Boolean(parsedBody.createGoal ?? false);
      const ratio = calibrated ? 1.24 : 1.0;
      const isAlgo = /算法|系统|design/i.test(urlOrBvid) || bvid === 'BV1GJ411x7h7';
      const title = isAlgo
        ? '系统设计与高频算法精讲（全 24 讲）'
        : 'Python 异步高并发工程实战（全 18 讲）';
      const rawTotal = isAlgo ? 780 : 620;
      const calibratedTotal = Math.round(rawTotal * ratio);

      return makeJsonResponse(
        {
          bvid,
          title,
          author: isAlgo ? '架构师进阶实验室' : '极客异步工程课',
          source: 'bilibili_live',
          episodeCount: isAlgo ? 24 : 18,
          rawTotalMinutes: rawTotal,
          calibratedTotalMinutes: calibratedTotal,
          optimismRatio: ratio,
          estimatedWeeks: Math.max(1, Math.ceil(calibratedTotal / Math.max(60, weekly))),
          weeklyAvailableMinutes: weekly,
          applyCognitiveCalibration: calibrated,
          goalId: createGoal ? `goal_bili_${Date.now().toString(36)}` : null,
          createdGoalTitle: createGoal ? title : undefined,
          message: createGoal ? '已为你生成正式学习目标与分阶段排期' : '课程目录与工时纠偏已解析完成',
          stages: [
            {
              id: 'bili-s1',
              title: '第一阶段：底层原理与环境打通',
              episodeRange: 'P1 – P6',
              episodeCount: 6,
              rawMinutes: 200,
              calibratedMinutes: Math.round(200 * ratio),
              tasks: [
                { id: 'bt1', title: '梳理核心并发模型与事件循环机制', estimatedMinutes: 45 },
                { id: 'bt2', title: '完成本地异步调试脚手架搭建', estimatedMinutes: 35 },
              ],
            },
            {
              id: 'bili-s2',
              title: '第二阶段：核心项目模块实战',
              episodeRange: 'P7 – P13',
              episodeCount: 7,
              rawMinutes: 240,
              calibratedMinutes: Math.round(240 * ratio),
              tasks: [
                { id: 'bt3', title: '实现高并发连接池与限流熔断组件', estimatedMinutes: 60 },
                { id: 'bt4', title: '完成超时取消与优雅停机处理', estimatedMinutes: 45 },
              ],
            },
            {
              id: 'bili-s3',
              title: '第三阶段：压测调优与复盘沉淀',
              episodeRange: 'P14 – P18',
              episodeCount: 5,
              rawMinutes: 180,
              calibratedMinutes: Math.round(180 * ratio),
              tasks: [
                { id: 'bt5', title: '输出吞吐基准报告与瓶颈定位笔记', estimatedMinutes: 50 },
              ],
            },
          ],
        },
        createGoal ? 201 : 200,
      );
    }

    // Domain B: URL / Article Clipper
    if (pathname.endsWith('/api/v1/importers/url-clip') && method === 'POST') {
      const mode = parsedBody.mode === 'flashcards' ? 'flashcards' : 'goal_draft';
      const url = typeof parsedBody.url === 'string' && parsedBody.url.trim() ? parsedBody.url.trim() : null;
      return makeJsonResponse({
        title: url ? '深度工程实践指南 · 关键行动提炼' : '正文笔记结构化提炼结果',
        sourceUrl: url,
        source: url ? 'web_live' : 'raw_text',
        mode,
        summary: '系统拆解了任务启动阻力、认知负荷控制与可验证小步推进的核心方法，适合直接转化为本周行动步骤或间隔复习卡片。',
        actionSteps: [
          { id: 'cs1', title: '明确唯一验收标准，把大任务缩减为 15 分钟首个切片', estimatedMinutes: 15, stageLabel: '起步准备' },
          { id: 'cs2', title: '搭建最小可运行原型并记录真实耗时基线', estimatedMinutes: 40, stageLabel: '核心推进' },
          { id: 'cs3', title: '补充边界验证并在收尾时写下 1 句复盘衔接点', estimatedMinutes: 20, stageLabel: '复盘收口' },
        ],
        flashcards: [
          {
            id: 'fc1',
            front: '为什么 5 分钟零阻力起步能显著降低拖延？',
            back: '将大脑的启动门槛从「完成整件事」降为「只做 5 分钟」，跨越初始摩擦后自然进入心流状态。',
          },
          {
            id: 'fc2',
            front: '乐观纠偏系数（如 1.24×）在排期中起什么作用？',
            back: '根据历史计划与真实耗时比值自动预留缓冲，防止连续高估自己导致排期连锁崩塌。',
          },
          {
            id: 'fc3',
            front: '外部代码提交为什么先进入待确认暂存箱？',
            back: '确保所有计入成长账本的时长都经过本人核对，避免无意义提交污染个人真实节奏画像。',
          },
        ],
        savedCount: mode === 'flashcards' ? 3 : 1,
        goalId: (parsedBody.goalId as string | null) ?? 'goal_async_py',
        message: mode === 'flashcards' ? '已提炼 3 张 SM-2 记忆卡并支持一键存入复习队列' : '已拆解为 3 项可执行行动步骤',
      });
    }

    // Domain B: China 5-channel push test
    if (pathname.endsWith('/api/v1/channels/push/test') && method === 'POST') {
      const channel = String(parsedBody.channel ?? 'bark');
      const latencies: Record<string, number> = {
        bark: 118,
        wecom: 146,
        serverchan: 164,
        feishu: 132,
        dingtalk: 151,
      };
      return makeJsonResponse({
        ok: true,
        channel,
        latencyMs: latencies[channel] ?? 138,
        httpStatus: 200,
        message: '推送回执已送达，手机端可即时查看提醒内容。',
        sentAt: new Date().toISOString(),
      });
    }

    // Domain B: LeetCode CN pull
    if (pathname.endsWith('/api/v1/connectors/leetcode-cn/pull') && method === 'POST') {
      const username = String(parsedBody.username ?? 'goalroute_dev').trim() || 'goalroute_dev';
      return makeJsonResponse({
        platform: 'leetcode-cn',
        source: 'leetcode_cn_live',
        username,
        pulledCount: 2,
        difficultyStats: { easy: 64, medium: 98, hard: 24, total: 186 },
        pulledAt: new Date().toISOString(),
        message: '已拉取力扣中国近期通过记录并安全存入待确认暂存箱',
        records: [
          {
            recordId: 'lc_rec_1',
            source: 'leetcode',
            title: '146. LRU 缓存机制（中等）',
            summary: '双向链表 + 哈希表 O(1) 实现一次通过，已入待确认暂存箱',
            observedMinutes: 35,
            status: 'PENDING',
            difficulty: 'medium',
            createdAt: dayjs().subtract(2, 'hour').toISOString(),
          },
          {
            recordId: 'lc_rec_2',
            source: 'leetcode',
            title: '23. 合并 K 个升序链表（困难）',
            summary: '最小堆分治解法通过全部用例，待人工确认计入学习时长',
            observedMinutes: 50,
            status: 'PENDING',
            difficulty: 'hard',
            createdAt: dayjs().subtract(1, 'day').toISOString(),
          },
        ],
      });
    }

    // Domain B: Gitee pull
    if (pathname.endsWith('/api/v1/connectors/gitee/pull') && method === 'POST') {
      const username = String(parsedBody.username ?? 'goalroute_cn').trim() || 'goalroute_cn';
      return makeJsonResponse({
        platform: 'gitee',
        source: 'gitee_live',
        username,
        pulledCount: 2,
        pulledAt: new Date().toISOString(),
        message: '已直连 Gitee 码云公开仓库事件并写入待确认暂存箱',
        records: [
          {
            recordId: 'gt_rec_1',
            source: 'gitee',
            repo: `${username}/goalroute-notes`,
            title: `Push · ${username}/goalroute-notes (master)`,
            summary: '更新《分布式缓存与一致哈希》复习提纲与实验脚本',
            observedMinutes: 40,
            status: 'PENDING',
            createdAt: dayjs().subtract(3, 'hour').toISOString(),
          },
          {
            recordId: 'gt_rec_2',
            source: 'gitee',
            repo: `${username}/thesis-code`,
            title: `Push · ${username}/thesis-code (dev)`,
            summary: '补充第 4 章对比实验自动绘图脚本',
            observedMinutes: 30,
            status: 'PENDING',
            createdAt: dayjs().subtract(18, 'hour').toISOString(),
          },
        ],
      });
    }

    // Domain B: China MCP presets + LLM providers
    if (pathname.endsWith('/api/v1/integrations/china-presets') && method === 'GET') {
      return makeJsonResponse({
        mcpPresets: [
          {
            id: 'ms-fetch',
            name: '魔搭网页深读抓取（Fetch MCP）',
            description: '一键抓取技术专栏、课程大纲与学术网页正文，自动转为干净 Markdown。',
            endpointUrl: 'https://mcp.api-inference.modelscope.net/fetch/sse',
            protocol: 'Streamable HTTP / SSE',
            category: '内容投喂',
            setupHint: '导入后无需本机部署，直接用于资料整理与剪藏',
            tags: ['网页正文', '魔搭托管'],
            featured: true,
          },
          {
            id: 'ms-amap',
            name: '高德地图行程与通勤（AMap MCP）',
            description: '结合真实通勤耗时与天气预警，帮助智能排期自动避开出行高峰。',
            endpointUrl: 'https://mcp.api-inference.modelscope.net/amap-maps/sse',
            protocol: 'Streamable HTTP / SSE',
            category: '日程协同',
            setupHint: '支持地理路径耗时估算，让线下日程排期更稳',
            tags: ['出行排期', '中文原生'],
            featured: true,
          },
          {
            id: 'ms-arxiv',
            name: '学术论文检索与精读（Paper MCP）',
            description: '按关键词检索论文摘要与实验结论，快速生成毕业设计文献综述提纲。',
            endpointUrl: 'https://mcp.api-inference.modelscope.net/arxiv-search/sse',
            protocol: 'Streamable HTTP',
            category: '学术研究',
            setupHint: '适合开题调研、对比实验与论文写作',
            tags: ['文献精读', '科研'],
          },
          {
            id: 'ms-gitee',
            name: 'Gitee 码云仓库动态（Gitee MCP）',
            description: '国内网络零延迟读取公开仓库提交、议题与里程碑，直接衔接进度核对。',
            endpointUrl: 'https://mcp.api-inference.modelscope.net/gitee-open/sse',
            protocol: 'Streamable HTTP',
            category: '开发协作',
            setupHint: '国内直连稳定低延迟，适合个人与团队研发',
            tags: ['代码仓', '零墙直连'],
          },
        ],
        llmProviders: [
          {
            id: 'deepseek',
            name: 'DeepSeek 深度求索',
            baseUrl: 'https://api.deepseek.com/v1',
            recommendedModels: ['deepseek-chat', 'deepseek-reasoner'],
            note: '高性价比中文推理与代码规划主力',
          },
          {
            id: 'qwen',
            name: '通义千问 Qwen（阿里云百炼）',
            baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
            recommendedModels: ['qwen-max', 'qwen-plus'],
            note: '长文档理解与中文表达细腻稳定',
          },
          {
            id: 'kimi',
            name: 'Moonshot Kimi',
            baseUrl: 'https://api.moonshot.cn/v1',
            recommendedModels: ['moonshot-v1-128k'],
            note: '超长讲义与论文全文精读友好',
          },
          {
            id: 'ollama',
            name: '本机 Ollama 私有模型',
            baseUrl: 'http://127.0.0.1:11434/v1',
            recommendedModels: ['qwen2.5:14b', 'deepseek-r1:14b'],
            note: '数据完全留在本机，零外部上传',
          },
        ],
      });
    }

    // Domain B: Import MCP server
    if (pathname.endsWith('/api/v1/integrations/mcp/servers') && method === 'POST') {
      const id = `mcp_${Date.now().toString(36)}`;
      previewState.importedMcpIds.push(id);
      return makeJsonResponse(
        {
          serverId: id,
          name: String(parsedBody.name ?? '自定义 MCP 服务'),
          endpointUrl: String(parsedBody.endpointUrl ?? ''),
          lastStatus: 'READY',
          enabled: true,
        },
        201,
      );
    }

    // Domain C: China holidays
    if (pathname.endsWith('/api/v1/calendar/china-holidays') && method === 'GET') {
      return makeJsonResponse({
        year: 2027,
        source: 'builtin_cn_2026_2027',
        days: [
          { date: '2027-01-01', name: '元旦', isOffDay: true },
          { date: '2027-02-06', name: '春节', isOffDay: true },
          { date: '2027-02-14', name: '春节调休补班', isOffDay: false },
        ],
        upcoming: [
          {
            name: '春节假期',
            startDate: '2027-02-06',
            endDate: '2027-02-12',
            daysUntil: 35,
            durationDays: 7,
            adjustedWorkdays: ['2027-02-14', '2027-02-20'],
            advice: '节后 2 月 14 日周日调休上班，建议把高难度冲刺任务错开连续工作日，提前预留复盘缓冲。',
          },
          {
            name: '清明节',
            startDate: '2027-04-04',
            endDate: '2027-04-06',
            daysUntil: 92,
            durationDays: 3,
            adjustedWorkdays: [],
            advice: '清明无调休补班，适合安排连续 3 天的毕业设计整块收尾冲刺。',
          },
        ],
      });
    }

    // Domain C: Document import -> PageIndex outline + stages + flashcards
    if (pathname.endsWith('/api/v1/vault/import-document') && method === 'POST') {
      const filename = String(parsedBody.filename ?? '毕业设计开题报告.docx');
      const createGoal = Boolean(parsedBody.createGoal ?? false);
      const saveGoalId = typeof parsedBody.saveFlashcardsGoalId === 'string'
        ? parsedBody.saveFlashcardsGoalId
        : null;
      const baseTitle = filename.replace(/\.(docx|md|txt)$/i, '');

      return makeJsonResponse(
        {
          title: baseTitle || '个人项目实施方案',
          filename,
          markdown: `# ${baseTitle}\n\n## 1. 研究背景与核心问题\n梳理现有任务排期估算偏差与中断恢复难题。\n\n## 2. 系统架构与核心模块\n包含异步调度引擎、认知孪生画像与本地知识库导出。\n\n## 3. 实验评测与论文撰写\n完成对比实验、消融分析与最终答辩材料定稿。`,
          wordCount: 3420,
          totalEstimatedMinutes: 540,
          weeklyAvailableMinutes: Number(parsedBody.weeklyAvailableMinutes ?? 360),
          createdGoalId: createGoal ? `goal_doc_${Date.now().toString(36)}` : null,
          savedFlashcardsCount: saveGoalId ? 4 : 0,
          message: createGoal
            ? '已根据文档目录树创建正式目标与分阶段任务'
            : saveGoalId
              ? '已将 4 张核心记忆卡写入 SM-2 复习队列'
              : '文档层级目录与工时草案解析完成',
          outline: [
            {
              id: 'node-1',
              level: 1,
              title: '一、研究背景与问题定义',
              summary: '界定长周期目标推进中的拖延摩擦与工时乐观偏差问题，明确评测基线。',
              sectionPath: '第 1 章',
              estimatedMinutes: 120,
              children: [
                {
                  id: 'node-1-1',
                  level: 2,
                  title: '1.1 现状痛点与用户调研摘要',
                  summary: '总结 3 类高频中途放弃场景及可量化指标。',
                  estimatedMinutes: 50,
                  children: [],
                },
                {
                  id: 'node-1-2',
                  level: 2,
                  title: '1.2 核心研究目标与边界约束',
                  summary: '确定单事务确认机制与零幻觉引用要求。',
                  estimatedMinutes: 70,
                  children: [],
                },
              ],
            },
            {
              id: 'node-2',
              level: 1,
              title: '二、系统核心架构与模块实现',
              summary: '覆盖排期求解、心流专注舱、中国生态连接器与本地优先知识库。',
              sectionPath: '第 2 章',
              estimatedMinutes: 240,
              children: [
                {
                  id: 'node-2-1',
                  level: 2,
                  title: '2.1 认知孪生纠偏与排期引擎',
                  summary: '基于真实执行日志动态校准乐观系数与黄金窗口。',
                  estimatedMinutes: 120,
                  children: [],
                },
                {
                  id: 'node-2-2',
                  level: 2,
                  title: '2.2 本地知识库与开放协议接口',
                  summary: '支持 Obsidian / 思源笔记导出及 MCP 外部能力接入。',
                  estimatedMinutes: 120,
                  children: [],
                },
              ],
            },
            {
              id: 'node-3',
              level: 1,
              title: '三、对比实验与答辩定稿',
              summary: '整理多组对比指标、消融图表与论文终稿校对。',
              sectionPath: '第 3 章',
              estimatedMinutes: 180,
              children: [],
            },
          ],
          stages: [
            {
              id: 'doc-stage-1',
              title: '阶段一：文献梳理与问题边界定稿',
              estimatedMinutes: 120,
              summary: '夯实理论基线与核心研究问题表述',
              tasks: [
                { id: 'dt1', title: '整理核心痛点与评测指标对照表', estimatedMinutes: 50 },
                { id: 'dt2', title: '完成第 1 章问题定义初稿', estimatedMinutes: 70 },
              ],
            },
            {
              id: 'doc-stage-2',
              title: '阶段二：核心模块实现与联调验证',
              estimatedMinutes: 240,
              summary: '打通核心功能主干并补齐自动化回归测试',
              tasks: [
                { id: 'dt3', title: '实现认知纠偏参数统计与单元测试', estimatedMinutes: 120 },
                { id: 'dt4', title: '验证 Obsidian / Mermaid 知识库打包导出', estimatedMinutes: 120 },
              ],
            },
            {
              id: 'doc-stage-3',
              title: '阶段三：对比实验分析与答辩收尾',
              estimatedMinutes: 180,
              summary: '汇总实验数据图表并完成终稿审校',
              tasks: [
                { id: 'dt5', title: '绘制消融实验对比图并撰写结论段', estimatedMinutes: 100 },
                { id: 'dt6', title: '演练答辩讲稿与核心问答准备', estimatedMinutes: 80 },
              ],
            },
          ],
          flashcards: [
            {
              id: 'dfc-1',
              front: 'PageIndex 层级目录树相比整篇切片检索有什么优势？',
              back: '保留原文档的章节语义树结构，按标题层级精准定位上下文，大幅减少关键信息割裂。',
              sourceSection: '第 2 章',
            },
            {
              id: 'dfc-2',
              front: '为什么本地知识库导出要采用纯 Markdown + 双链格式？',
              back: '确保个人成长资产不绑定任何单一云平台，可随时在 Obsidian 与思源笔记中长期离线维护。',
              sourceSection: '第 2 章',
            },
            {
              id: 'dfc-3',
              front: '论文实验章节中「消融分析」的核心作用是什么？',
              back: '通过逐一移除关键模块观察指标变化，量化证明每项核心设计对最终效果的真实贡献。',
              sourceSection: '第 3 章',
            },
            {
              id: 'dfc-4',
              front: '制定长周期排期时如何防止乐观偏差导致延期？',
              back: '依据历史实际耗时与计划耗时的比值进行系数纠偏，并为高摩擦任务提前预留缓冲窗口。',
              sourceSection: '第 1 章',
            },
          ],
        },
        createGoal ? 201 : 200,
      );
    }

    // Domain C: Obsidian / SiYuan export (markdown or zip)
    if (pathname.endsWith('/api/v1/vault/export/obsidian') && method === 'GET') {
      const format = parsedUrl.searchParams.get('format') ?? 'markdown';
      if (format === 'zip') {
        return new Response(buildMinimalZipBlob(), {
          status: 200,
          headers: {
            'Content-Type': 'application/zip',
            'Content-Disposition': 'attachment; filename="goalroute-obsidian-vault.zip"',
          },
        });
      }

      const mermaidGantt = [
        'gantt',
        '    title GoalRoute 个人目标推进路线图',
        '    dateFormat YYYY-MM-DD',
        '    section Python 异步工程实战',
        '    核心模块开发       :done, p1, 2026-12-26, 4d',
        '    测试与排错验收     :active, p2, 2026-12-30, 4d',
        '    section 毕业设计第 4 章',
        '    消融分析与写作     :active, t1, 2027-01-01, 5d',
        '    图表定稿与复核     :t2, 2027-01-06, 3d',
      ].join('\n');

      const markdown = [
        '---',
        'title: GoalRoute 个人成长知识库总览',
        `updated: ${dayjs().format('YYYY-MM-DD')}`,
        'tags: [GoalRoute, 个人知识库, 执行复盘]',
        '---',
        '',
        '# GoalRoute 个人成长总览',
        '',
        '## 活跃目标双链索引',
        '- [[Python 异步工程实战]]（已完成 4/6 项 · 阶段验收中）',
        '- [[毕业设计第 4 章实验与写作]]（已完成 3/5 项 · 消融图表整理）',
        '- [[系统设计与高频算法复习]]（已完成 2/4 项 · 缓存专题）',
        '',
        '## 路线进度甘特图',
        '```mermaid',
        mermaidGantt,
        '```',
        '',
        '## 个人方法卡摘录',
        '- 上午 09:00–11:30 优先安排高深度编码与论文核心段落写作。',
        '- 遇到阻力时先用 5 分钟零阻力起步，完成后再决定是否延续 25 分钟番茄。',
      ].join('\n');

      return makeJsonResponse({
        filename: 'goalroute-knowledge-vault.md',
        markdown,
        mermaidGantt,
        goalCount: 3,
        taskCount: 15,
        skillCount: 4,
        generatedAt: new Date().toISOString(),
      });
    }

    // Domain C: Flomo push
    if (pathname.endsWith('/api/v1/vault/flomo/push') && method === 'POST') {
      return makeJsonResponse({
        ok: true,
        latencyMs: 129,
        httpStatus: 200,
        message: '今日复盘卡片已推送到你的浮墨 Flomo 收件箱。',
        pushedAt: new Date().toISOString(),
      });
    }

    // Domain C: Automation blueprints
    if (pathname.endsWith('/api/v1/vault/automation-blueprints') && method === 'GET') {
      const origin = window.location.origin;
      return makeJsonResponse({
        origin,
        openclawSkillMd: [
          '# GoalRoute 个人执行助手技能',
          '',
          `服务地址：${origin}`,
          '认证方式：在请求头携带个人访问令牌 `Authorization: Bearer <你的令牌>`',
          '',
          '## 常用能力',
          `- 快速捕获待办：POST ${origin}/api/v1/integrations/mobile/quick-capture`,
          `- 拉取个人周报：GET ${origin}/api/v1/export/weekly-brief`,
          `- 导出知识库：GET ${origin}/api/v1/vault/export/obsidian?format=markdown`,
        ].join('\n'),
        cherryStudioMcpJson: JSON.stringify(
          {
            mcpServers: {
              goalroute: {
                type: 'streamableHttp',
                url: `${origin}/mcp`,
                headers: {
                  Authorization: 'Bearer <替换为你的个人访问令牌>',
                },
              },
            },
          },
          null,
          2,
        ),
        n8nWebhookJson: JSON.stringify(
          {
            name: 'GoalRoute 每日专注复盘自动归档',
            nodes: [
              {
                name: '每日 21:30 定时触发',
                type: 'n8n-nodes-base.cron',
                parameters: { triggerTimes: [{ hour: 21, minute: 30 }] },
              },
              {
                name: '拉取 GoalRoute 执行周报',
                type: 'n8n-nodes-base.httpRequest',
                parameters: {
                  url: `${origin}/api/v1/export/weekly-brief`,
                  method: 'GET',
                },
              },
            ],
          },
          null,
          2,
        ),
        iosShortcutGuide: [
          '1. 打开 iPhone「快捷指令」App，新建一条名为「记一条到 GoalRoute」的指令。',
          '2. 添加动作「要求输入」（文本），提示语设为「此刻想记住什么灵感或待办？」。',
          `3. 添加动作「获取 URL 内容」，地址填写：${origin}/api/v1/integrations/mobile/quick-capture`,
          '4. 方法选择 POST，请求头新增 Authorization = Bearer <你的个人令牌>，请求体 JSON 填入 text 与 source=ios_shortcut。',
          '5. 将指令添加到主屏幕或锁屏组件，随时一句话记录进待确认收件箱。',
        ].join('\n'),
      });
    }

    return nativeFetch(input, init);
  };
}

installPreviewFetchSimulator();

function resolveInitialTheme(): FocusThemeMode {
  if (typeof window === 'undefined') return 'dark';
  const param = new URLSearchParams(window.location.search).get('theme');
  return param === 'light' ? 'light' : 'dark';
}

function resolveInitialDomain(): PreviewDomain {
  if (typeof window === 'undefined') return 'focus';
  const param = new URLSearchParams(window.location.search).get('domain');
  if (param === 'china' || param === 'vault') return param;
  return 'focus';
}

function UnifiedWindow10PreviewHost() {
  const [theme, setTheme] = useState<FocusThemeMode>(resolveInitialTheme);
  const [domain, setDomain] = useState<PreviewDomain>(resolveInitialDomain);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.classList.toggle('dark', theme === 'dark');
    root.classList.toggle('light', theme === 'light');
    document.body.style.backgroundColor = theme === 'dark' ? '#0B0D12' : '#FAF8F5';
    document.body.style.color = theme === 'dark' ? '#F4F6FA' : '#181716';
  }, [theme]);

  return (
    <div
      className={`fs-root min-h-screen w-full transition-colors duration-200 ${theme}`}
      data-theme={theme}
      style={{
        backgroundColor: 'var(--bg-canvas)',
        color: 'var(--gr-ink-1)',
      }}
    >
      <div className="mx-auto max-w-[1280px] space-y-6 px-5 py-6 sm:px-8">
        {/* 统一三域切换顶栏（100% 绑定 tokens.css，零 --fs-*，零 <=12px 中文） */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--gr-border)] pb-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2.5 text-[14.5px]">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--gr-accent)]"
                aria-hidden="true"
              />
              <span className="font-semibold text-[var(--gr-ink-1)]">
                GoalRoute 4.0
              </span>
              <span className="text-[var(--gr-ink-3)]">·</span>
              <span className="text-[13.5px] text-[var(--gr-ink-2)]">
                {theme === 'dark' ? '午夜工作室暗夜主题' : '暖瓷浅色主题'}
              </span>
            </div>

            {/* 三域清爽顶栏切换 */}
            <nav
              role="tablist"
              aria-label="功能域切换"
              className="inline-flex h-10 items-center gap-1 rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-1"
            >
              {DOMAIN_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = domain === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setDomain(tab.id)}
                    className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] px-3 text-[13.5px] font-medium transition-colors ${
                      active
                        ? 'border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] text-[var(--gr-ink-1)]'
                        : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden={true} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* 暗夜 / 暖瓷浅色 双模切换 */}
          <div
            className="inline-flex h-10 items-center gap-1 rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-1"
            role="group"
            aria-label="外观主题切换"
          >
            <button
              type="button"
              onClick={() => setTheme('dark')}
              aria-pressed={theme === 'dark'}
              className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] px-3 text-[13.5px] font-medium transition-colors ${
                theme === 'dark'
                  ? 'border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] text-[var(--gr-ink-1)]'
                  : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]'
              }`}
            >
              <Moon className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span>暗夜</span>
            </button>
            <button
              type="button"
              onClick={() => setTheme('light')}
              aria-pressed={theme === 'light'}
              className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] px-3 text-[13.5px] font-medium transition-colors ${
                theme === 'light'
                  ? 'border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] text-[var(--gr-ink-1)]'
                  : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]'
              }`}
            >
              <Sun className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span>暖瓷浅色</span>
            </button>
          </div>
        </header>

        <main className="min-w-0">
          {domain === 'focus' ? <FocusStationPanel theme={theme} /> : null}
          {domain === 'china' ? (
            <ChinaConnectorsHub goalId="goal_async_py" theme={theme} />
          ) : null}
          {domain === 'vault' ? (
            <DocVaultStudio goalId="goal_async_py" theme={theme} />
          ) : null}
        </main>
      </div>
    </div>
  );
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <UnifiedWindow10PreviewHost />
    </StrictMode>,
  );
}
