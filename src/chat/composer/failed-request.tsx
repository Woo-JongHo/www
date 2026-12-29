/**
 * 전송에 실패한 원문과 첨부를 표시하고 현재 초안과의 충돌을 막는다.
 *
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import type { SendDraft             } from "../renderer/chat-draft" ;
import      { ChatAttachmentPreview } from "./composer-view"  ;

interface FailedRequestProps {
  draft: SendDraft;
  hasDraft: boolean;
  onRestore(): void;
  onDiscard(): void;
}

export function FailedRequest({ draft, hasDraft, onRestore, onDiscard }: FailedRequestProps) {
  const hint = hasDraft
    ? "새 초안이 있습니다. 입력창을 비운 뒤 원문을 복원할 수 있습니다."
    : "실패한 원문을 복원하거나 버려 주세요.";
  return (
    <section
      className   = "history-warning"
      data-testid = "failed-request"
      aria-label  = "실패한 요청"
      style       = {{ margin: "0 14px", maxHeight: 180, overflow: "auto" }}
    >
      <strong>실패한 요청</strong>
      <pre data-testid="failed-request-text" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{draft.text}</pre>
      {draft.images.map((image, index) => (
        <div key={image.id} className="chat-attachment">
          <ChatAttachmentPreview thumbnail={image.thumbnail} alt={`실패한 요청의 첨부 이미지 ${index + 1}`}/>
        </div>
      ))}
      <p role="status">{hint} 해결 전에는 다음 전송과 대화·프로젝트 전환이 일시 중지됩니다.</p>
      <button type="button" className="secondary" data-testid="restore-failed-request" onClick={onRestore} disabled={hasDraft}>
        입력창으로 복원
      </button>
      <button type="button" className="secondary" data-testid="discard-failed-request" onClick={onDiscard}>
        실패한 요청 버리기
      </button>
    </section>
  );
}
