import dayjs from 'dayjs';
import type { EChartsOption } from 'echarts';
import type {
  FocusHeatmapDay,
  FocusSessionRecord,
  FocusThemeMode,
  SankeyLinkItem,
  SankeyNodeItem,
  WeeklyBriefData,
} from './types';

export const HEATMAP_WEEKS = 12;

export interface FocusChartPalette {
  surfaceBg: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  tooltipBg: string;
  tooltipBorder: string;
  tooltipText: string;
  tooltipSubtext: string;
  nodeBorder: string;
  sankeyGoalColors: readonly string[];
  sankeyStageColors: readonly string[];
  sankeyOutcomeDone: string;
  sankeyOutcomePending: string;
  sankeyOutcomeDefault: string;
  linkOpacity: number;
  linkEmphasisOpacity: number;
  /** 5 档热力色阶：0 为无记录，1-4 为由浅入深的专注强度 */
  heatmapColors: readonly [string, string, string, string, string];
}

export function getFocusChartPalette(theme: FocusThemeMode): FocusChartPalette {
  if (theme === 'light') {
    return {
      surfaceBg: '#FFFFFF',
      textPrimary: '#171717',
      textSecondary: '#57595F',
      textMuted: '#787B82',
      tooltipBg: 'rgba(255, 255, 255, 0.97)',
      tooltipBorder: 'rgba(23, 23, 23, 0.10)',
      tooltipText: '#171717',
      tooltipSubtext: '#57595F',
      nodeBorder: 'rgba(23, 23, 23, 0.08)',
      sankeyGoalColors: ['#5B697A', '#73688E', '#547D6C', '#9E7850', '#585A63'],
      sankeyStageColors: ['#667586', '#5F8475', '#A68057', '#7C7296', '#64666F'],
      sankeyOutcomeDone: '#467B63',
      sankeyOutcomePending: '#A97E49',
      sankeyOutcomeDefault: '#5B6977',
      linkOpacity: 0.22,
      linkEmphasisOpacity: 0.46,
      heatmapColors: ['#EFEFEF', '#D4E6DC', '#9EC7B3', '#619D81', '#347258'],
    };
  }

  return {
    surfaceBg: '#17181B',
    textPrimary: '#F0F0F2',
    textSecondary: '#A2A5AF',
    textMuted: '#767A84',
    tooltipBg: 'rgba(22, 23, 27, 0.96)',
    tooltipBorder: 'rgba(255, 255, 255, 0.12)',
    tooltipText: '#F3F3F4',
    tooltipSubtext: '#A2A5AF',
    nodeBorder: 'rgba(255, 255, 255, 0.10)',
    sankeyGoalColors: ['#7E8B9B', '#9589B3', '#6F9A87', '#C49A6C', '#64646E'],
    sankeyStageColors: ['#6D7B8B', '#668E7C', '#B48C61', '#877CA4', '#64646E'],
    sankeyOutcomeDone: '#6F9A87',
    sankeyOutcomePending: '#C49A6C',
    sankeyOutcomeDefault: '#7E8B9B',
    linkOpacity: 0.26,
    linkEmphasisOpacity: 0.54,
    heatmapColors: ['#22242A', '#223931', '#2E5849', '#417F69', '#64A88E'],
  };
}

