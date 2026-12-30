"use client";

import { useEffect, type RefObject } from "react";

/**
 * Takes the keyboard into a popup as it opens, and back to what opened it as it closes.
 * `panel` needs `tabIndex={-1}`. A box inside that focused itself first keeps the focus.
 */
export function usePopupFocus(open: boolean, panel: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const box = panel.current;
    if (!open || !box) return;
    const opener = document.activeElement;
    if (!box.contains(opener)) box.focus({ preventScroll: true });
    return () => {
      const now = document.activeElement;
      // Somebody may have been sent elsewhere on purpose by then.
      if (now && now !== document.body && !box.contains(now)) return;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open, panel]);
}
