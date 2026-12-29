/**
 * 탭의 자동 보고서 수집과 조회 저장소를 구분한다. 완료 알림은 최초 턴의 선택에서만 전달한다.
 * @moduleApi
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { resolve } from "node:path";
import { createReportService } from "./reports-service";
import { NativeCompletionCollector } from "./native-report-input";
import type { createNativeReportHarness } from "./native-reports";
import type { AppEvent, NativeReportJob, ScopedAppEvent, SelectionRef, WorkReportDocument } from "../../shared";
import type { RegisterChannel } from "../../bridge/main/channels";

interface ReportOptions {
  workspace: string;
  reports: { enabled: boolean };
  reportHarness(root: string): ReturnType<typeof createNativeReportHarness>;
  chooseDirectory(title: string, createDirectory: boolean): Promise<string | null>;
  exportReport(document: WorkReportDocument): Promise<string | null>;
  publish(event: Omit<AppEvent, "seq" | "at">): void;
  isCurrent(selection: SelectionRef): boolean;
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : {};
}

export function registerSessionReports(handle: RegisterChannel, options: ReportOptions) {
  const reportSelections = new Map<string, SelectionRef>();
  const nativeCompletions = new Map<string, NativeCompletionCollector>();
  let workspace = options.workspace;
  let reportRepository: string | null = null;
  const reports = createReportService({ workspace: () => reportRepository ?? workspace });
  let nativeReports = options.reportHarness(workspace);
  handle("reports:native-status", async () => ({ enabled: options.reports.enabled, jobs: await options.reportHarness(reportRepository ?? workspace).list(reportRepository ?? workspace) }));
  handle("reports:native-enabled", (_event, enabled: unknown) => {
    if (typeof enabled !== "boolean") throw new Error("자동 보고서 설정은 boolean이어야 합니다.");
    options.reports.enabled = enabled;
    return enabled;
  });
  handle("reports:native-retry", (_event, key: unknown) => {
    const reportJobId = /^[a-f0-9]{64}$/;
    if (typeof key !== "string" || !reportJobId.test(key)) throw new Error("자동 보고서 작업 ID가 올바르지 않습니다.");
    return options.reportHarness(reportRepository ?? workspace).retry(reportRepository ?? workspace, key);
  });
  handle("reports:list", () => reports.list());
  handle("reports:read", (_event, reportId: unknown) => reports.read(reportId));
  handle("reports:choose", async () => {
    const path = await options.chooseDirectory("보고서를 읽을 프로젝트 선택", false);
    if (!path) return false;
    reportRepository = resolve(path);
    return true;
  });
  handle("reports:export", async (_event, reportId: unknown) => {
    const document = await reports.read(reportId);
    return options.exportReport(document);
  });

  function observe(eventLog: readonly ScopedAppEvent[], entry: ScopedAppEvent, expected: SelectionRef) {
    const repository = workspace;
    const params     = object(entry.params)                                                                                   ;
    const nativeTurn = object(params.turn)                                                                                   ;
    const turnId     = typeof params?.turnId === "string" ? params.turnId : typeof nativeTurn?.id === "string" ? nativeTurn.id : null ;
    if (typeof params?.threadId === "string" && turnId && ["turn/started", "turn/startAccepted", "turn/completed"].includes(entry.method)) {
      const key = JSON.stringify([repository, params.threadId, turnId]);
      if (!reportSelections.has(key)) reportSelections.set(key, expected);
    }
    let collector = nativeCompletions.get(repository);
    if (!collector) { collector = new NativeCompletionCollector(); nativeCompletions.set(repository, collector); }
    for (const input of collector.observe(eventLog, entry)) {
      const reportKey = JSON.stringify([repository, input.threadId, input.turnId]);
      if (!reportSelections.has(reportKey)) reportSelections.set(reportKey, expected);
      const reportExpected = reportSelections.get(reportKey);
      void nativeReports.enqueue({ repository, input }).catch((error: unknown) => {
        if (reportExpected && options.isCurrent(reportExpected)) options.publish({ kind: "notification", method: "reports/autoError", params: { threadId: input.threadId, turnId: input.turnId, message: String(error) } });
      });
    }
  }

  function useWorkspace(root: string) {
    workspace = root;
    nativeReports = options.reportHarness(root);
  }

  function reportState(root: string, job: NativeReportJob, threadId: string | null) {
    const expected = reportSelections.get(JSON.stringify([root, job.threadId, job.turnId]));
    if (expected && workspace === root && options.isCurrent(expected) && threadId === job.threadId) {
      options.publish({ kind: "notification", method: "reports/autoState", params: job });
    }
  }

  return { observe, useWorkspace, reportState, read: reports.read };
}
