"""Read-only, dated training decision support. Policy frozen in TRAINING_DECISION.md."""
import re
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo
from nutrition.service import NutritionService
from .recovery_context import CURRENT_TTL, DAY, recovery_history
from .health import instant
from .running import archived_history

METHOD = 'adaptive-training-support-v1'
INTENTS = ('undecided', 'easy', 'recovery', 'tempo', 'intervals', 'long', 'rest', 'other')
FEELINGS = ('unknown', 'well', 'usual', 'fatigued', 'pain', 'ill')
LOCAL = ZoneInfo('Europe/Zagreb')


def load_window(rows):
    def total(field):
        values = [r[field] for r in rows]
        return sum(values) if all(v is not None for v in values) else None

    return dict(start=rows[0]['date'], end=rows[-1]['date'], days=len(rows),
                covered=sum(r['activityCoverage'] for r in rows),
                loadDays=sum(r['load'] is not None for r in rows), load=total('load'),
                distance=total('runningMeters'), duration=total('durationSeconds'),
                recordedActivities=sum(r['activityCount'] for r in rows),
                restDays=sum(r['activityCoverage'] and not r['activityCount'] for r in rows),
                rated=sum(a['rpe'] is not None for r in rows for a in r['activities']),
                source='activities / analytics_activity_coverage / activity_rpe',
                latestFetch=max((r['fetchedAt'] for r in rows if r['fetchedAt']), default=None))


def classify(mode, feeling, intent, has_plan, eligible, pair, load_complete):
    if mode != 'current':
        return mode, ['date'], []
    if feeling in ('pain', 'ill'):
        return 'assessment', ['reported_'+feeling], ['assess_symptoms']
    if intent == 'rest':
        return 'rest', ['rest_intent'], ['keep_rest']
    if feeling == 'fatigued':
        return 'conservative', ['reported_fatigue'], ['lighter', 'shorter', 'rest']
    if pair and {'hrv', 'restingHeartRate'} <= set(eligible):
        demanding = intent in ('tempo', 'intervals', 'long')
        return ('conservative' if demanding else 'assessment'), ['joint_iqr'], ['check_feeling', 'lighter', 'rest']
    if len(eligible) != 3 or not load_complete:
        return 'insufficient', ['incomplete_evidence'], ['review_records']
    if feeling == 'unknown':
        return 'missing_subjective', ['missing_feeling'], ['check_feeling']
    if intent == 'undecided' and not has_plan:
        return 'missing_intent', ['missing_plan'], ['choose_intent']
    return 'context_available', ['documented_context'], ['user_choice']


def local_date(value):
    try:
        stamp = datetime.fromisoformat(value)
        return stamp.astimezone(LOCAL).date() if stamp.tzinfo else None
    except (TypeError, ValueError):
        return None


def longitudinal(db, anchor, day, treadmill):
    if not anchor:
        return None
    row = db.execute('SELECT activity_date FROM activities WHERE activity_id=? AND is_run=1', (anchor,)).fetchone()
    if not row or row[0] > str(day):
        return dict(id=anchor, status='outside_date', findings=[])
    history = archived_history(db, anchor, treadmill)
    if not history:
        return dict(id=anchor, status='unavailable', findings=[])
    perf = history.get('performanceChange') or {}
    dynamics = history.get('dynamicsChange') or {}
    findings = [dict(metric=g['metric'], status=g['status'], delta=g['delta'],
                     unit='s/km' if g['metric']=='paceSecondsPerKm' else 'bpm', method=perf['method'])
                for g in perf.get('groups', []) if g['status'].startswith('consistent_')]
    findings += [dict(metric=g['metric'], status=g['status'], delta=g['paired']['median'],
                      unit=g['deltaUnit'], method=dynamics['method'])
                 for g in dynamics.get('metrics', []) if g['status'] in ('mostly_higher', 'mostly_lower')]
    return dict(id=anchor, date=row[0], status='available', findings=findings, source=history['method'])


def plan_intent(title):
    rules = {'easy': r'\beasy run\b', 'long': r'\blong run\b', 'intervals': r'\b(intervals?|rolling 400s)\b',
             'recovery': r'\brecovery run\b', 'tempo': r'\btempo\b'}
    matches = [key for key, pattern in rules.items() if re.search(pattern,title or '',re.I)]
    return matches[0] if len(matches)==1 else 'undecided'


