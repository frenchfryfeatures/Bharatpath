"""The pure rules of the company-listings pipeline: who a company is, when two listings
are one job, and what counts as India. No database."""

import pytest

from app.modules.external_jobs import domain


@pytest.mark.parametrize(
    ("name", "key"),
    [
        ("Meesho", "meesho"),
        ("MEESHO", "meesho"),
        ("Meesho India Pvt. Ltd.", "meesho"),
        ("The Meesho Company Limited", "meesho"),
        ("Mee-sho", "meesho"),
        ("Tata Motors Ltd", "tatamotors"),
        ("Tata Steel", "tatasteel"),
        ("Bank of India", "bankofindia"),
        ("Procter & Gamble", "procterandgamble"),
    ],
)
def test_company_key_joins_spellings_and_keeps_different_companies_apart(
    name: str, key: str
) -> None:
    assert domain.company_key(name) == key


def test_two_tata_companies_are_not_one_company() -> None:
    assert domain.company_key("Tata Motors") != domain.company_key("Tata Steel")
    assert not domain.company_keys("Tata Motors") & domain.company_keys("Tata Steel")


def test_company_keys_drops_trailing_descriptors_but_never_all_of_a_name() -> None:
    assert "meesho" in domain.company_keys("Meesho Technologies Pvt Ltd")
    assert domain.company_keys("Services") == frozenset({"services"})
    assert domain.company_keys("") == frozenset()
    assert domain.company_keys(None) == frozenset()
    assert domain.company_keys("ab") == frozenset()  # too short to compare safely


def test_registrable_domain() -> None:
    assert domain.registrable_domain("https://careers.acme.co.in/jobs") == "acme.co.in"
    assert domain.registrable_domain("www.acme.com") == "acme.com"
    assert domain.registrable_domain("HTTPS://Jobs.Acme.COM/x?y=1") == "acme.com"
    assert domain.registrable_domain("") == ""
    assert domain.registrable_domain(None) == ""
    assert domain.registrable_domain("localhost") == ""


# -- onboarded employers --------------------------------------------------------


EMPLOYERS = [
    ("Meesho Technologies Pvt Ltd", "Meesho", "https://www.meesho.com"),
    ("Acme Traders LLP", None, "https://linkedin.com/company/acme"),
    ("Zeta Services Private Limited", None, None),
]


def test_a_company_with_the_same_name_is_matched_however_it_is_spelt() -> None:
    index = domain.OnboardedIndex.build(EMPLOYERS)
    assert index.match("Meesho", None) == "name"
    assert index.match("meesho india", None) == "name"
    assert index.match("Zeta", None) == "name"
    assert index.match("Paytm", None) is None


def test_a_company_is_matched_by_website_when_the_names_differ() -> None:
    index = domain.OnboardedIndex.build(EMPLOYERS)
    assert index.match("Fashnear", "https://careers.meesho.com/jobs") == "website"


def test_a_shared_website_proves_nothing() -> None:
    index = domain.OnboardedIndex.build(EMPLOYERS)
    # Acme listed a LinkedIn page as its website; that is not Acme's domain.
    assert index.match("Somebody Else", "https://linkedin.com/company/other") is None
    assert "linkedin.com" not in index.domains


def test_staff_override_beats_the_name_comparison() -> None:
    assert domain.block_reason(None, "name") == domain.BLOCK_REASONS["name"]
    assert domain.block_reason("different", "name") is None
    assert domain.block_reason("same", None) == domain.BLOCK_REASONS["staff"]
    assert domain.block_reason(None, None) is None
    assert domain.block_reason("same", "name") == domain.BLOCK_REASONS["staff"]


# -- one job, however many sources list it ---------------------------------------


def test_the_same_job_has_one_fingerprint_whatever_decorates_it() -> None:
    base = domain.fingerprint("meesho", "Senior Engineer", ["Bengaluru"])
    assert base
    assert base == domain.fingerprint("meesho", "Senior Engineer (m/f/d)", ["Bangalore, India"])
    assert base == domain.fingerprint("meesho", "Senior Engineer - Bengaluru", ["Bengaluru"])
    assert base == domain.fingerprint("meesho", "SENIOR  ENGINEER", ["Bengaluru, Karnataka"])
    assert base == domain.fingerprint("meesho", "Senior Engineer R-102345", ["Bengaluru"])


