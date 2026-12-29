/**
 * 탭의 실행 상태와 연결 정책, 통신 및 리소스 저장 경고를 표시한다.
 *
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { appBuildInfo } from "../../platform/model/build-info";
import type { Projection } from "../../chat/model/projection";
import type { ProjectInfo, ResourceScope, ScopedAppEvent, TransportState } from "../../shared";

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
    </footer>
  );
}
