// 신뢰하는 로컬 작업 사본에서만 실행한다. 원본을 쓰지 않고 변경 전과 변경 후의 함수·판정식을 각각 실행한다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";
import ts from "typescript";

type Patch = [path: string, from: string, to: string, count?: number];
type Read = (path: string) => string;
interface Trial {
  task: string;
  change: string;
  patches: Patch[];
  verify(read: Read, changed: boolean): void;
}

const chat     = "src/contracts/model/chat.ts"                    ;
const input    = "src/chat/composer/input.ts"                     ;
const control  = "src/session/main/turn-control.ts"               ;
const metadata = "src/session/main/workspace-metadata.ts"         ;
const tabs     = "src/projects/session-tabs.tsx"                  ;
const projects = "src/projects/main/project-catalog.ts"           ;
const status   = "src/chat/model/chat-status.ts"                  ;
const requests = "src/verification/requests.ts"                   ;
const panels   = "src/workspace/layout/session-shell.tsx"         ;
const activity = "src/activity/renderer/native-activity-view.tsx" ;

// 파일 전체의 최상위 부작용과 IPC 등록을 피하고 필요한 선언과 조건만 불러온다.
function declarations(text: string, names: string[]) {
  const file = ts.createSourceFile("trial.tsx", text, ts.ScriptTarget.Latest);
  return file.statements.flatMap(node => {
    const name = ts.isFunctionDeclaration(node) ? node.name : ts.isVariableStatement(node) ? node.declarationList.declarations[0]?.name : undefined;
    return name && names.includes(name.getText(file)) ? [node.getText(file).replace(/^export\s+/, "")] : [];
  }).join("\n");
}

function evaluate(source: string): unknown {
  const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 }, reportDiagnostics: true });
  assert.equal(compiled.diagnostics?.length, 0, "재현 구문 오류");
  return runInNewContext(compiled.outputText, {}, { timeout: 1000 });
}

function fragment(text: string, pattern: RegExp) {
  const match = text.match(pattern);
  assert(match?.[1], "판정식을 찾을 수 없습니다. 재현 시나리오를 검토하세요.");
  return match[1];
}

