"""core - links and names that one person writes and another person opens.

An employer sends a candidate to a meeting, an assessment or their own
application page, and an organisation's name opens the emails we send for it.
What each may hold is decided here once (2026-12-24), because the modules that
need it may not import each other.

Pure: no database, no HTTP. The modules' `domain.py` files import it.
"""

from __future__ import annotations

import re
from typing import Final
from urllib.parse import urlsplit

#: What makes mail programs turn part of a name into a link or an address, and
#: what would start a second line of the message.
_LINK_IN_A_NAME: Final = re.compile(
    r"://|www\.|@|\d+\.\d+\.\d+\.\d+/|[\r\n\v\f\x85\u2028\u2029]", re.IGNORECASE
)

#: A site name, which they turn into a link too. Real names are also typed
#: "Pvt.Ltd", "Dr.Ambedkar" and "Polytechnic.Nagpur", so it has a usual web
#: ending, or is a long word with a small letter after the dot. A single letter
#: counts only in front of a slash, where "B.Com/M.Com" is still two degrees.
#: `frontend/lib/https-link.ts` has the same rule; one list of names tests both.
_ENDINGS: Final = (
    "com|net|org|info|biz|in|io|ai|me|ly|cc|co|gl|gd|us|uk|to|xyz|top|app|dev"
    "|site|online|shop|store|link|live|click|club|website|page|help|win|vip|icu"
)
_SITES: Final = (
    re.compile(
        rf"(?:[a-z0-9-]+\.)*(?:[a-z0-9-]{{2,}}\.(?:{_ENDINGS})"
        rf"|(?![bm]\.com/)[a-z0-9-]+\.(?:{_ENDINGS})(?=/))(?![a-z0-9-]|\.[a-z0-9])",
        re.IGNORECASE | re.ASCII,
    ),
    re.compile(
        r"(?:[A-Za-z0-9-]+\.)*[A-Za-z0-9-]{8,}\.(?!(?:ltd|pvt|llp)\b)[a-z]{2,}"
        r"(?![A-Za-z0-9-]|\.[A-Za-z0-9])"
    ),
)
#: What looks like a site and is not one in a name: "Mfg.Co." is a company, and
#: ASP.NET is taught.
_NOT_A_SITE: Final = re.compile(
    r"(?:[a-z]\.)*(?:mfg|trdg|engg|eng|ins|const|constn|chem|elec|elect|tpt|fin|inv"
    r"|inds?|tex|mktg|bros|gen|pub|ptg)\.co(?!/)|asp\.net(?![a-z0-9-])",
    re.IGNORECASE,
)
#: Written in front of a company's name, so the name starts after it.
_BEFORE_A_NAME: Final = re.compile(r"\s*(?:m/s|messrs)\b\.?\s*", re.IGNORECASE)


def is_shareable_link(url: str) -> bool:
    """`https`, a real host name, no credentials, no whitespace. One that
    hides its host behind `user@` reads as one site and opens another."""
    if any(ch.isspace() or ord(ch) < 32 or ord(ch) == 127 for ch in url):
        return False
    try:
        parts = urlsplit(url)
        host = parts.hostname
    except ValueError:
        return False
    if parts.scheme != "https" or not host or "." not in host:
        return False
    return parts.username is None and parts.password is None


def _holds_a_site(name: str) -> bool:
    """A page on a site, or a site named after another word. "Example.com Pvt
    Ltd" is a real kind of name, so a site name may be its first word."""
    if before := _BEFORE_A_NAME.match(name):
        name = name[before.end() :]
    return any(
        name.startswith("/", site.end()) or re.search(r"[^\W_]", name[: site.start()])
        for pattern in _SITES
        for site in pattern.finditer(name)
        if not _NOT_A_SITE.match(name, site.start())
    )


def plain_name(name: str) -> str:
    """An organisation's name as it was typed, or `ValueError` if it holds
    more than a name. For the models a name is written through, never the ones
    that read it: a name stored before the rule still reads back."""
    if _LINK_IN_A_NAME.search(name) or _holds_a_site(name):
        raise ValueError("a name cannot hold a web or email address, or a line break")
    return name
