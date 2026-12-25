import { useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";

/**
 * Opens the application named in `?application=`, which is where a
 * notification about one applicant leads. It waits for the first page of the
 * list, which would otherwise replace the application it had just opened.
 */
export function useOpenFromAddress({
  ready,
  open,
}: Readonly<{ ready: boolean; open: (applicationId: string) => void }>) {
  const wanted = useSearchParams().get("application");
  const opened = useRef<string | null>(null);

  useEffect(() => {
    if (!wanted) opened.current = null;
    if (!wanted || !ready || opened.current === wanted) return;
    opened.current = wanted;
    open(wanted);
  }, [wanted, ready, open]);
}

/** The address without the application, once its panel is closed. */
export function forgetAddressedApplication() {
  const address = new URL(window.location.href);
  if (!address.searchParams.has("application")) return;
  address.searchParams.delete("application");
  window.history.replaceState(null, "", address);
}
