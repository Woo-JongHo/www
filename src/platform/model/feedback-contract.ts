/**
 * @moduleApi
 * @architecture arch.native.protocol
 * @implements RESP-NATIVE-PROTOCOL
 */
export interface FeedbackSettings {
  host: string;
  checkout: string;
}

export type FeedbackStage = "queued" | "running" | "review" | "ready" | "installing" | "installed" | "blocked" | "rejected";

export interface FeedbackJob {
  id: string;
  threadId: string;
  request: string;
  stage: FeedbackStage;
  message: string;
  workId?: string;
  candidateSha?: string;
  report?: string;
  runUrl?: string;
}

export interface FeedbackSnapshot {
  settings: FeedbackSettings | null;
  jobs: FeedbackJob[];
}

export interface FeedbackApi {
  status(sessionId: string): Promise<FeedbackSnapshot>;
  configure(settings: FeedbackSettings | null): Promise<void>;
  readiness(sessionId: string, ready: boolean): Promise<void>;
  submit(sessionId: string, text: string): Promise<void>;
  decide(sessionId: string, id: string, candidateSha: string, accepted: boolean): Promise<void>;
  openReport(sessionId: string, id: string): Promise<void>;
}
