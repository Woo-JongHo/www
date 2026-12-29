/**
 * @moduleApi
 * @architecture arch.chat.activity.view
 * @implements RESP-CHAT-ACTIVITY-VIEW
 */
import { useEffect, useState } from "react";
import type { FeedbackSnapshot, FeedbackSettings } from "../../platform/model/feedback-contract";

const stageLabel = {
  queued: "접수됨", running: "처리 중", review: "확인 필요", ready: "적용 대기",
  installing: "업데이트 중", installed: "업데이트됨", blocked: "진행 중단", rejected: "보류됨",
};

export function FeedbackControl({ active, sessionId, threadId, canApply }: { active: boolean; sessionId: string; threadId: string | null; canApply: boolean }) {
  const api = window.www.feedback;
  const [snapshot, setSnapshot] = useState<FeedbackSnapshot | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [request, setRequest] = useState("");
  const [host, setHost] = useState("");
  const [checkout, setCheckout] = useState("");
  const jobs = snapshot?.jobs ?? [];
  const latest = jobs.at(-1);

  useEffect(() => {
    if (!active || !api) return;
    let mounted = true;
    const refresh = () => { void api.status(sessionId).then(value => { if (mounted) setSnapshot(value); }, () => {}); };
    refresh();
    const interval = window.setInterval(refresh, open || latest ? 1500 : 5000);
    return () => { mounted = false; window.clearInterval(interval); };
  }, [active, api, sessionId, threadId, open, Boolean(latest)]);

  // 숨은 탭의 초안과 실행 상태도 업데이트 허용 여부에는 반영한다.

  useEffect(() => {
    if (!api) return;
    void api.readiness(sessionId, canApply).catch(() => {});
    return () => { void api.readiness(sessionId, false).catch(() => {}); };
  }, [api, sessionId, canApply]);

  if (!api || !snapshot) return null;
  const action = async (callback: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await callback();
      setSnapshot(await api.status(sessionId));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally { setBusy(false); }
  };
  const configure = (settings: FeedbackSettings | null) => { void action(() => api.configure(settings)); };

  return <div className="feedback-control">
    <button className="secondary feedback-toggle" type="button" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      WWW 수정{latest ? ` · ${stageLabel[latest.stage]}` : ""}
    </button>
    {!open && latest?.stage === "review" && latest.report && <button type="button" className="secondary feedback-review" disabled={busy}
      onClick={() => { setOpen(true); void action(() => api.openReport(sessionId, latest.id)); }}>HTML 확인 보고서 열기</button>}
    {open && <section className="feedback-panel" aria-label="WWW 수정">
      <div className="feedback-panel-heading">
        <strong>WWW 수정</strong>
        {snapshot?.settings && <button type="button" className="secondary" disabled={busy} onClick={() => configure(null)}>자동 수정 끄기</button>}
      </div>
      {error && <p role="alert">{error}</p>}
      {snapshot?.settings ? <>
        {threadId && <form onSubmit={event => {
          event.preventDefault();
          void action(async () => { await api.submit(sessionId, request); setRequest(""); });
        }}>
          <label htmlFor={sessionId + "-www-feedback"}>이 앱에서 불편했던 점</label>
          <textarea id={sessionId + "-www-feedback"} rows={2} value={request} onChange={event => setRequest(event.target.value)}/>
          <button type="submit" disabled={busy || !request.trim()}>수정 요청</button>
        </form>}
        <p>채팅에 WWW 앱에서 겪은 문제를 적으면 현재 대화에 수정 요청이 접수됩니다.</p>
        {jobs.slice(-4).reverse().map(job => <article key={job.id} className="feedback-job">
          <div><strong>{stageLabel[job.stage]}</strong><p>{job.request}</p></div>
          <p role="status">{job.message}</p>
          {job.report && <button type="button" className="secondary" disabled={busy} onClick={() => { void action(() => api.openReport(sessionId, job.id)); }}>HTML 보고서 열기</button>}
          {job.stage === "review" && job.candidateSha && <div className="feedback-actions">
            <button type="button" disabled={busy} onClick={() => { void action(() => api.decide(sessionId, job.id, job.candidateSha!, true)); }}>확인 완료</button>
            <button type="button" className="secondary" disabled={busy} onClick={() => { void action(() => api.decide(sessionId, job.id, job.candidateSha!, false)); }}>보류</button>
          </div>}
        </article>)}
      </> : <form onSubmit={event => { event.preventDefault(); configure({ host: host.trim(), checkout: checkout.trim() }); }}>
        <label htmlFor={sessionId + "-ssh-host"}>SSH 호스트</label>
        <input id={sessionId + "-ssh-host"} value={host} onChange={event => setHost(event.target.value)} required/>
        <label htmlFor={sessionId + "-ssh-checkout"}>원격 WWW 작업 폴더</label>
        <input id={sessionId + "-ssh-checkout"} value={checkout} onChange={event => setCheckout(event.target.value)} required/>
        <p>수정 코드와 필요한 테스트는 공개 저장소 Woo-JongHo/www의 후보 브랜치로 올라갑니다. 검토용 HTML은 이 Mac으로 가져옵니다.</p>
        <button type="submit" disabled={busy || !host.trim() || !checkout.trim()}>자동 수정 켜기</button>
      </form>}
    </section>}
  </div>;
}
