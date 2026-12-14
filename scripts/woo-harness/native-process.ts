import { promises as fs } from "node:fs";
import path from "node:path";
import { createCodexInvocation, spawnCodex, waitForCodex } from "../workflow/adapters/codex.ts";
import { fixedChildEnvironment } from "./environment.ts";

/** Native와 그 자식은 독립 프로세스 그룹에서 시간 상한과 원문 영수증을 갖는다. */
async function main(): Promise<void> {
  const file = process.argv[2];
  if (!file || !path.isAbsolute(file)) throw new Error("Native 실행 설정 경로가 필요합니다.");
  const directory = await fs.realpath(path.dirname(file));
  if (file !== path.join(directory, "native-config.json") || !/^native-[a-f0-9-]{36}$/.test(path.basename(directory))) throw new Error("Native 실행 설정 위치가 다릅니다.");
  const value: unknown = JSON.parse(await fs.readFile(file, "utf8"));
  if (!value || typeof value !== "object" || Array.isArray(value) || !("candidate" in value) || typeof value.candidate !== "string"
    || !("instruction" in value) || typeof value.instruction !== "string" || !value.instruction.trim()
    || !("request" in value) || typeof value.request !== "string" || !value.request.trim()
    || !("readOnly" in value) || typeof value.readOnly !== "boolean"
    || !("fixedEnvironment" in value) || typeof value.fixedEnvironment !== "boolean"
    || !("deadline" in value) || typeof value.deadline !== "number" || !Number.isSafeInteger(value.deadline)
    || !("nodePath" in value) || typeof value.nodePath !== "string") throw new Error("Native 실행 설정 형식이 잘못됐습니다.");
  const candidate = await fs.realpath(value.candidate);
  if (candidate !== path.join(path.dirname(directory), "candidate")) throw new Error("Native 작업 사본 위치가 다릅니다.");
  if (Date.now() >= value.deadline) throw new Error("Native 시작 전 시간 예산이 소진됐습니다.");
  const timer = setTimeout(() => { try { process.kill(-process.pid, "SIGKILL"); } catch { process.exit(124); } }, Math.min(2_147_483_647, Math.max(1, value.deadline - Date.now())));
  let child: ReturnType<typeof spawnCodex> | undefined;
  try {
    const base = createCodexInvocation({ repo: candidate, systemPrompt: value.instruction, request: value.request, sandbox: value.readOnly ? "read-only" : "workspace-write" });
    const invocation = { ...base, args: [...base.args.slice(0, -1), "--ignore-user-config", "--skip-git-repo-check", "--output-schema", path.join(directory, "response-schema.json"), "-"] };
    child = spawnCodex(invocation, { cwd: candidate, outputDirectory: directory, captureOutput: true, env: { ...(value.fixedEnvironment ? fixedChildEnvironment(candidate) : { CODEX_TOOL_CALL_ID: "" }), NODE_PATH: value.nodePath } });
    const result = await waitForCodex(child, { captureOutput: true, outputDirectory: directory });
    const logs = result.rawOutputTruncated ? undefined : result.outputFiles;
    const ok = result.ok && logs !== undefined;
    const receipt = { version: 2, ok, outcome: result.ok && !ok ? "output_error" : result.outcome,
      stdout: logs?.stdout.path ?? null, stderr: logs?.stderr.path ?? null,
      stdoutDigest: logs?.stdout.digest ?? null, stderrDigest: logs?.stderr.digest ?? null };
    const handle = await fs.open(path.join(directory, "native-receipt.tmp"), "wx", 0o600);
    try { await handle.writeFile(`${JSON.stringify(receipt)}\n`); await handle.sync(); }
    finally { await handle.close(); }
    await fs.rename(path.join(directory, "native-receipt.tmp"), path.join(directory, "native-receipt.json"));
  } finally {
    clearTimeout(timer);
    if (child?.pid !== undefined && child.exitCode === null && child.signalCode === null) {
      try { process.kill(-process.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
    }
  }
}

main().catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
