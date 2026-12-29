/**
 * @moduleApi
 * @architecture arch.chat.messages.execution
 * @implements RESP-CHAT-MESSAGES-EXECUTION
 */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useChatRowToggle, useCommandCardToggle } from "./chat-row-state";
import { commandLogTokens, commandOutput, jsonTokens, shellTokens, type SyntaxToken } from "../model/command-preview";
import { MAX_OUTPUT_CODE_UNITS, type Block } from "../model/projection";
import { groupTestCases, unobservedTestCount, type TestCaseObservation, type TestCaseStatus, type TestObservation } from "../../platform/model/test-observation.mts";
import type { WorkVerification, WorkVerificationRun } from "../../contracts/model/dashboard";

type CommandBlock = Extract<Block, { kind: "command" }>;

const testStatusLabels = { passed: "통과", failed: "실패", skipped: "건너뜀", todo: "TODO" };
const testStatuses: readonly TestCaseStatus[] = ["passed", "failed", "skipped", "todo"];

function TestCaseRows({ cases }: { cases: TestCaseObservation[] }) {
  return <ul className="na-test-cases">{cases.map(({ name, status }, index) =>
    <li key={index} data-testid="observed-test-case" data-test-outcome={status}>
      <span>{name}</span><span className="na-test-status">{testStatusLabels[status]}</span>
    </li>
  )}</ul>;
}

function TestGroup({ group }: { group: ReturnType<typeof groupTestCases>[number] }) {
  const failures = group.cases.filter(result => result.status === "failed");
  const otherCases = group.cases.filter(result => result.status !== "failed");
  const conditions = [...new Set([...failures, ...otherCases.filter(result => result.status === "passed")]
    .map(result => result.name))];
  const preview = conditions.slice(0, 4).map(name => name.length > 120 ? `${name.slice(0, 119)}…` : name);
  return <details className="na-test-group" data-testid="observed-test-group" data-test-group={group.key}
    data-test-failed={failures.length > 0} open={failures.length > 0}>
    <summary>
      <strong>{group.name}</strong>
      <span className="na-test-counts">{testStatuses.map(status =>
        <span key={status} data-test-outcome={status}>{testStatusLabels[status]} {group.counts[status]}개</span>
      )}</span>
      <span className="na-test-conditions">확인한 조건 · {preview.length > 0 ? preview.join(" · ") : "실행된 사례 없음"}
        {conditions.length > preview.length && ` 외 ${conditions.length - preview.length}개`}
      </span>
    </summary>
    <TestCaseRows cases={[...failures, ...otherCases]}/>
  </details>;
}

function ObservedTestCases({ observation }: { observation: TestObservation }) {
  const { cases, omitted, summary } = observation;
  const unobserved = unobservedTestCount(observation);
  return <>
    {observation.partial && <p role="status" data-testid="observed-test-partial">실시간 출력과 완료 출력의 범위가 다릅니다. 확인된 사례만 표시하며 전체 결과는 원본 로그에서 확인해 주세요.</p>}
    {summary && <p className="na-test-counts" data-testid="observed-test-summary">
      {testStatuses.map(status => <span key={status} data-test-outcome={status}>{testStatusLabels[status]} {summary[status]}개</span>)}
      <span>전체 {summary.total}개</span>
    </p>}
    {groupTestCases(cases).map(group => <TestGroup key={group.key} group={group}/>)}
    {omitted > 0 && <p>보관 한도로 그룹 집계에서 생략된 사례 {omitted}개</p>}
    {unobserved > 0 && <p role="status" data-testid="observed-test-incomplete">
      개별 결과 {unobserved}개를 전달받은 출력에서 확인할 수 없습니다. 명령 출력의 전체 로그나 연결한 작업의 공식 검증 원문을 확인해 주세요.
    </p>}
    {!summary && cases.length === 0 && omitted === 0 && <p role="status" data-testid="observed-test-incomplete">
      테스트 실행 형식은 확인했지만 결과 항목을 전달받은 출력에서 확인할 수 없습니다. 명령 출력의 전체 로그나 연결한 작업의 공식 검증 원문을 확인해 주세요.
    </p>}
  </>;
}

