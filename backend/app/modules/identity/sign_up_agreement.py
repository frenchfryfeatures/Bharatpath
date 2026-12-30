"""What the box at sign-up said (client, 2026-12-29).

Nobody can create an account without ticking it, AI companies included. Each
tick is a `signup_agreement_accepted` row in the audit log naming a version;
with the account's pool, that names the words below. **Add a version, never
edit one**: somebody agreed to it. A test on each client holds its screen to
the words here.
"""

from __future__ import annotations

WORDS: dict[str, dict[str, str]] = {
    "2026-12-29": {
        "CANDIDATE": (
            "I have read and agree to the Terms of use and Privacy Policy, and I allow "
            "BharatPath to share my resume, profile, messages and interview recordings with "
            "AI companies (OpenAI, outside India, and Sarvam AI) to run its features."
        ),
        "BUSINESS": (
            "I have read and agree to the Terms of use and Privacy Policy, including "
            "BharatPath’s use of AI companies (OpenAI, outside India, and Sarvam AI) to run "  # noqa: RUF001 - the screen's own apostrophe
            "its features."
        ),
    },
}