export function formatFocusDuration(minutes: number): string {
  const safeMinutes = Math.max(0, Math.round(minutes));
  if (safeMinutes < 60) {
    return `${safeMinutes} 分钟`;
  }
  const hours = Math.floor(safeMinutes / 60);
  const remainder = safeMinutes % 60;
  return remainder === 0 ? `${hours} 小时` : `${hours} 小时 ${remainder} 分钟`;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function resolveNodeDepth(node: SankeyNodeItem): number | undefined {
  if (typeof node.depth === 'number' && Number.isFinite(node.depth)) {
    return Math.max(0, Math.round(node.depth));
  }
  if (node.category === 'goal') return 0;
  if (node.category === 'stage') return 1;
  if (node.category === 'outcome') return 2;
  return undefined;
}

function resolveDepthLabel(depth: number | undefined): string {
  if (depth === 0) return '目标';
  if (depth === 1) return '阶段';
  if (depth === 2) return '产出';
  return '节点';
}

function pickSankeyNodeColor(
  node: SankeyNodeItem,
  depth: number | undefined,
  indexWithinLayer: number,
  palette: FocusChartPalette,
): string {
  if (depth === 2 || node.category === 'outcome') {
    if (/待继续|待推进|待处理|待补|待定|阻塞|延期|未完|跟进|缓冲/u.test(node.name)) {
      return palette.sankeyOutcomePending;
    }
    if (/产出|完成|交付|沉淀|落地|达成|通过|收官/u.test(node.name)) {
      return palette.sankeyOutcomeDone;
    }
    return palette.sankeyOutcomeDefault;
  }

  if (depth === 1 || node.category === 'stage') {
    return palette.sankeyStageColors[indexWithinLayer % palette.sankeyStageColors.length];
  }

  return palette.sankeyGoalColors[indexWithinLayer % palette.sankeyGoalColors.length];
}

function hasPath(adjacency: Map<string, Set<string>>, start: string, target: string): boolean {
  if (start === target) return true;
  const visited = new Set<string>();
  const stack = [start];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || visited.has(current)) continue;
    visited.add(current);
    const nextNodes = adjacency.get(current);
    if (!nextNodes) continue;
    if (nextNodes.has(target)) return true;
    for (const next of nextNodes) {
      if (!visited.has(next)) {
        stack.push(next);
      }
    }
  }
  return false;
}

interface SanitizedSankeyGraph {
  nodes: SankeyNodeItem[];
  links: SankeyLinkItem[];
}

export function sanitizeSankeyGraph(sankey: WeeklyBriefData['sankey']): SanitizedSankeyGraph {
  const nodeMap = new Map<string, SankeyNodeItem>();

  for (const rawNode of sankey.nodes) {
    const name = rawNode.name.trim();
    if (!name) continue;
    const existing = nodeMap.get(name);
    if (!existing) {
      nodeMap.set(name, { ...rawNode, name });
    } else {
      nodeMap.set(name, {
        name,
        depth: existing.depth ?? rawNode.depth,
        category: existing.category ?? rawNode.category,
      });
    }
  }

  // Merge duplicate edges and guard against self-loops or DAG cycles
  const mergedLinks = new Map<string, SankeyLinkItem>();
  for (const rawLink of sankey.links) {
    const source = rawLink.source.trim();
    const target = rawLink.target.trim();
    const value = Number(rawLink.value);
    if (!source || !target || source === target || !Number.isFinite(value) || value <= 0) {
      continue;
    }
    if (!nodeMap.has(source)) {
      nodeMap.set(source, { name: source });
    }
    if (!nodeMap.has(target)) {
      nodeMap.set(target, { name: target });
    }
    const key = `${source}\u0000${target}`;
    const existing = mergedLinks.get(key);
    if (existing) {
      existing.value = Math.round(existing.value + value);
    } else {
      mergedLinks.set(key, { source, target, value: Math.round(value) });
    }
  }

  const adjacency = new Map<string, Set<string>>();
  const safeLinks: SankeyLinkItem[] = [];

  for (const link of mergedLinks.values()) {
    // Reject edge if adding source -> target creates a cycle
    if (hasPath(adjacency, link.target, link.source)) {
      continue;
    }
    safeLinks.push(link);
    let neighbors = adjacency.get(link.source);
    if (!neighbors) {
      neighbors = new Set<string>();
      adjacency.set(link.source, neighbors);
    }
    neighbors.add(link.target);
  }

  return {
    nodes: [...nodeMap.values()],
    links: safeLinks,
  };
}

