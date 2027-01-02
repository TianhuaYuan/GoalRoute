import dayjs from 'dayjs';
import type { EChartsOption } from 'echarts';
import type {
  FocusHeatmapDay,
  FocusSessionRecord,
  FocusThemeMode,
  GrowthPosterGoalProgress,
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
  sankeyOutcomeInProgress: string;
  sankeyOutcomePending: string;
  sankeyOutcomeBlocked: string;
  sankeyOutcomeDefault: string;
  linkOpacity: number;
  linkEmphasisOpacity: number;
  /** 5 档热力色阶：0 为无记录，1-4 为由浅入深的专注强度 */
  heatmapColors: readonly [string, string, string, string, string];
}

/**
 * 100% 严格对齐 src/shared/styles/tokens.css 的 Midnight Atelier / Editorial Warm Ivory 令牌。
 */
export function getFocusChartPalette(theme: FocusThemeMode): FocusChartPalette {
  if (theme === 'light') {
    return {
      surfaceBg: '#FFFFFF',
      textPrimary: '#181716',
      textSecondary: '#4B4843',
      textMuted: '#66625B',
      tooltipBg: 'rgba(255, 255, 255, 0.98)',
      tooltipBorder: 'rgba(24, 23, 22, 0.14)',
      tooltipText: '#181716',
      tooltipSubtext: '#4B4843',
      nodeBorder: 'rgba(24, 23, 22, 0.10)',
      // Editorial Warm Ivory --gr-chart-1..5
      sankeyGoalColors: ['#A83D1B', '#4338CA', '#046C4E', '#2563EB', '#BE123C'],
      sankeyStageColors: ['#C2532B', '#584FD6', '#0E8A65', '#3B82F6', '#D42A54'],
      sankeyOutcomeDone: '#046C4E',
      sankeyOutcomeInProgress: '#2563EB',
      sankeyOutcomePending: '#9A4306',
      sankeyOutcomeBlocked: '#BE123C',
      sankeyOutcomeDefault: '#4B4843',
      linkOpacity: 0.24,
      linkEmphasisOpacity: 0.48,
      heatmapColors: ['#F3EFE9', '#D6EDE3', '#96D1BA', '#3FA17E', '#046C4E'],
    };
  }

  return {
    surfaceBg: '#141822',
    textPrimary: '#F4F6FA',
    textSecondary: '#B8C0D0',
    textMuted: '#8E99AD',
    tooltipBg: 'rgba(20, 24, 34, 0.97)',
    tooltipBorder: 'rgba(226, 232, 240, 0.18)',
    tooltipText: '#F4F6FA',
    tooltipSubtext: '#B8C0D0',
    nodeBorder: 'rgba(226, 232, 240, 0.14)',
    // Midnight Atelier --gr-chart-1..5
    sankeyGoalColors: ['#F5A623', '#818CF8', '#34D399', '#60A5FA', '#FB7185'],
    sankeyStageColors: ['#FBBF49', '#A5B4FC', '#4ADE80', '#93C5FD', '#FDA4AF'],
    sankeyOutcomeDone: '#34D399',
    sankeyOutcomeInProgress: '#60A5FA',
    sankeyOutcomePending: '#F5A623',
    sankeyOutcomeBlocked: '#FB7185',
    sankeyOutcomeDefault: '#818CF8',
    linkOpacity: 0.28,
    linkEmphasisOpacity: 0.56,
    heatmapColors: ['#1C2130', '#1E3A34', '#215B4C', '#298B6E', '#34D399'],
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
  if (depth === 2) return '结果';
  return '节点';
}

function pickSankeyNodeColor(
  node: SankeyNodeItem,
  depth: number | undefined,
  indexWithinLayer: number,
  palette: FocusChartPalette,
): string {
  if (depth === 2 || node.category === 'outcome') {
    if (/受阻|阻塞|延期|风险/u.test(node.name)) {
      return palette.sankeyOutcomeBlocked;
    }
    if (/进行中|推进中/u.test(node.name)) {
      return palette.sankeyOutcomeInProgress;
    }
    if (/待开始|待继续|待推进|待处理|待补|待定|未完|缓冲/u.test(node.name)) {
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

export function deriveGoalProgressFromSankey(
  sankey: WeeklyBriefData['sankey'],
): GrowthPosterGoalProgress[] {
  const { nodes, links } = sanitizeSankeyGraph(sankey);
  const goalNames = nodes
    .filter((node) => resolveNodeDepth(node) === 0)
    .map((node) => node.name);

  if (goalNames.length === 0) return [];

  const stageDoneRatio = new Map<string, number>();
  const stageOutTotal = new Map<string, number>();
  const stageDoneTotal = new Map<string, number>();

  for (const link of links) {
    const targetNode = nodes.find((n) => n.name === link.target);
    if (targetNode && resolveNodeDepth(targetNode) === 2) {
      stageOutTotal.set(link.source, (stageOutTotal.get(link.source) ?? 0) + link.value);
      if (/完成|产出|交付|达成/u.test(link.target)) {
        stageDoneTotal.set(link.source, (stageDoneTotal.get(link.source) ?? 0) + link.value);
      }
    }
  }

  for (const [stage, total] of stageOutTotal.entries()) {
    stageDoneRatio.set(stage, total > 0 ? (stageDoneTotal.get(stage) ?? 0) / total : 0.65);
  }

  const goalTotals = goalNames.map((goalName) => {
    const outgoing = links.filter((link) => link.source === goalName);
    let totalMinutes = 0;
    let completedMinutes = 0;
    for (const edge of outgoing) {
      totalMinutes += edge.value;
      const ratio = stageDoneRatio.get(edge.target) ?? 0.65;
      completedMinutes += Math.round(edge.value * ratio);
    }
    const progressPercent =
      totalMinutes > 0 ? Math.min(100, Math.max(8, Math.round((completedMinutes / totalMinutes) * 100))) : 0;
    return {
      title: goalName,
      minutes: totalMinutes,
      completedMinutes,
      progressPercent,
    };
  });

  return goalTotals
    .filter((item) => item.minutes > 0)
    .sort((a, b) => b.minutes - a.minutes)
    .slice(0, 4);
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
      padding: [10, 14],
      textStyle: {
        color: palette.tooltipText,
        fontSize: 13,
        lineHeight: 20,
      },
      extraCssText: 'border-radius: 10px; box-shadow: 0 12px 28px rgba(0, 0, 0, 0.22);',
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
            `<div style="font-weight:500;font-size:13.5px;color:${palette.tooltipText};">从 ${source} 流向 ${target} · 投入 ${minutes} 分钟</div>`,
            durationHint
              ? `<div style="margin-top:3px;font-size:13px;color:${palette.tooltipSubtext};">折合 ${durationHint.slice(1, -1)}</div>`
              : '',
          ].join('');
        }

        const nodeName = item.data?.name ?? item.name ?? '';
        const minutes = Math.round(item.value ?? 0);
        const depthTag = resolveDepthLabel(depthLookup.get(nodeName));
        return [
          `<div style="font-weight:500;font-size:13.5px;color:${palette.tooltipText};">${escapeHtml(nodeName)}</div>`,
          `<div style="margin-top:3px;font-size:13px;color:${palette.tooltipSubtext};">${depthTag} · 累计投入 ${minutes} 分钟（${formatFocusDuration(minutes)}）</div>`,
        ].join('');
      },
    },
    series: [
      {
        type: 'sankey',
        left: 4,
        right: 84,
        top: 12,
        bottom: 12,
        nodeWidth: 12,
        nodeGap: 16,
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
              width: 210,
              overflow: 'truncate',
            },
          },
          {
            depth: 1,
            label: {
              position: 'right',
              width: 148,
              overflow: 'truncate',
            },
          },
          {
            depth: 2,
            label: {
              position: 'right',
              width: 82,
              overflow: 'truncate',
            },
          },
        ],
        label: {
          show: true,
          position: 'right',
          distance: 8,
          color: palette.textPrimary,
          fontSize: 13,
          fontWeight: 500,
          width: 168,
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
  if (now.diff(latest, 'day') > 7) {
    return latest;
  }
  return latest.isAfter(now) ? latest : now;
}

