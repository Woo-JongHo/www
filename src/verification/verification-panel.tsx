/**
 * TEST 화면에서 작업 검증 증거와 현재 대화의 명령 관측을 구분해 표시한다.
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { ObservedTests, WorkVerificationResults } from "../chat/renderer/command-card";
import type { ChatTheme } from "../contracts/model/chat";
import type { useVerification } from "./use-verification";

interface PanelProps {
  theme: ChatTheme;
  panel: ReturnType<typeof useVerification>["panel"];
}

export function VerificationPanel({ theme, panel }: PanelProps) {
  if (!panel.visible) return null;
  const {
    testPanel, testHeading, testWorkScope, testWorkDetail, turnTarget, linkedWork, switching,
    pending, working, verificationPending, verificationComplete, testRequests, selectedTestRequest, testCommands,
    openWorkVerification, openTestOutput, closeTests, readArtifact, selectRequest, showRecent,
  } = panel;
  return (
    <section className="monitoring-work" data-chat-theme={theme} data-testid="test-view" ref={testPanel}
      data-test-scope={testWorkScope ? "work" : "turn"} data-test-request={testWorkScope ? undefined : selectedTestRequest?.turnId}
      aria-label="TEST" onKeyDown={event => { if (event.key === "Escape") closeTests(); }}>
      <header className="monitoring-identity">
        <h1 ref={testHeading} tabIndex={-1}>TEST</h1>
        <p>{testWorkScope ? testWorkDetail?.title ?? "작업 검증" : "선택한 대화에서 요청별로 관측한 테스트"}</p>
        <button type="button" className="secondary" onClick={closeTests}>돌아가기</button>
        {!turnTarget && (testWorkScope ? <button type="button" className="secondary" onClick={showRecent}>최근 요청</button>
          : linkedWork?.detail?.verification?.runs.length && !switching ? <button type="button" className="secondary"
            onClick={event => linkedWork.detail && openWorkVerification(linkedWork.detail.workId, event.currentTarget)}>작업 검증</button> : null)}
      </header>
      <div className="native-activity-panel">
        {!turnTarget && !testWorkScope && testRequests.length > 0 && <label>요청
          <select data-testid="observed-test-request-select" disabled={pending} value={selectedTestRequest?.turnId ?? ""}
            onChange={event => selectRequest(event.currentTarget.value)}>
            {testRequests.map(request => <option key={request.turnId} value={request.turnId}>{request.label}</option>)}
          </select>
        </label>}
        {testWorkScope ? testWorkDetail?.verification
          ? <WorkVerificationResults key={testWorkDetail.digest} verification={verificationPending ? { ...testWorkDetail.verification, currentRunIds: [] } : testWorkDetail.verification}
            pending={verificationPending} complete={verificationComplete} readArtifact={readArtifact}/>
          : <p className="na-empty" role="status">선택한 대화에서 작업 검증을 확인할 수 없습니다.</p>
          : pending || switching ? <p className="na-empty" role="status">현재 요청을 확인하는 중입니다.</p>
          : testCommands.length ? <ObservedTests commands={testCommands} onOpenOutput={openTestOutput}/>
          : working ? <p className="na-empty" role="status">현재 요청을 실행 중입니다. 테스트가 관측되면 여기에 표시됩니다.</p>
          : <p className="na-empty" role="status">최근 요청에서 관측한 테스트 항목이 없습니다. 연결한 작업에 공식 검증 실행이 기록되면 작업 검증에서 볼 수 있습니다.</p>}
      </div>
    </section>
  );
}
