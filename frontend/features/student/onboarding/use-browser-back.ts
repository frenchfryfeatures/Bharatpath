import { useEffect, useRef } from "react";

const MARK = "bharatpathStep";

/**
 * The browser's Back does what the page's own Back does, while this page is
 * open. An entry of the same address is put on top, and again after each press.
 */
export function useBrowserBack(onBack: () => void) {
  const back = useRef(onBack);
  useEffect(() => { back.current = onBack; });
  useEffect(() => {
    let here = true;
    const hold = () => {
      const { state } = window.history;
      // One left behind by an earlier page is used again. The rest of the state is the router's.
      if (here && !state?.[MARK]) window.history.pushState({ ...state, [MARK]: true }, "");
    };
    const pressed = () => {
      back.current();
      // Once the page has moved on, and only if this one is still open.
      window.setTimeout(hold);
    };
    hold();
    window.addEventListener("popstate", pressed);
    return () => { here = false; window.removeEventListener("popstate", pressed); };
  }, []);
}
