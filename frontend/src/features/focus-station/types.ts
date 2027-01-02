export type FocusThemeMode = 'dark' | 'light';

export type FocusStationTab = 'pod' | 'atlas' | 'ecosystem';

export type FocusPresetMinutes = 5 | 25 | 45;

export type AmbientSoundKind = 'off' | 'rain' | 'white' | 'cafe';

export interface FocusMicroStep {
  id: string;
  title: string;
  estimatedMinutes: number;
  done: boolean;
}

export interface FocusSessionRecord {
  id: string;
  taskId: string;
  taskTitle: string;
  goalTitle: string;
  presetMinutes: FocusPresetMinutes;
  actualMinutes: number;
  moodTag: string;
  frictionTag: string;
  completedStepCount: number;
  totalStepCount: number;
  note?: string;
  recordedAt: string;
  persistedVia: 'api' | 'local';
}

export type FocusExecutionLogPayload = Omit<
  FocusSessionRecord,
  'id' | 'recordedAt' | 'persistedVia'
>;

export interface SankeyNodeItem {
  name: string;
  depth?: number;
  category?: 'goal' | 'stage' | 'outcome';
}

export interface SankeyLinkItem {
  source: string;
  target: string;
  value: number;
}

export interface FocusHeatmapDay {
  date: string;
  minutes: number;
  sessions: number;
}

export interface WeeklyBriefMetrics {
  totalPlannedMinutes: number;
  totalActualMinutes: number;
  completedTasks: number;
  blockedTasks: number;
  optimismRatio: number;
  streakDays: number;
}

export interface WeeklyBriefData {
  weekLabel: string;
  periodLabel: string;
  generatedAt: string;
  totalFocusMinutes: number;
  totalPlannedMinutes: number;
  completedSessions: number;
  completedTasks: number;
  blockedTasks: number;
  optimismRatio: number;
  streakDays: number;
  topFocusWindow: string;
  highlights: string[];
  risks: string[];
  nextWeekFocus: string[];
  sankey: {
    nodes: SankeyNodeItem[];
    links: SankeyLinkItem[];
  };
  heatmap: FocusHeatmapDay[];
  markdown: string;
}

export interface WeeklyBriefResult {
  data: WeeklyBriefData;
  source: 'api' | 'empty';
  notice?: string;
}

export interface UpcomingGoalOption {
  id: string;
  title: string;
  category?: string;
  taskCount: number;
  completedTaskCount: number;
  progressPercent: number;
}

export interface UpcomingScheduleItem {
  id: string;
  taskId: string;
  goalId: string;
  goalTitle: string;
  stageTitle?: string;
  title: string;
  status: string;
  dueDate?: string | null;
  dayLabel: string;
  timeRange: string;
  durationMinutes: number;
  priority?: string;
}

export interface UpcomingScheduleResult {
  goals: UpcomingGoalOption[];
  items: UpcomingScheduleItem[];
  source: 'api' | 'empty';
  notice?: string;
}

export interface CalendarTokenResult {
  tokenId: string;
  name: string;
  scope: string;
  tokenPrefix: string;
  plainToken: string;
  createdAt?: string;
}

export interface GitHubPulledCommit {
  id: string;
  repo: string;
  sha: string;
  message: string;
  committedAt: string;
  estimatedMinutes: number;
  url?: string;
  inboxStatus: 'pending' | 'confirmed';
}

export interface GitHubPullResult {
  username: string;
  pulledAt: string;
  commits: GitHubPulledCommit[];
  source: 'api' | 'github_live' | 'fallback';
  fetched?: number;
  stagedNew?: number;
  duplicates?: number;
  notice?: string;
}

export interface CalendarExportResult {
  filename: string;
  eventCount: number;
  source: 'api';
  icsContent: string;
  goalIds?: string[];
  notice?: string;
}

export interface GrowthPosterGoalProgress {
  title: string;
  minutes: number;
  completedMinutes: number;
  progressPercent: number;
}

export interface GrowthPosterModalProps {
  open: boolean;
  onClose: () => void;
  brief: WeeklyBriefData;
  initialTheme?: FocusThemeMode;
  goalProgress?: GrowthPosterGoalProgress[];
}

export interface DeepFocusPodProps {
  taskId?: string;
  taskTitle?: string;
  goalTitle?: string;
  initialSteps?: FocusMicroStep[];
  theme?: FocusThemeMode;
  onSessionLogged?: (record: FocusSessionRecord) => void;
  recentSessions?: FocusSessionRecord[];
}

export interface GrowthAtlasPanelProps {
  goalId?: string;
  theme?: FocusThemeMode;
  recentSessions?: FocusSessionRecord[];
  onStartFocusRequest?: () => void;
}

export interface EcosystemSyncPanelProps {
  goalId?: string;
  defaultUsername?: string;
  theme?: FocusThemeMode;
  onCommitsPulled?: (result: GitHubPullResult) => void;
  onCalendarExported?: (result: CalendarExportResult) => void;
}

export interface FocusStationPanelProps {
  goalId?: string;
  goalTitle?: string;
  taskId?: string;
  taskTitle?: string;
  initialSteps?: FocusMicroStep[];
  defaultTab?: FocusStationTab;
  defaultUsername?: string;
  theme?: FocusThemeMode;
  className?: string;
  onSessionLogged?: (record: FocusSessionRecord) => void;
}
