/**
 * 대화 기록 표시
 *
 * 전송 대기 중인 질문, 저장된 대화와 실시간 작업, 턴 결과를 시간순으로 표시한다.
 * 같은 턴의 연속된 작업만 묶고, 승인 요청과 최종 답변은 독립된 행으로 남긴다.
 * 스크롤과 최종 답변으로 이동할 때의 포커스는 화면이 관리한다.
 *
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import      { memo, useMemo                                                         } from "react"                ;
import type { ReactNode                                                             } from "react"                ;
import type { AgentOverviewProjection                                               } from "../../activity/model/agent-overview" ;
import      { ChatMessage                                                           } from "../renderer/chat-message"   ;
import      { ChatDetails, ChatRowMemoryContext, CommandExpansion, useChatRowToggle } from "../renderer/chat-row-state" ;
import type { ChatRowMemory                                                         } from "../renderer/chat-row-state" ;
import      { conversationKey                                                       } from "../model/chat-state"     ;
import      { CommandView                                                           } from "../renderer/command-card"   ;
import      { executionResultCounts, hasUnresolvedApproval, MAX_OUTPUT_CODE_UNITS,  } from "../model/projection"     ;
import type { Block, ProcessBlock, Projection                                       } from "../model/projection"     ;
import type { AppEvent, TurnState                                                   } from "../../contracts/model/events"         ;
import      { transcriptProcessRows                                                 } from "./rows"               ;
import type { TurnResult                                                            } from "./rows"               ;
import      { preparationTrace, workTimes                                           } from "./timing"             ;

interface TranscriptActions {
  decide(id: string | number, decision: string, approvalToken: string | null): void;
  quote(text: string): void;
}

type TranscriptOverview = Pick<AgentOverviewProjection, "current" | "threadId" | "turnResultIssues" | "subagentResultIssue">;

export interface RowProps extends TranscriptActions {
  turnTests?: { eligible: ReadonlySet<string>; open(turnId: string, trigger: HTMLButtonElement): void };
  projection    : Projection          ;
  events        : readonly AppEvent[] ;
  agentOverview : TranscriptOverview  ;
  currentKey    : string              ;
  visibleTurnId : string | null       ;
  working       : boolean             ;
  finalAnswer?  : Block               ;
  answerId      : string              ;
}

interface TranscriptViewProps {
  history     : Pick<Projection, "historyTruncated" | "historyGaps" | "historyNextCursor" | "historyReload" | "viewingOlder"> ;
  content     : Omit<TranscriptContentProps, "children">          ;
  pending     : { text: string | null; blocks: readonly Block[] } ;
  body        : TranscriptBodyProps                               ;
  preparation : { events: readonly AppEvent[]; sinceSeq: number } ;
  status      : CurrentTurnProps                                  ;
}

// ── 대화 기록 표시 순서 ────────────────────────────────────

export function TranscriptView(props: TranscriptViewProps) {
  const { history, content, pending, body, preparation, status } = props;

  return (
    <>
      <HistoryWarning {...history} />

      <TranscriptContent {...content}>
        <PendingRequest    {...pending}     />
        <TranscriptBody    {...body}        />
        <NativePreparation {...preparation} />
        <CurrentTurnStatus {...status}      />
      </TranscriptContent>
    </>
  );
}

// ── 대화 영역과 안내 문구 ──────────────────────────────────

export function HistoryWarning({ historyTruncated, historyGaps, historyNextCursor, historyReload, viewingOlder }: Pick<Projection, "historyTruncated" | "historyGaps" | "historyNextCursor" | "historyReload" | "viewingOlder">) {
  if (!historyTruncated) return null;
  const unloaded = historyGaps.filter(gap => gap.reason === "not_loaded").map(gap => gap.turnId);
  const omitted = historyGaps.filter(gap => gap.reason === "source_omitted").map(gap => gap.turnId);
  return <div className="history-warning">
    {unloaded.length > 0 && <p>아직 불러오지 못한 이력이 있습니다: {unloaded.join(", ")}</p>}
    {omitted.length > 0 && <p>원본이 제공하지 않은 이력이 있습니다: {omitted.join(", ")}</p>}
    {historyNextCursor !== null && <p>앞선 이력은 이전 페이지에서 조회할 수 있습니다.</p>}
    {viewingOlder && <p>이전 한 페이지와 최신 구간을 함께 표시 중입니다.</p>}
    {historyReload && <p>실시간 표시 범위를 넘어 최신 이력을 다시 불러올 수 있습니다.</p>}
    {historyGaps.length === 0 && historyNextCursor === null && !viewingOlder && !historyReload && <p>원본 이력의 일부를 복원할 수 없습니다.</p>}
  </div>;
}

interface TranscriptContentProps {
  currentKey : string        ;
  memory     : ChatRowMemory ;
  active     : boolean       ;
  children   : ReactNode     ;
}

/** 대화를 옮길 때 펼침 상태와 단축키의 적용 대상을 함께 전환한다. */
function TranscriptContent({ currentKey, memory, active, children }: TranscriptContentProps) {
  return <div className="transcript-content">
    <ChatRowMemoryContext.Provider value={memory}>
      <CommandExpansion key={currentKey} memory={memory} active={active}>
        {children}
      </CommandExpansion>
    </ChatRowMemoryContext.Provider>
  </div>;
}

