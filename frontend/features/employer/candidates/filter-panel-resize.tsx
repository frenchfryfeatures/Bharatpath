"use client";

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from "react";

import {
  clampPanelWidth,
  maxPanelWidth,
  PANEL_WIDTH,
  parsePanelWidth,
  widthForKey,
} from "./filter-panel-width";

const STORAGE_KEY = "bharatpath.employer.candidates.filterPanelWidth";

const listeners = new Set<() => void>();
// Also the fallback when the browser refuses storage.
let saved: string | null = null;

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => void listeners.delete(onChange);
}

function readSaved() {
  if (saved !== null) return saved;
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function saveWidth(width: number) {
  saved = String(width);
  try {
    window.localStorage.setItem(STORAGE_KEY, saved);
  } catch {
    // Kept for this visit only.
  }
  listeners.forEach((notify) => notify());
}

/** The filter panel's width: the employer's saved choice, fitted to the page. */
export function useFilterPanelWidth(panelRef: RefObject<HTMLElement | null>) {
  const preferred = useSyncExternalStore(
    subscribe,
    () => parsePanelWidth(readSaved()),
    () => PANEL_WIDTH.default,
  );
  const [dragged, setDragged] = useState<number | null>(null);
  const [max, setMax] = useState<number>(PANEL_WIDTH.max);

  useEffect(() => {
    const container = panelRef.current?.parentElement;
    if (!container) return;
    const observer = new ResizeObserver(([entry]) =>
      setMax(maxPanelWidth(entry.contentRect.width)),
    );
    observer.observe(container);
    return () => observer.disconnect();
  }, [panelRef]);

  return {
    // A small window narrows what is shown without overwriting what was
    // chosen on a large one.
    width: clampPanelWidth(dragged ?? preferred, max),
    max,
    preview: setDragged,
    commit: (width: number) => {
      saveWidth(width);
      setDragged(null);
    },
  };
}

/** The panel's left edge: drag it, use the arrow keys, or double-click. */
export function FilterPanelResizeHandle({
  controls,
  width,
  max,
  onPreview,
  onCommit,
}: {
  controls: string;
  width: number;
  max: number;
  onPreview: (width: number) => void;
  onCommit: (width: number) => void;
}) {
  const drag = useRef<{
    startX: number;
    startWidth: number;
    width: number;
    moved: boolean;
  } | null>(null);

  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    // Stops the drag from selecting the page's text, which also stops the
    // browser focusing the handle, so that is done by hand.
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      startX: event.clientX,
      startWidth: width,
      width,
      moved: false,
    };
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (!current) return;
    const next = clampPanelWidth(
      current.startWidth + current.startX - event.clientX,
      max,
    );
    if (next === current.width) return;
    current.width = next;
    current.moved = true;
    onPreview(next);
  }

  function end() {
    const current = drag.current;
    drag.current = null;
    if (current?.moved) onCommit(current.width);
  }

  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    const next = widthForKey(event.key, width, max, event.shiftKey);
    if (next === null) return;
    event.preventDefault();
    onCommit(next);
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize filters panel"
      aria-controls={controls}
      aria-valuemin={PANEL_WIDTH.min}
      aria-valuemax={max}
      aria-valuenow={width}
      aria-valuetext={`${width} pixels wide`}
      tabIndex={0}
      title="Drag to resize. Double-click to reset the width."
      onPointerDown={start}
      onPointerMove={move}
      onLostPointerCapture={end}
      onDoubleClick={() => onCommit(PANEL_WIDTH.default)}
      onKeyDown={keyDown}
      className="group absolute inset-y-0 left-0 z-10 hidden w-3 cursor-col-resize touch-none select-none outline-none lg:block"
    >
      <span
        aria-hidden="true"
        className="absolute inset-y-0 left-0 w-0.5 transition-colors group-hover:bg-[#5b4fcf] group-focus-visible:bg-[#5b4fcf]"
      />
      <span
        aria-hidden="true"
        className="absolute left-[3px] top-1/2 h-10 w-1 -translate-y-1/2 rounded-full bg-[#c9cfd8] transition-colors group-hover:bg-[#5b4fcf] group-focus-visible:bg-[#5b4fcf]"
      />
    </div>
  );
}
