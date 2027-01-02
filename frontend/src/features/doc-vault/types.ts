export type DocVaultThemeMode = 'dark' | 'light';

// ---------------------------------------------------------------------------
// 1. 中国法定节假日与调休引擎：GET /api/v1/calendar/china-holidays
// ---------------------------------------------------------------------------

export interface ChinaHolidayDay {
  date: string;
  name: string;
  isOffDay: boolean;
}

export interface ChinaHolidayUpcoming {
  name: string;
  startDate: string;
  endDate: string;
  daysUntil: number;
  durationDays: number;
  adjustedWorkdays: string[];
  advice: string;
  isOngoing?: boolean;
}

export interface ChinaHolidaysResponse {
  year: number;
  source: string;
  days: ChinaHolidayDay[];
  upcoming: ChinaHolidayUpcoming[];
}

// ---------------------------------------------------------------------------
// 2. 文档秒变计划与 PageIndex 树：POST /api/v1/vault/import-document
// ---------------------------------------------------------------------------

export interface ImportDocumentRequest {
  filename: string;
  contentBase64?: string | null;
  rawText?: string | null;
  weeklyAvailableMinutes: number;
  createGoal: boolean;
  saveFlashcardsGoalId?: string | null;
}

export interface PageIndexNode {
  id: string;
  level: number;
  title: string;
  summary: string;
  sectionPath?: string;
  estimatedMinutes?: number;
  children: PageIndexNode[];
}

export interface VaultPlanTask {
  id: string;
  title: string;
  estimatedMinutes: number;
  milestone?: string;
}

export interface VaultPlanStage {
  id: string;
  title: string;
  estimatedMinutes: number;
  summary?: string;
  tasks: VaultPlanTask[];
}

export interface VaultFlashcardDraft {
  id: string;
  front: string;
  back: string;
  sourceSection?: string;
}

export interface ImportDocumentResult {
  title: string;
  filename: string;
  markdown: string;
  wordCount: number;
  totalEstimatedMinutes: number;
  weeklyAvailableMinutes: number;
  outline: PageIndexNode[];
  stages: VaultPlanStage[];
  flashcards: VaultFlashcardDraft[];
  createdGoalId?: string | null;
  savedFlashcardsCount?: number;
  message?: string;
}

// ---------------------------------------------------------------------------
// 3. Obsidian / 思源笔记 & Mermaid 甘特图导出：GET /api/v1/vault/export/obsidian
// ---------------------------------------------------------------------------

export interface ObsidianExportMarkdownResult {
  filename: string;
  markdown: string;
  mermaidGantt: string;
  goalCount?: number;
  taskCount?: number;
  skillCount?: number;
  generatedAt?: string;
}

export interface ObsidianZipDownloadResult {
  filename: string;
  sizeBytes: number;
}

// ---------------------------------------------------------------------------
// 4. Flomo 浮墨灵感推送：POST /api/v1/vault/flomo/push
// ---------------------------------------------------------------------------

export interface FlomoPushRequest {
  webhookUrl: string;
  content: string;
  tags: string[];
}

export interface FlomoPushResult {
  ok: boolean;
  latencyMs: number;
  httpStatus?: number;
  message: string;
  pushedAt: string;
}

// ---------------------------------------------------------------------------
// 5. 一键自动化蓝图：GET /api/v1/vault/automation-blueprints
// ---------------------------------------------------------------------------

export type AutomationBlueprintKey = 'openclaw' | 'cherry_studio' | 'n8n' | 'ios_shortcut';

export interface AutomationBlueprintItem {
  key: AutomationBlueprintKey;
  label: string;
  shortTitle: string;
  description: string;
  filenameHint: string;
  language: 'markdown' | 'json' | 'text';
  steps: string[];
  code: string;
}

export interface AutomationBlueprintsResult {
  origin: string;
  items: AutomationBlueprintItem[];
}

// ---------------------------------------------------------------------------
// 组件 Props
// ---------------------------------------------------------------------------

export interface DocVaultStudioProps {
  goalId?: string;
  theme?: DocVaultThemeMode;
  className?: string;
}

export interface ChinaHolidayStripProps {
  year?: number;
  referenceDate?: string;
  className?: string;
}

export interface DocDropImporterProps {
  goalId?: string;
  onGoalCreated?: (goalId: string, result: ImportDocumentResult) => void;
  onFlashcardsSaved?: (count: number, goalId: string) => void;
  className?: string;
}

export interface ObsidianExportCardProps {
  goalId?: string;
  className?: string;
}

export interface AutomationBlueprintsCardProps {
  className?: string;
}