function PendingRequest({ text, blocks }: TranscriptViewProps["pending"]) {
  if (!text) return null;
  // 같은 질문의 전송 행이 도착하면 임시 질문을 숨긴다.
  if (blocks.some(block => block.kind === "user" && block.state === "sending" && block.text === text)) return null;

  return <div className="chat-flow-item">
    <div className="user request-sending" data-testid="pending-user-request">
      <span className="chat-role chat-role-question">내 질문</span>
      <div>{text}</div>
      <span className="muted">요청을 보내는 중</span>
    </div>
  </div>;
}

interface TranscriptBodyProps {
  rows      : RowProps               ;
  anchors   : GroupedRows["anchors"] ;
  switching : boolean                ;
  empty     : boolean                ;
}

function TranscriptBody({ rows, anchors, switching, empty }: TranscriptBodyProps) {
  if (empty) return <EmptyTranscript switching={switching}/>;
  return <TranscriptRows {...rows} anchors={anchors}/>;
}

function EmptyTranscript({ switching }: { switching: boolean }) {
  return <div className="empty">
    {switching ? "대화를 불러오는 중입니다." : "작업 폴더를 확인하고 메시지를 입력하거나 저장된 대화를 여세요."}
  </div>;
}

// ── 행별 표시와 펼침 상태 ──────────────────────────────────

type GroupedRows = RowProps & { anchors: ReadonlyMap<Block, TurnResult> };

