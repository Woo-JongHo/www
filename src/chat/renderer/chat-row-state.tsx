/**
 * @architecture arch.chat.messages.reading
 * @implements RESP-CHAT-MESSAGES-READING
 */
// Ovis 채팅 행 상태에서 개작. Copyright (c) 2026 devswha, MIT.
// 원본: devswha/ovis@d505c75e26c54f31573057d1e9aa431ecc56677f/src/lib/chatRowState.tsx
// WWW에서는 명령·diff의 펼침 상태만 보존한다. 출처와 고지는 docs/third-party/ovis.md를 따른다.
import { createContext, useContext, useEffect, useReducer, useState, type ComponentProps, type ReactNode } from "react";

export type ChatRowMemory = Map<string, boolean>;
export const ChatRowMemoryContext = createContext<ChatRowMemory | null>(null);
const CommandExpansionContext = createContext(false);
const CommandVisibleContext = createContext(true);
const commandCardPrefix = "command-card:";
const batchExpansionKey = "command-cards:expanded";

export function CommandExpansion({ memory, active, children }: { memory: ChatRowMemory; active: boolean; children: ReactNode }) {
  const [expanded, setExpanded] = useState(() => memory.get(batchExpansionKey) ?? false);
  useEffect(() => {
    if (!active) return;
    const toggle = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.key.toLowerCase() !== "o" ||
          !event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      if (event.repeat) return;
      const next = !memory.get(batchExpansionKey);
      for (const key of memory.keys()) {
        if (key.startsWith(commandCardPrefix)) memory.delete(key);
      }
      memory.set(batchExpansionKey, next);
      setExpanded(next);
    };
    window.addEventListener("keydown", toggle);
    return () => window.removeEventListener("keydown", toggle);
  }, [active, memory]);
  return <CommandVisibleContext.Provider value={active}>
    <CommandExpansionContext.Provider value={expanded}>{children}</CommandExpansionContext.Provider>
  </CommandVisibleContext.Provider>;
}

export function useCommandCardToggle(id: string) {
  const memory = useContext(ChatRowMemoryContext);
  const defaultExpanded = useContext(CommandExpansionContext);
  const active = useContext(CommandVisibleContext);
  const [local, setLocal] = useState(false);
  const [, refresh] = useReducer((revision: number) => revision + 1, 0);
  const key = commandCardPrefix + id;
  const update = (expanded: boolean) => {
    if (memory) {
      memory.set(key, expanded);
      refresh();
    } else setLocal(expanded);
  };
  return [memory ? memory.get(key) ?? defaultExpanded : local, update, active] as const;
}

export function useChatRowToggle(key: string, initial: boolean) {
  const memory = useContext(ChatRowMemoryContext);
  const [value, setValue] = useState(() => memory?.get(key) ?? initial);
  const update = (next: boolean) => {
    memory?.set(key, next);
    setValue(next);
  };
  return [value, update, memory?.has(key) ?? false] as const;
}

export function ChatDetails({ memoryKey, onToggle, ...props }: ComponentProps<"details"> & { memoryKey: string }) {
  const [open, setOpen] = useChatRowToggle(memoryKey, false);
  return <details {...props} open={open} onToggle={(event) => {
    setOpen(event.currentTarget.open);
    onToggle?.(event);
  }}/>;
}
