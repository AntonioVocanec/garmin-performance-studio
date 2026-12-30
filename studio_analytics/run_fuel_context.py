"""What the diary can tell us before a run. No glycogen or plasma model."""
from datetime import timedelta
from math import isfinite

from fastapi import HTTPException
from nutrition import local_garmin
from .training_nutrition import nutrient, prior_day, pulse_by_exposure, usable_diary
from .user_profile import load, merge_weight, muscle_estimate

DAY = timedelta(days=1)


def _amount(value):
    if isinstance(value, bool):
        return None
    try:
        n = float(value)
    except (ValueError, TypeError, OverflowError):
        return None
    return n if isfinite(n) and n >= 0 else None


def _expenditure(source, zone):
    result = {}
    if not source.get('ok'):
        return result
    for row in source.get('data', []):
        day = row['calendarDate']
        if day in result or local_garmin.provisional_expenditure(source, day, zone):
            result[day] = None
            continue
        calories = row.get('calories') or {}
        active, resting = (_amount(calories.get(k)) for k in ('burnedActive', 'burnedResting'))
        total = (active + resting if None not in (active, resting)
                 else _amount(calories.get('burnedTotal')))
        result[day] = total or None
    return result


def _logged(food, key):
    if food and usable_diary(food, key):
        return _amount(nutrient(food, key)['value'])
    return None


def _entry(food, burn):
    carbs = _logged(food, 'recordedCarbs')
    kcal = _logged(food, 'kcal')
    target = None if food.get('calorieGoalProvisional') else _amount((food.get('targets') or {}).get('carbs'))
    target = target or None
    approximate = carbs is not None and _logged(food, 'carbs') != carbs
    estimated = any(nutrient(food, k).get('estimated') for k in ('recordedCarbs','kcal'))
    return dict(date=food['date'], carbs=carbs, target=target, kcal=kcal, burn=burn,
                estimated=estimated, approximate=approximate,
                pct=100*carbs/target if carbs is not None and target else None,
                balance=kcal-burn if None not in (kcal, burn) else None)


def _prior_index(first, foods, core, db):
    """Follow a continuous run of closed diaries back to its start, not a moving baseline."""
    from nutrition.service import NutritionService
    earlier = []
    while True:
        last, first = first-DAY, first-28*DAY
        if str(last) in foods and _logged(foods[str(last)], 'kcal') is None:
            break
        burn = _expenditure(local_garmin.daily_summaries(core, first, last), core.LOCAL_TZ)
        if not burn.get(str(last)):
            break
        if str(first) not in foods:
            foods = {f['date']:f for f in NutritionService(None,core.iso_today).trend_days(
                db,first,last,garmin={},recorded_only=True)}
        for i in range(28):
            day = str(last-i*DAY)
            intake, spent = _logged(foods.get(day), 'kcal'), burn.get(day)
            if intake is None or not spent:
                break
            earlier.append(dict(balance=intake-spent, burn=spent))
        else:
            continue
        break
    return list(reversed(earlier))


def _energy_index(days):
    # Descriptive scale only. One percent of expenditure equals one point.
    # A missing day breaks continuity. Never impute a zero balance.
    score, length = 50, 0
    for day in days:
        if day['balance'] is None or not day['burn']:
            score, length = 50, 0
            day.update(index=None, indexDays=0)
            continue
        score = min(100, max(0, score + 100*day['balance']/day['burn']))
        length += 1
        day.update(index=round(score, 2) if length>=7 else None, indexDays=length)


def fuel_week(end, foods, core, *, db=None, lookback=0):
    """Seven calendar dates before the run, with the previous balance carried forward."""
    burn, weight, muscle = {}, None, 'missing'
    if core is not None:
        burn = _expenditure(local_garmin.daily_summaries(core, end-(7+lookback)*DAY, end-DAY), core.LOCAL_TZ)
        first, last = end-30*DAY, end-DAY
        try:
            state = load(core)
            rows = merge_weight(core, first, last, local_garmin.weight_history(core, first, last), state)
            weight = rows[-1] if rows else None
            muscle = muscle_estimate(state.personal, weight)
            if isinstance(muscle, dict):
                muscle = {k:muscle[k] for k in ('low', 'high')}
        except HTTPException as error:
            if error.status_code != 503:
                raise
    dates = [str(end-i*DAY) for i in range(7+lookback, 0, -1)]
    history = [_entry(foods[d], burn.get(d)) for d in dates]
    prior = _prior_index(end-(7+lookback)*DAY, foods, core, db) if db is not None and history[0]['balance'] is not None else []
    _energy_index(prior + history)
    indices = {day['date']:day['index'] for day in history}
    days = history[-7:]
    recent = days[-3:]
    percent = None
    if all(day['pct'] is not None for day in recent):
        percent = 100*sum(day['carbs'] for day in recent)/sum(day['target'] for day in recent)
    balances = [day['balance'] for day in days if day['balance'] is not None]
    streak = 0
    for day in reversed(days):
        value = day['balance']
        if not value or value*streak < 0:
            break
        streak += 1 if value > 0 else -1
    grams = days[-1]['carbs']
    return dict(days=days, indices=indices, percent=percent, energyDays=len(balances),
                energy=sum(balances) if balances else None, streak=streak,
                weightDay=weight['date'] if weight else None, muscleEstimate=muscle,
                perKg=grams/weight['weightKg'] if weight and grams is not None else None)


def fuel_context(week, anchor, foods, peers, indices=None):
    groups = pulse_by_exposure(anchor, peers, week['days'][-1]['carbs'],
        lambda run: _logged(foods.get(prior_day(run['date'])), 'recordedCarbs'))
    comparison = pulse_by_exposure(anchor, peers, week['days'][-1]['index'],
        lambda run: (indices or {}).get(prior_day(run['date'])), include_rpe=True)
    return dict(week, groups=groups, balanceGroups=comparison)
