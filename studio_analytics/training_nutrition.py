"""Describe a recorded run and the intake preceding its actual reference runs."""
from datetime import date, timedelta
from statistics import median

from nutrition.service import NutritionService

from .recovery_context import recovery_history
from .running import explain
from .training import read_activities

DAY = timedelta(days=1)
WINDOW = 7
THRESHOLDS = {'paceSecondsPerKm': 5, 'avgHeartRate': 3}
NUTRIENTS = ('kcal', 'carbs')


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


def food_context(food):
    return {key:food[key] for key in ('date','complete','entryCount','metrics','targets','realized')}


def nutrition_contrast(reference_days, current_food, foods):
    comparison = {}
    for key in NUTRIENTS:
        def eligible(food):
            return food['complete'] and food['entryCount'] > 0 and food['metrics'][key]['value'] is not None

        observed = [foods[day]['metrics'][key] for day in reference_days if eligible(foods[day])]
        reference = median(float(metric['value']) for metric in observed) if observed else None
        current = current_food['metrics'][key]
        reason = None
        if not current_food['entryCount']:
            reason = 'empty_current_diary'
        elif not current_food['complete']:
            reason = 'unconfirmed_current_diary'
        elif current['value'] is None:
            reason = 'incomplete_current_nutrient'
        elif reference is None:
            reason = 'no_usable_reference_diaries'
        comparison[key] = dict(current=current, reference=reference, availableDays=len(observed),
            referenceDays=len(reference_days), estimatedDays=sum(bool(m['estimated']) for m in observed),
            delta=float(current['value'])-reference if reason is None else None, reason=reason)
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
            return context['metrics']['sleepSeconds']['reference']['current']

        available = [v for context in references_by_date.values() if (v := value(context)) is not None]
        reference = median(available) if available else None
        actual = value(current)
        result[key] = dict(reference=reference, knownDates=len(available),
            totalDates=len(references_by_date),
            delta=actual-reference if actual is not None and reference is not None else None)
    return result


def training_nutrition_day(db, end, today, treadmill=False):
    first = end-WINDOW*DAY
    records = [row for row in read_activities(db, first,end) if row['isRun'] and not row['isSauna']]
    foods = {f['date']:f for f in NutritionService(None,lambda:today).trend_days(
        db,first-DAY,end-DAY,garmin={},recorded_only=True,contribution_day=str(end-DAY))}
    recovery = {row['date']:row for row in recovery_history(db,end,WINDOW+1,today)['rows']}
    ratings = dict(db.execute('SELECT activity_id,rpe FROM activity_rpe WHERE activity_date BETWEEN ? AND ?',
                              (str(first),str(end))))
    coverage = dict(db.execute('SELECT activity_date,complete FROM analytics_activity_coverage WHERE activity_date BETWEEN ? AND ?',
                                (str(first),str(end))))
    food = foods[str(end-DAY)]
    current_context = recovery_context(recovery[str(end)])
    pending = dict(db.execute('''SELECT status, sum(portions)/1000.0 FROM nutrition_meal_plan_entries
        WHERE entry_date=? AND status IN ('planned','prepared') GROUP BY status''',(food['date'],)))
    workouts = []
    anchors = sorted((r for r in records if r['date']==str(end)),
                     key=lambda r:(r.get('startedAt') or '',str(r['id'])),reverse=True)
    for anchor in anchors:
        report = explain(anchor,records,window=WINDOW,treadmill=treadmill)
        groups = []
        for canonical in report['groups']:
            group = describe_group(canonical)
            members = canonical['accepted']
            dates = sorted({prior_day(member['date']) for member in members})
            group['nutrition'] = nutrition_contrast(dates,food,foods)
            group['references'] = [
                dict(run=run_context(member,ratings.get(str(member['id']))),
                     food=food_context(foods[prior_day(member['date'])]),
                     context=recovery_context(recovery[member['date']]),
                     conditions=member.get('conditions'))
                for member in members]
            group['contextComparison'] = context_contrast(current_context,group['references'])
            groups.append(group)
        directions = {group['direction'] for group in groups if group['direction'] in ('lower','higher')}
        workouts.append(dict(run=run_context(anchor,ratings.get(str(anchor['id']))),
            groups=groups,mixed=len(directions)==2,method=report['method'],
            treadmillContext=report.get('treadmillContext')))
    return dict(ok=True,method='training-nutrition-day-v1',intakeMethod='recorded-intake-v1',
        date=str(end),start=str(first),windowDays=WINDOW,food=food_context(food) | {'pending':pending,'contributions':food['contributions']},workouts=workouts,
        context=current_context,
        coverage=dict(completeDays=sum(bool(coverage.get(str(first+i*DAY))) for i in range(WINDOW)),
                      expectedDays=WINDOW,selectedDayComplete=bool(coverage.get(str(end)))))


def observed_nutrition_patterns(records, days, subtype, treadmill=False):
    """Pair distinct dates by chronology and comparability before inspecting directions."""
    from .running import classify, compare_conditions

    runs = [r for r in records if r['type'] == subtype and r['date'] in days]
    runs.sort(key=lambda r: (r['date'], str(r['id'])))
    if not runs:
        return []
    belt = treadmill and subtype == 'treadmill_running'

    def comparable_context(new, old):
        if belt and compare_conditions(new,old)['status'] != 'confirmed':
            return False
        current, previous = days[new['date']], days[old['date']]
        a,b = (r['previousTraining']['load'] for r in (current,previous))
        first,last = (r['health']['sleepSeconds']['reference']['current'] for r in (current,previous))
        return (a is not None and b is not None and abs(a-b) <= .2*((a+b)/2)
                and first is not None and last is not None and abs(first-last) <= 3600)

    result = []
    for index,(metric, threshold) in enumerate(THRESHOLDS.items()):
        for key in NUTRIENTS:
            def observed(run):
                food = days[run['date']]['food']
                value = food['metrics'][key]
                return (food['complete'] and food['entryCount'] > 0
                        and value['value'] is not None and not value['estimated'])

            usable = [r for r in runs if observed(r)]
            pairs = []
            used = set()
            for current in usable:
                day = current['date']
                if day in used:
                    continue
                candidates = [r for r in reversed(usable) if r['date'] < day and r['date'] not in used]
                prior = next((r for r,*reasons in classify(current,candidates,window=WINDOW,treadmill=belt)
                              if reasons[index] is None and comparable_context(current,r)),None)
                if prior is not None:
                    used.update((day,prior['date']))
                    pairs.append((current,prior))
            counts = {name:0 for name in ('lowerAfterHigher','higherAfterHigher','neutral')}
            for current,prior in pairs:
                a,b = (float(days[r['date']]['food']['metrics'][key]['value']) for r in (current,prior))
                change = current[metric]-prior[metric]
                if a==b or abs(change)<threshold:
                    counts['neutral']+=1
                else:
                    direction = 'lowerAfterHigher' if (a>b)!=(change>0) else 'higherAfterHigher'
                    counts[direction]+=1
            span = (date.fromisoformat(max(used))-date.fromisoformat(min(used))).days if used else 0
            direction = next((n for n in ('lowerAfterHigher','higherAfterHigher')
                              if len(pairs)>=5 and span>=14 and counts[n]*5>=len(pairs)*4),None)
            result.append(dict(metric=metric,nutrient=key,pairs=len(pairs),spanDays=span,
                               direction=direction,counts=counts))
    return result
