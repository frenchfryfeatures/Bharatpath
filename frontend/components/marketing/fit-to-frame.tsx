"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * Scales a product preview down (never up) so it fits its fixed-height frame,
 * the way a screenshot is resized. Previews are pictures of the app, so a
 * smaller rendering is the right fix for a tall one, not clipping it.
 */
export function FitToFrame({ children }: { children: React.ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const outer = frame.current;
    const content = inner.current;
    if (!outer || !content) return;
    const fit = () => {
      content.style.transform = "";
      const scale = Math.min(1, outer.clientHeight / content.offsetHeight, outer.clientWidth / content.offsetWidth);
      content.style.transform = scale < 1 ? `scale(${scale})` : "";
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(outer);
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={frame} className="flex h-full w-full min-w-0 items-center justify-center">
      <div ref={inner} className="flex w-full min-w-0 shrink-0 justify-center" style={{ transformOrigin: "center" }}>
        {children}
      </div>
    </div>
  );
}
