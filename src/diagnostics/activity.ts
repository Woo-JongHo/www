/**
 * 활동 패널의 목록·실시간 반응·턴 복원 검증.
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { projectActivitySidebar } from "../activity/model/activity-sidebar";
import { projectNativeActivity } from "../activity/model/native-activity";
import { readEvents, setTextareaValue, waitForEvent, type FrameWait, type ProbeContext } from "./probe";

/** 활동 검증이 끝나면 캡처할 패널을 다시 열고 활동 행이 렌더링됐는지 확인한다. */
export async function captureNativeActivity(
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

  const selected = await api.workspace();
  const nativeProjection = projectNativeActivity(await api.events(selected), threadId, selected.path);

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
async function finishSecondTurn(api: ProbeContext["api"], afterTwoFrames: FrameWait) {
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
