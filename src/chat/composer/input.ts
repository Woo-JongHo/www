/**
 * @architecture arch.chat.composer
 * @implements RESP-CHAT-COMPOSER
 */
// 입력 한도와 인용 결합은 Ovis에서 개작. Copyright (c) 2026 devswha, MIT.
// 원본 revision: d505c75e26c54f31573057d1e9aa431ecc56677f
// src/lib/composerLength.ts, src/lib/chatQuote.ts. docs/third-party/ovis.md 참고.
export const MAX_PROMPT_CHARS = 100_000;
export const FOLD_PASTE_AFTER = 1000;

export interface FoldedPaste {
  start: number;
  end: number;
  original: string;
}

export interface FoldedDraft {
  text: string;
  folds: readonly FoldedPaste[];
}

export function expandComposerText(text: string, folds: readonly FoldedPaste[]): string {
  let start = 0;
  let result = '';
  for (const fold of folds) {
    result += text.slice(start, fold.start) + fold.original;
    start = fold.end;
  }
  return result + text.slice(start);
}

export function replaceComposerText(text: string, folds: readonly FoldedPaste[], start: number, end: number, inserted: string, original?: string) {
  for (const fold of folds) {
    if (fold.start < start && start < fold.end) start = fold.end;
    if (fold.start < end && end < fold.end) end = fold.start;
  }
  end = Math.max(start, end);
  const before: FoldedPaste[] = [];
  const after: FoldedPaste[] = [];
  for (const fold of folds) {
    if (fold.end <= start) before.push(fold);
    else if (fold.start >= end) after.push(fold);
  }
  const caret = start + inserted.length;
  const delta = caret - end;
  if (original !== undefined) before.push({ start, end: caret, original });
  return {
    text: text.slice(0, start) + inserted + text.slice(end),
    folds: [...before, ...after.map((fold) => ({ ...fold, start: fold.start + delta, end: fold.end + delta }))],
    caret,
  };
}

export function editComposerText(previous: string, folds: readonly FoldedPaste[], next: string, caret: number) {
  let start = 0;
  while (start < caret && start < previous.length && previous[start] === next[start]) start++;
  let end = previous.length;
  let insertedEnd = next.length;
  while (end > start && insertedEnd > caret && previous[end - 1] === next[insertedEnd - 1]) {
    end--;
    insertedEnd--;
  }
  return replaceComposerText(previous, folds, start, end, next.slice(start, insertedEnd));
}

export function composerFull(length: number, max: number): boolean {
  return length >= max;
}

export function pasteOverflow(current: string, start: number, end: number, pasted: string, max: number): number {
  const lo   = Math.min(start, end                          ) ;
  const hi   = Math.max(start, end                          ) ;
  const room = Math.max(0, max - (current.length - (hi - lo))) ;
  return Math.max(0, pasted.length - room);
}

export function draftWithQuote(draft: string, quote: string): string {
  if (quote.trim() === "") return draft;
  const block = quote.split("\n").map((line) => `> ${line}`).join("\n");
  const gap   = draft === "" || draft.endsWith("\n\n") ? "" : draft.endsWith("\n") ? "\n" : "\n\n";
  return `${draft}${gap}${block}\n\n`;
}

export interface ChatAttachment {
  id: string;
  file: File;
  thumbnail: Blob;
}

interface PromptKeyEvent {
  key      : string  ;
  shiftKey : boolean ;
  nativeEvent: {
    isComposing? : boolean ;
    keyCode?     : number  ;
    timeStamp?   : number
  };
}

export function normalizeCompositionEnd(timestamp: number | null | undefined): number | null {
  return typeof timestamp === "number" && Number.isFinite(timestamp) && timestamp > 0 ? timestamp : null;
}

export function shouldSubmitPrompt(event: PromptKeyEvent, composing = false, lastCompositionEnd: number | null = null): boolean {
  if (event.key !== "Enter" || event.shiftKey || composing
    || event.nativeEvent.isComposing === true || event.nativeEvent.keyCode === 229) return false;
  const boundary = normalizeCompositionEnd(lastCompositionEnd);
  if (boundary === null) return true;
  const timestamp = event.nativeEvent.timeStamp;
  return typeof timestamp === "number" && Number.isFinite(timestamp) && timestamp > boundary;
}


export function handlePromptKeyDown(event: PromptKeyEvent & { preventDefault(): void }, submit: () => void, composing = false, lastCompositionEnd: number | null = null): void {
  const timestamp = event.nativeEvent.timeStamp                 ;
  const boundary  = normalizeCompositionEnd(lastCompositionEnd) ;
  const replayedEnter = event.key === "Enter" && !event.shiftKey && !composing
    && event.nativeEvent.isComposing !== true && event.nativeEvent.keyCode !== 229
    && boundary !== null
    && typeof timestamp === "number" && Number.isFinite(timestamp) && timestamp <= boundary;
  if (replayedEnter) {
    event.preventDefault();
    return;
  }
  if (shouldSubmitPrompt(event, composing, lastCompositionEnd)) {
    event.preventDefault();
    submit();
  }
}
