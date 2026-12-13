"""Bounded repair of missing, completed local days using the existing source ledger."""
from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
from threading import Lock
from time import monotonic
from .health import archived_rows, days, instant, fetch_chunk

FIELDS = {'sleepHistory': 'sleepSeconds', 'hrv': 'hrv',
          'dailySummaries': 'restingHeartRate', 'stress': 'stress'}
_lock = Lock()
_next = 0.0


def profile_scope(profile, archive):
    data = profile.get('data')
    if not profile.get('ok') or profile.get('freshness') == 'stale' or not isinstance(data, dict):
        return None
    name = data.get('displayName')
    if not isinstance(name, str) or not name.strip():
        return None
    # The single-profile archive and the Garmin account together scope this browser's state.
    return sha256(f'overview-v1:{archive}:{name.strip()}'.encode()).hexdigest()


def inspect(core, now):
    end = core.iso_today() - timedelta(days=1)
    start = end - timedelta(days=89)
    with core.archive_connection() as db:
        records, attempts = archived_rows(db, start, end)
    values = {(r[0], r[1]) for r in records if r[2] is not None}
    ledger = {(r[0], r[1]): r for r in attempts}
    calendar = days(start, end)
    outstanding, empty, eligible = set(), {}, []
    confirmed, newest = {}, None
    for source, metric in FIELDS.items():
        absent = 0
        for day in calendar:
            row = ledger.get((day, source))
            stamp = instant(row[3]) if row else None
            if stamp and stamp <= now and row[2] == 'available' and str(stamp.astimezone(core.LOCAL_TZ).date()) > day:
                newest = max(newest, stamp) if newest else stamp
                if (day, metric) not in values:
                    absent += 1
                continue
            outstanding.add((source, day))
            if not stamp or stamp > now or row[2] == 'available' or (now-stamp).total_seconds() >= 1800:
                eligible.append((source, day))
        empty[metric] = absent
        confirmed[metric] = len(calendar) - sum(src == source for src, _ in outstanding)
    job = None
    if eligible:
        source, first = min(eligible, key=lambda x: x[1])
        last = first
        for day in calendar[calendar.index(first)+1:calendar.index(first)+14]:
            if (source, day) not in eligible:
                break
            last = day
        job = (date.fromisoformat(first), date.fromisoformat(last), [FIELDS[source]])
    report = dict(ok=True, start=str(start), end=str(end), pending=len(outstanding),
                  days=90-len({d for _, d in outstanding}), empty=empty,
                  confirmed=confirmed, latestSuccess=newest.isoformat() if newest else None,
                  state='ready' if job else 'waiting' if outstanding else 'complete')
    return report, job


def maintain(core, repair=False):
    global _next
    report, job = inspect(core, datetime.now(timezone.utc))
    if not repair or not job:
        return report
    if not _lock.acquire(blocking=False):
        return dict(report, state='busy')
    try:
        # Never trust a client-supplied interval. Re-check the ledger under the repair lock.
        report, job = inspect(core, datetime.now(timezone.utc))
        if not job:
            return report
        if _next > monotonic() or any(core._cooldown(k) for k in (
                'garmin-auth', 'garmin:sleep-service', 'garmin:hrv-service', 'garmin:usersummary-service')):
            return dict(report, state='waiting')
        _next = monotonic() + 15
        result = fetch_chunk(core, *job)
        after, _ = inspect(core, datetime.now(timezone.utc))
        if result['rateLimited'] or any(not v['ok'] or v['partial'] for v in result['sources'].values()):
            _next = monotonic() + (300 if result['rateLimited'] else 60)
            after['state'] = 'limited' if result['rateLimited'] else 'waiting'
        return after
    finally:
        _lock.release()
