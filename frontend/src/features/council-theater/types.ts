export type CouncilMode = 'balanced' | 'debate' | 'rescue';

export type ExpertId = 'architect' | 'critic' | 'coach' | 'actuary';

export type CouncilActionType = 'keep' | 'defer' | 'split_5min' | 'focus_now';

export interface CouncilExpertDto {
  id: ExpertId;
  name: string;
  role: string;
  stance: string;
  confidence: number;
}

export interface CouncilRoundDto {
  round: 1 | 2;
  speakerId: ExpertId;
  speakerName: string;
  targetId: ExpertId | null;
  claim: string;
  evidence: string;
  stanceTag: string;
}

export interface CouncilRadarDto {
  axes: string[];
  scores: number[];
}

export interface CouncilActionItemDto {
  title: string;
  actionType: CouncilActionType;
  taskId: string | null;
  deltaDays: number;
  minutes: number;
}

export interface CouncilConsensusDto {
  headline: string;
  rationale: string;
  actionItems: CouncilActionItemDto[];
}

export interface CouncilDeliberateRequestDto {
  topic: string;
  goalId?: string | null;
  mode?: CouncilMode;
  weeklyBudgetMinutes?: number | null;
}

export interface CouncilDeliberateResponseDto {
  sessionId: string;
  topic: string;
  goalId: string | null;
  durationMs: number;
  experts: CouncilExpertDto[];
  rounds: CouncilRoundDto[];
  radar: CouncilRadarDto;
  consensus: CouncilConsensusDto;
}

export interface CouncilToProposalRequestDto {
  goalId: string | null;
  headline: string;
  actionItems: CouncilActionItemDto[];
}

export interface CouncilToProposalResponseDto {
  proposalId: string;
  goalId: string | null;
  status: string;
  headline: string;
  createdAt?: string;
  summary?: string;
}

export type CouncilToProposalRequest = CouncilToProposalRequestDto;
export type CouncilToProposalResponse = CouncilToProposalResponseDto;

export interface CouncilApiResult<T> {
  data: T;
  source: 'api' | 'local';
}

export interface CouncilTheaterPanelProps {
  initialTopic?: string;
  autoStart?: boolean;
  goalId?: string | null;
  weeklyBudgetMinutes?: number | null;
  dark?: boolean;
  compact?: boolean;
  onProposalCreated?: (result: {
    proposalId: string;
    goalId: string | null;
    headline: string;
  }) => void;
  onReviewProposal?: (proposalId: string, goalId?: string | null) => void;
  onClose?: () => void;
}
