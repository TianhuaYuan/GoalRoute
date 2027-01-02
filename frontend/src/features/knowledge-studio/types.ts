export type DojoStyleMode = 'podcast_duo' | 'feynman_coach';

export type PodcastSpeakerKey = 'host_a' | 'host_b';

export type PodcastPlaybackRate = 0.9 | 1.0 | 1.25 | 1.5;

export type DojoCitationType = 'task' | 'log' | 'source';

export interface DojoGoalOption {
  id: string;
  title: string;
  category?: string;
  stageCount?: number;
}

export interface DojoConcept {
  id: string;
  label: string;
  stageTitle: string;
  mastery: number;
  summary: string;
  sourceRef: string;
  relatedIds: string[];
}

export interface DojoEdge {
  source: string;
  target: string;
  label: string;
}

export interface PodcastTurn {
  index: number;
  speaker: PodcastSpeakerKey;
  speakerName: string;
  text: string;
  durationSec: number;
  conceptId: string;
}

export interface FeynmanQuizItem {
  quizId: string;
  question: string;
  options: string[];
  answerIndex: number;
  explanation: string;
  front: string;
  back: string;
}

export interface DojoSynthesizeRequest {
  sourceText: string;
  focusTaskId: string | null;
  style: DojoStyleMode;
}

export interface DojoSynthesizeResponse {
  goalId: string;
  goalTitle: string;
  generatedAt: string;
  concepts: DojoConcept[];
  edges: DojoEdge[];
  podcastScript: PodcastTurn[];
  quizItems: FeynmanQuizItem[];
  studyBrief: string;
}

export interface DojoCitation {
  label: string;
  excerpt: string;
  type: DojoCitationType;
}

export interface DojoFlashcardDraft {
  front: string;
  back: string;
}

export interface DojoAskRequest {
  question: string;
  sourceText: string;
}

export interface DojoAskResponse {
  answer: string;
  citations: DojoCitation[];
  suggestedFlashcard: DojoFlashcardDraft;
}

export interface DojoSaveSm2Request {
  goalId: string;
  taskId: string | null;
  cards: DojoFlashcardDraft[];
}

export interface DojoSaveSm2Response {
  savedCount: number;
  cardIds: string[];
}

export interface DojoRequestMeta<T> {
  data: T;
  fromFallback: boolean;
}

export interface PodcastJumpRequest {
  turnIndex: number;
  nonce: number;
}

export interface KnowledgeDojoPanelProps {
  goalId?: string | null;
  goalTitle?: string | null;
  goals?: DojoGoalOption[];
  focusTaskId?: string | null;
  onGoalChange?: (goalId: string) => void;
  onCardsSaved?: (result: DojoSaveSm2Response) => void;
  className?: string;
}

export interface ConceptMapCanvasProps {
  concepts: DojoConcept[];
  edges: DojoEdge[];
  selectedConceptId: string | null;
  highlightedConceptId: string | null;
  podcastPlaying?: boolean;
  onSelectConcept: (conceptId: string) => void;
  onPlayConceptInPodcast?: (conceptId: string) => void;
  conceptTurnIndexMap?: Record<string, number>;
}

export interface PodcastPlayerCardProps {
  goalTitle: string;
  script: PodcastTurn[];
  concepts: DojoConcept[];
  jumpRequest?: PodcastJumpRequest | null;
  onActiveConceptChange: (conceptId: string | null) => void;
  onPlayingChange?: (playing: boolean) => void;
}

export interface GroundedAskCardProps {
  goalId: string;
  goalTitle: string;
  sourceText: string;
  concepts: DojoConcept[];
  onCardsSaved?: (result: DojoSaveSm2Response) => void;
}

export interface FeynmanQuizCardProps {
  goalId: string;
  focusTaskId?: string | null;
  quizItems: FeynmanQuizItem[];
  onCardsSaved?: (result: DojoSaveSm2Response) => void;
}
