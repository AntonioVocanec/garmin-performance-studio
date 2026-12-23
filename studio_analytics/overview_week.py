"""Seven-day Overview projection and compare-and-set decisions for individual Runna occurrences."""
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
import json
import re
from typing import Literal

from fastapi import HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field

from .overview_calendar import number
from .overview_series import order_activity_starts
from .training import is_sauna_activity
from .overview_runna import _identity, is_report, report_matches, visible_plan

DAY = timedelta(days=1)


class WeekDecision(BaseModel):
    model_config = ConfigDict(extra='forbid')
    start: date
    planId: str = Field(pattern=r'^[a-f0-9]{64}$')
    revision: str = Field(pattern=r'^[a-f0-9]{64}$')
    activityId: str = Field(pattern=r'^[0-9]{1,20}$')
    expectedVersion: int = Field(strict=True, ge=0, le=2_147_483_647)
    action: Literal['confirm', 'revoke']


def _coverage(row, present, day, today, now):
    if not row:
        return 'partial' if present else 'missing'
    stamp, complete = row
    if complete == -1:
        return 'stale'
    if not complete:
        return 'partial'
    # Previously observed days preserve their historical coverage. Live data
    # requires a recent successful acquisition, never just a fresh page load.
    if day >= today:
        try:
            fetched = datetime.fromisoformat(stamp)
            if fetched.tzinfo is None or now - fetched > timedelta(hours=1):
                return 'stale'
        except (TypeError, ValueError):
            return 'stale'
    return 'complete'


def _read_activities(db, days, coverage, today):
    rows = db.execute('''SELECT a.activity_id,a.activity_date,a.name,a.sport,a.is_run,a.distance_meters,
        a.duration_seconds,a.pace_seconds_per_km,a.average_heart_rate,a.training_load,a.elevation_gain,
        s.data_json,s.fetched_at
        FROM activities a LEFT JOIN analytics_activity_snapshots s ON s.activity_id=a.activity_id
        WHERE a.activity_date BETWEEN ? AND ? ORDER BY a.activity_date, a.activity_id''',
        (min(days), max(days)))
    for ident, day, name, sport, run, distance, duration, pace, hr, load, ascent, encoded, fetched in rows:
        if day not in days or day > today:
            continue
        stamp, complete = coverage.get(day, (None, False))
        if complete and fetched and stamp and fetched < stamp:
            # Full newer Garmin snapshot no longer included this entry. Keep
            # historical rows intact, but do not count a removed activity twice.
            continue
        try:
            item = json.loads(encoded) if encoded else {}
        except (TypeError, ValueError):
            item = {}
        if not isinstance(item, dict):
            item = {}
        timestamp = str(item.get('date') or day)
        if timestamp[:10] != day:
            continue
        sauna = is_sauna_activity(name, sport, run, item.get('isSauna'))
        def measurement(key, fallback=None):
            return number(item.get(key, fallback))
        days[day]['activities'].append(dict(
            id=str(ident), date=timestamp, name=str(item.get('name') or name or 'Aktivnost'),
            type=str(item.get('type') or sport or ''), isSauna=sauna,
            isRun=bool(item.get('isRun', run)) and not sauna,
            distanceMeters=None if sauna else measurement('distanceMeters', distance),
            durationSeconds=measurement('durationSeconds', duration), elapsedSeconds=measurement('elapsedSeconds'),
            paceSecondsPerKm=measurement('paceSecondsPerKm', pace), avgHeartRate=measurement('avgHeartRate', hr),
            trainingLoad=measurement('trainingLoad', load), elevationGain=measurement('elevationGain', ascent),
            averagePower=measurement('averagePower'), calories=measurement('calories'),
            averageSpeedMps=measurement('averageSpeedMps'), averageCadence=measurement('averageCadence')))
    # Use the same zone (including the host fallback) as the daily summary.
    from server import LOCAL_TZ
    for day in days.values():
        # SQL already supplies a stable ID tie-breaker. Keep source fields intact.
        day['activities'] = order_activity_starts(day['activities'], LOCAL_TZ)


def _filled_in_plan(db, key, data):
    """A first, sparse all-day calendar entry can later acquire its missing target."""
    if not data.get('allDay') or not data.get('distanceKm') or is_report(data):
        return False
    # Keep stored revisions for compare-and-set. Never reinterpret a user decision,
    # cancellation, reschedule or an earlier change of prescription.
    prior = db.execute("""SELECT payload FROM overview_plan_history
        WHERE plan_id=? AND current=0 AND removed=0 AND changed=0
        AND NOT EXISTS (SELECT 1 FROM overview_plan_history WHERE plan_id=? AND current=0 AND changed=1)
        AND NOT EXISTS (SELECT 1 FROM overview_link_history WHERE plan_id=? AND current=0)""", (key, key, key)).fetchone()
    if not prior:
        return False
    old = json.loads(prior[0])
    if old.get('description') or old.get('distanceKm') or old.get('_withdrawn'):
        return False
    if (visible_plan(old) or {}).get('distanceKm') is not None:
        return False
    same = ('date', 'start', 'allDay', 'title', '_sequence')
    optional = ('durationRangeSeconds', 'durationSeconds', 'intervalDistanceKm', 'runnaUrl')
    return (all(old.get(k) == data.get(k) for k in same)
            and all(not old.get(k) or old[k] == data.get(k) for k in optional))


