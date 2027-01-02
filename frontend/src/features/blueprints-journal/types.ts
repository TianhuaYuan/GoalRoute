export * from './journalTypes';

export type BlueprintCategory = 'all' | 'academic' | 'career' | 'certification' | 'vitality';

export type BlueprintCategoryValue = Exclude<BlueprintCategory, 'all'>;

export type BlueprintIconKey =
  | 'graduation-cap'
  | 'sigma'
  | 'book-open'
  | 'briefcase'
  | 'bot'
  | 'server'
  | 'languages'
  | 'award'
  | 'brain'
  | 'footprints';

export type BlueprintAccentTone = 'amber' | 'ai' | 'emerald' | 'cyan' | 'rose';

export interface BlueprintCategoryMeta {
  key: BlueprintCategory;
  label: string;
  description: string;
}

export interface BlueprintTaskItem {
  id: string;
  title: string;
  estimatedMinutes: number;
  deliverable: string;
}

export interface BlueprintStageItem {
  id: string;
  order: number;
  title: string;
  summary: string;
  tasks: BlueprintTaskItem[];
}

export interface BlueprintFlashcardSample {
  id: string;
  prompt: string;
  answer: string;
  tag: string;
}

export interface BlueprintTemplate {
  slug: string;
  title: string;
  subtitle: string;
  summary: string;
  category: BlueprintCategoryValue;
  categoryLabel: string;
  audience: string;
  outcome: string;
  iconKey: BlueprintIconKey;
  tone: BlueprintAccentTone;
  totalEstimatedMinutes: number;
  defaultWeeklyMinutes: number;
  minWeeklyMinutes: number;
  maxWeeklyMinutes: number;
  flashcardDeckCount: number;
  flashcardSamples: BlueprintFlashcardSample[];
  tags: string[];
  stages: BlueprintStageItem[];
}

export interface BlueprintPaceEstimate {
  weeks: number;
  exactWeeks: number;
  dailyAvgMinutes: number;
  paceLabel: string;
}

export interface BlueprintListQuery {
  category?: BlueprintCategory;
  query?: string;
}

export interface BlueprintListResult {
  items: BlueprintTemplate[];
  total: number;
  source: 'api' | 'local';
  notice?: string;
}

export interface InstallBlueprintPayload {
  weeklyMinutes: number;
  importFlashcards: boolean;
  startDate?: string;
}

export interface InstallBlueprintResult {
  goalId: string;
  slug: string;
  title: string;
  weeklyMinutes: number;
  estimatedWeeks: number;
  stageCount: number;
  taskCount: number;
  importedFlashcardCount: number;
  persistedVia: 'api' | 'local';
  installedAt: string;
}

export interface BlueprintMarketModalProps {
  open: boolean;
  onClose?: () => void;
  onOpenChange?: (open: boolean) => void;
  onInstalled?: (goalId: string, result: InstallBlueprintResult) => void;
  initialCategory?: BlueprintCategory;
  initialSlug?: string;
  inline?: boolean;
  className?: string;
}