export function ObservedTests({ commands, onOpenOutput }: {
  commands: readonly CommandBlock[];
  onOpenOutput: (id: string) => void;
}) {
  if (commands.length === 0) return null;
  return <section className="na-test-results" aria-label="테스트 결과" data-testid="observed-tests">
    <h3>테스트 결과</h3>
    <p>명령 출력에 기록된 결과</p>
    {commands.map(({ id, testObservation, running }) => {
      if (!testObservation?.recognized) return <p key={id} role="status" data-testid="observed-test-unavailable">
        {running ? "테스트 명령을 실행 중입니다." : "테스트 명령은 확인했지만 결과 출력은 수집되지 않았습니다. 전체 로그나 연결한 작업의 공식 검증 원문을 확인해 주세요."}
      </p>;
      return <div key={id} className="na-test-run">
        <ObservedTestCases observation={testObservation}/>
        <button type="button" className="na-test-output" onClick={() => onOpenOutput(id)}>명령 출력 보기</button>
      </div>;
    })}
  </section>;
}

type VerificationArtifactReader = (attemptId: string, path: string) => Promise<string>;
type ArtifactOutput = { state: "loading" | "error" } | { state: "loaded"; text: string };

function VerificationArtifact({ artifact, load }: { artifact: { path: string; available: boolean; kind: "generated" | "registered" | "report" }; load: () => Promise<string> }) {
  const contentId = useId();
  const [open, setOpen] = useState(false);
  const [output, setOutput] = useState<ArtifactOutput | null>(null);
  useEffect(() => {
    if (!open || !artifact.available) return;
    let active = true;
    let timer = 0;
    let deadline = 0;
    setOutput({ state: "loading" });
    const refresh = () => {
      let settled = false;
      const settle = (result: ArtifactOutput) => {
        if (!active || settled) return;
        settled = true;
        window.clearTimeout(deadline);
        setOutput(result);
        timer = window.setTimeout(refresh, 2_000);
      };
      deadline = window.setTimeout(() => settle({ state: "error" }), 8_000);
      void load().then(text => settle({ state: "loaded", text }), () => settle({ state: "error" }));
    };
    refresh();
    return () => {
      active = false;
      window.clearTimeout(timer);
      window.clearTimeout(deadline);
    };
  }, [open, artifact.available, load]);
  const label = artifact.kind === "report" ? "작업 검증 기록" : artifact.kind === "registered" ? "등록 자료" : "실행 원문";
  if (!artifact.available) return <p><code>{artifact.path}</code> · {label} 접근 불가</p>;
  const toggle = () => {
    setOutput(open ? null : { state: "loading" });
    setOpen(!open);
  };
  return <div>
    <button type="button" className="na-test-output" data-testid={artifact.kind === "report" ? "work-verification-report" : artifact.kind === "registered" ? "work-verification-registered" : "work-verification-artifact"}
      data-artifact-path={artifact.path} aria-expanded={open} aria-controls={contentId} onClick={toggle}>
      {label} {open ? "접기" : "보기"} · {artifact.path}
    </button>
    <div id={contentId} hidden={!open}>
      {output?.state === "loading" && <p role="status">{label}을 읽는 중입니다.</p>}
      {output?.state === "error" && <p role="status">{label}을 확인할 수 없습니다.</p>}
      {output?.state === "loaded" && <pre className="work-verification-artifact-text"
        data-testid="work-verification-artifact-text" aria-label={label} tabIndex={0}>{output.text || "내용이 비어 있습니다."}</pre>}
    </div>
  </div>;
}

const verificationTestSources = {
  "process-output": "검증 프로세스 출력",
  "registered-artifact": "등록한 로그",
} as const;

