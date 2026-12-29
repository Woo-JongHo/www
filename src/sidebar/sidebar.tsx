/**
 * 작업 공간 상태를 사이드바 화면에 연결한다. 세션 전환과 포커스 복원은 App이 담당한다.
 *
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { appBuildInfo } from "../platform/model/build-info";
import type { WorkspaceInfo                   } from "../contracts/model/workspace"        ;
import type { ConversationListProps           } from "./conversation-list" ;
import      { sidebarNavigation               } from "./navigation"        ;
import type { NavigationState                 } from "./navigation"        ;
import      { SidebarView                     } from "./sidebar-view"      ;
import type { HeaderProps, NavigationControls } from "./sidebar-view"      ;

export function WorkspaceBrand({ projectListOpen, children }: { projectListOpen: boolean; children: React.ReactNode }) {
  return <div className="brand" title={`커밋 ${appBuildInfo.commit} · 소스 ${appBuildInfo.sourceDigest}`}>
    <span>WWW <small data-testid={projectListOpen ? undefined : "build-version"}>{appBuildInfo.label}</small></span>
    {children}
  </div>;
}

interface SidebarProps {
  sidebarMode : string;
  id            : string                                ;
  hidden        : boolean                               ;
  header        : HeaderProps                           ;
  navigation    : NavigationControls & NavigationState  ;
  status        : string                                ;
  conversations : Omit<ConversationListProps, "hidden"> ;
  workspace     : WorkspaceInfo | null                  ;
}

export function WorkspaceSidebar(props: SidebarProps) {
  const { id, hidden, navigation, status, conversations, workspace } = props      ;
  const { projectName, branch, view, monitorButton, navigate       } = navigation ;
  const menu = sidebarNavigation(navigation)                                         ;
  const list = { ...conversations, hidden: view !== "chat" && view !== "ecosystem" } ;

  const sidebar = {
    layout     : { id, hidden, mode: props.sidebarMode }                                                  ,
    header     : props.header                                                    ,
    navigation : { projectName, branch, view, monitorButton, navigate, ...menu } ,
    agents     : { status, conversations: list }                                 ,
    footer     : { workspace }                                                   ,
  };

  return <SidebarView {...sidebar} />;
}
