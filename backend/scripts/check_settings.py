#!/usr/bin/env python
"""Whether the app starts with this environment's settings.

`deploy/ship.sh` asks the new image before it replaces a running one
(2026-12-24): a setting the new code refuses would otherwise be found out by
the stack not coming back. It says what is refused and never prints a value.
"""

from __future__ import annotations

import sys

from pydantic import ValidationError

from app.settings import get_settings


def main() -> int:
    try:
        get_settings()
    except ValidationError as refused:
        print("The app would not start with these settings:")
        for problem in refused.errors(include_input=False, include_context=False):
            where = ".".join(str(part) for part in problem["loc"]).upper()
            reason = problem["msg"].removeprefix("Value error, ")
            print(f"  {where}: {reason}" if where else f"  {reason}")
        return 1
    print("settings accepted")
    return 0


if __name__ == "__main__":
    sys.exit(main())