function VerificationRun({ run, readArtifact }: { run: WorkVerificationRun; readArtifact: VerificationArtifactReader }) {
  const reportPath = run.reportPath;
  const execution = run.executionError ? "실행 오류" : run.signal ? "신호로 종료"
    : run.exitCode === null ? "실행 종료 미확인" : run.exitCode === 0 ? "정상 종료" : "비정상 종료";
  const command = [run.name, ...run.args.map(argument => /\s/.test(argument) || argument === "" ? JSON.stringify(argument) : argument)].join(" ");
  return <article className="na-test-run work-verification-run" data-testid="work-verification-run" data-attempt-id={run.id}>
    <header>
      <h4><code>{command}</code></h4>
      <strong data-test-outcome={run.result}>{run.result === "passed" ? "검증 근거 통과" : "검증 근거 불충족"}</strong>
    </header>
    <p><time dateTime={run.startedAt}>{run.startedAt}</time> · {run.criterionIds.join(", ")}</p>
    <p>{execution} · 종료 코드 {run.exitCode ?? "미확인"}{run.signal ? " · " + run.signal : ""}{run.executionError ? " · " + run.executionError : ""}</p>
    {run.evidenceIssues.length > 0 && <p>{run.evidenceIssues.join(" · ")}</p>}
    <details>
      <summary>실행·소스 식별자</summary>
      <p>시도 <code>{run.id}</code></p>
      <p>커밋 <code>{run.sourceHead ?? "미확인"}</code></p>
      <p>입력 지문 <code>{run.sourceDigest}</code></p>
    </details>
    {run.tests && (run.tests.summary || run.tests.cases.length > 0 || run.tests.omitted > 0)
      ? <>
        {run.testSource && <p>테스트 결과 출처 · {verificationTestSources[run.testSource]}</p>}
        <ObservedTestCases observation={run.tests}/>
      </>
      : <p>개별 테스트 결과가 기록되지 않았습니다.</p>}
    {run.registeredTests && <details data-testid="registered-test-reference">
      <summary>실행 전에 등록한 로그 · 참고 자료</summary>
      <p>이번 실행의 출력으로 확인되지 않아 실행 결과 집계에서 제외했습니다.</p>
      <ObservedTestCases observation={run.registeredTests}/>
    </details>}
    {run.artifacts.length ? run.artifacts.map(artifact => <VerificationArtifact key={artifact.path} artifact={artifact}
      load={() => readArtifact(run.id, artifact.path)}/>) : <p>등록된 원문이 없습니다.</p>}
    {reportPath && <VerificationArtifact artifact={{ path: reportPath, available: true, kind: "report" }}
      load={() => readArtifact(run.id, reportPath)}/>}
  </article>;
}

export function WorkVerificationResults({ verification, complete, pending = false, readArtifact }: {
  verification: WorkVerification;
  complete: boolean;
  pending?: boolean;
  readArtifact: VerificationArtifactReader;
}) {
  const currentIds = new Set(verification.currentRunIds);
  const current = verification.runs.filter(run => currentIds.has(run.id));
  const history = verification.runs.filter(run => !currentIds.has(run.id));
  return <section className="na-test-results" aria-label="작업 검증 실행" data-testid="work-verification-results">
    <section aria-label="현재 검증 실행" data-testid="work-verification-current">
      <h3>{complete ? "완료 판정에 사용된 실행" : "현재 수용 기준에 연결된 실행"}</h3>
      {current.length ? current.map(run => <VerificationRun key={run.id} run={run} readArtifact={readArtifact}/>)
        : <p>{pending ? "검증 현재성 확인 중" : "현재 적용할 검증 실행이 없습니다."}</p>}
    </section>
    {history.length > 0 && <details className="work-verification-history" data-testid="work-verification-history">
      <summary>이전 실행 이력 · {history.length}회</summary>
      {history.map(run => <VerificationRun key={run.id} run={run} readArtifact={readArtifact}/>)}
    </details>}
    {!!verification.historyOmitted && <p>표시 한도로 생략한 이전 실행 {verification.historyOmitted}회</p>}
  </section>;
}

