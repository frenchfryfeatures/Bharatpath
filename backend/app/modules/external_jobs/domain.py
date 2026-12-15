"""Pure rules for company listings: who a company is, what makes two listings the same
job, and whether a place is in India. No I/O, no database, no clock.

**There is no list of Indian cities in this module, on purpose.** A city is Indian
because the source said so (a country code or an explicit "India" in the text), or
because it was seen on a posting that said so (`learn_places`), or because staff
added it. What is closed and written in law -- the thirty-six states and union
territories -- is the only fixed list here, and it is used to *recognise* India,
never to limit it.
"""

import hashlib
import re
import unicodedata
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime
from typing import Final, Literal
from urllib.parse import parse_qsl, urlsplit
from uuid import UUID

# -- how long a listing is shown ----------------------------------------------

#: A company's listing is shown for this many months after it was posted, and then not
#: at all (client, 2026-12-15). The rule is for company listings only: jobs BharatPath's
#: own employers publish have no such limit. "Posted" is the company's own date, else the
#: day we first read the listing (`repository.posted_on`).
MAX_LISTING_AGE_MONTHS: Final = 3


@dataclass(frozen=True)
class Position:
    """Where a company listing sits in the candidate feed's order: enough to continue after it.
    `bucket` and `deadline_day` are `jobs.domain`'s numbers for the deadline order and are 0 in
    the others; `posted` is `repository.posted_on`."""

    bucket: int
    deadline_day: int
    posted: datetime
    id: UUID


# -- company identity --------------------------------------------------------

LEGAL_FORM_WORDS: Final = frozenset(
    {
        "pvt",
        "private",
        "ltd",
        "limited",
        "llp",
        "inc",
        "incorporated",
        "corp",
        "corporation",
        "llc",
        "plc",
        "gmbh",
        "pte",
        "opc",
        "co",
        "company",
    }
)
_BEFORE_INDIA_KEPT: Final = frozenset({"of", "the", "and", "in", "for", "bank"})


def fold(text: str) -> str:
    """Lower-case, accent-free text with every run of non-alphanumerics as one space."""
    ascii_text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", " ", ascii_text.casefold().replace("&", " and ")).strip()


def company_key(name: str) -> str:
    """The identity two spellings of one company share.

    "Meesho India Pvt. Ltd.", "MEESHO" and "Mee-sho" are one key. "Bank of India" is
    not shortened to "bank of", and "Tata Motors" never equals "Tata Steel".
    """
    tokens = fold(name).split()
    if tokens and tokens[0] == "the":
        tokens = tokens[1:]
    while tokens and tokens[-1] in LEGAL_FORM_WORDS:
        tokens.pop()
    if len(tokens) > 1 and tokens[-1] == "india" and tokens[-2] not in _BEFORE_INDIA_KEPT:
        tokens.pop()
        while tokens and tokens[-1] in LEGAL_FORM_WORDS:
            tokens.pop()
    return "".join(tokens)


_SECOND_LEVEL: Final = frozenset({"co", "com", "org", "net", "gov", "ac", "edu", "nic", "res"})


def registrable_domain(url_or_host: str | None) -> str:
    """`https://careers.acme.co.in/jobs` -> `acme.co.in`. Empty when there is no host."""
    if not url_or_host:
        return ""
    text = url_or_host.strip().casefold()
    host = urlsplit(text if "//" in text else f"//{text}").hostname or ""
    parts = [part for part in host.split(".") if part]
    if len(parts) < 2:
        return ""
    if len(parts) >= 3 and len(parts[-1]) == 2 and parts[-2] in _SECOND_LEVEL:
        return ".".join(parts[-3:])
    return ".".join(parts[-2:])


#: Words a registered name carries that people leave out: "Meesho Technologies Pvt Ltd" is
#: "Meesho" to its own recruiters. Only trailing ones are dropped, and never down to nothing.
DESCRIPTOR_WORDS: Final = frozenset(
    {
        "technologies",
        "technology",
        "tech",
        "solutions",
        "services",
        "software",
        "softwares",
        "systems",
        "labs",
        "enterprises",
        "industries",
        "infotech",
        "infosystems",
        "networks",
        "digital",
        "ventures",
        "international",
        "consulting",
        "consultancy",
        "group",
        "holdings",
        "global",
        "worldwide",
    }
)
MIN_KEY_LENGTH: Final = 3


