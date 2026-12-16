/**
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { memo, useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { FOLD_PASTE_AFTER, MAX_PROMPT_CHARS, composerFull, editComposerText, expandComposerText, pasteOverflow, replaceComposerText, slashCommand } from './chat-state';
import { handlePromptKeyDown, normalizeCompositionEnd } from './input';
import { CHAT_IMAGE_TYPES, MAX_CHAT_IMAGE_BYTES, MAX_CHAT_IMAGES } from './shared';
import type { ChatAttachment, FoldedDraft, FoldedPaste } from './chat-state';
import type { chatStatus } from './chat-status';

interface ComposerProps {
  snapshot: { text: string; revision: number; foldedDraft?: FoldedDraft };
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onDraft: (text: string, foldedDraft?: FoldedDraft) => void;
  images: readonly ChatAttachment[];
  imageReading: boolean;
  onImage: (file: File) => Promise<boolean>;
  onRemoveImage: (index: number) => void;
  onSubmit: () => void;
  onInterrupt: () => void;
  status: ReturnType<typeof chatStatus>;
  disabled: boolean;
  blocked: boolean;
  sending: boolean;
  working: boolean;
  interruptPending: boolean;
  notice: string;
  startedAt: number | null;
  lastActivityAt: number | null;
}

const PREVIEW_EDGE = 320;

export async function createChatThumbnail(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    if (Math.max(bitmap.width, bitmap.height) <= PREVIEW_EDGE) return file;
    const scale = PREVIEW_EDGE / Math.max(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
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

export function ChatAttachmentPreview({ thumbnail, alt }: { thumbnail: Blob; alt: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const next = URL.createObjectURL(thumbnail);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [thumbnail]);
  return <img src={url} alt={alt}/>;
}

function WorkingIndicator({ status, startedAt, lastActivityAt }: Pick<ComposerProps, 'status' | 'startedAt' | 'lastActivityAt'>) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (status.tone !== 'working') return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [status.tone]);
  return <div className={`chat-working-status is-${status.tone}`} data-testid="working-status" role="status"><span aria-hidden="true">{status.tone === 'working' ? '●' : status.tone === 'failed' ? '×' : '○'}</span> {status.label}{status.tone === 'working' && startedAt !== null && <span> · {Math.max(0, Math.floor((now - startedAt) / 1000))}초</span>}{status.tone === 'working' && lastActivityAt !== null && now - lastActivityAt >= 15000 && <span> · 새 활동 대기</span>}</div>;
}

// 입력값은 이 경계 안에서 즉시 갱신한다. 부모에는 ref와 빈 초안 여부만 전달한다.
export const ChatComposer = memo(function ChatComposer(props: ComposerProps) {
  const [draft, setDraft] = useState(props.snapshot.foldedDraft?.text ?? props.snapshot.text);
  const [folds, setFolds] = useState<readonly FoldedPaste[]>(props.snapshot.foldedDraft?.folds ?? []);
  const selection = useRef<number | null>(null);
  const [notice, setNotice] = useState('');
  const [dismissedSlash, setDismissedSlash] = useState('');
  const [selectedSlash, setSelectedSlash] = useState(0);
  const slashListId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  const compositionEnd = useRef<number | null>(null);
  const endedInHangul = useRef(false);
  const enterGesture = useRef<{ released: boolean; koreanCommitted: boolean } | null>(null);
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
  const original = expandComposerText(draft, folds);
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
  const sideCommand = props.images.length === 0 && slashCommand(draft) === 'btw';
  const actionBlocked = props.blocked || props.disabled || props.sending || props.imageReading
    || (!original.trim() && props.images.length === 0) || original.length > MAX_PROMPT_CHARS || (props.working && !props.status.steer && !sideCommand);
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
    const edit = input.value === draft ? { text: draft, folds } : editComposerText(draft, folds, input.value, input.selectionEnd);
    const text = expandComposerText(edit.text, edit.folds);
    enterGesture.current = null;
    endedInHangul.current = false;
    if (document.activeElement !== input || props.blocked || props.disabled || props.sending || props.imageReading
      || (!text.trim() && props.images.length === 0) || text.length > MAX_PROMPT_CHARS || (props.working && !props.status.steer && (props.images.length > 0 || slashCommand(text) !== 'btw'))) return;
    props.onDraft(text, edit.folds.length ? edit : undefined);
    props.onSubmit();
  };
  const attachmentPending = useRef(false);
  const addImages = async (files: readonly File[]) => {
    if (attachmentPending.current || props.imageReading) { setNotice('이미지를 읽고 있습니다. 잠시 후 추가해 주세요.'); return; }
    if (props.disabled || props.blocked) return;
    if (props.images.length + files.length > MAX_CHAT_IMAGES) { setNotice(`이미지는 메시지당 ${MAX_CHAT_IMAGES}장까지 첨부할 수 있습니다.`); return; }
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
  return <>
    <WorkingIndicator status={props.status} startedAt={props.startedAt} lastActivityAt={props.lastActivityAt}/>
    {props.working && <div className="chat-steer-notice" data-testid="steer-notice">{props.status.reason}</div>}
    <div className="chat-attachments">{props.images.map((image, index) => <div key={image.id} className="chat-attachment" data-testid="chat-attachment" role="group" tabIndex={0} aria-label={`이미지 ${index + 1} · Delete로 제거`} title="Delete로 이미지 제거" onKeyDown={(event) => {
      if (event.key !== 'Delete' && event.key !== 'Backspace') return;
      event.preventDefault();
      props.onRemoveImage(index);
    }}>
      <ChatAttachmentPreview thumbnail={image.thumbnail} alt={`첨부 이미지 미리보기 ${index + 1}`}/>
    </div>)}</div>
    <div className="compose-shell"><div className="compose"><textarea ref={props.inputRef} data-testid="prompt-input" data-can-submit={!actionBlocked} data-working={props.working} data-interrupt-pending={props.interruptPending} data-steer={props.status.steer} data-sending={props.sending} value={draft} maxLength={MAX_PROMPT_CHARS} disabled={props.disabled} aria-label="Codex에게 작업 요청" aria-keyshortcuts="Enter Shift+Enter Meta+Shift+O Control+Shift+O Escape" aria-expanded={slashOpen} aria-controls={slashOpen ? slashListId : undefined} aria-activedescendant={slashOpen ? `${slashListId}-${selectedSlash}` : undefined} onChange={(event) => {
      const { value, selectionEnd } = event.currentTarget;
      if (!folds.length) updateDraft(value, folds);
      else {
        const change = editComposerText(draft, folds, value, selectionEnd);
        updateDraft(change.text, change.folds, change.caret);
      }
    }} onPaste={(event) => {
      const files = Array.from(event.clipboardData.files).filter(file => file.type.startsWith('image/'));
      const images = files.length ? files : Array.from(event.clipboardData.items)
        .filter(item => item.kind === 'file' && item.type.startsWith('image/'))
        .map(item => item.getAsFile()).filter((file): file is File => file !== null);
      if (images.length) {
        event.preventDefault();
        void addImages(images);
        return;
      }
      const pasted = event.clipboardData.getData('text/plain');
      if (!pasted) return;
      const { selectionStart, selectionEnd } = event.currentTarget;
      const replaced = replaceComposerText(draft, folds, selectionStart, selectionEnd, '');
      const remaining = expandComposerText(replaced.text, replaced.folds);
      const pastedLength = Array.from(pasted).length;
      const fold = pastedLength > FOLD_PASTE_AFTER;
      const inserted = fold ? pasted : pasted.replace(/\r\n?/g, '\n');
      const count = pasteOverflow(remaining, 0, 0, inserted, MAX_PROMPT_CHARS);
      if (count > 0) {
        event.preventDefault();
        setNotice(`붙여넣을 내용이 입력 한도를 ${count.toLocaleString('ko-KR')}자 넘어서 추가하지 않았습니다.`);
      } else if (fold || folds.length > 0) {
        event.preventDefault();
        const label = fold ? `[Pasted Content ${pastedLength} chars]` : inserted;
        const next = replaceComposerText(draft, folds, selectionStart, selectionEnd, label, fold ? pasted : undefined);
        updateDraft(next.text, next.folds, next.caret);
      }
    }} onDragOver={(event) => {
      if (event.dataTransfer.types.includes('Files')) event.preventDefault();
    }} onDrop={(event) => {
      if (!event.dataTransfer.files.length) return;
      event.preventDefault();
      void addImages(Array.from(event.dataTransfer.files));
    }} onCompositionStart={() => {
      composing.current = true;
      endedInHangul.current = false;
      enterGesture.current = null;
    }} onCompositionEnd={(event) => {
      composing.current = false;
      compositionEnd.current = normalizeCompositionEnd(event.nativeEvent.timeStamp);
      endedInHangul.current = /\p{Script=Hangul}/u.test(event.data);
      const gesture = enterGesture.current;
      if (!gesture) return;
      if (!endedInHangul.current) { enterGesture.current = null; return; }
      gesture.koreanCommitted = true;
      if (gesture.released) {
        const input = event.currentTarget;
        queueMicrotask(() => { if (enterGesture.current === gesture) sendCommitted(input); });
      }
    }} onPointerDown={() => {
      endedInHangul.current = false;
      enterGesture.current = null;
    }} onBlur={() => {
      endedInHangul.current = false;
      composing.current = false;
      enterGesture.current = null;
    }} onKeyDown={(event) => {
      const composingKey = composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;
      if (!composingKey && event.shiftKey && (event.metaKey || event.ctrlKey) && event.code === 'KeyO') {
        event.preventDefault();
        if (!event.repeat && !props.disabled && !props.blocked && !props.imageReading) fileInput.current?.click();
        return;
      }
      if (slashOpen && !composing.current && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
        event.preventDefault();
        setSelectedSlash((current) => (current + (event.key === 'ArrowDown' ? 1 : slashOptions.length - 1)) % slashOptions.length);
        return;
      }
      if (slashOpen && !composing.current && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && event.key === 'Escape') {
        event.preventDefault();
        setDismissedSlash(draft);
        return;
      }
      if (!composingKey && event.key === 'Escape' && props.working) {
        event.preventDefault();
        if (!event.repeat && !props.interruptPending) props.onInterrupt();
        return;
      }
      if (!composingKey && event.key === 'Backspace' && draft === '' && props.images.length > 0) {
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
      if (composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) {
        if (!event.repeat && (!enterGesture.current || enterGesture.current.released)) {
          enterGesture.current = { released: false, koreanCommitted: false };
        }
        return;
      }
      if (enterGesture.current || event.repeat) { event.preventDefault(); return; }
      if (slashOpen) {
        event.preventDefault();
        chooseSlash(slashOptions[selectedSlash] ?? slashOptions[0]!);
        return;
      }
      handlePromptKeyDown(event, () => { if (!actionBlocked) props.onSubmit(); }, false, compositionEnd.current);
    }} onKeyUp={(event) => {
      const gesture = enterGesture.current;
      if (!gesture || !(event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter')) return;
      gesture.released = true;
      if (gesture.koreanCommitted) sendCommitted(event.currentTarget);
      else if (!composing.current) enterGesture.current = null;
      // OS에서 compositionend를 나중에 전달할 수 있다. 취소·새 입력·포커스 이동에서 이 제스처를 지운다.
    }} title="Enter로 전송 · Shift+Enter로 줄바꿈 · Ctrl/⌘+Shift+O로 이미지 선택 · Esc로 작업 중단" placeholder={props.status.steer ? '현재 작업에 추가 지시' : 'Codex에게 작업 요청'}/>
      <input ref={fileInput} type="file" data-testid="image-file-input" accept="image/png,image/jpeg,image/webp" multiple disabled={props.disabled || props.blocked || props.imageReading} hidden onChange={(event) => {
        const files = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = '';
        void addImages(files);
      }}/>
    </div>{slashOpen && <div id={slashListId} className="slash-command-list" data-testid="slash-command-list" role="listbox" aria-label="슬래시 명령 목록">{slashOptions.map((value, index) => <div id={`${slashListId}-${index}`} key={value} role="option" aria-selected={index === selectedSlash} data-testid="slash-command-option" onMouseDown={(event) => event.preventDefault()} onClick={() => chooseSlash(value)}>{value}</div>)}</div>}</div><div className="chat-compose-note" role="status">{notice || props.notice}</div>
  </>;
});
