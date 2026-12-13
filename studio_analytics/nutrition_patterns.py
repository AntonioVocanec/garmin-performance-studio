"""One local calendar day per row; the intake exposure belongs to the previous day."""
from collections import Counter, defaultdict
from datetime import date, timedelta
from statistics import median, mean

from nutrition.service import NutritionService
from .baseline import UNITS
from .recovery_context import recovery_history
from .running import matched_groups
from .training import quantile, read_activities
from .training_nutrition import usable_diary

DAY = timedelta(days=1)
EXPOSURES = ('kcal','carbs','protein','fat','fiber')
COMPARISONS = (('kcal','hrv'),('carbs','sleepSeconds'),('protein','restingHeartRate'))


def distribution(values):
    observed = [float(v) for v in values if v is not None]
    return dict(count=len(observed), median=median(observed), q1=quantile(observed,.25),
                q3=quantile(observed,.75)) if observed else dict(count=0,median=None,q1=None,q3=None)


def group_context(group, outcome):
    days = [r['date'] for r in group]
    loads = [r['previousTraining'] for r in group]
    return dict(days=len(days),start=min(days),end=max(days),
        outcome=distribution(r['health'][outcome]['reference']['delta'] for r in group),
        load=distribution(t['load'] for t in loads),restDays=sum(t['activityCount']==0 for t in loads),
        types=dict(Counter(a['type'] for t in loads for a in t['activities'])),
        distance=distribution(t['runningMeters'] for t in loads),duration=distribution(t['durationSeconds'] for t in loads),
        priorSleep=distribution(r['priorSleep'] for r in group),
        energy=distribution(r['food']['metrics']['kcal']['value'] for r in group),
        carbs=distribution(r['food']['metrics']['carbs']['value'] for r in group),
        calorieTarget=distribution(r['food']['targets'].get('calories') for r in group))


def pattern(rows, nutrient, outcome):
    eligible = []
    for r in rows:
        food = r['food']
        metric = food['metrics'][nutrient]
        if (usable_diary(food, nutrient) and not metric['estimated']
            and r['health'][outcome]['reference']['delta'] is not None and r['previousTraining']['load'] is not None):
            eligible.append((float(metric['value']),r))
    cut = median(v for v,r in eligible) if eligible else None
    groups = [[r for v,r in eligible if v<cut],[r for v,r in eligible if v>cut]]
    spans = [(date.fromisoformat(g[-1]['date'])-date.fromisoformat(g[0]['date'])).days if g else 0 for g in groups]
    reasons = []
    if min(map(len,groups))<10: reasons.append('few_days')
    if min(spans)<14: reasons.append('short_span')
    return dict(nutrient=nutrient,outcome=outcome,eligible=len(eligible),threshold=cut,
        ties=sum(v==cut for v,r in eligible),counts=list(map(len,groups)),spans=spans,reasons=reasons,
        groups=[] if reasons else [group_context(g,outcome) for g in groups])


