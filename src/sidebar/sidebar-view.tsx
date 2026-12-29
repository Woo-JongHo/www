/**
 * 탐색 메뉴, 에이전트 상태, 대화 목록과 작업 폴더 정보를 표시한다.
 *
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import type { ReactNode, Ref        } from "react"               ;
import type { WorkspaceInfo, SidebarPage, WorkspaceView } from "../contracts/model/workspace"        ;
import      { LineIcon              } from "./line-icon"        ;
import      { ConversationList      } from "./conversation-list" ;
import type { ConversationListProps } from "./conversation-list" ;
import type { NavigationPage } from "./navigation"        ;

interface SidebarViewProps {
  layout     : { id: string; hidden: boolean; mode: string }                          ;
  header     : HeaderProps                                              ;
  navigation : NavigationProps                                          ;
  agents     : { status: string; conversations: ConversationListProps } ;
  footer     : { workspace: WorkspaceInfo | null }                      ;
}

export function SidebarView(props: SidebarViewProps) {
  const { layout, header, navigation, agents, footer } = props;

  return (
    <WorkspaceLayout {...layout}>
      <WorkspaceHeader {...header} projectName={navigation.projectName} branch={navigation.branch} />
      <WorkspaceNav    {...navigation} />
      <div className="agents">
        <ConversationList {...agents.conversations} />
      </div>
      <WorkspaceFooter {...footer} status={agents.status} />
    </WorkspaceLayout>
  );
}

type LayoutProps = SidebarViewProps["layout"] & { children: ReactNode };

function WorkspaceLayout({ id, hidden, mode, children }: LayoutProps) {
  return (
    <aside data-sidebar-mode={mode} id={id} className="sidebar target-sidebar" hidden={hidden}>
      {children}
    </aside>
  );
}

// ── 프로젝트와 세션 전환 ──────────────────────────────────

export interface HeaderProps {
  brand: ReactNode;
  projectButton: Ref<HTMLButtonElement>;
  openProjects(): void;
  sessionSwitcher: ReactNode;
}

function WorkspaceHeader(props: HeaderProps & Pick<NavigationControls, "projectName" | "branch">) {
  const { brand, projectButton, openProjects, sessionSwitcher, projectName, branch } = props;
  return (
    <>
      {brand}
      <div className="sec">
        <button
          className   = "srow active project-switch"
          title       = {["프로젝트 목록", projectName, branch].filter(Boolean).join(" · ")}
          aria-label  = "프로젝트 목록"
          ref         = {projectButton}
          data-testid = "view-page-nav"
          onClick     = {openProjects}
        >
          <LineIcon kind="folder"/>
          <span className="project-identity">
            <span className="name">{projectName ?? "프로젝트 선택"}</span>
            {projectName && <span className="project-branch">{branch ?? "git 아님"}</span>}
          </span>
          <span className="project-switch-icon"><LineIcon kind="switch"/></span>
        </button>
      </div>
      {sessionSwitcher}
    </>
  );
}

// ── 화면 선택 ──────────────────────────────────────────────

export interface NavigationControls {
  projectName?  : string                 ;
  branch?       : string | null          ;
  view          : WorkspaceView          ;
  monitorButton : Ref<HTMLButtonElement> ;
  navigate(page: SidebarPage): void;
}

interface NavigationProps extends NavigationControls {
  visiblePages: readonly NavigationPage[];
  hints: Partial<Record<SidebarPage, string>>;
}

function WorkspaceNav(props: NavigationProps) {
  const { view, monitorButton, navigate, visiblePages, hints } = props;

  return (
      <nav className="workspace-nav" aria-label="화면 선택">
        {visiblePages.map(page => (
          <NavigationButton
            key       = {page.id                                             }
            page      = {page                                                }
            current   = {page.id === view                                    }
            hint      = {hints[page.id]                                      }
            buttonRef = {page.id === "monitoring" ? monitorButton : undefined}
            navigate  = {navigate                                            }
          />
        ))}
      </nav>
  );
}

interface NavigationButtonProps {
  page       : NavigationPage         ;
  current    : boolean                ;
  hint?      : string                 ;
  buttonRef? : Ref<HTMLButtonElement> ;
  navigate(page: SidebarPage): void;
}

function NavigationButton(props: NavigationButtonProps) {
  const { page, current, hint, buttonRef, navigate } = props ;
  const { id, icon, label, title                   } = page  ;

  return (
    <button
      ref          = {buttonRef                   }
      data-testid  = {`${id}-nav`                 }
      aria-current = {current ? "page" : undefined}
      aria-label   = {title ?? label              }
      title        = {hint ? `${label} · ${hint}` : title ?? label}
      aria-description = {hint || undefined}
      onClick      = {() => navigate(id)          }
    >
      <LineIcon kind={icon}/>
      <span className="nav-label">{label}</span>
      {hint && <span className={id === "chat" ? "nav-failure" : "nav-hint"}>{hint}</span>}
    </button>
  );
}

function WorkspaceFooter({ workspace, status }: SidebarViewProps["footer"] & { status: string }) {
  return (
    <div className="footer">
      <div className="sidebar-status">
        <strong>Codex</strong>
        <span className="agentmark"/><span title={status}>{status}</span>
        {workspace && <span className="sidebar-changes">변경 {workspace.changes}개</span>}
      </div>
      {workspace && <span className="sidebar-path" title={workspace.path}>{workspace.path}</span>}
    </div>
  );
}
