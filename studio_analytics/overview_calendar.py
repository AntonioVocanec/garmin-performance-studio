"""Revision history for the Overview calendar. Existing plan/archive rows stay untouched."""
from datetime import date, datetime, timedelta
from hashlib import sha256
import json
import re
import sqlite3

from .overview_runna import _identity, enrich, from_instructions, is_report, measured_report, reconcile


def number(value, *, positive=False):
    if (isinstance(value, (int, float)) and not isinstance(value, bool)
            and 0 <= value < 1e15 and (value or not positive)):
        return value
    return None


def _digest(*values):
    return sha256(json.dumps(values, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def _key(event):
    # The DTSTART may move. RECURRENCE-ID, when present, refers to the original occurrence.
    if event.get('uid'):
        return _digest('uid', event['uid'], event.get('recurrenceId') or '')
    # Without a provider key we cannot assume that two entries describe the same workout.
    return _digest('local', event['date'], event.get('start'), event.get('title'))


def _plan_data(event):
    """Only store fields for the UI, never the source calendar URL or access token."""
    span = event.get('durationRangeSeconds')
    low, high = span if isinstance(span, (list, tuple)) and len(span) == 2 else (None, None)
    valid_range = number(low, positive=True) and number(high, positive=True) and low <= high
    title = str(event.get('title') or 'Runna training')
    description = str(event.get('description') or '')
    km = number(event.get('distanceKm'), positive=True)
    # As in overviewRunna.ts, a distance inside an interval is not a workout total.
    if not km:
        suffix = re.search(r'•\s*(\d+(?:[.,]\d+)?)\s*km\s*$', title, re.I)
        header = re.match(r'^[^•\n]{1,90}•\s*(\d+(?:[.,]\d+)?)\s*km\s*•\s*(?:\d+h\s*)?\d+m(?:\s*[-–]\s*(?:\d+h\s*)?\d+m)?(?=\s|$)', description.strip(), re.I)
        if suffix and header:
            a, b = [float(match[1].replace(',', '.')) for match in (suffix, header)]
            km = number(a, positive=True) if a == b else None
    return dict(date=event['date'], start=event.get('start'), allDay=bool(event.get('allDay')),
                title=title, description=description, distanceKm=km,
                intervalDistanceKm=number(event.get('intervalDistanceKm'), positive=True),
                distanceStatus=event.get('distanceStatus') or '',
                durationRangeSeconds=[low, high] if valid_range else None,
                durationSeconds=number(event.get('durationSeconds'), positive=True),
                runnaUrl=event.get('runnaUrl'), _sequence=event.get('sequence', 0))


def _same_definition(old, new):
    if is_report(old) or is_report(new):
        return is_report(old) and is_report(new) and from_instructions(old) == from_instructions(new)
    # Compare persisted fields of older legacy plans only. Filling in previously
    # unavailable instructions/URLs is not a plan change.
    keys = ['date', 'start', 'allDay', 'title', 'distanceKm', 'durationRangeSeconds']
    if old.get('description'):
        keys.append('description')
    if old.get('durationSeconds') and not old.get('allDay'):
        keys.append('durationSeconds')
    return all(old[k] == new[k] for k in keys)


def _observe(db, event, stamp, *, removed=False):
    plan_id = _key(event)
    data = _plan_data(event)
    if event.get('_calendarEndUtc'):
        data['_calendarEndUtc'] = event['_calendarEndUtc']
    if removed:
        data['_withdrawn'] = True
    cur = db.execute(
        'SELECT revision, payload, removed FROM overview_plan_history WHERE plan_id=? AND current=1',
        (plan_id,)).fetchone()
    previous = None
    if cur:
        prior = json.loads(cur[1])
        if data['_sequence'] < prior.get('_sequence', 0):
            # A delayed feed cannot resurrect an earlier version of this UID.
            return None
        if not removed and is_report(data) and not is_report(prior) and (not cur[2] or event.get('uid') and prior.get('_withdrawn')):
            # An old completion replay cannot reinstate an explicitly withdrawn plan.
            if cur[2]:
                return plan_id
            # Some calendars reuse the scheduled UID for a result. Never
            # replace the plan's target or start time with recorded values.
            if _identity(prior) == _identity(data):
                previous_report = prior.get('_sameUidReport') or {}
                if event.get('uid') and data['_sequence'] < previous_report.get('_sequence', 0):
                    return plan_id
                enrich(prior, data)
                if event.get('uid'):
                    # Retain the report order even if its measurements aren't
                    # precise enough for matching. Its instructions can be valid.
                    prior['_sameUidReport'] = measured_report(data) or {'_sequence': data['_sequence']}
                db.execute('UPDATE overview_plan_history SET payload=? WHERE revision=?',
                           (json.dumps(prior, ensure_ascii=False), cur[0]))
            return plan_id
        # Before explicit DTEND instants were retained, older rows stored
        # only their positive civil-time duration. Compare once by that same
        # representation on the same calendar revision; never carry a decision
        # across a newly observed endpoint change or changed prescription.
        comparison = data
        if (event.get('uid') and not prior.get('_calendarEndUtc') and prior.get('durationSeconds')
                and event.get('_priorCivilSeconds') == prior['durationSeconds']
                and prior.get('_sequence', 0) == data['_sequence']):
            comparison = {**data, 'durationSeconds': prior['durationSeconds']}
        same_endpoint = (not prior.get('_calendarEndUtc') or not data.get('_calendarEndUtc')
                         or prior['_calendarEndUtc'] == data['_calendarEndUtc'])
        if same_endpoint and _same_definition(prior, comparison) and cur[2] == removed:
            if '_sameUidReport' in prior and prior.get('_sequence', 0) == data['_sequence']:
                data['_sameUidReport'] = prior['_sameUidReport']
            for name in ('_hiddenReport', '_instructions', '_workoutUrl'):
                if name in prior:
                    data[name] = prior[name]
            db.execute('UPDATE overview_plan_history SET last_seen=?, payload=? WHERE revision=?',
                       (stamp, json.dumps(data, ensure_ascii=False), cur[0]))
            return plan_id
        previous = prior['distanceKm']
        db.execute('UPDATE overview_plan_history SET current=0 WHERE revision=?', (cur[0],))
        # Retain the old decision for audit. It must not claim an activity on a new revision.
        db.execute('UPDATE overview_link_history SET current=0 WHERE plan_id=? AND current=1', (plan_id,))
    revision = _digest(plan_id, cur[0] if cur else None, data, removed)
    db.execute('''INSERT INTO overview_plan_history
        (plan_id,revision,day,payload,last_seen,current,removed,previous_km,changed)
        VALUES(?,?,?,?,?,1,?,?,?)''',
        (plan_id, revision, data['date'], json.dumps(data, ensure_ascii=False), stamp,
         int(removed), previous, int(cur is not None)))
    return plan_id


def install(db: sqlite3.Connection):
    """Additive tables only. No change to legacy row shapes or the reader's schema ceiling."""
    db.execute('''CREATE TABLE IF NOT EXISTS overview_plan_history (
        plan_id TEXT NOT NULL, revision TEXT PRIMARY KEY, day TEXT NOT NULL, payload TEXT NOT NULL,
        last_seen TEXT NOT NULL, current INTEGER NOT NULL, removed INTEGER NOT NULL,
        previous_km REAL, changed INTEGER NOT NULL)''')
    db.execute('''CREATE UNIQUE INDEX IF NOT EXISTS overview_current_plan
        ON overview_plan_history(plan_id) WHERE current=1''')
    db.execute('''CREATE INDEX IF NOT EXISTS overview_plan_day ON overview_plan_history(day)
        WHERE current=1 AND removed=0''')
    db.execute('''CREATE TABLE IF NOT EXISTS overview_link_history (
        plan_id TEXT NOT NULL, revision TEXT NOT NULL REFERENCES overview_plan_history(revision),
        activity_id TEXT NOT NULL, version INTEGER NOT NULL,
        action TEXT NOT NULL CHECK(action IN ('confirm','revoke')), decided_at TEXT NOT NULL,
        current INTEGER NOT NULL, PRIMARY KEY (revision,version))''')
    db.execute('''CREATE UNIQUE INDEX IF NOT EXISTS overview_current_link
        ON overview_link_history(plan_id) WHERE current=1''')
    db.execute('''CREATE UNIQUE INDEX IF NOT EXISTS overview_linked_activity
        ON overview_link_history(activity_id) WHERE current=1 AND action='confirm' ''')
    db.execute('''CREATE TABLE IF NOT EXISTS overview_plan_coverage (
        day TEXT PRIMARY KEY, fetched_at TEXT NOT NULL, complete INTEGER NOT NULL)''')
    if not db.execute('SELECT 1 FROM overview_plan_history LIMIT 1').fetchone():
        # Old rows use a hash including the title/start. Reconstruct in observation
        # order so that changes under a single UID cannot be counted twice.
        rows = db.execute('''SELECT event_date,runna_uid,start_time,all_day,title,distance_km,
            duration_min_seconds,duration_max_seconds,last_seen FROM runna_plan
            ORDER BY last_seen,first_seen,event_key''')
        for day, uid, start, all_day, title, km, low, high, stamp in rows:
            _observe(db, dict(date=day, uid=uid, start=start, allDay=all_day, title=title,
                              distanceKm=km, durationRangeSeconds=[low, high]), stamp)
    reconcile(db)


def _not_started(start, stamp):
    # A missing timed event is withdrawable only when its start is known not
    # to precede the snapshot. ISO strings sort by wall time, not by instant
    # during the repeated hour. An old offset-less value cannot settle this.
    try:
        planned = datetime.fromisoformat(start)
        seen = datetime.fromisoformat(stamp)
        return planned.utcoffset() is not None and seen.utcoffset() is not None and planned >= seen
    except (TypeError, ValueError, OverflowError):
        return False


def observe_plans(db, events, stamp, *, snapshot=False, complete=True):
    """Capture a validated calendar as a whole. A failed/partial read cannot discard unseen plans."""
    today = date.fromisoformat(stamp[:10])
    seen = set()
    earliest = today
    for event in events:
        try:
            day = date.fromisoformat(event['date'])
        except (KeyError, ValueError, TypeError):
            complete = False
            continue
        if day < today - timedelta(days=365) and snapshot:
            continue
        earliest = min(earliest, day)
        removed = event.get('cancelled') or event.get('isRun') is False
        if removed and not db.execute('SELECT 1 FROM overview_plan_history WHERE plan_id=? AND current=1',
                                      (_key(event),)).fetchone():
            continue
        observed = _observe(db, event, stamp, removed=bool(removed))
        if observed is None:
            complete = False
        else:
            seen.add(observed)
    seen.update(reconcile(db))
    if not snapshot:
        return
    if complete:
        # Runna feeds can stop listing completed workouts. Preserve past sessions
        # unless a replacement or explicit cancellation identifies them by UID.
        pending = db.execute('''SELECT plan_id,payload FROM overview_plan_history
            WHERE current=1 AND removed=0 AND day>=?''', (str(today),)).fetchall()
        for plan_id, encoded in pending:
            if plan_id in seen:
                continue
            plan = json.loads(encoded)
            if plan['date'] == str(today) and not plan['allDay'] and not _not_started(plan.get('start'), stamp):
                continue
            db.execute('UPDATE overview_plan_history SET removed=1 WHERE current=1 AND plan_id=?', (plan_id,))
            db.execute('UPDATE overview_link_history SET current=0 WHERE current=1 AND plan_id=?', (plan_id,))
    # Future coverage spans the same horizon as the 14-day schedule, including T+7.
    # Older coverage begins no earlier than the first event actually returned by the feed.
    db.executemany('''INSERT INTO overview_plan_coverage(day,fetched_at,complete) VALUES(?,?,?)
        ON CONFLICT(day) DO UPDATE SET fetched_at=excluded.fetched_at,complete=excluded.complete''',
        ((str(today + timedelta(days=n)), stamp, int(complete))
         for n in range((earliest - today).days, 14)))
