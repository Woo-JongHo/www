import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { replayChanges } from "../scripts/replay-changes.ts";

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

test("한 번만 있어야 할 입력 한도가 중복되면 재현 성공으로 기록하지 않는다", () => {
  const root = mkdtempSync(join(tmpdir(), "www-replay-"));
  try {
    for (const file of ["src/contracts/model/chat.ts", "src/chat/composer/input.ts", "src/session/main/turn-control.ts", "src/verification/requests.ts", "src/projects/main/project-catalog.ts"]) {
      const target = join(root, file);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, readFileSync(file, "utf8") + "\n// 중복된 한도 100_000\n");
    }
    expect(() => replayChanges(root)).toThrow("변경 위치 불일치");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
