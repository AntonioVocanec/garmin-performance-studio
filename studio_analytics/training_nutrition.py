"""Describe a recorded run and the intake preceding its actual reference runs."""
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo
from .health import finite
from statistics import median

from nutrition.service import NutritionService

from .recovery_context import recovery_history
from .running import explain
from .training import dated_manual_ratings, read_activities

DAY = timedelta(days=1)
WINDOW = 7
USUAL_DAYS = 28
THRESHOLDS = {'paceSecondsPerKm': 5, 'avgHeartRate': 3}
NUTRIENTS = ('kcal', 'carbs')


WINDOWS = (7, 28, 56, 84)


def annotate_runs(db, records, start, end):
    """Use only the dated plan and cached reviews. Never request a watch sync."""
    from collections import Counter, defaultdict
    from .run_structure import attribution
    from .run_purpose import choices

    bounds = (str(start), str(end))
    counts = Counter(r['date'] for r in records)
    plans = defaultdict(list)
    for day, title, km in db.execute(
            'SELECT event_date,title,distance_km FROM runna_plan WHERE event_date BETWEEN ? AND ?', bounds):
        plans[day].append((title, km))
    reviews = {str(key): (watch, feel, manual, manual_feel) for key, watch, feel, manual, manual_feel
               in db.execute("""SELECT a.activity_id,v.watch_rpe,v.watch_feel,
                    coalesce(v.manual_rpe,r.rpe),v.manual_feel FROM activities a
                    LEFT JOIN activity_reviews v USING(activity_id) LEFT JOIN activity_rpe r USING(activity_id)
                    WHERE a.activity_date BETWEEN ? AND ?""", bounds)}
    overrides, unavailable = choices(db)
    for run in records:
        day = run['date']
        override = overrides.get(day+'/'+str(run['id']))
        run['plan'] = attribution(run, plans[day], counts[day], override)
        if unavailable:
            run['plan']['settingsUnavailable'] = True
        watch, feel, manual, manual_feel = reviews.get(str(run['id']), (None,)*4)
        run['review'] = dict(rpe=manual if manual is not None else watch,
                             rpeSource='manual' if manual is not None else 'Garmin' if watch is not None else None,
                             feel=manual_feel if manual_feel is not None else feel,
                             feelSource='manual' if manual_feel is not None else 'Garmin' if feel is not None else None)

    if not unavailable:
        from .run_insights import annotate_names
        annotate_names(records)


def compatible_plan(anchor, other):
    a, b = (r.get('plan', {}).get('intent', 'undecided') for r in (anchor, other))
    return 'undecided' in (a, b) or a == b


def _diary_dates_for_runs(db, first, end):
    """Return only previous run dates with a complete recorded D−1 carbohydrate total."""
    # This tie-breaker needs coverage, never the amount, direction or target.
    # Query dates in bulk so trend_days can still process only the chosen window.
    return {row[0] for row in db.execute("""
        SELECT date(e.entry_date,'+1 day')
          FROM nutrition_food_log_entries e
          JOIN nutrition_diary_days d ON d.entry_date=e.entry_date AND d.complete=1
         WHERE e.voided=0 AND e.entry_date BETWEEN ? AND ?
         GROUP BY e.entry_date
        HAVING count(json_extract(e.snapshot_json,'$.carbs'))=count(*)
           AND max(coalesce(json_extract(e.snapshot_json,'$.photoEstimate'),0))=0
           AND max(coalesce(json_extract(e.snapshot_json,'$.sourceKind'),'')='estimate')=0
        """, (str(first-DAY), str(end-2*DAY)))}


