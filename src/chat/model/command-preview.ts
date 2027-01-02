/**
 * @architecture arch.chat.messages.preview
 * @implements RESP-CHAT-MESSAGES-PREVIEW
 */
export interface SyntaxToken {
  text: string;
  kind: 'executable' | 'key' | 'path' | 'string' | 'number' | 'literal' | 'option' | 'plain'
    | 'muted' | 'keyword' | 'function' | 'comment' | 'success' | 'warning' | 'error' | 'duration';
}

export function jsonTokens(text: string): SyntaxToken[] {
  return (text.match(/"(?:\\[\s\S]|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null|\s+|./g) ?? []).map((token, index, tokens) => ({
    text: token,
    kind: token.startsWith('"') ? ((tokens[index + 1] === ':' || (tokens[index + 1]?.trim() === '' && tokens[index + 2] === ':')) ? 'key' : 'string')
      : /^-?\d/.test(token) ? 'number' : /^(true|false|null)$/.test(token) ? 'literal' : 'plain',
  }));
}

export function shellTokens(text: string): SyntaxToken[] {
  const wrapper = /^(\s*(?:\/(?:[^\s/]+\/)*)?(?:ba|z|da|k)?sh\s+-[il]*c\s+)(["'])([\s\S]*)\2(\s*)$/.exec(text);
  if (!wrapper) return shellBody(text);
  const [, prefix, quote, body, trailing] = wrapper;
  return [
    { text: prefix + quote, kind: "muted" },
    ...shellBody(body),
    { text: quote + trailing, kind: "muted" },
  ];
}

function shellBody(text: string): SyntaxToken[] {
  let executable = true;
  return (text.match(/'(?:[^']*)'|"(?:\\[\s\S]|[^"\\])*"|\s+|&&|\|\||[|;&()]|[^\s'"|;&()]+|./g) ?? []).map((token, index, parts) => {
    if (/^\s+$/.test(token)) {
      if (token.includes("\n") && !/(?:^|[^\\])(?:\\\\)*\\$/.test(parts[index - 1] ?? "")) executable = true;
      return { text: token, kind: 'plain' as const };
    }
    if (/^(?:&&|\|\||[|;&])$/.test(token)) {
      executable = true;
      return { text: token, kind: 'plain' as const };
    }
    if (/^["']/.test(token)) return { text: token, kind: 'string' as const };
    if (executable && !/^[A-Za-z_][A-Za-z0-9_]*=/.test(token)) {
      executable = false;
      return { text: token, kind: 'executable' as const };
    }
    if (/^--?[a-zA-Z0-9]/.test(token)) return { text: token, kind: 'option' as const };
    if (/(?:^|=)(?:\.{1,2}[\\/]|[\\/]|~[\\/]|[A-Za-z]:[\\/])/.test(token) || /\/|\.\w+$/.test(token)) {
      return { text: token, kind: 'path' as const };
    }
    return { text: token, kind: 'plain' as const };
  });
}

function mark(tokens: SyntaxToken[], line: string, pattern: RegExp, classify: (word: string, match: RegExpExecArray) => SyntaxToken["kind"]) {
  let start = 0;
  for (const match of line.matchAll(pattern)) {
    if (match.index > start) tokens.push({ text: line.slice(start, match.index), kind: "plain" });
    tokens.push({ text: match[0], kind: classify(match[0], match) });
    start = match.index + match[0].length;
  }
  if (start < line.length) tokens.push({ text: line.slice(start), kind: "plain" });
}

function addCode(tokens: SyntaxToken[], line: string) {
  const syntax = /\/\/[^\r\n]*|#[^\r\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b(?:const|let|var|if|else|for|while|return|throw|new|function|class|import|export|from|async|await|def|try|catch|except|raise|type|interface|fn|pub|use|match|true|false|null|undefined|None|True|False)\b|\b([a-zA-Z_$][\w$]*)(?=\s*\()|\b\d+(?:\.\d+)?\b/g;
  mark(tokens, line, syntax, (word, match) => {
    if (/^(?:\/\/|#)/.test(word)                                    ) return "comment";
    if (/^["'`]/.test(word)                                         ) return "string";
    if (/^\d/.test(word)                                            ) return "number";
    if (/^(?:true|false|null|undefined|None|True|False)$/.test(word)) return "literal";
    return match[1] ? "function" : "keyword";
  });
}

function addLogText(tokens: SyntaxToken[], line: string): void {
  const trace = /^([ \t]*)(at[ \t]+\S[^\r\n]*|File[ \t]+"[^"\r\n]+", line \d+[^\r\n]*)/.exec(line);
  if (trace) {
    const [prefix, indent, frame] = trace;
    if (indent) tokens.push({ text: indent, kind: "plain" });
    if (frame) tokens.push({ text: frame, kind: "option" });
    if (line.length > prefix.length) tokens.push({ text: line.slice(prefix.length), kind: "plain" });
    return;
  }

  const stat = /^([ \t]*)(\S[^|\r\n]*?\S|\S)[ \t]+\|[ \t]+\d+/.exec(line);
  if (stat) {
    if (stat[1]) tokens.push({ text: stat[1], kind: "plain" });
    tokens.push({ text: stat[2], kind: "path" });
    line = line.slice(stat[1].length + stat[2].length);
  }
  const code = /^\s*(?:\/\/|# |(?:const|let|var|function|import|export|return|throw|class|async|await|def|from|raise|fn|pub|interface|type)\s|(?:if|for|while|catch)\s*\(|[\w$.]+\s*(?:\(|=(?!=)|:\s+[^,]+,))/;
  if (!stat && code.test(line) && !/^\s*(?:ERROR|WARN|INFO|DEBUG|FATAL|\w+Error)\b/i.test(line)) {
    addCode(tokens, line);
    return;
  }

  const summary = stat || /\b(?:expect\(\) calls?|tests? across|files? changed|insertions?|deletions?|passed|failed|skipped|pass|fail)\b|\b\d+(?:\.\d+)?(?:ms|µs|s)\b/i.test(line);
  const markers = /<\/?[A-Z][^<>\r\n]*>|<!DOCTYPE[ \t]+html[^<>\r\n]*>|\b(?:ERROR|WARN(?:ING)?|INFO|DEBUG|FATAL|[A-Z][A-Z0-9_]{0,64}(?:Error|Exception))\b/gi;
  const results = /\b\d+(?:\.\d+)?(?:ms|µs|s)\b|\b(?:\d+[ \t]+)?(?:pass(?:ed)?|fail(?:ed)?|skipped|insertions?|deletions?)\b|\b\d+\b|(?<=[\d (])\++|(?<=[\d (+])-+|\b(?:error|warn(?:ing)?|fatal|debug|info)\b/gi;
  mark(tokens, line, summary ? results : markers, word => {
    if (word.startsWith("<")                      ) return "key";
    if (/^\d+(?:\.\d+)?(?:ms|µs|s)$/.test(word)   ) return "duration";
    if (/^\d+$/.test(word)                        ) return "number";
    if (/warn|skipped/i.test(word)                ) return "warning";
    if (/^(?:info|debug)$/i.test(word)            ) return "option";
    if (/^\+|pass|insertion|^0\s+fail/i.test(word)) return "success";
    return "error";
  });
}

/** 렌더러에 텍스트 토큰만 전달하고, 혼합 출력의 공백과 구분자를 보존한다. */
export function commandLogTokens(text: string): SyntaxToken[] {
  if (text.length <= 32768 && /^[\s]*[\[{]/.test(text)) {
    try {
      JSON.parse(text);
      return jsonTokens(text);
    } catch { /* 완전한 JSON이 아니면 줄 단위 로그로 계속 처리한다. */ }
  }
  const tokens: SyntaxToken[] = []    ;
  let inHunk                  = false ;
  for (const line of text.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
    if (/^(?:diff --git |index [a-f\d]+\.\.|@@ |--- |\+\+\+ )/.test(line)) {
      inHunk = line.startsWith("@@ ");
      tokens.push({ text: line, kind: "key" });
      continue;
    }
    if (inHunk && /^[+-]/.test(line)) {
      tokens.push({ text: line, kind: line[0] === "+" ? "success" : "error" });
      continue;
    }
    if (!line.startsWith(" ")) inHunk = false;
    const start = line.search(/[\[{](?=[ \t]*(?:["{[}\]\d-]|true|false|null))/);
    if (start >= 0 && line.length - start <= 32768) {
      const fragment = line.slice(start);
      try {
        JSON.parse(fragment);
        addLogText(tokens, line.slice(0, start));
        tokens.push(...jsonTokens(fragment));
        continue;
      } catch { /* 불완전한 조각은 로그 텍스트로 보존한다. */ }
    }
    addLogText(tokens, line);
  }
  return tokens;
}

export function commandOutput(output: string, running: boolean, incomplete: boolean): {
  text: string;
  json: boolean;
  review: 'pass' | 'fail' | 'not_run' | null;
} {
  const raw = { text: output, json: false, review: null } as const;
  if (running || incomplete || output.length > 32768 || !/^[\s]*[\[{]/.test(output)) return raw;
  let value: unknown;
  try { value = JSON.parse(output); } catch { return raw; }
  let review: 'pass' | 'fail' | 'not_run' | null = null;
  if (value && typeof value === 'object' && !Array.isArray(value)
    && 'id' in value && typeof value.id === 'string' && value.id.startsWith('review-')
    && 'provider' in value && typeof value.provider === 'string'
    && 'model' in value && typeof value.model === 'string' && 'verdict' in value
    && (value.verdict === 'pass' || value.verdict === 'fail' || value.verdict === 'not_run')) review = value.verdict;
  const unformatted = { ...raw, review };
  const tokens = jsonTokens(output).filter(token => token.text.trim()).map(token => token.text);
  let depth = 0;
  let formatted = '';
  const newline = () => '\n' + '  '.repeat(depth);
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token === '{' || token === '[') {
      if (++depth > 24) return unformatted;
      formatted += token;
      if (tokens[index + 1] !== '}' && tokens[index + 1] !== ']') formatted += newline();
    } else if (token === '}' || token === ']') {
      depth--;
      if (tokens[index - 1] !== '{' && tokens[index - 1] !== '[') formatted += newline();
      formatted += token;
    } else formatted += token === ',' ? ',' + newline() : token === ':' ? ': ' : token;
    if (formatted.length > 32768) return unformatted;
  }
  return { text: formatted, json: true, review };
}