def nutrition_patterns(db, end, length, today, subtype=None, treadmill=False, enhanced=False):
    start = end-(length-1)*DAY
    service = NutritionService(None,lambda:today)
    # The visible diary ends on D. An independent performance history of the
    # same length ends on D−1, requiring one more preceding diary.
    independent = bool(enhanced and subtype)
    foods = service.trend_days(db,start-(2 if independent else 1)*DAY,end-DAY,garmin={},recorded_only=True)
    first_food = foods.pop(0) if independent else None
    daily = recovery_history(db,end,length+1,today)['rows']
    bounds = (str(start-DAY),str(end-DAY))
    plans = defaultdict(dict)
    for day,status,n,portions in db.execute("""SELECT entry_date,status,count(*),sum(portions)
        FROM nutrition_meal_plan_entries WHERE entry_date BETWEEN ? AND ? AND status IN ('planned','prepared')
        GROUP BY entry_date,status""",bounds):
        plans[day][status] = dict(entries=n,portions=portions/1000)
    by_day = defaultdict(list)
    records = read_activities(db,start-7*DAY,end)
    for a in records:
        if a['isRun'] and not a['isSauna']: by_day[a['date']].append(a)
    if enhanced:
        from .training_nutrition import annotate_runs, select_window
        annotate_runs(db, [row for group in by_day.values() for row in group], start-7*DAY, end)
    ratings = {} if enhanced else dict(db.execute('SELECT activity_id,rpe FROM activity_rpe WHERE activity_date BETWEEN ? AND ?',(str(start),str(end))))
    rows = []
    coverage = Counter()
    pairs = {k:{m:0 for m in UNITS} for k in EXPOSURES}
    pairwise = Counter()
    for i,food in enumerate(foods):
        day = start+i*DAY
        current = daily[i+1]
        food['pending'] = plans[food['date']]
        health = current['metrics']
        load = current['previousTraining']
        workouts = []
        candidates = [a for n in range(8) for a in by_day.get(str(day-n*DAY),[])]
        for a in by_day[str(day)]:
            if enhanced:
                _, reference, _ = select_window(a, candidates, 7, treadmill and a['type'] == subtype)
                pace, pulse = (g['accepted'] for g in reference['groups'])
            else:
                pace,pulse = matched_groups(a,candidates)
            workouts.append({**{k:a[k] for k in ('id','date','name','type','distanceMeters','durationSeconds','paceSecondsPerKm','avgHeartRate','trainingLoad')},
                'rpe':a['review']['rpe'] if enhanced else ratings.get(a['id']),
                **({'review':a['review'],'plan':a['plan']} if enhanced else {}),'paceReference':median(r['paceSecondsPerKm'] for r in pace) if pace else None,
                'pulseReference':mean(r['avgHeartRate'] for r in pulse) if pulse else None,
                'paceCount':len(pace),'pulseCount':len(pulse)})
        # A confirmed diary can have zero totals without any recorded intake.
        usable = {k:usable_diary(food, k) for k in EXPOSURES}
        for k in EXPOSURES:
            coverage[k]+=usable[k]
            for m in UNITS:
                pairs[k][m]+=bool(usable[k] and health[m]['reference']['delta'] is not None)
        coverage['confirmed']+=food['complete']
        coverage['knownLoad']+=load['load'] is not None
        for m in UNITS:
            coverage[m]+=health[m]['reference']['delta'] is not None
            coverage['confirmedCurrent_'+m]+=food['complete'] and health[m]['reference']['current'] is not None
            coverage['confirmedReference_'+m]+=food['complete'] and health[m]['reference']['delta'] is not None
        joint=food['complete'] and current['comparable']==3
        coverage['confirmedAllHealth']+=joint
        coverage['confirmedAllHealthLoad']+=joint and load['load'] is not None
        full=all(usable.values()) and joint and load['load'] is not None
        coverage['allRequired']+=full
        coverage['withComparableRun']+=full and any(w['paceCount'] or w['pulseCount'] for w in workouts)
        measured = {**usable,**{m:health[m]['reference']['delta'] is not None for m in UNITS},
                    'load':load['load'] is not None,'runReference':any(w['paceCount'] or w['pulseCount'] for w in workouts)}
        for index,(left,available) in enumerate(measured.items()):
            for right in list(measured)[index+1:]:
                pairwise[left+'+'+right]+=bool(available and measured[right])
        rows.append(dict(date=str(day),food=food,health=health,priorSleep=daily[i]['metrics']['sleepSeconds']['reference']['current'],
                         previousTraining=load,workouts=workouts))
    performance = []
    if subtype:
        from .training_nutrition import observed_nutrition_patterns
        pair_days = {r['date']: r for r in rows}
        if independent:
            pair_days.pop(str(end))
            first = daily[0]
            pair_days[first['date']] = dict(food=first_food, health=first['metrics'],
                                            previousTraining=first['previousTraining'])
        performance = observed_nutrition_patterns([a for a in records if a['isRun'] and not a['isSauna']],
                                                 pair_days,subtype,treadmill,enhanced)
    return dict(ok=True,method='nutrition-recovery-performance-v2' if enhanced else 'nutrition-recovery-performance-v1',intakeMethod='recorded-intake-v1',
        start=str(start),end=str(end),timezone='Europe/Zagreb',expected=length,coverage=dict(coverage),pairs=pairs,
        pairwise=dict(pairwise),rows=rows,patterns=[pattern(rows,k,m) for k,m in COMPARISONS],
        **({'performancePatterns':performance} if subtype else {}))