def company_keys(name: str | None) -> frozenset[str]:
    """Every comparable form of a company's name: the whole, and without trailing descriptors."""
    if not name:
        return frozenset()
    keys = {company_key(name)}
    tokens = fold(name).split()
    while tokens and tokens[-1] in LEGAL_FORM_WORDS:
        tokens.pop()
    if tokens and tokens[0] == "the":
        tokens = tokens[1:]
    while len(tokens) > 1 and (tokens[-1] in DESCRIPTOR_WORDS or tokens[-1] in LEGAL_FORM_WORDS):
        tokens.pop()
    keys.add(company_key(" ".join(tokens)))
    return frozenset(key for key in keys if len(key) >= MIN_KEY_LENGTH)


#: Sites many unrelated companies share. A match on one of these says nothing.
SHARED_SITES: Final = frozenset(
    {
        "linkedin.com",
        "facebook.com",
        "instagram.com",
        "twitter.com",
        "x.com",
        "youtube.com",
        "google.com",
        "github.io",
        "github.com",
        "wixsite.com",
        "wordpress.com",
        "blogspot.com",
        "notion.site",
        "carrd.co",
        "linktr.ee",
        "godaddysites.com",
        "myshopify.com",
        "weebly.com",
        "squarespace.com",
        "business.site",
        "webflow.io",
        "vercel.app",
        "netlify.app",
    }
)

EmployerMatchKind = Literal["name", "website"]
BLOCK_REASONS: Final = {
    "name": "Same name as an approved employer",
    "website": "Same website as an approved employer",
    "staff": "Marked by staff as an approved employer",
}


@dataclass(frozen=True)
class OnboardedIndex:
    """The employers already on BharatPath with approved verification."""

    names: frozenset[str]
    domains: frozenset[str]

    @classmethod
    def build(cls, rows: Iterable[tuple[str | None, str | None, str | None]]) -> "OnboardedIndex":
        names: set[str] = set()
        domains: set[str] = set()
        for legal_name, trade_name, website in rows:
            names |= company_keys(legal_name) | company_keys(trade_name)
            site = registrable_domain(website)
            if site and site not in SHARED_SITES:
                domains.add(site)
        return cls(frozenset(names), frozenset(domains))

    def match(self, company: str, website: str | None) -> EmployerMatchKind | None:
        if company_keys(company) & self.names:
            return "name"
        site = registrable_domain(website)
        if site and site not in SHARED_SITES and site in self.domains:
            return "website"
        return None


def block_reason(override: str | None, match: EmployerMatchKind | None) -> str | None:
    """Why a source is held back, or None when it is shown. Staff overrule the names."""
    if override == "different":
        return None
    if override == "same":
        return BLOCK_REASONS["staff"]
    return BLOCK_REASONS[match] if match else None


# -- the same job reached twice ---------------------------------------------

#: Historic and spelling variants of one city. This table *normalises* a name for
#: comparison; it never decides whether a place is acceptable.
CITY_ALIASES: Final = {
    "bangalore": "bengaluru",
    "bengaluru": "bengaluru",
    "gurgaon": "gurugram",
    "bombay": "mumbai",
    "madras": "chennai",
    "calcutta": "kolkata",
    "poona": "pune",
    "cochin": "kochi",
    "trivandrum": "thiruvananthapuram",
    "vizag": "visakhapatnam",
    "baroda": "vadodara",
    "mysore": "mysuru",
    "new delhi": "delhi",
    "delhi ncr": "delhi",
    "ncr": "delhi",
}
GENERIC_PLACE_WORDS: Final = frozenset(
    {
        "remote",
        "hybrid",
        "onsite",
        "on site",
        "office",
        "work from home",
        "wfh",
        "anywhere",
        "multiple locations",
        "multiple",
        "various",
        "pan india",
        "india",
        "bharat",
        "apac",
        "global",
        "worldwide",
        "flexible",
    }
)
_TITLE_NOISE = re.compile(
    r"\(\s*(?:m\s*/\s*[fwd]\s*(?:/\s*[dxwf])?|all genders?|f\s*/\s*m\s*/\s*d)\s*\)", re.IGNORECASE
)
_TITLE_CODES = re.compile(r"\b(?:req|r|jr|id)?[- ]?\d{4,}\b", re.IGNORECASE)
# Not on "and": it is inside "Andaman and Nicobar Islands" and four other state names.
_LOCATION_SPLIT = re.compile(r"\s*[;/|]\s*|\s+or\s+", re.IGNORECASE)
# A work mode in front of a place (`Remote - Bangalore`), a bracketed note, and a short office
# code after a dash (`Bangalore - DD`, `Bengaluru-VTP`) are not part of the city. The head of
# a coded name needs four letters, so `Sri-Ganganagar` keeps its tail.
_WORK_MODE_PREFIX = re.compile(
    r"^(?:remote|hybrid|on[- ]?site|wfh|work from home)\b"
    r"(?:\s*[-\u2013\u2014:,]\s*|\s+(?:in|from)\s+|\s+)?",
    re.IGNORECASE,
)
_NOTE = re.compile(r"\s*\([^)]*\)")
_OFFICE_CODE = re.compile(
    r"^(?P<head>[A-Za-z][A-Za-z .']{3,}?)\s*[-\u2013\u2014]\s*[A-Za-z0-9]{1,4}$"
)


