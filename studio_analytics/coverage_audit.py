"""Offline aggregate audit. The read-only transaction contains no raw detail export."""
import argparse
from bisect import bisect_left, bisect_right
from collections import Counter, defaultdict
from contextlib import closing
from datetime import date, timedelta
import json
from pathlib import Path
import sqlite3
from statistics import median

from .running import REQUIRED, classify, measured, summary


def describe(values):
    return dict(count=len(values), median=median(values), minimum=min(values), maximum=max(values)) if values else dict(count=0, median=None, minimum=None, maximum=None)


def distance_band(meters):
    if meters is None:
        return 'unknown'
    for limit in (5000, 10000, 15000, 21000):
        if meters < limit:
            return f'<{limit//1000}km'
    return '21km+'


def coverage(rows, complete):
    rows = sorted(rows, key=lambda r: r['date'])
    dates = [r['date'] for r in rows]
    groups = defaultdict(list)
    for target in rows:
        day = date.fromisoformat(target['date'])
        seven = {}
        for window in (7, 14, 28, 56):
            start = str(day - timedelta(days=window))
            candidates = rows[bisect_left(dates,start):bisect_right(dates,str(day))]
            known = sum(str(day-timedelta(days=i)) in complete for i in range(window+1))
            classified = list(classify(target, candidates, window))
            for metric, index, mode in [('paceSecondsPerKm',1,'median'),('avgHeartRate',2,'mean')]:
                values = [measured(item[0], metric) for item in classified if item[index] is None]
                reasons = Counter(item[index] for item in classified if item[index])
                stats = summary(None,values,'',mode)
                if window == 7:
                    seven[metric] = stats['reference']
                delta = stats['reference']-seven[metric] if stats['reference'] is not None and seven[metric] is not None else None
                stats['missingTarget'] = [k for k in REQUIRED if measured(target,k) is None]
                record=(stats,known,delta,reasons)
                for category in ('all',target['type'],target['type']+'/'+distance_band(measured(target,'distanceMeters'))):
                    groups[(category,window,metric)].append(record)
    output=[]
    for (group,window,metric), records in sorted(groups.items()):
        counts=[s['count'] for s,_,_,_ in records]
        valid=[s for s,_,_,_ in records if s['count']]
        reasons=Counter()
        for *_,r in records:
            reasons.update(r)
        output.append(dict(group=group, days=window, metric=metric, activities=len(records),
            bins=[counts.count(k) for k in (0,1,2)]+[sum(n>=3 for n in counts)],
            medianCount=median(counts),completeWindows=sum(k==window+1 for _,k,_,_ in records),
            missingTargetMeasurements=dict(Counter(k for s,_,_,_ in records for k in s['missingTarget'])),
            zeroWithMissingTarget=sum(not s['count'] and bool(s['missingTarget']) for s,_,_,_ in records),
            zeroIncomplete=sum(not s['count'] and k<window+1 for s,k,_,_ in records),
            completeDateFraction=sum(k for _,k,_,_ in records)/(len(records)*(window+1)),
            references=describe([s['reference'] for s in valid]),medians=describe([s['median'] for s in valid]),
            meanMinusMedian=describe([s['reference']-s['median'] for s in valid]) if metric=='avgHeartRate' else None,
            withinSetSpread=describe([s['maximum']-s['minimum'] for s in valid if s['count']>=2]),
            changeFrom7=describe([d for _,_,d,_ in records if d is not None]),excluded=dict(reasons)))
    return output


def audit(path):
    with closing(sqlite3.connect(path.resolve().as_uri()+'?mode=ro',uri=True)) as db:
        db.execute('PRAGMA query_only=ON')
        db.execute('BEGIN')
        db.row_factory=sqlite3.Row
        rows=[dict(r) for r in db.execute("""SELECT a.activity_id AS id, a.activity_date AS date,
            a.sport AS type,a.is_run AS isRun,a.distance_meters AS distanceMeters,
            a.average_heart_rate AS avgHeartRate,a.pace_seconds_per_km AS paceSecondsPerKm,
            a.elevation_gain AS elevationGain,json_extract(s.data_json,'$.date') AS startedAt
            FROM activities a LEFT JOIN analytics_activity_snapshots s ON s.activity_id=a.activity_id
            WHERE a.is_run=1 AND instr(lower(a.name),'sauna')=0
            AND coalesce(json_extract(s.data_json,'$.isSauna'),0)=0""")]
        complete={r[0] for r in db.execute('SELECT activity_date FROM analytics_activity_coverage WHERE complete=1')}
        raw=db.execute("""SELECT COUNT(*),COUNT(s.activity_id),
            SUM(CASE WHEN json_array_length(s.data_json,'$.activityDetailMetrics')>0 OR json_array_length(s.data_json,'$.trace')>0 THEN 1 ELSE 0 END)
            FROM activities a LEFT JOIN analytics_activity_snapshots s ON s.activity_id=a.activity_id WHERE is_run=1""").fetchone()
    return dict(method='prior7-run-match-v1',summaryInventory=dict(runs=raw[0],snapshots=raw[1],storedSeries=raw[2]),groups=coverage(rows,complete))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('database',type=Path)
    print(json.dumps(audit(parser.parse_args().database),indent=2,ensure_ascii=False))
