export type LifeRpgThemeMode = 'dark' | 'light';

export type RadarDimensionKey =
  | 'execution'
  | 'deepFocus'
  | 'knowledge'
  | 'estimation'
  | 'resilience';

export interface RadarDimension {
  key: RadarDimensionKey;
  label: string;
  score: number;
  delta: number;
  summary: string;
}

export type BadgeEmblemKey =
  | 'deep-anchor'
  | 'dawn-keeper'
  | 'precision-dial'
  | 'knowledge-loom'
  | 'iron-breaker'
  | 'steady-orbit'
  | 'weekly-chronicler'
  | 'milestone-arch';

export type BadgeCategory = '专注' | '节律' | '精度' | '沉淀' | '韧性';

export interface RpgBadge {
  id: BadgeEmblemKey;
  name: string;
  tagline: string;
  category: BadgeCategory;
  unlocked: boolean;
  progressCurrent: number;
  progressTarget: number;
  unit: string;
  criteria: string;
  evidence: string;
  unlockedAt: string | null;
  xpReward: number;
}

export interface DailyMicroQuest {
  id: string;
  title: string;
  context: string;
  estimatedMinutes: number;
  xpReward: number;
  completed: boolean;
  completedAt: string | null;
}

export interface RpgProfileData {
  level: number;
  title: string;
  motto: string;
  currentXp: number;
  nextLevelXp: number;
  totalXp: number;
  streakDays: number;
  weeklyFocusMinutes: number;
  completedTasksThisWeek: number;
  radar: RadarDimension[];
  badges: RpgBadge[];
  dailyQuests: DailyMicroQuest[];
}

export interface RpgProfileResult {
  data: RpgProfileData;
  source: 'api' | 'local';
}

export interface CustomCountdownConfig {
  title: string;
  targetDate: string; // YYYY-MM-DD
  note?: string;
}

export interface ChronicleMetric {
  label: string;
  value: string;
  unit?: string;
  delta?: string;
}

export interface ChronicleArticle {
  id: string;
  sectionTag: string;
  title: string;
  paragraphs: string[];
  takeaway?: string;
}

export interface ChronicleHighlight {
  date: string;
  title: string;
  detail: string;
}

export type AmbientPresetId = 'alpha-10hz' | 'gamma-40hz' | 'theta-6hz';

export interface AmbientAudioPreset {
  id: AmbientPresetId;
  label: string;
  frequencyLabel: string;
  description: string;
  baseHz: number;
  beatHz: number;
  durationSeconds: number;
}

export interface WeeklyChronicleData {
  issueNumber: number;
  volumeLabel: string;
  dateRange: string;
  publishedDate: string;
  headline: string;
  subheadline: string;
  editorNote: string;
  pullQuote: string;
  metrics: ChronicleMetric[];
  articles: ChronicleArticle[];
  highlights: ChronicleHighlight[];
  nextWeekFocus: string[];
  recommendedAudioPreset: AmbientPresetId;
  socialCopy?: string;
}

export interface WeeklyChronicleResult {
  data: WeeklyChronicleData;
  source: 'api' | 'local';
}

export interface AmbientWavResult {
  blob: Blob;
  filename: string;
  source: 'api' | 'synthesized';
  preset: AmbientAudioPreset;
}

export interface LifeRpgPanelProps {
  theme?: LifeRpgThemeMode;
  className?: string;
}

export interface LifeProgressGridProps {
  profile: RpgProfileData;
  theme: LifeRpgThemeMode;
  now?: Date;
}

export interface BadgeCabinetProps {
  badges: RpgBadge[];
  radar: RadarDimension[];
  dailyQuests: DailyMicroQuest[];
  theme: LifeRpgThemeMode;
  onToggleQuest: (questId: string) => void;
  togglingQuestId?: string | null;
}

export interface WeeklyChronicleReaderProps {
  chronicle: WeeklyChronicleData;
  profile: RpgProfileData;
  theme: LifeRpgThemeMode;
  onRefresh?: () => void;
  refreshing?: boolean;
}