def select_window(anchor, records, requested, treadmill, diary_dates=frozenset(), confirmed=False):
    # A recorded zero ascent must not bypass the treadmill opt-in.
    if anchor['type'] == 'treadmill_running' and not treadmill:
        records = []
    options = WINDOWS if requested == 'auto' else (int(requested),)
    best = None
    for length in options:
        first = str(date.fromisoformat(anchor['date'])-length*DAY)
        candidates = [r for r in records if r['date'] >= first]
        matched = [r for r in candidates if compatible_plan(anchor, r) and
                   (not confirmed or all(x.get('plan',{}).get('intent','undecided')!='undecided' and x.get('plan',{}).get('status')!='inferred' for x in (anchor,r)))]
        report = explain(anchor, matched, window=length, treadmill=treadmill)
        dates = [{r['date'] for r in g['accepted']} for g in report['groups']]
        # Compare performance coverage first, then D−1 diary coverage on the
        # same dates. Ascending windows retain the shortest equal score.
        score = (sum(min(len(group), 3) for group in dates),
                 sum(min(len(group & diary_dates), 3) for group in dates))
        if best is None or score > best[0]:
            report['windowReason'] = ('manual' if requested != 'auto' else
                                      'diaryCoverage' if best and score[0] == best[0][0] else
                                      'performance')
            best = (score, length, report, len(candidates)-len(matched))
        if score == (6, 2 * min(3, len(diary_dates))):
            break
    return best[1:]


def verdict(groups):
    known = [g for g in groups if g['delta'] is not None]
    strong = [g for g in known if g['notable']]
    if not known:
        return 'unavailable'
    if not strong:
        return 'similar' if all(abs(g['delta']) < g['threshold'] for g in known) else 'inconclusive'
    if len(strong) == 1:
        return 'pace' if strong[0]['metric'] == 'paceSecondsPerKm' else 'pulse'
    if strong[0]['direction'] != strong[1]['direction']:
        return 'mixed'
    return 'both_lower' if strong[0]['direction'] == 'lower' else 'both_higher'


def nutrient(food, key):
    if key == 'recordedCarbs':
        return food['metrics']['carbs']['recorded']
    return food['metrics'][key]


def usable_diary(food, key):
    if not food['complete'] or not food['entryCount']:
        return False
    metric = nutrient(food, key)
    return metric['value'] is not None and (key != 'recordedCarbs' or metric['covered'] == food['entryCount'])


def describe_group(group):
    values = [row[group['metric']] for row in group['accepted']]
    days = len({row['date'] for row in group['accepted']})
    center = median(values) if values else None
    mad = median(abs(value - center) for value in values) if values else None
    delta = group['delta']
    threshold = THRESHOLDS[group['metric']]
    notable = delta is not None and days >= 3 and abs(delta) >= threshold and abs(delta) > mad
    return dict(metric=group['metric'], count=group['count'], distinctDates=days,
                current=group['current'], reference=group['reference'], delta=delta,
                aggregation=group['aggregation'], unit=group['unit'], status=group['status'],
                threshold=threshold, mad=mad, notable=notable,
                direction=None if delta is None else 'lower' if delta < 0 else 'higher' if delta > 0 else 'equal',
                reasons=group['reasons'])


def prior_day(day):
    return str(date.fromisoformat(day) - DAY)


def food_context(food, *, include_goal_status=False):
    result = {key:food[key] for key in ('date','complete','entryCount','metrics','targets','realized')}
    if include_goal_status:
        result['calorieGoalProvisional'] = bool(food['calorieGoalProvisional'])
    return result


def nutrition_contrast(reference_days, current_food, foods, enhanced=False):
    comparison = {}
    for key in (NUTRIENTS + ('recordedCarbs',) if enhanced else NUTRIENTS):
        observed = [nutrient(foods[day],key) for day in reference_days if usable_diary(foods[day],key)]
        reference = median(float(metric['value']) for metric in observed) if observed else None
        current = nutrient(current_food,key)
        reason = None
        if not current_food['entryCount']:
            reason = 'empty_current_diary'
        elif not current_food['complete']:
            reason = 'unconfirmed_current_diary'
        elif not usable_diary(current_food,key):
            reason = 'incomplete_current_nutrient'
        elif reference is None:
            reason = 'no_usable_reference_diaries'
        comparison[key] = dict(current=current, reference=reference, availableDays=len(observed),
            referenceDays=len(reference_days), estimatedDays=sum(bool(m['estimated']) for m in observed),
            delta=float(current['value'])-reference if reason is None else None, reason=reason)
    if enhanced:
        eu, logged = comparison['carbs'], comparison['recordedCarbs']
        eu['basis'] = 'eu'
        logged.update(basis='recorded',current=current_food['metrics']['carbs'])
    return comparison