/** 입력창이나 패널만 바뀔 때는 긴 대화의 행을 다시 만들지 않는다. */
const TranscriptRows = memo(function TranscriptRows(props: GroupedRows) {
  const {
    projection    ,
    events        ,
    agentOverview ,
    anchors       ,
    currentKey    ,
    finalAnswer   ,
    answerId      ,
    decide        ,
    quote
  } = props;

  const groups = useMemo(
    () => transcriptProcessRows(projection.blocks),
    [projection.blocks]
  );
  const times = useMemo(() => workTimes(events), [events]);

  const shownTimes = new Set<string>()                                                                                ;
  const isCurrent  = (block: Block) => block.turnId === props.visibleTurnId && block.threadId === projection.threadId ;
  const renderBlock = (block: Block) => block.kind === "command"
    ? <MemoCommandView {...block}/>
    : <MemoBlockView block={block} decide={decide} quote={quote}/>;

  return groups.map(({ block, process }) => {
    // 승인 요청으로 한 턴이 여러 묶음으로 나뉘어도 작업 시간은 한 번만 표시한다.
    const turn    = process && block.threadId && block.turnId ? conversationKey(block.threadId, block.turnId) : null ;
    const elapsed = turn && !shownTimes.has(turn) ? times.get(turn) : undefined                                      ;
    if (elapsed && turn) shownTimes.add(turn);

    const anchor = process?.find(item => anchors.has(item)) ?? block ;
    const result = anchors.get(anchor)                               ;
    const issues = anchor.threadId === agentOverview.threadId && anchor.turnId
      ? agentOverview.turnResultIssues.get(anchor.turnId) : undefined;
    const answerTarget = block === finalAnswer
      ? { id: answerId, tabIndex: -1, role: "group", "aria-label": "Codex 최종 답변" }
      : undefined;

    return <div className="chat-flow-item" key={currentKey + ":" + blockKey(block)} {...answerTarget}>
      {process
        ? <TurnProcess blocks={process} memoryKey={"process:" + blockKey(block)} live={props.working && isCurrent(block)} elapsed={elapsed}>
            {process.map(item => <div className="chat-flow-item" key={blockKey(item)}>{renderBlock(item)}</div>)}
          </TurnProcess>
        : renderBlock(block)}
      {result && <TurnStatus blocks={result.blocks} turn={result.turn} current={isCurrent(anchor)}
        authenticationFailed={isCurrent(anchor) && projection.authenticationFailed}
        subagentIssue={issues?.subagentIssue} mcpToolFailures={issues?.mcpToolFailures}/>}
      {result?.turn === "completed" && anchor.turnId && anchor.threadId === projection.threadId
        && !(props.working && isCurrent(anchor)) && props.turnTests?.eligible.has(anchor.turnId)
        && <button type="button" className="secondary" data-testid="turn-test" data-turn={anchor.turnId}
          onClick={event => props.turnTests?.open(anchor.turnId!, event.currentTarget)}>관측 테스트 보기</button>}
    </div>;
  });
});

function blockKey(block: Block): string {
  if (block.kind === "approval") return block.id;
  return `${block.kind}-${block.id}`;
}

function fileStatus(block: Extract<Block, { kind: "files" }>): string {
  if (block.running               ) return "진행 중";
  if (block.status === "completed") return "완료";
  if (block.status === "failed"   ) return "실패";
  if (block.status === "declined" ) return "거절";
  return "결과 미확인";
}

// 명령 블록은 모두 스칼라 필드다. React의 얕은 비교로 출력 전체의 직렬화를 피한다.
const MemoCommandView = memo((block: Extract<Block, { kind: "command" }>) => <CommandView block={block}/>);

const MemoBlockView = memo(BlockView, (previous, next) =>
  previous.decide === next.decide && previous.quote === next.quote &&
  (previous.block === next.block || JSON.stringify(previous.block) === JSON.stringify(next.block)));

// ── 질문·공개 설명·답변·파일·승인 카드 ────────────────────

function requestStatus(block: Extract<Block, { kind: "user" }>) {
  if (block.steerStatus === "pending"  ) return "추가 지시 · 전송 중";
  if (block.steerStatus === "accepted" ) return "추가 지시 · 접수됨 · 반영 여부는 후속 행동에서 확인";
  if (block.steerStatus === "uncertain") return "추가 지시 · 접수 여부 미확인 · " + (block.error ?? "다시 보내기 전 결과를 확인하세요");
  if (block.steerStatus === "failed"   ) return "추가 지시 · 전송 실패 · " + (block.error ?? "원인 미확인");
  if (block.state === "sending"        ) return "요청을 보내는 중";
  if (block.state === "accepted"       ) return "요청을 받았습니다";
  return "요청을 보내지 못했습니다 · " + (block.error ?? "원인 미확인");
}

