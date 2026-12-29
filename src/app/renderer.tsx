/**
 * Electron 창에 빌드 제목을 표시하고 세션 화면을 시작한다.
 *
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { createRoot } from "react-dom/client";
import { appBuildInfo } from "../platform/model/build-info";
import type { WwwApi } from "../shared";
import { SessionShell } from "../workspace/layout/session-shell";

declare global { interface Window { www: WwwApi } }

document.title = `WWW ${appBuildInfo.label}`;

createRoot(document.getElementById("root")!).render(<SessionShell/>);
