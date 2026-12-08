from __future__ import annotations

from datetime import datetime, timezone

import croniter


def compute_next_run(cron_expression: str, base: datetime | None = None) -> datetime | None:
    """The first time after ``base`` (default: now, UTC) that the cron expression fires."""
    try:
        cron = croniter.croniter(cron_expression, base or datetime.now(timezone.utc))
        return cron.get_next(datetime)
    except (ValueError, KeyError):
        return None
