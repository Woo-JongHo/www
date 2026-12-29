/**
 * 자동완성 순서와 인자 허용 여부는 파서와 입력창이 같은 목록을 사용한다.
 * @architecture arch.chat.sessions.reading
 * @implements RESP-CHAT-SESSIONS-READING
 */
import type { NativeGoalAction } from "../../contracts/model/chat";

const commands = [
  { name: "model",   arguments: false, duringTurn: false },
  { name: "compact", arguments: false, duringTurn: false },
  { name: "btw",     arguments: true,  duringTurn: true  },
  { name: "goal",    arguments: true,  duringTurn: false },
  { name: "theme",   arguments: false, duringTurn: false },
] as const;

export function slashCommand(text: string) {
  const value = text.trim();
  const [token] = value.split(/\s+/, 1);
  return commands.find(command => token === "/" + command.name && (command.arguments || value === token))?.name ?? null;
}

export function slashOptionsFor(draft: string, working: boolean) {
  if (!/^\/\S*$/.test(draft)) return [];
  return commands.filter(command => !working || command.duringTurn)
    .map(command => "/" + command.name).filter(option => option.startsWith(draft));
}


export function goalAction(command: string): NativeGoalAction {
  const objective = command.slice("/goal".length).trim();
  if (!objective) return { operation: "get" };
  if (objective === "pause" || objective === "resume" || objective === "clear") return { operation: objective };
  return { operation: "set", objective };
}
