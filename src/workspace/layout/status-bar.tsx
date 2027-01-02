/**
 * 탭의 실행 상태와 연결 정책, 통신 및 리소스 저장 경고를 표시한다.
 *
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { BoxboxStatus } from "../../contracts/model/ipc";
import { appBuildInfo } from "../../platform/model/build-info";
import type { Projection } from "../../chat/model/projection";
import type { ProjectInfo, ResourceScope, ScopedAppEvent, TransportState } from "../../shared";

const BoxboxNotice = createContext<ReactNode>(null);

export function BoxboxProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<BoxboxStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const refresh = useCallback(async (target?: string) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      setStatus(await window.www.boxboxUpdate(target));
    } catch {
      setStatus(previous => previous?.current ? { current: previous.current, state: target ? "failed" : "offline" } : { current: null, state: "offline" });
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 86_400_000);
    return () => window.clearInterval(timer);
  }, [refresh]);
  const target = status?.state === "available" ? status.latest : undefined;
  const notice = status && <button type="button" className="boxbox-update" data-state={status.state}
    title={target ? "변경 사항과 설치 방법 확인" : "BoxBox 업데이트 다시 확인"}
    disabled={busy} onClick={() => void refresh(target)}>
    BoxBox{status.current && " v" + status.current}
    {busy ? (target ? " · 업데이트 확인 중…" : " · 확인 중…") : target ? ` ↑ v${target} 업데이트 가능`
      : status.state === "installed" ? " · Codex 재시작 필요"
      : status.state === "offline" ? " · 조회 실패 · 재시도"
      : status.state === "failed" ? " · 설치 확인 실패 · 재조회" : ""}
  </button>;
  return <BoxboxNotice.Provider value={notice}>{children}</BoxboxNotice.Provider>;
}

interface StatusBarProps {
  statusText             : string                        ;
  transport              : TransportState                ;
  events                 : readonly ScopedAppEvent[]     ;
  warning                : Projection["protocolWarning"] ;
  projects               : readonly ProjectInfo[]        ;
  projectStorageWarnings : readonly ResourceScope[]      ;
  error                  : string                        ;
}

function policyFor(events: readonly ScopedAppEvent[]) {
  const params = [...events].reverse().find(event => event.method === "thread/configured")?.params;
  if (
    params && typeof params === "object"
    && "approvalPolicy" in params && typeof params.approvalPolicy === "string"
    && "sandbox" in params && typeof params.sandbox === "string"
  ) return `${params.sandbox} · ${params.approvalPolicy}`;
  return "기본 정책: Bypass · danger-full-access · never";
}

export function StatusBar(props: StatusBarProps) {
  const { statusText, transport, events, warning, projects, projectStorageWarnings, error } = props;
  const boxbox = useContext(BoxboxNotice);
  const missing = projectStorageWarnings.map(scope => {
    const project = projects.find(item => item.workspaceKey === scope.workspaceKey);
    return `${project?.name ?? scope.workspaceKey} · ${scope.threadId}`;
  });
  const storageWarning = missing.length ? "전환 시점 리소스 저장을 확인하지 못한 대화: " + missing.join("; ") : "" ;
  const identity       = `커밋 ${appBuildInfo.commit} · 소스 ${appBuildInfo.sourceDigest}`                         ;

  return (
    <footer className="status">
      <span title={identity} data-testid="build-identity">{appBuildInfo.label}</span>
      <span>{statusText}</span>
      <span>연결 {transport} · {policyFor(events)}</span>
      {warning && (
        <span className="comm-warning" title={warning.message}>
          최근 통신 경고 · <time dateTime={warning.at}>{new Date(warning.at).toLocaleTimeString("ko-KR")}</time>
        </span>
      )}
      {storageWarning && (
        <span
          className          = "project-storage-warning"
          role               = "status"
          title              = {storageWarning}
          data-failed-scopes = {JSON.stringify(projectStorageWarnings)}
        >
          {storageWarning}
        </span>
      )}
      <span className="grow"/>
      <span className="err">{error}</span>
      {boxbox}
    </footer>
  );
}