function mondayOfWeek(date: dayjs.Dayjs): dayjs.Dayjs {
  const isoDayOffset = (date.day() + 6) % 7;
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
      padding: [10, 14],
      textStyle: {
        color: palette.tooltipText,
        fontSize: 13,
        lineHeight: 20,
      },
      extraCssText: 'border-radius: 10px; box-shadow: 0 12px 28px rgba(0, 0, 0, 0.22);',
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
          `<div style="font-weight:500;font-size:13.5px;color:${palette.tooltipText};">${escapeHtml(dateStr)}（周${weekday}）</div>`,
          `<div style="margin-top:3px;font-size:13px;color:${palette.tooltipSubtext};">${detail}</div>`,
        ].join('');
      },
    },
    grid: {
      left: 30,
      right: 6,
      top: 26,
      bottom: 6,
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
        color: palette.textSecondary,
        fontSize: 13,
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
        color: palette.textSecondary,
        fontSize: 13,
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
          borderRadius: 4,
          borderColor: cellGapColor,
          borderWidth: 3,
        },
        emphasis: {
          itemStyle: {
            borderColor: palette.textPrimary,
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
    `- 计划总时长：${brief.totalPlannedMinutes} 分钟`,
    `- 完成专注段：${brief.completedSessions} 次`,
    `- 推进完成任务：${brief.completedTasks} 项`,
    `- 乐观纠偏系数：${brief.optimismRatio.toFixed(2)}×`,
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

  if (brief.highlights.length > 0) {
    lines.push('', '## 本周完成亮点');
    for (const item of brief.highlights) {
      lines.push(`- ${item}`);
    }
  }

  if (brief.risks.length > 0) {
    lines.push('', '## 节奏提醒');
    for (const item of brief.risks) {
      lines.push(`- ${item}`);
    }
  }

  if (brief.nextWeekFocus.length > 0) {
    lines.push('', '## 下周推进重点');
    for (const item of brief.nextWeekFocus) {
      lines.push(`- ${item}`);
    }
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

function upsertSankeyNode(nodes: SankeyNodeItem[], candidate: SankeyNodeItem): void {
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

  // Only locally persisted sessions need optimistic accumulation; API-persisted
  // sessions are refreshed directly via goalroute:data-mutated -> fetchWeeklyBrief.
  // However, we still merge any recentSession whose id hasn't been accounted for locally
  // when passed in standalone / offline contexts.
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
    )?.name ?? '已完成';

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
        : '已完成';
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
