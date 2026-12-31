// 신뢰하는 로컬 작업 사본에서만 실행한다. 원본을 쓰지 않고 변경 전과 변경 후의 함수·판정식을 각각 실행한다.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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

const limits   = "src/contracts/model/chat-input.ts"              ;
const chat     = "src/contracts/model/chat.ts"                    ;
const input    = "src/chat/composer/input.ts"                     ;
const control  = "src/session/main/turn-control.ts"               ;
const metadata = "src/session/main/workspace-metadata.ts"         ;
const tabs     = "src/projects/session-tabs.tsx"                  ;
const projects = "src/projects/main/project-catalog.ts"           ;
const status   = "src/chat/model/chat-status.ts"                  ;
const requests = "src/verification/requests.ts"                   ;
const panels   = "src/workspace/layout/session-shell.tsx"         ;
const tab      = "src/workspace/use-workspace-tab.ts"             ;
const activity = "src/activity/renderer/native-activity-view.tsx" ;

// 파일 전체의 최상위 부작용과 IPC 등록을 피하고 필요한 선언과 조건만 불러온다.
function declarations(text: string, names: string[], scope?: string) {
  const file = ts.createSourceFile("trial.tsx", text, ts.ScriptTarget.Latest);
  const owner = scope && file.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === scope);
  const statements = scope ? owner && ts.isFunctionDeclaration(owner) && owner.body?.statements : file.statements;
  assert(statements, "판정 함수 범위를 찾을 수 없습니다. " + scope);
  return statements.flatMap(node => {
    const name = ts.isFunctionDeclaration(node) ? node.name : ts.isVariableStatement(node) ? node.declarationList.declarations[0]?.name : undefined;
    return name && names.includes(name.getText(file)) ? [node.getText(file).replace(/^export\s+/, "")] : [];
  }).join("\n");
}

function evaluate(source: string, context: Record<string, unknown> = {}): unknown {
  const compiled = ts.transpileModule(source, {
    fileName: "trial.tsx", compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React }, reportDiagnostics: true,
  });
  assert.equal(compiled.diagnostics?.length, 0, "재현 구문 오류");
  return runInNewContext(compiled.outputText, context, { timeout: 1000 });
}

function fragment(text: string, pattern: RegExp) {
  const match = text.match(pattern);
  assert(match?.[1], "판정식을 찾을 수 없습니다. 재현 시나리오를 검토하세요.");
  return match[1];
}

function agentVisibility(read: Read) {
  return fragment(read(tab), /const chatAgentOpen\s*=\s*(.*);/).trim();
}

