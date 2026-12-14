import { spawn } from "node:child_process";

/** 별도 프로세스 그룹을 시간 상한에서 종료해 부모 중단 뒤에도 검사가 남지 않게 한다. */
async function main(): Promise<void> {
  const deadline = Number(process.argv[2]);
  const command = process.argv[3];
  const args = process.argv.slice(4);
  if (!Number.isSafeInteger(deadline) || !command || command.includes("\0") || args.some(arg => arg.includes("\0"))) throw new Error("감시할 실행과 시간 상한이 올바르지 않습니다.");
  if (Date.now() >= deadline) throw new Error("실행 전 시간 예산이 소진됐습니다.");
  const timer = setTimeout(() => {
    try { process.kill(-process.pid, "SIGKILL"); } catch { process.exit(124); }
  }, Math.min(2_147_483_647, Math.max(1, deadline - Date.now())));
  try {
    const child = spawn(command, args, { shell: false, stdio: "inherit" });
    const result = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", (code, signal) => resolve({ code, signal }));
    });
    process.exitCode = result.signal ? 128 : result.code ?? 1;
  } finally { clearTimeout(timer); }
}

main().catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
