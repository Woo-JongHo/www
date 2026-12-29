/**
 * 불러온 대화를 검색하고 선택·새로고침·이전 페이지 요청을 전달한다.
 *
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useRef } from "react";
import type { ConversationSummary } from "../contracts/model/conversation";
import { LineIcon } from "./line-icon";

export interface ConversationListProps {
  hidden           : boolean                        ;
  items            : readonly ConversationSummary[] ;
  threadId         : string | null                  ;
  search           : string                         ;
  loading          : boolean                        ;
  error            : string                         ;
  hasMore          : boolean                        ;
  selectionBlocked : boolean                        ;
  switching        : boolean                        ;
  onSearch (text: string          ): void;
  onSelect (id: string | null     ): void;
  onRefresh(mode: "reset" | "more"): void;
}

export function ConversationList(props: ConversationListProps) {
  const {
    items            ,
    search           ,
    loading          ,
    error            ,
    selectionBlocked ,
    onSelect         ,
    onRefresh        ,
  } = props;

  const busy = loading || props.switching;

  // 검색은 불러온 페이지만 대상으로 한다. 결과가 없어도 이전 페이지를 요청할 수 있다.
  const query = search.trim().toLocaleLowerCase("ko-KR");
  const matches = query
    ? items.filter(item => `${item.title} ${item.preview}`.toLocaleLowerCase("ko-KR").includes(query))
    : items;

  const loaded = !loading && !error;
  const empty = loaded && items.length === 0;
  const noMatch = loaded && items.length > 0 && matches.length === 0;

  const heading = { selectionBlocked, onSelect }                                                           ;
  const filter  = { search, onSearch: props.onSearch }                                                     ;
  const count   = query ? `${matches.length} / ${items.length}` : String(items.length);
  const results = { matches, threadId: props.threadId, switching: props.switching, selectionBlocked, onSelect, error, empty, noMatch };
  const more    = { visible: props.hasMore, busy, onRefresh }                                              ;

  return (
    <section
      className  = "chat-conversations"
      aria-label = "저장된 대화"
      hidden     = {props.hidden}
    >
      <div className="chat-conversation-heading">
        <strong>저장된 대화 <span role="status">{loading ? "불러오는 중…" : count}</span></strong>
        <ConversationHeading {...heading}/>
      </div>
      <div className="chat-list-tools">
        <ConversationSearch {...filter}/>
        <button
          type="button" disabled={busy} onClick={() => onRefresh("reset")}
          aria-label="대화 목록 새로고침" title="대화 목록 새로고침"
        >
          <LineIcon kind="refresh"/>
        </button>
      </div>
      <ConversationResults      {...results} />
      <LoadEarlierConversations {...more}    />
    </section>
  );
}

type HeadingProps = Pick<ConversationListProps, "selectionBlocked" | "onSelect"> ;
type SearchProps  = Pick<ConversationListProps, "search" | "onSearch">           ;
type RefreshProps = Pick<ConversationListProps, "onRefresh"> & { busy: boolean } ;

interface ResultsProps extends HeadingProps {
  switching: boolean;
  matches  : readonly ConversationSummary[] ;
  threadId : string | null                  ;
  error    : string                         ;
  empty    : boolean                        ;
  noMatch  : boolean                        ;
}

function ConversationHeading({ selectionBlocked, onSelect }: HeadingProps) {
  return (
      <button
        type        = "button"
        data-testid = "new-conversation"
        disabled    = {selectionBlocked}
        onClick     = {() => onSelect(null)}
      >
        <LineIcon kind="compose"/>새 대화
      </button>
  );
}

function ConversationSearch({ search, onSearch }: SearchProps) {
  const input = useRef<HTMLInputElement>(null);
  const clear = () => {
    onSearch("");
    input.current?.focus();
  };

  return (
    <div className="chat-search">
      <LineIcon kind="search"/>
      <input
        ref         = {input}
        aria-label  = "불러온 대화 검색"
        data-testid = "conversation-search"
        value       = {search}
        onChange    = {event => onSearch(event.target.value)}
        onKeyDown   = {event => {
          if (event.key !== "Escape" || !search || event.nativeEvent.isComposing) return;
          event.stopPropagation();
          clear();
        }}
        placeholder = "불러온 대화 검색"
      />
      {search && <button type="button" aria-label="검색어 지우기" title="검색어 지우기 (Esc)" onClick={clear}>
        <LineIcon kind="close"/>
      </button>}
    </div>
  );
}

function ConversationResults(props: ResultsProps) {
  const { matches, threadId, selectionBlocked, onSelect, error, empty, noMatch } = props;
  return (
    <>
      {error && <div role="status" className="chat-list-error">{error}</div>}
      <div className="chat-conversation-list" data-testid="conversation-list">
        {matches.map(item => (
          <ConversationRow
            key      = {item.id             }
            item     = {item                }
            current  = {item.id === threadId}
            disabled = {selectionBlocked && (item.id !== threadId || props.switching)}
            onSelect = {onSelect            }
          />
        ))}
      </div>
      {empty && <p className="muted">이 작업 폴더에 저장된 대화가 없습니다.</p>}
      {noMatch && <p className="muted">불러온 대화 중 일치하는 항목이 없습니다.</p>}
    </>
  );
}

function LoadEarlierConversations({ visible, busy, onRefresh }: RefreshProps & { visible: boolean }) {
  if (!visible) return null;
  return (
    <button
      type        = "button"
      className   = "chat-load-more"
      data-testid = "load-more-conversations"
      disabled    = {busy}
      onClick     = {() => onRefresh("more")}
    >
      이전 대화 더 불러오기
    </button>
  );
}

interface ConversationRowProps {
  item     : ConversationSummary ;
  current  : boolean             ;
  disabled : boolean             ;
  onSelect(id: string): void;
}

function ConversationRow({ item, current, disabled, onSelect }: ConversationRowProps) {
  const date = item.updatedAt === null ? null : new Date(item.updatedAt * 1000);
  const label = item.title || item.preview || "제목 없는 대화";
  return (
    <button
      type           = "button"
      data-testid    = "conversation-item"
      data-thread-id = {item.id                    }
      title          = {label}
      className      = {current ? "is-current" : ""}
      aria-current   = {current || undefined       }
      disabled       = {disabled                   }
      onClick        = {() => onSelect(item.id)    }
    >
      <strong>{label}</strong>
      {date && Number.isFinite(date.getTime()) && (
        <time dateTime={date.toISOString()} title={date.toLocaleString("ko-KR")}>
          {date.getMonth() + 1}/{date.getDate()}
        </time>
      )}
      {item.preview && item.preview !== label && <span className="conversation-preview">{item.preview}</span>}
    </button>
  );
}