export function buildFocusSankeyOption(
  sankey: WeeklyBriefData['sankey'],
  theme: FocusThemeMode,
): EChartsOption {
  const palette = getFocusChartPalette(theme);
  const { nodes, links } = sanitizeSankeyGraph(sankey);

  const layerCounters = new Map<number, number>();
  const depthLookup = new Map<string, number | undefined>();

  const styledNodes = nodes.map((node) => {
    const depth = resolveNodeDepth(node);
    const layerKey = depth ?? 0;
    const layerIdx = layerCounters.get(layerKey) ?? 0;
    layerCounters.set(layerKey, layerIdx + 1);
    depthLookup.set(node.name, depth);

    const fillColor = pickSankeyNodeColor(node, depth, layerIdx, palette);
    return {
      name: node.name,
      ...(depth !== undefined ? { depth } : {}),
      itemStyle: {
        color: fillColor,
        borderColor: palette.nodeBorder,
        borderWidth: 1,
        borderRadius: 3,
      },
    };
  });

  return {
    animationDuration: 420,
    animationEasing: 'cubicOut',
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'item',
      triggerOn: 'mousemove',
      confine: true,
      backgroundColor: palette.tooltipBg,
      borderColor: palette.tooltipBorder,
      borderWidth: 1,
      padding: [10, 12],
      textStyle: {
        color: palette.tooltipText,
        fontSize: 12,
        lineHeight: 18,
      },
      extraCssText: 'border-radius: 10px; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.16);',
      formatter: (params: unknown) => {
        const item = params as {
          dataType?: 'edge' | 'node';
          name?: string;
          value?: number;
          data?: { source?: string; target?: string; value?: number; name?: string };
        };

        if (item.dataType === 'edge' && item.data?.source && item.data?.target) {
          const minutes = Math.round(item.data.value ?? item.value ?? 0);
          const source = escapeHtml(item.data.source);
          const target = escapeHtml(item.data.target);
          const durationHint = minutes >= 60 ? `（${formatFocusDuration(minutes)}）` : '';
          return [
            `<div style="font-weight:500;color:${palette.tooltipText};">从 ${source} 流向 ${target} · 投入 ${minutes} 分钟</div>`,
            durationHint
              ? `<div style="margin-top:2px;font-size:11px;color:${palette.tooltipSubtext};">折合 ${durationHint.slice(1, -1)}</div>`
              : '',
          ].join('');
        }

        const nodeName = item.data?.name ?? item.name ?? '';
        const minutes = Math.round(item.value ?? 0);
        const depthTag = resolveDepthLabel(depthLookup.get(nodeName));
        return [
          `<div style="font-weight:500;color:${palette.tooltipText};">${escapeHtml(nodeName)}</div>`,
          `<div style="margin-top:2px;font-size:11px;color:${palette.tooltipSubtext};">${depthTag} · 累计投入 ${minutes} 分钟（${formatFocusDuration(minutes)}）</div>`,
        ].join('');
      },
    },
    series: [
      {
        type: 'sankey',
        left: 8,
        right: 108,
        top: 12,
        bottom: 12,
        nodeWidth: 11,
        nodeGap: 14,
        nodeAlign: 'justify',
        layoutIterations: 32,
        draggable: false,
        data: styledNodes,
        links,
        levels: [
          {
            depth: 0,
            label: {
              position: 'right',
              width: 152,
              overflow: 'truncate',
            },
          },
          {
            depth: 1,
            label: {
              position: 'right',
              width: 132,
              overflow: 'truncate',
            },
          },
          {
            depth: 2,
            label: {
              position: 'right',
              width: 96,
              overflow: 'truncate',
            },
          },
        ],
        label: {
          show: true,
          position: 'right',
          distance: 8,
          color: palette.textPrimary,
          fontSize: 12,
          fontWeight: 500,
          width: 128,
          overflow: 'truncate',
        },
        lineStyle: {
          color: 'gradient',
          curveness: 0.46,
          opacity: palette.linkOpacity,
        },
        emphasis: {
          focus: 'adjacency',
          lineStyle: {
            opacity: palette.linkEmphasisOpacity,
          },
        },
      },
    ],
  };
}

export interface FocusHeatmapStats {
  activeDays: number;
  totalMinutes: number;
  totalSessions: number;
  maxDailyMinutes: number;
  startDate: string;
  endDate: string;
}

function resolveHeatmapAnchorDate(heatmap: FocusHeatmapDay[], today?: string | Date): dayjs.Dayjs {
  if (today !== undefined) {
    const parsed = dayjs(today);
    if (parsed.isValid()) return parsed.startOf('day');
  }

  const now = dayjs().startOf('day');
  let latest: dayjs.Dayjs | null = null;
  for (const item of heatmap) {
    const d = dayjs(item.date);
    if (d.isValid() && (!latest || d.isAfter(latest))) {
      latest = d.startOf('day');
    }
  }

  if (!latest) return now;
  // Support deterministic historical fixtures while keeping live views anchored to today
  if (now.diff(latest, 'day') > 7) {
    return latest;
  }
  return latest.isAfter(now) ? latest : now;
}