def decision(db, day, today, intent='undecided', feeling='unknown', anchor=None, treadmill=False, now=None, reported_at=None, workout_review=False, runna_only=False):
    if intent not in INTENTS or feeling not in FEELINGS:
        raise ValueError('Nepoznata namjera ili osjećaj.')
    now = now or datetime.now(timezone.utc)
    mode = 'current' if day == today else 'retrospective' if day < today else 'future'
    cols = ('title', 'distanceKm', 'durationMinSeconds', 'durationMaxSeconds', 'lastSeen')
    from .overview_runna import archived_target, legacy_reports
    excluded = legacy_reports(db, day, day)
    plans = [dict(zip(cols, r)) for r in db.execute(
        'SELECT title,distance_km,duration_min_seconds,duration_max_seconds,last_seen,start_time FROM runna_plan '
        'WHERE event_date=? ORDER BY start_time,event_key', (str(day),))
        if (str(day), r[0], r[5]) not in excluded]
    for training in plans:
        training['distanceKm'] = archived_target(training['title'], training['distanceKm'])
    if runna_only:
        intent = 'undecided'
    activities = []
    if workout_review:
        feeling = 'unknown'
        if len(plans) == 1 and intent == 'undecided':
            intent = plan_intent(plans[0]['title'])
        from .activity_review import read
        from .training import read_activities
        fields = ('id', 'name', 'date', 'type', 'isRun', 'isSauna', 'distanceMeters',
                  'elapsedSeconds', 'averageSpeedMps', 'durationSeconds', 'paceSecondsPerKm', 'averagePower',
                  'avgHeartRate', 'calories')
        for item in read_activities(db, day, day):
            activity = {field: item.get(field) for field in fields}
            activity['review'] = read(db, item['id'], day)
            activities.append(activity)
    metrics, windows, patterns, eligible, missing = {}, [], {}, [], []
    nutrition = journal = None
    if mode != 'future':
        history = recovery_history(db, day, 7, today, now)
        current = history['rows'][-1]
        metrics = current['metrics']
        patterns = history['patterns']
        loads = [r['previousTraining'] for r in history['rows']]
        windows = [load_window(loads[-n:]) for n in (1, 3, 7)]
        for key, evidence in metrics.items():
            ref = evidence['reference']
            reason = None
            if ref['current'] is None:
                reason = 'missing_current'
            elif ref['position'] is None:
                reason = 'missing_reference'
            elif mode == 'current' and (not evidence['aligned'] or evidence['attemptStatus'] != 'available'
                                        or ref['freshness'] != 'fresh'):
                reason = 'source_unconfirmed'
            if reason:
                missing.append(dict(source=key, reason=reason))
            else:
                eligible.append(key)
        if windows[0]['load'] is None:
            missing.append(dict(source='previous_training', reason='incomplete_archive'))
        prior = day-DAY
        food = NutritionService(None, lambda: today).trend_days(db, prior, prior, garmin={}, recorded_only=True)[0]
        nutrition = dict(date=str(prior), source='recorded-intake-v1', complete=food['complete'],
                         entries=food['entryCount'], metrics=food['metrics'], usedForDecision=False)
        row = db.execute('SELECT fatigue,updated_at FROM daily_journal WHERE entry_date=?', (str(day),)).fetchone()
        if row and row[0] is not None:
            journal = dict(date=str(day), fatigue=row[0], updatedAt=row[1], source='daily_journal')
    if mode != 'current':
        feeling = 'unknown'
    # Four hours since the user's explicit confirmation, independent of dashboard refresh.
    confirmation = 'not_reported'
    valid_stamp = (reported_at is not None and reported_at.tzinfo is not None
                   and reported_at <= now and reported_at.astimezone(LOCAL).date() == day)
    expiry = None
    if feeling != 'unknown':
        if valid_stamp:
            expiry = reported_at.astimezone(timezone.utc)+timedelta(hours=4)
            confirmation = 'confirmed' if now < expiry else 'expired'
        else:
            confirmation = 'invalid_time'
        if confirmation != 'confirmed':
            missing.append(dict(source='feeling', reason='reconfirm'))
    if feeling == 'unknown' and not workout_review:
        missing.append(dict(source='feeling', reason='not_reported'))
    seen_plan = any(local_date(p['lastSeen']) == today for p in plans)
    if not runna_only and intent == 'undecided' and not seen_plan:
        missing.append(dict(source='intent', reason='unconfirmed_plan'))
    effective = feeling if confirmation == 'confirmed' or feeling in ('pain','ill','fatigued') else 'unknown'
    status, reasons, alternatives = classify(mode, None if workout_review else effective, intent, seen_plan, eligible,
        patterns.get('lowHrvHighRhr', {}).get('consecutive', 0) > 0, bool(windows and windows[0]['load'] is not None))
    if runna_only and status == 'missing_intent':
        status, reasons, alternatives = 'insufficient', [], ['review_records']
    deadlines = []
    if day >= today:
        deadlines.append(datetime.combine(today+DAY, time.min, LOCAL))
    if mode == 'current':
        deadlines.extend(instant(m['fetchedAt'])+CURRENT_TTL for m in metrics.values()
                         if m['reference']['freshness']=='fresh')
        if confirmation == 'confirmed':
            deadlines.append(expiry)
    return dict(ok=True, method=METHOD, anchorId=anchor, treadmill=treadmill,
                nextReviewAt=min(deadlines).isoformat() if deadlines else None, date=str(day), calculatedAt=now.isoformat(), timezone='Europe/Zagreb', mode=mode,
                status=status, rules=reasons, alternatives=alternatives, missing=missing, metrics=metrics,
                eligibleMetrics=eligible if mode=='current' else [], patterns=patterns, loads=windows,
                activities=activities, plans=plans, planSource='runna_plan', intent=intent, feeling=feeling, journal=journal,
                subjective=dict(date=str(day), source='session_input', value=feeling,
                                confirmation=confirmation,
                                reportedAt=reported_at.isoformat() if feeling!='unknown' and valid_stamp else None,
                                onset=None), nutrition=nutrition, longitudinal=longitudinal(db, anchor, min(today,day), treadmill),
                contextOnly=['nutrition', 'longitudinal', 'journal', 'rpe', 'garmin_indicators'],
                limitations=['current_archive_revision', 'rhr_final_time_unknown', 'subjective_onset_unknown',
                             'no_workout_or_goal_mutation'])
