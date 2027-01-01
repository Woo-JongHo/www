import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { feedbackApprovalReport, feedbackPreset, findFeedbackReport, parseFeedbackOptions, runFeedback, type FeedbackEvent } from "../scripts/workflow/feedback-runner.ts";
import { classifyChatProbeFailure } from "../scripts/workflow/feedback-verifier.ts";
import { captureWorkReport } from "../scripts/workflow/reports.ts";

const temporary: string[] = [];
afterEach(async () => Promise.all(temporary.splice(0).map(file => rm(file, { recursive: true, force: true }))));

function input(repo: string) {
  return {
    requestId: "feedback-1", request: "버튼 간격이 불편해", repo, baseSha: "0".repeat(40), baseDirty: false, applyMode: "automatic" as const,
    publish: { enabled: true, repository: "Woo-JongHo/www", remote: "origin" },
  };
}

describe("피드백 자동 수정 실행기", () => {
  test("입력을 엄격하게 검사하고 표면별 고정 회귀만 내장 검증에 연결한다", () => {
    expect(() => parseFeedbackOptions({})).toThrow();
    const scenarios = [
      ["Finder에서 앱을 열면 Codex를 찾지 못해 연결이 실패해", "finder-codex", "Native"],
      ["채팅 답변의 실시간 진행이 안 보여", "chat-live", "Chat"],
      ["마지막 답변 결과 요약 형식이 제각각이라 불편해", "final-report", "Chat"],
      ["오른쪽 패널의 Skills와 Todo 진행이 갱신 안 돼", "right-activity", "Activity"],
    ] as const;
    for (const [request, scenario, area] of scenarios) {
      expect(feedbackPreset(request)).toMatchObject({
        area,
        kind: "bug",
        verifier: {
          args: ["scripts/workflow/feedback-verifier.ts", scenario],
          baselineExitCode: 7,
        },
        generatedBy: `www-feedback-${scenario}-v1`,
      });
    }
    for (const request of [
      "오른쪽 패널에 스킬 불이 안 들어와",
      "우측 Todo가 안 떠",
      "사이드바 단계가 안 바뀌어",
    ]) expect(feedbackPreset(request)).toMatchObject({
      verifier: { args: ["scripts/workflow/feedback-verifier.ts", "right-activity"] },
    });
    expect(feedbackPreset("채팅 화면이 마음에 들지 않아")).toBeNull();
    expect(feedbackPreset("오른쪽 패널과 마지막 답변의 실시간 결과가 모두 안 보여")).toBeNull();
  });

  test("Electron 기능 증상과 실행 기반 실패를 구분한다", () => {
    expect(classifyChatProbeFailure("화면 조건 실패: Todo 활성 단계", undefined, null)).toBe("symptom");
    expect(classifyChatProbeFailure("Electron debugger 연결 제한 시간", undefined, null)).toBe("infrastructure");
    expect(classifyChatProbeFailure("", new Error("spawnSync 실패"), null)).toBe("infrastructure");
    expect(classifyChatProbeFailure("SyntaxError: 잘못된 검증 코드", undefined, null)).toBe("infrastructure");
    expect(classifyChatProbeFailure("", undefined, "SIGTERM")).toBe("infrastructure");
  });

  test("미추적 공식 보고서를 찾고 승인 HTML을 실제 후보와 CI 실행에 결속한다", async () => {
    const repo = await mkdtemp(path.join(tmpdir(), "www-feedback-report-"));
    temporary.push(repo);
    const directory = path.join(repo, "docs/work/Feedback/001-자동 수정 보고서");
    await mkdir(path.join(directory, "reports"), { recursive: true });
    await mkdir(path.join(repo, "src"));
    await writeFile(path.join(repo, "src/item.ts"), "export const checked = true;\n");
    const workId = `work-${randomUUID()}`;
    await writeFile(path.join(directory, "work.json"), JSON.stringify({
      schemaVersion: 2, id: workId, title: "개인 자동 수정 결과", status: "verifying", blockedReason: null,
      criteria: [{ id: "AC-1", description: "공식 보고서를 승인 화면에서 읽는다", required: true, result: "passed", evidence: [] }],
      workflow: { inputs: ["src"], verifications: [], reviews: [] },
    }));
    const captured = await captureWorkReport({ repo, workId, event: "feedback-ready" });
    const official = await findFeedbackReport(repo, workId);
    expect(official).not.toBeNull();
    expect(official).toContain(path.join("docs", "work", "Feedback", "001-자동 수정 보고서", "reports"));
    const original = await readFile(official!, "utf8");
    expect(original).toBe(captured.html);

    const candidateSha = "a".repeat(40);
    const digest = "b".repeat(64);
    const runUrl = "https://github.com/Woo-JongHo/www/actions/runs/123456";
    const approval = await feedbackApprovalReport(repo, {
      requestId: "feedback-report", request: "오른쪽 패널의 $& 표시가 안 바뀌어",
      candidateSha, runUrl, digest, officialReport: official,
    });
    const html = await readFile(approval, "utf8");
    expect(html).toContain('data-feedback-approval="ready"');
    expect(html).toContain(candidateSha);
    expect(html).toContain(runUrl);
    expect(html).toContain("$&amp; 표시");
    expect(html).toContain(digest);
    expect(html).toContain(captured.report.summary);
    expect(html).toContain(official!);
    expect(html).not.toContain("소스 수정과 게시를 시작하지 않았습니다.");
    expect(await readFile(official!, "utf8")).toBe(original);
    const rerun = await feedbackApprovalReport(repo, {
      requestId: "feedback-report", request: "오른쪽 패널의 $& 표시가 안 바뀌어",
      candidateSha, runUrl: "https://github.com/Woo-JongHo/www/actions/runs/123457",
      digest: "f".repeat(64), officialReport: official,
    });
    expect(rerun).not.toBe(approval);
    expect(await readFile(approval, "utf8")).toBe(html);
    expect(await readFile(rerun, "utf8")).toContain("/123457");

    const fallback = await feedbackApprovalReport(repo, {
      requestId: "feedback-without-official", request: "최종 결과를 확인하고 싶어",
      candidateSha: "c".repeat(40), runUrl: "https://github.com/Woo-JongHo/www/actions/runs/654321",
      digest: "d".repeat(64), officialReport: null,
    });
    const fallbackHtml = await readFile(fallback, "utf8");
    expect(fallbackHtml).toContain("검증된 후보 적용 확인");
    expect(fallbackHtml).toContain("c".repeat(40));
    expect(fallbackHtml).not.toContain("소스 수정과 게시를 시작하지 않았습니다.");
  });

  test("재현 검증이 없는 요청은 소스를 바꾸지 않고 오프라인 HTML을 남긴다", async () => {
    const repo = await mkdtemp(path.join(tmpdir(), "www-feedback-"));
    temporary.push(repo);
    const events: FeedbackEvent[] = [];
    const result = await runFeedback(input(repo), {
      emit: event => events.push(event),
      execute: async (_command, args) => {
        if (args.includes("get-url")) return { code: 0, stdout: "https://github.com/Woo-JongHo/www.git\n", stderr: "" };
        if (args.includes("ls-remote")) return { code: 0, stdout: `${"0".repeat(40)}\trefs/heads/main\n`, stderr: "" };
        if (args.includes("fetch")) return { code: 0, stdout: "", stderr: "" };
        if (args.includes("rev-parse")) return { code: 0, stdout: `${"0".repeat(40)}\n`, stderr: "" };
        if (args.includes("status")) return { code: 0, stdout: "", stderr: "" };
        if (args.includes("branch")) return { code: 0, stdout: "  origin/main\n", stderr: "" };
        throw new Error(`예상하지 못한 명령: ${args.join(" ")}`);
      },
    });
    expect(result.stage).toBe("blocked");
    expect(result.requiresApproval).toBe(true);
    expect(result.reportPath?.startsWith(path.join(await realpath(repo), ".www", "feedback"))).toBe(true);
    const html = await readFile(result.reportPath!, "utf8");
    expect(html).toContain("자동 수정을 이어가기 전에 아래 중단 사유를 확인해 주세요.");
    expect(html).toContain("버튼 간격이 불편해");
    expect(events.map(event => event.stage)).toEqual(["received", "blocked"]);
  });
});
