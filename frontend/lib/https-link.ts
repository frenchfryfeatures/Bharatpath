export const NAME_PROBLEM =
  "Use the name only, without a web or email address. If it has a dot, put a space after it.";
export const LINK_PROBLEM =
  "Enter the full link, starting with https://. It cannot have spaces or a user name in it.";

/**
 * Whether a link an employer gives may be passed on to a candidate
 * (2026-12-24): https, a real site name, and no user name in front of it,
 * because `https://known-site@other-site` reads as the first and opens the
 * second. The server holds the same rule and decides (`app/core/links.py`).
 */
export function isShareableLink(link: string, maxLength: number): boolean {
  if (link.length > maxLength || /[\s\p{Cc}]/u.test(link)) return false;
  const address = /^https:\/\/([^/?#]+)/.exec(link)?.[1];
  if (!address || address.includes("@")) return false;
  try {
    return new URL(link).hostname.includes(".");
  } catch {
    return false;
  }
}

/** What counts as a site name inside another name. The server's rule, piece
 * for piece: `app/core/links.py` says why each one is there. */
const ENDINGS =
  "com|net|org|info|biz|in|io|ai|me|ly|cc|co|gl|gd|us|uk|to|xyz|top|app|dev" +
  "|site|online|shop|store|link|live|click|club|website|page|help|win|vip|icu";
const SITES = [
  new RegExp(
    String.raw`(?:[a-z0-9-]+\.)*(?:[a-z0-9-]{2,}\.(?:${ENDINGS})` +
      String.raw`|(?![bm]\.com/)[a-z0-9-]+\.(?:${ENDINGS})(?=/))(?![a-z0-9-]|\.[a-z0-9])`,
    "gi",
  ),
  /(?:[A-Za-z0-9-]+\.)*[A-Za-z0-9-]{8,}\.(?!(?:ltd|pvt|llp)\b)[a-z]{2,}(?![A-Za-z0-9-]|\.[A-Za-z0-9])/g,
];
const NOT_A_SITE =
  /^(?:(?:[a-z]\.)*(?:mfg|trdg|engg|eng|ins|const|constn|chem|elec|elect|tpt|fin|inv|inds?|tex|mktg|bros|gen|pub|ptg)\.co(?!\/)|asp\.net(?![a-z0-9-]))/i;
const BEFORE_A_NAME = /^\s*(?:m\/s|messrs)\b\.?\s*/i;

/** Whether an organisation's name holds a web or email address (2026-12-24).
 * The name opens the emails we send for it, so the server refuses one. A site
 * name may be the first word, as in "Example.com Pvt Ltd". */
export function holdsAnAddress(name: string): boolean {
  if (/:\/\/|www\.|@|\d+\.\d+\.\d+\.\d+\//i.test(name)) return true;
  const rest = name.replace(BEFORE_A_NAME, "");
  return SITES.some((pattern) =>
    [...rest.matchAll(pattern)].some(
      (site) =>
        !NOT_A_SITE.test(rest.slice(site.index)) &&
        (rest[site.index + site[0].length] === "/" ||
          /[\p{L}\p{N}]/u.test(rest.slice(0, site.index))),
    ),
  );
}