def _read_plans(db, days, today):
    rows = db.execute('''SELECT plan_id,revision,payload,day,last_seen,previous_km,changed
        FROM overview_plan_history WHERE current=1 AND removed=0 AND day BETWEEN ? AND ?
        ORDER BY day,plan_id''', (min(days), max(days)))
    reports, originals, inline = defaultdict(list), defaultdict(list), {}
    for key, revision, payload, day, stamp, previous, changed in rows:
        if day not in days:
            continue
        data = json.loads(payload)
        if is_report(data):
            reports[_identity(data)].append(data)
        plan = visible_plan(data)
        if plan is None or (day > today and plan.get('planSource') == 'completedInstructions'):
            continue
        if changed and previous is None and _filled_in_plan(db, key, data):
            changed = False
        plan.update(id=key, revision=revision, changed=bool(changed), previousKm=previous,
                    lastSeen=stamp, archived=day < today or stamp[:10] < today)
        days[day]['plans'].append(plan)
        originals[_identity(plan)].append(key)
        if isinstance(data.get('_sameUidReport'), dict) and data['_sameUidReport'].get('description'):
            inline[key] = data['_sameUidReport']
    for day in days.values():
        ordered = day['plans']
        ordered.sort(key=lambda p: (p['start'] or '', p['title'], p['id']))
        # During the autumn fold 02:50+02 precedes 02:10+01. Unknown
        # and all-day starts keep their existing slots, with no guessed offset.
        timed = []
        for i, plan in enumerate(ordered):
            if not plan['allDay'] and plan['start']:
                try:
                    start = datetime.fromisoformat(plan['start'])
                    if start.utcoffset() is not None:
                        timed.append((i, start.astimezone(timezone.utc), plan))
                except (ValueError, TypeError, OverflowError):
                    pass
        for (i, _, _), (_, _, plan) in zip(timed, sorted(timed, key=lambda x: x[1])):
            ordered[i] = plan
    result = {}
    for identity, keys in originals.items():
        if len(keys) != 1:
            continue
        key, separate = keys[0], reports[identity]
        if key in inline:
            result[key] = [inline[key], *separate]
        elif len(separate) == 1:
            result[key] = separate
    return result


def _report_links(day, reports):
    # Check ambiguity before excluding reserved activities or manual decisions.
    candidates, disagreements = {}, set()
    for p in day['plans']:
        key = p['id']
        if key not in reports:
            continue
        matches = [set(a['id'] for a in day['activities'] if a['isRun'] and report_matches(report, a))
                   for report in reports[key]]
        candidates[key] = sorted(set.union(*matches))
        if len(matches) > 2 or any(ids != matches[0] for ids in matches[1:]):
            disagreements.add(key)
    owners = defaultdict(set)
    for key, ids in candidates.items():
        for ident in ids:
            owners[ident].add(key)
    # Keep conflicts out of the distance heuristic as well.
    evidence = {key: ids[0] if key not in disagreements and len(ids) == 1 and len(owners[ids[0]]) == 1 else None
                for key, ids in candidates.items() if ids}
    return evidence, {key: ids for key, ids in candidates.items() if ids and evidence[key] is None}


def _automatic_matches(plans, runs):
    """Only unambiguous mutual best matches. Never assign by list position."""
    by_plan, by_run = {}, {}
    for plan in plans:
        km = plan['distanceKm']
        if plan['changed'] or not km:
            continue
        for run in runs:
            if not run['distanceMeters']:
                continue
            delta = abs(km * 1000 - run['distanceMeters'])
            if delta > max(1000, km * 250):
                continue
            by_plan.setdefault(plan['id'], []).append((delta, run['id']))
            by_run.setdefault(run['id'], []).append((delta, plan['id']))

    def best(options):
        choices = sorted(options)
        if len(choices) == 1 or choices[1][0] > choices[0][0]:
            return choices[0][1]
        return None

    matched = {}
    for key, choices in by_plan.items():
        ident = best(choices)
        if ident and best(by_run[ident]) == key:
            matched[key] = ident
    return matched