function mondayOfWeek(date: dayjs.Dayjs): dayjs.Dayjs {
  const isoDayOffset = (date.day() + 6) % 7; // Mon=0 ... Sun=6
  return date.subtract(isoDayOffset, 'day').startOf('day');
}

export function resolveHeatmapLevel(minutes: number, maxDailyMinutes: number): 0 | 1 | 2 | 3 | 4 {
  if (minutes <= 0) return 0;
  const baseline = Math.max(maxDailyMinutes, 60);
  const ratio = minutes / baseline;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.78) return 3;
  return 4;
}

export function computeHeatmapStats(
  heatmap: FocusHeatmapDay[],
  today?: string | Date,
): FocusHeatmapStats {
  const endDate = resolveHeatmapAnchorDate(heatmap, today);
  const startMonday = mondayOfWeek(endDate).subtract(HEATMAP_WEEKS - 1, 'week');

  const byDate = new Map<string, { minutes: number; sessions: number }>();
  for (const entry of heatmap) {
    const parsed = dayjs(entry.date);
    if (!parsed.isValid()) continue;
    const key = parsed.format('YYYY-MM-DD');
    const prev = byDate.get(key) ?? { minutes: 0, sessions: 0 };
    byDate.set(key, {
      minutes: prev.minutes + Math.max(0, Math.round(entry.minutes)),
      sessions: prev.sessions + Math.max(0, Math.round(entry.sessions)),
    });
  }

  let activeDays = 0;
  let totalMinutes = 0;
  let totalSessions = 0;
  let maxDailyMinutes = 0;

  let cursor = startMonday;
  while (!cursor.isAfter(endDate, 'day')) {
    const key = cursor.format('YYYY-MM-DD');
    const day = byDate.get(key);
    if (day && day.minutes > 0) {
      activeDays += 1;
      totalMinutes += day.minutes;
      totalSessions += day.sessions;
      if (day.minutes > maxDailyMinutes) {
        maxDailyMinutes = day.minutes;
      }
    }
    cursor = cursor.add(1, 'day');
  }

  return {
    activeDays,
    totalMinutes,
    totalSessions,
    maxDailyMinutes,
    startDate: startMonday.format('YYYY-MM-DD'),
    endDate: endDate.format('YYYY-MM-DD'),
  };
}

const WEEKDAY_LABELS = ['一', '二', '三', '四', '五', '六', '日'] as const;

