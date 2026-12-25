"use client";

/**
 * Asks before an interview in progress is left (2026-12-25). A link or the Back
 * button is held, and `leave-interview-dialog.tsx` asks; leaving then carries on
 * to where they were going. Closing or reloading the tab is the one thing a page
 * may not ask about itself, so the browser's own warning stays there.
 */
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const HOME = "/student/interview";

/** The part of the Navigation API that is used. Not every browser has it. */
type Navigation = EventTarget & { traverseTo(key: string): { committed?: Promise<unknown>; finished?: Promise<unknown> } | undefined };
type NavigateEvent = Event & { navigationType?: string; destination: { key: string } };
type Destination = { href: string } | { entry: string };

const navigationOf = () => (window as Window & { navigation?: Navigation }).navigation;

export function useLeaveGuard(active: boolean) {
  const router = useRouter();
  const [destination, setDestination] = useState<Destination | null>(null);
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
      if (!target || target.target === "_blank" || event.ctrlKey || event.metaKey || event.shiftKey || target.href === window.location.href) return;
      event.preventDefault();
      event.stopPropagation();
      setDestination({ href: target.href });
    };
    const back = (event: Event) => {
      const { navigationType, destination: to } = event as NavigateEvent;
      if (navigationType !== "traverse" || !event.cancelable || chosen()) return;
      event.preventDefault();
      setDestination({ entry: to.key });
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
    asked: destination !== null,
    ask: () => setDestination({ href: new URL(HOME, window.location.href).href }),
    stay: () => setDestination(null),
    go: () => {
      setDestination(null);
      if (!destination) return;
      if ("entry" in destination) {
        letThrough.current = true;
        const going = navigationOf()?.traverseTo(destination.entry);
        // Going elsewhere before it is done is not an error.
        going?.committed?.catch(() => {});
        going?.finished?.catch(() => {});
        return;
      }
      const url = new URL(destination.href);
      if (url.origin === window.location.origin) {
        router.push(url.pathname + url.search + url.hash);
      } else {
        letThrough.current = true;
        window.location.assign(url.href);
      }
    },
  };
}
