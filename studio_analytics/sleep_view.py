"""Private, read-only view of a selected night and its dated summaries."""
from datetime import timedelta

from . import daily_source_archive as archive, period_archive_retention as retention, health


def _start(day, period):
    if period in (1, 7, 28):
        return day - timedelta(days=period - 1)
    if period != 365:
        raise ValueError('Invalid sleep report period')
    try:
        anniversary = day.replace(year=day.year - 1)
    except ValueError:  # Feb 29
        anniversary = day.replace(year=day.year - 1, day=28)
    return anniversary + timedelta(days=1)


def report(core, scope, day, period):
    first = _start(day, period)
    key = str(day)
    directory = retention.root()
    # Read full-resolution samples for one night, never for a whole chart year.
    days = archive.read_range(directory, core.ARCHIVE_PATH, scope, first=str(first),
                              last=key, source='sleep', zone=core.LOCAL_TZ)
    detail = archive.read_day(directory, core.ARCHIVE_PATH, scope, day=key,
                              source='sleepDetail', zone=core.LOCAL_TZ).get('mcp', {})
    history = []
    summary = {}
    fetched = []
    for i in range((day - first).days + 1):
        date = str(first + timedelta(days=i))
        chosen = archive.choose_producer(days.get(date, {}))
        values = chosen['fields'] if chosen else {}
        row = {k: values.get(k) for k in ('totalSeconds', 'score', 'sleepTargetMinutes')}
        history.append(dict(row, date=date))
        if date == key:
            summary = dict(values)
            if chosen:
                fetched.extend(s['fetchedAt'] for s in chosen['stamps'].values())
    fields = {k: e['value'] for k, e in detail.items()}
    for name in ('need', 'nextNeed'):
        expected = day if name == 'need' else day + timedelta(days=1)
        if name in fields and fields[name]['date'] != str(expected):
            del fields[name]
    line = fields.get('timeline')
    window = summary.get('interval')
    conflict = bool(line and (not window or any(line[k] != window[k] for k in ('startAt', 'endAt'))))
    if conflict:
        # Keep the original summary. Samples, scores and alignment from a
        # different sleep window cannot describe it. Dated needs are independent.
        for key_name in ('timeline', 'factors', 'metrics', 'alignment'):
            fields.pop(key_name, None)
    fetched.extend(detail[k]['fetchedAt'] for k in fields)
    # This is the existing local day note, never presented as a Garmin comment.
    with core.archive_connection() as db:
        note = db.execute('SELECT notes FROM daily_journal WHERE entry_date=?', (key,)).fetchone()
    legacy = None
    if not summary.get('totalSeconds'):
        _, rows = health.legacy_chart_rows(core, day, day)
        legacy = next((r['sleepSeconds'] for r in rows if r.get('sleepSeconds')), None)
    return dict(ok=True, contract='sleep-v1', date=key, period=period, summary=summary, details=fields,
                windowConflict=conflict, history=history, legacySeconds=legacy, note=(note[0] or '').strip() if note else '',
                fetchedAt=max(fetched, key=archive._instant, default=None))
