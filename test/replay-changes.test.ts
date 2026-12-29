import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { replayChanges, type ReplaySuite } from "../scripts/replay-changes.ts";
import { incrementalCheck, replayImpact } from "../scripts/replay-impact.ts";

test("대표 작업 여덟 개의 변경 전후 경계를 실행하고 제품 파일을 보존한다", () => {
  const start   = readFileSync ("src/session/main/turn-control.ts", "utf8" ) ;
  const results = replayChanges(process.cwd()                             ) ;
  expect(results.map(row => row.task)).toEqual([
    "추가 지시와 승인·중단", "대화 전환과 Git 조회", "세션 탭 관리", "프로젝트 등록",
    "채팅 상단 상태", "TEST 열기와 복귀", "좌우 패널 전환", "Hook 실패 기록",
  ]);
  for (const result of results) {
    expect(result.files.length).toBeGreaterThan(0);
    let touched = 0;
    for (const file of result.files) {
      const length = readFileSync(file.path, "utf8").split("\n").length;
      expect(file.lines.every(line => line > 0 && line <= length)).toBe(true      ) ;
      expect(new Set(file.lines).size                            ).toBe(file.added) ;
      expect(file.deleted                                        ).toBe(file.added) ;
      touched += file.added;
    }
    expect(result.edits).toBeGreaterThanOrEqual(touched);
  }
  expect(readFileSync("src/session/main/turn-control.ts", "utf8")).toBe(start);
});

test("복합 변경은 정책을 공유한 화면의 수정량과 역참조를 별도로 검증한다", () => {
  const scenarios = [
    ["src/workspace/layout/session-shell.tsx#useWindowPanels"],
    ["src/verification/requests.ts#isTestRun", "src/chat/model/chat-status.ts#isVerificationCommand"],
    ["src/chat/model/chat-status.ts#chatStatus", "src/projects/session-tabs.tsx#closeReason", "src/projects/session-tabs.tsx#tabCloseState"],
    ["src/contracts/model/chat-input.ts#CHAT_IMAGE_FORMATS"],
  ];
  const originals = new Map(scenarios.flat().map(id => {
    const path = id.split("#")[0];
    return [path, readFileSync(path, "utf8")];
  }));
  const results = replayImpact(process.cwd(), "complex");
  expect(results.map(row => row.seeds)).toEqual(scenarios);
  expect(results.map(row => [row.files, row.added, row.deleted])).toEqual([[1, 2, 2], [2, 2, 2], [2, 4, 4], [1, 1, 0]]);
  for (const row of results) {
    expect(row.readers.length).toBeGreaterThan(0);
    expect(row.affected).toEqual([...new Set([...row.seeds, ...row.readers].map(id => id.split("#")[0]))].sort());
  }
  for (const [path, original] of originals) expect(readFileSync(path, "utf8")).toBe(original);
}, 15000);

