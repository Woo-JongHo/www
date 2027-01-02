/**
 * @verifies RESP-DEVELOPMENT-AUTHORING
 */
import { afterEach, test } from 'bun:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { chmod, copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeFileSync } from 'node:fs';
import { syncBoxbox } from '../scripts/boxbox-installation.ts';
import { runTypedWorkflow, type CommandResult } from '../scripts/workflow.ts';

const sourceRoot         = fileURLToPath(new URL('../', import.meta.url)) ;
const fixtures: string[] = []                                             ;
afterEach(async () => {
  await Promise.all(fixtures.splice(0).map(repo => rm(repo, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })));
});

async function put(repo: string, file: string, body: string): Promise<void> {
  await mkdir(path.dirname(path.join(repo, file)), { recursive: true });
  await writeFile(path.join(repo, file), body);
}

async function fixture(legacy = false): Promise<string> {
  const repo = await mkdtemp(path.join(tmpdir(), 'www-typed-workflow-'));
  fixtures.push(repo);
  execFileSync('git', ['init', '--quiet'], { cwd: repo });
  await put(repo, '.gitignore', '.www/\nnode_modules/\n');
  await put(repo, 'docs/work/INDEX.md', '# 작업 목차\n');
  await put(repo, 'src/item.ts', 'export const value = 1;\n');
  await put(repo, 'tsconfig.json', JSON.stringify({ compilerOptions: { strict: true, noEmit: true }, include: ['src/**/*.ts'] }));
  const oldSource        = 'export const old = 1;\n'                                                                         ;
  const legacyJavaScript = legacy ? [{ path: 'old.mjs', sha256: createHash('sha256').update(oldSource).digest('hex') }] : [] ;
  await put(repo, 'source-policy.json', JSON.stringify({ schemaVersion: 1, typecheckProjects: ['tsconfig.json'], legacyJavaScript, archivedTypeScript: [], excludedVendorPaths: ['skill-library/'] }));
  if (legacy) await put(repo, 'old.mjs', oldSource);
  // 실제 컴파일러·BoxBox 실행을 대체하는 명시적 test double의 접근 확인용 파일이다.
  await put(repo, 'node_modules/typescript/bin/tsc', '');
  const launcher = path.join(repo, '.www/fixture/boxbox.mjs');
  await put(repo, '.www/fixture/boxbox.mjs', '');
  await put(repo, '.www/development.local.json', JSON.stringify({ boxboxNode: process.execPath, boxboxLauncher: launcher }));
  const contextFiles = ['AGENTS.md', 'agents/www/AGENT.md', 'docs/skills/WORKFLOW.md', 'skills/www/www-build/SKILL.md', 'agents/www/review-policy.json'];
  for (const file of contextFiles) {
    await mkdir(path.dirname(path.join(repo, file)), { recursive: true });
    await copyFile(path.join(sourceRoot, file), path.join(repo, file));
  }
  return repo;
}

