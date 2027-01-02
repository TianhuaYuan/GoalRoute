export type ChinaHubThemeMode = 'dark' | 'light';

export type ChinaHubSectionId = 'all' | 'bilibili' | 'clipper' | 'push-radar' | 'mcp';

// ---------------------------------------------------------------------------
// 1. B站网课导入（POST /api/v1/importers/bilibili/parse）
// ---------------------------------------------------------------------------

export interface BilibiliQuickExample {
  id: string;
  label: string;
  bvid: string;
  url: string;
  hint: string;
}

export interface BilibiliParseRequest {
  urlOrBvid: string;
  weeklyAvailableMinutes: number;
  applyCognitiveCalibration: boolean;
  createGoal: boolean;
}

export interface BilibiliCourseTaskPreview {
  id: string;
  title: string;
  estimatedMinutes: number;
}

export interface BilibiliCourseStage {
  id: string;
  title: string;
  episodeRange?: string;
  episodeCount: number;
  rawMinutes: number;
  calibratedMinutes: number;
  tasks: BilibiliCourseTaskPreview[];
}

export interface BilibiliParseResponse {
  bvid: string;
  title: string;
  author: string;
  source: 'bilibili_live' | 'offline_fallback';
  episodeCount: number;
  rawTotalMinutes: number;
  calibratedTotalMinutes: number;
  optimismRatio: number;
  estimatedWeeks: number;
  weeklyAvailableMinutes: number;
  applyCognitiveCalibration: boolean;
  stages: BilibiliCourseStage[];
  goalId: string | null;
  createdGoalTitle?: string;
  message?: string;
}

// ---------------------------------------------------------------------------
// 2. 网页剪藏（POST /api/v1/importers/url-clip）
// ---------------------------------------------------------------------------

export type UrlClipMode = 'goal_draft' | 'flashcards';

export interface UrlClipRequest {
  url?: string;
  rawText?: string;
  mode: UrlClipMode;
  goalId?: string | null;
  createGoal?: boolean;
}

export interface ClippedActionStep {
  id: string;
  title: string;
  estimatedMinutes: number;
  stageLabel?: string;
}

export interface ClippedFlashcard {
  id: string;
  front: string;
  back: string;
}

export interface UrlClipResponse {
  title: string;
  sourceUrl: string | null;
  source: 'web_live' | 'raw_text' | 'offline_fallback';
  mode: UrlClipMode;
  summary: string;
  actionSteps: ClippedActionStep[];
  flashcards: ClippedFlashcard[];
  savedCount: number;
  goalId: string | null;
  message?: string;
}

// ---------------------------------------------------------------------------
// 3. 手机与团队 5 通道实时推送（POST /api/v1/channels/push/test）
// ---------------------------------------------------------------------------

export type ChinaPushChannel = 'bark' | 'wecom' | 'serverchan' | 'feishu' | 'dingtalk';

export interface ChinaPushTestRequest {
  channel: ChinaPushChannel;
  endpointOrKey: string;
  title: string;
  body: string;
}

export interface ChinaPushTestResponse {
  ok: boolean;
  channel: ChinaPushChannel;
  latencyMs: number;
  httpStatus: number;
  message: string;
  sentAt: string;
}

// ---------------------------------------------------------------------------
// 4. 开发者学习与代码雷达（力扣中国 & Gitee 码云）
// ---------------------------------------------------------------------------

export type DevRadarPlatform = 'leetcode-cn' | 'gitee';

export interface DevRadarPullRequest {
  username: string;
  goalId?: string | null;
}

export interface DevRadarRecord {
  recordId: string;
  source: 'leetcode' | 'gitee';
  title: string;
  summary: string;
  observedMinutes: number;
  status: 'PENDING' | 'CONFIRMED' | 'DISMISSED';
  createdAt: string;
  repo?: string;
  difficulty?: 'easy' | 'medium' | 'hard';
}

export interface LeetCodeDifficultyStats {
  easy: number;
  medium: number;
  hard: number;
  total: number;
}

export interface DevRadarPullResponse {
  platform: DevRadarPlatform;
  source: 'leetcode_cn_live' | 'gitee_live' | 'offline_fallback';
  username: string;
  pulledCount: number;
  records: DevRadarRecord[];
  difficultyStats?: LeetCodeDifficultyStats;
  pulledAt: string;
  message?: string;
}

// ---------------------------------------------------------------------------
// 5. 魔搭 ModelScope MCP 预设与国产模型接口速览
// ---------------------------------------------------------------------------

export interface ChinaMcpPreset {
  id: string;
  name: string;
  description: string;
  endpointUrl: string;
  protocol: string;
  category: string;
  authHeaderName?: string | null;
  setupHint?: string;
  tags: string[];
  featured?: boolean;
}

export interface ChinaLlmProviderPreset {
  id: string;
  name: string;
  baseUrl: string;
  recommendedModels: string[];
  note?: string;
}

export interface ChinaPresetsResponse {
  mcpPresets: ChinaMcpPreset[];
  llmProviders: ChinaLlmProviderPreset[];
}

export interface ImportMcpServerRequest {
  name: string;
  endpointUrl: string;
  authHeaderName?: string | null;
  enabled?: boolean;
}

export interface ImportedMcpServer {
  serverId: string;
  name: string;
  endpointUrl: string;
  lastStatus: string;
  enabled: boolean;
}

// ---------------------------------------------------------------------------
// 组件 Props
// ---------------------------------------------------------------------------

export interface BilibiliCourseImporterProps {
  onGoalCreated?: (goalId: string, title: string) => void;
  className?: string;
}

export interface WebClipperCardProps {
  goalId?: string;
  onDataCommitted?: (mode: UrlClipMode, result: UrlClipResponse) => void;
  className?: string;
}

export interface ChinaPushAndDevRadarPanelProps {
  goalId?: string;
  className?: string;
}

export interface ChinaMcpPresetGalleryProps {
  onServerImported?: (server: ImportedMcpServer) => void;
  className?: string;
}

export interface ChinaConnectorsHubProps {
  goalId?: string;
  theme?: ChinaHubThemeMode;
  className?: string;
}