// 각 사본에서 정책 자체와 그 소비자를 따로 검증한다. 의도한 판정 오류만 성공으로 인정한다.
function rejectMutation(suite: ReplaySuite, path: string, from: string, to: string, failure: string) {
  test(failure + " 변형을 재현 단계에서 거부한다 · " + from + " → " + to, () => {
    const root = mkdtempSync(join(tmpdir(), "www-replay-"));
    try {
      for (const file of [
        "contracts/model/chat-input.ts", "chat/composer/input.ts", "session/main/turn-control.ts", "session/main/workspace-metadata.ts",
        "projects/main/project-catalog.ts", "projects/session-tabs.tsx", "projects/use-sessions.ts", "workspace/layout/session-shell.tsx",
        "workspace/use-workspace-tab.ts", "workspace/selection/conversation-stream.ts", "verification/requests.ts", "chat/model/chat-status.ts",
        "chat/renderer/chat-send.ts", "chat/composer/composer-view.tsx", "chat/composer/composer.tsx", "codex/model/native-chat.ts",
        "activity/renderer/native-activity-view.tsx",
      ]) {
        const target = join(root, "src", file);
        const source = readFileSync(join("src", file), "utf8");
        mkdirSync(dirname(target), { recursive: true });
        if (file === path) expect(source.split(from)).toHaveLength(2);
        writeFileSync(target, file === path ? source.replace(from, to) : source);
      }
      expect(() => replayChanges(root, suite)).toThrow(failure);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
}

rejectMutation("representative", "contracts/model/chat-input.ts", "100_000", "100_000 /* 100_000 */", "변경 위치 불일치");
rejectMutation("representative", "chat/renderer/chat-send.ts", "draft.text.length > MAX_PROMPT_CHARS",
  "draft.text.length > 100_000", "전송 준비의 본문 한도 불일치");
rejectMutation("representative", "session/main/workspace-metadata.ts", 'runGit(workspace, ["status", "--porcelain"])',
  'Promise.resolve("")', "프로젝트 Git 조회 경로 불일치");
rejectMutation("representative", "projects/session-tabs.tsx", "sessionTabDestination(event.key, index, visibleTabs.length, orientation)",
  "index", "키보드 탭 선택 불일치");
rejectMutation("complex", "workspace/layout/session-shell.tsx", "agentOverride ?? ", "", "패널 자동 열림과 수동 선택");
rejectMutation("complex", "workspace/layout/session-shell.tsx", 'media.addEventListener("change", update);',
  "void update;", "패널 자동 열림과 수동 선택 판정 불일치");
rejectMutation("complex", "workspace/selection/conversation-stream.ts", "!isVerificationCommand(block.command)",
  'block.command.startsWith("pnpm") || !isVerificationCommand(block.command)', "TEST 목록과 채팅 상태 판정 불일치");
rejectMutation("complex", "projects/use-sessions.ts", "const next = tabCloseState(input);",
  "const next = { allowed: true };", "탭 닫기 상태 전달 불일치");
rejectMutation("complex", "chat/composer/composer.tsx", "CHAT_IMAGE_TYPES.join",
  "CHAT_IMAGE_TYPES.slice(0, 3).join", "선택기 형식이 입력 계약과 다릅니다.");
rejectMutation("complex", "contracts/model/chat-input.ts", "!format.header.test(atob(data.slice(0, 16)))",
  "false", "선택기와 입력·Native 이미지 판정 불일치");
rejectMutation("complex", "contracts/model/chat-input.ts", "const valid = validateChatImage(image);",
  "const valid = String(image);", "선택기와 입력·Native 이미지 판정 불일치");

rejectMutation("representative", "chat/renderer/chat-send.ts", "draft.text.length > MAX_PROMPT_CHARS",
  "(!input.working && draft.text.length > MAX_PROMPT_CHARS)", "전송 준비의 본문 한도 불일치");
rejectMutation("representative", "session/main/workspace-metadata.ts", '"--porcelain"', '"--long"', "프로젝트 Git 조회 경로 불일치");
rejectMutation("representative", "projects/session-tabs.tsx", "onKeyDown", "onKeyUp", "키보드 탭 선택 불일치");
rejectMutation("complex", "workspace/layout/session-shell.tsx", "useState(media.matches)",
  "useState(false)", "패널 자동 열림과 수동 선택 판정 불일치");
rejectMutation("complex", "workspace/selection/conversation-stream.ts", 'if (block.status === "failed") checks.failed++;',
  'if (block.status === "failed") checks.passed++;', "TEST 목록과 채팅 상태 판정 불일치");
rejectMutation("complex", "projects/use-sessions.ts", "localPermission(id)", "undefined", "탭 닫기 권한 적용 불일치");
rejectMutation("complex", "contracts/model/chat-input.ts", "images.length > MAX_CHAT_IMAGES",
  "false", "선택기와 입력·Native 이미지 판정 불일치");

test("증분 재검사는 소비자를 추적하고 독립 파일과 이전 시나리오를 제외한다", () => {
  const root = mkdtempSync(join(tmpdir(), "www-incremental-"));
  try {
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { types: [], skipLibCheck: true } }));
    const source = "export const count = 1;";
    writeFileSync(join(root, "src/count.ts"), source);
    writeFileSync(join(root, "src/read.ts"), 'import { count } from "./count"; export const value = count;');
    writeFileSync(join(root, "src/other.ts"), "export const other = 0;");
    const run = incrementalCheck(root);
    expect(run(new Map([["src/count.ts", "export const count = 2;"]]))).toEqual(["src/count.ts", "src/read.ts"]);
    expect(() => run(new Map([["src/count.ts", "export const count: string = 2;"]]))).toThrow("TS2322");
    expect(run(new Map([["src/other.ts", "export const other = 3;"]]))).toEqual(["src/other.ts"]);
    expect(readFileSync(join(root, "src/count.ts"), "utf8")).toBe(source);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 20000);