function trials(read: Read, prompt: string): Trial[] {
  const sharedLabel = read(requests).includes("REQUEST_LABEL_LIMIT");
  const sharedError = read(projects).includes("PROJECT_NOT_FOUND");
  return [
    {
      task: "추가 지시와 승인·중단", change: "새 요청과 추가 지시의 본문 한도를 9만 자로 낮춘다",
      patches: prompt !== input ? [[prompt, "100_000", "90_000"]] :
        [[input, "100_000", "90_000"], [control, "100_000", "90_000", 2]],
      verify(source, changed) {
        const limit = declarations(source(prompt), ["MAX_PROMPT_CHARS"]);
        assert.equal(evaluate(limit + "\nMAX_PROMPT_CHARS"), changed ? 90000 : 100000);
        const prepare = declarations(source("src/chat/renderer/chat-send.ts"), ["prepareRequest"]);
        const policy = declarations(source(status), ["chatStatus", "steeringDecision"]);
        const accepted = evaluate([limit, policy, prepare, `
          function slashCommand() { return null; }
          const crypto = { randomUUID: () => "m" };
          [false, true].every(working => [90000, 90001, 100000, 100001].every(size => {
            const request = prepareRequest({
              state: {}, selection: () => ({}), threadId: "s",
              input: { working, turnId: "t", turn: "running", transport: "connected", approvals: 0 },
              composer: { read: () => ({text:"x".repeat(size),images:[]}), blocked: () => false }
            });
            if (size > MAX_PROMPT_CHARS) return request === null;
            return request?.kind === "message" && (working ? request.target?.turnId === "t" : !request.target);
          }))
        `].join("\n"));
        assert.equal(accepted, true, "전송 준비의 본문 한도 불일치");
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
        const git = declarations(source(metadata), ["git", "createWorkspaceMetadataReader"]);
        const calls = evaluate(git + `
          const queries = [];
          function execFile(bin, args, options, done) {
            queries.push([bin, args.join(" "), options.cwd, options.timeout].join(":"));
            done(null, "");
          }
          createWorkspaceMetadataReader()("/repo");
          queries.sort().join(",")
        `);
        const ms = changed ? 4500 : 3000;
        assert.equal(calls, `git:branch --show-current:/repo:${ms},git:status --porcelain:/repo:${ms}`, "프로젝트 Git 조회 경로 불일치");
      },
    },
    {
      task: "세션 탭 관리", change: "끝에서 다음 탭으로 이동할 때 첫 탭으로 순환하지 않는다",
      patches: [[tabs, "(index + 1) % count", "Math.min(index + 1, count - 1)"]],
      verify(source, changed) {
        const view = declarations(source(tabs), ["SessionTabs", "sessionTabDestination", "groupCatalogProjects", "sessionsInWorkspace", "closeReason"]);
        const selected = evaluate(view + `
          const tabs = ["a","b","c"].map(id => ({id, workspace: {workspaceKey: "same"}}));
          const choices = [];
          const keys = [];
          const React = { createElement(tag, props) { if (props?.role === "tab") keys.push(props.onKeyDown); } };
          function press(orientation, key, index) {
            keys.length = 0;
            SessionTabs({ tabs, activeId: "a", orientation, onSelect: id => choices.push(id) });
            keys[index]?.({ key, preventDefault() { choices.push("prevented"); } });
          }
          press("horizontal", "ArrowRight", 2);
          press("vertical", "ArrowDown", 0);
          choices.join(",")
        `);
        assert.equal(selected, changed ? "prevented,c,prevented,b" : "prevented,a,prevented,b", "키보드 탭 선택 불일치");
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
        const fn = declarations(source(status), ["steeringDecision", "chatStatus"]);
        const result = evaluate(fn + '\nconst value=chatStatus({approvals:1,working:true}); value.label+":"+value.steer');
        assert.equal(result, changed ? "승인 필요:false" : "승인 대기:false");
      },
    },
    {
      task: "TEST 열기와 복귀", change: "TEST 화면의 요청 제목을 말줄임표 포함 60자로 제한한다",
      patches: sharedLabel ? [[requests, "80", "60"]] : [[requests, "80", "60"], [requests, "79", "59"]],
      verify(source, changed) {
        const fn = declarations(source(requests), ["REQUEST_LABEL_LIMIT", "testRequestsFor", "isTestRun"]);
        const result = evaluate(fn + '\nconst turnId="t";testRequestsFor([{kind:"user",turnId,threadId:"s",text:"가".repeat(90)},{kind:"command",turnId,threadId:"s",command:"bun test"}],"s",turnId,false)[0].label');
        assert.equal(result, "최근 요청 · " + "가".repeat(changed ? 59 : 79) + "…");
      },
    },
    {
      task: "좌우 패널 전환", change: "창을 열 때 왼쪽 사이드바만 접고 넓은 채팅에서는 Agent를 표시한다",
      patches: [[panels, "setSidebarExpanded] = useState(true)", "setSidebarExpanded] = useState(false)"]],
      verify(source, changed) {
        const fn = declarations(source(panels), ["useWindowPanels"]);
        const result = evaluate(fn + `
          const window = { matchMedia: () => ({ matches: false }) };
          function useState(v) { return [typeof v === "function" ? v() : v, () => {}]; }
          function useEffect() {}
          const panels = useWindowPanels();
          const view = "chat";
          panels.navigationOpen + ":" + (${agentVisibility(source)})
        `);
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

// 단일 행 실험과 별도 집계한다. 각 시나리오가 바꾸는 화면 간 동작을 함께 검증한다.
function complexTrials(read: Read, imageContract: string): Trial[] {
  const composer = "src/chat/composer/composer.tsx"      ;
  const picker   = "src/chat/composer/composer-view.tsx" ;
  const native   = "src/codex/model/native-chat.ts"      ;

  // 구버전은 탭과 파일 선택기에 정책이 남아 있어 같은 요구에 추가 편집이 필요하다.
  const closePolicy = declarations(read(tab), ["tabCloseState"]) ? tab : tabs;
  const visibility: Patch = agentVisibility(read) === "panels.agentOpen(view)"
    ? [panels, 'view === "chat" && !compactChat', '(view === "chat" || view === "monitoring") && !compactChat']
    : [tab, 'panels.agentOpen(view === "chat")', 'panels.agentOpen(view === "chat" || view === "monitoring")'];
  const formats = read(imageContract).includes("CHAT_IMAGE_FORMATS");
  const sharedAccept = /accept\s*=\s*\{\s*input\.imageAccept\s*\}/.test(read(picker));
  const pickerPatches: Patch[] = sharedAccept ? [] :
    [[picker, "image/png,image/jpeg,image/webp", "image/png,image/jpeg,image/webp,image/gif"]];
  return [
    {
      task: "패널 자동 열림과 수동 선택",
      change: "폭 1180px 이하는 자동으로 접고 넓은 화면에서는 채팅과 모니터링 모두 Agent를 자동으로 연다",
      patches: [
        [panels, "(max-width: 1040px)", "(max-width: 1180px)"],
        visibility,
      ],
      verify(source, changed) {
        const hook = declarations(source(panels), ["useWindowPanels"]);
        // 첫 렌더와 수동 선택 후의 렌더에서 같은 상태 슬롯을 사용한다.
        const probe = `
          function inspect(width, view, manual) {
            ${hook}
            const listeners = new Set();
            const media = {
              addEventListener(type, fn) { if (type === "change") listeners.add(fn); },
              removeEventListener(type, fn) { if (type === "change") listeners.delete(fn); },
            };
            const window = { matchMedia(query) {
              media.matches = width <= Number(query.match(/(\\d+)px/)[1]);
              return media;
            } };
            const state = [];
            let cursor = 0;
            function useState(initial) {
              const key = cursor++;
              if (!(key in state)) state[key] = typeof initial === "function" ? initial() : initial;
              return [state[key], value => state[key] = value];
            }
            let cleanup;
            function useEffect(setup) { cleanup ??= setup(); }
            let panels = useWindowPanels();
            const initial = ${agentVisibility(source)};
            if (manual !== undefined) panels.setAgentOpen(manual);
            const compact = media.matches;
            for (const next of [!compact, compact]) {
              media.matches = next;
              if (listeners.size !== 1) return null;
              for (const update of listeners) update();
              cursor = 0;
              panels = useWindowPanels();
              if (view === "chat" && (${agentVisibility(source)}) !== (manual ?? !next)) return null;
            }
            cleanup();
            const restored = ${agentVisibility(source)};
            return listeners.size || (manual === undefined && initial !== restored) ? null : restored;
          }
        `;
        const threshold = changed ? 1180 : 1040;
        const checks = [1040, 1041, 1180, 1181].flatMap(width => [
          [width, "chat", null, width > threshold],
          [width, "monitoring", null, changed && width > threshold],
          [width, "start", null, false],
          [width, "chat", false, false],
          [width, "monitoring", true, true],
        ]);
        assert.equal(evaluate(probe + JSON.stringify(checks) +
          ".every(([width,view,manual,expected]) => inspect(width,view,manual ?? undefined) === expected)"), true, "패널 자동 열림과 수동 선택 판정 불일치");
      },
    },
    {
      task: "TEST 목록과 채팅 상태의 명령 인식",
      change: "pnpm test와 pnpm run test를 TEST 요청 목록과 채팅 검증 상태에서 함께 인식한다",
      patches: [
        [requests, "npm\\s+(?:run\\s+)?test", "p?npm\\s+(?:run\\s+)?test"],
        [status, 'if (executable === "bun") return action === "test";',
          'if (executable === "bun" || executable === "pnpm") return action === "test" || (executable === "pnpm" && action === "run" && words[2] === "test");'],
      ],
      verify(source, changed) {
        const classify = declarations(source(status)  , ["isVerificationCommand"]                             ) ;
        const group    = declarations(source(requests), ["REQUEST_LABEL_LIMIT", "testRequestsFor", "isTestRun"]) ;
        const summary = declarations(source("src/workspace/selection/conversation-stream.ts"), ["summarizeOverview"]);
        const cases = [
          ["pnpm test", changed], ["pnpm run test unit", changed], ["pnpm testable", false],
          ["pnpm run check", false], ["npm test", true], ["bun test", true],
        ];
        const probe = `
          ${summary}
          function executionResultCounts() { return {}; }
          function check([command, expected]) {
            const block = { kind: "command", command, threadId: "s", turnId: "t", status: "completed" };
            const { checks } = summarizeOverview([block, {...block, status: "failed"}]);
            const rows = testRequestsFor([block], "s", "t", false);
            return checks.total === 2 * Number(expected) && checks.passed === Number(expected) && checks.failed === Number(expected)
              && isVerificationCommand(command) === expected
              && rows.length === 1 && rows[0].commands.length === Number(expected)
              && testRequestsFor([block], "other", null, false).length === 0;
          }
        `;
        assert.equal(evaluate(classify + "\n" + group + probe + JSON.stringify(cases) + ".every(check)"), true, "TEST 목록과 채팅 상태 판정 불일치");
      },
    },
    {
      task: "승인 건수와 탭 닫기 차단",
      change: "승인 대기 건수를 채팅과 탭에 표시하고 실행 중에도 탭 닫기 사유에서 승인을 우선한다",
      patches: [
        [status, "'승인 대기'", "`승인 대기 ${input.approvals}건`"],
        [tabs, '"승인 요청을 처리한 뒤 닫을 수 있습니다."', '`승인 ${tab.approvalCount}건을 처리한 뒤 닫아 주세요.`'],
        [closePolicy, "if (working) return { allowed: false", "if (working && !approvals) return { allowed: false"],
        [closePolicy, '"승인 요청을 처리한 뒤 닫아 주세요."', '`승인 ${approvals}건을 처리한 뒤 닫아 주세요.`'],
      ],
      verify(source, changed) {
        const policy = [
          declarations(source(status), ["chatStatus", "steeringDecision"]),
          declarations(source(tabs), ["closeReason", "sessionsInWorkspace"]),
          declarations(source(closePolicy), ["tabCloseState"]),
          declarations(source("src/projects/use-sessions.ts"), ["onCloseState", "canClose", "localPermission", "close"], "useSessions"),
          `
            function useCallback(fn) { return fn; }
            let closeStates = new Map();
            function setCloseStates(update) { closeStates = update(closeStates); }
            const sessions = ["t", "u"].map(id => ({id, workspace:{workspaceKey:"same"}}));
            const sessionsRef = {current: sessions};
            let attempts = 0;
            const window = {www: {closeSession() { attempts++; throw Error("IPC 모의 종료"); }}};
            function setError() {}
            function permission(input) {
              onCloseState("t", ${closePolicy === tab ? "tabCloseState(input)" : "input"});
              return closeStates.get("t");
            }
          `,
        ].join("\n");
        for (const count of [1, 3]) {
          const message = `승인 ${count}건을 처리한 뒤 닫아 주세요.`;
          const result = evaluate(policy + `
            const input = { approvals: ${count}, working: true };
            const value = chatStatus(input);
            const tab = { approvalCount: input.approvals, busy: true };
            const saved = permission(input);
            [value.label, value.steer, closeReason(tab, false), saved.allowed, saved.reason, closeReason(tab, true)].join("|")
          `);
          assert.equal(result, [
            changed ? `승인 대기 ${count}건` : "승인 대기", false,
            changed ? message : "승인 요청을 처리한 뒤 닫을 수 있습니다.", false,
            changed ? message : "실행을 중단하고 결과를 확인한 뒤 닫아 주세요.", "마지막 탭은 닫을 수 없습니다.",
          ].join("|"), "탭 닫기 상태 전달 불일치");
        }
        assert.equal(evaluate(policy + `
          permission({working:true, approvals:0});
          close("t");
          const blocked = attempts === 0;
          permission({approvals:0, hasOtherDraft:()=>false});
          close("t");
          blocked && attempts === 1
        `), true, "탭 닫기 권한 적용 불일치");
      },
    },
    {
      task: "이미지 첨부 형식 확장",
      change: "선택기와 입력 계약에 GIF를 추가하고 Native에서 GIF87a·GIF89a 서명을 확인한다",
      patches: formats ? [
        [imageContract, "const CHAT_IMAGE_FORMATS = [",
          'const CHAT_IMAGE_FORMATS = [\n  { mime: "image/gif", label: "GIF", header: /^GIF8[79]a/ },'],
      ] : [
        [imageContract, '"image/webp"', '"image/webp", "image/gif"'],
        [imageContract, "PNG, JPEG, WebP 이미지만", "PNG, JPEG, WebP, GIF 이미지만"],
        ...pickerPatches,
        [native, "(png|jpeg|webp)", "(png|jpeg|webp|gif)"],
        [native, ': bytes.toString("ascii", 0, 4)', ': match[1] === "gif" ? /^GIF8[79]a$/.test(bytes.toString("latin1", 0, 6)) : bytes.toString("ascii", 0, 4)'],
      ],
      verify(source, changed) {
        const policy = declarations(source(imageContract), ["CHAT_IMAGE_FORMATS", "CHAT_IMAGE_TYPES", "MAX_CHAT_IMAGES", "MAX_CHAT_IMAGE_BYTES", "CHAT_IMAGE_REQUIREMENT"]);
        const validation = source(imageContract).includes("function validateChatImage(") ? imageContract : native;
        const check = declarations(source(validation), ["validateChatImage", "validateChatImages"])
          + "\n" + declarations(source(native), ["nativeUserInput"]);
        const accept = sharedAccept
          ? evaluate(policy + "\n" + fragment(source(composer), /^\s*imageAccept\s*:\s*(.*),\s*$/m))
          : fragment(source(picker), /accept\s*=\s*"([^"]+)"/);
        const guard  = fragment(source(composer), /if \((files\.some\(file => !CHAT_IMAGE_TYPES.*?\))\) \{/);
        assert.equal(evaluate(policy + '\nCHAT_IMAGE_TYPES.join(",")'), accept, "선택기 형식이 입력 계약과 다릅니다.");
        assert.equal(evaluate(policy + '\nCHAT_IMAGE_REQUIREMENT.includes("GIF")'), changed);
        const cases = [
          ["gif", "474946383761", changed], ["gif", "474946383961", changed],
          ["gif", "4749463839611234", changed], ["gif", "c74946383961", false],
          ["gif", "474946383861", false], ["gif", "89504e470d0a1a0a", false],
          ["png", "89504e470d0a1a0a", true], ["jpeg", "ffd8ff", true],
          ["webp", "524946460000000057454250", true], ["png", "474946383961", false],
        ];
        const probe = `
          function reject(type, size) {
            const files = [{ type, size }];
            return ${guard};
          }
          function verify([type, signature, expected]) {
            const data = "data:image/" + type + ";base64," + Buffer.from(signature, "hex").toString("base64");
            try {
              const parts = nativeUserInput("", [data]);
              return expected && parts.length === 1 && parts[0].type === "image" && parts[0].url === data;
            }
            catch (error) { return !expected && error.message.includes(CHAT_IMAGE_REQUIREMENT); }
          }
          function bounded() {
            const images = Array(MAX_CHAT_IMAGES).fill("data:image/png;base64,iVBORw0KGgo=");
            if (nativeUserInput("", images).length !== MAX_CHAT_IMAGES) return false;
            try { nativeUserInput("", [...images, images[0]]); return false; }
            catch { return true; }
          }
          bounded() && !reject("image/gif", MAX_CHAT_IMAGE_BYTES) === ${changed}
            && reject("image/gif", MAX_CHAT_IMAGE_BYTES + 1) && reject("image/gif", 0)
            && ${JSON.stringify(cases)}.every(verify)
        `;
        assert.equal(evaluate(policy + "\n" + check + probe, { Buffer, atob, btoa }), true, "선택기와 입력·Native 이미지 판정 불일치");
      },
    },
  ];
}

export type ReplaySuite = "representative" | "complex";

export function replayChanges(
  root: string,
  suite: ReplaySuite = "representative",
  recheck?: (modified: ReadonlyMap<string, string>) => string[],
) {
  const read: Read = path => readFileSync(join(root, path), "utf8");
  // 구버전도 당시의 단일 계약 또는 분산된 입력 검사에 같은 요구를 적용한다.
  const contract = existsSync(join(root, limits)) ? limits : chat;
  const selected = suite === "complex" ? complexTrials(read, contract) :
    trials(read, contract === limits || read(chat).includes("MAX_PROMPT_CHARS") ? contract : input);
  return selected.map(trial => {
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
    const files = Array.from(locations, ([path, lines]) => {
      const before = read(path).split("\n");
      const after = modified.get(path)!.split("\n");
      // 삽입은 원본의 소유 선언 행을 가리키되 기존 행을 삭제했다고 집계하지 않는다.
      if (after.length === before.length) return { path, lines: [...lines], added: lines.size, deleted: lines.size };
      const [anchor] = lines;
      assert(lines.size === 1 && after.length === before.length + 1, "지원하지 않는 복합 행 편집");
      after.splice(anchor, 1);
      assert.deepEqual(after, before, "삽입 외의 변경 발견");
      return { path, lines: [anchor], added: 1, deleted: 0 };
    });
    return { task: trial.task, change: trial.change, edits, files, ...(recheck && { rechecked: recheck(modified) }) };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(replayChanges(process.argv[2] ?? process.cwd()), null, 2));
}
