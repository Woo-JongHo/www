/**
 * @moduleApi
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { execFile, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import type { FeedbackJob, FeedbackSettings, FeedbackSnapshot } from "../../platform/model/feedback-contract";
import { readUpdateBuild } from "../../platform/main/update-bundle.mts";

const exec = promisify(execFile);
const repository = "Woo-JongHo/www";
const shaPattern = /^[0-9a-f]{40}$/;
const jobLimit = 40;
const sshOptions = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10"];
const nodePath = '$PWD/.www/bin:$HOME/.hermes/node/bin:$HOME/.bun/bin:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin';

interface StoredJob extends FeedbackJob {
  requestKey: string;
  baseSha?: string;
  baseDirty?: boolean;
  requiresApproval: boolean;
  approved?: string;
  zipPath?: string;
  zipDigest?: string;
  manifestPath?: string;
  healthFile?: string;
}

interface Options {
  userData: string;
  currentApp: string | null;
  currentBuild: { commit: string; dirty: boolean };
  updater: string;
  canApply(): boolean;
  quit(): void;
}

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" ? value as Record<string, unknown> : {};
}

function plainRequest(value: string): string {
  return value.replace(/```[\s\S]*?```/g, "").split("\n").filter(line => !/^\s*>/.test(line)).join("\n").trim();
}

export function isWwwFeedback(value: string): boolean {
  const request = plainRequest(value);
  return /(?:\bWWW\b|이\s*앱|채팅\s*창|오른쪽\s*패널|이\s*채팅)/i.test(request)
    && /(?:안\s*(?:돼|되|보[여이]|열[려리]|나[와오]|들어[와오]|뜨|떠|넘어[가갔]|바뀌)|않[아는음]|오류|버그|불편|깨져|멈춰|먹통|사라져|고쳐|수정해)/.test(request);
}

export function acceptedFeedbackRequest(channel: "turn:start" | "turn:steer", payload: unknown[], result: unknown) {
  const [threadId, inputOrTurn, steerInput, clientMessageId] = payload;
  const { turnId } = object(result);
  if (typeof threadId !== "string" || typeof turnId !== "string") return null;
  if (channel === "turn:start") {
    return typeof inputOrTurn === "string" ? { threadId, key: threadId + ":" + turnId, input: inputOrTurn } : null;
  }
  if (inputOrTurn !== turnId || typeof steerInput !== "string" || typeof clientMessageId !== "string") return null;
  return { threadId, key: JSON.stringify(["steer", threadId, turnId, clientMessageId]), input: steerInput };
}

function validatedSettings(value: unknown): FeedbackSettings {
  const { host, checkout } = object(value);
  if (typeof host !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,62}$/.test(host)
    || typeof checkout !== "string" || !/^\/(?:[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\/)*[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(checkout)) {
    throw new Error("SSH 호스트 이름과 원격 저장소의 절대 경로를 확인하세요.");
  }
  return { host, checkout };
}

function remoteArtifact(settings: FeedbackSettings, value: unknown, extension: string): string {
  if (typeof value !== "string" || !value.startsWith(settings.checkout + "/.www/")
    || value.split("/").some(part => part === "." || part === "..")
    || /[\u0000-\u001f]/.test(value) || !value.endsWith(extension)) throw new Error("원격 작업의 산출물 경로가 올바르지 않습니다.");
  return value;
}

function nodeEnvironment(): NodeJS.ProcessEnv {
  return { ...process.env, PATH: [process.env.PATH, join(homedir(), ".hermes/node/bin"), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"].filter(Boolean).join(":") };
}

export async function consumeFeedbackOutput(
  lines: AsyncIterable<string>,
  exit: Promise<number | null>,
  consume: (event: Record<string, unknown>) => Promise<void>,
) {
  let terminal: Record<string, unknown> | null = null;
  for await (const line of lines) {
    if (terminal) throw new Error("원격 작업 종료 결과 뒤에 추가 응답이 왔습니다.");
    if (line.length > 64_000) throw new Error("원격 작업 응답이 너무 큽니다.");
    const event = object(JSON.parse(line));
    if (event.stage === "ready" || event.stage === "blocked") terminal = event;
    else await consume(event);
  }
  const code = await exit;
  if (!terminal || (terminal.stage === "ready" && code !== 0)) {
    throw new Error("원격 실행이 완료 상태를 확인하지 못했습니다.");
  }
  await consume(terminal);
}

export function createFeedbackService(options: Options) {
  const root = join(options.userData, "feedback");
  const stateFile = join(root, "state.json");
  const installPath = join(homedir(), "Applications", "WWW.app");
  let settings: FeedbackSettings | null = null;
  let jobs: StoredJob[] = [];
  let working = false;
  let installing = false;
  mkdirSync(root, { recursive: true, mode: 0o700 });
  if (existsSync(stateFile)) {
    try {
      const saved = object(JSON.parse(readFileSync(stateFile, "utf8")));
      settings = saved.settings ? validatedSettings(saved.settings) : null;
      if (Array.isArray(saved.jobs)) jobs = saved.jobs;
      for (const job of jobs) if (job.stage === "running") job.stage = "queued";
    } catch (error) { console.warn("자동 수정 원장 읽기 실패", error); }
  }

  function persist() {
    const temporary = join(root, randomUUID() + ".json");
    writeFileSync(temporary, JSON.stringify({ settings, jobs }), { mode: 0o600, flag: "wx" });
    renameSync(temporary, stateFile);
  }

  function snapshot(threadId: string | null): FeedbackSnapshot {
    return {
      settings,
      jobs: jobs.filter(job => job.threadId === threadId).map(job => ({
        id: job.id, threadId: job.threadId, request: job.request, stage: job.stage,
        message: job.message, workId: job.workId, candidateSha: job.candidateSha,
        report: job.report ? "HTML 보고서" : undefined, runUrl: job.runUrl,
      })),
    };
  }

  async function copy(config: FeedbackSettings, origin: string, destination: string) {
    await exec("/usr/bin/scp", ["-q", ...sshOptions, config.host + ":" + origin, destination], { timeout: 600_000, maxBuffer: 65_536 });
  }

  async function consume(job: StoredJob, config: FeedbackSettings, event: Record<string, unknown>) {
    if (typeof event.workId === "string" && /^work-[0-9a-f-]{36}$/.test(event.workId)) job.workId = event.workId;
    if (typeof event.runUrl === "string" && /^https:\/\/github\.com\/Woo-JongHo\/www\/actions\/runs\/\d+$/.test(event.runUrl)) job.runUrl = event.runUrl;
    if (typeof event.message === "string" && event.message.trim()) job.message = event.message.slice(0, 700);
    const approvalRequired = job.requiresApproval || event.requiresApproval === true;
    if (event.stage === "ready" && approvalRequired && typeof event.reportPath !== "string") {
      throw new Error("검증된 후보의 확인 HTML이 없습니다.");
    }
    if (typeof event.reportPath === "string") {
      const path = remoteArtifact(config, event.reportPath, ".html");
      const local = join(root, job.id + "-" + randomUUID() + ".html");
      await copy(config, path, local);
      job.report = local;
    }
    if (event.stage === "blocked") job.stage = "blocked";
    if (event.stage === "ready") {
      if (typeof event.candidateSha !== "string" || !shaPattern.test(event.candidateSha)) throw new Error("검사한 후보의 커밋 SHA가 없습니다.");
      if (typeof event.digest !== "string" || !/^[0-9a-f]{64}$/.test(event.digest)) throw new Error("검사한 ZIP 체크섬이 없습니다.");
      job.candidateSha = event.candidateSha;
      job.zipDigest = event.digest;
      job.zipPath = remoteArtifact(config, event.zipPath, ".zip");
      job.manifestPath = remoteArtifact(config, event.manifestPath, ".json");
      job.requiresApproval = approvalRequired;
      job.stage = job.requiresApproval && job.approved !== job.candidateSha ? "review" : "ready";
      job.message = job.stage === "review" ? "HTML 보고서를 확인해 주세요." : "검증을 마쳤습니다. 앱이 비면 적용합니다.";
    }
    persist();
  }

  async function run(job: StoredJob, config: FeedbackSettings) {
    const command = "cd " + config.checkout + ' && export PATH="' + nodePath + '" && export BOXBOX_MODE=check && exec node scripts/feedback-worker.ts';
    const child = spawn("/usr/bin/ssh", [...sshOptions, config.host, command], { stdio: ["pipe", "pipe", "pipe"] });
    const exit = new Promise<number | null>((okay, fail) => { child.once("error", fail); child.once("close", okay); });
    void exit.catch(() => {});
    child.stderr.resume();
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify({
      requestId: job.id, request: job.request, repo: config.checkout,
      baseSha: job.baseSha ?? options.currentBuild.commit, baseDirty: job.baseDirty ?? options.currentBuild.dirty,
      applyMode: job.requiresApproval ? "approval" : "automatic",
      publish: { enabled: true, repository, remote: "origin" },
    }));
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    try {
      await consumeFeedbackOutput(lines, exit, event => consume(job, config, event));
    } finally {
      lines.close();
      if (child.exitCode === null) child.kill();
    }
  }

  function pump() {
    if (!settings || working || installing) return;
    const job = jobs.find(item => item.stage === "queued");
    if (!job) return;
    working = true;
    job.baseSha = options.currentBuild.commit;
    job.baseDirty = options.currentBuild.dirty;
    job.stage = "running";
    job.message = "SSH 작업 호스트에서 재현과 수정을 준비하고 있습니다.";
    persist();
    void run(job, settings).catch((error: unknown) => {
      job.stage = "blocked";
      job.message = error instanceof Error ? error.message : "원격 자동 수정에 실패했습니다.";
    }).finally(() => {
      working = false;
      persist();
      maybeApply();
      pump();
    });
  }

  function submit(threadId: string, requestKey: string, input: string, manual = false): boolean {
    if (!settings || (!manual && !isWwwFeedback(input))) return false;
    const request = plainRequest(input);
    if (!request || Buffer.byteLength(request) > 12_000) return false;
    if (jobs.some(job => job.requestKey === requestKey)) return false;
    if (jobs.length >= jobLimit) {
      const terminal = jobs.findIndex(job => ["installed", "rejected", "blocked"].includes(job.stage));
      if (terminal < 0) throw new Error("이미 대기 중인 수정 작업이 많습니다.");
      jobs.splice(terminal, 1);
    }
    const requiresApproval = /디자인|보기\s*좋|가독성|색상|여백|간격|모양|배치/.test(request);
    jobs.push({
      id: randomUUID(), threadId, requestKey, request, stage: "queued", message: "수정 요청을 접수했습니다.", requiresApproval,
    });
    persist();
    pump();
    return true;
  }

  function find(threadId: string, jobId: unknown): StoredJob {
    const job = jobs.find(item => item.threadId === threadId && item.id === jobId);
    if (!job) throw new Error("이 대화에 연결된 수정 작업을 찾을 수 없습니다.");
    return job;
  }

  function decide(threadId: string, jobId: unknown, candidateSha: unknown, accepted: unknown) {
    const job = find(threadId, jobId);
    if (job.stage !== "review" || !job.candidateSha || job.candidateSha !== candidateSha || !job.report || typeof accepted !== "boolean") {
      throw new Error("현재 보고서와 후보를 다시 확인하세요.");
    }
    if (accepted) job.approved = job.candidateSha;
    job.stage = accepted ? "ready" : "rejected";
    job.message = accepted ? "확인했습니다. 앱이 비면 적용합니다." : "수정 요청을 보류했습니다.";
    persist();
    maybeApply();
  }

  async function update(job: StoredJob, config: FeedbackSettings) {
    if (!job.candidateSha || !job.zipPath || !job.manifestPath) throw new Error("검증된 앱 산출물이 없습니다.");
    if (options.currentBuild.dirty || job.baseSha !== options.currentBuild.commit) {
      throw new Error("설치된 빌드가 후보를 검증한 기준선과 달라 수정 요청을 다시 접수해야 합니다.");
    }
    const temporary = join(root, "updates", randomUUID());
    mkdirSync(temporary, { recursive: true, mode: 0o700 });
    const zip = join(temporary, "candidate.zip");
    const manifest = join(temporary, "manifest.json");
    await Promise.all([copy(config, job.zipPath, zip), copy(config, job.manifestPath, manifest)]);
    const info = object(JSON.parse(readFileSync(manifest, "utf8")));
    const entries = Array.isArray(info.files) ? info.files : [];
    const artifact = entries.map(object).find(entry => typeof entry.name === "string" && entry.name.endsWith(".zip"));
    const hasher = createHash("sha256");
    for await (const chunk of createReadStream(zip)) hasher.update(chunk);
    const observedDigest = hasher.digest("hex");
    if (info.commit !== job.candidateSha || info.dirty !== false || !artifact || artifact.sha256 !== observedDigest
      || (job.zipDigest !== undefined && job.zipDigest !== observedDigest)) {
      throw new Error("원격 패키지의 커밋 또는 체크섬이 검사한 후보와 다릅니다.");
    }
    await exec("/usr/bin/ditto", ["-x", "-k", zip, temporary], { timeout: 120_000, maxBuffer: 65_536 });
    await rm(zip);
    if (!options.canApply() || settings !== config) return;
    const candidateApp = join(temporary, "WWW.app");
    const embedded = object(readUpdateBuild(candidateApp));
    if (embedded.commit !== job.candidateSha || embedded.dirty !== false) throw new Error("앱에 기록된 빌드가 검증한 후보와 다릅니다.");
    const healthFile = join(root, "updates", randomUUID() + ".json");
    const child = spawn(process.execPath, [options.updater, JSON.stringify({
      currentApp: installPath, candidateApp, candidateSha: job.candidateSha, previousPid: process.pid, healthFile,
    })], { env: { ...nodeEnvironment(), ELECTRON_RUN_AS_NODE: "1" }, detached: true, stdio: "ignore" });
    await new Promise<void>((okay, fail) => { child.once("spawn", okay); child.once("error", fail); });
    job.healthFile = healthFile;
    job.stage = "installing";
    job.message = "검증된 앱으로 다시 여는 중입니다.";
    persist();
    child.unref();
    options.quit();
  }

  function maybeApply() {
    if (installing || working || !settings || !options.canApply() || options.currentApp !== installPath) return;
    if (jobs.some(job => job.stage === "installing")) return;
    const job = jobs.find(item => item.stage === "ready");
    if (!job) return;
    installing = true;
    void update(job, settings).catch((error: unknown) => {
      job.stage = "blocked";
      job.message = error instanceof Error ? error.message : "앱을 업데이트하지 못했습니다.";
      persist();
    }).finally(() => {
      if (job.stage === "installing") return;
      installing = false;
      pump();
    });
  }

  function observeInstallation() {
    for (const job of jobs) {
      if (job.stage !== "installing" || !job.healthFile) continue;
      const receipt = job.healthFile + ".result.json";
      if (!existsSync(receipt)) continue;
      try {
        const result = object(JSON.parse(readFileSync(receipt, "utf8")));
        if (result.candidateSha !== job.candidateSha) throw new Error("앱 갱신 영수증이 후보와 다릅니다.");
        job.stage = result.status === "installed" ? "installed" : "blocked";
        job.message = result.status === "installed" ? "검증한 앱으로 업데이트했습니다." : "앱 교체에 실패해 이전 설치를 확인해야 합니다.";
        if (result.status === "rolled_back") job.message = "앱이 다시 열리지 않아 이전 버전으로 복구했습니다.";
      } catch (error) {
        job.stage = "blocked";
        job.message = error instanceof Error ? error.message : "갱신 결과를 확인할 수 없습니다.";
      }
      persist();
    }
  }

  return {
    snapshot(threadId: string | null) { observeInstallation(); return snapshot(threadId); },
    configure(value: unknown) {
      if (working || installing) throw new Error("진행 중인 수정 또는 앱 교체가 끝난 뒤 설정을 변경하세요.");
      const next = value === null ? null : validatedSettings(value);
      if (settings && next && (settings.host !== next.host || settings.checkout !== next.checkout)) throw new Error("새 작업 호스트를 등록하기 전에 기존 자동 수정을 끄세요.");
      settings = next;
      persist();
      pump();
      maybeApply();
    },
    submitAccepted(channel: "turn:start" | "turn:steer", payload: unknown[], result: unknown) {
      const accepted = acceptedFeedbackRequest(channel, payload, result);
      if (accepted) submit(accepted.threadId, accepted.key, accepted.input);
    },
    submit, decide, pump, maybeApply,
    report(threadId: string, jobId: unknown) {
      const report = find(threadId, jobId).report;
      if (!report || dirname(resolve(report)) !== root) throw new Error("이 작업의 HTML 보고서를 찾을 수 없습니다.");
      return report;
    },
  };
}
