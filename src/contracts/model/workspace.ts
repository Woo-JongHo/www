/**
 * @moduleApi
 * @architecture arch.native.protocol
 * @implements RESP-NATIVE-PROTOCOL
 */
/** 화면 전환의 목적지. 메뉴 표시와 탭 배치는 각 화면이 정한다. */
export type SidebarPage = "dashboard" | "rpa-standard" | "node-map" | "chat" | "work" | "ecosystem" | "reports" | "monitoring";
export type WorkspaceView = SidebarPage | "start" | "home" | "tests" | "fta-operations";
export type MonitorPanel = "activity" | "overview" | "events";

export interface WorkspaceInfo {
  name    : string        ;
  path    : string        ;
  branch  : string | null ;
  changes : number        ;
}

/** 실제 IPC 배달과 요청의 필수 선택 경계. */
export interface SelectionRef {
  sessionId?     : string ;
  workspaceKey   : string ;
  selectionEpoch : number ;
  processEpoch   : string ;
}

export interface WorkspaceSelection extends WorkspaceInfo, SelectionRef { hasRpaProfile?: boolean; isWww?: boolean; wwwWorkspaceKey?: string }

export interface ProjectInfo {
  projectId    : string  ;
  groupId      : string  ;
  group        : string  ;
  isWww?       : boolean ;
  workspaceKey : string  ;
  name         : string  ;
  path         : string  ;
  favorite     : boolean ;
}
