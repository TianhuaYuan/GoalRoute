export type FocusThemeMode = 'dark' | 'light';

export type FocusStationTab = 'pod' | 'atlas' | 'ecosystem';

export type FocusPresetMinutes = 5 | 25 | 45;

export type AmbientSoundKind = 'off' | 'rain' | 'white';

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

export interface WeeklyBriefData {
  weekLabel: string;
  generatedAt: string;
  totalFocusMinutes: number;
  completedSessions: number;
  completedTasks: number;
  streakDays: number;
  topFocusWindow: string;
  highlights: string[];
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
  source: 'api' | 'demo';
  notice?: string;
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
  source: 'api' | 'demo';
  notice?: string;
}

export interface CalendarExportResult {
  filename: string;
  eventCount: number;
  source: 'api' | 'demo';
  icsContent: string;
  notice?: string;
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
