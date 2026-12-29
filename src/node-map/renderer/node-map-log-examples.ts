/**
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import type { MapLog, MapLogExample } from "../../contracts/model/node-map";

// 연결한 지도의 로그 형식에만 가상 값을 넣는다. 실제 실행값은 번들에 저장하지 않는다.
export function examplesForUnit(unitId: string, logs: MapLog[]): MapLogExample[] {
  const result: MapLogExample[] = [];
  for (const log of logs) {
    if (/(?:[A-Z]:[\\/]|\\\\|\/Users\/|\/home\/)/i.test(log.text)) continue;
    const runner = log.kind === "runner";
    const values = runner ? [unitId, "0.3초", "ok"] : [];
    const message = log.text.replace(/%%|%(?:\.\d+)?[dsrf]/g, token => {
      if (token === "%%") return "%";
      if (runner) return values.shift() ?? "예시";
      if (token === "%d") return "1";
      if (token.endsWith("f")) return "1.0";
      return token === "%r" ? "'예시'" : "예시";
    });
    if (!message.trim() || /%(?:\.\d+)?[a-z]/i.test(message)) continue;
    result.push({ kind: log.kind, level: log.level, message, source: "illustrative", path: log.path, line: log.line });
  }
  return result;
}
