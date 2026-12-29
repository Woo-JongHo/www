/**
 * 탭의 소유권과 프로세스 공용 원장, 저장소별 보고서 판정을 한 수명으로 묶는다.
 * @moduleApi
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { createNativeSession, type NativeSessionOptions } from "../../session/main/native-session";
import { createSessionRegistry } from "../../session/main/session-registry";
import { createActivityLedger } from "../../activity/main/activity-ledger";
import { createNativeReportHarness } from "../../reports/main/native-reports";
import { judgeNativeReport } from "../../reports/main/report-judge";

type TabOptions = Omit<NativeSessionOptions, "processEpoch" | "reports" | "reportHarness" | "ownership">;

export function createSessionHost(processEpoch: string, probe: boolean) {
  const sessions = createSessionRegistry<ReturnType<typeof createNativeSession>>();
  const reports = { enabled: !probe || process.env.WWW_PROBE_NATIVE_REPORTS === "1" };
  const reportAbort = new AbortController();
  const reportHarnesses = new Map<string, ReturnType<typeof createNativeReportHarness>>();

  function reportHarness(root: string) {
    let harness = reportHarnesses.get(root);
    if (!harness) {
      harness = createNativeReportHarness({
        judge: input => judgeNativeReport(input, { signal: reportAbort.signal, ...(probe && process.env.WWW_PROBE_REPORT_JUDGE_BIN ? { binary: process.env.WWW_PROBE_REPORT_JUDGE_BIN } : {}) }),
        onState: job => { for (const session of sessions.list()) session.reportState(root, job); }
      });
      reportHarnesses.set(root, harness);
    }
    return harness;
  }

  function openLedger(userData: string) {
    return createActivityLedger({
      userData, processEpoch,
      onSnapshot(snapshot) {
        for (const session of sessions.list()) session.acceptResourceSnapshot(snapshot);
      },
    });
  }

  function addSession(options: TabOptions) {
    const session = createNativeSession({ ...options, processEpoch, reports, reportHarness, ownership: sessions });
    sessions.add(session);
    options.onChanged();
    return session;
  }

  return { sessions, reportAbort, openLedger, addSession };
}
