"""Describe the requested chart response, never infer device recording completeness."""
from bisect import bisect_right
from collections import Counter
from datetime import datetime
from statistics import median, pstdev
from typing import TypedDict

from .health import finite


class MetricQuality(TypedDict):
    unit: str
    valid: int
    missing: int
    invalid: int
    observed: int
    unknownUnit: int
    duplicates: int
    untimed: int
    sampleFraction: float | None
    supportedSeconds: float
    elapsedFraction: float | None


class ActivityQuality(TypedDict):
    activityId: str | None
    date: str | None
    subtype: str | None
    source: str
    method: str
    durations: dict
    timing: dict
    metrics: dict[str, MetricQuality]
    pairs: dict
    segments: list
    status: str
    limitations: list[str]
    pauseEvidence: str
    structure: dict


# Stored values are in these units. Optional biomechanical descriptors require an explicit unit.
METRICS = {
    'heartRate': ('bpm', ('directheartrate','heartrate','heartratebpm','hr')),
    'speed': ('m/s', ('directspeed','speed')),
    'power': ('W', ('directpower','power')),
    'distance': ('m', ('sumdistance','directdistance','distance')),
    'altitude': ('m', ('directelevation','directcorrectedelevation','directuncorrectedelevation','directaltitude','altitude')),
    'cadence': ('spm', ('directruncadence','directcadence','directfractionalcadence','cadence')),
    'groundContactTime': ('ms', ('directgroundcontacttime','groundcontacttime')),
    'verticalOscillation': ('cm', ('directverticaloscillation','verticaloscillation')),
    'verticalRatio': ('%', ('directverticalratio','verticalratio')),
    'strideLength': ('m', ('directstridelength','stridelength')),
    'timerSeconds': ('s', ('sumtimerduration',)),
    'temperature': ('°C', ('directairtemperature','directtemperature','temperature')),
}
PAIRS = [('heartRate','speed'),('heartRate','power')] + [('speed',k) for k in
         ('cadence','groundContactTime','verticalOscillation','verticalRatio','strideLength')]
TIME_KEYS = ('timestamp','directtimestamp','timestampgmt','timestampms','elapsedseconds','elapsedmilliseconds','sumelapsedduration')
UNITS = {'beatsperminute':'bpm','stepsperminute':'spm','meterspersecond':'m/s','mps':'m/s','watt':'w',
         'watts':'w','meter':'m','meters':'m','centimeter':'cm','centimeters':'cm','millimeters':'mm',
         'unixtimestamp':'ms','beatspermin':'bpm','millisecond':'ms','second':'s','milliseconds':'ms','seconds':'s','percent':'%','celcius':'°c','celsius':'°c','degrees_celsius':'°c'}


def columns(chart):
    descriptors = {}
    raw = chart.get('metricDescriptors')
    for d in raw if isinstance(raw,list) else []:
        if not isinstance(d,dict):
            continue
        index = finite(d.get('metricsIndex'))
        if index is None or index < 0 or not index.is_integer():
            continue
        key = str(d.get('key','')).lower()
        unit = d.get('unit',d.get('unitKey',''))
        if isinstance(unit,dict):
            unit = unit.get('key') or unit.get('unitKey','?')
        unit = str(unit).strip().lower()
        descriptors[key] = (int(index),UNITS.get(unit,unit),key)
    def lookup(keys):
        return next((descriptors[k] for k in keys if k in descriptors),None)
    return lookup(TIME_KEYS),{name:lookup(keys) for name,(_,keys) in METRICS.items()}


def clock_value(raw, column):
    if not column or raw is None:
        return None
    _,unit,key=column
    if isinstance(raw,str) and 'T' in raw:
        try:
            stamp=datetime.fromisoformat(raw)
            return ('absolute',stamp.timestamp()) if stamp.tzinfo else None
        except (ValueError,OverflowError,OSError):
            return None
    n=finite(raw)
    if n is None or n<0 or unit not in ('','gmt','s','ms'):
        return None
    if key.startswith('elapsed') or key=='sumelapsedduration':
        return ('relative',n/1000 if unit=='ms' or key=='elapsedmilliseconds' else n)
    if unit=='ms' or key=='timestampms' or unit in ('','gmt') and n>=100_000_000_000:
        n/=1000
    return ('absolute',n) if 100_000_000<=n<=253402300799 else None


