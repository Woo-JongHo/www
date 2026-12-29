/**
 * 한 탭에서 프로젝트와 대화 전환을 직렬화한다.
 * 전환 중 받은 사건은 결과가 확정된 뒤 해당 작업 공간과 대화에만 전달한다.
 *
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import      { belongsToConversation, sameSelection } from "../../chat/model/chat-state" ;
import type {
              ConversationSelection              ,
              ProjectInfo                        ,
              ResourceSnapshot                   ,
              ScopedAppEvent                     ,
              WorkspaceSelection                 ,
              WwwApi
                                                   } from "../../shared"     ;

type Destination = "dashboard" | "chat";
type Target =
  | { kind: "conversation"; id: string | null }
  | { kind: "project"; project: ProjectInfo; destination: Destination };

interface Cell<T> { current: T }

export interface TransitionContext {
  reopen?: Pick<ConversationSelection, "workspace" | "threadId"> | null;
  api              : Pick<WwwApi, "newConversation" | "openConversation" | "switchProject" | "connectProject"> ;
  selectionBlocked : boolean                                                                                   ;
  selectionRef     : Cell<WorkspaceSelection | null>                                                           ;
  threadRef        : Cell<string | null>                                                                       ;
  switchingRef     : Cell<boolean>                                                                             ;
  switchGeneration : Cell<number>                                                                              ;
  queuedEvents     : Cell<ScopedAppEvent[]>                                                                    ;
  resourceQueue    : Cell<ResourceSnapshot[]>                                                                  ;
  rememberReading    ()                                                                                                            : void;
  setSwitching       (value: boolean                                                                                              ): void;
  setError           (message: string                                                                                             ): void;
  setProjectError    (message: string                                                                                             ): void;
  projectListOpen    ()                                                                                                            : boolean;
  applySelection     (result: ConversationSelection, projectChanged: boolean                                                      ): void;
  restoreReadingState(result: ConversationSelection, projectChanged: boolean                                                      ): void;
  consumeEvents      (snapshot: readonly ScopedAppEvent[], live: readonly ScopedAppEvent[], reset: boolean, resetActivity: boolean): void;
  acceptResources    (snapshot: ResourceSnapshot                                                                                  ): void;
  onProject          (project: ProjectInfo, destination: Destination                                                              ): void;
  onConversation     ()                                                                                                            : void;
}

export function createTransitions(ctx: TransitionContext) {
  function selectConversation(id: string | null) {
    return transition({ kind: "conversation", id });
  }

  function changeProject(project: ProjectInfo, destination: Destination = "chat") {
    return transition({ kind: "project", project, destination });
  }

  async function transition(target: Target) {
    const selected = ctx.selectionRef.current;
    if (!selected || ctx.selectionBlocked || ctx.switchingRef.current) return;
    const projectChanged = target.kind === "project";
    if (projectChanged) {
      if (target.project.path && target.project.workspaceKey === selected.workspaceKey) return;
    } else if (target.id === ctx.threadRef.current) {
      const recovery = ctx.reopen;
      if (!target.id || recovery?.threadId !== target.id || !sameSelection(recovery.workspace, selected)) return;
    }

    ctx.rememberReading();
    ctx.switchingRef.current = true;
    ctx.setSwitching(true);
    ctx.queuedEvents.current = [];
    if (projectChanged) ctx.setProjectError("");
    else {
      ctx.switchGeneration.current++;
      ctx.setError("");
    }

    const isCurrent = () => ctx.selectionRef.current !== null && sameSelection(selected, ctx.selectionRef.current) ;
    let received    = false                                                                                        ;
    try {
      const result = await requestSelection(ctx.api, selected, target);
      if (!result || !isCurrent()) return;
      received = true;
      ctx.applySelection(result, projectChanged);
      ctx.restoreReadingState(result, projectChanged);
      flush(ctx, result, projectChanged);
      if (projectChanged) ctx.onProject(target.project, target.destination);
      else ctx.onConversation();
    } catch (failure) {
      if (!received && !isCurrent()) return;
      if (!projectChanged) ctx.setError(String(failure));
      else {
        const message = failure instanceof Error ? failure.message : String(failure);
        if (ctx.projectListOpen()) ctx.setProjectError(message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ""));
        else ctx.setError(message);
      }
    } finally {
      ctx.switchingRef.current = false;
      ctx.setSwitching(false);
      // 취소·실패하면 선택은 바뀌지 않는다. 성공 시 이미 비운 대기열은 재처리하지 않는다.
      if (ctx.queuedEvents.current.length || ctx.resourceQueue.current.length) flush(ctx);
    }
  }

  return { selectConversation, changeProject };
}

function requestSelection(api: TransitionContext["api"], selected: WorkspaceSelection, target: Target) {
  if (target.kind === "conversation") {
    return target.id === null ? api.newConversation(selected) : api.openConversation(selected, target.id);
  }
  const { path, projectId } = target.project;
  return path ? api.switchProject(selected, projectId) : api.connectProject(selected, projectId);
}

function flush(ctx: TransitionContext, result?: ConversationSelection, projectChanged = false) {
  const selected  = ctx.selectionRef.current  ;
  const threadId  = ctx.threadRef.current     ;
  const events    = ctx.queuedEvents.current  ;
  const resources = ctx.resourceQueue.current ;
  ctx.queuedEvents.current = [];
  ctx.resourceQueue.current = [];

  if (!selected) return;
  const arrived = events.filter(event => sameSelection(event, selected) && belongsToConversation(event, threadId));
  if (result || arrived.length) ctx.consumeEvents(result?.events ?? [], arrived, Boolean(result), projectChanged);
  for (const snapshot of resources) ctx.acceptResources(snapshot);
}