def clean_place(text: str) -> str:
    """The city in a label, without `Remote -` in front, a bracketed note or an office code."""
    cleaned = _WORK_MODE_PREFIX.sub("", _NOTE.sub("", text).strip()).strip()
    coded = _OFFICE_CODE.match(cleaned)
    return coded.group("head").strip() if coded else cleaned


def place_key(place: str) -> str:
    """A city's comparable form: folded, spelling variants joined, spaces removed."""
    folded = fold(clean_place(place))
    return CITY_ALIASES.get(folded, folded).replace(" ", "")


def split_locations(label: str) -> list[str]:
    """`Pune / Mumbai; Remote` -> three places. Commas stay: they separate city from state."""
    return [part for part in (p.strip() for p in _LOCATION_SPLIT.split(label)) if part]


def city_keys(locations: Iterable[str]) -> list[str]:
    keys: set[str] = set()
    for label in locations:
        for part in split_locations(label):
            first = clean_place(part.split(",")[0])
            if not first or fold(first) in GENERIC_PLACE_WORDS:
                continue
            key = place_key(first)
            if key:
                keys.add(key)
    return sorted(keys)


def title_key(title: str, locations: Iterable[str] = ()) -> str:
    """A title with the decoration other systems add removed: gender tags, req numbers,
    and a trailing ` - Bengaluru` that names one of the job's own places."""
    cities = set(city_keys(locations))
    text = _TITLE_NOISE.sub(" ", title)
    pieces = re.split(r"\s+[-\u2013\u2014|]\s+|,\s*(?=[A-Za-z ]+$)", text)
    kept = [pieces[0]] + [p for p in pieces[1:] if place_key(p) not in cities]
    return fold(_TITLE_CODES.sub(" ", " ".join(kept)))


def fingerprint(company: str, title: str, locations: Iterable[str]) -> str:
    """Same company + same title + same cities. Empty when any part cannot be read, so a
    listing we cannot describe is never merged with another."""
    locations = list(locations)
    cities = city_keys(locations)
    title_part = title_key(title, locations)
    if not company or not title_part or not cities:
        return ""
    digest = hashlib.sha256(f"{company}|{title_part}|{','.join(cities)}".encode()).hexdigest()
    return digest[:40]


_APPLY_SUFFIX = re.compile(r"/(?:apply|application|c/new|apply-now)/?$")
_IDENTITY_PARAMS: Final = frozenset({"gh_jid", "jid", "jobid", "job_id", "req", "reqid", "id"})


def apply_key(url: str | None) -> str:
    """The identity of the page a listing sends people to, whatever tracking is on it.

    Two sources that link to the same posting give the same key, so the second one
    is not shown as another job. Empty for anything that is not an https link."""
    if not url:
        return ""
    try:
        parts = urlsplit(url.strip())
    except ValueError:
        return ""
    if parts.scheme != "https" or not parts.hostname:
        return ""
    host = parts.hostname.casefold().removeprefix("www.")
    path = _APPLY_SUFFIX.sub("", parts.path.casefold()).rstrip("/")
    identity = sorted(
        f"{name.casefold()}={value.casefold()}"
        for name, value in parse_qsl(parts.query)
        if name.casefold() in _IDENTITY_PARAMS
    )
    text = host + path + ("?" + "&".join(identity) if identity else "")
    return hashlib.sha256(text.encode()).hexdigest()[:40]


#: Lower is shown first when two sources list the same job. A listing a person wrote
#: beats one a machine read; a company's own hiring system beats any aggregator we
#: may add later.
RANK_MANUAL: Final = 0
RANK_HIRING_SYSTEM: Final = 10


def source_rank(origin: str) -> int:
    return RANK_MANUAL if origin == "manual" else RANK_HIRING_SYSTEM


# -- links we send people to -------------------------------------------------

