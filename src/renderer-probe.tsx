/**
 * 대화 화면 자동 검증
 *
 * Electron 메인 프로세스가 검증을 허용한 경우에만 최초 세션에서 사용자 조작을 재현한다.
 * 명령 실행을 중단하거나 다른 화면을 다녀와도 초안과 읽던 위치가 유지되는지 확인한다.
 * 검증 결과나 오류를 메인 프로세스에 전달한다. 결과 파일 저장과 화면 캡처는 메인 프로세스가 담당한다.
 *
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import      { useEffect              } from "react"              ;
import      { projectActivitySidebar } from "./activity-sidebar" ;
import      { projectNativeActivity  } from "./native-activity"  ;
import type { AppEvent, WwwApi       } from "./shared"           ;

type ProbeOptions = Awaited<ReturnType<WwwApi["probeReady"]>>;
type FrameWait = () => Promise<void>;

interface ProbeContext {
  api            : WwwApi    ;
  initial        : boolean   ;
  afterTwoFrames : FrameWait ;
  openActivity(): void;
  onError(message: string): void;
}

type ChatProbe = Awaited<ReturnType<typeof verifyChat>>;
type NavigationProbe = Awaited<ReturnType<typeof verifyEcosystem>>;

/**
 * 탭을 전환해도 검증을 다시 시작하지 않도록 마운트 시점의 세션을 사용한다.
 * 오류를 메인 프로세스에 전달할 수 없으면 해당 세션의 화면에 표시한다.
 */
export function useRendererProbe(context: ProbeContext) {
  useEffect(() => {
    void runRendererProbe(context).catch(async (failure) => {
      try {
        await context.api.probeFinish({ error: String(failure) });
      } catch {
        context.onError(String(failure));
      }
    });
  }, []);
}

/** 같은 대화에서 화면을 차례로 이동하며 이전 단계에서 남긴 상태를 다음 단계의 비교 기준으로 쓴다. */
async function runRendererProbe(context: ProbeContext) {
  const { api, initial, afterTwoFrames } = context;
  await afterTwoFrames();
  const ready = await api.probeReady();
  if (!ready.enabled || !initial) return;

  // 이후 화면을 오갈 때 비교할 초안과 스크롤 위치를 이 대화에서 만든다.
  await openChat(afterTwoFrames);
  const development = await verifyDevelopment(api            , ready                     ) ;
  const chat        = await verifyChat       (context        , ready                     ) ;
  const navigation  = await verifyEcosystem  (afterTwoFrames , chat                      ) ;
  const reports     = await verifyReports    (context        , ready , chat , navigation ) ;

  const nativeActivity = ready.checkActivity
    ? await captureNativeActivity(context, chat.textarea, navigation.chatNavigation)
    : null;

  const { approval, completed, interruptPending } = chat;
  const { reportId, nativeAutomaticReport } = reports;

  const readinessDefinition = "native entry to the second requestAnimationFrame callback after React mount";

  await api.probeFinish({
    ...(ready.checkActivity ? { nativeActivity } : {}),
    readinessMs     : ready.readinessMs   ,
    readinessDefinition                   ,
    interactionPath : "rendered controls" ,
    ...(ready.checkReports ? {
      reportsNavigation     : true ,
      reportsSandboxed      : true ,
      reportsEmptySearch    : true ,
      reportsDraftPreserved : true ,
      reportId
    } : {}),
    ...(ready.checkNativeReports ? { nativeAutomaticReport } : {}),

    ecosystemNavigation                       : true ,
    ecosystemKeyboardSelection                : true ,
    ecosystemSourceSearch                     : true ,
    ecosystemDraftAndReadingPositionPreserved : true ,

    ...development,
    interruptPending      ,

    approvalId        : approval.requestId        ,
    approvalIdType    : typeof approval.requestId ,
    approvalRoundtrip : true                      ,

    interruptStatus: (completed.params as { turn?: { status?: string } })?.turn?.status,

    requestRendered                : true ,
    commandRendered                : true ,
    manualCommandCollapsePreserved : true ,
    historicalScrollPreserved      : true ,
    failedCommandRendered          : true ,
    longOutputBoundaryRendered     : true ,
    draftPreserved                 : true ,
    selectionPreserved             : true ,

    notificationMethods: (await readEvents(api)).map((event) => event.method)
  });
}