export function buildFocusHeatmapOption(
  heatmap: FocusHeatmapDay[],
  theme: FocusThemeMode,
  today?: string | Date,
  surfaceColor?: string,
): EChartsOption {
  const palette = getFocusChartPalette(theme);
  const cellGapColor = surfaceColor && surfaceColor.trim().length > 0 ? surfaceColor : palette.surfaceBg;

  const endDate = resolveHeatmapAnchorDate(heatmap, today);
  const startMonday = mondayOfWeek(endDate).subtract(HEATMAP_WEEKS - 1, 'week');

  const byDate = new Map<string, { minutes: number; sessions: number }>();
  for (const entry of heatmap) {
    const parsed = dayjs(entry.date);
    if (!parsed.isValid()) continue;
    const key = parsed.format('YYYY-MM-DD');
    const prev = byDate.get(key) ?? { minutes: 0, sessions: 0 };
    byDate.set(key, {
      minutes: prev.minutes + Math.max(0, Math.round(entry.minutes)),
      sessions: prev.sessions + Math.max(0, Math.round(entry.sessions)),
    });
  }

  let maxDailyMinutes = 0;
  for (let weekIdx = 0; weekIdx < HEATMAP_WEEKS; weekIdx += 1) {
    for (let dayIdx = 0; dayIdx < 7; dayIdx += 1) {
      const current = startMonday.add(weekIdx * 7 + dayIdx, 'day');
      if (current.isAfter(endDate, 'day')) continue;
      const day = byDate.get(current.format('YYYY-MM-DD'));
      if (day && day.minutes > maxDailyMinutes) {
        maxDailyMinutes = day.minutes;
      }
    }
  }

  // Build week column headers (show month label cleanly only where each month begins)
  const weekLabels: string[] = [];
  let prevMonth = -1;
  for (let weekIdx = 0; weekIdx < HEATMAP_WEEKS; weekIdx += 1) {
    const weekStart = startMonday.add(weekIdx * 7, 'day');
    const weekMid = weekStart.add(3, 'day');
    const displayMonth = weekMid.month();
    if (displayMonth !== prevMonth) {
      weekLabels.push(`${displayMonth + 1}月`);
      prevMonth = displayMonth;
    } else {
      weekLabels.push('');
    }
  }

  // Data tuple: [weekIdx, dayIdx, level, minutes, sessions, dateStr]
  const matrixData: Array<[number, number, number, number, number, string]> = [];
  for (let weekIdx = 0; weekIdx < HEATMAP_WEEKS; weekIdx += 1) {
    for (let dayIdx = 0; dayIdx < 7; dayIdx += 1) {
      const current = startMonday.add(weekIdx * 7 + dayIdx, 'day');
      if (current.isAfter(endDate, 'day')) continue;
      const dateStr = current.format('YYYY-MM-DD');
      const day = byDate.get(dateStr) ?? { minutes: 0, sessions: 0 };
      const level = resolveHeatmapLevel(day.minutes, maxDailyMinutes);
      matrixData.push([weekIdx, dayIdx, level, day.minutes, day.sessions, dateStr]);
    }
  }

  return {
    animationDuration: 360,
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'item',
      confine: true,
      backgroundColor: palette.tooltipBg,
      borderColor: palette.tooltipBorder,
      borderWidth: 1,
      padding: [8, 12],
      textStyle: {
        color: palette.tooltipText,
        fontSize: 12,
        lineHeight: 18,
      },
      extraCssText: 'border-radius: 10px; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.16);',
      formatter: (params: unknown) => {
        const item = params as {
          value?: [number, number, number, number, number, string];
        };
        const tuple = item.value;
        if (!tuple) return '';
        const [, dayIdx, , minutes, sessions, dateStr] = tuple;
        const weekday = WEEKDAY_LABELS[dayIdx] ?? '';
        const detail =
          minutes > 0
            ? `专注 ${minutes} 分钟 · ${sessions} 次记录`
            : '当日暂无专注记录';
        return [
          `<div style="font-weight:500;color:${palette.tooltipText};">${escapeHtml(dateStr)}（周${weekday}）</div>`,
          `<div style="margin-top:2px;font-size:11px;color:${palette.tooltipSubtext};">${detail}</div>`,
        ].join('');
      },
    },
    grid: {
      left: 26,
      right: 4,
      top: 22,
      bottom: 4,
      containLabel: false,
    },
    xAxis: {
      type: 'category',
      position: 'top',
      data: weekLabels,
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { show: false },
      axisLabel: {
        interval: 0,
        color: palette.textMuted,
        fontSize: 11,
        margin: 8,
      },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: [...WEEKDAY_LABELS],
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { show: false },
      axisLabel: {
        color: palette.textMuted,
        fontSize: 11,
        margin: 10,
        formatter: (value: string, index: number) =>
          index === 0 || index === 2 || index === 4 || index === 6 ? value : '',
      },
    },
    visualMap: {
      type: 'piecewise',
      show: false,
      dimension: 2,
      pieces: [
        { value: 0, color: palette.heatmapColors[0] },
        { value: 1, color: palette.heatmapColors[1] },
        { value: 2, color: palette.heatmapColors[2] },
        { value: 3, color: palette.heatmapColors[3] },
        { value: 4, color: palette.heatmapColors[4] },
      ],
    },
    series: [
      {
        type: 'heatmap',
        data: matrixData,
        itemStyle: {
          borderRadius: 3,
          borderColor: cellGapColor,
          borderWidth: 3,
        },
        emphasis: {
          itemStyle: {
            borderColor: palette.textSecondary,
            borderWidth: 1.5,
          },
        },
      },
    ],
  };
}

