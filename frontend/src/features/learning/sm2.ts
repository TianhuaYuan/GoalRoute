// 与 backend/app/services/memory/sm2.ts 保持同一算法（SuperMemo SM-2 公开定义；StudyCoach 仓库无公开源码），供前端在评分后即时显示下次复习时间。
/** SM-2 间隔重复调度（纯函数，镜像后端 app/services/memory/sm2.ts）。 */
import dayjs from 'dayjs';

export const MIN_EASINESS = 1.3;
export const INITIAL_EASINESS = 2.5;
export const PASS_GRADE = 3;

export type ReviewGrade = 0 | 1 | 2 | 3 | 4 | 5;

export interface ReviewCard {
  id: string;
  front: string;
  back: string;
  repetitions: number;
  easiness: number;
  /** 间隔天数；0 表示尚未排期 */
  intervalDays: number;
  /** 到期日 YYYY-MM-DD；null 表示尚未排期 */
  dueDate: string | null;
  reviews: number;
}

export const REVIEW_BUTTONS: { grade: ReviewGrade; label: string }[] = [
  { grade: 0, label: '忘了' },
  { grade: 3, label: '困难' },
  { grade: 4, label: '良好' },
  { grade: 5, label: '简单' },
];

export function newReviewCard(id: string, front: string, back: string): ReviewCard {
  return { id, front, back, repetitions: 0, easiness: INITIAL_EASINESS, intervalDays: 0, dueDate: null, reviews: 0 };
}

export function updateEasiness(easiness: number, grade: ReviewGrade): number {
  const ef = easiness + (0.1 - (5 - grade) * (0.08 + (5 - grade) * 0.02));
  return Math.max(MIN_EASINESS, Math.round(ef * 10_000) / 10_000);
}

function nextInterval(repetitions: number, previousInterval: number, easiness: number): number {
  if (repetitions <= 1) return 1;
  if (repetitions === 2) return 6;
  return Math.max(1, Math.round(previousInterval * easiness));
}

export function schedule(card: ReviewCard, grade: ReviewGrade, today: dayjs.Dayjs): ReviewCard {
  const easiness = updateEasiness(card.easiness, grade);
  const repetitions = grade < PASS_GRADE ? 0 : card.repetitions + 1;
  const intervalDays = grade < PASS_GRADE ? 1 : nextInterval(repetitions, card.intervalDays, easiness);
  return {
    ...card,
    repetitions,
    easiness,
    intervalDays,
    dueDate: today.add(intervalDays, 'day').format('YYYY-MM-DD'),
    reviews: card.reviews + 1,
  };
}

export function formatInterval(days: number): string {
  if (days < 1) return '今天';
  if (days < 30) return `${days} 天`;
  if (days < 365) return `${Math.round(days / 30)} 个月`;
  const years = (days / 365).toFixed(1).replace(/\.0$/, '');
  return `${years} 年`;
}

/** 评分按钮上显示的「下次复习」预览 */
export function previewInterval(grade: ReviewGrade, card: ReviewCard, today: dayjs.Dayjs): string {
  return formatInterval(schedule(card, grade, today).intervalDays);
}

/** 今天到期的卡：未排期或到期日不晚于今天 */
export function dueCards(cards: ReviewCard[], today: dayjs.Dayjs): ReviewCard[] {
  const todayText = today.format('YYYY-MM-DD');
  return cards.filter((c) => c.dueDate === null || c.dueDate <= todayText).sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''));
}
