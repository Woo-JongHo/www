/**
 * 대화 하단 추적, 과거 내용 읽기와 패널 폭 변경 시 본문 위치 보정을 맡는다.
 *
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import      {
              useCallback            ,
              useEffect              ,
              useLayoutEffect        ,
              useRef                 ,
              useState
                                       } from "react"            ;
import type { RefObject                } from "react"            ;
import type { ConversationReadingState } from "../model/chat-state" ;
import type { ScopedAppEvent           } from "../../contracts/model/events"     ;

export type ScrollPosition = Pick<ConversationReadingState, "scrollTop" | "followTail" | "newContent">;

export interface ScrollInput {
  active             : boolean                   ;
  chatVisible        : boolean                   ;
  switchingRef       : RefObject<boolean>        ;
  events             : readonly ScopedAppEvent[] ;
  chatNavigationOpen : boolean                   ;
  chatAgentOpen      : boolean                   ;
}

export function useScroll(input: ScrollInput, currentKey: string, save: (position: ScrollPosition) => void) {
  const { active, chatVisible, switchingRef, events, chatNavigationOpen, chatAgentOpen } = input;
  const transcriptRef     = useRef<HTMLDivElement>(null)                                                    ;
  const panelScrollAnchor = useRef<{ node: HTMLElement; caret: Range | null; offset: number } | null>(null) ;

  const transcriptScrollTop = useRef(0)                   ;
  const followTail          = useRef(true)                ;
  const automaticScrollTop  = useRef<number | null>(null) ;
  const [readingEarlier , setReadingEarlier   ] = useState(false);
  const [newContent     , setNewContentVisible] = useState(false);
  const newContentRef = useRef(false);
  const setNewContent = useCallback((value: boolean) => {
    newContentRef.current = value;
    setNewContentVisible(value);
  }, []);

  function position(scrollTop = transcriptScrollTop.current): ScrollPosition {
    return { scrollTop, followTail: followTail.current, newContent: newContentRef.current };
  }

  function restorePosition(saved: ScrollPosition) {
    automaticScrollTop.current  = null             ;
    transcriptScrollTop.current = saved.scrollTop  ;
    followTail.current          = saved.followTail ;
    setReadingEarlier(!saved.followTail);
    setNewContent(saved.newContent);
  }

  function rememberTranscript() {
    const transcript = transcriptRef.current;
    if (transcript) {
      const saved = position(transcript.scrollTop);
      const atTail = transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop <= 1;
      restorePosition({ ...saved, followTail: saved.followTail && atTail });
    }
  }

  const revealCommand = (id: string) => {
    const cardSelector = `[data-command-id="${CSS.escape(id)}"]`;
    requestAnimationFrame(() => {
      const card    = transcriptRef.current?.querySelector<HTMLElement>(cardSelector) ;
      const process = card?.closest("details")                                        ;
      if (process instanceof HTMLDetailsElement) process.open = true;
      card?.querySelector<HTMLButtonElement>('.command-heading[aria-expanded="false"]')?.click();
      requestAnimationFrame(() => {
        const output = card?.querySelector<HTMLElement>('[data-testid="command-preview"]');
        output?.scrollIntoView({ block: "nearest" });
        output?.focus({ preventScroll: true });
      });
    });
  };

  const scrollToTranscriptTail = (element: HTMLDivElement) => {
    element.scrollTop = element.scrollHeight;
    automaticScrollTop.current = element.scrollTop;
  };

  const handleTranscriptScroll = (element: HTMLDivElement) => {
    if (!active || !chatVisible || switchingRef.current) return;
    transcriptScrollTop.current = element.scrollTop;
    // 요청 카드가 교체될 때 브라우저가 앞서 지정한 위치를 뒤늦게 알릴 수 있다.
    if (followTail.current && automaticScrollTop.current === element.scrollTop) return;
    automaticScrollTop.current = null;
    followTail.current = element.scrollHeight - element.scrollTop - element.clientHeight < 48;
    setReadingEarlier(!followTail.current);
    if (followTail.current) setNewContent(false);
    save(position());
  };

  function capturePanelAnchor() {
    const transcript = transcriptRef.current;
    if (transcript && !followTail.current) {
      const top = transcript.getBoundingClientRect().top;
      const item = Array.from(transcript.querySelectorAll<HTMLElement>(".chat-flow-item"))
        .find(row => row.getBoundingClientRect().bottom > top);
      const node = item && (Array.from(item.querySelectorAll<HTMLElement>("p, pre, li, h1, h2, h3, h4, h5, h6, tr"))
        .find(block => block.getBoundingClientRect().bottom > top) ?? item);
      if (node) {
        const bounds = node.getBoundingClientRect()                                                     ;
        const caret  = bounds.top < top ? document.caretRangeFromPoint(bounds.left + 2, top + 2) : null ;

        const textPosition = caret && caret.startContainer.nodeType === Node.TEXT_NODE && node.contains(caret.startContainer) && caret.getClientRects().length ? caret : null;
        panelScrollAnchor.current = { node, caret: textPosition, offset: (textPosition?.getBoundingClientRect() ?? bounds).top - top };
      }
    }
  };

  useLayoutEffect(() => {
    const anchor = panelScrollAnchor.current;
    panelScrollAnchor.current = null;
    const transcript = transcriptRef.current;
    if (!anchor || !transcript?.contains(anchor.node)) return;
    const bounds = anchor.caret?.getClientRects().length
      ? anchor.caret.getBoundingClientRect()
      : anchor.node.getBoundingClientRect();
    transcript.scrollTop += bounds.top - transcript.getBoundingClientRect().top - anchor.offset;
    transcriptScrollTop.current = transcript.scrollTop;
  }, [chatNavigationOpen, chatAgentOpen]);

  const resumeTranscriptTail = () => {
    followTail.current = true;
    setReadingEarlier(false);
    const element = transcriptRef.current;
    if (element) {
      scrollToTranscriptTail(element);
      transcriptScrollTop.current = element.scrollTop;
    }
    setNewContent(false);
    save(position());
  };

  useLayoutEffect(() => {
    const element = transcriptRef.current;
    if (element && active && chatVisible && !followTail.current) element.scrollTop = transcriptScrollTop.current;
  }, [currentKey, chatVisible, active]);

  useEffect(() => {
    const element = transcriptRef.current;
    if (!element || !active || !chatVisible || !followTail.current) return;
    scrollToTranscriptTail(element);
    setNewContent(false);
  }, [events, chatVisible, active]);

  useEffect(() => {
    const element = transcriptRef.current;
    if (!element || !active || !chatVisible) return;
    const resize = new ResizeObserver(() => {
      if (followTail.current) scrollToTranscriptTail(element);
    });
    resize.observe(element);
    for (const child of element.children) resize.observe(child);
    return () => resize.disconnect();
  }, [chatVisible, active]);

  // 최초 구독이 보관한 함수에서도 현재 읽기 위치를 확인한다.
  const isFollowing    = () => followTail.current  ;
  const markNewContent = () => setNewContent(true) ;

  return {
    transcriptRef          ,
    readingEarlier         ,
    newContent             ,
    position               ,
    restorePosition        ,
    capturePanelAnchor     ,
    rememberTranscript     ,
    revealCommand          ,
    handleTranscriptScroll ,
    resumeTranscriptTail   ,
    isFollowing            ,
    markNewContent         ,
  };
}
