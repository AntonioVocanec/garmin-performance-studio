"""Optional Hill MCP scheduler integration; no independent provider or auth.

Uses the existing account-bound daily Hill archive and its conflict-protecting
writer. Exact dates only; weekly aggregates/latest summary are not observations.
"""
from datetime import datetime, timedelta, timezone
from .local_mcp_refresh import RefreshJob, Outcome, Observation
from . import hill_dated_archive as hill, period_archive_retention as retention

TOOL = 'get_hill_score'


def hill_rows(payload, start, end):
    if not isinstance(payload, dict) or payload.get('request_errors'):
        raise ValueError('Unverified Hill response')
    rows = payload.get('daily_scores')
    if not isinstance(rows, list) or len(rows) > 3:
        raise ValueError('Unbounded Hill daily response')
    # Installed tool does not produce carried-forward rows; accept only the
    # actual daily observation and reject malformed/contradictory batches.
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError('Invalid dated Hill row')
        day = row.get('date')
        hill._date(day)
        if not start <= day <= end or row.get('source_date', day) != day or row.get('carried_forward', False) is not False:
            raise ValueError('Contradictory Hill source date')
    return hill.from_mcp(payload, start=start, end=end)


def _stamps_valid(stamps):
    try:
        if not isinstance(stamps, tuple) or len(stamps) != 2:
            return False
        start, end = [datetime.fromisoformat(x) for x in stamps]
        return start.utcoffset() == timedelta(0) and end.utcoffset() == timedelta(0) and start <= end
    except (TypeError, ValueError, OverflowError):
        return False


def _verified_archive(folder, db, owner):
    pin = retention._pin(retention._get(folder / retention.BIND, 2048), db)
    if (pin['archive'], pin['account']) != owner:
        raise ValueError('Hill archive identity changed')
    path = retention._plain(folder / hill.private_destination().name)
    if not path.is_file():
        raise ValueError('Hill archive not provisioned')
    return path


def hill_job(core, mcp, scope):
    def run():
        if mcp.tools is None or TOOL not in mcp.tools:
            return Outcome('deferred')
        with mcp.refresh_permission():
            owner = scope()
            if owner is None or mcp.current_producer() != owner:
                return Outcome('blocked')
            # Separate a verified local optional-pack gap from an owner fault.
            # Neither admits a source call, but the former must not starve a
            # later safe job in the shared scheduler.
            folder = retention._plain(retention.root())
            try:
                with retention._lock(folder):
                    if retention.checked_bound_scope(folder,core.ARCHIVE_PATH,{'account':owner[1]}) != owner:
                        return Outcome('blocked')
            except (OSError,ValueError,TypeError):
                return Outcome('blocked')
            try:
                with retention._lock(folder):
                    before = hill._load(_verified_archive(folder, core.ARCHIVE_PATH, owner))
            except (OSError, ValueError, TypeError):
                try:
                    with retention._lock(folder):
                        bound=retention.checked_bound_scope(folder,core.ARCHIVE_PATH,{'account':owner[1]})
                except (OSError,ValueError,TypeError):
                    return Outcome('blocked')
                return Outcome('deferred' if bound==owner and scope()==owner and mcp.current_producer()==owner else 'blocked')
            end = core.iso_today()
            start = str(end - timedelta(days=2))
            through = str(end)
            payload = mcp.read_bound(TOOL, {'start_date': start, 'end_date': through}, owner)
            if payload is None:
                return Outcome('deferred')
            marker, stamps = mcp.marker(), mcp.stamps()
            if not mcp.marker_current(marker) or not _stamps_valid(stamps):
                return Outcome('blocked')
            try:
                rows = hill_rows(payload, start, through)
            except (ValueError, TypeError, ArithmeticError, KeyError):
                return Outcome('deferred')
            with mcp.producer_lease(owner):
                if scope() != owner or not mcp.marker_current(marker) or mcp.current_producer() != owner:
                    return Outcome('blocked')
                try:
                    with retention._lock(folder):
                        path = _verified_archive(folder, core.ARCHIVE_PATH, owner)
                        if scope() != owner or not mcp.marker_current(marker):
                            return Outcome('blocked')
                        if end != core.iso_today():
                            return Outcome('deferred')
                        changed, conflicts = hill.refresh_recent_mcp(path, rows, before)
                except (OSError, ValueError, TypeError):
                    return Outcome('deferred')
            # A conflicting native row still prevents a complete import.
            coverage = ('confirmed_empty' if not rows else 'partial' if conflicts or rows[-1]['date']!=through
                        or any(row[k] is None for row in rows for k in hill.KEYS) else 'current')
            evidence = Observation(changed=bool(changed), coverage=coverage, fetched_at=stamps[1],
                                   source_day=rows[-1]['date'] if rows and not conflicts else None,
                                   records=len(rows)-conflicts)
            return Outcome('deferred' if conflicts else 'received' if rows else 'empty', evidence=evidence)
    return RefreshJob('hill_score', 600, run, retry=1800)


def jobs(core, mcp, scope):
    return (hill_job(core, mcp, scope),)
