import dayjs from 'dayjs';
import {
  Check,
  Download,
  Moon,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import { deriveGoalProgressFromSankey, formatFocusDuration } from './chartOptions';
import './focusStation.css';
import type {
  FocusThemeMode,
  GrowthPosterGoalProgress,
  GrowthPosterModalProps,
  WeeklyBriefData,
} from './types';

export const POSTER_WIDTH = 1080;
export const POSTER_HEIGHT = 1440;

interface PosterThemeTokens {
  bg: string;
  cardBg: string;
  cardBorder: string;
  outerRule: string;
  innerRule: string;
  ink1: string;
  ink2: string;
  ink3: string;
  accent: string;
  accentSoft: string;
  accentGlow: string;
  aiGlow: string;
  sealBg: string;
  sealBorder: string;
  sealInk: string;
  trackBg: string;
  series: readonly [string, string, string, string];
  styleLabel: string;
}

const POSTER_THEMES: Record<FocusThemeMode, PosterThemeTokens> = {
  dark: {
    bg: '#0B0D12',
    cardBg: '#141822',
    cardBorder: 'rgba(226, 232, 240, 0.14)',
    outerRule: 'rgba(226, 232, 240, 0.14)',
    innerRule: 'rgba(226, 232, 240, 0.10)',
    ink1: '#F4F6FA',
    ink2: '#B8C0D0',
    ink3: '#8E99AD',
    accent: '#F5A623',
    accentSoft: 'rgba(245, 166, 35, 0.15)',
    accentGlow: 'rgba(245, 166, 35, 0.14)',
    aiGlow: 'rgba(129, 140, 248, 0.11)',
    sealBg: 'rgba(245, 166, 35, 0.10)',
    sealBorder: 'rgba(245, 166, 35, 0.45)',
    sealInk: '#FBBF49',
    trackBg: 'rgba(226, 232, 240, 0.10)',
    series: ['#F5A623', '#818CF8', '#34D399', '#60A5FA'],
    styleLabel: '午夜工作室暗夜版',
  },
  light: {
    bg: '#FAF8F5',
    cardBg: '#FFFFFF',
    cardBorder: 'rgba(24, 23, 22, 0.12)',
    outerRule: 'rgba(24, 23, 22, 0.14)',
    innerRule: 'rgba(24, 23, 22, 0.09)',
    ink1: '#181716',
    ink2: '#4B4843',
    ink3: '#66625B',
    accent: '#A83D1B',
    accentSoft: 'rgba(168, 61, 27, 0.10)',
    accentGlow: 'rgba(217, 119, 87, 0.11)',
    aiGlow: 'rgba(67, 56, 202, 0.05)',
    sealBg: 'rgba(168, 61, 27, 0.07)',
    sealBorder: 'rgba(168, 61, 27, 0.52)',
    sealInk: '#A83D1B',
    trackBg: '#EFEAE2',
    series: ['#A83D1B', '#4338CA', '#046C4E', '#2563EB'],
    styleLabel: '暖瓷宣纸版',
  },
};

const FONT_SANS =
  '"PingFang SC", "HarmonyOS Sans SC", "Noto Sans SC", "SF Pro Display", -apple-system, BlinkMacSystemFont, sans-serif';
const FONT_MONO =
  '"JetBrains Mono", "SF Mono", Menlo, Consolas, ui-monospace, monospace';

function isJsdomEnvironment(): boolean {
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = '…';
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const candidate = `${text.slice(0, mid)}${ellipsis}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return `${text.slice(0, Math.max(1, low))}${ellipsis}`;
}

function formatCompactWindowLabel(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return '待积累';
  // 压缩时间区间空格，如 "09:00 – 11:30" -> "09:00–11:30"，确保海报单行完整展示零截断
  return cleaned
    .replace(/\s*[–—-]\s*/g, '–')
    .replace(/\s+/g, ' ');
}

function tokenizeForPosterWrap(text: string): string[] {
  // 将连续英文、数字、时间区间（如 09:00–11:30、1.24×、67%）视为不可拆分的原子词组
  const regex = /[A-Za-z0-9]+(?:[:./–—-][A-Za-z0-9]+)*[×%x]?|\s+|./gu;
  const rawTokens = text.match(regex) ?? [];
  const leadingForbidden = /^[，。！？、；：）》】」』”’.,!?;:)\]}]$/u;

  const merged: string[] = [];
  for (const tok of rawTokens) {
    if (merged.length > 0 && leadingForbidden.test(tok)) {
      merged[merged.length - 1] += tok;
    } else {
      merged.push(tok);
    }
  }
  return merged;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const tokens = tokenizeForPosterWrap(cleaned);
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (!current && tok.trim() === '') continue;
    const next = current + tok;

    if (ctx.measureText(next).width > maxWidth && current.length > 0) {
      lines.push(current.trimEnd());
      if (lines.length === maxLines - 1) {
        const remainder = tokens.slice(i).join('').trimStart();
        lines.push(truncateCanvasText(ctx, remainder, maxWidth));
        return lines;
      }
      current = tok.trimStart();
    } else {
      current = next;
    }
  }

  if (current.trim().length > 0) {
    lines.push(current.trimEnd());
  }
  return lines.slice(0, maxLines);
}

function formatHeroMetric(totalMinutes: number): { value: string; unit: string } {
  const safe = Math.max(0, Math.round(totalMinutes));
  if (safe === 0) {
    return { value: '0', unit: '分钟' };
  }
  if (safe < 60) {
    return { value: String(safe), unit: '分钟' };
  }
  const hours = safe / 60;
  const formatted = Number.isInteger(hours) ? String(hours) : hours.toFixed(1);
  return { value: formatted, unit: '小时' };
}

function pickPosterReflection(brief: WeeklyBriefData): string {
  const realHighlight = brief.highlights.find(
    (item) => item.trim().length > 0 && !item.includes('已建立个人执行周报基线'),
  );
  if (realHighlight) {
    return realHighlight;
  }
  if (brief.totalFocusMinutes > 0) {
    return `本周期累计沉心投入 ${formatFocusDuration(brief.totalFocusMinutes)}，用稳健的节奏把长远计划变成每天看得见的进展。`;
  }
  return '万里路始于五分钟的专注起步。挑一件眼前最重要的小事，让第一段专注记录从今天开始落笔。';
}

function drawBrandMark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  accent: string,
  ink: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  // Minimal geometric route emblem (concentric arc + waypoint dot)
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size * 0.42, -Math.PI * 0.72, Math.PI * 0.65);
  ctx.stroke();

  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(size * 0.28, size * 0.66);
  ctx.lineTo(size * 0.52, size * 0.44);
  ctx.lineTo(size * 0.74, size * 0.3);
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(size * 0.74, size * 0.3, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Pure HTML5 Canvas 2× high-resolution poster renderer (1080×1440, 3:4 editorial ratio).
 * Safe no-op if canvas context is unavailable (e.g. jsdom).
 */
export function renderGrowthPosterToCanvas(
  canvas: HTMLCanvasElement,
  brief: WeeklyBriefData,
  posterTheme: FocusThemeMode,
  goalProgressOverride?: GrowthPosterGoalProgress[],
): boolean {
  canvas.width = POSTER_WIDTH;
  canvas.height = POSTER_HEIGHT;

  if (
    isJsdomEnvironment() &&
    !Object.prototype.hasOwnProperty.call(canvas, 'getContext')
  ) {
    return false;
  }

  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    return false;
  }
  if (!ctx) return false;

  const t = POSTER_THEMES[posterTheme];
  const pad = 76; // >= 72px generous editorial outer margin
  const contentWidth = POSTER_WIDTH - pad * 2;

  // 1. Base editorial canvas fill
  ctx.fillStyle = t.bg;
  ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT);

  // Subtle top-right atmospheric warm key-light
  const topGlow = ctx.createRadialGradient(
    POSTER_WIDTH * 0.82,
    POSTER_HEIGHT * 0.1,
    40,
    POSTER_WIDTH * 0.82,
    POSTER_HEIGHT * 0.1,
    580,
  );
  topGlow.addColorStop(0, t.accentGlow);
  topGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT);

  // Subtle bottom-left indigo horizon whisper
  const bottomGlow = ctx.createRadialGradient(
    POSTER_WIDTH * 0.16,
    POSTER_HEIGHT * 0.88,
    30,
    POSTER_WIDTH * 0.16,
    POSTER_HEIGHT * 0.88,
    500,
  );
  bottomGlow.addColorStop(0, t.aiGlow);
  bottomGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = bottomGlow;
  ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT);

  // 2. Crisp editorial outer hairline frame & fine corner ticks
  const frameInset = 40;
  ctx.strokeStyle = t.outerRule;
  ctx.lineWidth = 1.5;
  drawRoundedRect(
    ctx,
    frameInset,
    frameInset,
    POSTER_WIDTH - frameInset * 2,
    POSTER_HEIGHT - frameInset * 2,
    18,
  );
  ctx.stroke();

  // Four subtle accent corner marks
  const tickLen = 20;
  ctx.strokeStyle = t.accent;
  ctx.lineWidth = 2.5;
  const corners: Array<[number, number, number, number]> = [
    [frameInset, frameInset, 1, 1],
    [POSTER_WIDTH - frameInset, frameInset, -1, 1],
    [frameInset, POSTER_HEIGHT - frameInset, 1, -1],
    [POSTER_WIDTH - frameInset, POSTER_HEIGHT - frameInset, -1, -1],
  ];
  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * 18, cy);
    ctx.lineTo(cx + dx * (18 + tickLen), cy);
    ctx.moveTo(cx, cy + dy * 18);
    ctx.lineTo(cx, cy + dy * (18 + tickLen));
    ctx.stroke();
  }

  // 3. Top Brand Masthead & Period Label
  let y = pad + 8;
  drawBrandMark(ctx, pad, y - 4, 40, t.accent, t.ink1);

  ctx.fillStyle = t.ink1;
  ctx.font = `600 28px ${FONT_SANS}`;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillText('GoalRoute · 成长年鉴', pad + 54, y + 2);

  ctx.fillStyle = t.ink2;
  ctx.font = `500 24px ${FONT_MONO}`;
  ctx.textAlign = 'right';
  const safePeriod = truncateCanvasText(ctx, brief.weekLabel || brief.periodLabel, 380);
  ctx.fillText(safePeriod, POSTER_WIDTH - pad, y + 6);

  y += 66;
  ctx.strokeStyle = t.innerRule;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pad, y);
  ctx.lineTo(POSTER_WIDTH - pad, y);
  ctx.stroke();

  // 4. Editorial Cover Headline (generous breathing room between kicker and title)
  y += 40;
  ctx.textAlign = 'left';
  ctx.fillStyle = t.accent;
  drawRoundedRect(ctx, pad, y + 10, 26, 4, 2);
  ctx.fill();
  ctx.font = `600 24px ${FONT_SANS}`;
  ctx.fillText('个人专注战报', pad + 38, y);

  y += 52;
  ctx.fillStyle = t.ink1;
  ctx.font = `600 44px ${FONT_SANS}`;
  const headline =
    brief.totalFocusMinutes > 0
      ? '把时间留给真正重要的事'
      : '从五分钟开始，写下第一段专注';
  ctx.fillText(truncateCanvasText(ctx, headline, contentWidth), pad, y);

  // 5. Hero Focus Metric Card (Single crisp surface card, generous whitespace)
  y += 78;
  const heroCardH = 308;
  ctx.fillStyle = t.cardBg;
  ctx.strokeStyle = t.cardBorder;
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, pad, y, contentWidth, heroCardH, 20);
  ctx.fill();
  ctx.stroke();

  // Warm accent top hairline on hero card
  ctx.fillStyle = t.accent;
  drawRoundedRect(ctx, pad + 36, y, 112, 4, 2);
  ctx.fill();

  const heroMetric = formatHeroMetric(brief.totalFocusMinutes);
  const heroInnerX = pad + 44;
  const heroInnerY = y + 36;

  ctx.fillStyle = t.ink2;
  ctx.font = `500 25px ${FONT_SANS}`;
  ctx.fillText('本周期真实专注投入', heroInnerX, heroInnerY);

  // Giant tabular-nums duration
  ctx.fillStyle = t.ink1;
  ctx.font = `700 104px ${FONT_MONO}`;
  const valWidth = ctx.measureText(heroMetric.value).width;
  ctx.fillText(heroMetric.value, heroInnerX, heroInnerY + 42);

  ctx.fillStyle = t.accent;
  ctx.font = `600 34px ${FONT_SANS}`;
  ctx.fillText(heroMetric.unit, heroInnerX + valWidth + 18, heroInnerY + 98);

  // Right-aligned secondary minute/task summary
  ctx.textAlign = 'right';
  ctx.fillStyle = t.ink2;
  ctx.font = `500 24px ${FONT_SANS}`;
  ctx.fillText(
    `共 ${brief.totalFocusMinutes} 分钟 · ${brief.completedSessions} 次专注`,
    POSTER_WIDTH - pad - 44,
    heroInnerY + 62,
  );
  ctx.fillStyle = t.ink3;
  ctx.font = `500 24px ${FONT_SANS}`;
  ctx.fillText(
    `完成 ${brief.completedTasks} 项关键任务`,
    POSTER_WIDTH - pad - 44,
    heroInnerY + 102,
  );

  // Horizontal divider inside hero card
  const statsTop = y + 194;
  ctx.strokeStyle = t.innerRule;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pad + 36, statsTop);
  ctx.lineTo(POSTER_WIDTH - pad - 36, statsTop);
  ctx.stroke();

  // 3-column weighted stat ledger: 连续专注(27%) / 精力黄金窗口(43%) / 乐观纠偏系数(30%)
  const compactWindow = formatCompactWindowLabel(brief.topFocusWindow || '待积累');
  const statCols: Array<{ label: string; value: string; mono: boolean; ratio: number }> = [
    { label: '连续专注', value: `${brief.streakDays} 天`, mono: true, ratio: 0.27 },
    {
      label: '精力黄金窗口',
      value: compactWindow,
      mono: /[0-9]/.test(compactWindow),
      ratio: 0.43,
    },
    { label: '乐观纠偏系数', value: `${brief.optimismRatio.toFixed(2)}×`, mono: true, ratio: 0.30 },
  ];
  const statAreaW = contentWidth - 88;
  let runningX = pad + 44;

  statCols.forEach((col, idx) => {
    const colW = statAreaW * col.ratio;
    const colX = runningX;
    runningX += colW;

    if (idx > 0) {
      ctx.strokeStyle = t.innerRule;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(colX - 18, statsTop + 22);
      ctx.lineTo(colX - 18, y + heroCardH - 22);
      ctx.stroke();
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = t.ink3;
    ctx.font = `500 24px ${FONT_SANS}`;
    ctx.fillText(col.label, colX, statsTop + 24);

    ctx.fillStyle = t.ink1;
    const baseSize = col.mono ? 30 : 28;
    ctx.font = col.mono ? `600 ${baseSize}px ${FONT_MONO}` : `600 ${baseSize}px ${FONT_SANS}`;
    const availableW = colW - 28;
    if (ctx.measureText(col.value).width > availableW) {
      ctx.font = col.mono ? `600 26px ${FONT_MONO}` : `600 26px ${FONT_SANS}`;
    }
    ctx.fillText(truncateCanvasText(ctx, col.value, availableW), colX, statsTop + 64);
  });

  // 6. Multi-Goal Stage Progress Bars Section (adaptive symmetrical vertical padding)
  y += heroCardH + 44;
  ctx.textAlign = 'left';
  ctx.fillStyle = t.ink1;
  ctx.font = `600 28px ${FONT_SANS}`;
  ctx.fillText('目标阶段投入进展', pad, y);

  ctx.textAlign = 'right';
  ctx.fillStyle = t.ink3;
  ctx.font = `500 24px ${FONT_SANS}`;
  const goalsList =
    goalProgressOverride && goalProgressOverride.length > 0
      ? goalProgressOverride.slice(0, 4)
      : deriveGoalProgressFromSankey(brief.sankey);
  ctx.fillText(
    goalsList.length > 0 ? `${goalsList.length} 项主线推进` : '等待开启首项主线',
    POSTER_WIDTH - pad,
    y + 3,
  );

  y += 48;
  const rowContentH = 54; // 42px title+gap + 12px bar
  const innerPadX = 40;
  const innerPadY = goalsList.length >= 4 ? 30 : 34;
  const rowGap = goalsList.length >= 4 ? 26 : 34;
  const progressBoxH =
    goalsList.length > 0
      ? innerPadY * 2 +
        goalsList.length * rowContentH +
        Math.max(0, goalsList.length - 1) * rowGap
      : 210;

  ctx.fillStyle = t.cardBg;
  ctx.strokeStyle = t.cardBorder;
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, pad, y, contentWidth, progressBoxH, 20);
  ctx.fill();
  ctx.stroke();

  if (goalsList.length > 0) {
    const barTrackW = contentWidth - innerPadX * 2;
    const rowStep = rowContentH + rowGap;

    goalsList.forEach((goal, idx) => {
      const rowY = y + innerPadY + idx * rowStep;
      const barColor = t.series[idx % t.series.length];

      // Color indicator dot
      ctx.fillStyle = barColor;
      ctx.beginPath();
      ctx.arc(pad + innerPadX + 7, rowY + 14, 6, 0, Math.PI * 2);
      ctx.fill();

      // Goal title (safe truncation against overflow)
      ctx.textAlign = 'left';
      ctx.fillStyle = t.ink1;
      const rightLabel = `${goal.minutes} 分钟 · ${goal.progressPercent}%`;
      ctx.font = `500 24px ${FONT_MONO}`;
      const rightLabelW = ctx.measureText(rightLabel).width;

      ctx.font = `500 26px ${FONT_SANS}`;
      const safeTitle = truncateCanvasText(ctx, goal.title, barTrackW - rightLabelW - 44);
      ctx.fillText(safeTitle, pad + innerPadX + 24, rowY);

      // Right-aligned duration & progress
      ctx.textAlign = 'right';
      ctx.fillStyle = t.ink2;
      ctx.font = `500 24px ${FONT_MONO}`;
      ctx.fillText(rightLabel, POSTER_WIDTH - pad - innerPadX, rowY + 2);

      // Rounded progress track & fill
      const trackY = rowY + 42;
      const trackH = 12;
      ctx.fillStyle = t.trackBg;
      drawRoundedRect(ctx, pad + innerPadX, trackY, barTrackW, trackH, 6);
      ctx.fill();

      const fillW = Math.max(
        16,
        Math.round((barTrackW * Math.min(100, Math.max(0, goal.progressPercent))) / 100),
      );
      ctx.fillStyle = barColor;
      drawRoundedRect(ctx, pad + innerPadX, trackY, fillW, trackH, 6);
      ctx.fill();
    });
  } else {
    ctx.textAlign = 'center';
    ctx.fillStyle = t.ink2;
    ctx.font = `500 28px ${FONT_SANS}`;
    ctx.fillText('完成首轮专注后，这里将自动呈现各目标阶段投入分布', POSTER_WIDTH / 2, y + 78);
    ctx.fillStyle = t.ink3;
    ctx.font = `500 24px ${FONT_SANS}`;
    ctx.fillText('每一次真实记录都会按阶段汇总为清晰的成长曲线', POSTER_WIDTH / 2, y + 124);
  }

  // 7. Curated Warm Editorial Reflection Quote Block (vertically balanced between progress card & colophon)
  const footerY = POSTER_HEIGHT - pad - 68;
  const quoteMaxBottom = footerY - 52;
  const quoteTop = y + progressBoxH + 38;
  ctx.font = `500 28px ${FONT_SANS}`;
  const quoteLines = wrapCanvasText(ctx, pickPosterReflection(brief), contentWidth - 104, 3);
  const idealQuoteH = Math.max(176, Math.min(212, 82 + quoteLines.length * 40 + 28));
  const quoteBoxH = Math.min(idealQuoteH, Math.max(152, quoteMaxBottom - quoteTop));

  ctx.fillStyle = t.cardBg;
  ctx.strokeStyle = t.cardBorder;
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, pad, quoteTop, contentWidth, quoteBoxH, 20);
  ctx.fill();
  ctx.stroke();

  // Left vertical accent bar
  ctx.fillStyle = t.accent;
  drawRoundedRect(ctx, pad + 32, quoteTop + 32, 6, quoteBoxH - 64, 3);
  ctx.fill();

  const quoteContentH = 40 + quoteLines.length * 40 - 10;
  const quoteStartY = quoteTop + Math.max(26, Math.round((quoteBoxH - quoteContentH) / 2));

  ctx.textAlign = 'left';
  ctx.fillStyle = t.ink3;
  ctx.font = `500 24px ${FONT_SANS}`;
  ctx.fillText('本周成长评语', pad + 60, quoteStartY);

  ctx.fillStyle = t.ink1;
  ctx.font = `500 28px ${FONT_SANS}`;
  quoteLines.forEach((line, idx) => {
    ctx.fillText(line, pad + 60, quoteStartY + 42 + idx * 40);
  });

  // 8. Footer Colophon & Double-Line Stationery Seal
  ctx.strokeStyle = t.innerRule;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pad, footerY - 24);
  ctx.lineTo(POSTER_WIDTH - pad, footerY - 24);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = t.ink2;
  ctx.font = `500 24px ${FONT_MONO}`;
  const dateStamp = dayjs(brief.generatedAt).isValid()
    ? dayjs(brief.generatedAt).format('YYYY 年 MM 月 DD 日')
    : dayjs().format('YYYY 年 MM 月 DD 日');
  ctx.fillText(`${dateStamp} · 制图`, pad, footerY + 2);

  ctx.fillStyle = t.ink3;
  ctx.font = `500 24px ${FONT_SANS}`;
  ctx.fillText('GoalRoute 个人执行与成长工作台', pad, footerY + 38);

  // Refined double-line editorial stationery seal with corner accent dots
  const sealText = '专注留痕 · 稳步抵达';
  ctx.font = `600 24px ${FONT_SANS}`;
  const sealW = Math.ceil(ctx.measureText(sealText).width) + 64;
  const sealH = 58;
  const sealX = POSTER_WIDTH - pad - sealW;
  const sealY = footerY + 4;

  ctx.fillStyle = t.sealBg;
  ctx.strokeStyle = t.sealBorder;
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, sealX, sealY, sealW, sealH, 10);
  ctx.fill();
  ctx.stroke();

  // Inner fine hairline rule (letterpress seal feel)
  ctx.strokeStyle = t.sealBorder;
  ctx.lineWidth = 1;
  drawRoundedRect(ctx, sealX + 5, sealY + 5, sealW - 10, sealH - 10, 7);
  ctx.stroke();

  // Subtle flanking geometric seal dots
  ctx.fillStyle = t.sealInk;
  ctx.beginPath();
  ctx.arc(sealX + 19, sealY + sealH / 2, 2.6, 0, Math.PI * 2);
  ctx.arc(sealX + sealW - 19, sealY + sealH / 2, 2.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.fillStyle = t.sealInk;
  ctx.fillText(sealText, sealX + sealW / 2, sealY + 16);

  return true;
}

export function GrowthPosterModal({
  open,
  onClose,
  brief,
  initialTheme = 'dark',
  goalProgress,
}: GrowthPosterModalProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const titleId = useId();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const statusTimerRef = useRef<number | null>(null);

  const [posterTheme, setPosterTheme] = useState<FocusThemeMode>(initialTheme);
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPosterTheme(initialTheme);
      setExportStatus(null);
    }
  }, [open, initialTheme]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    return () => {
      if (statusTimerRef.current !== null) {
        window.clearTimeout(statusTimerRef.current);
      }
    };
  }, []);

  const derivedGoalProgress = useMemo(
    () =>
      goalProgress && goalProgress.length > 0
        ? goalProgress
        : deriveGoalProgressFromSankey(brief.sankey),
    [brief.sankey, goalProgress],
  );

  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderGrowthPosterToCanvas(canvas, brief, posterTheme, derivedGoalProgress);
  }, [open, brief, posterTheme, derivedGoalProgress]);

  const handleDownloadPng = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // Ensure canvas has freshest paint before export
    renderGrowthPosterToCanvas(canvas, brief, posterTheme, derivedGoalProgress);

    const filename = `goalroute-growth-poster-${dayjs().format('YYYYMMDD')}-${posterTheme}.png`;

    if (!isJsdomEnvironment()) {
      try {
        const dataUrl = canvas.toDataURL('image/png');
        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = filename;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      } catch {
        setExportStatus('当前浏览器环境暂不支持自动触发下载，请右键保存画布');
        return;
      }
    }

    setExportStatus(`已导出 ${POSTER_WIDTH}×${POSTER_HEIGHT} 高清 PNG 战报海报（${filename}）`);
    if (statusTimerRef.current !== null) {
      window.clearTimeout(statusTimerRef.current);
    }
    statusTimerRef.current = window.setTimeout(() => {
      setExportStatus(null);
      statusTimerRef.current = null;
    }, 4500);
  }, [brief, derivedGoalProgress, posterTheme]);

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          key="growth-poster-backdrop"
          initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              onClose();
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--gr-overlay)] p-4 backdrop-blur-[4px]"
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            data-testid="growth-poster-modal"
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 12, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.985 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            style={{ boxShadow: 'var(--gr-shadow-popover)' }}
            className="fs-root max-h-[92vh] w-full max-w-[920px] overflow-y-auto rounded-[16px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] p-6 text-[var(--gr-ink-1)]"
          >
            {/* 弹窗顶部 */}
            <header className="flex items-start justify-between gap-4 border-b border-[var(--gr-border)] pb-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Sparkles
                    className="h-4 w-4 shrink-0 text-[var(--gr-accent-text)]"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <h2
                    id={titleId}
                    className="text-[20px] font-semibold tracking-tight text-[var(--gr-ink-1)]"
                  >
                    生成成长战报海报
                  </h2>
                </div>
                <p className="text-[14px] leading-[1.6] text-[var(--gr-ink-2)]">
                  3:4 黄金刊物构图（1080×1440 高清原图），支持一键切换双版式并下载保存。
                </p>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="关闭战报海报窗口"
                className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[8px] border border-[var(--gr-border)] text-[var(--gr-ink-2)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--gr-ink-1)]"
              >
                <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              </button>
            </header>

            {/* 主体左右双栏：左侧高清 Canvas 等比悬浮展台（零三层套娃框），右侧版式切换与导出 */}
            <div className="mt-5 grid grid-cols-1 gap-6 md:grid-cols-[minmax(0,1fr)_320px]">
              {/* 左侧 3:4 画布预览（无多余套框，柔和投影悬浮） */}
              <div className="flex flex-col items-center justify-center rounded-[12px] bg-[var(--bg-elevated)] p-5">
                <canvas
                  ref={canvasRef}
                  width={POSTER_WIDTH}
                  height={POSTER_HEIGHT}
                  data-testid="growth-poster-canvas"
                  data-poster-theme={posterTheme}
                  aria-label={`成长战报海报预览（${POSTER_THEMES[posterTheme].styleLabel}）`}
                  className="block aspect-[3/4] h-auto w-full max-w-[390px] rounded-[10px] shadow-[0_20px_44px_-16px_rgba(0,0,0,0.45)]"
                />
              </div>

              {/* 右侧控制栏 */}
              <div className="flex flex-col justify-between gap-5">
                <div className="space-y-5">
                  {/* 版式切换 */}
                  <div className="space-y-2.5">
                    <p className="text-[13.5px] font-medium text-[var(--gr-ink-1)]">选择海报版式</p>
                    <div
                      role="radiogroup"
                      aria-label="海报版式切换"
                      className="grid grid-cols-1 gap-2.5"
                    >
                      {(
                        [
                          {
                            id: 'dark',
                            label: '午夜工作室暗夜版',
                            desc: '深蓝黑底色搭配暖金细线，沉静通透',
                            icon: Moon,
                          },
                          {
                            id: 'light',
                            label: '暖瓷宣纸版',
                            desc: '温润宣纸底色搭配陶土印章落款，素雅清朗',
                            icon: Sun,
                          },
                        ] as const
                      ).map((opt) => {
                        const Icon = opt.icon;
                        const selected = posterTheme === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            onClick={() => setPosterTheme(opt.id)}
                            className={cn(
                              'flex w-full cursor-pointer items-start gap-3 rounded-[10px] border p-3.5 text-left transition-colors',
                              selected
                                ? 'border-[var(--gr-accent)] bg-[var(--gr-accent-soft)]'
                                : 'border-[var(--gr-border)] bg-[var(--bg-elevated)] hover:border-[var(--gr-border-strong)]',
                            )}
                          >
                            <Icon
                              className={cn(
                                'mt-0.5 h-4 w-4 shrink-0',
                                selected
                                  ? 'text-[var(--gr-accent-text)]'
                                  : 'text-[var(--gr-ink-2)]',
                              )}
                              strokeWidth={1.5}
                              aria-hidden="true"
                            />
                            <div className="min-w-0 space-y-0.5">
                              <p className="text-[14px] font-medium text-[var(--gr-ink-1)]">
                                {opt.label}
                              </p>
                              <p className="text-[13px] leading-[1.55] text-[var(--gr-ink-2)]">
                                {opt.desc}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 海报数据摘要清单 */}
                  <div className="space-y-2 border-t border-[var(--gr-border)] pt-4">
                    <p className="text-[13.5px] font-medium text-[var(--gr-ink-1)]">
                      本次战报核心数据
                    </p>
                    <dl className="divide-y divide-[var(--gr-border)] text-[13.5px]">
                      <div className="flex items-center justify-between py-2">
                        <dt className="text-[var(--gr-ink-3)]">统计周期</dt>
                        <dd className="font-medium text-[var(--gr-ink-1)] tabular-nums">
                          {brief.weekLabel}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between py-2">
                        <dt className="text-[var(--gr-ink-3)]">累计专注</dt>
                        <dd className="font-medium text-[var(--gr-ink-1)] tabular-nums">
                          {formatFocusDuration(brief.totalFocusMinutes)}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between py-2">
                        <dt className="text-[var(--gr-ink-3)]">连胜与黄金窗</dt>
                        <dd className="font-medium text-[var(--gr-ink-1)] tabular-nums">
                          {brief.streakDays} 天 · {brief.topFocusWindow}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between py-2">
                        <dt className="text-[var(--gr-ink-3)]">乐观纠偏系数</dt>
                        <dd className="font-medium text-[var(--gr-ink-1)] tabular-nums">
                          {brief.optimismRatio.toFixed(2)}×
                        </dd>
                      </div>
                      <div className="flex items-center justify-between py-2">
                        <dt className="text-[var(--gr-ink-3)]">原图分辨率</dt>
                        <dd className="font-mono text-[13px] font-medium text-[var(--gr-ink-2)] tabular-nums">
                          {POSTER_WIDTH} × {POSTER_HEIGHT} PNG
                        </dd>
                      </div>
                    </dl>
                  </div>
                </div>

                {/* 下载操作区 */}
                <div className="space-y-3 border-t border-[var(--gr-border)] pt-4">
                  <button
                    type="button"
                    onClick={handleDownloadPng}
                    data-testid="download-poster-png-btn"
                    className="fs-btn-primary inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 px-4 text-[14.5px] font-medium"
                  >
                    <Download className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                    <span>下载高清 PNG 海报</span>
                  </button>

                  {exportStatus ? (
                    <p
                      role="status"
                      data-testid="poster-export-status"
                      className="flex items-start gap-2 rounded-[8px] border border-[var(--gr-emerald-border)] bg-[var(--gr-emerald-soft)] px-3 py-2 text-[13px] leading-[1.55] text-[var(--gr-ink-1)]"
                    >
                      <Check
                        className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gr-emerald)]"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>{exportStatus}</span>
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

export default GrowthPosterModal;
