"""Calendar-aligned evidence for interactive comparisons, from one local snapshot."""

import json
from collections import defaultdict
from datetime import date

from nutrition.engine import total

from .health import finite
from .recovery_context import recovery_history
from .running import DISTANCE_FRACTION, REQUIRED, classify, compare_conditions, measured, valid_day
from .training import read_activities
from .training_nutrition import DAY, annotate_runs, compatible_plan


def _recorded(entries):
    # Sum the original stored decimals before converting at the API boundary.
    # An unrecorded meal cannot be treated as a measured zero.
    amounts = total(entries) if entries else {}
    return dict(entries=len(entries), carbs=finite(amounts.get('carbs')),
                kcal=finite(amounts.get('kcal')),
                estimated=any(e.get('photoEstimate') or e.get('sourceKind') == 'estimate'
                              for e in entries))


def _diaries(db, start, end):
    """Fetch D−1 and D−2 together. Plans only count once realised in the log."""
    bounds = (str(start-2*DAY), str(end-DAY))
    confirmed = {r[0] for r in db.execute(
        'SELECT entry_date FROM nutrition_diary_days WHERE entry_date BETWEEN ? AND ? AND complete=1',
        bounds)}
    grouped = defaultdict(lambda: defaultdict(list))
    for day, meal, raw in db.execute(
            '''SELECT entry_date, meal, snapshot_json FROM nutrition_food_log_entries
               WHERE entry_date BETWEEN ? AND ? AND voided=0''', bounds):
        grouped[day][meal].append(json.loads(raw))
    result = {}
    for day, meals in grouped.items():
        result[day] = dict(date=day, complete=day in confirmed,
                           meals={key: _recorded(items) for key, items in meals.items()},
                           **_recorded([item for items in meals.values() for item in items]))
    for day in confirmed - result.keys():
        result[day] = dict(date=day, complete=True, meals={}, **_recorded([]))
    return result


def _reason(anchor, run, structural, treadmill):
    # Pulse/pace gates are interactive and applied by the client. A run with
    # different known intent must never become eligible by relaxing other gates.
    if structural == 'subtype':
        return structural
    if anchor['type'] == 'treadmill_running' and not treadmill:
        return 'treadmillOff'
    if structural and structural != 'distance':
        return structural
    if not compatible_plan(anchor, run):
        return 'purpose'
    if anchor['type'] == 'treadmill_running':
        status = compare_conditions(anchor, run)['status']
        if status != 'confirmed':
            return 'treadmillDifferent' if status == 'different' else 'treadmillUnknown'
    # The client may need to re-evaluate distance from the saved, older
    # baseline. A distance flag must not hide an unverified treadmill.
    if structural:
        return structural
    if 'undecided' in (anchor['plan']['intent'], run['plan']['intent']):
        return 'unknownPurpose'
    return None


def _next_plan(db, day, anchor, today):
    """A tentative calendar match. Never equate a planned event with a completed run."""
    from .run_structure import distance_hint, _intent

    intent = anchor['plan']['intent']
    distance = measured(anchor, 'distanceMeters')
    if intent == 'undecided' or distance is None:
        return None
    for when, title, raw_km in db.execute(
            '''SELECT event_date, title, distance_km FROM runna_plan
               WHERE event_date>? AND event_date<=?
                 AND NOT EXISTS (SELECT 1 FROM activities
                                 WHERE activity_date=event_date AND is_run=1)
               GROUP BY event_date HAVING count(*)=1 ORDER BY event_date''',
            (str(max(day,today-DAY)), str(day+90*DAY))):
        km, _ = distance_hint(title, raw_km)
        if (km is not None and km > 0 and valid_day(when)
                and abs(km*1000-distance) <= distance*DISTANCE_FRACTION + 1e-8
                and _intent(title) == intent):
            return dict(date=when, distanceKm=km, intent=intent)
    return None


def run_evidence(db, day, activity_id, days, today, treadmill=False, *, followups=False):
    """Keep the anchor separate. Follow-ups look forward from the original run."""
    start, end = (day, day+days*DAY) if followups else (day-days*DAY, day)
    records = [r for r in read_activities(db, start, end) if r['isRun'] and not r['isSauna']]
    anchor = next((r for r in records if r['date'] == str(day) and str(r['id']) == activity_id), None)
    if anchor is None:
        return None
    annotate_runs(db, records, start, end)
    diaries = _diaries(db, start, end)
    recovery = {r['date']: r for r in recovery_history(db, end, days+1, today)['rows']}

    def diary(key):
        return diaries[key] if key in diaries else dict(date=key, complete=False, meals={}, **_recorded([]))

    def row(run, reason):
        when = date.fromisoformat(run['date'])
        context = recovery[run['date']]
        metrics = context['metrics']
        return dict(id=str(run['id']), date=run['date'], name=run['name'] or '', type=run['type'] or '',
                    durationSeconds=measured(run, 'durationSeconds'),
                    intent=run['plan']['intent'], planStatus=run['plan']['status'],
                    blocks=run['plan'].get('blocks', []),
                    blockSource='runna' if run['plan'].get('blocks') else None,
                    rpe=run['review']['rpe'], feel=run['review']['feel'],
                    **{key: measured(run, key) for key in REQUIRED},
                    **{key: value['reference']['current'] for key, value in metrics.items()},
                    retained=[key for key, value in metrics.items() if value['retained']],
                    load=context['previousTraining']['load'], reason=reason,
                    food=[diary(str(when-DAY)), diary(str(when-2*DAY))])

    # classify handles the same calendar bounds, measurements and route
    # tolerances as the main reference groups. Never include a same-day run.
    # Keep follow-ups chronological so a later result cannot displace the first
    # eligible run. Always scale distance tolerance to the saved anchor.
    ordered = records if followups else reversed(records)
    others = [r for r in ordered if r['date'] != str(day)]
    candidates = []
    for run, pace_reason, pulse_reason in classify(anchor, others, window=days, treadmill=treadmill, future=followups):
        structural = pace_reason if pace_reason == pulse_reason else None
        candidates.append(row(run, _reason(anchor, run, structural, treadmill)))
    disabled = anchor['type'] == 'treadmill_running' and not treadmill
    return dict(ok=True, day=str(day), days=days, start=str(day+DAY if followups else start),
                end=str(end if followups else day-DAY),
                nextPlan=None if followups else _next_plan(db, day, anchor, today),
                anchor=row(anchor, 'treadmillOff' if disabled else None), candidates=candidates)
