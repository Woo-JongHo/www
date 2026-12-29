/**
 * @moduleApi
 * @architecture arch.development.records.state
 * @implements RESP-DEVELOPMENT-RECORDS-STATE
 */
const requiredCompletionGuards = [
  "rule.criteria-current",
  "rule.review-current",
  "rule.report-current",
  "rule.source-stable",
  "rule.unit-acceptance",
];

export function missingCompletionGuards(guards: readonly unknown[]): string[] {
  return requiredCompletionGuards.filter(guard => !guards.includes(guard));
}
