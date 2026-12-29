/**
 * 입력창의 표시와 접근성 연결을 담당한다.
 * 조합 중 전송 여부와 초안 변경은 ChatComposer가 결정한다.
 *
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import      { useEffect, useId, useState } from "react"             ;
import type {
              ChangeEvent              ,
              KeyboardEvent            ,
              RefObject                ,
              TextareaHTMLAttributes
                                         } from "react"             ;
import type { ChatAttachment             } from "./input"  ;
import type { chatStatus                 } from "../model/chat-status" ;

interface IndicatorProps {
  active         : boolean                       ;
  status         : ReturnType<typeof chatStatus> ;
  startedAt      : number | null                 ;
  lastActivityAt : number | null                 ;
}

interface AttachmentProps {
  images: readonly ChatAttachment[];
  onRemove(index: number): void;
}

interface CommandProps {
  open     : boolean           ;
  options  : readonly string[] ;
  selected : number            ;
  onChoose(value: string): void;
}

type InputEvents = Required<Pick<TextareaHTMLAttributes<HTMLTextAreaElement>,
  "onChange" | "onPaste" | "onDragOver" | "onDrop" | "onCompositionStart" | "onCompositionEnd"
  | "onPointerDown" | "onBlur" | "onKeyDown" | "onKeyUp"
>>;

interface InputProps {
  inputRef         : RefObject<HTMLTextAreaElement | null> ;
  fileInput        : RefObject<HTMLInputElement | null>    ;
  value            : string                                ;
  maxLength        : number                                ;
  disabled         : boolean                               ;
  imageAccept      : string                                ;
  fileDisabled     : boolean                               ;
  canSubmit        : boolean                               ;
  working          : boolean                               ;
  interruptPending : boolean                               ;
  sending          : boolean                               ;
  steer            : boolean                               ;
  events           : InputEvents                           ;
  onFiles(files: readonly File[]): void;
}

interface ComposerViewProps {
  indicator   : IndicatorProps  ;
  attachments : AttachmentProps ;
  input       : InputProps      ;
  commands    : CommandProps    ;
  notice      : string          ;
}

export function ChatComposerView(props: ComposerViewProps) {
  const { indicator, attachments, input, commands, notice } = props;
  const steer = { working: input.working, reason: indicator.status.reason } ;
  const field = { input, commands }                                         ;
  const note  = { notice }                                                  ;

  return (
    <>
      <WorkingIndicator {...indicator}   />
      <SteerNotice      {...steer}       />
      <AttachmentList   {...attachments} />
      <ComposerField    {...field}       />
      <ComposerNote     {...note}        />
    </>
  );
}

// ── 작업 상태와 안내 ────────────────────────────────────────

function WorkingIndicator({ active, status, startedAt, lastActivityAt }: IndicatorProps) {
  const [now, setNow] = useState(Date.now);
  const working = status.tone === "working";
  useEffect(() => {
    if (!active || !working) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active, working]);

  const mark    = working ? "●" : status.tone === "failed" ? "×" : "○"                                     ;
  const waiting = working && lastActivityAt !== null && now - lastActivityAt >= 15000                      ;
  const elapsed = working && startedAt !== null ? Math.max(0, Math.floor((now - startedAt) / 1000)) : null ;

  return (
    <div className={`chat-working-status is-${status.tone}`} data-testid="working-status" role="status">
      <span aria-hidden="true">{mark}</span> {status.label}
      {elapsed !== null && <span> · {elapsed}초</span>}
      {waiting && <span> · 새 활동 대기</span>}
    </div>
  );
}

function SteerNotice({ working, reason }: { working: boolean; reason: string }) {
  if (!working) return null;
  return <div className="chat-steer-notice" data-testid="steer-notice">{reason}</div>;
}

function ComposerNote({ notice }: { notice: string }) {
  return <div className="chat-compose-note" role="status">{notice}</div>;
}

// ── 첨부 미리보기 ──────────────────────────────────────────

export function ChatAttachmentPreview({ thumbnail, alt }: { thumbnail: Blob; alt: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const next = URL.createObjectURL(thumbnail);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [thumbnail]);
  return <img src={url} alt={alt}/>;
}

function AttachmentList({ images, onRemove }: AttachmentProps) {
  function removeByKey(event: KeyboardEvent<HTMLDivElement>, index: number) {
    if (event.key !== "Delete" && event.key !== "Backspace") return;
    event.preventDefault();
    onRemove(index);
  }

  return (
    <div className="chat-attachments">
      {images.map((image, index) => (
        <div
          key         = {image.id                             }
          className   = "chat-attachment"
          data-testid = "chat-attachment"
          role        = "group"
          tabIndex    = {0                                    }
          aria-label  = {`이미지 ${index + 1} · Delete로 제거`}
          title       = "Delete로 이미지 제거"
          onKeyDown   = {event => removeByKey(event, index)   }
        >
          <ChatAttachmentPreview thumbnail={image.thumbnail} alt={`첨부 이미지 미리보기 ${index + 1}`}/>
        </div>
      ))}
    </div>
  );
}

// ── 입력란과 명령 목록 ──────────────────────────────────────

function ComposerField({ input, commands }: Pick<ComposerViewProps, "input" | "commands">) {
  const { events } = input;
  const listId       = useId()                                                      ;
  const activeOption = commands.open ? `${listId}-${commands.selected}` : undefined ;

  const controls    = commands.open ? listId : undefined                            ;
  const placeholder = input.steer ? "현재 작업에 추가 지시" : "Codex에게 작업 요청" ;

  function selectFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? []);
    // 같은 파일을 다시 선택할 수 있게 브라우저의 선택값을 비운다.
    event.currentTarget.value = "";
    input.onFiles(files);
  }

  return (
    <div className="compose-shell">
      <div className="compose">
        <textarea
          ref                    = {input.inputRef           }
          data-testid            = "prompt-input"
          data-can-submit        = {input.canSubmit          }
          data-working           = {input.working            }
          data-interrupt-pending = {input.interruptPending   }
          data-steer             = {input.steer              }
          data-sending           = {input.sending            }
          value                  = {input.value              }
          maxLength              = {input.maxLength          }
          disabled               = {input.disabled           }
          aria-label             = "Codex에게 작업 요청"
          aria-keyshortcuts      = "Enter Shift+Enter Meta+Shift+O Control+Shift+O Escape"
          aria-expanded          = {commands.open            }
          aria-controls          = {controls                 }
          aria-activedescendant  = {activeOption             }
          title                  = "Enter로 전송 · Shift+Enter로 줄바꿈 · Ctrl/⌘+Shift+O로 이미지 선택 · Esc로 작업 중단"
          placeholder            = {placeholder              }
          onChange               = {events.onChange          }
          onPaste                = {events.onPaste           }
          onDragOver             = {events.onDragOver        }
          onDrop                 = {events.onDrop            }
          onCompositionStart     = {events.onCompositionStart}
          onCompositionEnd       = {events.onCompositionEnd  }
          onPointerDown          = {events.onPointerDown     }
          onBlur                 = {events.onBlur            }
          onKeyDown              = {events.onKeyDown         }
          onKeyUp                = {events.onKeyUp           }
        />
        <input
          ref         = {input.fileInput   }
          type        = "file"
          data-testid = "image-file-input"
          accept      = {input.imageAccept}
          disabled    = {input.fileDisabled}
          onChange    = {selectFiles       }
          multiple
          hidden
        />
      </div>
      <SlashCommandMenu listId={listId} {...commands} />
    </div>
  );
}

function SlashCommandMenu(props: CommandProps & { listId: string }) {
  const { open, options, selected, onChoose, listId } = props;
  if (!open) return null;

  return (
    <div
      id          = {listId}
      className   = "slash-command-list"
      data-testid = "slash-command-list"
      role        = "listbox"
      aria-label  = "슬래시 명령 목록"
    >
      {options.map((value, index) => (
        <div
          id            = {`${listId}-${index}`           }
          key           = {value                          }
          role          = "option"
          aria-selected = {index === selected             }
          data-testid   = "slash-command-option"
          onMouseDown   = {event => event.preventDefault()}
          onClick       = {()    => onChoose(value)       }
        >
          {value}
        </div>
      ))}
    </div>
  );
}
