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
  { id : "node-map"     , icon : "map"    , label : "Node Map" , title : undefined          },
  { id : "chat"         , icon : "chat"   , label : "대화"     , title : "대화"             },
  { id : "ecosystem"    , icon : "map"    , label : "생태계"   , title : "생태계 구조 지도" },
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
  const visiblePages = pages.filter(({ id }) => {
    if (id === "rpa-standard") return props.showRpaStandard;
    if (id === "node-map") return props.projectId === "fta-origin";
    return true;
  });

  const hints: Partial<Record<SidebarPage, string>> = {
    chat      : props.failedDraft ? "실패한 요청 확인" : "" ,
    ecosystem : "구조 지도"                                 ,
    reports   : props.reportHint || "작업 이야기"           ,
  };

  return { visiblePages, hints };
}