function Highlight({ tokens }: { tokens: SyntaxToken[] }) {
  return tokens.map((token, index) => token.kind === 'plain' ? token.text
    : <span className={`syntax-${token.kind}`} key={index}>{token.text}</span>);
}

function textRangeEnd(container: HTMLElement, offset: number): { node: Text; offset: number } | null {
  let remaining = offset;
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node instanceof Text) {
    if (remaining <= node.length) return { node, offset: remaining };
    remaining -= node.length;
    node = walker.nextNode();
  }
  return null;
}

/** 강조 요소 안팎의 텍스트 노드까지 포함해 접힌 영역 경계의 문자 위치를 찾는다. */
function previewBoundary(container: HTMLElement, boundary: number): number {
  const range = document.createRange();
  let start = 0;
  let end = container.textContent?.length ?? 0;
  while (start < end) {
    const index = Math.floor((start + end) / 2);
    const first = textRangeEnd(container, index);
    const last = textRangeEnd(container, index + 1);
    if (!first || !last) break;
    range.setStart(first.node, first.offset);
    range.setEnd(last.node, last.offset);
    const glyph = range.getBoundingClientRect();
    if (glyph.top + glyph.height / 2 < boundary) start = index + 1;
    else end = index;
  }
  return start;
}

function CommandPreview({ section, text, plain = false }: { section: "command" | "output"; text: string; plain?: boolean }) {
  const content = useRef<HTMLPreElement>(null);
  const [preview, setPreview] = useState<{ source: string; width: number; omitted: number; text: string | null } | null>(null);
  const output = section === "output";
  const limit = output ? 10 : 5;
  const tokens = useMemo(() => section === "command" ? shellTokens(text) : commandLogTokens(text), [section, text]);
  const highlighted = !plain && tokens.some(token => token.kind !== "plain");

  useLayoutEffect(() => {
    const pre = content.current;
    const viewport = pre?.parentElement;
    if (!pre || !viewport) return;
    let nearViewport = false;
    const measure = () => {
      const lineHeight = Number.parseFloat(getComputedStyle(pre).lineHeight);
      const bounds = pre.getBoundingClientRect();
      if (!Number.isFinite(lineHeight) || bounds.width <= 0 || bounds.height <= 0) return;
      const rows = Math.round(bounds.height / lineHeight);
      if (rows <= limit) {
        setPreview(previous => previous?.source === text && previous.omitted === 0
          ? previous : { source: text, width: bounds.width, omitted: 0, text: null });
        return;
      }
      const omitted = rows - limit;
      const measureText = nearViewport;
      let visible: string | null = null;
      if (measureText) {
        const clip = viewport.getBoundingClientRect();
        const boundary = previewBoundary(pre, output ? clip.top : clip.bottom);
        visible = output ? text.slice(boundary) : text.slice(0, boundary);
      }
      setPreview(previous => previous?.source === text && previous.width === bounds.width
        && previous.omitted === omitted && (!measureText || previous.text === visible)
        ? previous : { source: text, width: bounds.width, omitted, text: visible });
    };
    const resize = new ResizeObserver(measure);
    const visibility = new IntersectionObserver(([entry]) => {
      nearViewport = entry?.isIntersecting === true;
      if (nearViewport) measure();
    }, { rootMargin: "160px" });
    resize.observe(pre);
    visibility.observe(viewport);
    return () => { resize.disconnect(); visibility.disconnect(); };
  }, [limit, output, text]);

  const current = preview?.source === text ? preview : null;
  const note = current && current.omitted > 0 && <div className="command-preview-note">{output
    ? `… 앞 ${current.omitted}행 생략 · 뒤 ${limit}행 표시`
    : `… 명령 ${current.omitted}행 생략`}</div>;
  const accessibleText = current?.omitted === 0 ? null
    : current?.text ?? (output ? "보관 출력을 읽으려면 카드를 펼치세요." : "보관 명령을 읽으려면 카드를 펼치세요.");
  return <div className={`command-preview-section command-preview-${section}`} data-testid={`command-${section}-sample`}>
    {output && <div className="command-preview-label">출력</div>}
    {output && note}
    <div className="command-preview-window">
      <pre ref={content} aria-hidden={accessibleText !== null ? true : undefined}>{highlighted ? <Highlight tokens={tokens}/> : text}</pre>
      {accessibleText !== null && <span className="sr-only">{accessibleText}</span>}
    </div>
    {!output && note}
  </div>;
}