function BlockView({ block, decide, quote }: TranscriptActions & { block: Exclude<Block, { kind: "command" }> }) {
  if (block.kind === "user"       ) {
    return <div className={`user request-${block.state}`} data-testid="user-request">
      <span className="chat-role chat-role-question">내 질문</span>
      <div>{block.text}</div>
      <span className="muted">{requestStatus(block)}</span>
    </div>;
  }
  if (block.kind === "explanation") {
    if (!block.text) return null;
    const label = block.source === "reasoningSummary" ? "Thinking" : block.source === "commentary" ? "진행 설명" : "공개 계획"                            ;
    const title = block.source === "reasoningSummary" ? "Native 공개 추론 요약" : block.source === "commentary" ? "Native 공개 설명" : "Native 공개 계획" ;
    return <section aria-label={title} className={`explanation explanation-${block.source} ${block.streaming ? "streaming" : ""}`} data-testid="public-explanation">
      <div className="explanation-heading"><span>{label}</span><span>{block.streaming ? "작성 중" : "공개됨"}</span></div>
      <ChatMessage text={block.text} streaming={block.streaming} label={label}/>
      {block.summaryTruncated && <div className="muted">
        공개 요약은 앞 {MAX_OUTPUT_CODE_UNITS.toLocaleString("ko-KR")} UTF-16 코드 단위까지만 표시합니다. 나머지는 생략됐습니다.
      </div>}
    </section>;
  }
  if (block.kind === "answer"     ) {
    return <section className={`agent final-answer ${block.streaming ? "streaming" : ""}`} aria-label="Codex 답변">
      <div className="final-answer-heading">
        <span className="chat-role chat-role-answer">Codex 답변</span>
        <span>{block.streaming ? "응답 작성 중" : "최종 답변"}</span>
      </div>
      <ChatMessage text={block.text} streaming={block.streaming} onQuote={quote}/>
    </section>;
  }
  if (block.kind === "files"      ) {
    return <div className={`files item-${block.status}`} data-testid="file-change">
      <div>파일 변경 · {fileStatus(block)}</div>
      {block.changes.length ? block.changes.map(change =>
        <ChatDetails key={change.path} memoryKey={`${block.id}:${change.path}`}>
          <summary>{change.path}</summary>
          {change.diff === null
            ? <div className="muted">변경 내용 미제공</div>
            : <pre data-testid="file-diff">{change.diff || "제공된 변경 내용이 비어 있습니다."}</pre>}
          {change.truncated && <div className="muted">
            변경 내용의 최근 {MAX_OUTPUT_CODE_UNITS.toLocaleString("ko-KR")} UTF-16 코드 단위만 보관합니다. 앞부분은 복원할 수 없습니다.
          </div>}
        </ChatDetails>) : "파일 정보 미제공"}
    </div>;
  }
  return <ApprovalCard block={block} decide={decide}/>;
}

type ApprovalBlock = Extract<Block, { kind: "approval" }>;

function approvalStatus(block: ApprovalBlock, canDecide: boolean) {
  if (!block.supported                   ) return "지원하지 않는 요청";
  if (block.state === "open" && canDecide) return "승인 필요";
  if (block.state === "responding"       ) return "응답 전송 중";
  if (block.resolvedByServer             ) return "승인 요청 종료";
  if (block.state === "responded"        ) return "응답 전송됨";
  return "응답 결과 미확인";
}