export function formatWeeklyBriefMarkdown(brief: WeeklyBriefData): string {
  const generatedLabel = dayjs(brief.generatedAt).isValid()
    ? dayjs(brief.generatedAt).format('YYYY-MM-DD HH:mm')
    : brief.generatedAt;

  const lines: string[] = [
    `# 个人执行周报 · ${brief.weekLabel}`,
    '',
    `> 生成时间：${generatedLabel}`,
    '',
    '## 本周投入概览',
    `- 累计专注时长：${brief.totalFocusMinutes} 分钟（${formatFocusDuration(brief.totalFocusMinutes)}）`,
    `- 完成专注段：${brief.completedSessions} 次`,
    `- 推进完成任务：${brief.completedTasks} 项`,
    `- 连续专注记录：${brief.streakDays} 天`,
    `- 黄金专注时段：${brief.topFocusWindow}`,
  ];

  if (brief.sankey.links.length > 0) {
    lines.push('', '## 目标投入流向');
    const goalNames = new Set(
      brief.sankey.nodes
        .filter((node) => resolveNodeDepth(node) === 0)
        .map((node) => node.name),
    );
    const goalLinks =
      goalNames.size > 0
        ? brief.sankey.links.filter((link) => goalNames.has(link.source))
        : brief.sankey.links.slice(0, 6);

    const summaryLinks = goalLinks.length > 0 ? goalLinks : brief.sankey.links.slice(0, 6);
    for (const link of summaryLinks) {
      lines.push(`- ${link.source} → ${link.target}：${Math.round(link.value)} 分钟`);
    }
  }

  lines.push('', '## 本周完成亮点');
  if (brief.highlights.length > 0) {
    for (const item of brief.highlights) {
      lines.push(`- ${item}`);
    }
  } else {
    lines.push('- 保持了稳定的专注节奏，继续按计划推进。');
  }

  lines.push('', '## 下周推进重点');
  if (brief.nextWeekFocus.length > 0) {
    for (const item of brief.nextWeekFocus) {
      lines.push(`- ${item}`);
    }
  } else {
    lines.push('- 延续当前目标主线，优先攻克高价值核心任务。');
  }

  return lines.join('\n');
}

function computeStreakEndingAt(
  heatmapMap: Map<string, FocusHeatmapDay>,
  anchorDateStr: string,
): number {
  let cursor = dayjs(anchorDateStr);
  if (!cursor.isValid()) return 0;
  let streak = 0;
  for (let i = 0; i < 366; i += 1) {
    const key = cursor.format('YYYY-MM-DD');
    const entry = heatmapMap.get(key);
    if (!entry || entry.minutes <= 0) break;
    streak += 1;
    cursor = cursor.subtract(1, 'day');
  }
  return streak;
}

function upsertSankeyNode(
  nodes: SankeyNodeItem[],
  candidate: SankeyNodeItem,
): void {
  if (!nodes.some((n) => n.name === candidate.name)) {
    nodes.push(candidate);
  }
}

function incrementSankeyLink(
  links: SankeyLinkItem[],
  source: string,
  target: string,
  minutes: number,
): void {
  if (minutes <= 0 || source === target) return;
  const existing = links.find((l) => l.source === source && l.target === target);
  if (existing) {
    existing.value += minutes;
  } else {
    links.push({ source, target, value: minutes });
  }
}