def _link_days(db, days, visible, today, reports):
    # Retain the identity of the last manual choice on a rescheduled plan, but
    # require a fresh decision before assigning it to the new revision.
    # Current links reserve activity IDs globally, even if a Garmin correction
    # moves the activity outside the original calendar week.
    history = db.execute('''SELECT plan_id,revision,activity_id,version,action,current
        FROM overview_link_history WHERE current=1 OR plan_id IN (
            SELECT plan_id FROM overview_plan_history WHERE current=1 AND removed=0 AND day BETWEEN ? AND ?
        ) ORDER BY rowid''', (min(days), max(days))).fetchall()
    decisions = {rev: (activity, version, action) for _, rev, activity, version, action, current in history if current}
    prior = {key: (activity, action) for key, _, activity, _, action, current in history if not current}
    reserved = {ident: rev for rev, (ident, _, action) in decisions.items() if action == 'confirm'}
    runs = {a['id']: a for day in days.values() for a in day['activities']
            if a['isRun'] and re.fullmatch('[0-9]{1,20}', a['id'])}
    for day in visible:
        key = day['date']
        free = [a for a in day['activities'] if a['id'] in runs and a['id'] not in reserved]
        nearby = [a for a in runs.values() if a['id'] not in reserved and a['date'][:10] != key
                  and abs((date.fromisoformat(a['date'][:10]) - date.fromisoformat(key)).days) == 1]
        auto, exact = {}, {}
        if day['activityCoverage'] == day['planCoverage'] == 'complete':
            eligible = [p for p in day['plans'] if p['revision'] not in decisions and not p['changed']]
            evidence, disputes = _report_links(day, reports)
            available = {a['id'] for a in free}
            exact = {p['id']: evidence[p['id']] for p in eligible if evidence.get(p['id']) in available}
            # A run involved in an unresolved exact-report conflict is not free
            # evidence for another plan's weaker distance heuristic. Explicit
            # decisions and the candidate list below remain unchanged.
            claimed = set(exact.values())
            for p in eligible:
                claimed.update(disputes.get(p['id'], ()))
            auto = _automatic_matches([p for p in eligible if p['id'] not in evidence],
                                      [a for a in free if a['id'] not in claimed])
            auto.update(exact)
        for plan in day['plans']:
            ident, version, action = decisions.get(plan['revision'], (None, 0, None))
            options = free + nearby if key <= today else []
            if action == 'confirm':
                selected = runs.get(ident)
                if selected and abs((date.fromisoformat(selected['date'][:10]) - date.fromisoformat(key)).days) <= 1:
                    options = [selected]
                    state = 'confirmed'
                else:
                    state = 'needsReview'
            elif action == 'revoke':
                ident, state = None, 'revoked'
            elif plan['id'] in auto:
                ident, state = auto[plan['id']], 'matched'
            elif free or (plan['changed'] and any(prior.get(plan['id']) == (a['id'], 'confirm') for a in options)):
                state = 'needsReview'
            else:
                state = 'none'
            plan['link'] = dict(state=state, activityId=ident, version=version,
                                candidates=[a['id'] for a in options],
                                associated=[a for a in options if a['date'][:10] != key])
            if plan['id'] in exact:
                plan['link']['basis'] = 'report'
    # Same-day automatic matches are already in the visible plans. Only a
    # current explicit decision can link a visible run to a neighbouring plan
    # outside this seven-day window. Do not send that plan or count its target.
    for boundary, adjacent in ((visible[0], min(days)), (visible[-1], max(days))):
        if adjacent > today:
            continue
        outside = {p['revision'] for p in days[adjacent]['plans']}
        for activity in boundary['activities']:
            if activity['isRun'] and activity['id'] in runs and reserved.get(activity['id']) in outside:
                activity['linkedToAdjacentPlan'] = True
    return runs


