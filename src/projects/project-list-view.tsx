/**
 * 프로젝트 선택 화면을 표시하고 사용자 선택을 상위 작업 공간에 전달한다.
 *
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import type { ReactNode, Ref       } from "react"          ;
import type { ProjectInfo          } from "../contracts/model/workspace"   ;
import type { groupCatalogProjects } from "./session-tabs" ;

import { LineIcon } from "../sidebar/line-icon";

interface ProjectActions {
  workspaceKey?    : string  ;
  selectionBlocked : boolean ;
  favoritePending  : boolean ;
  onOpen    (item: ProjectInfo): void;
  onFavorite(item: ProjectInfo): void;
  onConnect (item: ProjectInfo): void;
}

export interface ProjectListViewProps extends ProjectActions {
  id              : string                                  ;
  hidden          : boolean                                 ;
  sidebarToggle? : ReactNode;
  sidebarMode? : string;
  panelRef        : Ref<HTMLElement>                        ;
  buildLabel      : string                                  ;
  canClose        : boolean                                 ;
  sessionSwitcher : ReactNode                               ;
  groups          : ReturnType<typeof groupCatalogProjects> ;
  empty           : boolean                                 ;
  ftaName?        : string                                  ;
  error           : string                                  ;
  onClose     (): void;
  onHome      (): void;
  onOperations(): void;
  onMap       (): void;
}

export function ProjectListView(props: ProjectListViewProps) {
  const {
    id              ,
    hidden          ,
    sidebarMode, sidebarToggle,
    panelRef        ,
    buildLabel      ,
    canClose        ,
    sessionSwitcher ,
    groups          ,
    empty           ,
    ftaName         ,
    error           ,
    onClose         ,
    onHome          ,
    onOperations    ,
    onMap           ,
    ...actions
  } = props;

  return (
    <aside
      id         = {id                                                             }
      hidden     = {hidden                                                         }
      ref        = {panelRef                                                       }
      onKeyDown  = {event => { if (event.key === "Escape" && canClose) onClose(); }}
      data-sidebar-mode={sidebarMode}
      className  = "sidebar home-sidebar"
      aria-label = "프로젝트 선택"
    >
      <div className="brand"><span>WWW <small>{buildLabel}</small></span>{sidebarToggle}</div>
      <div className="home-list-actions">
        {canClose && <button className="secondary" data-testid="project-list-close" onClick={onClose}>현재 화면으로 돌아가기</button>}
        <button className="secondary" data-testid="global-dashboard-nav" onClick={onHome} title="전체 대시보드" aria-label="전체 대시보드"><LineIcon kind="dashboard"/><span>전체 대시보드</span></button>
      </div>
      {sessionSwitcher}
      <div className="home-project-groups">
        {groups.map(group => (
          <section key={group.id} data-group-id={group.id}>
            <div className="home-project-heading"><strong>{group.label}</strong></div>
            <ul className="home-project-list" aria-label={`${group.label} 프로젝트`}>
              {group.projects.map(item => <ProjectRow key={item.projectId} item={item} {...actions} />)}
            </ul>
          </section>
        ))}
        {empty && <p className="muted home-project-empty">등록된 프로젝트가 없습니다.</p>}
      </div>
      {ftaName !== undefined && <button className="secondary" onClick={onOperations}>FTA 원산지 운영</button>}
      {ftaName !== undefined && <button className="secondary" type="button" data-testid="fta-map-saved" onClick={onMap}>{ftaName} Node Map</button>}
      {error && <p role="alert">{error}</p>}
      <p className="muted home-scope-note">프로젝트를 선택하기 전 전체 작업 기록을 볼 수 있습니다.</p>
    </aside>
  );
}

function ProjectRow(props: ProjectActions & { item: ProjectInfo }) {
  const { item, workspaceKey, selectionBlocked, favoritePending, onOpen, onFavorite, onConnect } = props;
  const selected = Boolean(item.path && item.workspaceKey === workspaceKey)                  ;
  const testId   = selected ? "open-current-workspace" : item.isWww ? "open-www" : undefined ;
  // 전환이 막힌 동안에도 현재 작업 공간으로 돌아갈 수 있다.
  const blocked = workspaceKey === undefined || (selectionBlocked && !selected);

  return (
    <li className="home-project-row" data-project-id={item.projectId}>
      <button
        type         = "button"
        className    = {item.isWww ? "home-project-entry home-www" : "home-project-entry"}
        aria-current = {selected || undefined                                            }
        data-testid  = {testId                                                           }
        disabled     = {!item.path || blocked                                            }
        onClick      = {() => onOpen(item)                                               }
        title        = {item.path || undefined                                           }
      >
        {item.name}
      </button>
      {item.path ? (
        <button
          type         = "button"
          className    = "home-project-favorite"
          aria-label   = {`${item.name} 즐겨찾기 ${item.favorite ? "해제" : "추가"}`}
          aria-pressed = {item.favorite                                             }
          onClick      = {() => onFavorite(item)                                    }
          disabled     = {favoritePending                                           }
        >
          {item.favorite ? "★" : "☆"}
        </button>
      ) : (
        <button
          type        = "button"
          className   = "secondary"
          data-testid = "connect-project"
          aria-label  = {`${item.name} 폴더 연결`}
          onClick     = {() => onConnect(item)   }
          disabled    = {blocked                 }
        >
          폴더 연결
        </button>
      )}
    </li>
  );
}
