/**
 * @moduleApi
 * @architecture arch.reports.view
 * @implements RESP-REPORTS-VIEW
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useSessionApi } from "../../bridge/renderer/session-api";
import type { NativeReportJob, WorkReportCatalog, WorkReportDocument, WorkReportSummary } from "../../contracts/model/report";

const outcomes: Record<WorkReportSummary["outcome"], string> = {
  completed   : "완료"      ,
  partial     : "일부 확인" ,
  blocked     : "확인 대기" ,
  failed      : "실패 기록" ,
  in_progress : "진행 기록" ,
};

export function reportFrameHtml(html: string): string {
  return html.replaceAll(/href="#(section-[1-6])"/g, 'href="about:srcdoc#$1"');
}

interface ReportFilter {
  mode       : WorkReportSummary["kind"];
  query      : string;
  selectedId : string | null;
}

interface AutomaticReports {
  enabled : boolean;
  jobs    : NativeReportJob[];
}

type ReportRead = {
  repository : string;
  id         : string;
} & (
  | { status: "ready"; document: WorkReportDocument }
  | { status: "failed"; error: string }
);

export function reportSelection(catalog: WorkReportCatalog | null, filter: ReportFilter) {
  const term = filter.query.trim().toLocaleLowerCase("ko-KR");
  const visible = (catalog?.reports ?? []).filter(report =>
    report.kind === filter.mode && (report.title + " " + report.summary).toLocaleLowerCase("ko-KR").includes(term));
  const activeId = visible.some(report => report.id === filter.selectedId) ? filter.selectedId : visible[0]?.id ?? null;
  return { visible, activeId };
}

// 선택이 바뀐 렌더부터 이전 원문의 표시와 내보내기를 차단한다.
export function reportReader(result: ReportRead | null, repository: string | undefined, id: string | null) {
  if (!id || repository === undefined) return { status: "empty" } as const;
  if (result?.repository !== repository || result.id !== id) return { status: "reading" } as const;
  return result;
}

export function ReportsView({ active }: { active: boolean }) {
  const api = useSessionApi();
  const [library, setLibrary] = useState<{ catalog: WorkReportCatalog | null; error: string }>({ catalog: null, error: "" });
  const [filter, setFilter] = useState<ReportFilter>({ mode: "authored", query: "", selectedId: null });
  const [result, setResult] = useState<ReportRead | null>(null);
  const [automatic, setAutomatic] = useState<{ auto: AutomaticReports | null; autoError: string }>({ auto: null, autoError: "" });
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const [exporting, setExporting] = useState(false);
  const exportInFlight = useRef(false);
  const awaitingCatalog = useRef(true);

  const { catalog, error } = library;
  const { auto, autoError } = automatic;
  const { mode, query } = filter;
  const { visible, activeId } = useMemo(() => reportSelection(catalog, filter), [catalog, filter]);
  const reader = reportReader(result, catalog?.repository, activeId);
  const document = reader.status === "ready" ? reader.document : null;
  const frameHtml = useMemo(() => document ? reportFrameHtml(document.html) : "", [document]);

  function setError(error: string) {
    setLibrary(current => ({ ...current, error }));
  }

  function setAutoError(autoError: string) {
    setAutomatic(current => ({ ...current, autoError }));
  }

  useEffect(() => {
    if (!active) return;
    // 복귀할 때 이전 저장소의 문서를 먼저 읽지 않고 새 목록의 선택을 기다린다.
    awaitingCatalog.current = true;
    let disposed = false ;
    let pending  = false ;
    async function refresh() {
      if (pending) return;
      pending = true;
      try {
        const [result, native] = await Promise.all([
          api.listReports(),
          api.nativeReportStatus().catch((failure) => { if (!disposed) setAutoError(String(failure)); return null; }),
        ]);
        if (!disposed) {
          awaitingCatalog.current = false;
          setLibrary({ catalog: result, error: "" });
          if (native) setAutomatic({ auto: native, autoError: "" });
        }
      } catch (failure) {
        if (!disposed) {
          // 목록 갱신에 실패해도 마지막 목록에서 다른 문서를 고를 수 있다.
          awaitingCatalog.current = false;
          setError(String(failure));
        }
      } finally {
        pending = false;
      }
    }
    void refresh();
    const timer = setInterval(() => { if (globalThis.document.visibilityState === "visible") void refresh(); }, 5000);
    return () => { disposed = true; clearInterval(timer); };
  }, [active, api, revision]);

  useEffect(() => {
    if (!active || awaitingCatalog.current) return;
    if (!catalog || !activeId) {
      setResult(null);
      return;
    }
    if (error && reader.status === "ready") return;
    let disposed = false;
    const { repository } = catalog;
    const id = activeId;
    // 같은 문서의 주기적 갱신은 기존 iframe을 유지한다.
    setResult(previous => previous?.status === "ready" && previous.repository === repository && previous.id === id ? previous : null);
    void api.readReport(id).then(document => {
      if (!disposed) setResult({ repository, id, status: "ready", document });
    }).catch(failure => {
      if (!disposed) setResult({ repository, id, status: "failed", error: String(failure) });
    });
    return () => { disposed = true; };
  }, [active, activeId, api, library]);

  async function choose() {
    try {
      if (await api.chooseReportRepository()) {
        setLibrary({ catalog: null, error: "" });
        setFilter(current => ({ ...current, selectedId: null }));
        setNotice("");
        setRevision((value) => value + 1);
      }
    } catch (failure) { setError(String(failure)); }
  }

  async function exportHtml() {
    if (!activeId || !document || exportInFlight.current) return;
    exportInFlight.current = true;
    setExporting(true);
    setNotice("");
    try {
      const file = await api.exportReport(activeId);
      if (file) setNotice(`HTML 보고서를 저장했습니다: ${file}`);
    } catch (failure) { setNotice(`저장 실패: ${String(failure)}`); }
    finally { exportInFlight.current = false; setExporting(false); }
  }

  async function toggleAutomatic(enabled: boolean) {
    try {
      const value = await api.setNativeReportEnabled(enabled);
      setAutomatic(current => ({ auto: { enabled: value, jobs: current.auto?.jobs ?? [] }, autoError: "" }));
    } catch (failure) { setAutoError(String(failure)); }
  }

  async function retry(job: NativeReportJob) {
    try {
      await api.retryNativeReport(job.key);
      setNotice("이 답변의 보고서 필요 여부를 다시 판단합니다.");
      setRevision((value) => value + 1);
    } catch (failure) { setAutoError(String(failure)); }
  }

  const jobLabels: Record<NativeReportJob["status"], string> = {
    queued      : "판단 대기"         ,
    judging     : "LLM 판단·작성 중"  ,
    skipped     : "불필요해서 건너뜀" ,
    saved       : "보고서 생성됨"     ,
    failed      : "자동 생성 실패"    ,
    interrupted : "앱 종료로 중단됨"
  };

  function renderEntries() {
    if (!catalog && error) return <div className="reports-empty-list">목록을 다시 불러와 주세요.</div>;
    if (!catalog) return <div className="reports-empty-list">보고서를 읽고 있습니다.</div>;
    if (!visible.length) {
      const message = query.trim() ? "일치하는 보고서가 없습니다."
        : mode === "authored" ? "이 프로젝트에 작성 보고서가 아직 없습니다. 작업 종료 시 저자가 보고서를 작성하면 여기에 쌓입니다."
        : "검증·검토·하네스 종료 때 생성한 자동 기록이 아직 없습니다.";
      return <div className="reports-empty-list">{message}</div>;
    }
    return visible.map((report) =>
      <button className="report-entry" key={report.id} aria-current={activeId === report.id ? "true" : undefined}
        onClick={() => setFilter({ ...filter, selectedId: report.id })}>
        <div><span className={`report-outcome outcome-${report.outcome}`}>{outcomes[report.outcome]}</span>
          <time dateTime={report.createdAt}>{new Date(report.createdAt).toLocaleDateString("ko-KR")}</time></div>
        <strong>{report.title}</strong>
        <p>{report.summary}</p>
        <span className="report-entry-kind">{report.kind === "authored" ? "작성자가 남긴 설명" : "실행 시점 자동 기록"}</span>
      </button>);
  }

  return <main className="reports-work" aria-label="작업 보고서">
    <header className="reports-header"><div><h1>작업 보고서</h1><p>무엇을 바꾸고, 왜 선택했고, 어디까지 확인했는지.</p></div><div className="reports-actions"><button onClick={() => void choose()}>프로젝트 선택</button><button onClick={() => setRevision((value) => value + 1)}>새로고침</button><button onClick={() => void exportHtml()} disabled={!document || exporting}>{exporting ? "저장 중" : "HTML 저장"}</button></div></header>
    <div className="reports-location"><span>읽는 프로젝트</span><code>{catalog?.repository ?? "확인 중"}</code><span>작성 기록과 실행 근거를 함께 읽습니다</span></div>
    <div className="reports-automatic"><label><input type="checkbox" checked={auto?.enabled ?? false} disabled={!auto} onChange={(event) => void toggleAutomatic(event.target.checked)}/>Native 답변 후 자동 보고서</label><span>LLM이 작업 규모를 판단하고 필요할 때만 작성합니다.</span>{auto?.jobs.length ? <details><summary>최근 자동 판단 {auto.jobs.length}개</summary><ul>{auto.jobs.slice(0, 8).map((job) => <li key={job.key}><strong>{jobLabels[job.status]}</strong><p>{job.reason}</p>{job.status === "failed" && job.retryAvailable === true ? <button onClick={() => void retry(job)}>다시 판단</button> : job.reportId ? <button onClick={() => { setFilter({ mode: "authored", query: "", selectedId: job.reportId }); setRevision((value) => value + 1); }}>보고서 읽기</button> : null}</li>)}</ul></details> : null}</div>
    {autoError && <div className="reports-alert" role="alert">자동 보고서: {autoError}</div>}
    {error && <div className="reports-alert" role="alert">보고서 목록을 읽지 못했습니다. {error}</div>}
    {catalog?.warnings.length ? <details className="reports-alert"><summary>일부 기록 확인 필요 ({catalog.warnings.length})</summary><ul>{catalog.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></details> : null}
    {notice && <div className="reports-notice" role="status">{notice}</div>}
    <div className="reports-layout">
      <aside className="reports-library" aria-label="보고서 목록"><div className="reports-modes"><button aria-pressed={mode === "authored"} onClick={() => setFilter({ ...filter, mode: "authored" })}>작성 보고서</button><button aria-pressed={mode === "snapshot"} onClick={() => setFilter({ ...filter, mode: "snapshot" })}>자동 기록</button></div><label className="reports-search"><span>보고서 찾기</span><input type="search" value={query} onChange={(event) => setFilter({ ...filter, query: event.target.value })} placeholder="작업 제목이나 내용"/></label><div className="reports-list" aria-live="polite">
        {renderEntries()}
      </div><footer>보고서는 저장 당시의 기록입니다.<br/>새 검증과 다음 작업은 별도 이력으로 남습니다.</footer></aside>
      <section className="reports-reader" aria-label="보고서 읽기">
        {reader.status === "reading" ? <div className="reports-placeholder" role="status"><h2>보고서를 펼치고 있습니다.</h2></div> : reader.status === "failed" ? <div className="reports-placeholder" role="alert"><h2>이 보고서를 읽지 못했습니다.</h2><p>{reader.error}</p><button className="secondary" onClick={() => setRevision((value) => value + 1)}>다시 읽기</button></div> : document ? <>
          {!document.current || document.stale ? <div className="reports-stale" role="status">기록 또는 검사 대상이 변경됐습니다. 아래는 저장 당시의 보고서입니다. <span>{document.reasons.join(" · ")}</span></div> : null}
          <iframe className="report-frame" title={`${document.report.title} 작업 보고서`} sandbox="" referrerPolicy="no-referrer" srcDoc={frameHtml}/>
        </> : <div className="reports-placeholder"><svg viewBox="0 0 160 125" aria-hidden="true"><rect x="34" y="21" width="80" height="94" rx="9" fill="#dcecf6" stroke="#a7c2d5"/><rect x="46" y="9" width="80" height="94" rx="9" fill="white" stroke="#a7c2d5"/><path d="M62 35h47M62 49h35M62 63h42" stroke="#6486a0" strokeWidth="4" strokeLinecap="round"/><circle cx="112" cy="91" r="22" fill="#f4ce62"/><path d="m102 91 7 7 13-15" fill="none" stroke="#203b4b" strokeWidth="4" strokeLinecap="round"/></svg><h2>작업의 끝을, 읽을 수 있는 한 장으로.</h2><p>목록에서 보고서를 선택하세요.<br/>변경 전후와 선택 이유, 검증 결과와 남은 일을 함께 보여줍니다.</p></div>}
      </section>
    </div>
  </main>;
}