#: A listing sends a candidate to the company's own site. These are other job
#: boards, social networks, and redirectors: never the company.
BLOCKED_LINK_HOSTS: Final = (
    "linkedin.com",
    "naukri.com",
    "indeed.com",
    "glassdoor.com",
    "glassdoor.co.in",
    "monsterindia.com",
    "foundit.in",
    "shine.com",
    "timesjobs.com",
    "internshala.com",
    "instahyre.com",
    "bit.ly",
    "tinyurl.com",
    "t.co",
    "goo.gl",
    "wa.me",
    "whatsapp.com",
    "facebook.com",
    "t.me",
)


def link_host_allowed(url: str) -> bool:
    host = (urlsplit(url).hostname or "").casefold()
    return bool(host) and not any(host == b or host.endswith("." + b) for b in BLOCKED_LINK_HOSTS)


# -- is a place in India -----------------------------------------------------

#: The thirty-six states and union territories: closed, and written in the Constitution.
#: Used to recognise India in a location string, never to limit which cities are accepted.
INDIAN_STATES: Final = frozenset(
    fold(name)
    for name in (
        "Andaman and Nicobar Islands",
        "Andhra Pradesh",
        "Arunachal Pradesh",
        "Assam",
        "Bihar",
        "Chandigarh",
        "Chhattisgarh",
        "Dadra and Nagar Haveli and Daman and Diu",
        "Delhi",
        "NCT of Delhi",
        "Goa",
        "Gujarat",
        "Haryana",
        "Himachal Pradesh",
        "Jammu and Kashmir",
        "Jharkhand",
        "Karnataka",
        "Kerala",
        "Ladakh",
        "Lakshadweep",
        "Madhya Pradesh",
        "Maharashtra",
        "Manipur",
        "Meghalaya",
        "Mizoram",
        "Nagaland",
        "Odisha",
        "Orissa",
        "Puducherry",
        "Pondicherry",
        "Punjab",
        "Rajasthan",
        "Sikkim",
        "Tamil Nadu",
        "Telangana",
        "Tripura",
        "Uttar Pradesh",
        "Uttarakhand",
        "Uttaranchal",
        "West Bengal",
    )
)

#: Every other country, so that a state's name next to a foreign country ("Lahore, Punjab,
#: Pakistan") is not mistaken for India. A closed list of countries, not of cities: it only
#: ever says "no".
OTHER_COUNTRIES: Final = frozenset(
    fold(name)
    for name in (
        "Afghanistan", "Albania", "Algeria", "Andorra", "Angola", "Argentina", "Armenia",
        "Australia", "Austria", "Azerbaijan", "Bahamas", "Bahrain", "Bangladesh", "Barbados",
        "Belarus", "Belgium", "Belize", "Benin", "Bhutan", "Bolivia", "Bosnia and Herzegovina",
        "Botswana", "Brazil", "Brunei", "Bulgaria", "Burkina Faso", "Burundi", "Cambodia",
        "Cameroon", "Canada", "Cape Verde", "Central African Republic", "Chad", "Chile", "China",
        "Colombia", "Comoros", "Congo", "Costa Rica", "Croatia", "Cuba", "Cyprus", "Czechia",
        "Czech Republic", "Denmark", "Djibouti", "Dominican Republic", "Ecuador", "Egypt",
        "El Salvador", "Estonia", "Eswatini", "Ethiopia", "Fiji", "Finland", "France", "Gabon",
        "Gambia", "Georgia", "Germany", "Ghana", "Greece", "Guatemala", "Guinea", "Guyana",
        "Haiti", "Honduras", "Hong Kong", "Hungary", "Iceland", "Indonesia", "Iran", "Iraq",
        "Ireland", "Israel", "Italy", "Ivory Coast", "Jamaica", "Japan", "Jordan", "Kazakhstan",
        "Kenya", "Kuwait", "Kyrgyzstan", "Laos", "Latvia", "Lebanon", "Lesotho", "Liberia",
        "Libya", "Liechtenstein", "Lithuania", "Luxembourg", "Madagascar", "Malawi", "Malaysia",
        "Maldives", "Mali", "Malta", "Mauritania", "Mauritius", "Mexico", "Moldova", "Monaco",
        "Mongolia", "Montenegro", "Morocco", "Mozambique", "Myanmar", "Namibia", "Nepal",
        "Netherlands", "The Netherlands", "New Zealand", "Nicaragua", "Niger", "Nigeria",
        "North Korea", "North Macedonia", "Norway", "Oman", "Pakistan", "Palestine", "Panama",
        "Papua New Guinea", "Paraguay", "Peru", "Philippines", "Poland", "Portugal", "Qatar",
        "Romania", "Russia", "Rwanda", "Saudi Arabia", "Senegal", "Serbia", "Seychelles",
        "Sierra Leone", "Singapore", "Slovakia", "Slovenia", "Somalia", "South Africa",
        "South Korea", "South Sudan", "Spain", "Sri Lanka", "Sudan", "Suriname", "Sweden",
        "Switzerland", "Syria", "Taiwan", "Tajikistan", "Tanzania", "Thailand", "Togo",
        "Trinidad and Tobago", "Tunisia", "Turkey", "Turkiye", "Turkmenistan", "Uganda", "Ukraine",
        "United Arab Emirates", "UAE", "United Kingdom", "UK", "Great Britain", "England",
        "Scotland", "Wales", "United States", "United States of America", "USA", "US",
        "Uruguay", "Uzbekistan", "Venezuela", "Vietnam", "Yemen", "Zambia", "Zimbabwe",
        "Korea", "Republic of Korea", "Puerto Rico", "Kosovo", "Macau",
    )
)  # fmt: skip
_INDIA_COUNTRY: Final = frozenset({"in", "ind", "india", "bharat"})
_INDIA_WORD = re.compile(r"\b(?:india|bharat)\b")
_PIN_CODE = re.compile(r"\b[1-8]\d{2}\s?\d{3}\b")
_STATE_NAMES = sorted((re.escape(name) for name in INDIAN_STATES), key=len, reverse=True)
_STATE_PATTERN = re.compile(r"\b(?:" + "|".join(_STATE_NAMES) + r")\b")
_PLACE_SHAPE = re.compile(r"^[a-z][a-z .'-]{1,38}[a-z.]$")


