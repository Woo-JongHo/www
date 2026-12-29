import { createHash } from "node:crypto";
import { constants, promises as fs } from "node:fs";
import { fileURLToPath } from "node:url";

/** 재개 프로세스마다 바뀌는 식별자는 자식에서도 같은 값으로 고정한다. */
export const volatileEnvironment = ["_", "PWD", "OLDPWD", "SHLVL", "CODEX_TOOL_CALL_ID", "CODEX_SESSION_ID", "CODEX_THREAD_ID"];

export function fixedChildEnvironment(directory: string): NodeJS.ProcessEnv {
  return { _: "", PWD: directory, OLDPWD: "", SHLVL: "1", CODEX_TOOL_CALL_ID: "", CODEX_SESSION_ID: "", CODEX_THREAD_ID: "" };
}

let cachedRuntime: { key: string; path: string; digest: string } | null = null;

/** 동작 중인 런타임 실행 파일도 식별하며 같은 바이트의 반복 읽기는 피한다. */
export async function runtimeBinaryDigest(executable: string = process.execPath): Promise<{ path: string; digest: string }> {
  const real = await fs.realpath(executable);
  const handle = await fs.open(real, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const before = await handle.stat();
    if (!before.isFile()) throw new Error("런타임 실행 파일이 일반 파일이 아닙니다.");
    const key = JSON.stringify([real, before.dev, before.ino, before.size, before.mtimeMs, before.ctimeMs]);
    if (cachedRuntime?.key === key) return { path: cachedRuntime.path, digest: cachedRuntime.digest };
    const hash = createHash("sha256");
    for await (const chunk of handle.createReadStream({ autoClose: false })) hash.update(chunk);
    const after = await handle.stat();
    if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs) throw new Error("런타임 실행 파일이 확인 중 변경됐습니다.");
    const result = { path: real, digest: hash.digest("hex") };
    cachedRuntime = { key, ...result };
    return result;
  } finally { await handle.close(); }
}

/** 실제 결과 수집·판정·격리·잠금을 구성하는 구현의 바이트를 고정한다. */
export async function evaluatorImplementationDigest(base: string = import.meta.url): Promise<string> {
  const paths = ["./cli.ts", "./environment.ts", "./evaluation.ts", "./watchdog-process.ts", "./native-process.ts", "./review.ts", "./review-process.ts", "./review-provider.ts", "./snapshot.ts", "./state.ts", "./verification.ts",
    "../workflow/lock.ts", "../workflow/evidence.ts", "../workflow/verification-order.ts", "../workflow/github-completion.ts", "../workflow/review.ts", "../workflow/review-app-server.ts", "../workflow/route.ts", "../workflow/schema.ts", "../workflow/reports.ts",
    "../workflow/adapters/gjc.ts", "../workflow/adapters/codex.ts", "../workflow/adapters/windows-command.ts"];
  const contents = await Promise.all(paths.map(async relative => {
    const bytes = await fs.readFile(fileURLToPath(new URL(relative, base)));
    return { path: relative, digest: createHash("sha256").update(bytes).digest("hex") };
  }));
  return createHash("sha256").update(JSON.stringify(contents)).digest("hex");
}
