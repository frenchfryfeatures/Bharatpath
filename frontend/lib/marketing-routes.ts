const C2_ROUTES: Record<string, string> = {
  "/": "/c2",
  "/jobs": "/jobsc2",
  "/employers": "/employersc2",
  "/colleges": "/collegesc2",
  "/students": "/studentsc2",
  "/about": "/aboutc2",
  "/faq": "/faqc2",
  "/contact": "/contactc2",
  "/government-jobs": "/government-jobsc2",
  "/privacy": "/privacyc2",
  "/terms": "/termsc2",
  "/signup": "/signupc2",
};

const ORIGINAL_ROUTES = Object.fromEntries(
  Object.entries(C2_ROUTES).map(([original, copy]) => [copy, original]),
);

export function t2MarketingHref(href: string): string {
  const c2 = c2MarketingHref(href);
  if (c2 === href) return href;
  return c2.replace(/^\/c2(?=[?#]|$)/, "/test02")
    .replace(/^\/([a-z-]+)c2(?=[/?#]|$)/, "/t2$1");
}

/** Keep queries, anchors, and example job IDs in the same website variant. */
export function c2MarketingHref(href: string): string {
  if (!href.startsWith("/") || href.startsWith("//")) return href;

  const [, pathname, suffix] = href.match(/^([^?#]*)(.*)$/)!;
  const segments = pathname.split("/");
  const base = `/${segments[1]}`;
  const copy = C2_ROUTES[base];
  const nestedPath = segments.slice(2).join("/");

  // Role-specific signup and authenticated job pages use the shared portal.
  if (!copy || (nestedPath && base !== "/jobs")) return href;
  if (base === "/") return `${copy}${suffix}`;
  return `${copy}${pathname.slice(base.length)}${suffix}`;
}

export function originalMarketingPathname(pathname: string): string {
  const segments = pathname.split("/");
  const base = `/${segments[1]}`;
  const original = ORIGINAL_ROUTES[base];
  if (!original) return pathname;
  return original === "/" ? "/" : original + pathname.slice(base.length);
}