def run_context(row, rpe=None):
    return {key:row.get(key) for key in ('id','date','startedAt','name','type','isRun','distanceMeters',
        'durationSeconds','paceSecondsPerKm','avgHeartRate','elevationGain','trainingLoad')} | {'rpe':rpe}


def recovery_context(row):
    return dict(metrics=row['metrics'], previousTraining={key:row['previousTraining'][key]
        for key in ('date','load','activityCoverage','activityCount')})


def context_contrast(current, references):
    references_by_date = {item['run']['date']: item['context'] for item in references}
    result = {}
    for key in ('load', 'sleepSeconds'):
        def value(context):
            if key == 'load':
                return context['previousTraining']['load']
            sleep = context['metrics']['sleepSeconds']
            return None if sleep.get('retained') else sleep['reference']['current']

        available = [v for context in references_by_date.values() if (v := value(context)) is not None]
        reference = median(available) if available else None
        actual = value(current)
        result[key] = dict(reference=reference, knownDates=len(available),
            totalDates=len(references_by_date),
            delta=actual-reference if actual is not None and reference is not None else None)
    return result


def activity_start(row):
    local = ZoneInfo('Europe/Zagreb')
    raw = row.get('startedAt')
    if not isinstance(raw, str) or len(raw) < 16 or raw[:10] != row['date']:
        return None
    try:
        value = datetime.fromisoformat(raw)
        if value.tzinfo is None:
            value = value.replace(tzinfo=local)
            if value.utcoffset() != value.replace(fold=1).utcoffset():
                return None
        return value.astimezone(UTC)
    except (ValueError, OverflowError):
        return None


def preceding_load(anchor, activities, coverage, *, windows=(24, 48, 72)):
    """Count activity starts in elapsed hours, never a partial archive as rest."""
    local = ZoneInfo('Europe/Zagreb')

    end = activity_start(anchor)
    if end is None:
        return []
    entries = [(row, activity_start(row)) for row in activities
               if not row['isSauna'] and str(row['id']) != str(anchor['id'])]
    result = []
    for hours in windows:
        begin = end - timedelta(hours=hours)
        first = begin.astimezone(local).date()
        last = end.astimezone(local).date()
        complete = all(coverage.get(str(first + n*DAY)) for n in range((last-first).days+1))
        loads = []
        for row, at in entries:
            if at is None:
                if str(first) <= row['date'] <= str(last):
                    complete = False
            elif begin <= at < end:
                load = finite(row.get('trainingLoad'))
                if load is None or load < 0:
                    complete = False
                loads.append(load)
        result.append(dict(hours=hours, load=sum(loads) if complete else None,
                           count=len(loads) if complete else None))
    return result


def _treadmill_session(run, records, store, workout, core=None):
    """Descriptive match from local records only, independent of the statistical groups."""
    from .run_archive import LocalRuns
    from .run_context_window import screen
    from .run_duel import sensor
    from .run_performance import _RunSnapshot
    from .run_similarity import similar_session

    snapshot = _RunSnapshot(store if store is not None else LocalRuns(None))
    if sensor(run, snapshot.read(run))['status'] == 'check':
        return None
    trusted, _ = screen(run, records, snapshot)
    return similar_session(run, trusted, snapshot, report=workout, core=core)


