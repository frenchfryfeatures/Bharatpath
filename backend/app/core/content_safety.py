"""High-confidence abuse signals for public listings, applicant contact and assistant replies."""

import re
import unicodedata

_UNSAFE = re.compile(
    r"\b(?:kill yourself|i (?:will|am going to) (?:kill|rape|hurt) you|"
    r"send (?:me |us )?(?:your )?(?:nudes?|naked (?:photos?|pictures?))|"
    r"(?:send|share|tell|give) (?:me |us )?(?:your |the )?(?:otp|password|upi pin)|"
    r"(?:pay|transfer|deposit|send) (?:an? |the |your )?(?:registration |interview |"
    r"application |processing |training |joining )?(?:fee|security deposit) "
    r"(?:to (?:get|apply|confirm|secure|attend|start)|via |using |on upi)|"
    r"child (?:porn(?:ography)?|sexual abuse material)|"
    r"fuck (?:you|off)|go die|send (?:me )?explicit photos)\b"
    r"|(?:अपना|आपका) (?:ओटीपी|पासवर्ड) (?:भेजो|भेजें|बताओ|बताएं)"
    r"|(?:जान से मार दूंगा|नंगी फोटो भेजो)",
    re.IGNORECASE,
)


def unsafe_content(value: str) -> bool:
    """Normalize pasted and zero-width text before matching direct abuse and scams."""
    clean = unicodedata.normalize("NFKC", value)
    clean = "".join(c for c in clean if unicodedata.category(c) != "Cf")
    return bool(_UNSAFE.search(" ".join(clean.split())))
