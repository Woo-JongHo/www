/**
 * 입력 초안, 첨부와 전송 조건을 관리한다. 화면 구성은 ChatComposerView에 맡긴다.
 *
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import      { memo, useLayoutEffect, useRef, useState                 } from 'react'             ;
import type {
              ChangeEvent                                           ,
              ClipboardEvent                                        ,
              CompositionEvent                                      ,
              DragEvent                                             ,
              KeyboardEvent                                         ,
              RefObject
                                                                      } from 'react'             ;
import      { ChatComposerView                                        } from './composer-view'   ;
import      {
              FOLD_PASTE_AFTER                                      ,
              MAX_PROMPT_CHARS                                      ,
              composerFull                                          ,
              editComposerText                                      ,
              expandComposerText                                    ,
              pasteOverflow                                         ,
              replaceComposerText                                   ,
              slashCommand
                                                                      } from '../../chat-state'  ;
import      { handlePromptKeyDown, normalizeCompositionEnd            } from './input'           ;
import      { CHAT_IMAGE_TYPES, MAX_CHAT_IMAGE_BYTES, MAX_CHAT_IMAGES } from '../../shared'      ;
import type { ChatAttachment, FoldedDraft, FoldedPaste                } from '../../chat-state'  ;
import type { chatStatus                                              } from '../../chat-status' ;

interface ComposerProps {
  snapshot         : { text: string; revision: number; foldedDraft?: FoldedDraft } ;
  inputRef         : RefObject<HTMLTextAreaElement | null>                         ;
  onDraft          : (text: string, foldedDraft?: FoldedDraft) => void             ;
  images           : readonly ChatAttachment[]                                     ;
  imageReading     : boolean                                                       ;
  onImage          : (file: File) => Promise<boolean>                              ;
  onRemoveImage    : (index: number) => void                                       ;
  onSubmit         : () => void                                                    ;
  onInterrupt      : () => void                                                    ;
  status           : ReturnType<typeof chatStatus>                                 ;
  disabled         : boolean                                                       ;
  blocked          : boolean                                                       ;
  sending          : boolean                                                       ;
  working          : boolean                                                       ;
  interruptPending : boolean                                                       ;
  notice           : string                                                        ;
  startedAt        : number | null                                                 ;
  lastActivityAt   : number | null                                                 ;
}

const PREVIEW_EDGE = 320;

export async function createChatThumbnail(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    if (Math.max(bitmap.width, bitmap.height) <= PREVIEW_EDGE) return file;
    const scale  = PREVIEW_EDGE / Math.max(bitmap.width, bitmap.height) ;
    const canvas = document.createElement('canvas')                     ;
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('이미지 미리보기를 만들 수 없습니다.');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(blob => {
        canvas.width = 0;
        canvas.height = 0;
        if (blob) resolve(blob);
        else reject(new Error('이미지 미리보기를 만들 수 없습니다.'));
      }, 'image/webp', 0.85);
    });
  } finally {
    bitmap.close();
  }
}

// 같은 이미지가 두 목록에 모두 있으면 파일 목록만 사용한다.
function clipboardImages(data: DataTransfer): File[] {
  const images = Array.from(data.files).filter(file => file.type.startsWith('image/'));
  if (images.length) return images;

  for (const item of Array.from(data.items)) {
    if (item.kind !== 'file' || !item.type.startsWith('image/')) continue;
    const file = item.getAsFile();
    if (file) images.push(file);
  }
  return images;
}

// 입력값은 이 경계 안에서 즉시 갱신한다. 부모에는 ref와 빈 초안 여부만 전달한다.
export const ChatComposer = memo(function ChatComposer(props: ComposerProps) {
  const [draft, setDraft] = useState(props.snapshot.foldedDraft?.text ?? props.snapshot.text);
  const [folds, setFolds] = useState<readonly FoldedPaste[]>(props.snapshot.foldedDraft?.folds ?? []);
  const selection = useRef<number | null>(null);
  const [notice, setNotice] = useState('');
  const [dismissedSlash, setDismissedSlash] = useState('');
  const [selectedSlash, setSelectedSlash] = useState(0);
  const attachmentPending = useRef(false)                                                        ;
  const fileInput         = useRef<HTMLInputElement>(null)                                       ;
  const composing         = useRef(false)                                                        ;
  const compositionEnd    = useRef<number | null>(null)                                          ;
  const endedInHangul     = useRef(false)                                                        ;
  const enterGesture      = useRef<{ released: boolean; koreanCommitted: boolean } | null>(null) ;

  // ── 초안 복원과 편집 ────────────────────────────────────────

  useLayoutEffect(() => {
    enterGesture.current = null;
    endedInHangul.current = false;
    setDraft(props.snapshot.foldedDraft?.text ?? props.snapshot.text);
    setFolds(props.snapshot.foldedDraft?.folds ?? []);
    setNotice('');
    setDismissedSlash('');
    setSelectedSlash(0);
  }, [props.snapshot]);
  useLayoutEffect(() => {
    if (selection.current === null) return;
    props.inputRef.current?.setSelectionRange(selection.current, selection.current);
    selection.current = null;
  }, [draft, folds, props.inputRef]);
  const updateDraft = (next: string, nextFolds: readonly FoldedPaste[], caret?: number) => {
    const text = expandComposerText(next, nextFolds);
    if (text.length > MAX_PROMPT_CHARS) {
      setNotice('입력 한도에 도달했습니다.');
      return;
    }
    if (caret !== undefined) selection.current = caret;
    setDraft(next);
    setFolds(nextFolds);
    setDismissedSlash('');
    setSelectedSlash(0);
    props.onDraft(text, nextFolds.length ? { text: next, folds: nextFolds } : undefined);
    setNotice(composerFull(text.length, MAX_PROMPT_CHARS) ? '입력 한도에 도달했습니다.' : '');
  };

  // ── 명령 선택과 전송 ────────────────────────────────────────

  const fileDisabled = props.disabled || props.blocked || props.imageReading;

  function cannotSubmit(text: string, commandText: string) {
    const hasImages   = props.images.length > 0                           ;
    const sideCommand = !hasImages && slashCommand(commandText) === 'btw' ;
    if (fileDisabled || props.sending ) return true;
    if (!text.trim() && !hasImages    ) return true;
    if (text.length > MAX_PROMPT_CHARS) return true;
    return props.working && !props.status.steer && !sideCommand;
  }

  const actionBlocked = cannotSubmit(expandComposerText(draft, folds), draft);

  const slashOptions = ['/model', '/compact', '/btw', '/goal', '/theme']
    .filter((value) => /^\/\S*$/.test(draft) && value.startsWith(draft) && (!props.working || value === '/btw'));
  const slashOpen = props.images.length === 0 && !actionBlocked && slashOptions.length > 0 && dismissedSlash !== draft;

  const chooseSlash = (value: string) => {
    const command = slashCommand(value);
    if (actionBlocked || (props.working && command !== 'btw')) return;
    if (!command) return;
    setDismissedSlash(value);
    setDraft(value);
    setFolds([]);
    props.onDraft(value);
    props.onSubmit();
  };

  const sendCommitted = (input: HTMLTextAreaElement) => {
    const edit = input.value === draft
      ? { text: draft, folds }
      : editComposerText(draft, folds, input.value, input.selectionEnd);
    const text = expandComposerText(edit.text, edit.folds);
    enterGesture.current = null;
    endedInHangul.current = false;
    // 조합 종료 시 DOM에 확정된 본문으로 전송 조건을 다시 확인한다.
    if (document.activeElement !== input || cannotSubmit(text, text)) return;
    props.onDraft(text, edit.folds.length ? edit : undefined);
    props.onSubmit();
  };

  // ── 이미지 읽기 ─────────────────────────────────────────────

  const addImages = async (files: readonly File[]) => {
    if (attachmentPending.current || props.imageReading) {
      setNotice('이미지를 읽고 있습니다. 잠시 후 추가해 주세요.');
      return;
    }
    if (props.disabled || props.blocked) return;
    if (props.images.length + files.length > MAX_CHAT_IMAGES) {
      setNotice(`이미지는 메시지당 ${MAX_CHAT_IMAGES}장까지 첨부할 수 있습니다.`);
      return;
    }
    if (files.some(file => !CHAT_IMAGE_TYPES.includes(file.type) || file.size === 0 || file.size > MAX_CHAT_IMAGE_BYTES)) {
      setNotice('8MiB 이하의 PNG, JPEG, WebP 이미지만 첨부할 수 있습니다.');
      return;
    }
    attachmentPending.current = true;
    setNotice('');
    try {
      for (const file of files) if (!await props.onImage(file)) break;
    } catch {
      setNotice('이미지를 읽지 못했습니다.');
    } finally {
      attachmentPending.current = false;
    }
  };

  // ── 본문 수정과 붙여넣기 ────────────────────────────────────

  function onChange(event: ChangeEvent<HTMLTextAreaElement>) {
    const { value, selectionEnd } = event.currentTarget;
    if (!folds.length) updateDraft(value, folds);
    else {
      const change = editComposerText(draft, folds, value, selectionEnd);
      updateDraft(change.text, change.folds, change.caret);
    }
  }

  function onPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const images = clipboardImages(event.clipboardData);
    if (images.length) {
      event.preventDefault();
      void addImages(images);
      return;
    }
    const pasted = event.clipboardData.getData('text/plain');
    if (!pasted) return;
    const { selectionStart, selectionEnd } = event.currentTarget;
    const replaced     = replaceComposerText(draft, folds, selectionStart, selectionEnd, '') ;
    const remaining    = expandComposerText(replaced.text, replaced.folds)                   ;
    const pastedLength = Array.from(pasted).length                                           ;
    const fold         = pastedLength > FOLD_PASTE_AFTER                                     ;
    const inserted     = fold ? pasted : pasted.replace(/\r\n?/g, '\n')                      ;
    const count        = pasteOverflow(remaining, 0, 0, inserted, MAX_PROMPT_CHARS)          ;
    if (count > 0) {
      event.preventDefault();
      setNotice(`붙여넣을 내용이 입력 한도를 ${count.toLocaleString('ko-KR')}자 넘어서 추가하지 않았습니다.`);
    } else if (fold || folds.length > 0) {
      event.preventDefault();
      const label = fold ? `[Pasted Content ${pastedLength} chars]` : inserted                                        ;
      const next  = replaceComposerText(draft, folds, selectionStart, selectionEnd, label, fold ? pasted : undefined) ;
      updateDraft(next.text, next.folds, next.caret);
    }
  }

  function onDragOver(event: DragEvent<HTMLTextAreaElement>) {
    if (event.dataTransfer.types.includes('Files')) event.preventDefault();
  }

  function onDrop(event: DragEvent<HTMLTextAreaElement>) {
    if (!event.dataTransfer.files.length) return;
    event.preventDefault();
    void addImages(Array.from(event.dataTransfer.files));
  }

  // ── 한글 조합과 키 입력 ─────────────────────────────────────

  function onCompositionStart() {
    composing.current     = true  ;
    endedInHangul.current = false ;
    enterGesture.current  = null  ;
  }

  function onCompositionEnd(event: CompositionEvent<HTMLTextAreaElement>) {
    composing.current      = false                                                ;
    compositionEnd.current = normalizeCompositionEnd(event.nativeEvent.timeStamp) ;
    endedInHangul.current  = /\p{Script=Hangul}/u.test(event.data)                ;
    const gesture = enterGesture.current;
    if (!gesture) return;
    if (!endedInHangul.current) { enterGesture.current = null; return; }
    gesture.koreanCommitted = true;
    if (gesture.released) {
      const input = event.currentTarget;
      queueMicrotask(() => { if (enterGesture.current === gesture) sendCommitted(input); });
    }
  }

  function onPointerDown() {
    endedInHangul.current = false;
    enterGesture.current = null;
  }

  function onBlur() {
    endedInHangul.current = false ;
    composing.current     = false ;
    enterGesture.current  = null  ;
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    const composingKey = composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;
    if (!composingKey && event.shiftKey && (event.metaKey || event.ctrlKey) && event.code === 'KeyO') {
      event.preventDefault();
      if (!event.repeat && !fileDisabled) fileInput.current?.click();
      return;
    }
    if (slashOpen && !composingKey && ['ArrowDown', 'ArrowUp'].includes(event.key)                  ) {
      event.preventDefault();
      setSelectedSlash((current) => (current + (event.key === 'ArrowDown' ? 1 : slashOptions.length - 1)) % slashOptions.length);
      return;
    }
    if (slashOpen && !composingKey && event.key === 'Escape'                                        ) {
      event.preventDefault();
      setDismissedSlash(draft);
      return;
    }
    if (!composingKey && event.key === 'Escape' && props.working                                    ) {
      event.preventDefault();
      if (!event.repeat && !props.interruptPending) props.onInterrupt();
      return;
    }
    if (!composingKey && event.key === 'Backspace' && draft === '' && props.images.length > 0       ) {
      event.preventDefault();
      if (!event.repeat) props.onRemoveImage(props.images.length - 1);
      return;
    }
    const { selectionStart, selectionEnd } = event.currentTarget;
    if (!composingKey && selectionStart === selectionEnd && (event.key === 'Backspace' || event.key === 'Delete')) {
      const adjacent = folds.find((fold) => (event.key === 'Backspace' ? fold.end : fold.start) === selectionStart);
      if (adjacent) {
        event.preventDefault();
        const next = replaceComposerText(draft, folds, adjacent.start, adjacent.end, '');
        updateDraft(next.text, next.folds, next.caret);
        return;
      }
    }
    const enter = event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter';
    if (!enter || event.shiftKey) {
      endedInHangul.current = false;
      enterGesture.current = null;
      return;
    }
    // 일부 IME는 같은 물리 Enter의 keydown보다 compositionend를 먼저 전달한다.
    const boundary = compositionEnd.current;
    if (!enterGesture.current && !composing.current && endedInHangul.current
      && (event.nativeEvent.keyCode === 229 || (boundary !== null && event.nativeEvent.timeStamp <= boundary))) {
      if (!event.repeat) enterGesture.current = { released: false, koreanCommitted: true };
      endedInHangul.current = false;
      event.preventDefault();
      return;
    }
    if (composingKey                        ) {
      if (!event.repeat && (!enterGesture.current || enterGesture.current.released)) {
        enterGesture.current = { released: false, koreanCommitted: false };
      }
      return;
    }
    if (enterGesture.current || event.repeat) { event.preventDefault(); return; }
    if (slashOpen                           ) {
      event.preventDefault();
      chooseSlash(slashOptions[selectedSlash] ?? slashOptions[0]!);
      return;
    }
    handlePromptKeyDown(event, () => { if (!actionBlocked) props.onSubmit(); }, false, compositionEnd.current);
  }

  function onKeyUp(event: KeyboardEvent<HTMLTextAreaElement>) {
    const gesture = enterGesture.current;
    if (!gesture || !(event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter')) return;
    gesture.released = true;
    if (gesture.koreanCommitted) sendCommitted(event.currentTarget);
    else if (!composing.current) enterGesture.current = null;
    // OS에서 compositionend를 나중에 전달할 수 있다. 취소·새 입력·포커스 이동에서 이 제스처를 지운다.
  }

  // ── 화면에 전달하는 상태와 동작 ─────────────────────────────

  const events = {
    onChange           ,
    onPaste            ,
    onDragOver         ,
    onDrop             ,
    onCompositionStart ,
    onCompositionEnd   ,
    onPointerDown      ,
    onBlur             ,
    onKeyDown          ,
    onKeyUp            ,
  };
  const input = {
    inputRef         : props.inputRef         ,
    value            : draft                  ,
    maxLength        : MAX_PROMPT_CHARS       ,
    disabled         : props.disabled         ,
    canSubmit        : !actionBlocked         ,
    working          : props.working          ,
    interruptPending : props.interruptPending ,
    sending          : props.sending          ,
    steer            : props.status.steer     ,
    onFiles          : addImages              ,
    fileDisabled ,
    fileInput    ,
    events       ,
  };
  const indicator = {
    status         : props.status         ,
    startedAt      : props.startedAt      ,
    lastActivityAt : props.lastActivityAt ,
  };
  const commands = {
    open     : slashOpen     ,
    options  : slashOptions  ,
    selected : selectedSlash ,
    onChoose : chooseSlash   ,
  };
  const attachments = { images: props.images, onRemove: props.onRemoveImage };

  return (
    <ChatComposerView
      indicator   = {indicator  }
      attachments = {attachments}
      input       = {input      }
      commands    = {commands   }
      notice      = {notice || props.notice}
    />
  );
});
