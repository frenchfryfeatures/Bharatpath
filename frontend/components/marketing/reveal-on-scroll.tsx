"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * Sections load as the visitor scrolls to them.
 *
 * Every top-level `<section>` in the page, and the cards in its lists, fade
 * and rise into place the first time they enter the viewport, cards a beat
 * after one another. Blocks can also opt in by hand with `data-reveal`.
 *
 * - Nothing is hidden without JavaScript: the hidden state applies under
 *   `.js` only, and the page renders fully on the server.
 * - Anything already on screen when the page opens is shown at once, so the
 *   first view never blinks.
 * - State lives in the `data-in` attribute, never a class: React rewrites
 *   `className` on a re-render, which would hide a revealed card again.
 * - Content that arrives later (job cards after their fetch) is picked up by
 *   a MutationObserver. `prefers-reduced-motion` turns all of it off.
 * - Anything already scrolled past is shown, however fast the scroll.
 */
export function RevealOnScroll() {
  const pathname = usePathname();

  useEffect(() => {
    const main = document.getElementById("main");
    if (!main || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      document.querySelectorAll<HTMLElement>("[data-reveal]").forEach((n) => n.setAttribute("data-in", ""));
      return;
    }

    // Blocks still waiting to be shown. A scroll check rather than an
    // IntersectionObserver: it also catches a block a fast scroll carried
    // straight past the screen, so nothing is ever left hidden above you.
    const pending = new Set<HTMLElement>();
    const check = () => {
      const line = window.innerHeight * 0.9;
      for (const el of pending) {
        if (!el.isConnected) pending.delete(el);
        else if (el.getBoundingClientRect().top < line) {
          el.setAttribute("data-in", "");
          pending.delete(el);
        }
      }
    };

    const watch = (el: HTMLElement, delay = 0) => {
      if (el.hasAttribute("data-in") || el.dataset.revealWatched !== undefined) return;
      el.dataset.revealWatched = "";
      if (!el.hasAttribute("data-reveal")) el.setAttribute("data-reveal", "");
      if (delay) el.style.setProperty("--reveal-delay", `${delay}ms`);
      // Already on screen when the page opens: show at once, no blink.
      if (el.getBoundingClientRect().top < window.innerHeight * 0.92) el.setAttribute("data-in", "");
      else pending.add(el);
    };

    const scan = () => {
      // Top-level sections, not ones nested in another section.
      const sections = Array.from(main.querySelectorAll<HTMLElement>("section")).filter((s) => !s.parentElement?.closest("#main section"));
      sections.forEach((section) => {
        watch(section);
        // Cards: list items big enough to be a card, not a line of text.
        section.querySelectorAll<HTMLElement>("ul, ol, dl").forEach((list) => {
          const items = Array.from(list.children).filter((c): c is HTMLElement => c instanceof HTMLElement);
          if (items.length < 2 || items.some((i) => i.offsetHeight < 64)) return;
          items.forEach((item, i) => watch(item, (i % 3) * 90 + 120));
        });
      });
      main.querySelectorAll<HTMLElement>("[data-reveal]").forEach((n) => watch(n));
      check();
    };

    scan();
    document.documentElement.classList.add("js");

    window.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check);
    // Content that arrives later (job cards after their fetch).
    let timer = 0;
    const mo = new MutationObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(scan, 60);
    });
    mo.observe(main, { childList: true, subtree: true });

    return () => {
      // Release what is still waiting, so the next run (a remount, or React
      // running effects twice in development) watches it again rather than
      // skipping it as already handled and leaving it hidden for good.
      pending.forEach((el) => delete el.dataset.revealWatched);
      window.clearTimeout(timer);
      window.removeEventListener("scroll", check);
      window.removeEventListener("resize", check);
      mo.disconnect();
    };
  }, [pathname]);

  return null;
}
