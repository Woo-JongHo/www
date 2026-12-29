/**
 * 테마·모델 선택창과 사이드 질문의 응답을 표시한다.
 *
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import      { useId, useLayoutEffect, useRef, useState } from "react"           ;
import type { ReactNode                                } from "react"           ;
import type { ModelChoice                              } from "../renderer/chat-send" ;
import type { ChatTheme, NativeModelOption             } from "../../contracts/model/chat"    ;
import type { useCommands                              } from "./use-commands"  ;

type Commands = ReturnType<typeof useCommands>;

export function SideQuestionView({ question, onClose }: {
  question: Commands["sideQuestion"];
  onClose(): void;
}) {
  if (!question) return null;
  const { answer, error } = question;
  return (
    <section className="chat-side-question" aria-label="사이드 질문" data-testid="side-question">
      <div className="chat-side-question-heading">
        <strong>사이드 질문</strong>
        {(answer || error) && <button type="button" className="secondary" onClick={onClose}>닫기</button>}
      </div>
      <p>{question.question}</p>
      <div role="status">{error || answer || "사이드 답변을 기다리는 중입니다."}</div>
    </section>
  );
}

export function CommandPickers({ theme, ...picker }: Commands["pickers"] & { theme: ChatTheme }) {
  const { themePickerOpen, savingTheme, modelPicker, closeThemePicker, closeModelPicker, selectTheme, applyModel } = picker;
  return (
    <>
      {themePickerOpen && (
        <ChatOptionPicker
          heading  = "채팅 테마 선택"
          theme    = {theme           }
          options  = {chatThemes      }
          current  = {theme           }
          saving   = {savingTheme     }
          onCancel = {closeThemePicker}
          onChoose = {selectTheme     }
        />
      )}
      {modelPicker && (
        <ChatModelPicker
          {...modelPicker}
          theme    = {theme           }
          onCancel = {closeModelPicker}
          onApply  = {applyModel      }
        />
      )}
    </>
  );
}

const chatThemes = [
  { value : "www-workbench"  , label : "WWW 기본"       },
  { value : "terminal-basic" , label : "Terminal Basic" },
  { value : "www-mint"       , label : "WWW Mint"       },
] as const;

function ChatOptionPicker<Value extends string>({ heading, theme, options, current, saving = false, children, onChoose, onCancel }: {
  heading : string                                     ;
  theme   : ChatTheme                                  ;
  options : readonly { value: Value; label: string }[] ;
  current : Value | null                               ;
  saving? : boolean                                    ;

  children?: ReactNode;
  onChoose(value: Value): void;
  onCancel(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null) ;
  const title  = useId()                         ;
  useLayoutEffect(() => {
    const node = dialog.current;
    node?.showModal();
    node?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.focus();
    return () => { node?.close(); };
  }, []);
  return <dialog className="chat-model-picker" data-chat-theme={theme} ref={dialog} aria-labelledby={title} onCancel={(event) => { event.preventDefault(); if (!saving) onCancel(); }}>
    <h2 id={title}>{heading}</h2>
    {current !== null && !options.some(({ value }) => value === current) && <p className="muted" data-testid="unavailable-current-option">현재 선택 · {current} (선택 목록에 없음)</p>}
    <div className="chat-model-options">
      {options.map(({ value, label }) => <button type="button" className="secondary" key={value}
        disabled={saving} aria-pressed={value === current} onClick={() => onChoose(value)}>{label}</button>)}
    </div>
    {children}
    <button type="button" className="secondary" disabled={saving} onClick={onCancel}>취소</button>
  </dialog>;
}


function ChatModelPicker({ models, current, theme, onApply, onCancel }: {
  models  : NativeModelOption[] ;
  current : ModelChoice | null  ;
  theme   : ChatTheme           ;
  onApply(choice: ModelChoice): void;
  onCancel(): void;
}) {
  const [model, setModel] = useState(current?.model ?? null);
  const selected = models.find(option => option.model === model);

  const appliedEffort = current?.effort;
  const isAppliedEffortUnavailable = current?.model === model && appliedEffort !== undefined
    && !selected?.reasoningEfforts?.some(option => option.value === appliedEffort);
  const [effort, setEffort] = useState(() => isAppliedEffortUnavailable ? selected?.defaultReasoningEffort : appliedEffort ?? selected?.defaultReasoningEffort);
  return <ChatOptionPicker heading="모델 선택" theme={theme} current={model}
    options={models.map(({ model, displayName }) => ({ value: model, label: displayName }))}
    onCancel={onCancel} onChoose={(value) => {
      if (value === model) return;
      setModel(value);
      setEffort(models.find(option => option.model === value)?.defaultReasoningEffort);
    }}>
    {isAppliedEffortUnavailable && <p className="muted" data-testid="model-effort-stale">현재 적용한 추론 노력 {appliedEffort}을 호스트가 더 이상 지원하지 않습니다. 새 설정을 적용해 주세요.</p>}
    {selected?.reasoningEfforts?.length
      ? <label className="chat-effort-setting">추론 노력
        <select data-testid="model-effort" value={effort ?? ""} onChange={(event) => setEffort(event.target.value || undefined)}>
          {!selected.defaultReasoningEffort && <option value="">호스트 기본값</option>}
          {selected.reasoningEfforts.map(({ value, description }) => (
            <option key={value} value={value} title={description}>{value}{value === selected.defaultReasoningEffort ? " · 기본" : ""}</option>
          ))}
        </select>
      </label>
      : selected && <p className="muted" data-testid="model-effort-unavailable">이 모델의 추론 노력 옵션을 호스트가 제공하지 않습니다.</p>}
    <button type="button" className="secondary" data-testid="model-settings-apply" disabled={!selected}
      onClick={() => { if (selected) onApply({ model: selected.model, effort }); }}>적용</button>
  </ChatOptionPicker>;
}
