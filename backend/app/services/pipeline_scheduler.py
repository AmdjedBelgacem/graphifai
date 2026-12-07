from __future__ import annotations

from datetime import datetime, timezone

import croniter


def compute_next_run(cron_expression: str) -> datetime | None:
    try:
        base = datetime.now(timezone.utc)
        cron = croniter.croniter(cron_expression, base)
        return cron.get_next(datetime)
    except (ValueError, KeyError):
        return None