def test_a_different_job_company_or_city_is_a_different_fingerprint() -> None:
    base = domain.fingerprint("meesho", "Senior Engineer", ["Bengaluru"])
    assert base != domain.fingerprint("meesho", "Staff Engineer", ["Bengaluru"])
    assert base != domain.fingerprint("paytm", "Senior Engineer", ["Bengaluru"])
    assert base != domain.fingerprint("meesho", "Senior Engineer", ["Pune"])
    assert base != domain.fingerprint("meesho", "Senior Engineer", ["Bengaluru", "Pune"])


def test_a_listing_that_cannot_be_described_is_never_merged() -> None:
    assert domain.fingerprint("", "Engineer", ["Pune"]) == ""
    assert domain.fingerprint("acme", "", ["Pune"]) == ""
    assert domain.fingerprint("acme", "Engineer", []) == ""
    assert domain.fingerprint("acme", "Engineer", ["Remote"]) == ""


def test_apply_key_ignores_tracking_and_trailing_apply() -> None:
    plain = domain.apply_key("https://jobs.lever.co/meesho/7d9af9b5")
    assert plain
    assert plain == domain.apply_key("https://jobs.lever.co/meesho/7d9af9b5/apply")
    assert plain == domain.apply_key("https://jobs.lever.co/meesho/7d9af9b5/?lever-source=x")
    assert plain == domain.apply_key("https://JOBS.lever.co/meesho/7d9af9b5#top")
    assert plain != domain.apply_key("https://jobs.lever.co/meesho/other")


def test_apply_key_keeps_an_identifying_parameter() -> None:
    one = domain.apply_key("https://acme.com/careers?gh_jid=111&utm_source=x")
    two = domain.apply_key("https://acme.com/careers?gh_jid=222&utm_source=x")
    assert one and two and one != two


def test_apply_key_is_empty_for_a_link_that_is_not_https() -> None:
    assert domain.apply_key("http://acme.com/jobs/1") == ""
    assert domain.apply_key("") == ""
    assert domain.apply_key(None) == ""


def test_a_listing_staff_wrote_outranks_one_a_machine_read() -> None:
    assert domain.source_rank("manual") < domain.source_rank("import")


# -- links ----------------------------------------------------------------------


@pytest.mark.parametrize(
    "url",
    [
        "https://www.linkedin.com/jobs/view/1",
        "https://in.indeed.com/viewjob?jk=1",
        "https://www.naukri.com/job-listings-x",
        "https://bit.ly/abc",
        "https://m.facebook.com/jobs/1",
    ],
)
def test_other_job_boards_and_shorteners_are_never_where_a_listing_leads(url: str) -> None:
    assert not domain.link_host_allowed(url)


@pytest.mark.parametrize(
    "url",
    [
        "https://jobs.lever.co/meesho/1",
        "https://boards.greenhouse.io/x/jobs/1",
        "https://careers.acme.com/apply",
        "https://notlinkedin.com/jobs",
    ],
)
def test_a_companys_own_link_is_allowed(url: str) -> None:
    assert domain.link_host_allowed(url)


# -- India, with no list of cities -----------------------------------------------


@pytest.mark.parametrize(
    "location",
    [
        "Pune, Maharashtra",
        "Bengaluru, Karnataka, India",
        "Gurugram, IN",
        "Hyderabad 500081",
        "Tezpur, Assam",
        "Imphal, Manipur",
        "Port Blair, Andaman and Nicobar Islands",
        "India",
        "Lucknow, Uttar Pradesh",
        "Delhi",
    ],
)
def test_text_that_says_it_is_india_is_india_for_any_city(location: str) -> None:
    assert domain.is_india_location(location)


@pytest.mark.parametrize(
    "location",
    ["London", "London, UK", "Austin, Texas", "Remote", "Singapore", "Dublin, Ireland", ""],
)
def test_a_place_that_says_nothing_about_india_is_not(location: str) -> None:
    assert not domain.is_india_location(location)


def test_a_source_that_states_a_country_is_decisive_both_ways() -> None:
    assert domain.is_india_location("Pune", country="IN")
    assert domain.is_india_location("Anywhere", country="india")
    assert not domain.is_india_location("Pune", country="US")
    # The source's country beats the words: "Indiana" is not India, Hyderabad, Pakistan is not.
    assert not domain.is_india_location("Hyderabad", country="PK")