function ApprovalCard({ block, decide }: { block: ApprovalBlock; decide: TranscriptActions["decide"] }) {
  const token     = typeof block.approvalToken === "string" ? block.approvalToken : null ;
  const canDecide = block.supported && block.open && token !== null                      ;
  return <div className={`approval ${block.open ? "open" : ""}`} data-testid="approval-card">
    <div className="ahead">{approvalStatus(block, canDecide)}</div>
    <div className="abody">
      {block.summary}
      {block.resolvedByServer && <p>승인 요청이 더 이상 활성 상태가 아닙니다. 작업 상태를 확인하고 필요하면 다시 요청해 주세요.</p>}
    </div>
    {canDecide && <div className="aact">
      <button data-decision="accept"           onClick={() => decide(block.requestId, "accept"          , token)}>허용</button>
      <button data-decision="acceptForSession" onClick={() => decide(block.requestId, "acceptForSession", token)}>세션 허용</button>
      <button data-decision="decline"          onClick={() => decide(block.requestId, "decline"         , token)}>거절</button>
      <button data-decision="cancel"           onClick={() => decide(block.requestId, "cancel"          , token)}>중단</button>
    </div>}
  </div>;
}

// ── 작업 과정과 턴 상태 ───────────────────────────────────

function TurnProcess({ blocks, memoryKey, live, elapsed, children }: {
  blocks    : readonly ProcessBlock[] ;
  memoryKey : string                  ;
  live      : boolean                 ;
  elapsed?  : string                  ;
  children  : ReactNode               ;
}) {
  const [open, setOpen, hasPreference] = useChatRowToggle(memoryKey, false);
  const expanded = hasPreference ? open : live;

  const progress = blocks.filter(block => block.kind === "explanation" && block.source === "commentary" && block.text.trim()).at(-1);

  const reasoningBlocks = blocks.filter((block): block is Extract<ProcessBlock, { kind: "explanation" }> =>
    block.kind === "explanation" && block.source === "reasoningSummary");
  const latestReasoning = reasoningBlocks.at(-1);

  const fragments = reasoningBlocks.filter(block => block.summaryItemId === latestReasoning?.summaryItemId);
  // 승인 등으로 작업 과정이 나뉘면 각 구간에서 도착한 조각만 미리 본다.
  const completeSummary      = latestReasoning?.summarySpanCount === fragments.length ? latestReasoning.summaryText : undefined ;
  const hasReceivedFragments = completeSummary === undefined && fragments.some(block => block.summaryReceived !== undefined)    ;
  const reasoningText = completeSummary ?? fragments.map((block, index) => {
    const text = block.summaryReceived ?? block.text;
    return index && block.summaryPartStart ? "\n\n" + text : text;
  }).join("");
  return <div className="turn-process" data-testid="turn-process" data-live={live || undefined}>
    <details open={expanded} onToggle={(event) => {
      if (event.currentTarget.open !== expanded) setOpen(event.currentTarget.open);
    }}>
      <summary>{elapsed ? `${elapsed} 작업함` : "작업 과정"}</summary>
      <div className="turn-process-items">{children}</div>
    </details>
    {progress?.kind === "explanation" && <p className="turn-process-preview turn-process-preview-commentary">{progress.text}</p>}
    {reasoningText && <p className="turn-process-preview" data-testid="public-summary-preview">
      <span className="muted">{hasReceivedFragments ? "Native 공개 추론 요약 수신 조각" : "Native 공개 추론 요약"} · </span>{reasoningText}
    </p>}
    {reasoningText && latestReasoning?.summaryTruncated && <p className="turn-process-preview muted" data-testid="public-summary-preview-truncated">
      공개 요약의 보관 한도를 넘어 일부 내용을 생략했습니다.
    </p>}
  </div>;
}

type CurrentTurnProps = Pick<RowProps, "agentOverview" | "visibleTurnId" | "projection">
  & { activeBlocks: readonly Block[] }
  & Pick<GroupedRows, "anchors">;

/** 기록에 이미 표시한 턴 결과는 맨 아래에 반복하지 않는다. */
function CurrentTurnStatus(props: CurrentTurnProps) {
  const { agentOverview, visibleTurnId, activeBlocks, projection, anchors } = props;
  for (const block of anchors.keys()) {
    if (block.turnId === visibleTurnId && block.threadId === projection.threadId) return null;
  }

  const subagentIssue = visibleTurnId !== null && agentOverview.current?.turnId === visibleTurnId
    ? agentOverview.subagentResultIssue : null;
  const failures = visibleTurnId === null ? 0 : agentOverview.turnResultIssues.get(visibleTurnId)?.mcpToolFailures;
  return <TurnStatus blocks={activeBlocks} turn={projection.turn} current
    authenticationFailed={projection.authenticationFailed} subagentIssue={subagentIssue} mcpToolFailures={failures}/>;
}

