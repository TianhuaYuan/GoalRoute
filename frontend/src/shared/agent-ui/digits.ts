// Adapted from DragonCuds/openaffectui (MIT), src/ui/digits.ts. Names kept so the copied
// components compile unchanged; GoalRoute shows ASCII digits instead of Persian ones.
export const faNum = (n: number): string => n.toLocaleString('zh-CN');

export const faDuration = (sec: number): string => {
  const s = Math.max(0, Math.round(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

/** Persian digit conversion is a no-op here. */
export const faText = (s: string | null | undefined): string => s ?? '';
