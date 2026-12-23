"""Previous calendar week and matched weather differences from the same snapshot."""
from statistics import median

from .health import finite
from .run_comparison import quality
from .run_questions import DAY, _question


def week(db, day, food, loads, runs):
    observations = {(d, metric): value for d, metric, value in db.execute("""
        SELECT observation_date, metric, value FROM health_observations
        WHERE observation_date BETWEEN ? AND ? AND metric IN ('sleepSeconds','hrv','restingHeartRate')
        """, (str(day-7*DAY), str(day-DAY))) if finite(value) is not None and (value>0 or metric=='sleepSeconds' and value==0)}
    result = []
    for offset in range(7, 0, -1):
        d = str(day-offset*DAY)
        record = food.get(d, {})
        confirmed = record.get('complete') and record.get('entries') and not record.get('estimated')
        load = loads.get(d, {})
        count = load.get('activityCount') if load.get('activityCoverage') else None
        distances = [finite(r.get('distanceMeters')) for r in runs if r['date']==d]
        km = None
        if count is not None and all(m is not None and m>=0 for m in distances):
            km = sum(distances)/1000
        sleep = observations.get((d,'sleepSeconds'))
        result.append(dict(day=d, carbs=record.get('carbs') if confirmed else None,
                           kcal=record.get('kcal') if confirmed else None, km=km,
                           load=load.get('load') if count is not None else None, activities=count,
                           rest=count==0 if count is not None else None, sleep=sleep/60 if sleep is not None else None,
                           hrv=observations.get((d,'hrv')), resting=observations.get((d,'restingHeartRate'))))
    return result


def weather_profile(history):
    rows = [r for r in history if quality(r)=='ok']

    def summary(key, control=None):
        answer = _question(key, rows, control=control)
        gaps = [p['high']['value']-p['low']['value'] for p in answer['pairs']]
        return dict(n=len(gaps), gap=median(gaps) if gaps else None,
                    **{k:answer[k] for k in ('delta','level','limited','lower','higher')})

    result = []
    for key, control in [('temp', ('head',3)), ('head', ('temp',4))]:
        known = [r[key] for r in rows if r[key] is not None]
        result.append(dict(key=key, known=len(known), total=len(rows),
                           min=min(known,default=None), max=max(known,default=None),
                           standard=summary(key), controlled=summary(key, control)))
    return result
