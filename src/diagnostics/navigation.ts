/**
 * 대화에서 생태계와 보고서를 왕복하며 화면별 상태를 대조한다.
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import type { ChatProbe } from "./chat";
import type { FrameWait, ProbeContext, ProbeOptions } from "./probe";

type NavigationProbe = Awaited<ReturnType<typeof verifyEcosystem>>;

/**
 * 생태계에서 설계도를 열고 키보드와 소스 경로 검색으로 노드를 선택한다.
 * 대화로 돌아와 초안과 읽던 위치를 확인하고, 같은 위치를 보고서 검증에도 넘긴다.
 */
export async function verifyEcosystem(afterTwoFrames: FrameWait, { textarea, transcript, command }: ChatProbe) {
  const ecosystemNavigation = document.querySelector('[data-testid="ecosystem-nav"]');
  if (!(ecosystemNavigation instanceof HTMLButtonElement)) throw new Error("Probe expected ecosystem navigation");

  const readingPosition = transcript.scrollTop;
  ecosystemNavigation.click();

  // 지도는 IPC 조회가 끝난 뒤 표시된다. 로딩 중에는 기본 화면 판정을 보류한다.
  const shell = '.ecosystem-shell:not([hidden])';
  const page = shell + ' > .ecosystem-page:not([hidden])';

  const deadline = performance.now() + 15_000;
  await afterTwoFrames();
  while (document.querySelector(shell + ' > [role="status"]') && performance.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  const failure = document.querySelector(shell + ' > [role="alert"]');
  if (failure) throw new Error("Probe could not load ecosystem: " + failure.textContent);
  if (
       !document.querySelector(shell + ' [data-testid="system-map"]')?.getBoundingClientRect().width
    || !document.querySelector('.work[hidden]')
  ) {
    throw new Error("Probe did not open WWW system map by default");
  }
  const architectureTab = document.querySelector('[data-testid="architecture-tab"]');
  if (!(architectureTab instanceof HTMLButtonElement)) throw new Error("Probe expected architecture tab");
  architectureTab.click();
  await afterTwoFrames();
  if (!document.querySelector(page + ' .blueprint-work')?.getBoundingClientRect().width) {
    throw new Error("Probe did not open code blueprint");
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

async function waitForSavedReport(api: ProbeContext["api"]) {
  const deadline = performance.now() + 20_000;
  while (performance.now() < deadline) {
    const automatic = await api.nativeReportStatus();
    if (automatic.jobs.some((job) => job.status === "failed")) {
      throw new Error("Probe automatic Native report failed");
    }
    if (automatic.jobs.some((job) => job.status === "saved" && job.reportId)) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("Probe did not observe an automatic report after Native turn completion");
}

/**
 * 자동 보고서의 저장 여부와 작성 보고서의 화면 표시를 각각 요청된 경우에만 검사한다.
 * 대화와 보고서를 오갈 때 양쪽 화면이 각자의 상태를 유지해야 한다.
 */
export async function verifyReports(
  context    : Pick<ProbeContext, "api" | "afterTwoFrames"> ,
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
    nativeAutomaticReport = await waitForSavedReport(api);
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
