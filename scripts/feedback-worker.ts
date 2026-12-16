/**
 * @architecture arch.development.authoring
 * @implements RESP-DEVELOPMENT-AUTHORING
 */
import { blockedReport, parseFeedbackOptions, runFeedback, type FeedbackEvent, type FeedbackOptions } from "./workflow/feedback-runner.ts";

async function readInput(): Promise<unknown> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    const value = Buffer.from(chunk);
    bytes += value.length;
    if (bytes > 65_536) throw new Error("피드백 입력은 64 KiB 이하여야 합니다.");
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

const output = (event: FeedbackEvent) => process.stdout.write(`${JSON.stringify(event)}\n`);

let options: FeedbackOptions | undefined;
try {
  options = parseFeedbackOptions(await readInput());
  const result = await runFeedback(options, { emit: output });
  if (result.stage === "blocked") process.exitCode = 1;
  if (result.stage === "approval") process.exitCode = 2;
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  const reportPath = options
    ? await blockedReport(options.repo, options.requestId, options.request, message).catch(() => undefined)
    : undefined;
  output({ stage: "blocked", message, ...(reportPath ? { reportPath } : {}), requiresApproval: true });
  process.exitCode = 1;
}
