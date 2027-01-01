/**
 * @verifies RESP-DEVELOPMENT-EVIDENCE-REPOSITORY
 * @verifies RESP-DEVELOPMENT-EVIDENCE-DOCUMENTATION
 * @verifies RESP-DEVELOPMENT-RECORDS-LOCK
 * @verifies RESP-DEVELOPMENT-RECORDS-VALIDATION
 * @verifies RESP-DEVELOPMENT-RECORDS-PROTOCOL
 * @verifies RESP-DEVELOPMENT-RECORDS-STATE
 */
import assert from "node:assert/strict";
import { addVerificationCommand, authorizationDigest, withWorkExecutionLease } from "../scripts/workflow/work.ts";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import { runTypedWorkflow } from "../scripts/workflow.ts";
import { runDevelopmentWorkflow, runWorkflow } from "../scripts/workflow/run.ts";
import { readRuntime, runtimePaths } from "../scripts/workflow/record.ts";
import { captureSource, criteriaDigest } from "../scripts/workflow/evidence.ts";
import { validateWorkRecord } from "../scripts/workflow/schema.ts";
import      { execFile, spawn                                } from "node:child_process"              ;
import      {
              mkdir    ,
              mkdtemp  ,
              readFile ,
              readdir  ,
              realpath ,
              rm       ,
              symlink  ,
              stat     ,
              writeFile
                                                             } from "node:fs/promises"                ;
import      { tmpdir                                         } from "node:os"                         ;
import      { dirname, join                                  } from "node:path"                       ;
import      { fileURLToPath                                  } from "node:url"                        ;
import      { promisify                                      } from "node:util"                       ;
import { loadTimingInputs, replayTiming } from "../scripts/replay-workflow-timing.ts";
import test from "node:test";
import      { once                                           } from "node:events"                     ;
import      { inspectWorkLock, recoverWorkLock, withWorkLock, retryWorkWriter } from "../scripts/workflow/lock.ts"     ;
import      { evaluateEvidence                               } from "../scripts/workflow/evidence.ts" ;
import      { loadReviewPolicy, runReview, validateReview    } from "../scripts/workflow/review.ts"   ;
import      {
              appendPending              ,
              adoptWork                  ,
              advanceWork                ,
              assessWork as assessAnyWork ,
              completeWork               ,
              openWork as openAnyWork    ,
              readWork as readAnyWork    ,
              recordDocumentReview       ,
              recordReview               ,
              resumeWork as resumeAnyWork ,
              setVerificationInputs      ,
              setDecompositionPlan       ,
              verifyWork
                                                             } from "../scripts/workflow/work.ts"     ;

async function openWork(options: Parameters<typeof openAnyWork>[0]) {
  const work = await openAnyWork(options);
  assert.equal(work.record.schemaVersion, 2);
  return { ...work, record: work.record };
}
async function readWork(options: Parameters<typeof readAnyWork>[0]) {
  const work = await readAnyWork(options);
  assert.equal(work.record.schemaVersion, 2);
  return { ...work, record: work.record };
}
async function assessWork(options: Parameters<typeof assessAnyWork>[0]) {
  const work = await assessAnyWork(options);
  assert.ok(!work.legacy);
  return work;
}
async function resumeWork(options: Parameters<typeof resumeAnyWork>[0]) {
  const work = await resumeAnyWork(options);
  assert.ok(!work.legacy);
  return work;
}
function documentationOf(work: Awaited<ReturnType<typeof readAnyWork>>) {
  assert.equal(work.record.schemaVersion, 2);
  const reviews = work.record.workflow.documentationReviews;
  assert.ok(reviews);
  return reviews;
}

const exec         = promisify(execFile                                                              ) ;
const root         = dirname  (dirname(fileURLToPath(import.meta.url))                               ) ;
const workCommand  = join     (root, "scripts", "workflow", "work.ts"                                ) ;
const reviewPolicy = join     (root, "test/fixtures/workflow-review-v1/agents/www/review-policy.json") ;

for (const recording of ['immediate', 'pending', 'reused'] as const) {
  for (const drift of ['dependency', 'environment', 'configuration'] as const) {
    test(`세션 최초 실제 실행의 환경 drift는 회수·assess·resume에서 성공이 아니다 — ${recording} ${drift}`, async t => {
      const { createVerificationSession } = await import('../scripts/workflow/evidence.ts');
      const repo = await repository(t);
      await mkdir(join(repo, 'node_modules'));
      await writeFile(join(repo, 'node_modules/input'), 'before');
      await writeFile(join(repo, '.local-setting'), 'before');
      const variable = 'WWW_REUSE_WORK_ENVIRONMENT_FIXTURE';
      const previous = process.env[variable];
      process.env[variable] = 'before';
      t.after(() => { if (previous === undefined) delete process.env[variable]; else process.env[variable] = previous; });
      await writeFile(join(repo, 'checks/environment.ts'), `import { readFileSync } from 'node:fs';\nif (readFileSync('node_modules/input', 'utf8') !== 'before' || readFileSync('.local-setting', 'utf8') !== 'before' || process.env.${variable} !== 'before') process.exit(1);\n`);
      const command = process.execPath, args = ['checks/environment.ts'];
      const work = await openWork({ ...request(repo), requestId: `${recording}-${drift}`, inputs: ['src', 'checks'], approval: { implementation: false, writePaths: [], mutationSurfaces: [], verifierCommands: [JSON.stringify([command, ...args])] } });
      const workId = work.record.id;
      const session = createVerificationSession({ checkId: `${recording}-${drift}`, scenario: '최초 실행의 환경 적용성', phase: 'focused', maxAgeMs: 60_000, tools: [command], environmentPaths: ['.local-setting'], environmentObserved: true });
      const run = () => verifyWork({ repo, workId, command, args, criterionIds: ['AC-1'], reuseSession: session });
      if (recording === 'reused') await run();
      const result = recording === 'pending' ? await withWorkLock(repo, run) : await run();
      assert.equal(result.reuse?.action, recording === 'reused' ? 'reused' : 'executed');
      assert.equal(result.result, 'passed');
      assert.equal(result.recorded, recording !== 'pending');
      if (drift === 'dependency') await writeFile(join(repo, 'node_modules/input'), 'after');
      if (drift === 'environment') process.env[variable] = 'after';
      if (drift === 'configuration') await writeFile(join(repo, '.local-setting'), 'after');
      await assert.rejects(exec(command, args, { cwd: repo }), error => error !== null && typeof error === 'object' && 'code' in error && error.code === 1);
      if (recording === 'pending') {
        assert.equal((await appendPending({ repo, workId, artifactPath: result.artifactPath })).recorded, true);
        assert.equal((await readWork({ repo, workId })).record.criteria[0].result, 'unverified');
      }
      const assessed = await assessWork({ repo, workId });
      assert.equal(assessed.criteria[0].usable, false);
      assert.ok(assessed.criteria[0].reasons.includes('observed_environment_changed'));
      const resumed = await resumeWork({ repo, workId });
      assert.equal(resumed.record.criteria[0].result, 'unverified');
      assert.equal(resumed.nextAction, 'verify');
    });
  }
}

test('세션 실제 실행 pending은 새 프로세스에서도 저장된 관측으로 회수하고 손상은 거부한다', async t => {
  const { createVerificationSession } = await import('../scripts/workflow/evidence.ts');
  const repo = await repository(t);
  const work = await openWork(request(repo));
  const workId = work.record.id;
  const session = createVerificationSession({ checkId: 'executed-pending-process', scenario: '최초 실행 회수', phase: 'focused', maxAgeMs: 60_000, tools: [process.execPath], environmentPaths: [], environmentObserved: true });
  const pending = await withWorkLock(repo, () => verifyWork({ repo, workId, command: process.execPath, args: ['checks/pass.ts'], criterionIds: ['AC-1'], reuseSession: session }));
  assert.equal(pending.recorded, false);
  assert.equal(pending.reuse?.action, 'executed');
  const file = join(repo, pending.artifactPath);
  const original = await readFile(file, 'utf8');
  const malformed = JSON.parse(original);
  malformed.payload.environmentObservation = { version: 1, tools: [], environmentPaths: [], digest: 'invalid' };
  await writeFile(file, JSON.stringify(malformed));
  await assert.rejects(appendPending({ repo, workId, artifactPath: pending.artifactPath }), /확장 환경 관측 형식 오류/);
  assert.equal((await readWork({ repo, workId })).record.workflow.verifications.length, 0);
  await writeFile(file, original);
  assert.match(pending.artifactPath, /^\.www\/pending-results\/attempt-/);
  const legacyPath = pending.artifactPath.replaceAll("/", "\\");
  for (const invalid of ["..\\" + legacyPath, ".www\\pending-results\\..\\attempt-test.json", "C:\\" + legacyPath, "\\\\host\\" + legacyPath]) {
    await assert.rejects(appendPending({ repo, workId, artifactPath: invalid }), /artifact 경로 오류/);
  }
  const module = new URL('../scripts/workflow/work.ts', import.meta.url).href;
  const script = `const {appendPending}=await import(${JSON.stringify(module)}); const result=await appendPending(${JSON.stringify({ repo, workId, artifactPath: legacyPath })}); console.log(JSON.stringify({recorded:result.recorded,path:result.artifactPath}));`;
  assert.deepEqual(JSON.parse((await exec(process.execPath, ['--input-type=module', '-e', script])).stdout), { recorded: true, path: pending.artifactPath });
  const timings = await loadTimingInputs([join(repo, ".www/evidence/workflow-timing")]);
  const replay = replayTiming("2000-01-01T00:00:00Z", "2100-01-01T00:00:00Z", timings);
  assert.equal(replay.processStarts, 1);
  assert.ok(replay.phaseMs.ledger_lock > 0);
  const registered = replay.requests.flatMap(request => request.events).filter(event => event.event === "registered");
  assert.deepEqual(registered.map(event => event.value), [pending.id]);
  assert.equal(replay.outcomes.registration_pending, 1);

  assert.equal((await readWork({ repo, workId })).record.criteria[0].result, 'passed');
});

async function repository(t: import("node:test").TestContext) {
  const repo = await mkdtemp(join(tmpdir(), "www-work-record-"));
  t.after(() => rm(repo, { recursive: true, force: true }));
  await Promise.all(["docs/work", "docs/specs", "agents/www", "src", "checks"].map((directory) => mkdir(join(repo, directory), { recursive: true })));
  await Promise.all([
    writeFile(join(repo, ".gitignore"), ".www/\n"),
    writeFile(join(repo, "docs", "work", "INDEX.md"), "# 작업 목차\n"),
    writeFile(join(repo, "docs", "specs", "chat.md"), "# Chat 요구\n\n<a id=\"CHAT-STOP-01\"></a>\n중단 대기를 구분한다.\n"),
    writeFile(join(repo, "agents", "www", "review-policy.json"), await readFile(reviewPolicy)),
    writeFile(join(repo, "src", "item.ts"), "export const value = 1;\n"),
    writeFile(join(repo, "checks", "pass.ts"), "import assert from 'node:assert/strict';\nimport { value } from '../src/item.ts';\nassert.equal(value, 1);\n"),
    writeFile(join(repo, "checks", "fail.ts"), "process.stderr.write('의도한 회귀 검증 실패\\n');\nprocess.exit(7);\n"),
  ]);
  await exec("git", ["init", "-q"], { cwd: repo });
  await exec("git", ["config", "user.name", "작업 회귀 Fixture"], { cwd: repo });
  await exec("git", ["config", "user.email", "work-fixture@example.invalid"], { cwd: repo });
  await exec("git", ["add", "."], { cwd: repo });
  await exec("git", ["commit", "-qm", "초기 테스트 상태"], { cwd: repo });
  return repo;
}

async function installDevelopmentContext(repo: string, skills = ["www-build"]) {
  for (const file of ["AGENTS.md", "agents/www/AGENT.md", "docs/skills/WORKFLOW.md", ...skills.map(skill => `skills/www/${skill}/SKILL.md`)]) {
    await mkdir(dirname(join(repo, file)), { recursive: true });
    await writeFile(join(repo, file), await readFile(join(root, file)));
  }
}

function request(repo: string, overrides: object = {}) {
  const pass = ["checks/pass.ts"] ;
  const fail = ["checks/fail.ts"] ;
  return {
    repo                         ,
    role      : "www-dev"                                   ,
    direct    : true                                        ,
    requestId : "request-chat-interrupt-1"                  ,
    request   : "Chat의 중단 처리 상태를 수정하고 검증해줘" ,
    decision : {
      intent: "build", area: "Chat", title: "중단 대기의 정확한 표시", kind: "bug", areas: ["ui", "dev"], owner: "dev",
      criteria: [{ id: "AC-1", description: "중단 처리 중 대기를 유지한다", required: true, requirementRefs: ["docs/specs/chat.md#CHAT-STOP-01"] }],
    },
    approval : {
      implementation   : true                                                                                       ,
      writePaths       : ["src/item.ts"]                                                                            ,
      mutationSurfaces : ["edit"]                                                                                   ,
      verifierCommands : [JSON.stringify([process.execPath, ...pass]), JSON.stringify([process.execPath, ...fail])] ,
      commit           : false                                                                                      ,
      publish          : false                                                                                      ,
    },
    inputs   : ["src", "checks"] ,
    ...overrides,
  };
}

async function verifyPass(repo: string, workId: string) {
  return verifyWork({ repo, workId, command: process.execPath, args: ["checks/pass.ts"], criterionIds: ["AC-1"] });
}


async function documentReview(repo: string, workId: string) {
  return recordDocumentReview({ repo, workId, documents: [
    ...["docs/PRODUCT.md", "docs/ARCHITECTURE.md", "docs/DEVELOPMENT.md", "docs/skills/WORKFLOW.md"].map((path) => ({ path, decision: "not_applicable" as const, reason: "임시 저장소에는 해당 정본이 없음" })),
    { path: "docs/specs/chat.md", decision: "unchanged" as const, reason: "중단 대기 요구가 유지됨" },
  ] });
}

async function legacyWork(repo: string) {
  const directory = join(repo, "docs", "work", "Chat", "007-이전 중단 검증");
  await mkdir(directory, { recursive: true });
  const record = {
    schemaVersion: 1,
    id: "work-22222222-2222-4222-8222-222222222222",
    title: "이전 중단 검증", kind: "bug", areas: ["ui", "dev"], owner: "dev",
    status: "done", blockedReason: null, relations: [],
    criteria: [{ id: "AC-1", description: "당시 중단 처리 검증", required: true, result: "passed", evidence: [{ path: "verification.md#legacy-attempt", summary: "이전 소스에 대한 당시 통과" }] }],
    preservedContext: { decision: "당시 선택의 이유", unknownFields: ["이전 기록", { value: 3 }] },
  };
  const file         = join(directory, "work.json")                                                                                                 ;
  const source       = `${JSON.stringify(record, null, 2)}\n`                                                                                       ;
  const spec         = "# 이전 중단 작업 명세\n\n당시 기준선과 판단을 보존한다.\n"                                                                  ;
  const verification = '# 이전 검증 기록\n\n<a id="legacy-attempt"></a>\n당시 소스에서 수행한 검증이 통과했다. 현재 소스의 통과를 뜻하지 않는다.\n' ;
  await Promise.all([writeFile(file, source), writeFile(join(directory, "spec.md"), spec), writeFile(join(directory, "verification.md"), verification)]);
  return { directory, file, record, source, spec, verification };
}