/** 시작 화면에서 현재 프로젝트를 열고 대화 탭으로 진입하는 경로도 검증에 포함한다. */
async function openChat(afterTwoFrames: FrameWait) {
  const entryDeadline = performance.now() + 15000;
  while (!document.querySelector('[data-testid="open-current-workspace"]') && performance.now() < entryDeadline) {
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  const currentWorkspace = document.querySelector('[data-testid="open-current-workspace"]');
  if (!(currentWorkspace instanceof HTMLButtonElement)) throw new Error("Probe expected View Page project entry");
  currentWorkspace.click();
  await afterTwoFrames();

  const chatEntry = document.querySelector('[data-testid="chat-nav"]');
  if (!(chatEntry instanceof HTMLButtonElement)) throw new Error("Probe expected project Chat navigation");
  chatEntry.click();
  await afterTwoFrames();
}

/**
 * 개발 검토 정책을 확인하고, 작업 ID가 주어지면 실제로 완료를 요청한다.
 * 완료 가능한 작업은 저장된 상태를 다시 조회하고, 불가능한 작업은 거부 사유까지 확인한다.
 */
async function verifyDevelopment(api: WwwApi, ready: ProbeOptions) {
  const developmentPolicy = ready.developmentPolicyAvailable ? await api.developmentPolicy() : null;
  if (ready.developmentPolicyAvailable && (
       !developmentPolicy
    ||  developmentPolicy.id            !== "www-dev-review"
    ||  developmentPolicy.primaryModel  !== "gpt-6.1-terra"
    ||  developmentPolicy.fallbackModel !== null
    || !/^[a-f0-9]{64}$/.test(developmentPolicy.hash)
  )) {
    throw new Error("Probe did not receive the bundled development policy");
  }
  if (ready.expectDevelopmentComplete && !ready.developmentWorkId) {
    throw new Error("Probe completion verification requires a development work UUID");
  }

  const developmentStatus = ready.developmentWorkId ? await api.developmentStatus(ready.developmentWorkId) : null;
  let developmentCompletion: {
    rejected : true   ;
    reason   : string
  } | {
    rejected         : false   ;
    workId           : string  ;
    status           : string  ;
    statusAfter      : string  ;
    canCompleteAfter : boolean ;
  } | null = null;

  if (ready.developmentWorkId) {
    if (
         !developmentStatus
      ||  developmentStatus.workId      !== ready.developmentWorkId.toLowerCase()
      ||  developmentStatus.canComplete !== (ready.expectDevelopmentComplete === true)
    ) {
      throw new Error("Probe development status did not match the requested completion scenario");
    }
    if (typeof api.completeDevelopmentWork !== "function") {
      throw new Error("Probe development completion bridge is unavailable");
    }
    if (ready.expectDevelopmentComplete) {
      const result = await api.completeDevelopmentWork(ready.developmentWorkId) ;
      const after  = await api.developmentStatus(ready.developmentWorkId)       ;
      if (
           result.workId     !== developmentStatus.workId
        || result.status     !== "done"
        || after.status      !== "done"
        || after.canComplete !== true
      ) {
        throw new Error("Probe did not observe canonical development completion through IPC");
      }
      developmentCompletion = {
        rejected         : false         ,
        workId           : result.workId ,
        status           : result.status ,
        statusAfter      : after.status  ,
        canCompleteAfter : after.canComplete
      };
    } else {
      let rejection: string | null = null;
      try { await api.completeDevelopmentWork(ready.developmentWorkId); }
      catch (failure) { rejection = String(failure); }
      if (!rejection?.includes("현재 증거로 완료할 수 없습니다")) {
        throw new Error("Probe did not receive the development completion gate rejection");
      }
      developmentCompletion = { rejected: true, reason: rejection };
    }
  }
  return { developmentPolicy, developmentStatus, developmentCompletion };
}

/**
 * 첫 요청의 실행 승인을 거절한 뒤 진행 중인 턴을 중단한다.
 * 다음 입력의 선택 영역, 접어 둔 명령 출력, 이전 대화를 읽던 위치가 그대로인지 확인한다.
 */
async function verifyChat({ api, afterTwoFrames }: ProbeContext, ready: ProbeOptions) {
  const textarea = document.querySelector('[data-testid="prompt-input"]');
  if (!(textarea instanceof HTMLTextAreaElement)) throw new Error("Probe expected textarea");
  setTextareaValue(textarea, "fixture probe");
  await afterTwoFrames();
  if (textarea.dataset.canSubmit !== "true") throw new Error("Probe expected a sendable draft");
  textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));

  // 승인을 기다리는 동안 작성한 다음 입력이 턴 종료 후에도 남아 있어야 한다.
  const approval = await waitForEvent(api, "item/commandExecution/requestApproval");
  if (approval.requestId !== 42) throw new Error("Probe expected numeric approval ID 42");
  setTextareaValue(textarea, "보존할 입력 초안");
  textarea.focus();
  textarea.setSelectionRange(3, 7);
  await afterTwoFrames();

  const runningCommand = document.querySelector('[data-testid="command-card"]');
  if (!(runningCommand instanceof HTMLElement)) throw new Error("Probe expected running command");
  const outputToggle = runningCommand.querySelector('button[aria-expanded]');
  if (!(outputToggle instanceof HTMLButtonElement)) throw new Error("Probe expected command output toggle");
  if (outputToggle.getAttribute("aria-expanded") !== "true") outputToggle.click();
  await afterTwoFrames();
  outputToggle.click();
  await afterTwoFrames();

  // 이전 대화를 읽는 동안 새 출력이 도착해도 화면이 맨 아래로 이동하면 안 된다.
  const transcript = document.querySelector(".transcript");
  if (
       !(transcript instanceof HTMLDivElement)
    || transcript.scrollHeight <= transcript.clientHeight
  ) {
    throw new Error("Probe expected scrollable transcript");
  }
  transcript.scrollTop = 0;
  transcript.dispatchEvent(new Event("scroll", { bubbles: true }));
  await afterTwoFrames();
  if (transcript.scrollTop !== 0) throw new Error("Probe did not reach historical scroll position");

  const decline = document.querySelector('[data-decision="decline"]');
  if (!(decline instanceof HTMLButtonElement)) throw new Error("Probe expected decline button");
  decline.click();
  await waitForEvent(api, "fixture/approvalResponse");
  if (textarea.dataset.working !== "true") throw new Error("Probe expected a running turn");

  const pressInterrupt = () => textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  pressInterrupt();
  let interruptPending: { rpcAccepted: boolean; buttonDisabled: boolean; duplicateClickAttempted: boolean; requestCount: number } | null = null;
  // 중단 요청이 수락된 뒤 턴이 끝나기 전에 Escape를 다시 눌러 중복 전송을 검사한다.
  if (ready.checkInterruptPending) {
    await waitForEvent(api, "turn/interruptAcknowledged");
    await afterTwoFrames();
    if ((await readEvents(api)).some((event) => event.method === "turn/completed")) {
      throw new Error("Probe fixture completed before the pending interval could be inspected");
    }
    if (textarea.dataset.interruptPending !== "true") {
      throw new Error("Probe enabled interrupt again before the turn completed");
    }
    pressInterrupt();
    await afterTwoFrames();
    const counts = await interruptCounts(api);
    if (counts.length !== 1 || counts[0] !== 1) {
      throw new Error("Probe expected one Native fixture interrupt request");
    }
    interruptPending = {
      rpcAccepted             : true                                         ,
      buttonDisabled          : textarea.dataset.interruptPending === "true" ,
      duplicateClickAttempted : true                                         ,
      requestCount            : 1
    };
  }

  const completed = await waitForEvent(api, "turn/completed");
  if (ready.checkInterruptPending) {
    const counts = await interruptCounts(api);

    const turnStatus = (completed.params as { turn?: { status?: string } }).turn?.status;
    if (
         counts.length !== 1
      || counts[0]     !== 1
      || turnStatus    !== "interrupted"
    ) {
      throw new Error("Probe did not confirm a single interrupt and interrupted completion");
    }
  }
  await afterTwoFrames();

  const command     = document.querySelector('[data-testid="command-card"] button[aria-expanded]') ;
  const userRequest = document.querySelector('[data-testid="user-request"]')                       ;
  if (!(command instanceof HTMLButtonElement) || !userRequest) {
    throw new Error("Probe did not render request and command");
  }
  if (
       !userRequest.textContent?.includes("요청을 받았습니다")
    || !command.closest(".transcript")
  ) {
    throw new Error("Probe did not render the accepted request and command in the transcript");
  }

  const turnStatus = document.querySelector('[data-testid="turn-status"][data-current-turn]');
  if (
       !(turnStatus instanceof HTMLElement)
    ||  turnStatus.dataset.turn !== "interrupted"
    || !turnStatus.textContent?.includes("관측된 실행 실패")
  ) {
    throw new Error("Probe did not render the observed interrupted-turn status");
  }
  if (
       textarea.value          !== "보존할 입력 초안"
    || textarea.selectionStart !== 3
    || textarea.selectionEnd   !== 7
  ) {
    throw new Error("Probe lost draft or selection");
  }
  if (command.getAttribute("aria-expanded") === "true") throw new Error("Probe lost manual command collapse state");
  if (!document.querySelector(".new-content")) throw new Error("Probe did not preserve historical scroll position");

  const failedToggle = document.querySelector<HTMLButtonElement>(".cmd.item-failed button[aria-expanded=false]");
  if (!failedToggle) throw new Error("Probe expected compact failed command");
  failedToggle.click();
  await afterTwoFrames();
  if (!failedToggle.closest(".command-card")?.textContent?.includes("UTF-16 코드 단위")) {
    throw new Error("Probe did not render long-output boundary");
  }
  failedToggle.click();
  await afterTwoFrames();

  return { textarea, transcript, command, approval, completed, interruptPending };
}

