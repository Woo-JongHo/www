/**
 * 탐색 메뉴, 에이전트 상태, 대화 목록과 작업 폴더 정보를 표시한다.
 *
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import type { ReactNode, Ref        } from "react"               ;
import      { appBuildInfo          } from "../../platform/model/build-info"    ;
import type { WorkspaceInfo         } from "../../contracts/model/workspace"        ;
import      { LineIcon              } from "../line-icon"        ;
import      { ConversationList      } from "./conversation-list" ;
import type { ConversationListProps } from "./conversation-list" ;
import type {
              NavigationPage      ,
              SidebarPage         ,
              WorkspaceView
                                    } from "./navigation"        ;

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
      <WorkspaceHeader {...header}     />
      <WorkspaceNav    {...navigation} />
      <WorkspaceAgents {...agents}     />
      <WorkspaceFooter {...footer}     />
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
  sidebarToggle: ReactNode;
  projectButton: Ref<HTMLButtonElement>;
  openProjects(): void;
  sessionSwitcher: ReactNode;
}

function WorkspaceHeader({ sidebarToggle, projectButton, openProjects, sessionSwitcher }: HeaderProps) {
  const version = `커밋 ${appBuildInfo.commit} · 소스 ${appBuildInfo.sourceDigest}`;
  return (
    <>
      <div className="brand" title={version}><span>WWW <small data-testid="build-version">{appBuildInfo.label}</small></span>{sidebarToggle}</div>
      <div className="sec">
        <button
          className   = "secondary"
          title="프로젝트 목록" aria-label="프로젝트 목록"
          ref         = {projectButton}
          data-testid = "view-page-nav"
          onClick     = {openProjects}
        >
          <LineIcon kind="folder"/><span>← 프로젝트 목록</span>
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
  const { projectName, branch, view, monitorButton, navigate, visiblePages, hints } = props;

  return (
    <div>
      <div className="srow active">
        <span className="avatar">W</span>
        <span className="name">{projectName ?? "프로젝트 선택"}</span>
        <span className="right">{branch ?? "git 아님"}</span>
      </div>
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
    </div>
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
      title        = {title ?? label              }
      onClick      = {() => navigate(id)          }
    >
      <LineIcon kind={icon}/>
      <span className="nav-label">{label}</span>
      {hint && <span className={id === "chat" ? "nav-failure" : "nav-hint"}>{hint}</span>}
    </button>
  );
}

// ── 에이전트 상태와 대화 목록 ──────────────────────────────

function WorkspaceAgents({ status, conversations }: SidebarViewProps["agents"]) {
  return (
    <div className="agents">
      <AgentStatus text={status} />
      <ConversationList {...conversations} />
    </div>
  );
}

function AgentStatus({ text }: { text: string }) {
  return (
    <>
      <div className="group">CODEX</div>
      <div className="srow"><span className="agentmark"/><span>{text}</span></div>
    </>
  );
}

function WorkspaceFooter({ workspace }: SidebarViewProps["footer"]) {
  return (
    <div className="footer">
      <span className="muted">{workspace?.path}</span>
      <span>{workspace?.changes ?? 0} changes</span>
    </div>
  );
}
