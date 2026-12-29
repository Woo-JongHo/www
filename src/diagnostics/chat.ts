/**
 * 승인·인터럽트 이후 화면을 전환해도 유지되어야 할 대화의 검증 기준을 만든다.
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import type { WwwApi } from "../shared";
import { readEvents, setTextareaValue, waitForEvent, type FrameWait, type ProbeContext, type ProbeOptions } from "./probe";

/** 시작 화면에서 현재 프로젝트를 열고 대화 탭으로 진입하는 경로도 검증에 포함한다. */
export async function openChat(afterTwoFrames: FrameWait) {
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
 * 첫 요청의 실행 승인을 거절한 뒤 진행 중인 턴을 중단한다.
 * 다음 입력의 선택 영역, 접어 둔 명령 출력, 이전 대화를 읽던 위치가 그대로인지 확인한다.
 */
export async function verifyChat({ api, afterTwoFrames }: Pick<ProbeContext, "api" | "afterTwoFrames">, ready: ProbeOptions) {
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

  await toggleRunningCommand(afterTwoFrames);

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

  const command = await verifyInterruptedTranscript(textarea, afterTwoFrames);
  return { textarea, transcript, command, approval, completed, interruptPending };
}

async function interruptCounts(api: WwwApi) {
  return (await readEvents(api))
    .filter((event) => event.method === "fixture/interruptRequest")
    .map   ((event) => (event.params as { count?: number }).count );
}


export type ChatProbe = Pick<Awaited<ReturnType<typeof verifyChat>>, "textarea" | "transcript" | "command">;

async function verifyInterruptedTranscript(textarea: HTMLTextAreaElement, afterTwoFrames: FrameWait) {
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

  return command;
}

async function toggleRunningCommand(afterTwoFrames: FrameWait) {
  const runningCommand = document.querySelector('[data-testid="command-card"]');
  if (!(runningCommand instanceof HTMLElement)) throw new Error("Probe expected running command");
  const outputToggle = runningCommand.querySelector('button[aria-expanded]');
  if (!(outputToggle instanceof HTMLButtonElement)) throw new Error("Probe expected command output toggle");
  if (outputToggle.getAttribute("aria-expanded") !== "true") outputToggle.click();
  await afterTwoFrames();
  outputToggle.click();
  await afterTwoFrames();
}