def converter(key,column):
    if not column:
        return None
    unit=column[1]
    expected=METRICS[key][0].lower()
    if unit==expected or (not unit and (key in ('heartRate','speed','power') or column[2] in ('sumdistance','directelevation'))):
        return 1
    return {('m','cm'):0.01,('m','mm'):0.001,('cm','mm'):0.1,('cm','m'):100,
            ('ms','s'):1000,('m/s','km/h'):1/3.6}.get((expected,unit))


def analyze(chart: dict, summary: dict, activity: dict, source_status: str = 'available') -> ActivityQuality:
    time_column, fields=columns(chart)
    factors={key:converter(key,column) for key,column in fields.items()}
    rows=chart.get('activityDetailMetrics')
    rows=rows if isinstance(rows,list) else []
    counts={k:Counter() for k in METRICS}
    timestamps=Counter()
    clocks=Counter()
    indexed=[]
    previous=None
    reversals=0
    for row in rows:
        values=row.get('metrics') if isinstance(row,dict) else None
        if not isinstance(values,list):
            values=[]
        stamp=clock_value(values[time_column[0]],time_column) if time_column and time_column[0]<len(values) else None
        point={}
        for key,col in fields.items():
            raw=values[col[0]] if col and col[0]<len(values) else None
            if raw is None:
                counts[key]['missing']+=1
                continue
            if factors[key] is None:
                counts[key]['unknownUnit']+=1
                continue
            v=finite(raw)
            if v is None or (v<0 and key not in ('altitude','temperature')) or (v==0 and key=='heartRate'):
                counts[key]['invalid']+=1
                continue
            point[key]=v*factors[key]
        if stamp is not None:
            timestamps[stamp]+=1
            clocks[stamp[0]]+=1
            if previous and stamp[0]==previous[0] and stamp[1]<previous[1]:
                reversals+=1
            previous=stamp
        indexed.append((stamp,point))
    points=[]
    for stamp,point in indexed:
        if not stamp or len(clocks)!=1:
            for k in point:
                counts[k]['untimed']+=1
            continue
        if timestamps[stamp]>1:
            for k in point:
                counts[k]['duplicates']+=1
            continue
        points.append((stamp[1],point))
    points.sort(key=lambda t:t[0])
    diffs=[b[0]-a[0] for a,b in zip(points,points[1:])]
    cadence=median(diffs) if diffs else None
    limit=min(10,3*cadence) if cadence else 0
    origin=points[0][0] if points else 0
    span=points[-1][0]-origin if points else None
    elapsed=finite(summary.get('elapsedDuration'))
    elapsed=elapsed if elapsed is not None and elapsed>0 else None
    def fraction(seconds):
        return seconds/elapsed if elapsed and span is not None and span<=elapsed+0.001 else None
    durations={k:finite(summary.get(k)) for k in ('duration','movingDuration','elapsedDuration','timerDuration')}
    durations['archivedDuration']=finite(activity.get('durationSeconds'))
    durations={k:v if v is not None and v>=0 else None for k,v in durations.items()}
    pair_keys={a+'+'+b:(a,b) for a,b in PAIRS}
    metric_seconds=Counter()
    pair_seconds=Counter()
    slope_count=0
    regressions=0
    timer_breaks=0
    segments=[]
    breaks=sorted(t[1] for t,n in timestamps.items() if n>1)
    block=[]
    def finish():
        if len(block)<2:
            return
        a,b=block[0],block[-1]
        speeds=[p['speed'] for _,p in block if 'speed' in p]
        powers=[p['power'] for _,p in block if 'power' in p]
        distances=[p.get('distance') for _,p in block]
        distance=(distances[-1]-distances[0] if all(d is not None for d in distances)
                  and all(y>=x for x,y in zip(distances,distances[1:])) else None)
        required=('heartRate','speed','power','altitude')
        valid={k:sum(k in p for _,p in block) for k in required}
        support={k:sum(t2-t1 for (t1,p1),(t2,p2) in zip(block,block[1:]) if k in p1 and k in p2) for k in required}
        reasons=['pauseAndWorkoutBoundariesUnconfirmed']
        if distance is None:
            reasons.append('distanceUnknownOrNonmonotonic')
        reasons.extend(k+'Incomplete' for k,n in valid.items() if n<len(block))
        segments.append(dict(startSeconds=a[0]-origin,endSeconds=b[0]-origin,duration=b[0]-a[0],
            distanceMeters=distance, samples=len(block),
            validSamples=valid,supportedSeconds=support,
            speedSD=pstdev(speeds) if len(speeds)>1 else None,powerSD=pstdev(powers) if len(powers)>1 else None,
            limitations=reasons))
    for i,(stamp,pt) in enumerate(points):
        if i:
            dt=diffs[i-1]
            prev=points[i-1][1]
            timer_stopped = ('timerSeconds' in pt and 'timerSeconds' in prev
                             and 0 <= pt['timerSeconds']-prev['timerSeconds'] < dt-0.5)
            if timer_stopped:
                timer_breaks+=1
            if dt>limit or timer_stopped or bisect_right(breaks,stamp)>bisect_right(breaks,points[i-1][0]):
                finish()
                block=[]
            else:
                common=pt.keys() & prev.keys()
                for key in common:
                    metric_seconds[key]+=dt
                for name,(a,b) in pair_keys.items():
                    if a in common and b in common:
                        pair_seconds[name]+=dt
                if 'distance' in common and pt['distance'] < prev['distance']:
                    regressions+=1
                if {'speed','distance','altitude'}<=common and pt['distance']>prev['distance']:
                    slope_count+=1
                    pair_seconds['speed+grade']+=dt
        block.append((stamp,pt))
    finish()
    metrics={}
    for k,(unit,_) in METRICS.items():
        valid=sum(k in p for _,p in points)
        c=counts[k]
        metrics[k]=dict(unit=unit,valid=valid,missing=c['missing'],invalid=c['invalid'],duplicates=c['duplicates'],
            observed=len(rows)-c['missing'],untimed=c['untimed'],unknownUnit=c['unknownUnit'],sampleFraction=valid/len(rows) if rows else None,
            supportedSeconds=metric_seconds[k],elapsedFraction=fraction(metric_seconds[k]))
    pairs={name:dict(valid=sum(a in p and b in p for _,p in points),supportedSeconds=pair_seconds[name],
                     elapsedFraction=fraction(pair_seconds[name])) for name,(a,b) in pair_keys.items()}
    pairs['speed+grade']=dict(validIntervals=slope_count,supportedSeconds=pair_seconds['speed+grade'],
                              elapsedFraction=fraction(pair_seconds['speed+grade']))
    quality: ActivityQuality=dict(activityId=activity.get('id'),date=str(activity.get('date') or '')[:10] or None,
        subtype=activity.get('type'),source='Garmin Connect activity details chart',method='chart-quality-v1',
        durations=durations,timing=dict(rows=len(rows),unique=len(points),unusableTime=len(rows)-sum(clocks.values()),
        duplicateRows=sum(n for n in timestamps.values() if n>1),outOfOrder=reversals,mixedClocks=len(clocks)>1,
        spanSeconds=span,medianInterval=cadence,longestGap=max(diffs,default=None),gapLimit=limit,
        irregularIntervals=sum(abs(d-cadence)>0.001 for d in diffs),gaps=sum(d>limit for d in diffs)),
        metrics=metrics,pairs=pairs,segments=segments,pauseEvidence='unknown',structure={'executedStepBoundaries':'unknown'},
        status=source_status if source_status!='available' else 'sampled' if points else 'noUsableSamples',
        limitations=['chartRequestCapped','originalSamplingUnknown','pauseAndWorkoutBoundariesUnconfirmed'])
    if timer_breaks:
        quality['pauseEvidence']='elapsedTimeWithoutTimerAdvance'
    quality['timing']['timerBreakIntervals']=timer_breaks
    quality['timing']['decreasingDistanceIntervals']=regressions
    quality['timing']['requestedMaxChartSize']=1200
    return quality
