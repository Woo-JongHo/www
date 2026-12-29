/**
 * 대화 화면 자동 검증
 *
 * Electron 메인 프로세스가 검증을 허용한 경우에만 최초 세션에서 사용자 조작을 재현한다.
 * 명령 실행을 중단하거나 다른 화면을 다녀와도 초안과 읽던 위치가 유지되는지 확인한다.
 * 검증 결과나 오류를 메인 프로세스에 전달한다. 결과 파일 저장과 화면 캡처는 메인 프로세스가 담당한다.
 *
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useEffect } from "react";
import { afterTwoFrames } from "../chat/events/use-frame-timing";
import type { WwwApi } from "../shared";
import { captureNativeActivity } from "./activity";
import { openChat, verifyChat } from "./chat";
import { verifyEcosystem, verifyReports } from "./navigation";
import { readEvents, type ProbeContext, type ProbeOptions } from "./probe";

/**
 * 탭을 전환해도 검증을 다시 시작하지 않도록 마운트 시점의 세션을 사용한다.
 * 오류를 메인 프로세스에 전달할 수 없으면 해당 세션의 화면에 표시한다.
 */
export function useRendererProbe(input: Omit<ProbeContext, "afterTwoFrames">) {
  const context = { ...input, afterTwoFrames };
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