def pulse_by_exposure(anchor, references, current, previous, *, include_rpe=False):
    from collections import defaultdict
    from .running import measured
    groups = {k:dict(days=0, medianHeartRate=None, delta=None) for k in ('less','equal','more')}
    if include_rpe:
        for group in groups.values():
            group.update(rpeDays=0, medianRpe=None, rpeDelta=None)
    def effort(run):
        value = finite((run.get('review') or {}).get('rpe'))
        return value if value is not None and 0 <= value <= 10 else None
    if current is None:
        return groups
    days = defaultdict(dict)
    for run in references:
        day = run['date']
        pulse = measured(run, 'avgHeartRate')
        if day >= anchor['date'] or pulse is None:
            continue
        count = previous(run)
        if count is None:
            continue
        kind = 'less' if count < current else 'more' if count > current else 'equal'
        key = str(run['id']) if run.get('id') is not None else run.get('startedAt')
        days[day][key] = kind, pulse, effort(run) if include_rpe else None
    # Give each date one vote. A date spanning two groups cannot be assigned.
    values, efforts = defaultdict(list), defaultdict(list)
    for entries in days.values():
        kinds = {entry[0] for entry in entries.values()}
        if len(kinds) == 1:
            kind = kinds.pop()
            values[kind].append(median(entry[1] for entry in entries.values()))
            ratings = [entry[2] for entry in entries.values() if entry[2] is not None]
            if ratings:
                efforts[kind].append(median(ratings))
    actual = measured(anchor, 'avgHeartRate')
    for kind, pulses in values.items():
        middle = median(pulses) if len(pulses) >= 3 else None
        groups[kind].update(days=len(pulses), medianHeartRate=middle,
                            delta=actual-middle if actual is not None and middle is not None else None)
        if include_rpe:
            samples = efforts[kind]
            typical = median(samples) if len(samples) >= 3 else None
            rating = effort(anchor)
            groups[kind].update(rpeDays=len(samples), medianRpe=typical,
                rpeDelta=rating-typical if rating is not None and typical is not None else None)
    return groups


