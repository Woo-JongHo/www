/**
 * 세션별 대화 초안
 *
 * 입력 중인 원문과 접힌 표시, 첨부를 한 묶음으로 관리한다.
 * 화면은 입력창의 커서와 읽기 위치를, 전송 모듈은 요청의 유효성을 판단한다.
 *
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import      { useState                         } from "react"        ;
import { MAX_PROMPT_CHARS } from "../../contracts/model/chat-input";
import { draftWithQuote, type ChatAttachment, type FoldedDraft } from "../composer/input";
import type { ConversationReadingState } from "../reading/memory";

const PREVIEW_EDGE = 320;

async function createChatThumbnail(file: File): Promise<Blob> {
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

// ── 화면에 전달할 초안 ────────────────────────────────────

export function useChatDraft() {
  const [view, setView] = useState(initialView);
  const [composer] = useState(() => createChatDraft(setView));
  return { composer, ...view };
}

export interface SendDraft {
  text    : string                    ;
  images  : readonly ChatAttachment[] ;
  folded? : FoldedDraft               ;
}

interface DraftView {
  promptSnapshot : { text: string; revision: number; foldedDraft?: FoldedDraft } ;
  draftImage     : readonly ChatAttachment[]                                     ;
  failedDraft    : SendDraft | null                                              ;
  imageReading   : boolean                                                       ;
  hasDraft       : boolean                                                       ;
}

const initialView: DraftView = {
  promptSnapshot : { text: "", revision: 0 } ,
  draftImage     : []                        ,
  failedDraft    : null                      ,
  imageReading   : false                     ,
  hasDraft       : false                     ,
};

type SavedDraft = Pick<ConversationReadingState, "draft" | "foldedDraft" | "image">;

/** 입력 직후 같은 이벤트에서 전송해도 최신 원문을 읽을 수 있도록 동기적으로 보관한다. */
export function createChatDraft(render: (view: DraftView) => void) {
  let view               = initialView                           ;
  let current: SendDraft = { text: "", images: view.draftImage } ;

  function update(change: Partial<DraftView>) {
    view = { ...view, ...change, hasDraft: current.text.length > 0 || current.images.length > 0 };
    render(view);
  }

  // ── 직접 입력과 외부 변경 ────────────────────────────────

  /** 직접 입력 중에는 한글 조합과 커서를 유지하도록 입력창의 snapshot을 교체하지 않는다. */
  function edit(text: string, folded?: FoldedDraft) {
    current = { text, folded, images: current.images };
    if (view.hasDraft !== (text.length > 0 || current.images.length > 0)) update({});
  }

  /** 전송·복구·대화 전환처럼 입력창 전체를 바꿀 때만 새 revision을 발행한다. */
  function write(draft: SendDraft) {
    current = draft;
    update({
      draftImage: draft.images,
      promptSnapshot: { text: draft.text, foldedDraft: draft.folded, revision: view.promptSnapshot.revision + 1 },
    });
  }

  function setPrompt(text: string) {
    write({ text, images: current.images });
  }

  function quote(value: string): number | null {
    return append(draftWithQuote(current.text, value));
  }

  function appendWorkDraft(value: string): number | null {
    return append(current.text ? current.text + "\n\n" + value : value);
  }

  function append(next: string): number | null {
    const { text, folded, images } = current;
    if (next.length > MAX_PROMPT_CHARS) return null;

    // 접힌 본문은 그대로 두고 새 내용만 표시 문자열에 덧붙인다.
    const display    = folded ? folded.text + next.slice(text.length) : next ;
    const nextFolded = folded ? { ...folded, text: display } : undefined     ;

    write({
      text   : next       ,
      images              ,
      folded : nextFolded ,
    });
    return display.length;
  }

  function save(): SavedDraft {
    return { draft: current.text, foldedDraft: current.folded, image: current.images };
  }

  function restore(saved: SavedDraft) {
    write({ text: saved.draft, folded: saved.foldedDraft, images: saved.image ?? [] });
  }

  // ── 첨부 추가와 제거 ─────────────────────────────────────

  function setImages(images: readonly ChatAttachment[]) {
    current = { ...current, images };
    update({ draftImage: images });
  }

  async function attach(file: File, isCurrent: () => boolean, thumbnailFor = createChatThumbnail) {
    if (view.imageReading) return false;
    update({ imageReading: true });
    try {
      const thumbnail = await thumbnailFor(file);
      if (!isCurrent()) return false;
      // 기다리는 동안 삭제한 첨부를 되살리지 않도록 최신 목록에 추가한다.
      setImages([...current.images, { id: crypto.randomUUID(), file, thumbnail }]);
      return true;
    } finally {
      update({ imageReading: false });
    }
  }

  function removeImage(index: number) {
    setImages(current.images.filter((_, position) => position !== index));
  }

  // ── 실패한 요청과 새 입력의 충돌 처리 ───────────────────

  function occupied() {
    return view.hasDraft || view.imageReading;
  }

  function recover(draft: SendDraft) {
    if (occupied()) update({ failedDraft: draft });
    else write(draft);
  }

  function restoreFailed() {
    if (!view.failedDraft || occupied()) return false;
    const draft = view.failedDraft;
    view = { ...view, failedDraft: null };
    write(draft);
    return true;
  }

  return {
    edit, write, setPrompt, quote, appendWorkDraft, save, restore,
    attach, removeImage, recover, restoreFailed,
    read          : () => current                                        ,
    blocked       : () => view.imageReading || view.failedDraft !== null ,
    discardFailed : () => update({ failedDraft: null })                  ,
  };
}

export type SendComposer = Pick<ReturnType<typeof createChatDraft>, "read" | "write" | "blocked" | "recover">;

// ── 원본 이미지 전송 준비 ──────────────────────────────────

export function readAttachmentDataUrl(file: File): Promise<string> {
  const reader = new FileReader();
  return new Promise((resolve, reject) => {
    reader.onload = () =>
      typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("이미지 데이터 없음"));
    reader.onerror = () => reject(reader.error);
    reader.onabort = () => reject(new Error("이미지 읽기 중단"));
    reader.readAsDataURL(file);
  });
}