/**
 * 생태계에서 설계도를 열고 키보드와 소스 경로 검색으로 노드를 선택한다.
 * 대화로 돌아와 초안과 읽던 위치를 확인하고, 같은 위치를 보고서 검증에도 넘긴다.
 */
async function verifyEcosystem(afterTwoFrames: FrameWait, { textarea, transcript, command }: ChatProbe) {
  const ecosystemNavigation = document.querySelector('[data-testid="ecosystem-nav"]');
  if (!(ecosystemNavigation instanceof HTMLButtonElement)) throw new Error("Probe expected ecosystem navigation");

  const readingPosition = transcript.scrollTop;
  ecosystemNavigation.click();

  // 지도는 IPC 조회가 끝난 뒤 표시된다. 로딩 중에는 기본 화면 판정을 보류한다.
  const page = '.ecosystem-shell:not([hidden]) > .ecosystem-page:not([hidden])';

  const deadline = performance.now() + 15_000;
  await afterTwoFrames();
  while (document.querySelector(page + ' [role="status"]') && performance.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  const failure = document.querySelector(page + ' [role="alert"]');
  if (failure) throw new Error("Probe could not load ecosystem: " + failure.textContent);
  if (
       !document.querySelector(page + ' .ecosystem-work')
    || !document.querySelector('.work[hidden]')
  ) {
    throw new Error("Probe did not open ecosystem view");
  }
  if (!document.querySelector(page + ' .blueprint-work')?.getBoundingClientRect().width) {
    throw new Error("Probe did not open code blueprint by default");
  }

  const guideTab = document.querySelector('[data-testid="ecosystem-guide-tab"]');
  if (!(guideTab instanceof HTMLButtonElement)) throw new Error("Probe expected ecosystem guide tab");
  guideTab.click();
  await afterTwoFrames();

  const reviewNode = document.querySelector('.eco-node[aria-label^="독립 검토,"]');
  if (!(reviewNode instanceof SVGElement)) throw new Error("Probe expected review node");
  reviewNode.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await afterTwoFrames();
  if (document.querySelector('.ecosystem-page:not([hidden]) .ecosystem-detail h2')?.textContent !== "독립 검토") {
    throw new Error("Probe did not select review node with keyboard");
  }

  const ecosystemSearch = document.querySelector('.ecosystem-page:not([hidden]) .ecosystem-search input');
  if (!(ecosystemSearch instanceof HTMLInputElement)) throw new Error("Probe expected ecosystem search");
  const inputSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  inputSetter?.call(ecosystemSearch, "EVIDENCE.TS");
  ecosystemSearch.dispatchEvent(new Event("input", { bubbles: true }));
  await afterTwoFrames();
  const searchResult = document.querySelector('.ecosystem-page:not([hidden]) .ecosystem-results button');
  if (
       !(searchResult instanceof HTMLButtonElement)
    || searchResult.textContent !== "검증 증거"
  ) {
    throw new Error("Probe did not search ecosystem source path");
  }
  searchResult.click();
  await afterTwoFrames();
  if (document.querySelector('.ecosystem-page:not([hidden]) .ecosystem-detail h2')?.textContent !== "검증 증거") {
    throw new Error("Probe did not navigate to search result");
  }

  const chatNavigation = document.querySelector('[data-testid="chat-nav"]');
  if (!(chatNavigation instanceof HTMLButtonElement)) throw new Error("Probe expected chat navigation");
  chatNavigation.click();
  await afterTwoFrames();
  if (
       textarea.value                        !== "보존할 입력 초안"
    || textarea.selectionStart               !== 3
    || textarea.selectionEnd                 !== 7
    || command.getAttribute("aria-expanded") === "true"
    || transcript.scrollTop                  !== readingPosition
  ) {
    throw new Error("Probe lost conversation state after ecosystem navigation");
  }
  return { chatNavigation, readingPosition };
}

/**
 * 자동 보고서의 저장 여부와 작성 보고서의 화면 표시를 각각 요청된 경우에만 검사한다.
 * 대화와 보고서를 오갈 때 양쪽 화면이 각자의 상태를 유지해야 한다.
 */
async function verifyReports(
  context    : ProbeContext ,
  ready      : ProbeOptions ,
  chat       : ChatProbe    ,
  navigation : NavigationProbe
) {
  const { api, afterTwoFrames } = context;
  const { textarea, transcript, command } = chat;
  const { chatNavigation, readingPosition } = navigation;

  let reportId : string | null = null  ;
  let nativeAutomaticReport    = false ;

  if (ready.checkNativeReports) {
    const deadline = performance.now() + 20_000;
    while (performance.now() < deadline) {
      const automatic = await api.nativeReportStatus();
      if (automatic.jobs.some((job) => job.status === "failed")) {
        throw new Error("Probe automatic Native report failed");
      }
      if (automatic.jobs.some((job) => job.status === "saved" && job.reportId)) { nativeAutomaticReport = true; break; }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    if (!nativeAutomaticReport) {
      throw new Error("Probe did not observe an automatic report after Native turn completion");
    }
  }

  if (ready.checkReports) {
    const catalog = await api.listReports()                                      ;
    const saved   = catalog.reports.find((report) => report.kind === "authored") ;
    if (!saved || catalog.warnings.length) {
      throw new Error("Probe expected an authored report from the selected repository");
    }
    reportId = saved.id;
    const reportNavigation = document.querySelector('[data-testid="reports-nav"]');
    if (!(reportNavigation instanceof HTMLButtonElement)) throw new Error("Probe expected report navigation");
    reportNavigation.click();

    const deadline = performance.now() + 15_000;
    while (!document.querySelector('.report-frame') && performance.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    const frame = document.querySelector('.report-frame');
    // 저장된 제목이 보이더라도 스크립트가 포함되거나 iframe 격리가 풀리면 실패다.
    if (
         !(frame instanceof HTMLIFrameElement)
      ||  frame.getAttribute("sandbox") !== ""
      || !frame.srcdoc.includes(saved.title)
      ||  /<script\b/i.test(frame.srcdoc)
    ) {
      throw new Error("Probe expected sandboxed, static report HTML");
    }

    // 결과가 없는 검색어를 남겨 두면, 화면을 다시 열 때 검색이 초기화됐는지 구분할 수 있다.
    const reportSearch = document.querySelector('.reports-search input');
    if (!(reportSearch instanceof HTMLInputElement)) throw new Error("Probe expected report search");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(reportSearch, "존재하지않는보고서");
    reportSearch.dispatchEvent(new Event("input", { bubbles: true }));
    await afterTwoFrames();
    if (!document.querySelector('.reports-empty-list')?.textContent?.includes("일치하는 보고서가 없습니다")) {
      throw new Error("Probe expected empty report search results");
    }
    chatNavigation.click();
    await afterTwoFrames();

    if (
         textarea.value                        !== "보존할 입력 초안"
      || command.getAttribute("aria-expanded") === "true"
      || transcript.scrollTop                  !== readingPosition
    ) {
      throw new Error("Probe lost conversation state after report navigation");
    }
    reportNavigation.click();
    await afterTwoFrames();
    if (!document.querySelector('.reports-screen:not([hidden])')) {
      throw new Error("Probe did not reopen the report view");
    }

    const restoredSearch = document.querySelector('.reports-screen:not([hidden]) .reports-search input');
    if (
         !(restoredSearch instanceof HTMLInputElement)
      ||  restoredSearch.value !== "존재하지않는보고서"
      || !document.querySelector('.reports-screen:not([hidden]) .reports-empty-list')?.textContent?.includes("일치하는 보고서가 없습니다")
    ) {
      throw new Error("Probe lost the report search after navigation");
    }
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(restoredSearch, "");
    restoredSearch.dispatchEvent(new Event("input", { bubbles: true }));
    const opened = performance.now() + 15_000;
    while (!document.querySelector('.reports-screen:not([hidden]) .report-frame') && performance.now() < opened) {
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    const restoredFrame = document.querySelector('.reports-screen:not([hidden]) .report-frame');
    if (
         !(restoredFrame instanceof HTMLIFrameElement)
      ||  restoredFrame.getAttribute("sandbox") !== ""
      || !restoredFrame.srcdoc.includes(saved.title)
    ) {
      throw new Error("Probe did not restore the selected report after clearing search");
    }
  }
  return { reportId, nativeAutomaticReport };
}

/** 활동 검증이 끝나면 캡처할 패널을 다시 열고 활동 행이 렌더링됐는지 확인한다. */
async function captureNativeActivity(
  context        : ProbeContext        ,
  textarea       : HTMLTextAreaElement ,
  chatNavigation : HTMLButtonElement
) {
  const { afterTwoFrames } = context;

  chatNavigation.click();
  context.openActivity();
  const detailToggle = document.querySelector<HTMLButtonElement>('[data-testid="monitoring-nav"]');
  if (!detailToggle) throw new Error("Probe detail monitor control missing");
  detailToggle.click();
  await afterTwoFrames();
  const nativeActivity = await verifyNativeActivity(context, textarea);
  detailToggle.click();
  await afterTwoFrames();
  const visibleActivity = document.querySelector('[data-testid=activity-panel]:not([hidden])');
  if (
       !(visibleActivity instanceof HTMLElement)
    || !visibleActivity.querySelector('.na-row')
  ) {
    throw new Error('Probe did not reopen the activity panel for capture');
  }
  return nativeActivity;
}

/**
 * 두 턴의 실행 기록과 활동 패널을 대조한다.
 * 스킬과 훅이 실행되면 해당 행을 강조하고, 과거 기록은 다시 열어도 새 활동처럼 강조하지 않아야 한다.
 */
async function verifyNativeActivity({ api, afterTwoFrames }: ProbeContext, textarea: HTMLTextAreaElement) {
  const openMonitor = document.querySelector('[data-testid="monitoring-nav"]');
  if (openMonitor instanceof HTMLButtonElement) { openMonitor.click(); await afterTwoFrames(); }

  // 목록 조회가 겹친 상황을 재현한 뒤, 스킬 목록이 이벤트 기록에 반영될 때까지 기다린다.
  await waitForEvent(api, "fixture/inventoryRaceComplete");
  const inventoryDeadline = performance.now() + 5_000 ;
  let snapshot            = await readEvents(api)     ;
  while (
    performance.now() < inventoryDeadline &&
    !snapshot.some((entry) =>
      entry.method === "activity/skillsListed" && JSON.stringify(entry.params).includes("www-design")
    )
  ) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    snapshot = await readEvents(api);
  }

  const configured = [...snapshot].reverse().find((event) => event.method === "thread/configured");

  const params = configured?.params && typeof configured.params === "object" && !Array.isArray(configured.params) ? configured.params as Record<string, unknown> : {};

  const threadId = typeof params.threadId === "string" ? params.threadId : null;
  if (!threadId) throw new Error("Activity probe expected a configured thread");

  await waitForEvent(api, "turn/completed");
  const before = projectActivitySidebar(snapshot, threadId);

  const panel = document.querySelector('[data-testid="activity-panel"]');
  if (!(panel instanceof HTMLElement) || panel.hidden) {
    throw new Error("Activity probe expected the visible activity panel");
  }

  // 두 번째 턴과 비교할 기준이다. 같은 이름의 스킬도 표시 순서와 개수를 보존한다.
  const skillLabels = activityLabels(panel, "skill") ;
  const hookLabels  = activityLabels(panel, "hook" ) ;

  const skillsListed = before.skillsComplete && skillLabels.join("|") === "www-design|unused-skill|www-design" ;
  const hooksListed  = before.hooksComplete  && hookLabels .join("|") === "sessionStart|preToolUse"            ;

  // 나중에 시작한 조회가 실패해도 뒤늦게 도착한 예전 목록으로 되돌아가면 안 된다.
  const raceStarted  = snapshot.find  ((event) => event.method === "fixture/inventoryRequest2Started")?.seq ?? 0 ;
  const raceFailed   = snapshot.find  ((event) => event.method === "fixture/inventoryRequest2Failed" )?.seq ?? 0 ;
  const raceComplete = snapshot.find  ((event) => event.method === "fixture/inventoryRaceComplete"   )?.seq ?? 0 ;
  const skillLists   = snapshot.filter((event) => event.method === "activity/skillsListed"           )           ;

  const inventoryRaceSuppressed =    raceStarted  > 0
                                 &&  raceFailed   > raceStarted
                                 &&  raceComplete > raceFailed
                                 && !skillLists.some((entry) => JSON.stringify(entry.params).includes("stale-skill"))
                                 &&  skillLists.some((entry) => JSON.stringify(entry.params).includes("www-design"));

  // 첫 턴을 선택해 두고 새 턴이 시작돼도 과거 기록을 계속 볼 수 있는지 확인한다.
  const initialTurn = projectNativeActivity(await readEvents(api), threadId).turns.at(-1);

  const turnSelect = panel.querySelector('[data-testid="activity-turn-select"]');
  if (!initialTurn || !(turnSelect instanceof HTMLSelectElement)) {
    throw new Error("Activity probe expected a turn selector");
  }
  turnSelect.value = initialTurn.id;
  turnSelect.dispatchEvent(new Event("change", { bubbles: true }));
  await afterTwoFrames();

  const draft          = textarea.value          ;
  const selectionStart = textarea.selectionStart ;
  const selectionEnd   = textarea.selectionEnd   ;

  document.querySelector<HTMLButtonElement>('[data-testid="chat-nav"]')?.click();
  await afterTwoFrames();
  setTextareaValue(textarea, "활동 패널 두 번째 답변 검증");
  await afterTwoFrames();
  textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));

  // 실시간 반응을 관찰할 패널을 다음 IPC 알림 전에 연다. 숨긴 동안의 과거 반응은 재생하지 않는다.
  document.querySelector<HTMLButtonElement>('[data-testid="monitoring-nav"]')?.click();
  await afterTwoFrames();

  const deadline = performance.now() + 5_000;

  let observed = projectActivitySidebar(await readEvents(api), threadId);

  let skillsReacted      = false ;
  let secondSkillReacted = false ;
  let hooksReacted       = false ;

  // 각 행의 강조 시점이 다를 수 있어 반응을 한 번이라도 관찰하면 기록해 둔다.
  while (performance.now() < deadline) {
    observed = projectActivitySidebar(await readEvents(api), threadId);

    skillsReacted      = skillsReacted      || panel.querySelector('[data-row-id="skill:/fixture/skills/www-design/SKILL.md"].is-reacting') !== null ;
    secondSkillReacted = secondSkillReacted || panel.querySelector('[data-row-id="skill:/fixture/skills/unused/SKILL.md"].is-reacting'    ) !== null ;
    hooksReacted       = hooksReacted       || panel.querySelector('[data-row-id="hook:pre-tool"].is-reacting'                            ) !== null ;
    if (observed.pulses.length >= before.pulses.length + 3 && skillsReacted && secondSkillReacted && hooksReacted) break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }

  const skillsObserved         = observed.skills.find((row) => row.label === "www-design"  )?.lastActivityLabel === "읽기" && skillsReacted      ;
  const multipleSkillsObserved = observed.skills.find((row) => row.label === "unused-skill")?.lastActivityLabel === "읽기" && secondSkillReacted ;
  const hooksObserved          = observed.hooks.find ((row) => row.label === "preToolUse"  )?.lastActivityLabel === "시작" && hooksReacted       ;

  const fixedOrder =
       skillLabels.join("|") === activityLabels(panel, "skill").join("|")
    && hookLabels .join("|") === activityLabels(panel, "hook" ).join("|");

  const privateReasoningHidden = !document.body.textContent?.includes("PRIVATE_REASONING_DO_NOT_RENDER");

  await new Promise((resolve) => setTimeout(resolve, 820));
  const extendedRow = panel.querySelector('[data-row-id="skill:/fixture/skills/www-design/SKILL.md"]');
  const extendedHighlight =   extendedRow instanceof HTMLElement
                           && extendedRow.classList.contains("is-reacting")
                           && getComputedStyle(extendedRow).backgroundColor !== "rgba(0, 0, 0, 0)";

  // 개요를 거쳐 흐름 탭으로 돌아온 뒤에도 첫 턴이 선택돼 있어야 한다.
  const overview = [...panel.querySelectorAll(".na-nav button")].find((button) => button.textContent === "개요");
  if (!(overview instanceof HTMLButtonElement)) throw new Error("Activity probe expected overview navigation");
  overview.click();
  await afterTwoFrames();

  const activityTab = [...document.querySelectorAll(".panel .ptab")].find((button) => button.textContent === "흐름");
  if (!(activityTab instanceof HTMLButtonElement)) throw new Error("Activity probe expected activity navigation");
  activityTab.click();
  await afterTwoFrames();

  const nativeProjection = projectNativeActivity(await readEvents(api), threadId, (await api.workspace())?.path);

  const historySelectionPreserved = turnSelect.value === initialTurn.id && turnSelect.options.length === 2;

  // 두 번째 턴에서 사용량을 중복 집계하지 않는지, 실제 처리 모델이 표시되는지 확인한다.
  const selectedTurn = nativeProjection.turns.at(-1);
  turnSelect.value = selectedTurn?.id ?? "";
  turnSelect.dispatchEvent(new Event("change", { bubbles: true }));
  await afterTwoFrames();
  const second = nativeProjection.turns[1];

  const turnGrouping = nativeProjection.turns.length === 2 && initialTurn.turnId !== selectedTurn?.turnId;

  const usageNotDuplicated = second?.usage?.totalTokens === 1000;

  const modelSelector = '[data-testid="activity-model"]';
  const modelRerouted =
       second?.model?.basis                            === "rerouted"
    && second.model.name                               === "fixture-model-b"
    && panel.querySelector(modelSelector)?.textContent === "fixture-model-b";

  // WWW 역할과 스킬은 흐름에 표시하고, 일반 훅의 실패 내역은 접힌 상세 영역에 둔다.
  const wwwFlow = panel.querySelector('[data-testid="www-flow"]');

  const wwwRolesObserved  = wwwFlow?.querySelector('[data-artifact-id="www-dev"]'   )?.textContent?.includes("읽기 명령 관측") === true ;
  const wwwSkillsObserved = wwwFlow?.querySelector('[data-artifact-id="www-design"]')?.textContent?.includes("읽기 완료"     ) === true ;

  const generic = panel.querySelector('[data-testid="native-activity-details"]');

  const generalHooksSecondary = generic instanceof HTMLDetailsElement && !generic.open;
  const hookFailureExplained =    generic?.querySelector("summary")?.textContent?.includes("신뢰 검토 필요")        === true
                              &&  generic.querySelector('[data-testid="native-hook-failure-records"]')?.textContent === "보존한 Hook 실패 기록 2개"
                              && !wwwFlow?.querySelector('[data-testid="native-hook-failure-records"]');

  const historyNotReplayed = panel.querySelector(".is-reacting") === null;

  const interruptApprovalResolved = await finishSecondTurn(api, afterTwoFrames);

  // 다른 대화를 보는 동안 도착한 훅이 원래 대화로 복귀할 때 다시 강조되면 안 된다.
  await selectConversationForProbe("thread-saved");
  await waitForEvent(api, "fixture/lateHookAfterRestore");
  await selectConversationForProbe(threadId);
  await afterTwoFrames();
  const restoredHook              = panel.querySelector('[data-row-id="hook:session-start"]')                              ;
  const conversationRestoreDedupe = restoredHook instanceof HTMLElement && !restoredHook.classList.contains("is-reacting") ;

  // 두 번째 요청에 사용한 입력창을 검증 전 초안과 선택 범위로 직접 복원한다.
  setTextareaValue(textarea, draft);
  await afterTwoFrames();
  textarea.setSelectionRange(selectionStart, selectionEnd);
  if (
       textarea.value          !== draft
    || textarea.selectionStart !== selectionStart
    || textarea.selectionEnd   !== selectionEnd
  ) {
    throw new Error("Activity probe lost draft or selection after the second turn");
  }

  const result = {
    skillsListed              ,
    hooksListed               ,
    interruptApprovalResolved ,
    inventoryRaceSuppressed   ,

    skillsObserved         ,
    multipleSkillsObserved ,
    hooksObserved          ,
    fixedOrder             ,
    extendedHighlight      ,

    historyNotReplayed        ,
    conversationRestoreDedupe ,
    privateReasoningHidden    ,
    turnGrouping              ,
    historySelectionPreserved ,
    usageNotDuplicated        ,

    modelRerouted         ,
    wwwRolesObserved      ,
    wwwSkillsObserved     ,
    generalHooksSecondary ,
    hookFailureExplained
  };

  if (Object.values(result).some((value) => !value)) throw new Error(`Activity probe failed: ${JSON.stringify(result)}`);
  return result;
}

/** 두 번째 턴의 중단과 승인 요청 해소를 모두 확인한 뒤에만 대화를 전환한다. */
async function finishSecondTurn(api: WwwApi, afterTwoFrames: FrameWait) {
  // 첫 턴의 완료 이벤트가 남아 있으므로 마지막 완료 순번 이후의 응답만 인정한다.
  const completions        = (await readEvents(api)).filter((event) => event.method === "turn/completed") ;
  const completionBaseline = Math.max(0, ...completions.map((event) => event.seq))                        ;

  const finishInput = document.querySelector<HTMLTextAreaElement>("[data-testid=prompt-input][data-working=true]");
  if (!finishInput || finishInput.dataset.interruptPending === "true") {
    throw new Error("Activity probe expected the second running turn");
  }
  document.querySelector<HTMLButtonElement>('[data-testid="chat-nav"]')?.click();
  await afterTwoFrames();
  finishInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));

  const finishDeadline   = performance.now() + 5_000 ;
  let secondTurnFinished = false                     ;
  while (performance.now() < finishDeadline) {
    secondTurnFinished = (await readEvents(api)).some((event) => event.method === "turn/completed" && event.seq > completionBaseline);
    if (secondTurnFinished) break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  if (!secondTurnFinished) {
    throw new Error("Activity probe did not finish the second turn before conversation restore");
  }
  await afterTwoFrames();

  await waitForEvent(api, 'serverRequest/resolved');
  const interruptApprovalResolved = (await readEvents(api)).some((event) => {
    const params = event.params;
    return event.method === 'serverRequest/resolved'
      && event.seq > completionBaseline
      && !!params
      && typeof params === 'object'
      && 'requestId' in params
      && params.requestId === 42;
  });
  if (!interruptApprovalResolved) {
    throw new Error('Activity probe expected explicit approval resolution before conversation restore');
  }
  return interruptApprovalResolved;
}

