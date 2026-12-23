import type { ReactNode } from "react";

/*
 * ==========================================================================
 * STUDENT PAGE - the responsive content container. Every student route uses
 * the same content width and gutters so detail screens do not jump inward.
 * The space at the end lets the last button scroll clear of the floating
 * assistant; a page that ends in its own pinned bar does not need it.
 * ==========================================================================
 */

export function StudentPage({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={[
        "w-full p-4 pb-24 has-[[data-pinned-bar]]:pb-4 has-[[data-sticky-cta]]:pb-4",
        className,
      ].join(" ")}
    >
      {children}
    </div>
  );
}