interface TurnStatusProps {
  blocks                : readonly Block[] ;
  turn                  : TurnState        ;
  current               : boolean          ;
  authenticationFailed? : boolean          ;
  subagentIssue?        : string | null    ;
  mcpToolFailures?      : number           ;
}

function TurnStatus({ blocks, turn, current, authenticationFailed = false, subagentIssue, mcpToolFailures = 0 }: TurnStatusProps) {
  if (!["completed", "interrupted", "failed", "unknown"].includes(turn)) return null;
  const counts = executionResultCounts(blocks);

  const hasAnswer = blocks.some((block) => block.kind === "answer" && !block.streaming && block.text.trim());
  const status = [...new Set([
    !hasAnswer ? "최종 답변을 받지 못했습니다." : "",
    turn === "interrupted" ? "턴이 중단되었습니다." : "",
    turn === "failed" ? authenticationFailed ? "Native 인증 실패가 관측되었습니다." : "요청이 실패했습니다." : "",
    turn === "unknown" ? "요청 결과를 확인하지 못했습니다." : "",
    counts.failed > 0 ? "관측된 실행 실패가 있습니다." : "",
    counts.declined > 0 ? "거절된 실행이 있습니다." : "",
    counts.unresolved > 0 ? "실행 결과를 확인하지 못했습니다." : "",
    hasUnresolvedApproval(blocks) ? "승인 상태를 확인해야 합니다." : "",
    mcpToolFailures > 0 ? "도구 실행 실패가 있습니다." : "",
    subagentIssue ?? "",
  ].filter(Boolean))];
  if (status.length === 0) return null;
  return <section className="turn-status" aria-label="턴 상태" data-testid="turn-status" data-current-turn={current || undefined} data-turn={turn}>
    {status.map((message) => <p key={message}>{message}</p>)}
  </section>;
}

// ── 요청 준비 시간 ─────────────────────────────────────────

function NativePreparation({ events, sinceSeq }: TranscriptViewProps["preparation"]) {
  const trace  = preparationTrace(events, sinceSeq) ;
  const latest = trace.at        (-1              ) ;
  if (!latest) return null;
  const labels: Record<string, string> = {
    request: "요청 준비", connect: "Native 연결", initialize: "Native 초기화",
    "thread/start": "새 대화 준비", "thread/read": "대화 읽기", "thread/resume": "대화 재개",
    "thread/turns/list": "대화 이력 확인", "turn/start": "요청 전달", "first-native": "첫 작업 소식 수신",
  };
  const stage = labels[latest.phase] ?? "요청 준비";

  const state = latest.status === "started" ? "진행 중" : latest.status === "failed" ? "실패" : latest.status === "cancelled" ? "취소" : "확인됨";
  return <section className="native-preparation" data-testid="native-preparation" aria-label="Native 요청 준비">
    <p role="status">앱 관측 · {stage} {state}</p>
    <details><summary>준비 시간 확인</summary><p className="muted">main 프로세스의 요청 시작부터 경과한 시간입니다. 첫 작업 소식 수신과 업무 완료는 다릅니다.</p>
      <ol>{trace.map((item, index) => <li key={index}>{labels[item.phase] ?? item.phase} · {item.status === "started" ? "시작" : item.status === "completed" ? "확인" : item.status === "failed" ? "실패" : "취소"} · {(item.elapsedMs / 1000).toFixed(2)}초</li>)}</ol>
    </details>
  </section>;
}