/** 대화 선택은 한 번만 요청하고, 화면에 선택 상태가 반영될 때까지 기다린다. */
async function selectConversationForProbe(id: string): Promise<void> {
  const deadline = performance.now() + 5_000 ;
  let clicked    = false                     ;
  while (performance.now() < deadline) {
    const current = document.querySelector(`[data-testid="conversation-item"][data-thread-id="${id}"]`);
    if (current?.getAttribute("aria-current") === "true") return;
    if (!clicked && current instanceof HTMLButtonElement && !current.disabled) {
      current.click();
      clicked = true;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Activity probe did not switch to conversation ${id}`);
}

function activityLabels(panel: HTMLElement, kind: "skill" | "hook") {
  const rows = panel.querySelectorAll(`[data-testid="activity-${kind}-row"] .na-row-copy strong`);
  return [...rows].map((node) => node.textContent);
}

async function interruptCounts(api: WwwApi) {
  return (await readEvents(api))
    .filter((event) => event.method === "fixture/interruptRequest")
    .map   ((event) => (event.params as { count?: number }).count );
}

function readEvents(api: WwwApi) {
  return api.workspace().then(selected => api.events(selected));
}

/** 기존 기록까지 검색하므로 같은 이벤트가 반복되면 호출부에서 순번을 별도로 확인한다. */
const waitForEvent = async (api: WwwApi, method: string, timeoutMs = 15000): Promise<AppEvent> => {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    const event = (await readEvents(api)).find((entry) => entry.method === method);
    if (event) return event;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Probe timed out waiting for ${method}`);
};

/** React가 입력값 변경을 감지하도록 브라우저의 기본 setter로 값을 바꾼 뒤 input 이벤트를 보낸다. */
function setTextareaValue(textarea: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  setter?.call(textarea, value);
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
}
