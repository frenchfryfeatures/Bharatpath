"use client";

/**
 * Asks before something unfinished is left. A link or the Back button is held while
 * the page shows its own dialog (`asked`); leaving then carries on to where they were
 * going. Closing or reloading the tab is the one thing a page may not ask about
 * itself, so the browser's own warning stays there.
 */
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/** The part of the Navigation API that is used. Not every browser has it. */
type Navigation = EventTarget & { traverseTo(key: string): { committed?: Promise<unknown>; finished?: Promise<unknown> } | undefined };
type NavigateEvent = Event & { navigationType?: string; destination: { key: string } };
/** `null`: nowhere, such as a form that only closes. */
type Destination = { href: string } | { entry: string } | null;

const navigationOf = () => (window as Window & { navigation?: Navigation }).navigation;
const pageOf = (href: string) => href.split("#")[0];

export interface LeaveGuard {
  asked: boolean;
  /** Asks because of a button of our own. Without an address, leaving only runs `onLeave`. */
  ask: (href?: string) => void;
  stay: () => void;
  go: () => void;
}

export function useLeaveGuard(active: boolean, { onLeave }: { onLeave?: () => void } = {}): LeaveGuard {
  const router = useRouter();
  const [held, setHeld] = useState<{ to: Destination } | null>(null);
  // Set as they choose to leave, so that leaving is not asked about again.
  const letThrough = useRef(false);

  useEffect(() => {
    if (!active) return;
    const chosen = () => {
      const was = letThrough.current;
      letThrough.current = false;
      return was;
    };
    const closing = (event: BeforeUnloadEvent) => {
      if (chosen()) return;
      event.preventDefault();
      event.returnValue = true;
    };
    const link = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target.closest("a") : null;
      if (!target?.href || target.target === "_blank" || target.download || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (pageOf(target.href) === pageOf(window.location.href)) return;
      event.preventDefault();
      event.stopPropagation();
      setHeld({ to: { href: target.href } });
    };
    const back = (event: Event) => {
      const { navigationType, destination } = event as NavigateEvent;
      if (navigationType !== "traverse" || !event.cancelable || chosen()) return;
      event.preventDefault();
      setHeld({ to: { entry: destination.key } });
    };
    const navigation = navigationOf();
    window.addEventListener("beforeunload", closing);
    navigation?.addEventListener("navigate", back);
    document.addEventListener("click", link, true);
    return () => {
      window.removeEventListener("beforeunload", closing);
      navigation?.removeEventListener("navigate", back);
      document.removeEventListener("click", link, true);
    };
  }, [active]);

  return {
    asked: held !== null,
    ask: (href) => setHeld({ to: href === undefined ? null : { href: new URL(href, window.location.href).href } }),
    stay: () => setHeld(null),
    go: () => {
      if (!held) return;
      setHeld(null);
      onLeave?.();
      const { to } = held;
      if (!to) return;
      if ("entry" in to) {
        letThrough.current = true;
        const going = navigationOf()?.traverseTo(to.entry);
        // Going elsewhere before it is done is not an error.
        going?.committed?.catch(() => {});
        going?.finished?.catch(() => {});
        return;
      }
      const url = new URL(to.href);
      if (url.origin === window.location.origin) {
        router.push(url.pathname + url.search + url.hash);
      } else {
        letThrough.current = true;
        window.location.assign(url.href);
      }
    },
  };
}