function CommandDetails({ block }: { block: CommandBlock }) {
  const [raw, setRaw] = useChatRowToggle(`${block.id}:raw-output`, false);
  const [copyStatus, setCopyStatus] = useState('');
  useEffect(() => { setCopyStatus(''); }, [block.output]);
  const display = useMemo(
    () => commandOutput(block.output, block.running, block.outputTruncated || block.earlierOutputOmitted === true),
    [block.output, block.running, block.outputTruncated, block.earlierOutputOmitted],
  );
  const text = raw ? block.output : display.text;

  const commandTokens = useMemo(() => shellTokens(block.command || "명령 정보 미제공"), [block.command]);
  const outputTokens = useMemo(() => {
    if (raw || block.running) return [];
    return display.json ? jsonTokens(text) : commandLogTokens(text);
  }, [raw, block.running, display.json, text]);
  const highlighted = display.json || outputTokens.some(token => token.kind !== "plain");
  const copy = async () => {
    try { await navigator.clipboard.writeText(block.output); setCopyStatus('원문 복사됨'); }
    catch { setCopyStatus('원문 복사 실패'); }
  };
  return <div className="command-details">
    <div className="cmdline" tabIndex={0} aria-label="실행 명령"><Highlight tokens={commandTokens}/></div>
    {block.cwd && <div className="command-path">작업 경로: {block.cwd}</div>}
    {display.review && <div className={`command-review review-${display.review}`}>
      출력의 검토 판정: <strong>{{ pass: '통과', fail: '수정 필요', not_run: '미실행' }[display.review]}</strong>
      <span>출력에 기록된 보고값 · 프로세스 종료와 별개이며 업무 완료를 보증하지 않습니다.</span>
    </div>}
    <div className="command-output-tools">
      {(highlighted || raw) && <button type="button" aria-pressed={raw} onClick={() => setRaw(!raw)}>{!raw ? '원문 보기' : display.json ? 'JSON 정렬 보기' : '구문 강조 보기'}</button>}
      <span>{!raw && highlighted ? (display.json ? 'JSON · 2칸 들여쓰기' : '로그 · 구문 강조') : '원문 출력'}</span>
      <button type="button" disabled={!block.output} onClick={() => { void copy(); }}>원문 복사</button>
      <span role="status">{copyStatus}</span>
    </div>
    <pre tabIndex={0} aria-label="보관된 명령 출력" data-testid="command-preview">{highlighted && !raw ? <Highlight tokens={outputTokens}/> : text || (block.earlierOutputOmitted ? "보관 범위를 벗어난 출력" : "출력 없음")}</pre>
    {!display.json && !block.running && /^[\s]*[\[{]/.test(block.output) && <div className="command-note">정렬 표시의 크기·구조·유효성 한도를 넘으면 보관 원문으로 표시합니다. 표시 상한은 32,768 UTF-16 코드 단위입니다.</div>}
  </div>;
}

export function CommandView({ block }: { block: CommandBlock }) {
  const [open, setOpen] = useCommandCardToggle(block.id);
  const summary = useRef<HTMLButtonElement>(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!block.running) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [block.running]);
  const failed = block.status === "failed";
  const state = block.running ? "실행 중" : block.terminationConfirmed ? "턴 중단 · 명령 종료 확인" : failed ? "실패"
    : block.status === "declined" ? "거절"
    : block.turnInterrupted && block.status === "unknown" ? "턴 중단 · 명령 종료 미확인"
    : block.status === "completed" ? "실행 종료" : "결과 미확인";
  const endpoint = block.endedAt ?? (block.running ? now : null);
  const elapsed = block.startedAt !== null && endpoint !== null
    ? `${Math.max(0, Math.floor((endpoint - block.startedAt) / 1000))}초`
    : "시간 미제공";
  const command = block.command || "명령 정보 미제공";
  const detail = block.exitCode !== null ? `${elapsed} · 종료 코드 ${block.exitCode}`
    : block.running ? elapsed : `${elapsed} · 종료 코드 미제공`;
  const output = block.output.trimEnd();
  return <section className={`cmd command-card item-${block.status}`} data-testid="command-card" data-command-id={block.id} data-expanded={open} onKeyDown={event => {
    if (event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey && event.key.toLowerCase() === "t") {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) {
        summary.current?.focus();
        setOpen(!open);
      }
    }
  }}>
    <button type="button" ref={summary} className="command-heading" aria-expanded={open} aria-keyshortcuts="Control+T Control+O" title={open ? "명령 접기 Ctrl+T · 전체 전환 Ctrl+O" : "명령 펼치기 Ctrl+T · 전체 전환 Ctrl+O"} onClick={() => setOpen(!open)}>
      <span aria-hidden="true" className="command-caret">{open ? "▾" : "▸"}</span>
      <span className="command-state">{state}</span>
      <span className="command-summary" aria-hidden="true">{command.trimStart().split(/[\r\n]/, 1)[0]}</span>
      <span className="command-duration">{detail}</span>
      <kbd className="command-shortcut" aria-hidden="true">^T</kbd>
    </button>
    {open ? <CommandDetails block={block}/> : <>
      <CommandPreview section="command" text={command}/>
      {output && <CommandPreview section="output" text={output} plain={block.running}/>}
    </>}
    {block.earlierOutputOmitted && <div className="command-retention command-note">일부 출력은 보관 범위를 벗어났습니다.</div>}
    {block.outputTruncated && <div className="command-retention command-note">최근 {MAX_OUTPUT_CODE_UNITS.toLocaleString("ko-KR")} UTF-16 코드 단위만 보관합니다. 보관 범위가 중간 줄에서 시작할 수 있습니다. 제거된 원본 줄 수는 미확인입니다.</div>}
  </section>;
}

