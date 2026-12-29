/**
 * @architecture arch.development.records.protocol
 * @implements RESP-DEVELOPMENT-RECORDS-PROTOCOL
 */
function verificationTime(value: unknown): number {
  return typeof value === "string" ? Date.parse(value) : NaN;
}

export function currentVerifications<T extends { startedAt: unknown }>(
  verifications: readonly T[], continuation?: { verificationStart?: unknown; authorizedAt: unknown },
): T[] {
  const eligible = !continuation
    ? verifications
    : typeof continuation.verificationStart === "number"
      ? verifications.slice(continuation.verificationStart)
      : verifications.filter(attempt => verificationTime(attempt.startedAt) >= verificationTime(continuation.authorizedAt));
  return eligible.filter(attempt => Number.isFinite(verificationTime(attempt.startedAt)))
    .sort((left, right) => verificationTime(left.startedAt) - verificationTime(right.startedAt));
}

/** 시작 시각이 같은 후보는 순서를 입증할 수 없어 모두 검사한다. */
export function latestVerificationGroup<T extends { startedAt: unknown }>(chronological: readonly T[]): T[] {
  const latest = chronological.at(-1);
  return latest ? chronological.filter(attempt => verificationTime(attempt.startedAt) === verificationTime(latest.startedAt)) : [];
}
