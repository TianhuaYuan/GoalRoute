export type PortabilityPlatform = 'ticktick' | 'notion' | 'todoist' | 'generic';

export type ImportedTaskPriority = '高' | '中' | '低';
export type ImportedTaskStatus = 'TODO' | 'COMPLETED';

export interface CsvFieldMapping {
  sourceColumn: string;
  targetField: string;
  targetLabel: string;
  matched: boolean;
  sampleValue: string;
}

export interface ImportedTaskPreview {
  id: string;
  title: string;
  listName: string;
  dueDate: string | null;
  priority: ImportedTaskPriority;
  status: ImportedTaskStatus;
  plannedMinutes: number;
  tags: string[];
}

export interface CsvImportDryRunResult {
  platform: PortabilityPlatform;
  platformLabel: string;
  confidence: number;
  filename: string;
  totalRows: number;
  importableCount: number;
  skippedCount: number;
  duplicateCount: number;
  warnings: string[];
  fieldMappings: CsvFieldMapping[];
  tasks: ImportedTaskPreview[];
  suggestedGoalTitle: string;
}

export interface CsvImportCommitResult {
  imported: boolean;
  platform: PortabilityPlatform;
  platformLabel: string;
  goalId: string;
  goalTitle: string;
  importedCount: number;
  skippedCount: number;
  importedAt: string;
  message: string;
}

export interface BackupSnapshotStats {
  goals: number;
  tasks: number;
  executionLogs: number;
  reviewCards: number;
  memoryNodes: number;
}

export interface BackupSnapshotPayload {
  goals: Array<Record<string, unknown>>;
  tasks: Array<Record<string, unknown>>;
  executionLogs: Array<Record<string, unknown>>;
  reviewCards: Array<Record<string, unknown>>;
  memoryNodes: Array<Record<string, unknown>>;
  preferences?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface BackupSnapshotEnvelope {
  schemaVersion: string;
  exportedAt: string;
  app: string;
  checksumAlgorithm: 'SHA-256';
  sha256: string;
  stats: BackupSnapshotStats;
  payload: BackupSnapshotPayload;
}

export interface BackupExportResult {
  filename: string;
  sha256: string;
  byteSize: number;
  exportedAt: string;
  stats: BackupSnapshotStats;
  rawJson: string;
  envelope: BackupSnapshotEnvelope;
}

export type BackupVerifyStatus = 'verified' | 'tampered' | 'invalid_format';

export interface BackupVerifyResult {
  valid: boolean;
  status: BackupVerifyStatus;
  filename: string;
  declaredSha256: string | null;
  computedSha256: string | null;
  exportedAt: string | null;
  schemaVersion: string | null;
  stats: BackupSnapshotStats | null;
  summary: string;
  detail: string;
}

export type AuditCheckStatus = 'pass' | 'warn' | 'fail';

export interface SystemAuditCheck {
  id: string;
  title: string;
  category: string;
  status: AuditCheckStatus;
  metric: string;
  detail: string;
  recommendation?: string;
}

export interface SystemAuditResult {
  score: number;
  grade: 'excellent' | 'good' | 'attention';
  auditedAt: string;
  summary: string;
  checks: SystemAuditCheck[];
}

export interface PortabilityApiResult<T> {
  data: T;
  source: 'api' | 'local';
}

export interface ImportCsvPortabilityParams {
  csvContent: string;
  filename?: string;
  platformHint?: PortabilityPlatform;
  dryRun: boolean;
  targetGoalTitle?: string;
}

export interface VerifyPortabilityBackupParams {
  rawJson: string;
  filename?: string;
}

export interface PortabilityCenterPanelProps {
  className?: string;
  onDataMutated?: (detail: { importedCount: number; platform: PortabilityPlatform }) => void;
  onReplayOnboarding?: () => void;
  onOpenShortcuts?: () => void;
}

export interface ShortcutItem {
  id: string;
  keys: string[];
  label: string;
  description: string;
  category: 'command' | 'navigation' | 'workspace';
}

export interface ShortcutAtlasModalProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  enableGlobalHotkey?: boolean;
  onTriggerShortcut?: (shortcutId: string) => void;
  className?: string;
}

export interface OnboardingTourStep {
  id: string;
  stepNumber: number;
  spaceLabel: string;
  title: string;
  subtitle: string;
  summary: string;
  highlights: string[];
  shortcutHint?: string[];
  durationLabel: string;
}

export interface OnboardingTourOverlayProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  autoStart?: boolean;
  storageKey?: string;
  onComplete?: () => void;
  onSkip?: () => void;
  onJumpSpace?: (spaceId: string) => void;
  className?: string;
}
