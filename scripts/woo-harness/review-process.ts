import { promises as fs } from "node:fs";
import path from "node:path";
import { performReview } from "./review.ts";

/** 검토 core는 독립 사본에서만 실행하고 결과를 원자적으로 회수한다. */
async function main(): Promise<void> {
  const configPath = process.argv[2];
  if (!configPath || !path.isAbsolute(configPath)) throw new Error("검토 실행 설정 경로가 필요합니다.");
  const directory = await fs.realpath(path.dirname(configPath));
  if (configPath !== path.join(directory, "config.json")) throw new Error("검토 실행 설정 위치가 다릅니다.");
  const config: unknown = JSON.parse(await fs.readFile(configPath, "utf8"));
  if (!config || typeof config !== "object" || Array.isArray(config) || !("deadline" in config) || typeof config.deadline !== "number" || !Number.isSafeInteger(config.deadline)) throw new Error("검토 시간 예산이 올바르지 않습니다.");
  if (Date.now() >= config.deadline) throw new Error("검토 시간 예산이 소진됐습니다.");
  const timer = setTimeout(() => { try { process.kill(-process.pid, "SIGKILL"); } catch { process.exit(124); } }, Math.min(2_147_483_647, config.deadline - Date.now()));
  let review;
  try { review = await performReview(directory); }
  finally { clearTimeout(timer); }
  const temporary = path.join(directory, "result.tmp");
  const handle = await fs.open(temporary, "wx", 0o600);
  try { await handle.writeFile(`${JSON.stringify(review)}\n`); await handle.sync(); }
  finally { await handle.close(); }
  await fs.rename(temporary, path.join(directory, "result.json"));
}

main().catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