function options(repo: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const id = randomUUID();
  return {
    repo, role: 'www-dev', direct: true, execute: true,
    eventId: id, requestId: id, request: 'TypeScript 항목 변경을 구현해줘',
    decision : { intent: 'build', area: 'Workflow', title: '타입 항목 변경', kind: 'feature', areas: ['dev'], owner: 'dev', criteria: [{ id: 'AC-1', description: '선언한 TypeScript 변경을 검사한다', required: true }] } ,
    approval : { implementation: true, writePaths: ['src/item.ts', 'src/other.ts', 'old.mjs'], mutationSurfaces: ['edit'], verifierCommands: [], commit: false, publish: false }                                           ,
    inputs   : ['src']                                                                                                                                                                                                     ,
    writes   : ['src/item.ts']                                                                                                                                                                                             ,
    ...overrides,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function record(value: unknown): Record<string, unknown> {
  assert.ok(isRecord(value));
  return Object.fromEntries(Object.entries(value));
}

function fakeTools(change: () => Promise<void> = async () => {}) {
  let hosted   = false                                                                                        ;
  let calls    = 0                                                                                            ;
  let prompt   = ''                                                                                           ;
  const faults = { invalidJSON: false, preType: false, preBoxbox: false, postType: false, postRefuse: false, postSyntax: false, mode: 'check' } ;
  const commands: string[][] = [];
  async function runCommand(_command: string, args: string[], _cwd: string): Promise<CommandResult> {
    commands.push([...args]);
    const base = { code: 0, stdout: '', stderr: '', outputTruncated: false };
    if (args.includes('--project')) {
      const failed = hosted ? faults.postType : faults.preType;
      return { ...base, code: failed ? 2 : 0, stdout: failed ? 'error TS2322: fixture의 의도한 타입 오류' : '' };
    }
    if (faults.invalidJSON) return { ...base, stdout: '{broken' };
    if (args.includes('mode')) return { ...base, stdout: JSON.stringify({ tool: 'boxbox', command: 'mode', scope: 'project', mode: faults.mode }) };
    const file = args[args.indexOf('--file') + 1];
    if (args.includes('guide')) return { ...base, stdout: JSON.stringify({ tool: 'boxbox', command: 'guide', file, columnSets: [], ok: false }) };
    const summary = { groups: 1, misaligned: (hosted ? faults.postRefuse : faults.preBoxbox) ? 1 : 0, refused: hosted && faults.postRefuse ? 1 : 0 };
    return { ...base, stdout: JSON.stringify({ tool: 'boxbox', syntax: { status: hosted && faults.postSyntax ? 'invalid' : 'valid' }, results: [{ file, summary }] }) };
  }
  async function runHost(invocation: Record<string, unknown>) {
    calls += 1;
    assert.equal(typeof invocation.stdin, 'string');
    prompt = String(invocation.stdin);
    hosted = true;
    await change();
    return { ok: true, code: 0, outcome: 'passed', stdout: 'fixture', stderr: '', outputTruncated: false, threadId: 'fixture', events: [], inputDelivered: true };
  }
  return { faults, runCommand, runHost, commands, calls: () => calls, prompt: () => prompt };
}

test('project mode off는 guide와 source check를 호출하지 않고 disabled로 기록한다', async () => {
  const repo = await fixture();
  const tools = fakeTools();
  tools.faults.mode = 'off';
  tools.faults.postRefuse = true;
  const result = await runTypedWorkflow(options(repo), tools);
  const harness = record(result.harness);
  assert.equal(harness.ok, true);
  assert.equal(tools.calls(), 1);
  assert.equal(tools.commands.filter(args => args.includes('mode')).length, 2);
  assert.equal(tools.commands.some(args => args.includes('guide') || args.includes('check') || args.includes('--source')), false);
  for (const phase of ['pre', 'post']) {
    const observation = record(harness[phase]);
    assert.equal(observation.boxboxStatus, 'disabled');
    assert.equal(observation.boxboxMode, 'off');
    assert.deepEqual(observation.boxbox, []);
  }
  const guidance = JSON.parse(tools.prompt().split('작성 하네스 관찰 데이터\n')[1]);
  assert.deepEqual(record(guidance).boxbox, { status: 'disabled', mode: 'off', observations: [], guides: [] });
  assert(Array.isArray(result.tools));
  assert(result.tools.some(item => isRecord(item) && item.status === 'available'));
  for (const item of result.tools) {
    assert(isRecord(item));
    assert.equal(item.provided, item.status === 'available');
    assert.equal(item.hostAcceptance, 'unconfirmed');
  }
});

test('mode off여도 사후 타입·소스 정책·미선언 변경은 실패한다', async () => {
  for (const fault of ['postType', 'source', 'undeclared'] as const) {
    const repo = await fixture();
    const tools = fakeTools(async () => {
      if (fault === 'source') await put(repo, 'src/item.ts', '// @ts-ignore\nexport const value = 2;\n');
      if (fault === 'undeclared') await put(repo, 'src/other.ts', 'export const other = 2;\n');
    });
    tools.faults.mode = 'off';
    tools.faults.postType = fault === 'postType';
    const result = await runTypedWorkflow(options(repo), tools);
    const harness = record(result.harness);
    assert.equal(record(result.host).ok, true);
    assert.equal(harness.ok, false);
    assert.equal(record(harness.post).boxboxStatus, 'disabled');
    const expected = fault === 'postType' ? /타입 검사/ : fault === 'source' ? /타입 검사 우회 주석 금지/ : /사전 선언하지 않은 TypeScript 변경/;
    assert.match(JSON.stringify(harness.errors), expected);
  }
});

test.each(['auto', 'check'])('project mode를 %s로 복원하면 정렬 결과를 기록하고 계속한다', async (mode) => {
  const repo = await fixture();
  const tools = fakeTools();
  tools.faults.mode = 'off';
  tools.faults.postRefuse = true;
  const disabled = await runTypedWorkflow(options(repo), tools);
  assert.equal(record(disabled.harness).ok, true);
  tools.faults.mode = mode;
  const restored = await runTypedWorkflow(options(repo), tools);
  const harness = record(restored.harness);
  assert.equal(harness.ok, true);
  assert.equal(record(harness.post).boxboxStatus, 'checked');
  assert.equal(record(harness.post).boxboxMode, mode);
  assert.match(JSON.stringify(record(harness.post).boxbox), /"misaligned":1,"refused":1/);
  assert.ok(tools.commands.some(args => args.includes('guide')));
  assert.ok(tools.commands.some(args => args.includes('check') && args.includes('--source')));
});

test('잘못된 mode 응답과 조회 실패는 호스트 전에 거부한다', async () => {
  const valid = { tool: 'boxbox', command: 'mode', scope: 'project', mode: 'off' };
  const base = { code: 0, stdout: JSON.stringify(valid), stderr: '', outputTruncated: false };
  const responses: CommandResult[] = [
    { ...base, code: 1 },
    { ...base, outputTruncated: true },
    { ...base, stdout: '{broken' },
    ...[null, {}, { ...valid, tool: 'other' }, { ...valid, command: 'check' }, { ...valid, scope: 'global' },
      { ...valid, mode: 'unknown' }, { ...valid, mode: null }, { ...valid, error: 'failed' }, { ...valid, ok: false }]
      .map(value => ({ ...base, stdout: JSON.stringify(value) })),
  ];
  const repo = await fixture();
  for (const response of responses) {
    const tools = fakeTools();
    await assert.rejects(runTypedWorkflow(options(repo), {
      runHost: tools.runHost,
      runCommand: (command, args, cwd) => args.includes('mode') ? Promise.resolve(response) : tools.runCommand(command, args, cwd),
    }));
    assert.equal(tools.calls(), 0);
    assert.equal(tools.commands.some(args => args.includes('guide') || args.includes('check')), false);
  }
});

test.each(['auto', 'check', 'align', 'refactor'])('%s mode는 자동 정렬 없이 기존 guide와 source check를 수행한다', async (mode) => {
  const tools = fakeTools();
  tools.faults.mode = mode;
  const result = await runTypedWorkflow(options(await fixture()), tools);
  const harness = record(result.harness);
  assert.equal(harness.ok, true);
  assert.equal(record(harness.pre).boxboxMode, mode);
  assert.equal(record(harness.post).boxboxStatus, 'checked');
  assert.equal(tools.commands.filter(args => args.includes('guide')).length, 1);
  assert.equal(tools.commands.filter(args => args.includes('check') && args.includes('--source')).length, 2);
  assert.equal(tools.commands.some(args => args.includes('align') || args.includes('refactor')), false);
});

test('mode off도 로컬 도구 설정 오류를 성공으로 바꾸지 않는다', async () => {
  const repo = await fixture();
  const tools = fakeTools();
  tools.faults.mode = 'off';
  await rm(path.join(repo, '.www/fixture/boxbox.mjs'));
  await assert.rejects(runTypedWorkflow(options(repo), tools), /ENOENT/);
  assert.equal(tools.calls(), 0);
  assert.equal(tools.commands.length, 0);
});

test('JavaScript 쓰기 계획은 확장자별로 호스트 실행 전에 거부한다', async () => {
  const repo  = await fixture() ;
  const tools = fakeTools()     ;
  for (const file of ['src/item.mjs', 'src/item.jsx']) {
    await assert.rejects(runTypedWorkflow(options(repo, { writes: [file] }), tools), /JavaScript 작성 금지/);
  }
  assert.equal(tools.calls(), 0);
});

test('로컬 설정 누락과 잘못된 BoxBox JSON은 호스트 전에 실패한다', async () => {
  const repo  = await fixture() ;
  const tools = fakeTools()     ;
  tools.faults.invalidJSON = true;
  await assert.rejects(runTypedWorkflow(options(repo), tools), SyntaxError);
  await rm(path.join(repo, '.www/development.local.json'));
  await assert.rejects(runTypedWorkflow(options(repo), tools), /ENOENT/);
  assert.equal(tools.calls(), 0);
});

test('사전 소스·타입·BoxBox 오류를 호스트에 전달하고 수정 후 통과한다', async () => {
  const repo = await fixture();
  await put(repo, 'src/item.ts', '// @ts-ignore\nexport const value = 1;\n');
  const tools = fakeTools(() => put(repo, 'src/item.ts', 'export const value = 2;\n'));
  tools.faults.preType = true;
  tools.faults.preBoxbox = true;
  const result = await runTypedWorkflow(options(repo), tools);
  assert.equal(tools.calls(), 1);
  assert.match(tools.prompt(), /작성 하네스 관찰 데이터/);
  assert.match(tools.prompt(), /TS2322/);
  assert.match(tools.prompt(), /타입 검사 우회 주석 금지/);
  assert.match(tools.prompt(), /"misaligned":1/);
  assert.equal(record(result.harness).ok, true);
  assert.equal(record(result.harness).executor, 'injected');
});

test('사후 타입·구문 오류와 정렬 강제 모드의 REFUSE는 호스트 성공과 별개로 실패한다', async () => {
  for (const [mode, fault] of [['check', 'postType'], ['check', 'postSyntax'], ['align', 'postRefuse'], ['refactor', 'postRefuse']] as const) {
    const repo  = await fixture() ;
    const tools = fakeTools()     ;
    tools.faults.mode = mode;
    tools.faults[fault] = true;
    const result = await runTypedWorkflow(options(repo), tools);
    assert.equal(record(result.host).ok, true);
    assert.equal(record(result.harness).ok, false);
    assert.match(JSON.stringify(record(result.harness).errors), fault === 'postType' ? /타입 검사/ : /BoxBox/);
  }
});

test('호스트가 선언하지 않은 TypeScript 파일을 쓰면 사후 실패한다', async () => {
  const repo   = await fixture()                                                         ;
  const tools  = fakeTools(() => put(repo, 'src/other.ts', 'export const other = 2;\n')) ;
  const result = await runTypedWorkflow(options(repo), tools)                            ;
  assert.equal(record(result.harness).ok, false);
  assert.match(JSON.stringify(record(result.harness).errors), /사전 선언하지 않은 TypeScript 변경: src\/other.ts/);
});

test('legacy JavaScript 삭제와 TypeScript 이관을 허용하며 미삭제는 실패한다', async () => {
  for (const remove of [true, false]) {
    const repo = await fixture(true);
    const tools = fakeTools(async () => {
      await put(repo, 'src/item.ts', 'export const old = 1;\n');
      if (remove) {
        await rm(path.join(repo, 'old.mjs'));
        const policy = JSON.parse(await readFile(path.join(repo, 'source-policy.json'), 'utf8'));
        policy.legacyJavaScript = [];
        await put(repo, 'source-policy.json', JSON.stringify(policy));
      }
    });
    const request = options(repo, { deletePaths: ['old.mjs'], writes: ['src/item.ts', 'source-policy.json'] });
    request.approval = { ...record(request.approval), writePaths: ['src/item.ts', 'old.mjs', 'source-policy.json'] };
    const result = await runTypedWorkflow(request, tools);
    assert.equal(tools.calls(), 1);
    assert.equal(record(result.harness).ok, remove);
    if (!remove) assert.match(JSON.stringify(record(result.harness).errors), /삭제 계획의 파일이 남아 있습니다: old.mjs/);
  }
});

test('실제 Node CLI는 JavaScript 쓰기를 exit 1로 거부한다', async () => {
  const repo = await fixture();
  assert.throws(() => execFileSync('node', [path.join(sourceRoot, 'scripts/workflow.ts'), JSON.stringify(options(repo, { writes: ['src/new.mjs'] }))], { encoding: 'utf8', stdio: 'pipe' }), error => {
    const failure = record(error);
    assert.equal(failure.status, 1);
    assert.match(String(failure.stderr), /JavaScript 작성 금지/);
    return true;
  });
});

test('preview와 정보 답변은 설정 없이 호스트를 실행하지 않는다', async () => {
  const repo = await fixture();
  await rm(path.join(repo, '.www/development.local.json'));
  const tools   = fakeTools()                                                                      ;
  const preview = await runTypedWorkflow(options(repo, { preview: true }), tools)                  ;
  const answer  = await runTypedWorkflow(options(repo, { decision: { intent: 'answer' } }), tools) ;
  assert.equal(preview.executed, false);
  assert.equal(preview.preview, true);
  assert.equal(answer.executed, false);
  assert.equal(record(answer.route).intent, 'answer');
  assert.equal(tools.calls(), 0);
});

test('사후 검사 도중 코드가 다시 바뀌면 이전 타입 통과를 현재 결과로 쓰지 않는다', async () => {
  const repo  = await fixture()                           ;
  let hosted  = false                                     ;
  const tools = fakeTools(async () => { hosted = true; }) ;
  const result = await runTypedWorkflow(options(repo), {
    runHost: tools.runHost,
    runCommand: async (command, args, cwd) => {
      const result = await tools.runCommand(command, args, cwd);
      if (hosted && args.includes('check')) await put(repo, 'src/item.ts', 'export const value: number = "late change";\n');
      return result;
    },
  });
  assert.equal(record(result.harness).ok, false);
  assert.match(JSON.stringify(record(result.harness).errors), /사후 검사 중/);
  assert.match(JSON.stringify(record(result.harness).errors), /사후 BoxBox 검사 중 파일 변경: src\/item\.ts/);
  assert.equal(record(result.harness).sourceStable, false);
  assert.deepEqual(record(record(result.harness).post).boxbox, []);
});

test('명시 스킬이나 요청 접두사가 선택한 build도 변경 계획을 요구한다', async () => {
  const repo = await fixture();
  for (const selection of [{ explicitSkill: 'www-build' }, { request: '/skill:www-build 수정' }]) {
    const request = options(repo, { ...selection, writes: [] });
    request.decision = { ...record(request.decision), intent: 'design' };
    request.approval = { ...record(request.approval), implementation: false };
    await assert.rejects(runTypedWorkflow(request, fakeTools()), /변경 계획/);
  }
  await assert.rejects(runTypedWorkflow(options(repo, { role: 'legacy', decision: {}, explicitSkill: 'www-build', writes: [] }), fakeTools()), /변경 계획/);
});

test('같은 작업 재개는 build 다음 단계여도 새 작성 계획이나 BoxBox 설정을 요구하지 않는다', async () => {
  const repo    = await fixture()                              ;
  const tools   = fakeTools()                                  ;
  const started = await runTypedWorkflow(options(repo), tools) ;
  await rm(path.join(repo, '.www/development.local.json'));
  const resumed = await runTypedWorkflow(options(repo, { writes: [], resume: true, decision: { intent: 'build', workId: started.workId } }), tools);
  assert.equal(resumed.resumed, true);
  assert.equal(tools.calls(), 1);
});

test('JavaScript를 만든 뒤 정책 해시를 고쳐도 사후 통과하지 못한다', async () => {
  for (const target of ['old.mjs', 'src/new.mjs']) {
    const repo = await fixture(true);
    const tools = fakeTools(async () => {
      const body = 'export const changed = 2;\n';
      await put(repo, target, body);
      const policy = JSON.parse(await readFile(path.join(repo, 'source-policy.json'), 'utf8'));
      policy.legacyJavaScript = policy.legacyJavaScript.filter((entry: { path: string }) => entry.path !== target);
      policy.legacyJavaScript.push({ path: target, sha256: createHash('sha256').update(body).digest('hex') });
      await put(repo, 'source-policy.json', JSON.stringify(policy));
    });
    const result = await runTypedWorkflow(options(repo), tools);
    assert.equal(tools.calls(), 1);
    assert.equal(record(result.harness).ok, false);
  }
});

test('선언된 정책 파일 변경도 legacy 허용 항목을 추가할 수 없다', async () => {
  const repo = await fixture(true);
  const tools = fakeTools(async () => {
    const policy = JSON.parse(await readFile(path.join(repo, 'source-policy.json'), 'utf8'));
    policy.legacyJavaScript.push({ path: 'future.mjs', sha256: 'a'.repeat(64) });
    await put(repo, 'source-policy.json', JSON.stringify(policy));
  });
  const request = options(repo, { writes: ['src/item.ts', 'source-policy.json'] });
  request.approval = { ...record(request.approval), writePaths: ['src/item.ts', 'source-policy.json'] };
  const result = await runTypedWorkflow(request, tools);
  assert.equal(tools.calls(), 1, JSON.stringify(result));
  assert.equal(record(result.harness).ok, false);
  assert.match(JSON.stringify(record(result.harness).errors), /동결 정책/);
});

test('선언하지 않은 타입 검사 설정 변경도 사후에 거부한다', async () => {
  const repo = await fixture();
  const tools = fakeTools(async () => {
    const config = JSON.parse(await readFile(path.join(repo, 'tsconfig.json'), 'utf8'));
    config.compilerOptions.target = 'ES2022';
    await put(repo, 'tsconfig.json', JSON.stringify(config));
  });
  const result = await runTypedWorkflow(options(repo), tools);
  assert.equal(record(result.harness).ok, false);
});


test('표준 typed guidance append는 실제 Node stdio에 정본을 제공하고 의미 수용은 미확인으로 둔다', async () => {
  const repo=await fixture(),tools=fakeTools();tools.faults.mode='off';
  const windows = process.platform === 'win32';
  const directory = path.join(repo, '.www/fixture/bin');
  const executable = path.join(directory, windows ? 'codex.exe' : 'codex');
  const entry = windows ? path.join(directory, 'codex-fixture.cjs') : executable;
  await put(repo, path.relative(repo, entry), `#!/usr/bin/env node
const fs=require('node:fs');let input='';process.stdin.setEncoding('utf8');
process.stdin.on('data',chunk=>input+=chunk);
process.stdin.on('end',()=>{
 fs.writeFileSync('.www/typed-received.txt',input);
 for(const event of [{type:'thread.started',thread_id:'typed-guidance-fixture'},{type:'fixture.runtime',node:process.version,bun:process.versions.bun??null},{type:'turn.completed'}])console.log(JSON.stringify(event));
});
`);
  if (windows) {
    const node = execFileSync('node', ['-p', 'process.execPath'], { encoding: 'utf8', timeout: 5_000 }).trim();
    const launcher = path.join(directory, 'codex-launcher.ts');
    await put(repo, path.relative(repo, launcher), `import { spawnSync } from 'node:child_process';
const child = spawnSync(${JSON.stringify(node)}, [${JSON.stringify(entry)}], { shell: false, stdio: 'inherit', timeout: 8_000 });
if (child.error) console.error(child.error.message);
process.exitCode = child.status ?? 1;
`);
    execFileSync(process.execPath, ['build', '--compile', '--compile-executable-path', process.execPath, launcher, '--outfile', executable], { cwd: repo, timeout: 90_000 });
  } else {
    await chmod(executable, 0o700);
  }
  const result=await runTypedWorkflow(options(repo,{env:{PATH:directory+path.delimiter+(process.env.PATH??'')}}),{runCommand:tools.runCommand});
  const harness=record(result.harness),host=record(result.host);
  assert.equal(harness.ok,true);assert.equal(harness.executor,'process');assert.equal(harness.toolExecutor,'injected');
  assert.equal(result.executor,'process');assert.equal(host.inputDelivered,true);assert.equal(host.outcome,'passed');
  if (windows) {
    const command = record(host.actualInvocation).command;
    assert(typeof command === 'string');
    assert.equal(await realpath(command), await realpath(executable));
  }
  assert.equal(record(record(result.modelExecution).observed).model,null);
  const input=await readFile(path.join(repo,'.www/typed-received.txt'),'utf8');
  assert(input.includes('\n\n작성 하네스 관찰 데이터\n'));
  const sourceFiles=['AGENTS.md','agents/www/AGENT.md','docs/skills/WORKFLOW.md','skills/www/www-build/SKILL.md','agents/www/review-policy.json'];
  assert(Array.isArray(result.tools));assert.equal(result.tools.filter(item=>isRecord(item)&&item.status==='available').length,5);
  for(const file of sourceFiles) {
    const original = await readFile(path.join(repo,file),'utf8');
    const marker = '--- '+file+' ---\n';
    assert.equal(input.split(marker).length, 2);
    if (file !== 'docs/skills/WORKFLOW.md') {
      assert(input.includes(marker+original));
      continue;
    }
    const body = input.split(marker)[1].split('\n\n--- skills/www/')[0];
    const item = record(result.tools.find(entry => isRecord(entry) && entry.path === file));
    assert(body.includes('## 수용 기준과 완료 조건'));
    assert(!body.includes('## 독립 검토의 책임'));
    assert(Buffer.byteLength(body) < Buffer.byteLength(original));
    assert.equal(item.digest, createHash('sha256').update(original).digest('hex'));
    assert.equal(item.excerptDigest, createHash('sha256').update(body).digest('hex'));
    assert.equal(item.excerptBytes, Buffer.byteLength(body));
  }
  for(const item of result.tools){assert(isRecord(item));assert.equal(item.provided,item.status==='available');assert.equal(item.hostAcceptance,'unconfirmed');}
  const relative=result.receiptPath;assert(typeof relative==='string');
  const receipt:unknown=JSON.parse(await readFile(path.join(repo,relative),'utf8'));assert(isRecord(receipt));
  assert.deepEqual(receipt.tools,result.tools);assert.equal(record(receipt.host).inputDelivered,true);
  const output=host.stdout;assert(typeof output==='string');
  const runtime=output.split('\n').filter(Boolean).map((line):unknown=>JSON.parse(line)).find(item=>isRecord(item)&&item.type==='fixture.runtime');
  assert(isRecord(runtime));assert.equal(runtime.bun,null);assert(typeof runtime.node==='string');
  console.log(JSON.stringify({typedGuidanceFixture:{runtime:runtime.node,executor:result.executor,inputDelivered:host.inputDelivered,provided:5,hostAcceptance:'unconfirmed',modelObserved:null,scope:'실제 Node fake-Codex stdio, compiler/BoxBox는 명시 test double; 모델호출 아님'}}));
}, 110_000);

test('활성 Codex 설치본만 검증하고 기존 핀·승인 및 동시 편집을 보존한다', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'www-boxbox-sync-'));
  fixtures.push(home);
  const repo = path.join(home, 'repo');
  const installs = path.join(home, 'installs');
  const version = '0.3.10';
  const source = path.join(installs, version);
  const cache = path.join(home, 'plugins/cache/boxbox-plugins/boxbox', version);
  const cli = path.join(source, 'runtime/node_modules/boxbox/dist/cli.js');
  const node = await realpath(process.execPath);
  const config = path.join(repo, '.www/development.local.json');
  const registry = { preserved: '기존 승인' };
  const settings = (v: string) => JSON.stringify({
    boxboxNode: node, boxboxLauncher: path.join(installs, v, 'plugin/scripts/boxbox.mjs'),
    architectureCanonical: { version: v, registry }, custom: true,
  });
  const before = settings('0.3.9');
  await put(repo, '.www/development.local.json', before);
  const registration = `[plugins."boxbox@boxbox-plugins"]\nenabled = true\n[marketplaces.boxbox-plugins]\nsource_type = "local"\nsource = ${JSON.stringify(source)}\n`;
  await put(home, 'config.toml', registration.replace('true', 'false'));
  const unexpected = () => assert.fail('검증 대상이 아닌 설치본');
  assert.equal(syncBoxbox(repo, home, installs, unexpected), undefined);
  await put(home, 'config.toml', registration);
  const engineCliSha256 = createHash('sha256').update('engine').digest('hex');
  await put(source, 'bundle.json', JSON.stringify({ version, npmName: 'boxbox-plugin', host: 'codex', engineCliSha256 }));
  await put(cache, '.codex-plugin/plugin.json', JSON.stringify({ name: 'boxbox', version }));
  for (const dir of [cache, path.join(source, 'plugin')]) {
    await put(dir, 'runtime.json', JSON.stringify({ node, cli }));
    await put(dir, 'scripts/boxbox.mjs', 'launcher');
  }
  await put(source, 'runtime/node_modules/boxbox/package.json', JSON.stringify({version}));
  await put(source, 'runtime/node_modules/boxbox/dist/cli.js', 'damaged');
  assert.throws(() => syncBoxbox(repo, home, installs, unexpected), /불일치/);
  assert.equal(await readFile(config, 'utf8'), before);
  await writeFile(cli, 'engine');
  assert.throws(() => syncBoxbox(repo, home, installs, () => { throw Error('출력 불일치'); }), /출력 불일치/);
  assert.equal(await readFile(config, 'utf8'), before);
  const launcher = path.join(source, 'plugin/scripts/boxbox.mjs');
  assert.throws(() => syncBoxbox(repo, home, installs, () => writeFileSync(launcher, 'changed')), /검사 중/);
  assert.equal(await readFile(config, 'utf8'), before);
  await writeFile(launcher, 'launcher');
  assert.throws(() => syncBoxbox(repo, home, installs, () => writeFileSync(config, '다른 편집')), /검사 중/);
  assert.equal(await readFile(config, 'utf8'), '다른 편집');
  await writeFile(config, before);
  assert.equal(syncBoxbox(repo, home, installs, (_, candidate) => {
    assert.equal(candidate.boxboxLauncher, path.join(source, 'plugin/scripts/boxbox.mjs'));
  }), version);
  const updated = JSON.parse(await readFile(config, 'utf8'));
  assert.deepEqual(updated.architectureCanonical, { version, registry, cli, cliSha256: engineCliSha256, runtime: path.join(source, 'plugin/runtime.json') });
  assert.equal(updated.custom, true);
  assert.equal(syncBoxbox(repo, home, installs, unexpected), undefined);
  await writeFile(config, settings('0.4.0'));
  assert.equal(syncBoxbox(repo, home, installs, unexpected), undefined);
  assert.equal(await readFile(config, 'utf8'), settings('0.4.0'));
});
test('두 파일의 읽기 검사는 겹쳐도 guide와 check 결과는 입력 순서를 유지한다', async () => {
  const repo = await fixture();
  await put(repo, 'src/other.ts', 'export const other = 2;\n');
  const tools = fakeTools();
  const writes = ['src/item.ts', 'src/other.ts'];
  let active = 0;
  let peak = 0;
  const result = await runTypedWorkflow(options(repo, { writes }), {
    ...tools,
    async runCommand(...args) {
      if (!args[1].includes('guide')) return tools.runCommand(...args);
      peak = Math.max(peak, ++active);
      if (args[1].includes('src/item.ts')) await new Promise(resolve => setTimeout(resolve, 30));
      active--;
      return tools.runCommand(...args);
    },
  });
  assert.equal(peak, 2);
  const harness = record(result.harness);
  assert.equal(harness.ok, true);
  for (const stage of [record(harness.pre), record(harness.post)]) {
    assert.ok(Array.isArray(stage.boxbox));
    assert.deepEqual(stage.boxbox.map(item => record(item).file), writes);
  }
});