test("역할의 일반 요청을 신규 UUID·최소 기록·목차로 접수한다", async (t) => {
  const repo = await repository(t)           ;
  const work = await openWork(request(repo)) ;
  assert.equal(work.created, true);
  assert.equal(work.record.schemaVersion, 2);
  assert.match(work.record.id, /^work-[a-f0-9-]{36}$/);
  assert.equal(work.record.status, "ready");
  assert.equal(work.record.workflow.nextAction, "build");
  assert.equal(work.record.workflow.authorization.implementation, true);
  assert.equal(work.record.workflow.authorization.commit, false);
  assert.equal(work.record.workflow.authorization.publish, false);
  assert.deepEqual(work.record.criteria[0].requirementRefs, ["docs/specs/chat.md#CHAT-STOP-01"]);
  const spec  = await readFile(join(dirname(work.path), "spec.md")   , "utf8") ;
  const index = await readFile(join(repo, "docs", "work", "INDEX.md"), "utf8") ;
  assert.match(work.path, /Chat[/\\]001-중단 대기의 정확한 표시[/\\]work\.json$/);
  assert.match(spec, /정본은 work\.json/);
  assert.match(spec, /`AC-1`/);
  assert.match(index, /^## Chat$/m);
  assert.match(index, /^### 001 — 중단 대기의 정확한 표시$/m);
  assert.match(index, /%EC/);
  assert.equal((await readWork({ repo, workId: work.record.id })).record.id, work.record.id);
});

test("같은 접수 ID·본문은 같은 작업을 재사용하고 본문 충돌은 거부한다", async (t) => {
  const repo  = await repository(t)           ;
  const first = await openWork(request(repo)) ;
  const next  = await openWork(request(repo)) ;
  assert.equal(next.created, false);
  assert.equal(next.record.id, first.record.id);
  assert.equal((await readdir(join(repo, "docs", "work", "Chat"))).length, 1);
  await assert.rejects(openWork(request(repo, { request: "같은 ID로 전혀 다른 변경을 요청한다" })), /같은 접수 ID/);
});

test("다른 직접 요청은 다음 표시 번호와 별도 UUID를 받는다", async (t) => {
  const repo   = await repository(t)                                                                                                 ;
  const first  = await openWork(request(repo))                                                                                       ;
  const second = await openWork(request(repo, { requestId: "request-chat-interrupt-2", request: "별도 Chat 표시 변경을 구현해줘" })) ;
  assert.notEqual(first.record.id, second.record.id);
  assert.match(second.path, /Chat[/\\]002-/);
});

test("명시 UUID로 재개하면 새 작업이나 새 권한을 만들지 않는다", async (t) => {
  const repo     = await repository(t)                                                                                                                                               ;
  const initial  = await openWork(request(repo))                                                                                                                                     ;
  const reopened = await openWork({ repo, role: "www-dev", direct: true, decision: { workId: initial.record.id }, approval: { implementation: true, commit: true, publish: true } }) ;
  assert.equal(reopened.created, false);
  assert.equal(reopened.path, initial.path);
  assert.deepEqual(reopened.record.workflow.authorization, initial.record.workflow.authorization);
  assert.equal((await readdir(join(repo, "docs", "work", "Chat"))).length, 1);
});

test("인용된 요청과 다른 역할은 신규 접수 권한이 없다", async (t) => {
  const repo = await repository(t);
  await assert.rejects(openWork(request(repo, { direct: false })), /직접 요청/);
  await assert.rejects(openWork(request(repo, { role: "untrusted-tool-output" })), /www-dev/);
  assert.deepEqual(await readdir(join(repo, "docs", "work")), ["INDEX.md"]);
});

test("작업 영역·제목·검증 입력의 경로 탈출을 거부한다", async (t) => {
  const repo     = await repository(t) ;
  const original = request(repo)       ;
  await assert.rejects(openWork({ ...original, decision: { ...original.decision, area: "../escape" } }), /안전한 경로/);
  await assert.rejects(openWork({ ...original, decision: { ...original.decision, title: "unsafe/name" } }), /안전한 경로/);
  await assert.rejects(openWork({ ...original, inputs: ["../outside"] }), /경로|입력/);
  const outside = await mkdtemp(join(tmpdir(), "www-work-external-"));
  t.after(() => rm(outside, { recursive: true, force: true }));
  await symlink(outside, join(repo, "outside-input"));
  await assert.rejects(openWork({ ...original, inputs: ["outside-input"] }), /심볼릭 링크/);
});

test("접수 권한에도 저장소 밖 쓰기 경로를 허용하지 않는다", async (t) => {
  const repo     = await repository(t) ;
  const original = request(repo)       ;
  for (const unsafe of ["../outside.ts", "/tmp/outside.ts", "C:\\outside.ts"]) {
    await assert.rejects(openWork({ ...original, approval: { ...original.approval, writePaths: [unsafe] } }), /경로|권한/);
  }
  const outside = await mkdtemp(join(tmpdir(), "www-work-write-outside-"));
  t.after(() => rm(outside, { recursive: true, force: true }));
  await symlink(outside, join(repo, "outside-write"));
  await assert.rejects(openWork({ ...original, approval: { ...original.approval, writePaths: ["outside-write/new.ts"] } }), /심볼릭 링크/);
});

test("단계 전환에서 기존 구현 권한을 승계하고 쓰기·표면 확대는 거부한다", async (t) => {
  const repo    = await repository(t)           ;
  const initial = await openWork(request(repo)) ;
  const workId  = initial.record.id             ;
  await advanceWork({ repo, workId, intent: "design" });
  const build = await advanceWork({ repo, workId, intent: "build", writes: ["src/item.ts"], surfaces: ["edit"] });
  assert.equal(build.record.status, "in_progress");
  assert.equal(build.record.workflow.nextAction, "build");
  assert.deepEqual(build.record.workflow.authorization, initial.record.workflow.authorization);
  await assert.rejects(advanceWork({ repo, workId, intent: "build", writes: ["src/other.ts"], surfaces: ["edit"] }), /권한 범위/);
  await assert.rejects(advanceWork({ repo, workId, intent: "build", writes: ["src/item.ts"], surfaces: ["publish"] }), /권한 범위/);
  await assert.rejects(advanceWork({ repo, workId, intent: "complete" }), /completeWork/);
  const outside = await mkdtemp(join(tmpdir(), "www-work-late-symlink-"));
  t.after(() => rm(outside, { recursive: true, force: true }));
  await writeFile(join(outside, "external.ts"), "export const external = true;\n");
  await rm(join(repo, "src", "item.ts"));
  await symlink(join(outside, "external.ts"), join(repo, "src", "item.ts"));
  await assert.rejects(advanceWork({ repo, workId, intent: "build", writes: ["src/item.ts"], surfaces: ["edit"] }), /심볼릭 링크/);
});

test("진단 요청에 구현 권한이 없으면 build로 확대하지 않는다", async (t) => {
  const repo     = await repository(t)                                                                                                                                ;
  const original = request(repo)                                                                                                                                      ;
  const work     = await openWork({ ...original, decision: { ...original.decision, intent: "diagnose" }, approval: { ...original.approval, implementation: false } }) ;
  await assert.rejects(advanceWork({ repo, workId: work.record.id, intent: "build", writes: ["src/item.ts"], surfaces: ["edit"] }), /권한 범위/);
});

test("허용하지 않은 실제 검증 명령은 실행 전에 거부한다", async (t) => {
  const repo   = await repository(t)              ;
  const work   = await openWork(request(repo))    ;
  const marker = join(repo, "must-not-exist.txt") ;
  await assert.rejects(verifyWork({ repo, workId: work.record.id, command: process.execPath, args: ["-e", `require('node:fs').writeFileSync(${JSON.stringify(marker)},'executed')`], criterionIds: ["AC-1"] }), /허용하지 않은 검증 명령/);
  await assert.rejects(readFile(marker), { code: "ENOENT" });
  assert.equal((await readWork({ repo, workId: work.record.id })).record.workflow.verifications.length, 0);
});

test("실제 Node 통과와 실패를 보존하고 실패 후 구현으로 인계한다", async (t) => {
  const repo   = await repository(t)            ;
  const work   = await openWork(request(repo))  ;
  const workId = work.record.id                 ;
  const passed = await verifyPass(repo, workId) ;
  assert.equal(passed.executor, "process");
  assert.equal(passed.exitCode, 0);
  assert.equal(passed.result, "passed");
  const failed = await verifyWork({ repo, workId, command: process.execPath, args: ["checks/fail.ts"], criterionIds: ["AC-1"] });
  assert.equal(failed.executor, "process");
  assert.equal(failed.exitCode, 7);
  assert.equal(failed.result, "failed");
  const stored = await readWork({ repo, workId });
  assert.deepEqual(stored.record.workflow.verifications.map((attempt) => attempt.id), [passed.id, failed.id]);
  assert.equal(stored.record.criteria[0].result, "failed");
  assert.equal(stored.record.workflow.nextAction, "build");
  assert.equal(stored.record.criteria[0].evidence.length, 2);
  const report = await readFile(join(dirname(stored.path), "verification.md"), "utf8");
  assert.ok(report.includes(`id="${passed.id}"`));
  assert.ok(report.includes(`id="${failed.id}"`));
  assert.equal((await assessWork({ repo, workId })).criteria[0].usable, false);
});

test("검증만 허용된 작업의 실패는 build 대신 verify로 인계한다", async (t) => {
  const repo     = await repository(t)                                                                                                                              ;
  const original = request(repo)                                                                                                                                    ;
  const work     = await openWork({ ...original, decision: { ...original.decision, intent: "verify" }, approval: { ...original.approval, implementation: false } }) ;
  await verifyWork({ repo, workId: work.record.id, command: process.execPath, args: ["checks/fail.ts"], criterionIds: ["AC-1"] });
  assert.equal((await readWork({ repo, workId: work.record.id })).record.workflow.nextAction, "verify");
});

test("같은 HEAD에서 관련 소스가 달라지면 과거 PASS를 보존하고 재검증으로 재개한다", async (t) => {
  const repo    = await repository(t)                                              ;
  const work    = await openWork(request(repo))                                    ;
  const workId  = work.record.id                                                   ;
  const attempt = await verifyPass(repo, workId)                                   ;
  const head    = (await exec("git", ["rev-parse", "HEAD"], { cwd: repo })).stdout ;
  await writeFile(join(repo, "src", "item.ts"), "export const value = 2;\n");
  assert.equal((await exec("git", ["rev-parse", "HEAD"], { cwd: repo })).stdout, head);
  const assessment = await assessWork({ repo, workId });
  assert.equal(assessment.criteria[0].usable, false);
  assert.ok(assessment.criteria[0].reasons.includes("source_changed"));
  const resumed = await resumeWork({ repo, workId });
  assert.equal(resumed.nextAction, "verify");
  assert.equal(resumed.record.criteria[0].result, "unverified");
  assert.equal(resumed.record.workflow.verifications[0].id, attempt.id);
  assert.equal(resumed.record.workflow.verifications[0].result, "passed");
  assert.equal(resumed.record.criteria[0].evidence.length, 1);
});

test("AC ID가 같아도 설명이 바뀌면 이전 기준의 PASS를 재사용하지 않는다", async (t) => {
  const repo = await repository(t)           ;
  const work = await openWork(request(repo)) ;
  await verifyPass(repo, work.record.id);
  const edited = (await readWork({ repo, workId: work.record.id })).record;
  edited.criteria[0].description = "중단뿐 아니라 복구 완료까지 확인한다";
  await writeFile(work.path, `${JSON.stringify(edited, null, 2)}\n`);
  const assessment = await assessWork({ repo, workId: work.record.id });
  assert.ok(assessment.criteria[0].reasons.includes("criteria_changed"));
  assert.equal((await resumeWork({ repo, workId: work.record.id })).nextAction, "verify");
});

test("선언한 입력 안의 미추적 파일은 증거를 무효화하고 무관한 보고 문구는 유지한다", async (t) => {
  const repo   = await repository(t)           ;
  const work   = await openWork(request(repo)) ;
  const workId = work.record.id                ;
  await verifyPass(repo, workId);
  await writeFile(join(dirname(work.path), "notes.md"), "검사 입력에 영향이 없는 보고 문구\n");
  assert.equal((await assessWork({ repo, workId })).criteria[0].usable, true);
  await writeFile(join(repo, "src", "new-untracked.ts"), "export const extra = true;\n");
  const changed = await assessWork({ repo, workId });
  assert.equal(changed.criteria[0].usable, false);
  assert.ok(changed.criteria[0].reasons.includes("source_changed"));
});

test("검토 없는 완료와 근거 없는 통과 검토를 거부한다", async (t) => {
  const repo   = await repository(t)           ;
  const work   = await openWork(request(repo)) ;
  const workId = work.record.id                ;
  await verifyPass(repo, workId);
  await assert.rejects(completeWork({ repo, workId }), /독립 검토/);
  await recordReview({ repo, workId, review: { id: "explicitly-fabricated-unit-fixture", verdict: "pass" } });
  const assessment = await assessWork({ repo, workId });
  assert.equal(assessment.review.usable, false);
  await assert.rejects(completeWork({ repo, workId }), /완료할 수 없습니다/);
  assert.notEqual((await readWork({ repo, workId })).record.status, "done");
});

test("명시적 모의 CLI 검토 영수증으로 완료 상태 전환과 변경 후 재개를 검사한다", async (t) => {
  const repo    = await repository(t)            ;
  const work    = await openWork(request(repo))  ;
  const workId  = work.record.id                 ;
  const attempt = await verifyPass(repo, workId) ;
  await documentReview(repo, workId);
  const assessment = await assessWork({ repo, workId })     ;
  const policyInfo = await loadReviewPolicy({ root: repo }) ;
  // 실제 모델을 호출하지 않는 명시적 단위 fixture다. 공유 core로 모의 CLI 원문·호출·대상 영수증을 만든다.
  const fixtureReview = await runReview({
    repo, source: assessment.source, criteriaDigest: criteriaDigest(assessment.record), policyInfo, inputPaths: ["src/item.ts"],
    run: async () => ({
      code: 0, signal: null, error: null,
      stdout: JSON.stringify({ type: "result", is_error: false, structured_output: { verdict: "pass", findings: ["단위 fixture이며 실제 Opus 검토는 수행하지 않았다."] }, modelUsage: { "claude-opus-unit-fixture": {} } }),
      stderr: "모의 CLI 응답: 실제 모델 실행 아님",
    }),
  });
  assert.equal(fixtureReview.executor, "injected");
  const receipt = JSON.parse(await readFile(join(repo, fixtureReview.receiptPath), "utf8"));
  assert.equal(receipt.context.reviewId, fixtureReview.id);
  assert.equal(receipt.context.sourceDigest, assessment.source.digest);
  assert.equal(receipt.invocation.command, "claude");
  assert.match(receipt.stdout, /단위 fixture/);
  // 완료 상태 전환 predicate만 검사하기 위해 fixture의 신뢰 경계를 명시적으로 대체한다.
  // 이 임시 저장소 밖의 완료 증거나 실제 모델 검토 결과로 사용하지 않는다.
  await recordReview({ repo, workId, review: { ...fixtureReview, executor: "process" } });
  const completed = await completeWork({ repo, workId });
  assert.equal(completed.record.status, "done");
  assert.equal(completed.record.workflow.nextAction, "complete");
  await writeFile(join(repo, "src", "item.ts"), "export const value = 2;\n");
  const resumed = await resumeWork({ repo, workId });
  assert.equal(resumed.record.status, "verifying");
  assert.equal(resumed.nextAction, "verify");
  assert.equal(resumed.record.criteria[0].result, "unverified");
  assert.equal(resumed.record.workflow.verifications[0].result, "passed");
  assert.equal(resumed.record.workflow.reviews[0].id, fixtureReview.id);
});

test("새 Node 프로세스의 status·resume·complete도 같은 작업과 적용성을 사용한다", async (t) => {
  const repo   = await repository(t)           ;
  const work   = await openWork(request(repo)) ;
  const workId = work.record.id                ;
  await verifyPass(repo, workId);
  const status = JSON.parse((await exec(process.execPath, [workCommand, JSON.stringify({ action: "status", repo, workId })])).stdout);
  assert.equal(status.record.id, workId);
  assert.equal(status.criteria[0].usable, true);
  assert.equal(status.complete, false);
  const resumed = JSON.parse((await exec(process.execPath, [workCommand, JSON.stringify({ action: "resume", repo, workId })])).stdout);
  assert.equal(resumed.nextAction, "review");
  await assert.rejects(exec(process.execPath, [workCommand, JSON.stringify({ action: "complete", repo, workId })]), (error: unknown) => error instanceof Error && "code" in error && error.code === 1 && "stderr" in error && typeof error.stderr === "string" && /독립 검토/.test(error.stderr));
});

test("legacy UUID는 현재 권한 없이 읽을 수 있지만 새 실행 기록으로 자동 승격하지 않는다", async (t) => {
  const repo   = await repository(t)                                                                                ;
  const legacy = await legacyWork(repo)                                                                             ;
  const opened = await openAnyWork({ repo, role: "www-dev", direct: true, decision: { workId: legacy.record.id } }) ;
  assert.ok("legacy" in opened);
  assert.equal(opened.legacy, true);
  assert.equal(opened.created, false);
  assert.equal(opened.record.schemaVersion, 1);
  assert.equal(await readFile(legacy.file, "utf8"), legacy.source);
  const resumed = await resumeAnyWork({ repo, workId: legacy.record.id });
  assert.equal(resumed.legacy, true);
  assert.equal(resumed.complete, false);
  assert.equal(await readFile(legacy.file, "utf8"), legacy.source);
  await assert.rejects(advanceWork({ repo, workId: legacy.record.id, intent: "build" }), /schemaVersion 2/);
});

test("legacy 명시 채택에는 현재 역할·직접 요청·접수 ID·권한·입력·단계가 필요하다", async (t) => {
  const repo    = await repository(t)                                                                                                                                                                                                               ;
  const legacy  = await legacyWork(repo)                                                                                                                                                                                                            ;
  const initial = request(repo)                                                                                                                                                                                                                     ;
  const current = { repo, workId: legacy.record.id, role: "www-dev", direct: true, requestId: "adopt-current-request", request: "이전 중단 작업을 현재 소스에서 재검증해줘", approval: initial.approval, inputs: initial.inputs, intent: "verify" } ;
  for (const missing of ["role", "direct", "requestId", "request", "approval", "inputs", "intent"]) {
    const incomplete = { ...current, [missing]: undefined };
    await assert.rejects(adoptWork(incomplete), /직접|필요|권한|단계/, `현재 채택의 필수 입력 누락: ${missing}`);
    assert.equal(await readFile(legacy.file, "utf8"), legacy.source);
  }
});

test("legacy 채택은 같은 UUID와 과거 전체 레코드·명세·검증 파일을 보존하고 현재 결과만 초기화한다", async (t) => {
  const repo    = await repository(t)                                                                                                                                                                                                               ;
  const legacy  = await legacyWork(repo)                                                                                                                                                                                                            ;
  const initial = request(repo)                                                                                                                                                                                                                     ;
  const options = { repo, workId: legacy.record.id, role: "www-dev", direct: true, requestId: "adopt-legacy-once", request: "이전 중단 작업을 현재 범위에서 고치고 검증해줘", approval: initial.approval, inputs: initial.inputs, intent: "build" } ;
  const adopted = await openWork({ ...options, decision: { workId: legacy.record.id, adoptLegacy: true, intent: "build" } })                                                                                                                        ;
  assert.ok("adopted" in adopted);
  assert.equal(adopted.adopted, true);
  assert.equal(adopted.created, false);
  assert.equal(adopted.record.id, legacy.record.id);
  assert.equal(await realpath(adopted.path), await realpath(legacy.file));
  assert.equal(adopted.record.schemaVersion, 2);
  assert.equal(adopted.record.status, "ready");
  assert.equal(adopted.record.workflow.nextAction, "build");
  assert.deepEqual(adopted.record.workflow.legacyRecord, legacy.record);
  assert.equal(adopted.record.criteria[0].result, "unverified");
  assert.deepEqual(adopted.record.criteria[0].evidence, []);
  assert.deepEqual(adopted.record.workflow.verifications, []);
  assert.deepEqual(adopted.record.workflow.reviews, []);
  assert.equal(await readFile(join(legacy.directory, "spec.md"), "utf8"), legacy.spec);
  assert.equal(await readFile(join(legacy.directory, "verification.md"), "utf8"), legacy.verification);
  const once     = await readFile(legacy.file, "utf8") ;
  const repeated = await adoptWork(options)            ;
  assert.equal(repeated.record.id, legacy.record.id);
  assert.equal(await readFile(legacy.file, "utf8"), once);
  assert.equal((await readdir(join(repo, "docs", "work", "Chat"))).length, 1);
  await advanceWork({ repo, workId: legacy.record.id, intent: "build", writes: ["src/item.ts"], surfaces: ["edit"] });
  await verifyPass(repo, legacy.record.id);
  const current = await readWork({ repo, workId: legacy.record.id });
  assert.deepEqual(current.record.workflow.legacyRecord, legacy.record);
  assert.equal(await readFile(join(legacy.directory, "spec.md"), "utf8"), legacy.spec);
  assert.ok((await readFile(join(legacy.directory, "verification.md"), "utf8")).startsWith(legacy.verification.trimEnd()));
});

test("승인한 검사별 입력 밖에서 바뀐 파일은 해당 통과만 유지한다", async (t) => {
  const repo = await repository(t);
  await writeFile(join(repo, "checks", "second.ts"), "console.log('다른 기준');\n");
  await mkdir(join(repo, "node_modules"));
  await writeFile(join(repo, "node_modules", "scoped-runtime"), "기존 설치");
  const base = request(repo);
  const primary = [process.execPath, "checks/pass.ts"];
  const secondary = [process.execPath, "checks/second.ts"];
  const redacted = [...primary, "token=fixture-value"];
  const pathLookup = ["node", "checks/pass.ts"];
  const work = await openWork({
    ...base,
    decision: { ...base.decision, criteria: [...base.decision.criteria,
      { id: "AC-2", description: "다른 기준을 실행한다", required: true, requirementRefs: [] },
      { id: "AC-OPT", description: "같은 명령이 선택 기준도 확인한다", required: false, requirementRefs: [] }] },
    approval: { ...base.approval, verifierCommands: [...base.approval.verifierCommands, JSON.stringify(secondary), JSON.stringify(redacted), JSON.stringify(pathLookup)] },
  });
  const workId = work.record.id;
  const scopes = [
    { argv: primary, criterionIds: ["AC-1"], inputs: ["checks/pass.ts", "src/item.ts"] },
    { argv: secondary, criterionIds: ["AC-2", "AC-OPT"], inputs: ["checks/second.ts"],
      environment: { tools: [process.execPath], environmentPaths: ["node_modules/scoped-runtime"], gitHistory: true } },
    { argv: redacted, criterionIds: ["AC-1"], inputs: ["checks/pass.ts", "src/item.ts"] },
  ];
  const old = await verifyPass(repo, workId);
  const unchanged = await setVerificationInputs({ repo, workId, inputs: base.inputs });
  assert.equal(unchanged.record.criteria[0].result, "passed");
  const revoked = structuredClone(work.record);
  revoked.workflow.authorization.verifierCommands = revoked.workflow.authorization.verifierCommands.filter(entry => entry !== JSON.stringify(primary));
  const oldAfterRevocation = await evaluateEvidence({ repo, record: revoked, attempt: old });
  assert.deepEqual(oldAfterRevocation.reasons, ["command_authorization_changed"]);
  await assert.rejects(setVerificationInputs({ repo, workId, inputs: base.inputs, verificationScopes: [{ ...scopes[0], argv: ["node", "unapproved.ts"] }] }), /허용한 정확한 검증 명령/);
  await assert.rejects(setVerificationInputs({ repo, workId, inputs: base.inputs, verificationScopes: [{ ...scopes[0], inputs: ["."] }] }), /전체 검토 범위/);
  const configured = await runTypedWorkflow({ action: "inputs", repo, workId, inputs: base.inputs, verificationScopes: scopes });
  assert.equal(configured.record && typeof configured.record === "object" && "id" in configured.record && configured.record.id, workId);
  const scopedRecord = await readWork({ repo, workId });
  assert.ok((await evaluateEvidence({ repo, record: scopedRecord.record, attempt: old })).reasons.includes("scope_changed"));
  const first = await verifyPass(repo, workId);
  assert.equal(first.result, "passed");
  assert.deepEqual(first.source.inputs, ["checks/pass.ts", "docs/specs/chat.md", "src/item.ts"]);
  assert.deepEqual(first.criteriaSnapshot.map(item => item.id), ["AC-1"]);
  await writeFile(join(repo, "checks", "second.ts"), 'if (process.env.CODEX_TOOL_CALL_ID !== undefined) process.exit(1);\n');
  const previousCallId = process.env.CODEX_TOOL_CALL_ID;
  const nodeOptions = process.env.NODE_OPTIONS;
  let second;
  try {
    process.env.CODEX_TOOL_CALL_ID = "fixture-first-call";
    second = await verifyWork({ repo, workId, command: secondary[0], args: secondary.slice(1), criterionIds: ["AC-2", "AC-OPT"] });
    assert.equal(second.result, "passed");
    assert.deepEqual(second.source.inputs, ["checks/second.ts"]);
    process.env.CODEX_TOOL_CALL_ID = "fixture-next-call";
    assert.equal((await assessWork({ repo, workId })).criteria.find(row => row.id === "AC-2")?.usable, true);
    process.env.NODE_OPTIONS = [nodeOptions, "--no-warnings"].filter(Boolean).join(" ");
    const environmentDrift = await assessWork({ repo, workId });
    assert.equal(environmentDrift.criteria.find(row => row.id === "AC-1")?.usable, true);
    assert.ok(environmentDrift.criteria.find(row => row.id === "AC-2")?.reasons.includes("declared_environment_changed"));
  } finally {
    if (previousCallId === undefined) delete process.env.CODEX_TOOL_CALL_ID;
    else process.env.CODEX_TOOL_CALL_ID = previousCallId;
    if (nodeOptions === undefined) delete process.env.NODE_OPTIONS;
    else process.env.NODE_OPTIONS = nodeOptions;
  }
  const revisedCriteria = structuredClone((await readWork({ repo, workId })).record);
  const revised = revisedCriteria.criteria.find(criterion => criterion.id === "AC-2")!;
  revised.description = "다른 기준의 문구가 바뀌었다.";
  assert.equal((await evaluateEvidence({ repo, record: revisedCriteria, attempt: first })).usable, true);
  assert.ok((await evaluateEvidence({ repo, record: revisedCriteria, attempt: second })).reasons.includes("criteria_changed"));
  const installedFile = join(repo, "node_modules", "scoped-runtime");
  await writeFile(installedFile, "다른 설치");
  const runtimeDrift = await assessWork({ repo, workId });
  assert.deepEqual(runtimeDrift.criteria.map(({ id, usable }) => [id, usable]), [["AC-1", true], ["AC-2", false]]);
  assert.ok(runtimeDrift.criteria.find(row => row.id === "AC-2")?.reasons.includes("declared_environment_changed"));
  await writeFile(installedFile, "기존 설치");
  assert.equal(second.declaredEnvironment?.gitHistory, true);
  assert.ok(second.declaredEnvironment?.tools.includes("git"));
  const scopedRevocation = structuredClone((await readWork({ repo, workId })).record);
  scopedRevocation.workflow.authorization.verifierCommands = scopedRevocation.workflow.authorization.verifierCommands.filter(entry => entry !== JSON.stringify(primary));
  assert.equal((await evaluateEvidence({ repo, record: scopedRevocation, attempt: second })).usable, true);
  const hidden = await verifyWork({ repo, workId, command: redacted[0], args: redacted.slice(1), criterionIds: ["AC-1"] });
  assert.equal(hidden.argumentsRedacted, true);
  assert.ok(!hidden.args.join(" ").includes("fixture-value"));
  assert.equal((await assessWork({ repo, workId })).criteria.find(row => row.id === "AC-1")?.usable, true);
  const optional = await setVerificationInputs({ repo, workId, inputs: base.inputs,
    verificationScopes: [{ ...scopes[0], inputs: [...scopes[0].inputs, "checks/fail.ts"] }, scopes[1], scopes[2]] });
  assert.equal(optional.record.criteria.find(criterion => criterion.id === "AC-OPT")?.result, "passed");
  const full = await captureSource({ repo, inputs: work.record.workflow.inputs });
  await writeFile(join(repo, "checks", "second.ts"), "console.log('변경된 다른 기준');\n");
  assert.notEqual((await captureSource({ repo, inputs: work.record.workflow.inputs })).digest, full.digest);
  const changed = await assessWork({ repo, workId });
  assert.deepEqual(changed.criteria.map(({ id, usable }) => [id, usable]), [["AC-1", true], ["AC-2", false]]);
  assert.ok(changed.criteria.find(row => row.id === "AC-2")?.reasons.includes("source_changed"));
  const updated = await setVerificationInputs({ repo, workId, inputs: base.inputs,
    verificationScopes: [scopes[0], { ...scopes[1], inputs: ["checks/second.ts", "src/item.ts"] }, scopes[2]] });
  assert.deepEqual(updated.record.criteria.map(({ id, result }) => [id, result]), [["AC-1", "passed"], ["AC-2", "unverified"], ["AC-OPT", "unverified"]]);
  const otherCoverage = await verifyWork({ repo, workId, command: primary[0], args: primary.slice(1), criterionIds: ["AC-2"] });
  assert.deepEqual(otherCoverage.source.inputs, full.inputs);
  await writeFile(join(repo, "src", "item.ts"), "export const value = 2;\n");
  assert.equal((await assessWork({ repo, workId })).criteria.find(row => row.id === "AC-1")?.usable, false);
  assert.equal((await resumeWork({ repo, workId })).record.criteria[0].result, "unverified");
  await writeFile(join(repo, "src", "item.ts"), "export const value = 1;\n");
  assert.equal((await resumeWork({ repo, workId })).record.criteria[0].result, "passed");
  const named = await verifyWork({ repo, workId, command: pathLookup[0], args: pathLookup.slice(1), criterionIds: ["AC-1"] });
  assert.equal(named.result, "passed");
  const saved = (await readWork({ repo, workId })).record;
  const pathBefore = process.env.PATH;
  try {
    process.env.PATH = join(repo, "missing-path");
    const changedPath = await evaluateEvidence({ repo, record: saved, attempt: named });
    assert.ok(changedPath.reasons.includes("environment_changed"));
  } finally {
    if (pathBefore === undefined) delete process.env.PATH;
    else process.env.PATH = pathBefore;
  }
  const historyDependent = await verifyWork({ repo, workId, command: secondary[0], args: secondary.slice(1), criterionIds: ["AC-2", "AC-OPT"] });
  assert.equal(historyDependent.result, "passed");
  assert.equal((await assessWork({ repo, workId })).criteria.find(row => row.id === "AC-2")?.usable, true);
  await exec("git", ["commit", "--allow-empty", "-qm", "파일 변경 없는 검증 입력 변경"], { cwd: repo });
  const historyDrift = await assessWork({ repo, workId });
  assert.equal(historyDrift.criteria.find(row => row.id === "AC-1")?.usable, true);
  const historyEvidence = await evaluateEvidence({ repo, record: historyDrift.record, attempt: historyDependent });
  assert.ok(historyEvidence.reasons.includes("declared_environment_changed"));
  assert.ok(!historyEvidence.reasons.includes("source_changed"));
});

test("검증 입력 범위를 넓히면 old PASS는 scope_changed이며 새 실제 검사 뒤 회복한다", async (t) => {
  const repo = await repository(t);
  await mkdir(join(repo, "config"));
  await writeFile(join(repo, "config", "runtime.ts"), "export const enabled = true;\n");
  const work     = await openWork(request(repo))                                                      ;
  const workId   = work.record.id                                                                     ;
  const old      = await verifyPass(repo, workId)                                                     ;
  const expanded = await setVerificationInputs({ repo, workId, inputs: ["src", "checks", "config"] }) ;
  assert.equal(expanded.record.workflow.nextAction, "verify");
  assert.equal(expanded.record.criteria[0].result, "unverified");
  assert.ok(expanded.record.workflow.inputs.includes("docs/specs/chat.md"));
  const oldState = await evaluateEvidence({ repo, record: expanded.record, attempt: old });
  assert.equal(oldState.usable, false);
  assert.ok(oldState.reasons.includes("scope_changed"));
  assert.equal((await resumeWork({ repo, workId })).nextAction, "verify");
  const fresh      = await verifyPass(repo, workId)     ;
  const assessment = await assessWork({ repo, workId }) ;
  assert.equal(assessment.criteria[0].usable, true);
  assert.deepEqual(assessment.record.workflow.verifications.map((attempt) => attempt.id), [old.id, fresh.id]);
  assert.equal(assessment.record.workflow.verifications[0].result, "passed");
});

test("참조한 현행 기능 문서는 검증 입력에 자동 포함되고 변경을 감지한다", async (t) => {
  const repo = await repository(t)           ;
  const work = await openWork(request(repo)) ;
  assert.ok(work.record.workflow.inputs.includes("docs/specs/chat.md"));
  const attempt = await verifyPass(repo, work.record.id);
  assert.ok(attempt.source.inputs.includes("docs/specs/chat.md"));
  await writeFile(join(repo, "docs", "specs", "chat.md"), '# Chat 요구\n\n<a id="CHAT-STOP-01"></a>\n기존 요구에 실제 중단 완료 확인을 추가한다.\n');
  const assessment = await assessWork({ repo, workId: work.record.id });
  assert.equal(assessment.criteria[0].usable, false);
  assert.ok(assessment.criteria[0].reasons.includes("source_changed"));
});

test("존재하지 않는 명시 요구 앵커는 명령이 통과해도 작업 완료를 막는다", async (t) => {
  const repo     = await repository(t)                                                                                 ;
  const original = request(repo)                                                                                       ;
  const criteria = [{ ...original.decision.criteria[0], requirementRefs: ["docs/specs/chat.md#CHAT-DOES-NOT-EXIST"] }] ;
  const work     = await openWork({ ...original, decision: { ...original.decision, criteria } })                       ;
  const attempt  = await verifyPass(repo, work.record.id)                                                              ;
  assert.equal(attempt.result, "passed");
  const assessment = await assessWork({ repo, workId: work.record.id });
  assert.equal(assessment.criteria[0].usable, true);
  assert.equal(assessment.complete, false);
  assert.ok(assessment.reasons.some((reason) => /요구사항 참조/.test(reason)));
  await assert.rejects(completeWork({ repo, workId: work.record.id }), /요구사항 참조/);
});

test("영역 이름의 대소문자와 Unicode NFC 차이는 별도 영역을 생성하지 않는다", async (t) => {
  const repo     = await repository(t)                                                                                                                              ;
  const original = request(repo)                                                                                                                                    ;
  const first    = await openWork(original)                                                                                                                         ;
  const lower    = await openWork({ ...original, requestId: "area-lower", request: "소문자 영역으로 다음 작업", decision: { ...original.decision, area: "chat" } }) ;
  assert.equal(dirname(dirname(first.path)), dirname(dirname(lower.path)));
  assert.match(lower.path, /002-/);
  const composed   = await openWork({ ...original, requestId: "area-nfc", request: "정규화 영역 첫 작업", decision: { ...original.decision, area: "가" } }                   ) ;
  const decomposed = await openWork({ ...original, requestId: "area-nfd", request: "분해형 영역 다음 작업", decision: { ...original.decision, area: "가".normalize("NFD") } }) ;
  assert.equal(dirname(dirname(composed.path)).normalize("NFC"), dirname(dirname(decomposed.path)).normalize("NFC"));
  assert.match(decomposed.path, /002-/);
  const directories = (await readdir(join(repo, "docs", "work"), { withFileTypes: true })).filter((entry) => entry.isDirectory());
  assert.equal(directories.length, 2);
});

test("기존 목차 내용을 보존하고 새 Chat·Workflow 항목을 각각의 영역에 등록한다", async (t) => {
  const repo = await repository(t);
  await legacyWork(repo);
  const indexFile        = join(repo, "docs", "work", "INDEX.md")                                                                         ;
  const introduction     = "# 작업 목차\n\n기존 도입 설명을 그대로 유지한다.\n\n"                                                         ;
  const chatExisting     = "## Chat\n\n기존 Chat 설명을 그대로 유지한다.\n\n### 007 — 이전 중단 검증\n\n과거 기록의 설명을 유지한다.\n\n" ;
  const workflowExisting = "## Workflow\n\n기존 Workflow 설명을 그대로 유지한다.\n"                                                       ;
  await writeFile(indexFile, introduction + chatExisting + workflowExisting);
  const original        = request(repo)                                                                                                                                                                 ;
  const chat            = await openWork({ ...original, decision: { ...original.decision, title: "새 Chat 변경" } })                                                                                    ;
  const workflowRequest = { ...original, requestId: "request-workflow-index", request: "새 Workflow 변경을 접수한다", decision: { ...original.decision, area: "Workflow", title: "새 Workflow 변경" } } ;
  const workflow        = await openWork(workflowRequest)                                                                                                                                               ;
  assert.match(chat.path, /Chat[/\\]008-/);
  assert.match(workflow.path, /Workflow[/\\]001-/);
  const index = await readFile(indexFile, "utf8");
  assert.ok(index.startsWith(introduction + chatExisting));
  const chatStart     = index.indexOf("## Chat\n"    ) ;
  const workflowStart = index.indexOf("## Workflow\n") ;
  assert.ok(chatStart >= 0 && workflowStart > chatStart);
  const chatSection     = index.slice(chatStart, workflowStart) ;
  const workflowSection = index.slice(workflowStart           ) ;
  assert.match(chatSection, /### 008 — 새 Chat 변경/);
  assert.match(chatSection, /Chat\/008-/);
  assert.doesNotMatch(chatSection, /새 Workflow 변경/);
  assert.ok(workflowSection.startsWith(workflowExisting));
  assert.match(workflowSection, /### 001 — 새 Workflow 변경/);
  assert.match(workflowSection, /Workflow\/001-/);
  assert.doesNotMatch(workflowSection, /새 Chat 변경/);
  assert.equal(index.match(/^## Chat$/gm)?.length, 1);
  assert.equal(index.match(/^## Workflow$/gm)?.length, 1);
  await openWork(workflowRequest);
  assert.equal(await readFile(indexFile, "utf8"), index);
});

test("기준 ID를 제거해도 당시 기준 스냅샷과 검증 시도를 보존하며 현재 기준을 다시 검사한다", async (t) => {
  const repo     = await repository(t)                                                                                                                     ;
  const original = request(repo)                                                                                                                           ;
  const criteria = [...original.decision.criteria, { id: "AC-2", description: "당시 함께 검사한 별도 기준", required: true }]                              ;
  const work     = await openWork({ ...original, decision: { ...original.decision, criteria } })                                                           ;
  const old      = await verifyWork({ repo, workId: work.record.id, command: process.execPath, args: ["checks/pass.ts"], criterionIds: ["AC-1", "AC-2"] }) ;
  assert.deepEqual(old.criteriaSnapshot.map((criterion) => criterion.id), ["AC-1", "AC-2"]);
  const record = (await readWork({ repo, workId: work.record.id })).record;
  record.criteria = record.criteria.filter((criterion) => criterion.id !== "AC-2");
  await writeFile(work.path, `${JSON.stringify(record, null, 2)}\n`);
  const preserved = await readWork({ repo, workId: work.record.id });
  assert.deepEqual(preserved.record.workflow.verifications[0].criteriaSnapshot, old.criteriaSnapshot);
  assert.deepEqual(preserved.record.workflow.verifications[0].criterionIds, ["AC-1", "AC-2"]);
  assert.equal((await assessWork({ repo, workId: work.record.id })).criteria[0].usable, false);
  const fresh      = await verifyPass(repo, work.record.id)             ;
  const assessment = await assessWork({ repo, workId: work.record.id }) ;
  assert.equal(assessment.criteria[0].usable, true);
  assert.deepEqual(assessment.record.workflow.verifications.map((attempt) => attempt.id), [old.id, fresh.id]);
  assert.deepEqual(assessment.record.workflow.verifications[0].criteriaSnapshot, old.criteriaSnapshot);
});


test("강제 종료된 실제 작업 잠금의 토큰을 확인해 복구하고 같은 작업을 재개한다", { timeout: 30_000 }, async (t) => {
  const repo      = await repository(t)                                                                                                                                                                         ;
  const moduleUrl = new URL("../scripts/workflow/lock.ts", import.meta.url).href                                                                                                                                ;
  const code      = `import {withWorkLock} from ${JSON.stringify(moduleUrl)};await withWorkLock(${JSON.stringify(repo)},async()=>{console.log('LOCKED');await new Promise(()=>{setInterval(()=>{},1000);});});` ;
  const child     = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: ["ignore", "pipe", "pipe"] })                                                                                         ;
  t.after(() => { if (child.exitCode === null) child.kill("SIGKILL"); });
  await once(child.stdout, "data");
  const alive = await inspectWorkLock({ repo });
    assert.ok(alive.owner && "token" in alive.owner && typeof alive.owner.token === "string");
  assert.equal(alive.status, "owner_alive");
  await assert.rejects(recoverWorkLock({ repo, token: alive.owner.token }), /종료가 확인/);
  await assert.rejects(openWork(request(repo)), /갱신 중/);
  const stopped = once(child, "exit"); child.kill("SIGKILL"); await stopped;
  const dead = await inspectWorkLock({ repo });
    assert.ok(dead.owner && "token" in dead.owner && typeof dead.owner.token === "string");
  assert.equal(dead.status, "owner_exited");
  await assert.rejects(recoverWorkLock({ repo, token: "관찰하지 않은 토큰" }), /토큰/);
  const attempts = await Promise.allSettled([recoverWorkLock({ repo, token: dead.owner.token }), recoverWorkLock({ repo, token: dead.owner.token })]);
  assert.equal(attempts.filter((attempt) => attempt.status === "fulfilled").length, 1);
  assert.equal((await inspectWorkLock({ repo })).status, "absent");
  assert.equal((await openWork(request(repo))).record.status, "ready");
});

test("다른 호스트·살아 있는 PID·옛 빈 잠금의 임의 회수를 거부한다", { timeout: 30_000 }, async (t) => {
  const repo = await repository(t);
  await mkdir(join(repo, ".www"));
  const file = join(repo, ".www/work-records.lock");
  await withWorkLock(repo, async () => {
    const alive = await inspectWorkLock({ repo });
    assert.ok(alive.owner && "token" in alive.owner && typeof alive.owner.token === "string");
    assert.equal(alive.recoverable, false);
    await assert.rejects(recoverWorkLock({ repo, token: alive.owner.token }), /종료가 확인/);
  });
  await writeFile(file, JSON.stringify({ schemaVersion: 1, token: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", pid: process.pid, hostname: "다른-호스트" }));
  assert.equal((await inspectWorkLock({ repo })).status, "different_host");
  await assert.rejects(recoverWorkLock({ repo, token: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }), /같은 호스트/);
  await writeFile(file, "");
  assert.equal((await inspectWorkLock({ repo })).status, "unknown_owner");
  await assert.rejects(recoverWorkLock({ repo, token: "" }), /토큰/);
});


test("공개 전체 검사 action과 작업 status가 문서 변경을 기능 증거와 따로 표시한다", { timeout: 30_000 }, async (t) => {
  const repo = await repository(t)           ;
  const work = await openWork(request(repo)) ;
  await verifyPass(repo, work.record.id);
  const args    = { repo, action: "check-repository", command: process.execPath, args: ["checks/pass.ts"] } ;
  const checked = JSON.parse((await exec(process.execPath, [workCommand, JSON.stringify(args)])).stdout)    ;
  assert.equal(checked.result, "passed");
  const current = await assessWork({ repo, workId: work.record.id });
  assert.equal(current.repositoryConsistency.current, true);
  assert.equal(current.criteria[0].usable, true);
  await advanceWork({ repo, workId: work.record.id, intent: "verify" });
  const changed = await assessWork({ repo, workId: work.record.id });
  assert.equal(changed.repositoryConsistency.current, false);
  assert.equal(changed.criteria[0].usable, true);
  const publicStatus = JSON.parse((await exec(process.execPath, [workCommand, JSON.stringify({ repo, action: "repository-status" })])).stdout);
  assert.ok(publicStatus.reasons.includes("repository_changed"));
});


test("문서 검토 누락·잘못된 경로·빈 이유·없는 문서의 통과 판단을 거부한다", async (t) => {
  const repo = await repository(t);
  const { record } = await openWork(request(repo));
  const workId = record.id;
  await verifyPass(repo, workId);
  assert.equal((await assessWork({ repo, workId })).documentation.usable, false);
  await assert.rejects(completeWork({ repo, workId }), /문서 영향 검토 없음/);
  const latest = documentationOf(await documentReview(repo, workId)).at(-1);
  assert.ok(latest);
  const valid = latest.documents;
  for (const documents of [
    valid.slice(1),
    [...valid, { path: "../outside.md", decision: "unchanged" as const, reason: "경로 탈출" }],
    [...valid, { path: "docs/work/history.md", decision: "unchanged" as const, reason: "작업 이력" }],
    [...valid, valid[0]],
    valid.map((item, index) => index === 0 ? { ...item, reason: " " } : item),
    valid.map((item) => item.path === "docs/PRODUCT.md" ? { ...item, decision: "unchanged" as const } : item),
  ]) await assert.rejects(recordDocumentReview({ repo, workId, documents }), /문서 검토|문서 영향|일반 파일/);
  assert.equal(documentationOf(await readWork({ repo, workId })).length, 1);
});

test("정본 문서 변경은 검토와 최종 감사 지문을 무효화하고 무관한 제품 검사 증거는 유지한다", async (t) => {
  const repo = await repository(t);
  await writeFile(join(repo, "docs", "DEVELOPMENT.md"), "# 개발 안내\n");
  const { record } = await openWork(request(repo));
  const workId  = record.id                          ;
  const attempt = await verifyPass(repo, workId)     ;
  const work    = await documentReview(repo, workId) ;
  const before  = await assessWork({ repo, workId }) ;
  assert.equal(before.documentation.usable, true);
  await writeFile(join(repo, "docs", "DEVELOPMENT.md"), "# 개발 안내\n\n바뀐 검사 절차\n");
  const after = await assessWork({ repo, workId });
  assert.equal(after.documentation.usable, false);
  assert.ok(after.documentation.reasons.includes("문서 검토 후 문서 변경"));
  assert.notEqual(after.source.digest, before.source.digest);
  assert.equal(after.criteria[0].usable, true);
  assert.equal(after.record.workflow.verifications[0].id, attempt.id);
  await assert.rejects(completeWork({ repo, workId }), /문서 검토 후 문서 변경/);
  const next = await recordDocumentReview({ repo, workId, documents: documentationOf(work)[0].documents });
  assert.equal(documentationOf(next).length, 2);
  assert.equal((await assessWork({ repo, workId })).documentation.usable, true);
  assert.equal((await resumeWork({ repo, workId })).nextAction, "review");
});

test("소스와 같은 AC ID의 정의 변경도 이전 문서 검토를 무효화한다", async (t) => {
  const repo   = await repository(t)           ;
  const work   = await openWork(request(repo)) ;
  const workId = work.record.id                ;
  await documentReview(repo, workId);
  await writeFile(join(repo, "src", "item.ts"), "export const value = 2;\n");
  assert.ok((await assessWork({ repo, workId })).documentation.reasons.includes("문서 검토 후 소스 변경"));
  await documentReview(repo, workId);
  const current = await readWork({ repo, workId });
  current.record.criteria[0].description = "같은 ID에 변경된 요구";
  await writeFile(current.path, JSON.stringify(current.record));
  const assessment = await assessWork({ repo, workId });
  assert.ok(assessment.documentation.reasons.includes("문서 검토 후 기준 변경"));
  assert.equal(documentationOf(assessment).length, 2);
});

test("과거 작업 근거와 잘못된 요구 참조가 문서 검토의 상태 조회·재개를 중단시키지 않는다", async (t) => {
  const repo = await repository(t);
  await writeFile(join(repo, "docs", "work", "prior.md"), '<a id="PAST-01"></a>\n과거 결정 근거\n');
  const initial = request(repo);
  initial.decision.criteria[0].requirementRefs = ["docs/work/prior.md#PAST-01"];
  const work   = await openWork(initial) ;
  const workId = work.record.id          ;
  await documentReview(repo, workId);
  const assessment = await assessWork({ repo, workId });
  assert.equal(assessment.documentation.usable, true);
  assert.equal(assessment.documentation.paths.includes("docs/work/prior.md"), false);
  assert.equal((await resumeWork({ repo, workId })).record.id, workId);
  for (const ref of ["CHAT-REQUEST-01", "docs/specs/%ZZ.md#INVALID"]) {
    const current = await readWork({ repo, workId });
    current.record.criteria[0].requirementRefs = [ref];
    await writeFile(current.path, JSON.stringify(current.record));
    const invalid = await assessWork({ repo, workId });
    assert.equal(invalid.complete, false);
    assert.match(invalid.reasons.join(" "), /요구사항 참조/);
    assert.equal((await resumeWork({ repo, workId })).record.id, workId);
  }
});


test("살아있는 원장 잠금 경합은 verifier 한 번과 durable 회수·중복 억제로 처리한다", async t => {
  const repo = await repository(t);
  await writeFile(join(repo, "checks/pass.ts"), "import fs from 'node:fs'; fs.mkdirSync('.www',{recursive:true}); fs.appendFileSync('.www/calls','called\\n');\n");
  const work = await openWork(request(repo)), workId = work.record.id;
  let artifactPath = "", attemptId = "";
  await withWorkLock(repo, async () => {
    const lockBefore = await readFile(join(repo, ".www/work-records.lock"), "utf8");
    const attempt = await verifyPass(repo, workId);
    assert.equal(attempt.recorded, false);
    assert.equal(attempt.result, "passed");
    artifactPath = attempt.artifactPath; attemptId = attempt.id;
    assert.ok((await readFile(join(repo, artifactPath), "utf8")).includes(attempt.id));
    assert.equal((await readWork({ repo, workId })).record.workflow.verifications.length, 0);
    assert.equal(await readFile(join(repo, ".www/calls"), "utf8"), "called\n");
    assert.equal((await inspectWorkLock({ repo })).status, "owner_alive");
    assert.equal(await readFile(join(repo, ".www/work-records.lock"), "utf8"), lockBefore);
  });
  const recovered = await appendPending({ repo, workId, artifactPath });
  assert.equal(recovered.recorded, true);
  const report = join(dirname(work.path), "verification.md");
  const before = await readFile(report, "utf8");
  await appendPending({ repo, workId, artifactPath });
  assert.equal(await readFile(report, "utf8"), before);
  assert.equal(before.split(`<a id="${attemptId}">`).length - 1, 1);
  assert.equal((await readWork({ repo, workId })).record.workflow.verifications.length, 1);
  assert.equal(await readFile(join(repo, ".www/calls"), "utf8"), "called\n");
  await assert.rejects(appendPending({ repo, workId: "work-22222222-2222-4222-8222-222222222222", artifactPath }), /작업 불일치/);
  await assert.rejects(appendPending({ repo, workId, artifactPath: "../outside.json" }), /경로 오류/);
});

test("pending 회수의 소스·기준 drift는 과거 결과만 보존하고 통과로 승격하지 않는다", async t => {
  for (const drift of ["source", "criteria"]) {
    const repo = await repository(t), work = await openWork(request(repo)), workId = work.record.id;
    const attempt = await withWorkLock(repo, () => verifyPass(repo, workId));
    assert.equal(attempt.recorded, false);
    if (drift === "source") await writeFile(join(repo, "src/item.ts"), "export const value = 2;\n");
    else {
      const current = await readWork({ repo, workId });
      current.record.criteria[0].description += " 변경";
      await writeFile(current.path, JSON.stringify(current.record));
    }
    await appendPending({ repo, workId, artifactPath: attempt.artifactPath });
    const current = await readWork({ repo, workId });
    assert.equal(current.record.workflow.verifications[0].result, "passed");
    assert.equal(current.record.criteria[0].result, "unverified");
    assert.match(current.record.blockedReason ?? "", new RegExp(`${drift}_changed`));
  }
});

test("동일 review ID는 멱등이며 다른 내용과 action 실패는 재시도하지 않는다", async t => {
  const repo = await repository(t), work = await openWork(request(repo)), workId = work.record.id;
  const review = { id: "review-duplicate", verdict: "not_run" };
  let artifactPath = "";
  await withWorkLock(repo, async () => {
    const result = await recordReview({ repo, workId, review });
    assert.equal(result.recorded, false); artifactPath = result.artifactPath;
  });
  await appendPending({ repo, workId, artifactPath });
  const savedReview = await recordReview({ repo, workId, review });
  assert.equal(savedReview.recorded, true);
  if (!savedReview.recorded) throw new Error("저장 실패");
  assert.equal(savedReview.record.id, workId);
  assert.equal((await readWork({ repo, workId })).record.workflow.reviews.length, 1);
  await assert.rejects(recordReview({ repo, workId, review: { ...review, verdict: "pass" } }));
  let calls = 0;
  await assert.rejects(retryWorkWriter(() => withWorkLock(repo, async () => { calls++; throw Object.assign(new Error("action failed"), { code: "EEXIST" }); })), /action failed/);
  assert.equal(calls, 1);
});

test("malformed pending은 문서·원장을 쓰기 전에 명시 오류로 거부한다", async t => {
  const repo = await repository(t), work = await openWork(request(repo)), workId = work.record.id;
  const attempt = await withWorkLock(repo, () => verifyPass(repo, workId));
  const target = join(repo, attempt.artifactPath), original = await readFile(target, "utf8");
  const before = await readFile(work.path, "utf8");
  for (const field of ["source", "criteriaSnapshot", "criterionIds", "environment", "args", "output", "artifacts"]) {
    const pending = JSON.parse(original);
    pending.payload[field] = field === "source" ? { files: null } : null;
    await writeFile(target, JSON.stringify(pending));
    await assert.rejects(appendPending({ repo, workId, artifactPath: attempt.artifactPath }), error => error instanceof Error && !(error instanceof TypeError) && /회수 검증/.test(error.message));
    assert.equal(await readFile(work.path, "utf8"), before);
    await assert.rejects(readFile(join(dirname(work.path), "verification.md")), /ENOENT/);
  }
  await writeFile(target, original);
  assert.equal((await appendPending({ repo, workId, artifactPath: attempt.artifactPath })).recorded, true);
});

test("pending 명령 권한 철회는 append 전에 거부하고 문서 검토 후에도 PASS로 승격하지 않는다", async t => {
  const repo = await repository(t), work = await openWork(request(repo)), workId = work.record.id;
  const attempt = await withWorkLock(repo, () => verifyPass(repo, workId));
  const current = await readWork({ repo, workId });
  assert.equal(current.record.schemaVersion, 2);
  current.record.workflow.authorization.verifierCommands = [];
  await writeFile(work.path, JSON.stringify(current.record));
  const before = await readFile(join(repo, attempt.artifactPath), "utf8");
  for (let index = 0; index < 2; index++) await assert.rejects(appendPending({ repo, workId, artifactPath: attempt.artifactPath }), /command_authorization_changed/);
  const latest = await readWork({ repo, workId });
  assert.equal(latest.record.workflow.verifications.length, 0);
  await assert.rejects(readFile(join(dirname(work.path), "verification.md")), /ENOENT/);
  await documentReview(repo, workId);
  const assessment = await assessWork({ repo, workId });
  assert.equal(assessment.complete, false);
  if (assessment.legacy) throw new Error("schema2 필요");
  assert.equal(assessment.criteria[0].usable, false);
  await assert.rejects(completeWork({ repo, workId }), /현재 증거로 완료/);
  assert.equal(await readFile(join(repo, attempt.artifactPath), "utf8"), before);
});


test("분업 계획 저장은 부모 권한을 검사하고 같은 계획의 원장을 다시 쓰지 않는다", async t => {
  const repo = await repository(t);
  const work = await openWork(request(repo));
  const workId = work.record.id;
  const plan = { units: [{ taskId: "single", goal: "단일 소유 작업", inputs: ["src"], writePaths: ["src/item.ts"], excludedPaths: [], dependencies: [], artifacts: ["src/item.ts"], criterionIds: ["AC-1"], verification: { command: process.execPath, args: ["checks/pass.ts"] }, resultPath: "src/item.ts" }] };
  const saved = await setDecompositionPlan({ repo, workId, plan });
  assert.deepEqual(saved.record.workflow.decomposition, plan);
  const before = await readFile(work.path, "utf8");
  const beforeStat = await stat(work.path);
  await setDecompositionPlan({ repo, workId, plan });
  assert.equal(await readFile(work.path, "utf8"), before);
  const afterStat = await stat(work.path);
  assert.equal(afterStat.ino, beforeStat.ino);
  assert.equal(afterStat.mtimeMs, beforeStat.mtimeMs);
  await assert.rejects(setDecompositionPlan({ repo, workId, plan: { units: [{ ...plan.units[0], writePaths: ["outside.ts"] }] } }), /범위를 벗어/);
  assert.equal(await readFile(work.path, "utf8"), before);
  const assessment = await assessWork({ repo, workId });
  assert.equal(assessment.complete, false);
  assert.match(assessment.reasons.join("; "), /unit_acceptance_missing/);
});

test("부분 기준의 실제 검증 통과는 나머지 필수 검증 전까지 review로 승격하지 않는다", async t => {
  const repo = await repository(t);
  const initial = request(repo);
  const work = await openWork({ ...initial, decision: { ...initial.decision, criteria: [...initial.decision.criteria,
    { id: "AC-2", description: "두 번째 필수 기준의 실제 검증", required: true, requirementRefs: ["docs/specs/chat.md#CHAT-STOP-01"] }] } });
  const workId = work.record.id;
  const first = await verifyPass(repo, workId);
  assert.equal(first.executor, "process");
  const partial = await readWork({ repo, workId });
  assert.equal(partial.record.workflow.nextAction, "verify");
  assert.equal(partial.record.criteria[0].result, "passed");
  assert.equal(partial.record.criteria[1].result, "unverified");
  assert.equal(partial.record.workflow.verifications[0].id, first.id);
  await verifyWork({ repo, workId, command: process.execPath, args: ["checks/pass.ts"], criterionIds: ["AC-2"] });
  const current = await readWork({ repo, workId });
  assert.equal(current.record.workflow.nextAction, "review");
  assert.equal(current.record.workflow.verifications.length, 2);
  assert.ok((await assessWork({ repo, workId })).criteria.every(item => item.usable));
  await writeFile(join(repo, "src/item.ts"), "export const value = 1;\n// 다른 필수 기준의 과거 통과는 오래됨\n");
  await verifyPass(repo, workId);
  const stale = await assessWork({ repo, workId });
  assert.equal(stale.record.workflow.nextAction, "verify");
  assert.equal(stale.criteria[0].usable, true);
  assert.ok(stale.criteria[1].reasons.includes("source_changed"));
  await verifyWork({ repo, workId, command: process.execPath, args: ["checks/pass.ts"], criterionIds: ["AC-2"] });
  assert.equal((await readWork({ repo, workId })).record.workflow.nextAction, "review");
});

test("문서 검토 기록은 미실행 또는 오래된 필수 검증을 review로 승격하지 않는다", async t => {
  const repo = await repository(t);
  const work = await openWork(request(repo));
  const workId = work.record.id;
  const unverified = await documentReview(repo, workId);
  assert.equal(unverified.record.workflow.nextAction, "verify");
  assert.equal((await assessWork({ repo, workId })).documentation.usable, true);
  const attempt = await verifyPass(repo, workId);
  const verified = await documentReview(repo, workId);
  assert.equal(verified.record.workflow.nextAction, "review");
  await writeFile(join(repo, "src/item.ts"), "export const value = 1;\n// 현재 소스의 내용 식별 변경\n");
  const stale = await documentReview(repo, workId);
  assert.equal(stale.record.workflow.nextAction, "verify");
  assert.equal(stale.record.workflow.verifications[0].id, attempt.id);
  assert.equal(stale.record.workflow.verifications[0].result, "passed");
  assert.ok((await assessWork({ repo, workId })).criteria[0].reasons.includes("source_changed"));
});

async function passingNextActionReviewFixture(repo: string, workId: string) {
  const assessment = await assessWork({ repo, workId });
  const latest = assessment.record.workflow.verifications.at(-1);
  assert.ok(latest);
  // 실제 provider 감사가 아니다. 기존 완료 predicate와 다음 행동 분기를 격리 검사하는 명시적 fixture다.
  const fixture = await runReview({ repo, source: assessment.source, criteriaDigest: criteriaDigest(assessment.record), policyInfo: await loadReviewPolicy({ root: repo }), inputPaths: ["src/item.ts"],
    run: async () => ({ code: 0, signal: null, error: null,
      stdout: JSON.stringify({ type: "result", is_error: false, structured_output: { verdict: "pass", findings: ["다음 행동 predicate fixture: 실제 모델 감사 아님"] }, modelUsage: { "claude-opus-unit-fixture": {} } }),
      stderr: "주입 fixture이며 실제 모델 감사 미실행" }) });
  assert.equal(fixture.executor, "injected");
  return recordReview({ repo, workId, review: { ...fixture, executor: "process" } });
}

test("usable 감사 기록도 미충족 필수 검증이 있으면 verify를 유지하고 현재 전체 통과만 complete로 안내한다", async t => {
  const repo = await repository(t);
  const initial = request(repo);
  const work = await openWork({ ...initial, decision: { ...initial.decision, criteria: [...initial.decision.criteria,
    { id: "AC-2", description: "감사 이전에 필요한 두 번째 필수 검증", required: true, requirementRefs: ["docs/specs/chat.md#CHAT-STOP-01"] }] } });
  const workId = work.record.id;
  await verifyPass(repo, workId);
  await documentReview(repo, workId);
  await passingNextActionReviewFixture(repo, workId);
  const partial = await assessWork({ repo, workId });
  assert.equal(partial.review.usable, true);
  assert.equal(partial.record.workflow.nextAction, "verify");
  assert.equal(partial.record.workflow.reviews.length, 1);
  await assert.rejects(completeWork({ repo, workId }), /AC-2/);
  await verifyWork({ repo, workId, command: process.execPath, args: ["checks/pass.ts"], criterionIds: ["AC-2"] });
  await documentReview(repo, workId);
  await passingNextActionReviewFixture(repo, workId);
  const current = await assessWork({ repo, workId });
  assert.equal(current.review.usable, true);
  assert.equal(current.record.workflow.nextAction, "complete");
  assert.equal((await completeWork({ repo, workId })).record.status, "done");
  await writeFile(join(repo, "src/item.ts"), "export const value = 1;\n// 감사 자체가 현재여도 이전 검증은 오래됨\n");
  await documentReview(repo, workId);
  await passingNextActionReviewFixture(repo, workId);
  const stale = await assessWork({ repo, workId });
  assert.equal(stale.review.usable, true);
  assert.equal(stale.record.workflow.nextAction, "verify");
  assert.ok(stale.criteria.every(item => item.reasons.includes("source_changed")));
  assert.equal(stale.record.workflow.reviews.length, 3);
  assert.equal(stale.record.workflow.verifications.length, 2);
});

test("현재 필수 실제 실패는 문서 검토 뒤에도 build와 실패 이유를 유지하고 오래된 실패는 verify다", async t => {
  for (const implementation of [true, false]) {
    const repo = await repository(t);
    const initial = request(repo);
    const work = await openWork({ ...initial, approval: { ...initial.approval, implementation } });
    const workId = work.record.id;
    const failed = await verifyWork({ repo, workId, command: process.execPath, args: ["checks/fail.ts"], criterionIds: ["AC-1"] });
    assert.equal(failed.executor, "process");
    assert.equal(failed.exitCode, 7);
    assert.equal(failed.sourceStable, true);
    assert.equal(failed.environmentStable, true);
    const expected = implementation ? "build" : "verify";
    assert.equal((await readWork({ repo, workId })).record.workflow.nextAction, expected);
    const documented = await documentReview(repo, workId);
    assert.equal(documented.record.workflow.nextAction, expected);
    assert.match(documented.record.blockedReason ?? "", /AC-1: verification_failed/);
    assert.equal((await resumeWork({ repo, workId })).nextAction, expected);
    await writeFile(join(repo, "src/item.ts"), "export const value = 1;\n// 이전 실제 실패의 소스가 오래됨\n");
    assert.equal((await documentReview(repo, workId)).record.workflow.nextAction, "verify");
    assert.equal((await resumeWork({ repo, workId })).nextAction, "verify");
    const history = (await readWork({ repo, workId })).record.workflow.verifications;
    assert.equal(history[0].id, failed.id);
    assert.equal(history[0].result, "failed");
    await verifyPass(repo, workId);
    assert.equal((await documentReview(repo, workId)).record.workflow.nextAction, "review");
  }
});

test("다른 필수 기준의 통과와 미실행은 현재 실패를 verify로 덮지 않으며 모든 실제 재통과 뒤 review다", async t => {
  const repo = await repository(t);
  const initial = request(repo);
  const work = await openWork({ ...initial, decision: { ...initial.decision, criteria: [...initial.decision.criteria,
    { id: "AC-2", description: "현재 실패와 독립된 두 번째 기준", required: true, requirementRefs: ["docs/specs/chat.md#CHAT-STOP-01"] }] } });
  const workId = work.record.id;
  const first = await verifyWork({ repo, workId, command: process.execPath, args: ["checks/fail.ts"], criterionIds: ["AC-1"] });
  assert.equal((await documentReview(repo, workId)).record.workflow.nextAction, "build");
  await verifyWork({ repo, workId, command: process.execPath, args: ["checks/pass.ts"], criterionIds: ["AC-2"] });
  const partial = await assessWork({ repo, workId });
  assert.equal(partial.record.workflow.nextAction, "build");
  assert.match(partial.record.blockedReason ?? "", /AC-1: verification_failed/);
  assert.equal(partial.criteria[1].usable, true);
  assert.equal(partial.record.workflow.verifications[0].id, first.id);
  assert.equal(partial.record.workflow.verifications[0].result, "failed");
  assert.equal((await resumeWork({ repo, workId })).nextAction, "build");
  await verifyPass(repo, workId);
  assert.equal((await readWork({ repo, workId })).record.workflow.nextAction, "review");
  assert.equal((await readWork({ repo, workId })).record.blockedReason, null);
});

test("현재 usable 감사도 실제 필수 실패의 build를 유지하고 실패가 오래되면 verify로 안내한다", async t => {
  const repo = await repository(t);
  const work = await openWork(request(repo));
  const workId = work.record.id;
  const failed = await verifyWork({ repo, workId, command: process.execPath, args: ["checks/fail.ts"], criterionIds: ["AC-1"] });
  await documentReview(repo, workId);
  await passingNextActionReviewFixture(repo, workId);
  const current = await assessWork({ repo, workId });
  assert.equal(current.review.usable, true);
  assert.equal(current.record.workflow.nextAction, "build");
  assert.match(current.record.blockedReason ?? "", /AC-1: verification_failed/);
  assert.equal((await resumeWork({ repo, workId })).nextAction, "build");
  await writeFile(join(repo, "src/item.ts"), "export const value = 1;\n// 실패는 오래됐지만 감사 자체는 새 현재 소스에서 수행\n");
  await documentReview(repo, workId);
  await passingNextActionReviewFixture(repo, workId);
  const stale = await assessWork({ repo, workId });
  assert.equal(stale.review.usable, true);
  assert.equal(stale.record.workflow.nextAction, "verify");
  assert.equal((await resumeWork({ repo, workId })).nextAction, "verify");
  assert.equal(stale.record.workflow.verifications[0].id, failed.id);
  assert.equal(stale.record.workflow.reviews.length, 2);
  await verifyPass(repo, workId);
  await documentReview(repo, workId);
  await passingNextActionReviewFixture(repo, workId);
  assert.equal((await readWork({ repo, workId })).record.workflow.nextAction, "complete");
  assert.equal((await readWork({ repo, workId })).record.blockedReason, null);
});

test("현재 실패 이유만 있어도 불안정한 source·environment·artifact 검증은 build로 승격하지 않는다", async t => {
  for (const flag of ["sourceStable", "environmentStable", "artifactsStable"] as const) {
    const repo = await repository(t);
    const work = await openWork(request(repo));
    const workId = work.record.id;
    await verifyWork({ repo, workId, command: process.execPath, args: ["checks/fail.ts"], criterionIds: ["AC-1"] });
    const saved = await readWork({ repo, workId });
    // 실제 원문을 건드리지 않는 격리 negative fixture다. 불완전한 안정성 metadata를 실제 현재 실패로 수용하면 안 된다.
    saved.record.workflow.verifications[0][flag] = false;
    await writeFile(saved.path, JSON.stringify(saved.record));
    const assessment = await assessWork({ repo, workId });
    assert.deepEqual(assessment.criteria[0].reasons, ["verification_failed"]);
    assert.equal((await documentReview(repo, workId)).record.workflow.nextAction, "verify");
    assert.equal((await resumeWork({ repo, workId })).nextAction, "verify");
  }
});

test("정상 종료한 명령이 첨부 원문을 바꾸면 기준을 미검증으로 기록한다", async t => {
  const repo = await repository(t);
  const proof = ".www/proof.txt";
  const args = ["checks/rewrite-proof.ts"];
  await mkdir(join(repo, ".www"), { recursive: true });
  await writeFile(join(repo, proof), "실행 전 원문\n");
  await writeFile(join(repo, args[0]), "import { writeFileSync } from 'node:fs';\nwriteFileSync('.www/proof.txt', '실행 후 원문');\n");
  const initial = request(repo);
  initial.approval.verifierCommands.push(JSON.stringify([process.execPath, ...args]));
  const { record } = await openWork(initial);
  const workId = record.id;
  await verifyPass(repo, workId);
  const attempt = await verifyWork({ repo, workId, command: process.execPath, args, criterionIds: ["AC-1"], artifactPaths: [proof] });
  assert.equal(attempt.exitCode, 0);
  assert.equal(attempt.artifactsStable, false);
  assert.equal(attempt.result, "failed");
  const current = await assessWork({ repo, workId });
  assert.equal(current.record.criteria[0].result, "unverified");
  assert.equal(current.record.workflow.nextAction, "verify");
  assert.equal(current.criteria[0].usable, false);
  assert.equal(current.record.workflow.verifications.length, 2);
});

test("분업 미수용은 기준 통과·문서·감사·재개 뒤에도 구현 권한에 맞는 복구 단계로 안내한다", async t => {
  for (const implementation of [true, false]) {
    const repo = await repository(t);
    const initial = request(repo);
    const work = await openWork({ ...initial, approval: { ...initial.approval, implementation } });
    const workId = work.record.id;
    await setDecompositionPlan({ repo, workId, plan: { units: [{ taskId: "pending-unit", goal: "결과 수용 대기", inputs: ["src"], writePaths: ["src/item.ts"], excludedPaths: [], dependencies: [], artifacts: ["src/item.ts"], criterionIds: ["AC-1"], verification: { command: process.execPath, args: ["checks/pass.ts"] }, resultPath: "src/item.ts" }] } });
    assert.equal((await documentReview(repo, workId)).record.workflow.nextAction, "verify");
    const passed = await verifyPass(repo, workId);
    const expected = implementation ? "build" : "verify";
    const assertPendingUnit = async () => {
      const current = await assessWork({ repo, workId });
      assert.ok(current.criteria.every(criterion => criterion.usable));
      assert.equal(current.record.workflow.nextAction, expected);
      assert.match(current.record.blockedReason ?? "", /pending-unit: unit_acceptance_missing/);
      assert.notEqual(current.record.status, "done");
    };
    await assertPendingUnit();
    await documentReview(repo, workId);
    await assertPendingUnit();
    await passingNextActionReviewFixture(repo, workId);
    assert.equal((await assessWork({ repo, workId })).review.usable, true);
    await assertPendingUnit();
    assert.equal((await resumeWork({ repo, workId })).nextAction, expected);
    await assert.rejects(completeWork({ repo, workId }), /pending-unit: unit_acceptance_missing/);
    assert.equal((await readWork({ repo, workId })).record.workflow.verifications[0].id, passed.id);
    await verifyWork({ repo, workId, command: process.execPath, args: ["checks/fail.ts"], criterionIds: ["AC-1"] });
    const failed = await documentReview(repo, workId);
    assert.equal(failed.record.workflow.nextAction, expected);
    assert.equal(failed.record.blockedReason, "AC-1: verification_failed");
    await writeFile(join(repo, "src/item.ts"), "export const value = 1;\n// 과거 검증은 현재 적용 불가\n");
    assert.equal((await documentReview(repo, workId)).record.workflow.nextAction, "verify");
    assert.equal((await resumeWork({ repo, workId })).nextAction, "verify");
  }
});

test("수용한 분업은 보고서 준비로 진행하고 필수 기준 밖 산출물이 바뀌면 build로 복귀한다", async t => {
  const { runDevelopmentWorkflow } = await import("../scripts/workflow/run.ts");
  const { runReportedStage, finishWorkReport } = await import("../scripts/workflow/report-lifecycle.ts");
  const repo = await repository(t);
  await installDevelopmentContext(repo);
  await mkdir(join(repo, "out"));
  const initial = request(repo);
  const output = "out/result.txt";
  const unit = { taskId: "output-unit", goal: "독립 결과 수용", inputs: ["src"], writePaths: [output], excludedPaths: [], dependencies: [], artifacts: [output], criterionIds: ["AC-2"], verification: { command: process.execPath, args: ["checks/pass.ts"] }, resultPath: output };
  // 실제 Node subprocess fixture다. 모델 CLI나 실제 모델 감사는 실행하지 않는다.
  const program = `process.stdin.resume();process.stdin.on('end',()=>{require('fs').writeFileSync('out/result.txt','결과 1');console.log(JSON.stringify({type:'thread.started',thread_id:'unit-next-action-fixture'}));console.log(JSON.stringify({type:'turn.completed'}));});`;
  const execution = await runDevelopmentWorkflow({ ...initial, execute: true, eventId: "unit-next-action", writes: [output], surfaces: ["edit"],
    approval: { ...initial.approval, writePaths: [...initial.approval.writePaths, output] },
    decision: { ...initial.decision, criteria: [...initial.decision.criteria, { id: "AC-2", description: "별도 단위의 결과 수용", required: false }] },
    allocation: { taskId: unit.taskId, ownerModel: "gpt-6.1-sol", kind: "small_implementation", risk: "low", model: "gpt-6-luna", reason: "격리 subprocess 수용 검사", inputs: unit.inputs, writePaths: unit.writePaths, dependencies: [], attempt: 1 },
    decomposition: { units: [unit] }, verifier: { ...unit.verification, criterionIds: unit.criterionIds },
  }, { prepareInvocation: invocation => ({ ...invocation, command: process.execPath, args: ["-e", program] }) });
  assert.equal(execution.executor, "process");
  assert.equal(execution.acceptance?.status, "accepted", execution.acceptance?.reasons.join(", "));
  assert.ok(execution.workId);
  const workId = execution.workId;
  await runReportedStage({ repo, role: "www-dev", execute: true, workId, intent: "verify" }, async () => ({ executed: true, workId, verification: await verifyPass(repo, workId) }));
  await documentReview(repo, workId);
  await passingNextActionReviewFixture(repo, workId);
  const ready = await assessWork({ repo, workId });
  assert.equal(ready.review.usable, true);
  assert.equal(ready.record.workflow.nextAction, "complete");
  assert.equal(ready.report?.usable, false);
  assert.equal((await resumeWork({ repo, workId })).nextAction, "complete");
  await assert.rejects(completeWork({ repo, workId }), /저작 작업 보고서/);
  await writeFile(join(repo, output), "결과 2");
  await verifyPass(repo, workId);
  const documented = await documentReview(repo, workId);
  assert.equal(documented.record.workflow.nextAction, "build");
  assert.match(documented.record.blockedReason ?? "", /output-unit: artifacts_changed/);
  await passingNextActionReviewFixture(repo, workId);
  const stale = await assessWork({ repo, workId });
  assert.ok(stale.criteria.every(criterion => criterion.usable));
  assert.equal(stale.review.usable, true);
  assert.equal(stale.record.workflow.nextAction, "build");
  assert.equal((await resumeWork({ repo, workId })).nextAction, "build");
  await assert.rejects(completeWork({ repo, workId }), /output-unit: artifacts_changed/);
  await verifyWork({ repo, workId, command: process.execPath, args: unit.verification.args, criterionIds: unit.criterionIds, artifactPaths: [output] });
  await documentReview(repo, workId);
  await passingNextActionReviewFixture(repo, workId);
  assert.equal((await readWork({ repo, workId })).record.workflow.nextAction, "complete");
  await finishWorkReport({ repo, workId, narrative: { summary: "분업 결과의 현재 수용 검사", before: "산출물 변경", after: "재검증한 산출물 수용", changes: ["현재 결과를 실제 검증했다."], decisions: [], limitations: ["감사는 주입 predicate fixture이며 실제 모델 감사가 아니다."], next: [] } });
  assert.equal((await completeWork({ repo, workId })).record.status, "done");
});

test("현재 직접 요청으로 검증 argv만 CAS 추가하고 실제 Node 실행·이력·멱등·거부 경계를 보존한다", async t => {
  const repo = await repository(t);
  const work = await openWork(request(repo));
  await verifyPass(repo, work.record.id);
  const before = structuredClone((await readWork({ repo, workId: work.record.id })).record);
  const input = { repo, workId: work.record.id, role: "www-dev", direct: true, requestId: "append-node-1", request: "현재 Node 관측 명령을 추가하고 실행해줘", expectedRequestHash: work.record.workflow.requestHash, expectedAuthorizationDigest: authorizationDigest(work.record.workflow.authorization), command: process.execPath, args: ["-e", "require('node:assert/strict').equal(2 + 2, 4)"] };
  await assert.rejects(verifyWork({ ...input, criterionIds: ["AC-1"] }), /허용하지 않은/);
  await assert.rejects(addVerificationCommand({ ...input, direct: false }), /직접 요청/);
  await assert.rejects(addVerificationCommand({ ...input, role: "other" }), /역할/);
  await assert.rejects(addVerificationCommand({ ...input, expectedRequestHash: "0".repeat(64) }), /requestHash/);
  await assert.rejects(addVerificationCommand({ ...input, expectedAuthorizationDigest: "0".repeat(64) }), /CAS/);
  for (const command of ["", " ", "node\0"]) await assert.rejects(addVerificationCommand({ ...input, command }), /argv/);
  await assert.rejects(runTypedWorkflow({ action: "add-verifier", ...input, args: [42] }), /문자열 배열/);
  await assert.rejects(runTypedWorkflow({ action: "add-verifier", ...input, args: undefined }), /문자열 배열/);
  await assert.rejects(addVerificationCommand({ ...input, args: ["\0"] }), /argv/);
  await assert.rejects(runTypedWorkflow({ action: "add-verifier", ...input, direct: undefined }), /직접 요청/);
  await assert.rejects(addVerificationCommand({ ...input, requestId: before.workflow.requestId }), /재사용/);
  await assert.rejects(addVerificationCommand({ ...input, workId: (await legacyWork(repo)).record.id }), /schemaVersion 2/);
  await withWorkLock(repo, async () => {
    await assert.rejects(addVerificationCommand(input), /lock-status/);
  });
  await runTypedWorkflow({ action: "add-verifier", ...input });
  const first = await readWork(input);
  assert.deepEqual(first.record.criteria, before.criteria);
  assert.deepEqual(first.record.workflow.verifications, before.workflow.verifications);
  assert.equal(first.record.workflow.verifications.length, 1);
  assert.equal(first.record.workflow.requestHash, before.workflow.requestHash);
  assert.equal(first.record.workflow.nextAction, "verify");
  const history = first.record.workflow.verifierAuthorizations;
  assert.ok(history);
  assert.equal(history.length, 1);
  assert.deepEqual(history[0].before, before.workflow.authorization);
  assert.equal(history[0].requestHash, createHash("sha256").update(input.request).digest("hex"));
  assert.deepEqual(first.record.workflow.authorization, { ...before.workflow.authorization, verifierCommands: [...before.workflow.authorization.verifierCommands, JSON.stringify([input.command, ...input.args])] });
  const bytes = await readFile(first.path, "utf8");
  await addVerificationCommand(input);
  assert.equal(await readFile(first.path, "utf8"), bytes);
  await assert.rejects(addVerificationCommand({ ...input, request: "다른 요청" }), /내용이 달라/);
  await assert.rejects(addVerificationCommand({ ...input, args: [] }), /내용이 달라/);
  await assert.rejects(addVerificationCommand({ ...input, requestId: "stale" }), /CAS/);
  const duplicate = { ...input, requestId: "already-allowed", expectedAuthorizationDigest: authorizationDigest(first.record.workflow.authorization) };
  await exec(process.execPath, [workCommand, JSON.stringify({ action: "add-verifier", ...duplicate })], { cwd: repo });
  const same = await readWork(input);
  assert.equal(same.record.workflow.verifierAuthorizations?.[1].added, false);
  assert.deepEqual(same.record.workflow.authorization, first.record.workflow.authorization);
  assert.equal((await verifyWork({ ...input, criterionIds: ["AC-1"] })).result, "passed");
  const failing = { ...input, requestId: "failing-command", expectedAuthorizationDigest: authorizationDigest(same.record.workflow.authorization), args: ["-e", "process.exit(7)"] };
  await addVerificationCommand(failing);
  assert.equal((await verifyWork({ ...failing, criterionIds: ["AC-1"] })).result, "failed");
  const malformed = structuredClone(first.record);
  if (malformed.workflow.verifierAuthorizations) malformed.workflow.verifierAuthorizations[0].after.commit = true;
  assert.ok(validateWorkRecord(malformed, { baseDir: dirname(first.path) }).some(error => error.includes("snapshot digest")));
});

test("강제 종료된 실행 잠금은 같은 작업의 토큰으로 복구한다", { timeout: 30_000 }, async t => {
  const repo = await repository(t);
  const { record } = await openWork(request(repo));
  const workId = record.id;
  const module = new URL("../scripts/workflow/work.ts", import.meta.url).href;
  const alias = workId.toUpperCase();
  const script = `const {withWorkExecutionLease}=await import(${JSON.stringify(module)});await withWorkExecutionLease(${JSON.stringify(repo)},${JSON.stringify(alias)},"execution-sample",async()=>{console.log("LOCKED");await new Promise(()=>setInterval(()=>{},1000));});`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", script], { stdio: ["ignore", "pipe", "pipe"] });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL"); });
  await once(child.stdout, "data");
  assert.equal((await inspectWorkLock({ repo })).status, "absent");
  const active = await inspectWorkLock({ repo, workId });
  assert.equal(active.status, "owner_alive");
  assert.ok(active.owner && "token" in active.owner);
  assert.deepEqual(await readdir(join(repo, ".www/runtime")), [workId]);
  assert.deepEqual(await inspectWorkLock({ repo, workId: alias }), active);
  await assert.rejects(withWorkExecutionLease(repo, workId, "same-job", async () => undefined), /같은 작업이 실행 중/);
  await assert.rejects(recoverWorkLock({ repo, workId, token: active.owner.token }), /종료가 확인/);
  const exit = once(child, "exit");
  child.kill("SIGKILL");
  await exit;
  assert.equal((await inspectWorkLock({ repo, workId })).status, "owner_exited");
  await recoverWorkLock({ repo, workId: alias, token: active.owner.token });
  assert.equal((await inspectWorkLock({ repo, workId })).status, "absent");
  assert.equal(await withWorkExecutionLease(repo, workId, "again", async () => "resumed"), "resumed");
});

test("기존 대문자 경로의 실행 잠금도 같은 UUID로 조회하고 획득을 막는다", async t => {
  const repo = await repository(t);
  const { record } = await openWork(request(repo));
  const directory = join(repo, ".www/runtime", record.id.toUpperCase());
  await mkdir(directory, { recursive: true });
  const token = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  await writeFile(join(directory, "execution.lock"), JSON.stringify({ schemaVersion: 1, token, pid: process.pid, hostname: (await import("node:os")).hostname() }));
  const active = await inspectWorkLock({ repo, workId: record.id });
  assert.equal(active.status, "owner_alive");
  assert.ok(active.owner && "token" in active.owner && active.owner.token === token);
  await assert.rejects(withWorkExecutionLease(repo, record.id, "alias-lock", async () => undefined), /같은 작업이 실행 중/);
});

test("실행 잠금의 일시적 공유 충돌 뒤 같은 소유자와 임시 파일로 상태를 게시한다", async t => {
  const repo = await repository(t);
  const { record } = await openWork(request(repo));
  const workId = record.id;
  const rename = fs.rename;
  const read = fs.readFile;
  const attempts: string[] = [];
  let denyRead = true;
  let readFailures = 0;
  t.mock.method(fs, "readFile", async (file: string, encoding: "utf8") => {
    if (typeof file === "string" && file.endsWith("execution.lock") && denyRead) {
      denyRead = false;
      readFailures++;
      throw Object.assign(new Error("소유자 읽기 공유 충돌"), { code: "EBUSY" });
    }
    return read(file, encoding);
  });
  t.mock.method(fs, "rename", async (temporary: string, file: string) => {
    if (!file.endsWith("execution.lock")) return rename(temporary, file);
    attempts.push(temporary);
    if (attempts.length <= 2) {
      const locked = await inspectWorkLock({ repo, workId });
      assert.equal(locked.status, "owner_alive");
      assert.equal(locked.recoverable, false);
      if (attempts.length === 1) denyRead = true;
      throw Object.assign(new Error("공유 중인 잠금"), { code: attempts.length === 1 ? "EPERM" : "EBUSY" });
    }
    await rename(temporary, file);
  });
  await withWorkLock(repo, async (_root, host) => {
    assert.ok(host);
    await host.beforeSpawn();
    assert.equal(attempts.length, 3);
    assert.equal(new Set(attempts).size, 1);
    assert.equal(readFailures, 2);
    const published = await inspectWorkLock({ repo, workId });
    assert.ok(published.owner && "token" in published.owner);
    assert.deepEqual(published.owner.host, { state: "launching" });
    await host.finished();
  }, { workId });
  assert.equal((await inspectWorkLock({ repo, workId })).status, "absent");
});

test("부모가 종료되어도 실제 실행 호스트가 남아 있으면 잠금을 회수하지 않는다", { timeout: 30_000 }, async t => {
  const repo = await repository(t);
  const { record } = await openWork(request(repo));
  const workId = record.id;
  const lockModule = new URL("../scripts/workflow/work.ts", import.meta.url).href;
  const runModule = new URL("../scripts/workflow/run.ts", import.meta.url).href;
  const worker = "require('node:fs').writeFileSync('fixture-host.pid',String(process.pid));setTimeout(()=>{},15000);";
  const script = `
    const { withWorkExecutionLease } = await import(${JSON.stringify(lockModule)});
    const { runProcess } = await import(${JSON.stringify(runModule)});
    const cwd = ${JSON.stringify(repo)};
    const args = ["-e", ${JSON.stringify(worker)}];
    await withWorkExecutionLease(cwd, ${JSON.stringify(workId)}, "orphan-host", async host => {
      if (process.platform !== "win32") return runProcess({ command: process.execPath, args }, { cwd }, host);
      // Windows libuv의 기본 job은 부모 종료 시 일반 자식도 종료한다.
      const { spawn } = await import("node:child_process");
      await host.beforeSpawn();
      const child = spawn(process.execPath, args, { cwd, detached: true, stdio: "ignore", windowsHide: true });
      const closed = new Promise(resolve => child.once("close", resolve));
      child.once("error", error => console.error(error));
      if (child.pid !== undefined) await host.register(child.pid);
      await closed;
      await host.finished();
    });
  `;
  const parent = spawn(process.execPath, ["--input-type=module", "-e", script], { stdio: ["ignore", "ignore", "pipe"] });
  let parentError = "";
  parent.stderr.setEncoding("utf8");
  parent.stderr.on("data", chunk => { parentError = (parentError + chunk).slice(-2000); });
  let hostPid: number | undefined;
  let hostStopped = false;
  t.after(async () => {
    if (hostPid === undefined && !hostStopped) {
      const source = await readFile(join(repo, "fixture-host.pid"), "utf8").catch(() => "");
      if (/^[1-9][0-9]*$/.test(source)) hostPid = Number(source);
    }
    if (hostPid !== undefined && !hostStopped) try { process.kill(hostPid, "SIGTERM"); } catch { /* 이미 종료한 fixture다. */ }
    if (parent.exitCode === null && parent.signalCode === null) {
      const exited = once(parent, "exit");
      parent.kill("SIGKILL");
      await exited;
    }
  });
  const waiting = async (check: (lock: Awaited<ReturnType<typeof inspectWorkLock>>) => boolean | Promise<boolean>) => {
    const deadline = Date.now() + 8_000;
    for (;;) {
      const lock = await inspectWorkLock({ repo, workId });
      if (await check(lock)) return lock;
      if (Date.now() >= deadline) throw new Error(`실행 잠금 상태 대기 실패 ${lock.status} ${parentError}`);
      await new Promise(resolve => setTimeout(resolve, 20));
    }
  };
  const active = await waiting(async lock => !!lock.owner && "token" in lock.owner && lock.owner.host?.state === "registered"
    && await readFile(join(repo, "fixture-host.pid"), "utf8").catch(() => "") === String(lock.owner.host.pid));
  assert.ok(active.owner && "token" in active.owner && active.owner.host?.state === "registered");
  hostPid = active.owner.host.pid;
  assert.equal(await readFile(join(repo, "fixture-host.pid"), "utf8"), String(hostPid));
  const exited = once(parent, "exit");
  parent.kill("SIGKILL");
  await exited;
  assert.equal(process.kill(hostPid, 0), true);
  assert.equal((await inspectWorkLock({ repo, workId })).status, "host_alive");
  await assert.rejects(recoverWorkLock({ repo, workId, token: active.owner.token }), /종료가 확인/);
  await assert.rejects(withWorkExecutionLease(repo, workId, "next-host", async () => undefined), /같은 작업이 실행 중/);
  process.kill(hostPid, "SIGTERM");
  await waiting(lock => lock.status === "owner_exited");
  hostStopped = true;
  await recoverWorkLock({ repo, workId, token: active.owner.token });
  assert.equal((await inspectWorkLock({ repo, workId })).status, "absent");
});

test("부모가 PID를 기록하기 전에 종료하면 자동으로 실행 잠금을 회수하지 않는다", { timeout: 30_000 }, async t => {
  const repo = await repository(t);
  const { record } = await openWork(request(repo));
  const workId = record.id;
  const module = new URL("../scripts/workflow/work.ts", import.meta.url).href;
  const script = `const {withWorkExecutionLease}=await import(${JSON.stringify(module)});await withWorkExecutionLease(${JSON.stringify(repo)},${JSON.stringify(workId)},"unconfirmed-host",async host=>{await host.beforeSpawn();console.log("LAUNCHING");await new Promise(()=>setInterval(()=>{},1000));});`;
  const parent = spawn(process.execPath, ["--input-type=module", "-e", script], { stdio: ["ignore", "pipe", "pipe"] });
  t.after(() => { if (parent.exitCode === null && parent.signalCode === null) parent.kill("SIGKILL"); });
  await once(parent.stdout, "data");
  const active = await inspectWorkLock({ repo, workId });
  assert.ok(active.owner && "token" in active.owner && active.owner.host?.state === "launching");
  const exited = once(parent, "exit");
  parent.kill("SIGKILL");
  await exited;
  assert.equal((await inspectWorkLock({ repo, workId })).status, "host_unconfirmed");
  await assert.rejects(recoverWorkLock({ repo, workId, token: active.owner.token }), /종료가 확인/);
});

test("후속 구현 요청은 같은 UUID에서 권한을 갱신하고 이전 요청과 검증 허용 이력을 보존한다", async t => {
  const repo = await repository(t);
  const original = request(repo);
  const opened = await openWork({ ...original, decision: { ...original.decision, intent: "design" }, approval: { ...original.approval, implementation: false, writePaths: [], mutationSurfaces: [] } });
  const workId = opened.record.id;
  const old = { repo, workId, role: "www-dev", direct: true, expectedRequestHash: opened.record.workflow.requestHash };
  await addVerificationCommand({ ...old, requestId: "old-verifier", request: "검증 명령 추가", expectedAuthorizationDigest: authorizationDigest(opened.record.workflow.authorization), command: process.execPath, args: ["-e", "process.exit(0)"] });
  await verifyPass(repo, workId);
  const before = (await readWork(old)).record;
  const input = { ...old, action: "continue-work", requestId: "build-follow-up", request: "진행하자", expectedRequestId: before.workflow.requestId,
    expectedAuthorizationDigest: authorizationDigest(before.workflow.authorization), approval: original.approval, inputs: original.inputs };
  await assert.rejects(runTypedWorkflow({ ...input, direct: false }), /직접 요청/);
  await assert.rejects(runTypedWorkflow({ ...input, approval: { ...input.approval, publish: true } }), /publish/);
  await assert.rejects(runTypedWorkflow({ ...input, approval: { ...input.approval, writePaths: ["../outside"] } }), /traversal/);
  await assert.rejects(runTypedWorkflow({ ...input, expectedAuthorizationDigest: "0".repeat(64) }), /CAS/);
  await runTypedWorkflow({ ...input, workId: workId.toUpperCase() });
  const active = await readWork(old);
  assert.equal(active.record.id, workId);
  assert.equal(active.record.workflow.requestId, input.requestId);
  assert.equal(active.record.workflow.nextAction, "build");
  assert.equal(active.record.criteria[0].result, "unverified");
  assert.deepEqual(active.record.criteria[0].evidence, before.criteria[0].evidence);
  assert.deepEqual(active.record.workflow.verifications, before.workflow.verifications);
  const otherLegacy = await legacyWork(repo);
  await assert.rejects(adoptWork({ repo, role: "www-dev", direct: true, workId: otherLegacy.record.id,
    requestId: input.requestId, request: "다른 작업 채택", approval: original.approval, inputs: original.inputs, intent: "build" }), /이미 사용/);
  assert.equal(await readFile(otherLegacy.file, "utf8"), otherLegacy.source);
  const assessment = await assessWork({ repo, workId });
  assert.equal(assessment.criteria[0]?.usable, false);
  await assert.rejects(runDevelopmentWorkflow({ ...original, execute: true, eventId: "stale-build", decision: { intent: "build", workId } }), /현재 연결된 사용자 요청/);
  await assert.rejects(runDevelopmentWorkflow({ ...original, execute: true, eventId: "stale-explicit-build",
    explicitSkill: "www-build", decision: { intent: "design", workId } }), /현재 연결된 사용자 요청/);
  await assert.rejects(runDevelopmentWorkflow({ ...original, execute: true, eventId: "stale-write-sandbox",
    decision: { intent: "design", workId } }), /현재 연결된 사용자 요청/);
  await assert.rejects(runWorkflow({ repo, workId, request: original.request, direct: true, execute: true,
    eventId: "legacy-continuation", explicitSkill: "www-build", approval: original.approval }), /www-dev 역할/);
  assert.deepEqual(active.record.workflow.continuations?.[0].previousVerifiers, before.workflow.verifierAuthorizations);
  assert.deepEqual(active.record.workflow.continuations?.[0].before.authorization, before.workflow.authorization);
  assert.equal((await openWork(original)).record.id, workId);
  await advanceWork({ repo, workId, intent: "build", writes: original.approval.writePaths, surfaces: original.approval.mutationSurfaces });
  const stable = await readFile(active.path, "utf8");
  await runTypedWorkflow(input);
  assert.equal(await readFile(active.path, "utf8"), stable);
  await assert.rejects(runTypedWorkflow({ ...input, request: "바뀐 원문" }), /내용이 달라/);
  await assert.rejects(runTypedWorkflow({ ...input, requestId: "stale-implementation" }), /requestHash CAS/);
  await assert.rejects(runTypedWorkflow({ ...input, requestId: "old-verifier" }), /재사용/);
  await withWorkLock(repo, async () => {
    await assert.rejects(runTypedWorkflow({ ...input, requestId: "locked-implementation" }), /lock-status/);
  });
  const next = { ...input, requestId: "next-implementation", request: "후속 구현",
    expectedRequestId: active.record.workflow.requestId, expectedRequestHash: active.record.workflow.requestHash, expectedAuthorizationDigest: authorizationDigest(active.record.workflow.authorization) };
  await withWorkExecutionLease(repo, workId, "running-build", async () => {
    await assert.rejects(runTypedWorkflow(next), /같은 작업이 실행 중/);
    await assert.rejects(addVerificationCommand({ ...old, request: "검증 명령 추가", requestId: "running-write-verifier",
      expectedRequestHash: active.record.workflow.requestHash, expectedAuthorizationDigest: authorizationDigest(active.record.workflow.authorization),
      command: process.execPath, args: ["--version"] }), /같은 작업이 실행 중/);
    assert.equal((await readWork(old)).record.workflow.requestId, active.record.workflow.requestId);
  });
  await runTypedWorkflow(next);
  const samePermission = { ...next, requestId: "same-text-next", expectedRequestId: next.requestId,
    expectedRequestHash: (await readWork(old)).record.workflow.requestHash,
    expectedAuthorizationDigest: authorizationDigest((await readWork(old)).record.workflow.authorization) };
  const verifier = { ...old, requestId: "prepared-verifier", request: "검증 명령 추가", command: process.execPath, args: ["--version"],
    expectedRequestId: samePermission.expectedRequestId, expectedRequestHash: samePermission.expectedRequestHash,
    expectedAuthorizationDigest: samePermission.expectedAuthorizationDigest };
  await runTypedWorkflow(samePermission);
  const verifierRequest = { ...verifier, action: "add-verifier" };
  await assert.rejects(runTypedWorkflow(verifierRequest), /requestId CAS/);
  await assert.rejects(runTypedWorkflow({ ...verifierRequest, expectedRequestId: undefined }), /requestId CAS/);
  await assert.rejects(runTypedWorkflow({ ...verifierRequest, expectedRequestId: 42 }), /검증 명령 추가 입력/);
  const currentVerifier = { ...verifierRequest, expectedRequestId: samePermission.requestId };
  await runTypedWorkflow({ ...currentVerifier, workId: workId.toUpperCase() });
  const added = await readWork(old);
  assert.equal(added.record.workflow.verifierAuthorizations?.at(-1)?.originalRequestId, samePermission.requestId);
  const afterAddition = await readFile(added.path, "utf8");
  await runTypedWorkflow(currentVerifier);
  assert.equal(await readFile(added.path, "utf8"), afterAddition);
  await assert.rejects(runTypedWorkflow({ ...samePermission, requestId: "concurrent-old", request: "같은 권한으로 낡은 요청" }), /requestId CAS/);
  await runTypedWorkflow(input);
  const latest = (await readWork(old)).record;
  assert.equal(latest.workflow.requestId, samePermission.requestId);
  assert.equal(latest.workflow.continuations?.length, 3);
  const { policy } = await loadReviewPolicy({ root: repo });
  const pastReview = { id: "review-prior-request", workId, workRequestId: next.requestId, workRequestHash: latest.workflow.requestHash };
  assert.ok(validateReview({ review: pastReview, policy, work: latest }).reasons.includes("review_request_changed"));
  const newReview = { ...pastReview, workRequestId: latest.workflow.requestId };
  assert.ok(!validateReview({ review: newReview, policy, work: latest }).reasons.includes("review_request_changed"));
  await verifyPass(repo, workId);
  assert.equal((await assessWork({ repo, workId })).criteria[0]?.usable, true);
  const tampered = structuredClone(latest);
  tampered.workflow.continuations![0]!.after.authorization.commit = true;
  assert.ok(validateWorkRecord(tampered, { baseDir: dirname(active.path) }).some(error => error.includes("후속 요청")));
});

test("현재 후속 요청으로 공식 호스트를 실행하고 같은 원문의 새 요청과 실행 ID를 구분한다", async t => {
  const repo = await repository(t);
  await installDevelopmentContext(repo, ["www-build", "www-design"]);
  const initial = request(repo);
  const { record } = await openWork({ ...initial, decision: { ...initial.decision, intent: "design" },
    approval: { ...initial.approval, implementation: false, writePaths: [], mutationSurfaces: [] } });
  const workId = record.id;
  const continueRequest = {
    ...initial, action: "continue-work", workId, requestId: "current-host-request", request: "후속 구현을 실행해줘",
    expectedRequestId: record.workflow.requestId, expectedRequestHash: record.workflow.requestHash,
    expectedAuthorizationDigest: authorizationDigest(record.workflow.authorization),
  };
  await runTypedWorkflow(continueRequest);
  const execution = {
    ...initial, request: continueRequest.request, requestId: continueRequest.requestId, eventId: "current-host-event",
    decision: { intent: "build", workId }, writes: initial.approval.writePaths, surfaces: initial.approval.mutationSurfaces, execute: true,
  };
  const program = `
    const {readFileSync,writeFileSync} = require("node:fs");
    process.stdin.resume();
    process.stdin.on("end", async () => {
      const file = ${JSON.stringify(`.www/runtime/${workId}/execution.lock`)};
      const deadline = Date.now() + 5000;
      while (JSON.parse(readFileSync(file,"utf8")).host?.pid !== process.pid) {
        if (Date.now() >= deadline) process.exit(3);
        await new Promise(resolve => setTimeout(resolve,20));
      }
      if (process.argv[1] === "write") writeFileSync("src/item.ts", "export const value = 2;\\n");
      console.log(JSON.stringify({type:"thread.started",thread_id:"current-followup-fixture"}));
      console.log(JSON.stringify({type:"turn.completed"}));
    });
  `;
  const fixture = (mode: "read" | "write") => ({ prepareInvocation: (invocation: import("../scripts/workflow/adapters/gjc.ts").ProcessInvocation) =>
    ({ ...invocation, command: process.execPath, args: ["-e", program, mode] }) });
  const dependencies = fixture("write");
  const executed = await runDevelopmentWorkflow(execution, dependencies);
  assert.equal(executed.executor, "process");
  assert.equal(executed.host?.ok, true);
  assert.equal(await readFile(join(repo, "src/item.ts"), "utf8"), "export const value = 2;\n");
  assert.ok(typeof executed.receiptPath === "string");
  const receipt = JSON.parse(await readFile(join(repo, executed.receiptPath), "utf8"));
  const events = (await readRuntime(runtimePaths(repo, workId))).events;
  const start = events.find(event => event.id === execution.eventId);
  assert.equal(start?.workRequestId, execution.requestId);
  assert.equal(receipt.workRequestId, execution.requestId);
  assert.equal(receipt.workRequestHash, start?.workRequestHash);
  assert.match(String(receipt.executionScopeDigest), /^[0-9a-f]{64}$/);
  assert.equal(receipt.executionScopeDigest, start?.executionScopeDigest);
  assert.equal((await runDevelopmentWorkflow(execution, dependencies)).duplicate, true);
  for (const changed of [{ writes: [] }, { surfaces: [] }, { sandbox: "read-only" }]) {
    await assert.rejects(runDevelopmentWorkflow({ ...execution, ...changed }, dependencies), /같은 event id의 실행 요청이 다릅니다/);
  }
  const eventId = "readonly-host-event";
  const readOnly = await runDevelopmentWorkflow({ ...execution, eventId, sandbox: "read-only", writes: [], surfaces: [] }, fixture("read"));
  assert.equal(readOnly.host?.ok, true);
  await assert.rejects(runDevelopmentWorkflow({ ...execution, eventId }, dependencies), /같은 event id의 실행 요청이 다릅니다/);
  const inquiry = { ...execution, eventId: "design-inquiry-event", requestId: "design-inquiry", request: "현재 구현을 읽고 설계를 확인해줘",
    decision: { intent: "design", workId }, sandbox: "read-only", writes: [], surfaces: [] };
  const design = await runDevelopmentWorkflow(inquiry, fixture("read"));
  assert.equal(design.host?.ok, true);
  assert.ok(typeof design.receiptPath === "string");
  const designReceipt = JSON.parse(await readFile(join(repo, design.receiptPath), "utf8"));
  const designStart = (await readRuntime(runtimePaths(repo, workId))).events.find(event => event.id === inquiry.eventId);
  assert.equal(designReceipt.workRequestHash, receipt.workRequestHash);
  assert.equal(designReceipt.executionRequestHash, createHash("sha256").update(inquiry.request).digest("hex"));
  assert.equal(designStart?.executionRequestHash, designReceipt.executionRequestHash);
  assert.equal(designReceipt.executionRequestId, inquiry.requestId);
  assert.equal((await runDevelopmentWorkflow(inquiry, fixture("read"))).duplicate, true);
  await assert.rejects(runDevelopmentWorkflow({ ...inquiry, request: "다음 구현을 위한 설계를 검토해줘" }, fixture("read")), /같은 event id의 실행 요청이 다릅니다/);
  const before = (await readWork({ repo, workId })).record.workflow;
  const next = { ...continueRequest, requestId: "second-host-request", expectedRequestId: before.requestId,
    expectedRequestHash: before.requestHash, expectedAuthorizationDigest: authorizationDigest(before.authorization) };
  await runTypedWorkflow(next);
  await assert.rejects(runDevelopmentWorkflow({ ...execution, requestId: next.requestId }, dependencies), /같은 event id의 실행 요청이 다릅니다/);
  const after = await runDevelopmentWorkflow({ ...execution, requestId: next.requestId, eventId: "second-host-event" }, dependencies);
  assert.equal(after.host?.ok, true);
  assert.equal((await inspectWorkLock({ repo, workId })).status, "absent");
});
test("영역 목록이 있으면 신규 접수에만 등록 영역과 명시 유형을 요구한다", async t => {
  const repo = await repository(t);
  const original = request(repo);
  const catalog = join(repo, "agents/www/work-areas.json");
  await writeFile(catalog, JSON.stringify(["Chat", "Work"]));
  const invalid = (area: string, kind?: string) => openWork({ ...original, decision: { ...original.decision, area, kind } });
  await assert.rejects(invalid("Chatt", "bug"), /등록되지 않은 작업 영역/);
  await assert.rejects(invalid("Chat"), /kind/);
  const saved = await openWork(original);
  assert.equal(saved.record.kind, "bug");
  await writeFile(catalog, '["Work"]');
  assert.equal((await openWork(original)).record.id, saved.record.id);
});
