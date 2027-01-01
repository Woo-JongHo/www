/**
 * @moduleApi
 * @architecture arch.native.projects
 * @implements RESP-NATIVE-PROJECTS
 */
// 자유 형식 로그에서는 따옴표 안의 공백이나 쿠키 구분자 뒤의 값도 함께 가린다.
export function publicVerificationLog(text: string) {
  return text
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, "[REDACTED]")
    .replace(/\b(?:gh[pousr]_[\w-]{12,}|github_pat_[\w-]{12,}|sk-[\w-]{8,}|(?:AKIA|ASIA)[A-Z0-9]{16}|xox[baprs]-[\w-]+)/g, "[REDACTED]")
    .replace(/(\b[a-z][a-z\d+.-]{0,31}:\/\/)[^\s/@]+@/gi, "$1[REDACTED]@")
    .replace(/(\b(?:Bearer|Basic)[ \t]+)\S+/gi, "$1[REDACTED]")
    .replace(/((?:password|passwd|secret|token|api[-_]?key|authorization|cookie|access[-_]?key(?:[-_]?id)?)["']?[ \t]*[=:][ \t]*|--?(?:password|secret|token|api[-_]?key)[ \t]+)[^\r\n]+/gi, "$1[REDACTED]");
}
