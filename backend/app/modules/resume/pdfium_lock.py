"""One lock for every use of pdfium in a process.

pdfium is not thread-safe: two threads inside it at once can corrupt its
state or crash the process, and pypdfium2 does not serialise calls for us.
The API draws the resume builder's previews in its thread pool, so every use
takes this lock. What somebody uploaded is read and drawn in a process of its
own (`apart.py`), which has its own.
"""

from __future__ import annotations

import threading
from typing import Final

PDFIUM_LOCK: Final = threading.Lock()