def test_a_states_name_beside_another_country_is_not_india() -> None:
    assert not domain.is_india_location("Lahore, Punjab, Pakistan")
    assert not domain.is_india_location("Delhi, NY, USA")
    assert not domain.is_india_location("Indianapolis, Indiana")
    # ...and such a place teaches us nothing about India.
    assert not domain.explicit_india_signal("Lahore, Punjab, Pakistan")
    assert domain.is_india_location("Lahore, Punjab, Pakistan, India")  # the source says so


def test_a_bare_city_is_india_once_it_has_been_seen_in_india() -> None:
    places = frozenset({"lucknow"})
    assert not domain.is_india_location("Lucknow")
    assert domain.is_india_location("Lucknow", places=places)
    assert domain.is_india_location("Lucknow / Remote", places=places)
    assert not domain.is_india_location("Paris", places=places)


def test_cities_are_learned_from_postings_that_say_india() -> None:
    learned = domain.learn_places(
        ["Lucknow, Uttar Pradesh, India", "Remote", "Karnataka", "India", "Pune / Mumbai"]
    )
    assert set(learned) == {"lucknow", "pune", "mumbai"}


def test_a_country_is_never_learned_as_a_place() -> None:
    # SingleStore's real label. Learning its first piece made every bare "United States"
    # posting on the board count as India.
    assert domain.learn_places(["United States, Portugal, India "]) == {}
    assert domain.learn_places(["Lisbon, Portugal, India"]) == {}
    assert not domain.looks_like_place("United States")
    assert not domain.looks_like_place("Singapore")
    places = frozenset(domain.learn_places(["Pune, India"]))
    assert not domain.is_india_location("United States", places=places)
    assert not domain.is_india_location("Pune, United States", places=places)


def test_a_country_named_inside_a_known_place_list_still_vetoes() -> None:
    assert not domain.is_india_location("Hyderabad, Germany", places=frozenset({"hyderabad"}))


@pytest.mark.parametrize(
    ("label", "city"),
    [
        ("Remote - Bangalore", "bengaluru"),
        ("Remote - Bengaluru, India", "bengaluru"),
        ("Bangalore - DD", "bengaluru"),
        ("Bengaluru-VTP", "bengaluru"),
        ("Mumbai-OWC", "mumbai"),
        ("Hybrid - Pune", "pune"),
        ("Bangalore,(Office)", "bengaluru"),
    ],
)
def test_work_mode_words_and_office_codes_are_not_part_of_the_city(label: str, city: str) -> None:
    assert domain.city_keys([label]) == [city]


def test_one_job_in_the_same_city_written_two_ways_has_one_fingerprint() -> None:
    plain = domain.fingerprint("acme", "Data Engineer", ["Bengaluru"])
    assert plain
    assert plain == domain.fingerprint("acme", "Data Engineer", ["Remote - Bangalore"])
    assert plain == domain.fingerprint("acme", "Data Engineer", ["Bangalore - DD, India"])


def test_either_of_two_cities_is_two_places() -> None:
    assert domain.split_locations("Pune or Bangalore") == ["Pune", "Bangalore"]
    learned = domain.learn_places(["Pune or Bangalore, India"])
    assert set(learned) == {"pune", "bengaluru"}


def test_only_the_work_mode_and_a_state_is_not_a_city() -> None:
    assert domain.learn_places(["Remote - Maharashtra", "Remote - India", "Remote", "Hybrid"]) == {}


def test_a_hyphenated_name_with_a_real_tail_is_kept_whole() -> None:
    # Only a short code after the dash is an office; "Sri-Ganganagar" stays a place.
    assert domain.city_keys(["Sri-Ganganagar"]) == ["sriganganagar"]


def test_old_and_new_names_are_one_city() -> None:
    assert domain.place_key("Bangalore") == domain.place_key("Bengaluru")
    assert domain.place_key("Gurgaon") == domain.place_key("Gurugram")


def test_a_place_we_could_not_place_is_reported_for_staff() -> None:
    assert domain.unrecognised_place("Nowheresville") == "Nowheresville"
    assert domain.unrecognised_place("Pune, Maharashtra") is None
    assert domain.unrecognised_place("Remote") is None
