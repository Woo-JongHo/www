/**
 * @architecture arch.development.artifacts
 * @implements RESP-DEVELOPMENT-ARTIFACTS
 */
export const ARTIFACT_CHECKS = {
  spec: ["purpose", "journeys", "boundaries", "outcomes"],
  consistency: ["coverage", "alignment", "terminology"],
} as const;
export type ArtifactKind = keyof typeof ARTIFACT_CHECKS;
export interface ArtifactReference { path: string; line: number }
export interface ArtifactCheck {
  id: string;
  result: "satisfied" | "finding" | "not_applicable";
  reason: string;
  references: ArtifactReference[];
}
export interface ArtifactReview {
  id: string;
  version: 1;
  kind: ArtifactKind;
  depth: "brief" | "full";
  summary: string;
  reviewedAt: string;
  digest: string;
  checks: ArtifactCheck[];
  coverage: { criterionId: string; tasks: ArtifactReference[] }[];
}
