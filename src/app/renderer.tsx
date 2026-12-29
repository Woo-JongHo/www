/**
 * Electron 창에 테마와 세션 탭을 연결하고 탭마다 독립된 작업 공간을 유지한다.
 *
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import      { useEffect, useState, type ComponentProps } from "react"                             ;
import      { createRoot          } from "react-dom/client"                  ;
import      { appBuildInfo        } from "../platform/model/build-info"                      ;
import type { WwwApi } from "../shared";
import { SessionShell } from "../workspace/layout/session-shell";

declare global { interface Window { www: WwwApi } }

document.title = `WWW ${appBuildInfo.label}`;

// 좌우 패널의 수동 선택과 화면 너비는 창당 한 번만 구독하고, 탭별 화면과 포커스는 유지한다.
function useWindowPanels(): ComponentProps<typeof SessionShell>["panels"] {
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

function WindowRoot() {
  const panels = useWindowPanels();
  return <SessionShell panels={panels}/>;
}

createRoot(document.getElementById("root")!).render(<WindowRoot/>);
