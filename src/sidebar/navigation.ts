/**
 * 프로젝트와 대화 상태에 따라 표시할 메뉴와 안내 문구를 결정한다.
 *
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import type { SidebarPage } from "../contracts/model/workspace";

const pages = [
  { id : "dashboard"    , icon : "dashboard"    , label : "대시보드" , title : undefined          },
  { id : "rpa-standard" , icon : "map"    , label : "RPA 표준" , title : undefined          },
  { id : "chat"         , icon : "chat"   , label : "대화"     , title : "대화"             },
  { id : "work"         , icon : "work"   , label : "Work"     , title : "Work"             },
  { id : "ecosystem"    , icon : "network", label : "Node Map" , title : "Node Map"         },
  { id : "reports"      , icon : "report" , label : "리포트"   , title : "리포트"           },
  { id : "monitoring"   , icon : "monitor"    , label : "모니터링" , title : "세션 모니터링"    },
] as const satisfies readonly { id: SidebarPage; icon: string; label: string; title?: string }[];

export type NavigationPage = typeof pages[number];

export interface NavigationState {
  projectId?      : string  ;
  showRpaStandard : boolean ;
  failedDraft     : boolean ;
  reportHint      : string  ;
}

export function sidebarNavigation(props: NavigationState) {
  const visiblePages = pages.filter(({ id }) => id !== "rpa-standard" || props.showRpaStandard);

  const hints: Partial<Record<SidebarPage, string>> = {
    chat      : props.failedDraft ? "실패한 요청 확인" : "" ,
    reports   : props.reportHint                            ,
  };

  return { visiblePages, hints };
}
