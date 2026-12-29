/**
 * @verifies RESP-NATIVE-PROTOCOL
 * @verifies RESP-NATIVE-BUILD-INFO
 */
import { expect, test, expectTypeOf } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { WwwApi } from "../src/contracts/model/ipc";
import type { ConversationCatalog } from "../src/contracts/model/conversation";
import type { WorkReportCatalog } from "../src/contracts/model/report";
import type { FeedbackApi } from "../src/platform/model/feedback-contract";
import type { AppBuildInfo } from "../src/platform/model/build-info";
import { hookStartTime } from "../src/contracts/model/events";
import type { ResourceSnapshot } from "../src/contracts/model/activity";
import { readUpdateBuild } from "../src/platform/main/update-bundle.mts";

test("탭의 대화·보고서·선택적 피드백 API는 각 카탈로그의 응답 계약을 보존한다", () => {
  type Api = WwwApi<unknown>;
  expectTypeOf<ReturnType<Api["activityResources"]>>().toEqualTypeOf<Promise<ResourceSnapshot | null>>();
  expectTypeOf<Api["feedback"]>().toEqualTypeOf<FeedbackApi | undefined>();
  expectTypeOf<ReturnType<Api["listConversations"]>>().toEqualTypeOf<Promise<ConversationCatalog>>();
  expectTypeOf<ReturnType<Api["listReports"]>>().toEqualTypeOf<Promise<WorkReportCatalog>>();
});

test("Hook 시작 시각은 0과 오프셋을 보존하고 잘못된 값은 거부한다", () => {
  expect(hookStartTime(0)).toBe(0);
  expect(hookStartTime("1970-01-01T09:00:01+09:00")).toBe(1000);
  for (const value of [null, {}, NaN, Infinity, "bad"]) expect(hookStartTime(value)).toBeNull();
});

test("압축 전 앱의 빌드 정보는 소스 식별자를 보존하며 손상된 JSON은 거부한다", () => {
  const app = mkdtempSync(join(tmpdir(), "www-bundle-"));
  try {
    const dist = join(app, "Contents", "Resources", "app", "dist");
    mkdirSync(dist, { recursive: true });
    const file = join(dist, "build-info.json");
    const info: AppBuildInfo = { version: "1", commit: "abc", dirty: true, sourceDigest: "def", label: "1-dirty" };
    writeFileSync(file, JSON.stringify(info));
    expect(readUpdateBuild(app)).toEqual(info);
    writeFileSync(file, "{");
    expect(() => readUpdateBuild(app)).toThrow(SyntaxError);
  } finally { rmSync(app, { recursive: true, force: true }); }
});