export function summarizeTestRuns(runs: readonly (TestObservation | undefined)[]): string | undefined {
  if (!runs.length) return undefined;
  let missing = 0;
  const testCounts = { passed: 0, failed: 0, skipped: 0, todo: 0, omitted: 0 };
  for (const testObservation of runs) {
    if (!testObservation || !(testObservation.summary || testObservation.cases.length || testObservation.omitted)) {
      missing++;
      continue;
    }
    if (testObservation.summary) {
      testCounts.passed += testObservation.summary.passed;
      testCounts.failed += testObservation.summary.failed;
      testCounts.skipped += testObservation.summary.skipped;
      testCounts.todo += testObservation.summary.todo;
    } else for (const { status } of testObservation.cases) testCounts[status] += 1;
    testCounts.omitted += testObservation.omitted;
  }
  if (missing === runs.length) return "테스트 결과 출력 미수집";
  return [
    missing || runs.some(run => run?.partial) ? "부분 결과" : "",
    missing ? `명령 ${missing}개 출력 미수집` : "",
    `테스트 결과 통과 ${testCounts.passed}개`,
    `실패 ${testCounts.failed}개`,
    testCounts.skipped > 0 ? `건너뜀 ${testCounts.skipped}개` : "",
    testCounts.todo > 0 ? `TODO ${testCounts.todo}개` : "",
    testCounts.omitted > 0 ? `표시 한도 초과 ${testCounts.omitted}개` : ""
  ].filter(Boolean).join(" · ");
}
