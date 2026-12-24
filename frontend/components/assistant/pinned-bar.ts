"use client";

import { useEffect, useRef } from "react";

/**
 * For a bar pinned to the bottom of a page: tells the floating assistant how
 * tall the bar is, so the assistant rests above it and never on its button.
 * Give the bar `data-pinned-bar` too: the page then ends at the bar.
 */
export function usePinnedBar() {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = bar.current;
    if (!element) return;
    const { style } = document.documentElement;
    const watch = new ResizeObserver(() => style.setProperty("--pinned-bar", `${element.offsetHeight}px`));
    watch.observe(element);
    return () => {
      watch.disconnect();
      style.removeProperty("--pinned-bar");
    };
  }, []);
  return bar;
}
