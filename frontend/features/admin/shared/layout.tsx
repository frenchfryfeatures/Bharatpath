"use client";

/**
 * The admin console's common layout (2026-11-30). Every admin page is built
 * from the same pieces, so they read and behave alike:
 *
 *   useAdminHeader  -- the title (the sidebar's name for the page), one line
 *                      under it, and the page's main button on the right.
 *                      No breadcrumbs anywhere (removed 2026-11-30).
 *   AdminTabs       -- the one tab bar: "page" tabs under the header, "sub"
 *                      tabs for a second level inside a tab.
 *   useTabParam     -- keeps the open tab in the address (?tab=), so a link
 *                      or Back lands on the same tab.
 *   AdminToolbar    -- above a list: search and filters left, actions right.
 *   AdminCard       -- a white card for anything that is not a table.
 *
 * Lists use `DataTable` (components/ui/table), with its loading, empty and
 * paging; errors use `ErrorState`; buttons use `Button`. Colours and borders
 * come from `ADMIN_STYLE` rather than being typed again on each page.
 */

import { useCallback, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { usePageHeader } from "@/components/layout/header-context";
import { adminNavigation } from "@/config/navigation";

export type AdminPageKey = (typeof adminNavigation)[number]["key"];

/** The console's few style values, in one place. */
export const ADMIN_STYLE = {
  border: "border-[#e5e8ee]",
  card: "rounded-xl border border-[#e5e8ee] bg-white",
  input:
    "h-10 w-full rounded-lg border border-[#dfe2e8] bg-white px-3 text-sm text-[#172033] outline-none focus:border-[#5b4fcf] focus:ring-2 focus:ring-[#5b4fcf]/15",
  label: "text-[13px] font-medium text-[#344054]",
  muted: "text-sm text-[#5F6B80]",
  heading: "text-[15px] font-semibold text-[#172033]",
} as const;

/** "30 Nov 2026", the one way the console writes a date. */
export function formatAdminDate(value: string | number | Date | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

/** "30 Nov 2026, 4:05 pm". */
export function formatAdminDateTime(value: string | number | Date | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
}

interface AdminHeaderOptions {
  /** Overrides the title, e.g. a candidate's name on their profile. */
  readonly title?: string;
  /** The page's main button. Wrap it in `useMemo`, or the header re-renders. */
  readonly action?: ReactNode;
}

/** The header every admin page uses: title, subtitle and main button. */
export function useAdminHeader(page: AdminPageKey, subtitle: string, options: AdminHeaderOptions = {}) {
  const item = adminNavigation.find((entry) => entry.key === page);
  const label = item?.label ?? "Admin";
  usePageHeader(options.title ?? label, subtitle, { action: options.action });
}

/** The open tab, kept in `?tab=`; anything else in the address falls back. */
export function useTabParam<T extends string>(allowed: readonly T[], fallback: T): [T, (tab: T) => void] {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const requested = params.get("tab");
  const tab = (allowed as readonly string[]).includes(requested ?? "") ? (requested as T) : fallback;
  const setTab = useCallback(
    (next: T) => {
      const query = new URLSearchParams(params.toString());
      query.set("tab", next);
      router.replace(`${pathname}?${query.toString()}`, { scroll: false });
    },
    [params, pathname, router],
  );
  return [tab, setTab];
}

export interface AdminTab<T extends string> {
  readonly key: T;
  readonly label: string;
  /** A count beside the label. */
  readonly count?: number | null;
  /** "attention" (default): items waiting, orange, hidden at 0. "total": a
   * plain size of the list, grey, shown even at 0. */
  readonly countTone?: "attention" | "total";
}

/** The one tab bar. `page` sits under the header; `sub` is a second level. */
export function AdminTabs<T extends string>({
  tabs,
  active,
  onChange,
  label,
  size = "page",
  className = "",
}: {
  readonly tabs: readonly AdminTab<T>[];
  readonly active: T;
  readonly onChange: (tab: T) => void;
  readonly label: string;
  readonly size?: "page" | "sub";
  readonly className?: string;
}) {
  if (size === "sub") {
    return (
      <div role="tablist" aria-label={label} className={`flex flex-wrap gap-1 ${className}`}>
        {tabs.map((tab) => {
          const selected = tab.key === active;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => onChange(tab.key)}
              className={`inline-flex items-center rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${
                selected ? "bg-[#eef0ff] text-[#385da8]" : "text-[#687182] hover:bg-[#f5f6f8] hover:text-[#172033]"
              }`}
            >
              {tab.label}
              <TabCount count={tab.count} tone={tab.countTone} />
            </button>
          );
        })}
      </div>
    );
  }
  return (
    <div className={`overflow-x-auto border-b ${ADMIN_STYLE.border} ${className}`}>
      <div role="tablist" aria-label={label} className="flex min-w-max items-center gap-1">
        {tabs.map((tab) => {
          const selected = tab.key === active;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => onChange(tab.key)}
              className={`relative inline-flex shrink-0 items-center px-4 py-3 text-[13px] font-semibold transition-colors ${
                selected ? "text-[#172033]" : "text-[#687182] hover:text-[#172033]"
              }`}
            >
              {tab.label}
              <TabCount count={tab.count} tone={tab.countTone} />
              {selected && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[#315c9f]" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TabCount({ count, tone = "attention" }: { readonly count?: number | null; readonly tone?: "attention" | "total" }) {
  if (tone === "total") {
    if (count === null || count === undefined) return null;
    return (
      <span className="ml-1.5 rounded-full bg-[#f0f2f5] px-2 py-0.5 text-[11px] font-semibold text-[#687182]">
        {count.toLocaleString("en-IN")}
      </span>
    );
  }
  if (!count) return null;
  return (
    <span className="ml-1.5 rounded-full bg-[#fff1e6] px-1.5 py-0.5 text-[11px] font-semibold text-[#b4530a]">
      {count > 99 ? "99+" : count}
    </span>
  );
}

/** Above a list: search and filters on the left, actions on the right. */
export function AdminToolbar({ children, actions }: { readonly children?: ReactNode; readonly actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">{children}</div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** A white card with an optional heading, for forms and summaries. */
export function AdminCard({
  title,
  description,
  children,
  className = "",
}: {
  readonly title?: ReactNode;
  readonly description?: ReactNode;
  readonly children?: ReactNode;
  readonly className?: string;
}) {
  return (
    <section className={`${ADMIN_STYLE.card} space-y-4 p-5 ${className}`}>
      {(title || description) && (
        <div>
          {title && <h2 className={ADMIN_STYLE.heading}>{title}</h2>}
          {description && <p className={`mt-1 ${ADMIN_STYLE.muted}`}>{description}</p>}
        </div>
      )}
      {children}
    </section>
  );
}