function trials(read: Read): Trial[] {
  const prompt = read(chat).includes("MAX_PROMPT_CHARS") ? chat : input;
  const sharedLabel = read(requests).includes("REQUEST_LABEL_LIMIT");
  const sharedError = read(projects).includes("PROJECT_NOT_FOUND");
  return [
    {
      task: "추가 지시와 승인·중단", change: "새 요청과 추가 지시의 본문 한도를 9만 자로 낮춘다",
      patches: prompt === chat ? [[chat, "100_000", "90_000"]] :
        [[input, "100_000", "90_000"], [control, "100_000", "90_000", 2]],
      verify(source, changed) {
        const limit = declarations(source(prompt), ["MAX_PROMPT_CHARS"]);
        assert.equal(evaluate(limit + "\nMAX_PROMPT_CHARS"), changed ? 90000 : 100000);
        for (const message of ["Invalid prompt", "Invalid steer input"]) {
          const guard = source(control).split("\n").find(line => line.includes('"' + message + '"'));
          assert(guard);
          const condition = fragment(guard, /if\s*\((.*)\)\s*throw/);
          for (const size of [90000, 90001, 100001]) {
            assert.equal(evaluate(limit + '\nconst id="x",chatImage=[],text="x".repeat(' + size + ');\n' + condition),
              size > (changed ? 90000 : 100000));
          }
        }
      },
    },
    {
      task: "대화 전환과 Git 조회", change: "Git 조회 제한 시간을 4.5초로 늘린다",
      patches: [[metadata, "timeout: 3000", "timeout: 4500"]],
      verify(source, changed) {
        const git = declarations(source(metadata), ["git"]);
        const timeout = evaluate(git + '\nlet ms; function execFile(bin,args,options,done){ms=options.timeout;done(null,"");} git("/repo",["status"]); ms');
        assert.equal(timeout, changed ? 4500 : 3000);
      },
    },
    {
      task: "세션 탭 관리", change: "끝에서 다음 탭으로 이동할 때 첫 탭으로 순환하지 않는다",
      patches: [[tabs, "(index + 1) % count", "Math.min(index + 1, count - 1)"]],
      verify(source, changed) {
        const move = declarations(source(tabs), ["sessionTabDestination"]);
        assert.equal(evaluate(move + '\nsessionTabDestination("ArrowRight",2,3)'), changed ? 2 : 0);
        assert.equal(evaluate(move + '\nsessionTabDestination("ArrowDown",0,3,"vertical")'), 1);
      },
    },
    {
      task: "프로젝트 등록", change: "등록 누락 시 프로젝트 재등록을 안내한다",
      patches: [[projects, "등록된 프로젝트가 없습니다.", "프로젝트를 다시 등록하세요.", sharedError ? 1 : 2]],
      verify(source, changed) {
        const body = source(projects);
        const policy = declarations(body, ["PROJECT_NOT_FOUND"]);
        for (const name of ["row", "project"]) {
          const guard = body.split("\n").find(line => line.includes("if (!" + name + ") throw"));
          assert(guard);
          const answer = evaluate(policy + "\nconst " + name + " = null; try {" + guard + "} catch (error) { error.message }");
          assert.equal(answer, changed ? "프로젝트를 다시 등록하세요." : "등록된 프로젝트가 없습니다.");
        }
      },
    },
    {
      task: "채팅 상단 상태", change: "승인 대기 표시를 승인 필요로 바꾸고 추가 지시는 계속 차단한다",
      patches: [[status, "승인 대기", "승인 필요"]],
      verify(source, changed) {
        const fn = declarations(source(status), ["chatStatus"]);
        const result = evaluate(fn + '\nconst value=chatStatus({approvals:1,working:true}); value.label+":"+value.steer');
        assert.equal(result, changed ? "승인 필요:false" : "승인 대기:false");
      },
    },
    {
      task: "TEST 열기와 복귀", change: "TEST 화면의 요청 제목을 말줄임표 포함 60자로 제한한다",
      patches: sharedLabel ? [[requests, "80", "60"]] : [[requests, "80", "60"], [requests, "79", "59"]],
      verify(source, changed) {
        const fn = declarations(source(requests), ["REQUEST_LABEL_LIMIT", "testRequestsFor", "isTestRun"]);
        const result = evaluate(fn + '\nconst turnId="t";testRequestsFor([{kind:"user",turnId,text:"가".repeat(90)},{kind:"command",turnId,threadId:"s",command:"bun test"}],"s",turnId,false)[0].label');
        assert.equal(result, "최근 요청 · " + "가".repeat(changed ? 59 : 79) + "…");
      },
    },
    {
      task: "좌우 패널 전환", change: "창을 열 때 왼쪽 사이드바만 접고 넓은 채팅에서는 Agent를 표시한다",
      patches: [[panels, "setSidebarExpanded] = useState(true)", "setSidebarExpanded] = useState(false)"]],
      verify(source, changed) {
        const fn = declarations(source(panels), ["useWindowPanels"]);
        const result = evaluate(fn + '\nconst window={matchMedia:()=>({matches:false})};function useState(v){return [typeof v==="function"?v():v,()=>{}]} function useEffect(){} const p=useWindowPanels();p.navigationOpen+":"+p.agentOpen(true)');
        assert.equal(result, changed ? "false:true" : "true:true");
      },
    },
    {
      task: "Hook 실패 기록", change: "실패 두 건부터 요약에 강조하고 상세 기록은 한 건부터 보존한다",
      patches: [[activity, "hookFailures > 0 ?", "hookFailures > 1 ?"]],
      verify(source, changed) {
        const text = source(activity);
        const count = fragment(text, /(const hookFailures\s*=.*;)/);
        const summary = fragment(text, /\{(hookFailures > \d+) \?/);
        const detail = fragment(text, /\{(hookFailures > \d+) &&/);
        for (const n of [0, 1, 2]) {
          const value = evaluate("const hooks=Array(" + n + ").fill({status:'failed'}); " + count + "\n(" + summary + ")+':'+(" + detail + ")");
          assert.equal(value, String(n > (changed ? 1 : 0)) + ":" + (n > 0));
        }
      },
    },
  ];
}

export function replayChanges(root: string) {
  const read: Read = path => readFileSync(join(root, path), "utf8");
  return trials(read).map(trial => {
    const modified = new Map<string, string>();
    const locations = new Map<string, Set<number>>();
    let edits = 0;
    trial.verify(read, false);
    for (const [path, from, to, count = 1] of trial.patches) {
      const text = modified.get(path) ?? read(path);
      const lines = locations.get(path) ?? new Set<number>();
      const matches = [...text.matchAll(new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"))];
      assert.equal(matches.length, count, trial.task + " 변경 위치 불일치 " + path);
      for (const hit of matches) lines.add(text.slice(0, hit.index).split("\n").length);
      edits += matches.length;
      locations.set(path, lines);
      modified.set(path, text.replaceAll(from, to));
    }
    trial.verify(path => modified.get(path) ?? read(path), true);
    const files = Array.from(locations, ([path, lines]) => ({ path, lines: [...lines], added: lines.size, deleted: lines.size }));
    return { task: trial.task, change: trial.change, edits, files };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(replayChanges(process.argv[2] ?? process.cwd()), null, 2));
}
