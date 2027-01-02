export type MoodState = 'calm' | 'energized' | 'tired' | 'anxious' | 'breakthrough';

export type EnergyLevel = 1 | 2 | 3 | 4 | 5;

export type CheckinPeriod = 'morning' | 'evening';

export type JournalThemeMode = 'dark' | 'light';

export interface MoodMeta {
  state: MoodState;
  label: string;
  shortCue: string;
  toneToken: string;
  softToken: string;
  borderToken: string;
  chartColorVar: string;
}

export interface DailyCheckinRecord {
  id: string;
  mood: MoodState;
  energyLevel: EnergyLevel;
  period: CheckinPeriod;
  note: string;
  recordedAt: string;
  focusMinutes?: number;
  completionRate?: number;
  persistedVia?: 'api' | 'local';
}

export interface MoodEfficiencyStat {
  mood: MoodState;
  label: string;
  avgFocusMinutes: number;
  completionRate: number;
  sampleCount: number;
}

export interface CreateDailyCheckinPayload {
  mood: MoodState;
  energyLevel: EnergyLevel;
  period: CheckinPeriod;
  note: string;
  recordedAt?: string;
}

export interface DailyCheckinSummary {
  checkins: DailyCheckinRecord[];
  moodStats: MoodEfficiencyStat[];
  insightText: string;
  streakDays: number;
  source: 'api' | 'local';
  notice?: string;
}

export interface DailyCheckinWidgetProps {
  compact?: boolean;
  className?: string;
  defaultPeriod?: CheckinPeriod;
  onCheckinSaved?: (record: DailyCheckinRecord) => void;
  theme?: 'dark' | 'light';
}