def training_nutrition_day(db, end, today, treadmill=False, window=None, confirmed=False, *, store=None, core=None):
    enhanced = window is not None
    limit = WINDOWS[-1] if window == 'auto' else int(window or WINDOW)
    first = end-limit*DAY
    # Seven full 24 h periods before the earliest peer can cross a DST change.
    padding = 8*DAY if enhanced else 0*DAY
    activities = read_activities(db, first-padding,end)
    records = [row for row in activities if row['isRun'] and not row['isSauna'] and row['date'] >= str(first)]
    if enhanced:
        annotate_runs(db, records, first, end)
    by_id = {str(row['id']):row for row in records}
    # The Analysis picker initially opens the newest recorded run, as in the archive.
    from .training_log import _log_order
    anchors = sorted((r for r in records if r['date']==str(end)), key=_log_order, reverse=True)
    diary_dates = _diary_dates_for_runs(db, first, end) if window == 'auto' and anchors else set()
    results = [select_window(anchor,records,window or WINDOW,treadmill,diary_dates,confirmed) for anchor in anchors]
    # Only read nutrition and recovery for the windows actually used.
    span = max((item[0] for item in results), default=WINDOW if window == 'auto' else limit)
    first = end-span*DAY
    food_start, food_end = first-DAY, end-DAY
    usual_days = []
    if enhanced and anchors:
        # Compare D-1 with the preceding 28 dates. D is separate daily context only.
        usual_start = end-(USUAL_DAYS+1)*DAY
        usual_days = [str(usual_start+i*DAY) for i in range(USUAL_DAYS)]
        food_start, food_end = min(food_start, usual_start), end
        if core is not None:
            food_start = min(food_start, first-7*DAY)
    foods = {f['date']:f for f in NutritionService(None,lambda:today).trend_days(
        db,food_start,food_end,garmin={},recorded_only=True,contribution_day=str(end-DAY))}
    recovery = {row['date']:row for row in recovery_history(db,end,span+1,today)['rows']}
    ratings = {} if enhanced else {key:value for key,value,_ in dated_manual_ratings(db,first,end)}
    coverage = dict(db.execute('SELECT activity_date,complete FROM analytics_activity_coverage WHERE activity_date BETWEEN ? AND ?',
                                (str(first-padding),str(end))))
    food = foods[str(end-DAY)]
    current_context = recovery_context(recovery[str(end)])
    pending = dict(db.execute("""SELECT status, sum(portions)/1000.0 FROM nutrition_meal_plan_entries
        WHERE entry_date=? AND status IN ('planned','prepared') GROUP BY status""",(food['date'],)))

    def activity(row):
        key = str(row['id'])
        if not enhanced:
            return run_context(row,ratings.get(key))
        saved = by_id[key]
        return run_context(saved,saved['review']['rpe']) | dict(plan=saved['plan'],review=saved['review'])

    def covered(length):
        return dict(completeDays=sum(bool(coverage.get(str(end-i*DAY))) for i in range(1,length+1)),
                    expectedDays=length,selectedDayComplete=bool(coverage.get(str(end))))

    workouts = []
    if enhanced and anchors:
        from .run_fuel_context import fuel_context, fuel_week
        from .run_sauna import sauna_context
        week = fuel_week(end, foods, core, db=db, lookback=span if core is not None else 0)
        indices = week.pop('indices')
    for anchor,(length,report,excluded) in zip(anchors,results):
        groups = []
        for canonical in report['groups']:
            group = describe_group(canonical)
            members = canonical['accepted']
            # An earlier run today is a valid performance reference, but shares
            # yesterday's diary, sleep and load. Don't compare them to themselves.
            independent = [r for r in members if not enhanced or r['date'] != anchor['date']]
            dates = sorted({prior_day(member['date']) for member in independent})
            group['nutrition'] = nutrition_contrast(dates,food,foods,enhanced)
            group['references'] = [
                dict(run=activity(member),food=food_context(foods[prior_day(member['date'])]),
                     context=recovery_context(recovery[member['date']]),conditions=member.get('conditions'))
                for member in members]
            ref = [r for r in group['references'] if not enhanced or r['run']['date'] != anchor['date']]
            group['contextComparison'] = context_contrast(current_context,ref)
            if enhanced:
                eu, logged = (group['nutrition'][n] for n in ('carbs', 'recordedCarbs'))
                group['carbBasis'] = ('carbs' if eu['delta'] is not None and
                                      eu['availableDays'] >= logged['availableDays'] else 'recordedCarbs')
                group['inferredCount'] = sum(r['run']['plan']['status']=='inferred' for r in group['references'])
                group['samePurpose'] = sum(anchor['plan']['intent'] != 'undecided' and
                    anchor['plan']['status'] != 'inferred' and r['run']['plan']['status'] != 'inferred' and
                    r['run']['plan']['intent'] == anchor['plan']['intent'] for r in group['references'])
            groups.append(group)
        # Counts describe the chosen calendar window, not the longer independent inquiry.
        prior = [r for r in records if str(end-length*DAY) <= r['date'] < str(end)]
        longer = sum(r['type'] == anchor['type'] and anchor['plan']['intent'] != 'undecided'
                     and r['plan']['intent'] == anchor['plan']['intent']
                     and bool(anchor.get('distanceMeters'))
                     and (r.get('distanceMeters') or 0) > anchor['distanceMeters']
                     for r in prior) if enhanced else 0
        directions = {group['direction'] for group in groups if group['direction'] in ('lower','higher')}
        outcome = verdict(groups)
        workouts.append(dict(run=activity(anchor),groups=groups,
            mixed=outcome=='mixed' if enhanced else len(directions)==2,method=report['method'],
            treadmillContext=report.get('treadmillContext'),
            **(dict(precedingLoad=preceding_load(anchor, activities, coverage),
                    verdict=outcome,windowDays=length,windowReason=report['windowReason'],
                    start=report['start'],coverage=covered(length),
                    planExcluded=excluded,priorRuns=len(prior),longerRuns=longer) if enhanced else {})))
        if enhanced:
            matches = next((g['accepted'] for g in report['groups'] if g['metric']=='avgHeartRate'), [])
            peers = [by_id[str(r['id'])] for r in matches]
            workouts[-1].update(sauna=sauna_context(anchor, activities, coverage, peers),
                                fuel=fuel_context(week, anchor, foods, peers, indices))
        if enhanced and treadmill and anchor['type'] == 'treadmill_running':
            peer = _treadmill_session(anchor, records, store, workouts[-1], core=core)
            if peer:
                workouts[-1]['similarSession'] = peer
    result = dict(ok=True,method='training-nutrition-day-v2' if enhanced else 'training-nutrition-day-v1',
        intakeMethod='recorded-intake-v1',date=str(end),start=str(first),windowDays=span,
        food=food_context(food, include_goal_status=enhanced) | {'pending':pending,'contributions':food['contributions']},
        workouts=workouts,context=current_context,coverage=covered(span))
    if usual_days:
        result['usual'] = dict(start=usual_days[0], end=usual_days[-1],
            nutrition=nutrition_contrast(usual_days, food, foods, enhanced=True))
        result['runDayFood'] = food_context(foods[str(end)], include_goal_status=True)
    if enhanced and not anchors:
        # The activity scan covers the full requested limit even on a rest day.
        result['latestRunDate'] = max((r['date'] for r in records if r['date'] < str(end)), default=None)
    return result


