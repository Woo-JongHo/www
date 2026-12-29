/**
 * Electron 창에 테마와 세션 탭을 연결하고 탭마다 독립된 작업 공간을 유지한다.
 *
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import      { useEffect, useState, type ComponentProps } from "react"                             ;
import      { createRoot          } from "react-dom/client"                  ;
import      { appBuildInfo        } from "../platform/model/build-info"                      ;
import { DEFAULT_CHAT_THEME, type ChatTheme } from "../contracts/model/chat";
import type { WwwApi } from "../shared";
import      { SessionApiProvider  } from "../bridge/renderer/session-api"                     ;
import      { useSessions         } from "../projects/use-sessions" ;
import      { WorkspaceApp } from "../workspace/layout/workspace-app"         ;

declare global { interface Window { www: WwwApi } }

document.title = `WWW ${appBuildInfo.label}`;

// 좌우 패널의 수동 선택과 화면 너비는 창당 한 번만 구독하고, 탭별 화면과 포커스는 유지한다.
function useWindowPanels(): ComponentProps<typeof WorkspaceApp>["panels"] {
  const [sidebarExpanded, setSidebarExpanded] = useState(true);
  const [agentOverride, onAgentChange] = useState<boolean | null>(null);
  const [compactChat, setCompactChat] = useState(() => window.matchMedia("(max-width: 1040px)").matches);
  useEffect(() => {
    const media  = window.matchMedia("(max-width: 1040px)") ;
    const update = () => setCompactChat(media.matches)      ;
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return {
    navigationOpen: sidebarExpanded,
    toggleNavigation: () => setSidebarExpanded(open => !open),
    expandNavigation: () => setSidebarExpanded(true),
    agentOpen: inChat => agentOverride ?? (inChat && !compactChat),
    setAgentOpen: onAgentChange,
  };
}

function SessionShell() {
  const panels = useWindowPanels();
  const [theme, setTheme] = useState<ChatTheme | null>(null);
  useEffect(() => {
    let disposed = false;
    void window.www.chatTheme().then(
      value => { if (!disposed) setTheme(value); },
      () => { if (!disposed) setTheme(DEFAULT_CHAT_THEME); },
    );
    return () => { disposed = true; };
  }, []);
  const saveTheme = async (selected: ChatTheme) => {
    setTheme(await window.www.setChatTheme(selected));
  };
  const { sessions, activeId, initialId, error, onCloseState, tabControls } = useSessions();
  const currentTheme = theme ?? DEFAULT_CHAT_THEME;

  return (
    <div className="session-shell" data-chat-theme={currentTheme}>
      <div className="session-surfaces">
        {sessions.length === 0 && <p role="status">{error || "대화 탭을 준비하고 있습니다."}</p>}
        {sessions.map(session => {
          const active = session.id === activeId;
          return (
            <section
              key             = {session.id                   }
              id              = {`session-panel-${session.id}`}
              role            = "tabpanel"
              aria-label      = {session.title                }
              data-session-id = {session.id                   }
              data-chat-theme = {currentTheme                 }
              className       = "session-surface"
              hidden          = {!active                      }
            >
              <SessionApiProvider id={session.id}>
                <WorkspaceApp
                  panels        = {panels                          }
                  session       = {session                         }
                  theme         = {currentTheme                    }
                  themeReady    = {theme !== null                  }
                  onThemeChange = {saveTheme                       }
                  active        = {active                          }
                  initial       = {session.id === initialId        }
                  onCloseState  = {onCloseState                    }
                  sessionTabs   = {active ? tabControls : undefined}
                />
              </SessionApiProvider>
            </section>
          );
        })}
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<SessionShell/>);
