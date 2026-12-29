/**
 * Electron 창에 테마와 세션 탭을 연결하고 탭마다 독립된 작업 공간을 유지한다.
 *
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import      { useEffect, useState } from "react"                             ;
import      { createRoot          } from "react-dom/client"                  ;
import      { appBuildInfo        } from "./platform/model/build-info"                      ;
import      { DEFAULT_CHAT_THEME  } from "./shared"                          ;
import type { ChatTheme, WwwApi   } from "./shared"                          ;
import      { SessionApiProvider  } from "./bridge/renderer/session-api"                     ;
import      { useSessions         } from "./workspace/switcher/use-sessions" ;
import      { WorkspaceApp        } from "./workspace/workspace-app"         ;

declare global { interface Window { www: WwwApi } }

document.title = `WWW ${appBuildInfo.label}`;

function SessionShell() {
  const [sidebarExpanded, setSidebarExpanded] = useState(true);
  const [agentOverride, setAgentOverride] = useState<boolean | null>(null);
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
                  sidebarExpanded = {sidebarExpanded}
                  onSidebarToggle = {() => setSidebarExpanded(open => !open)}
                  agentOverride   = {agentOverride}
                  onAgentChange   = {setAgentOverride}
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