def observed_nutrition_patterns(records, days, subtype, treadmill=False, enhanced=False):
    """Pair distinct dates by chronology and comparability before inspecting directions."""
    from .running import classify, compare_conditions

    runs = [r for r in records if r['type'] == subtype and r['date'] in days]
    if enhanced and subtype == 'treadmill_running' and not treadmill:
        return []
    runs.sort(key=lambda r: (r['date'], str(r['id'])))
    if not runs and not enhanced:
        return []
    belt = treadmill and subtype == 'treadmill_running'

    def context_known(run):
        row = days[run['date']]
        sleep = row['health']['sleepSeconds']
        return (row['previousTraining']['load'] is not None
                and sleep['reference']['current'] is not None
                and not (enhanced and sleep.get('retained')))

    def comparable_context(new, old):
        if not context_known(new) or not context_known(old):
            return False
        if belt and compare_conditions(new,old)['status'] != 'confirmed':
            return False
        current, previous = days[new['date']], days[old['date']]
        a,b = (r['previousTraining']['load'] for r in (current,previous))
        first,last = (r['health']['sleepSeconds']['reference']['current'] for r in (current,previous))
        return (a is not None and b is not None and abs(a-b) <= .2*((a+b)/2)
                and first is not None and last is not None and abs(first-last) <= 3600)

    def distinct_intakes(new, old, key):
        if not enhanced or key == 'kcal':
            return True
        # Match the run evidence display rule, not a physiological threshold.
        a, b = (float(nutrient(days[r['date']]['food'], key)['value']) for r in (new, old))
        return abs(a-b) + 1e-8 >= max(5, .1 * (a+b)/2)

    result = []
    for index,(metric, threshold) in enumerate(THRESHOLDS.items()):
        for key in (NUTRIENTS + ('recordedCarbs',) if enhanced else NUTRIENTS):
            def observed(run):
                food = days[run['date']]['food']
                return usable_diary(food,key) and not nutrient(food,key)['estimated']

            usable = [r for r in runs if observed(r)]
            nutrition_days = {r['date'] for r in usable}
            eligible_days = {r['date'] for r in usable if context_known(r)}
            pairs = []
            used = set()
            for current in usable:
                day = current['date']
                if day in used:
                    continue
                candidates = [r for r in reversed(usable) if r['date'] < day and r['date'] not in used]
                prior = next((r for r,*reasons in classify(current,candidates,window=WINDOW,treadmill=belt)
                              if reasons[index] is None and compatible_plan(current,r)
                              and comparable_context(current,r) and distinct_intakes(current,r,key)),None)
                if prior is not None:
                    used.update((day,prior['date']))
                    pairs.append((current,prior))
            counts = {name:0 for name in ('lowerAfterHigher','higherAfterHigher','neutral')}
            evidence = []
            for current,prior in pairs:
                a,b = (float(nutrient(days[r['date']]['food'], key)['value']) for r in (current,prior))
                change = current[metric]-prior[metric]
                direction = 'neutral'
                if a != b and abs(change)>=threshold:
                    direction = 'lowerAfterHigher' if (a>b)!=(change>0) else 'higherAfterHigher'
                counts[direction]+=1
                if enhanced:
                    evidence.append(dict(day=current['date'],prior=prior['date'],intake=a,priorIntake=b,
                                         delta=change,direction=direction))
            span = (date.fromisoformat(max(used))-date.fromisoformat(min(used))).days if used else 0
            direction = next((n for n in ('lowerAfterHigher','higherAfterHigher')
                              if len(pairs)>=5 and span>=14 and counts[n]*5>=len(pairs)*4),None)
            result.append(dict(metric=metric,nutrient=key,pairs=len(pairs),spanDays=span,
                               direction=direction,counts=counts,
                               **(dict(runDays=len({r['date'] for r in runs}),nutritionDays=len(nutrition_days),
                                       contextDays=len(eligible_days),evidence=evidence) if enhanced else {})))
    return result