export function mergeSessionsIntoBrief(
  brief: WeeklyBriefData,
  recentSessions?: FocusSessionRecord[],
): WeeklyBriefData {
  if (!recentSessions || recentSessions.length === 0) {
    if (brief.markdown.trim().length > 0) {
      return brief;
    }
    return {
      ...brief,
      markdown: formatWeeklyBriefMarkdown(brief),
    };
  }

  // Deduplicate sessions by id
  const uniqueSessions: FocusSessionRecord[] = [];
  const seenIds = new Set<string>();
  for (const session of recentSessions) {
    if (seenIds.has(session.id)) continue;
    seenIds.add(session.id);
    uniqueSessions.push(session);
  }

  if (uniqueSessions.length === 0) {
    return brief;
  }

  let addedMinutes = 0;
  const newlyCompletedTaskIds = new Set<string>();

  const heatmapMap = new Map<string, FocusHeatmapDay>();
  for (const day of brief.heatmap) {
    const parsed = dayjs(day.date);
    const key = parsed.isValid() ? parsed.format('YYYY-MM-DD') : day.date;
    const prev = heatmapMap.get(key);
    if (prev) {
      heatmapMap.set(key, {
        date: key,
        minutes: prev.minutes + Math.max(0, Math.round(day.minutes)),
        sessions: prev.sessions + Math.max(0, Math.round(day.sessions)),
      });
    } else {
      heatmapMap.set(key, {
        date: key,
        minutes: Math.max(0, Math.round(day.minutes)),
        sessions: Math.max(0, Math.round(day.sessions)),
      });
    }
  }

  const nextNodes: SankeyNodeItem[] = brief.sankey.nodes.map((node) => ({ ...node }));
  const nextLinks: SankeyLinkItem[] = brief.sankey.links.map((link) => ({ ...link }));

  const defaultOutcomeNode =
    nextNodes.find(
      (node) =>
        (resolveNodeDepth(node) === 2 || node.category === 'outcome') &&
        /产出|完成|交付|沉淀|落地|达成/u.test(node.name),
    )?.name ?? '本周实际产出';

  const addedHighlights: string[] = [];
  let latestSessionDateStr = dayjs().format('YYYY-MM-DD');

  for (const session of uniqueSessions) {
    const minutes = Math.max(1, Math.round(session.actualMinutes));
    addedMinutes += minutes;

    if (session.totalStepCount > 0 && session.completedStepCount >= session.totalStepCount) {
      newlyCompletedTaskIds.add(session.taskId);
    }

    const sessionDay = dayjs(session.recordedAt).isValid()
      ? dayjs(session.recordedAt).format('YYYY-MM-DD')
      : dayjs().format('YYYY-MM-DD');
    if (sessionDay > latestSessionDateStr) {
      latestSessionDateStr = sessionDay;
    }

    const prevDay = heatmapMap.get(sessionDay);
    if (prevDay) {
      heatmapMap.set(sessionDay, {
        date: sessionDay,
        minutes: prevDay.minutes + minutes,
        sessions: prevDay.sessions + 1,
      });
    } else {
      heatmapMap.set(sessionDay, {
        date: sessionDay,
        minutes,
        sessions: 1,
      });
    }

    // Merge into 3-layer Sankey: goal -> stage -> outcome
    const goalName = session.goalTitle.trim() || '日常专注投入';
    upsertSankeyNode(nextNodes, { name: goalName, depth: 0, category: 'goal' });

    const existingGoalEdge = nextLinks.find((link) => link.source === goalName);
    const stageName = existingGoalEdge?.target ?? '心流深度执行';
    if (stageName !== goalName) {
      upsertSankeyNode(nextNodes, { name: stageName, depth: 1, category: 'stage' });
    }

    const outcomeName =
      defaultOutcomeNode !== stageName && defaultOutcomeNode !== goalName
        ? defaultOutcomeNode
        : '本周实际产出';
    upsertSankeyNode(nextNodes, { name: outcomeName, depth: 2, category: 'outcome' });

    incrementSankeyLink(nextLinks, goalName, stageName, minutes);
    incrementSankeyLink(nextLinks, stageName, outcomeName, minutes);

    const noteSuffix = session.note?.trim() ? ` · ${session.note.trim()}` : '';
    const moodPart = session.moodTag ? `（${session.moodTag}${noteSuffix}）` : '';
    const highlightLine = `完成「${session.taskTitle}」专注 ${minutes} 分钟${moodPart}`;
    if (!brief.highlights.includes(highlightLine) && !addedHighlights.includes(highlightLine)) {
      addedHighlights.push(highlightLine);
    }
  }

  const sortedHeatmap = [...heatmapMap.values()].sort((a, b) => a.date.localeCompare(b.date));
  const computedStreak = computeStreakEndingAt(heatmapMap, latestSessionDateStr);

  const mergedBase: WeeklyBriefData = {
    ...brief,
    generatedAt: uniqueSessions[0]?.recordedAt ?? brief.generatedAt,
    totalFocusMinutes: brief.totalFocusMinutes + addedMinutes,
    completedSessions: brief.completedSessions + uniqueSessions.length,
    completedTasks: brief.completedTasks + newlyCompletedTaskIds.size,
    streakDays: Math.max(brief.streakDays, computedStreak, 1),
    highlights: [...addedHighlights, ...brief.highlights],
    sankey: {
      nodes: nextNodes,
      links: nextLinks,
    },
    heatmap: sortedHeatmap,
    markdown: '',
  };

  return {
    ...mergedBase,
    markdown: formatWeeklyBriefMarkdown(mergedBase),
  };
}