def _totals(days, runs):
    plans = [p for d in days for p in d['plans']]
    activities = [a for d in days for a in d['activities'] if not a['isSauna']]
    actual = [a for a in activities if a['isRun']]
    plan_complete = all(d['planCoverage'] == 'complete' for d in days)
    has_distance = all(p['distanceKm'] is not None for p in plans)
    observed = [d for d in days if d['activityCoverage'] != 'future']
    act_complete = all(d['activityCoverage'] == 'complete' for d in observed)
    km_complete = all(a['distanceMeters'] is not None for a in actual)
    durations = [a['elapsedSeconds'] if a['elapsedSeconds'] is not None else a['durationSeconds'] for a in activities]
    known_seconds = [s for s in durations if s is not None]
    duration_complete = len(known_seconds) == len(durations)
    known_meters = [a['distanceMeters'] for a in actual if a['distanceMeters'] is not None]
    visible_km = bool(known_meters) or (bool(observed) and act_complete and km_complete)
    visible_sec = bool(known_seconds) or (bool(observed) and act_complete and duration_complete)
    meters_left = completed = 0
    resolved = plan_complete and has_distance and act_complete and km_complete
    for p in plans:
        link = p['link']
        if link['state'] in ('needsReview', 'revoked') or not p['distanceKm']:
            resolved = False
            continue
        meters = 0
        if link['state'] in ('confirmed', 'matched'):
            meters = runs[link['activityId']]['distanceMeters']
            if meters is None:
                resolved = False
                continue
        target_m = round(1000 * p['distanceKm'], 6)
        meters_left += max(0, target_m - meters)
        completed += int(meters >= target_m)
    return dict(plannedKm=round(sum(p['distanceKm'] for p in plans), 6) if plan_complete and has_distance else None,
                actualKm=round(sum(known_meters) / 1000, 6) if visible_km else None,
                remainingKm=round(meters_left / 1000, 6) if resolved else None,
                completed=completed if resolved and plans else None,
                planned=len(plans) if plan_complete else None,
                seconds=round(sum(known_seconds)) if visible_sec else None,
                partial=not (resolved and duration_complete))


def read_week(db, start, today, now):
    if not 1900 <= start.year <= 2199:
        raise HTTPException(422, 'Neispravan početak tjedna.')
    first, last = start - DAY, start + 7 * DAY
    days = {str(start + i * DAY): dict(date=str(start + i * DAY), plans=[], activities=[])
            for i in range(-1, 8)}
    def coverage(query):
        return {day: (stamp, complete) for day, stamp, complete in db.execute(query, (str(first), str(last)))}
    plans = coverage('SELECT day,fetched_at,complete FROM overview_plan_coverage WHERE day BETWEEN ? AND ?')
    activities = coverage('SELECT activity_date,fetched_at,complete FROM analytics_activity_coverage WHERE activity_date BETWEEN ? AND ?')
    reports = _read_plans(db, days, str(today))
    _read_activities(db, days, activities, str(today))
    visible = list(days.values())[1:-1]
    for day in visible:
        stamp = day['date']
        day['planCoverage'] = _coverage(plans.get(stamp), day['plans'], stamp, str(today), now)
        day['activityCoverage'] = ('future' if stamp > str(today) else
                                   _coverage(activities.get(stamp), day['activities'], stamp, str(today), now))
    runs = _link_days(db, days, visible, str(today), reports)
    return dict(ok=True, start=str(start), end=visible[-1]['date'], today=str(today), days=visible,
                totals=_totals(visible, runs))


def _conflict():
    raise HTTPException(409, 'Veza ili plan su promijenjeni. Osvježi prikaz.')


def save_link(db, request, today, now):
    result = read_week(db, request.start, today, now)
    plan = next((p for d in result['days'] for p in d['plans']
                 if p['id'] == request.planId and p['revision'] == request.revision), None)
    if not plan or plan['date'] > str(today):
        _conflict()
    link = plan['link']
    version = request.expectedVersion + 1
    if version == link['version']:
        # A retry after a lost response must produce the existing result.
        repeated = db.execute('''SELECT 1 FROM overview_link_history WHERE revision=? AND version=?
            AND action=? AND activity_id=? AND current=1''',
            (request.revision, version, request.action, request.activityId)).fetchone()
        if repeated:
            return result
    if request.expectedVersion != link['version']:
        _conflict()
    if request.action == 'confirm':
        if request.activityId not in link['candidates'] or link['state'] == 'confirmed':
            _conflict()
    elif link['state'] not in ('confirmed', 'matched', 'needsReview') or link['activityId'] != request.activityId:
        _conflict()
    db.execute('UPDATE overview_link_history SET current=0 WHERE current=1 AND revision=?', (request.revision,))
    db.execute('''INSERT INTO overview_link_history
        (plan_id,revision,activity_id,version,action,decided_at,current) VALUES(?,?,?,?,?,?,1)''',
        (plan['id'], plan['revision'], request.activityId, version, request.action,
         now.astimezone(timezone.utc).isoformat()))
    return read_week(db, request.start, today, now)


def register_week(router, core):
    @router.get('/overview-week')
    def overview_week(start: date, response: Response):
        response.headers['Cache-Control'] = 'no-store'
        with core.archive_connection() as db:
            db.execute('BEGIN')
            return read_week(db, start, core.iso_today(), datetime.now(core.LOCAL_TZ))

    @router.post('/overview-links')
    def overview_link(body: WeekDecision, response: Response):
        response.headers['Cache-Control'] = 'no-store'
        with core.archive_connection() as db:
            db.execute('BEGIN IMMEDIATE')
            return save_link(db, body, core.iso_today(), datetime.now(core.LOCAL_TZ))
