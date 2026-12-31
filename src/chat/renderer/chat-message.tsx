/**
 * @architecture arch.chat.messages.markdown
 * @implements RESP-CHAT-MESSAGES-MARKDOWN
 */
import { Children, createContext, isValidElement, memo, useContext, useState, type ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Link, LinkReference, Root, RootContent } from "mdast";
import type { SelectionRef } from "../../contracts/model/workspace";

export function externalChatUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function nodeText(node: ReactNode): string {
  return Children.toArray(node).map((child): string => {
    if (typeof child === "string" || typeof child === "number") return String(child);
    if (isValidElement<{ children?: ReactNode }>(child)) return nodeText(child.props.children);
    return "";
  }).join("");
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [status, setStatus] = useState("");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("복사됨");
    } catch {
      setStatus("복사 실패");
    }
  };
  return <button type="button" className="chat-copy" onClick={() => { void copy(); }} aria-label={label}><span aria-live="polite">{status || label}</span></button>;
}

const shellLabels = new Map([
  ["language-bash", "Bash"],
  ["language-git-bash", "Git Bash"],
  ["language-sh", "sh"],
  ["language-shell", "셸"],
  ["language-zsh", "Zsh"],
]);

function CodeBlock({ children, shell, copyText }: { children: ReactNode; shell?: string; copyText?: string }) {
  const text = copyText ?? nodeText(children).replace(/\n$/, "");
  return <div className={shell ? "chat-code is-shell" : "chat-code"}>
    <div className="chat-code-heading"><span>{shell ?? "코드"}</span><CopyButton text={text} label="코드 복사"/></div>
    <pre tabIndex={shell ? 0 : undefined} aria-label={shell ? `${shell} 명령` : undefined}>{children}</pre>
  </div>;
}

function promptCommands(source: string) {
  const header = /^\S+@\S+[ \t]+(?:MINGW(?:32|64)|MSYS|UCRT64|CLANG64)(?:[ \t]+[^\r\n]*)?\r?\n/.exec(source);
  if (!header) return null;

  const prompts = source.slice(header[0].length);
  if (!prompts.split(/\r?\n/).every(line => /^\$ \S/.test(line))) return null;
  return prompts.replace(/^\$ /gm, "");
}

interface ChatMessageProps {
  text       : string                  ;
  streaming? : boolean                 ;
  onQuote?   : (quote: string) => void ;
  label?     : string                  ;
}

const MarkdownCode: NonNullable<Components["pre"]> = ({ children, node }) => {
  const code = node?.children[0];
  if (code?.type !== "element" || code.tagName !== "code") return <CodeBlock>{children}</CodeBlock>;
  const classes = code.properties.className;
  if (!Array.isArray(classes)) return <CodeBlock>{children}</CodeBlock>;
  const shell = classes.find(name => typeof name === "string" && shellLabels.has(name));
  return <CodeBlock shell={typeof shell === "string" ? shellLabels.get(shell) : undefined}>{children}</CodeBlock>;
};

const MarkdownSource = createContext("");
export const ChatLinkSelection = createContext<SelectionRef | null>(null);

const MarkdownParagraph: NonNullable<Components["p"]> = ({ children, node }) => {
  const source = useContext(MarkdownSource);
  const { start, end } = node?.position ?? {};
  if (start?.offset === undefined || end?.offset === undefined) return <p>{children}</p>;

  const paragraph = source.slice(start.offset, end.offset);

  const commands = promptCommands(paragraph);
  return commands === null ? <p>{children}</p> : <CodeBlock shell="Git Bash" copyText={commands}><code>{paragraph}</code></CodeBlock>;
};

const MarkdownImage: NonNullable<Components["img"]> = ({ alt }) => <span className="chat-image-note">이미지: {alt || "설명 미제공"}</span>;

const isAbsoluteLink = (url: string) => /^\/(?!\/)/.test(url);

/** Markdown이 URI 문자열로 바꾸기 전에 절대 경로의 원문을 보존한다. */
function remarkAbsolutePaths() {
  return (tree: Root) => {
    const definitions = new Map<string, string>();
    const references: LinkReference[] = [];
    const preserve = (node: Link | LinkReference, url: string) => {
      if (isAbsoluteLink(url)) {
        node.data = { ...node.data, hProperties: { ...node.data?.hProperties, "data-chat-absolute-path": url } };
      }
    };
    function visit(node: Root | RootContent) {
      if (node.type === "link") preserve(node, node.url);
      if (node.type === "definition") {
        const id = node.identifier.toUpperCase();
        if (!definitions.has(id)) definitions.set(id, node.url);
      }
      if (node.type === "linkReference") references.push(node);
      if ("children" in node) node.children.forEach(visit);
    }
    visit(tree);
    for (const reference of references) preserve(reference, definitions.get(reference.identifier.toUpperCase()) ?? "");
  };
}

function markdownLink(url: string): string | undefined {
  return externalChatUrl(url) ?? (/^file:/i.test(url) || isAbsoluteLink(url) ? url : undefined);
}

const MarkdownAnchor: NonNullable<Components["a"]> = ({ children, href, node }) => {
  const local = node?.properties["data-chat-absolute-path"];
  const link = typeof local === "string" ? local : href;
  return link ? <a href={externalChatUrl(link) ?? "#"} data-chat-link={link}>{children}</a> : <a>{children}</a>;
};

export const ChatMessage = memo(function ChatMessage({ text, streaming = false, onQuote, label = "Codex 답변" }: ChatMessageProps) {
  const [linkError, setLinkError] = useState("");
  const selection = useContext(ChatLinkSelection);
  return <article className={`chat-message ${streaming ? "is-streaming" : ""}`} aria-label={label}>
    <div className="chat-markdown" onClick={(event) => {
      if (!(event.target instanceof Element)) return;
      const anchor = event.target.closest("a");
      if (!anchor) return;
      event.preventDefault();
      const link = anchor.getAttribute("data-chat-link");
      if (!link) {
        if (event.metaKey) setLinkError("웹 주소, 로컬 절대 경로 또는 file: URL만 새 창에서 열 수 있습니다.");
        return;
      }
      setLinkError("");
      if (event.metaKey) {
        if (!selection) {
          setLinkError("현재 대화에서 링크를 열 수 없습니다.");
          return;
        }
        void window.www.openChatLinkWindow(link, selection).then(result => {
          if (!result.ok) setLinkError(result.message);
        }).catch(() => setLinkError("새 창에서 링크를 열지 못했습니다."));
        return;
      }
      const url = externalChatUrl(link);
      if (url) void window.www.openExternal(url).catch(() => setLinkError("링크를 열지 못했습니다."));
    }}><MarkdownSource.Provider value={text}><Markdown remarkPlugins={[remarkGfm, remarkAbsolutePaths]} skipHtml urlTransform={markdownLink} components={{
      a   : MarkdownAnchor    ,
      img : MarkdownImage     ,
      pre : MarkdownCode      ,
      p   : MarkdownParagraph ,
    }}>{text || "응답 내용 미제공"}</Markdown></MarkdownSource.Provider></div>
    {linkError && <div role="status" className="muted">{linkError}</div>}
    {!streaming && text && onQuote && <div className="chat-message-actions"><CopyButton text={text} label="답변 복사"/><button type="button" onClick={() => onQuote(text)}>인용하여 질문</button></div>}
  </article>;
});
