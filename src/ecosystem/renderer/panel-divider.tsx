/**
 * @moduleApi
 * @architecture arch.blueprint.view
 * @implements RESP-BLUEPRINT-VIEW
 */
import { useLayoutEffect, useRef } from "react";

const minimum = { navigation: 0, agent: 0, mapNavigation: 0, detail: 280 };
type PanelSide = keyof typeof minimum;

export function panelWidth(side: PanelSide, requested: number, available: number) {
  return Math.max(0, Math.min(available, Math.max(minimum[side], Math.round(requested))));
}

const preferredWidths: Partial<Record<PanelSide, number>> = {};

export function PanelDivider({ side, onCollapse }: { side: PanelSide; onCollapse?: () => void }) {
  const left = side === "navigation" || side === "mapNavigation";
  const content = side === "detail" ? ".sm-canvas" : null;
  const selector = left ? ".sidebar" : side === "detail" ? ".sm-detail" : ".agent-sidebar";
  const key = "www.chat.width." + side;
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; width: number } | null>(null);

  function resize(requested?: number) {
    const handle = ref.current;
    if (!handle || !handle.getClientRects().length) return;
    const surface = handle.parentElement!;
    const panel = surface.querySelector<HTMLElement>(`:scope > ${selector}:not([hidden])`);
    if (!panel) return;
    const center = content && surface.querySelector<HTMLElement>(`:scope > ${content}:not([hidden])`);
    if (content && !center) return;
    const opposite = left ? ".agent-sidebar" : ".sidebar";
    const other = surface.querySelector<HTMLElement>(`:scope > ${opposite}:not([hidden])`);
    const width = panel.offsetWidth;
    const reserve = side === "detail" ? 540 : Math.min(420, Math.floor(surface.clientWidth * .46));
    const available = center ? width + center.offsetWidth : surface.clientWidth - (other?.offsetWidth ?? 0);
    const maximum = Math.max(minimum[side], available - reserve);
    const value = panelWidth(side, requested ?? width, maximum);
    if (requested !== undefined) surface.style.setProperty("--chosen-" + side, value + "px");
    handle.setAttribute("aria-valuemin", String(panelWidth(side, 0, maximum)));
    handle.setAttribute("aria-valuemax", String(maximum));
    handle.setAttribute("aria-valuenow", String(requested === undefined ? width : value));
    return requested === undefined ? width : value;
  }

  useLayoutEffect(() => {
    const surface = ref.current!.parentElement!;
    const clear = () => surface.style.removeProperty("--chosen-" + side);
    if (preferredWidths[side] === undefined) {
      try {
        const saved = Number(localStorage.getItem(key));
        if (Number.isSafeInteger(saved) && saved > 0 && saved >= minimum[side]) preferredWidths[side] = saved;
      } catch { /* 저장이 제한된 창에서도 크기를 조절한다. */ }
    }
    const width = preferredWidths[side];
    if (width !== undefined) surface.style.setProperty("--chosen-" + side, width + "px");
    const observer = new ResizeObserver(() => resize());
    observer.observe(surface);
    const targets = content ? ":scope > " + content : ":scope > .sidebar, :scope > .agent-sidebar";
    surface.querySelectorAll(targets).forEach(target => observer.observe(target));
    return () => {
      clear();
      observer.disconnect();
    };
  }, [side, key, content]);

  function save(width?: number) {
    preferredWidths[side] = width;
    try {
      if (width === undefined) localStorage.removeItem(key);
      else localStorage.setItem(key, String(width));
    } catch { /* 현재 창의 선택은 유지한다. */ }
  }

  function commitWidth(previous: number, width?: number) {
    if (width === undefined) return;
    if (onCollapse && width <= (left ? 64 : 16)) {
      save(previous);
      onCollapse();
    } else save(width);
  }

  return <div ref={ref} className="panel-divider" data-side={side} role="separator"
    aria-orientation="vertical" aria-label={left ? "탐색기 너비" : side === "detail" ? "구조 상세 너비" : "Agent 너비"} tabIndex={0}
    title="끌어서 너비 조절 · 더블클릭으로 기본값 복원"
    onPointerDown={event => {
      if (event.button !== 0 || !event.isPrimary) return;
      const width = resize();
      if (width === undefined) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { x: event.clientX, width };
    }}
    onPointerMove={event => {
      if (!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
      resize(drag.current.width + (event.clientX - drag.current.x) * (left ? 1 : -1));
    }}
    onPointerUp={event => {
      if (!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
      const { x, width } = drag.current;
      drag.current = null;
      if (event.clientX !== x) commitWidth(width, resize(width + (event.clientX - x) * (left ? 1 : -1)));
      else resize(width);
    }}
    onLostPointerCapture={() => {
      if (drag.current) resize(drag.current.width);
      drag.current = null;
    }}
    onDoubleClick={() => {
      save();
      ref.current!.parentElement!.style.removeProperty("--chosen-" + side);
      resize();
    }}
    onKeyDown={event => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const width = resize();
      if (width !== undefined) commitWidth(width, resize(width + ((event.key === "ArrowRight") === left ? 10 : -10)));
    }}/>
}
