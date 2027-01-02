export type ShowcaseThemeMode = 'dark' | 'light';

export type LoopNodeIconName =
  | 'target'
  | 'cpu'
  | 'message'
  | 'activity'
  | 'moon'
  | 'sparkles';

export type LoopNodeGemTone =
  | 'amber'
  | 'indigo'
  | 'emerald'
  | 'blue'
  | 'rose'
  | 'gold';

export type ProductStageSceneId =
  | 'assistant'
  | 'sandbox'
  | 'podcast'
  | 'roundtable'
  | 'ecosystem';

export interface LoopNodeItem {
  id: string;
  step: string;
  stageLabel?: string;
  title: string;
  subtitle: string;
  takeaway?: string;
  gemTone?: LoopNodeGemTone;
  upstreamTrigger: string;
  nodeDecision: string;
  downstreamEffect: string;
  techDetail: string;
  iconName: LoopNodeIconName;
}

export interface AbCaseItem {
  id: string;
  category: string;
  scenarioTitle: string;
  scenarioPrompt: string;
  baselineFailureTitle: string;
  baselineFailureDetail: string;
  baselineMetric: string;
  goalRouteGuardrailTitle: string;
  goalRouteGuardrailDetail: string;
  goalRouteSolveMs: number;
  guardrailName: string;
  techDetail: string;
}

export interface AbDimensionScore {
  dimension: string;
  baselineScore: number;
  goalRouteScore: number;
  deltaLabel: string;
}

export interface AbBenchmarkResponse {
  source: 'live-api' | 'offline-fallback';
  runId: string;
  totalSolveMs: number;
  guardrailsPassed: number;
  guardrailsTotal: number;
  cases: AbCaseItem[];
  dimensions: AbDimensionScore[];
}

export interface VoiceCapturedAction {
  id: string;
  goalTitle: string;
  goalDomain: string;
  actionTitle: string;
  estimatedMinutes: number;
  suggestedSlot: string;
  constraintNote: string;
  selected?: boolean;
}

export interface VoiceCaptureResponse {
  source: 'live-api' | 'offline-fallback';
  transcript: string;
  summary: string;
  parseLatencyMs: number;
  actions: VoiceCapturedAction[];
  techDetail: string;
}