def is_india_country(country: str | None) -> bool | None:
    """True/False when a source states a country, None when it does not."""
    if country is None or not country.strip():
        return None
    return fold(country) in _INDIA_COUNTRY


def names_another_country(location: str) -> bool:
    """Some part of a comma-separated place is a country other than India."""
    return any(fold(part) in OTHER_COUNTRIES for part in location.split(",") if part.strip())


def explicit_india_signal(location: str) -> bool:
    """The text itself says India: the word, a state or territory, an `, IN` suffix, a PIN.

    A state's name beside another country does not count: `Lahore, Punjab, Pakistan`."""
    text = fold(location)
    if not text:
        return False
    if _INDIA_WORD.search(text):
        return True
    if names_another_country(location):
        return False
    if _STATE_PATTERN.search(text):
        return True
    if re.search(r",\s*in\s*$", location.strip(), re.IGNORECASE):
        return True
    return bool(_PIN_CODE.search(location) and re.search(r"[a-z]{3}", text))


def is_india_location(
    location: str, *, country: str | None = None, places: frozenset[str] = frozenset()
) -> bool:
    """Yes when the source says India, the text says India, or every part of it is a place
    already seen in India. A named other country is always no."""
    stated = is_india_country(country)
    if stated is not None:
        return stated
    if explicit_india_signal(location):
        return True
    for part in split_locations(location):
        if names_another_country(part):
            continue
        pieces = [p.strip() for p in part.split(",") if p.strip()]
        if not pieces or not all(
            fold(piece) in GENERIC_PLACE_WORDS or place_key(piece) in places for piece in pieces
        ):
            continue
        if any(place_key(piece) in places for piece in pieces):
            return True
    return False


def looks_like_place(text: str) -> bool:
    """A name that could be an Indian city: not a state, a country, `Remote` or `India`."""
    folded = fold(clean_place(text))
    return (
        bool(_PLACE_SHAPE.match(folded))
        and folded not in GENERIC_PLACE_WORDS
        and folded not in INDIAN_STATES
        and folded not in OTHER_COUNTRIES
        and not _INDIA_WORD.search(folded)
    )


def learn_places(locations: Iterable[str], *, extra_cities: Iterable[str] = ()) -> dict[str, str]:
    """Cities named by locations a source has already said are in India: `key -> name`.

    Only the part before the first comma is a city (`Lucknow, Uttar Pradesh, India` is
    Lucknow). A state, a country, `Remote` and anything with digits is not. A label that
    lists other countries beside India (`United States, Portugal, India`) teaches nothing:
    which of its cities is the Indian one is not written down."""
    found: dict[str, str] = {}
    for label in [*locations, *extra_cities]:
        for part in split_locations(label):
            if names_another_country(part):
                continue
            first = clean_place(part.split(",")[0].strip())
            if looks_like_place(first):
                found.setdefault(place_key(first), first.title() if first.islower() else first)
    return found


def unrecognised_place(location: str) -> str | None:
    """A bare place we could not place: worth showing staff, who may teach it."""
    for part in split_locations(location):
        first = clean_place(part.split(",")[0].strip())
        if looks_like_place(first) and not explicit_india_signal(part):
            return first
    return None
