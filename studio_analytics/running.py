from collections import Counter
from datetime import date, datetime, timedelta
from statistics import mean, median

from .health import finite
from .training import quantile


def suggestions(reference,items):
    distance=finite(reference.get('distanceMeters'))
    if distance is None or distance<=0:return []
    result=[]
    for item in items:
        d=finite(item.get('distanceMeters'))
        if str(item['id'])==str(reference['id']) or not item.get('isRun') or item.get('type')!=reference.get('type') or d is None:continue
        if abs(d-distance)/distance<=DISTANCE_FRACTION+1e-12:
            r=measured(reference,'avgHeartRate');h=measured(item,'avgHeartRate')
            result.append({**item,'distanceDifferencePercent':(d/distance-1)*100,'heartRateDifference':h-r if h is not None and r is not None else None,
                'reason':'Isti podtip i udaljenost unutar ±10 %. Ruta nije provjerena.'})
    return sorted(result,key=lambda x:(abs(x['distanceDifferencePercent']),abs(x['heartRateDifference']) if x['heartRateDifference'] is not None else float('inf'),str(x['id'])))


def comparison_activity(row):
    # A recorded zero is valid for distance, duration and ascent, not for average
    # heart rate or seconds/km. Use the reference-panel measurement contract.
    return {**row, **{key: measured(row, key) for key in ('avgHeartRate', 'paceSecondsPerKm')}}


def comparison(items,same_route=False):
    if not 2<=len(items)<=5 or len({str(i['id']) for i in items})!=len(items) or any(not i.get('isRun') for i in items):
        raise ValueError('Odaberi 2 do 5 različitih trčanja.')
    items=[comparison_activity(row) for row in items]
    reference=items[0]
    warnings=['Vremenski uvjeti i podloga nisu poznati.','Usporedba nije laboratorijska mjera ekonomičnosti.']
    if len({i.get('type') for i in items})>1:warnings.append('Podtipovi trčanja razlikuju se, primjerice traka i vanjsko trčanje.')
    for item in items:
        item['differences']={key:finite(item.get(key))-finite(reference.get(key)) if finite(item.get(key)) is not None and finite(reference.get(key)) is not None else None
            for key in ['paceSecondsPerKm','avgHeartRate','elevationGain','distanceMeters']}
        item['conditions']={'weather':'unknown','surface':'unknown','route':'user_confirmed' if same_route else 'unverified'}
    return {'ok':True,'referenceId':str(reference['id']),'runs':items,'routeStatus':'Korisnik potvrdio istu poznatu rutu' if same_route else 'Ruta nije provjerena',
        'warnings':warnings,'source':'Garmin aktivnosti; usporedivost rute potvrđuje korisnik.'}

DISTANCE_FRACTION = 0.1
ASCENT_METERS = 20
PULSE_BPM = 5
PACE_SECONDS = 10
REQUIRED = ('distanceMeters', 'avgHeartRate', 'paceSecondsPerKm', 'elevationGain')
DYNAMICS = {'averageCadence': 'spm', 'groundContactTime': 'ms', 'verticalOscillation': 'cm',
            'verticalRatio': '%', 'strideLength': 'm', 'averagePower': 'W'}


def measured(run, key):
    value = finite(run.get(key))
    if value is None or value < 0 or (value == 0 and key not in ('elevationGain', 'averagePower')):
        return None
    return value


def valid_day(day):
    try:
        return len(day) == 10 and date.fromisoformat(day).isoformat() == day
    except ValueError:
        return False


def earlier_today(run, current):
    def start(record):
        raw = record.get('startedAt')
        if not isinstance(raw, str) or len(raw) < 16 or raw[:10] != record['date']:
            return None
        try:
            return datetime.fromisoformat(raw)
        except ValueError:
            return None
    a, b = start(run), start(current)
    if a is None or b is None or (a.tzinfo is None) != (b.tzinfo is None) or a == b:
        return None
    return a < b


TREADMILL_FIELDS = ('inclinePercent', 'equipmentId', 'calibration', 'speedSource', 'distanceSource')


def treadmill_context(run):
    # Only explicit, activity-scoped evidence; speed/cadence never identify equipment.
    source = run.get('treadmillContext')
    source = source if isinstance(source, dict) else {}
    result = {}
    for key in TREADMILL_FIELDS:
        value = source.get(key)
        if key == 'inclinePercent':
            value = finite(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else None
        else:
            value = value.strip() if isinstance(value, str) else None
            if not value or value.casefold() == 'unknown':
                value = None
        result[key] = value
    return result


def compare_conditions(anchor, member):
    left, right = treadmill_context(anchor), treadmill_context(member)
    shared = [k for k in left if left[k] is not None and right[k] is not None]
    differing = [k for k in shared if left[k] != right[k]]
    if differing:
        status = 'different'
    elif len(shared) == len(left):
        status = 'confirmed'
    elif any(v is not None for v in (*left.values(), *right.values())):
        status = 'partial'
    else:
        status = 'unknown'
    return dict(status=status, fields=right, differingFields=differing)


def classify(reference, candidates, window=7, treadmill=False, *, future=False):
    """One reason per rejected row, independently for each matching rule."""
    if not reference.get('isRun') or reference.get('isSauna'):
        return
    anchor = date.fromisoformat(reference['date'])
    first = str(anchor if future else anchor - timedelta(days=window))
    last = str(anchor + timedelta(days=window) if future else anchor)
    on_belt = treadmill and reference.get('type') == 'treadmill_running'
    required = REQUIRED[:3] if on_belt else REQUIRED
    values = [measured(reference, k) for k in required]
    ids = Counter(str(r.get('id')) for r in candidates)
    for row in candidates:
        key = str(row.get('id', ''))
        day = row.get('date') or ''
        # The selected row is the subject, never a candidate.
        if key == str(reference['id']):
            continue
        reason = None
        if not key.isascii() or not key.isdigit() or len(key) > 20:
            reason = 'invalidId'
        elif ids[key] > 1:
            reason = 'duplicate'
        elif not isinstance(day, str) or not valid_day(day):
            reason = 'invalidDate'
        elif not first <= day <= last or day == reference['date'] and (future or not earlier_today(row, reference)):
            reason = 'chronology'
        elif not row.get('isRun') or row.get('isSauna') or not reference.get('isRun') or not reference.get('type') or row.get('type') != reference['type']:
            reason = 'subtype'
        else:
            other = [measured(row, k) for k in required]
            if None in values or None in other:
                reason = 'missingMeasurement'
            else:
                distance, pulse, pace = (v - base for v, base in zip(other[:3], values[:3]))
                if abs(distance) > values[0] * DISTANCE_FRACTION + 1e-8:
                    reason = 'distance'
                elif not on_belt and abs(other[3] - values[3]) > ASCENT_METERS:
                    reason = 'ascent'
                else:
                    yield row, None if abs(pulse) <= PULSE_BPM else 'pulse', None if abs(pace) <= PACE_SECONDS else 'pace'
                    continue
        yield row, reason, reason


def matched_groups(reference, candidates):
    pace, pulse = [], []
    for row, pulse_reason, pace_reason in classify(reference, candidates):
        if pulse_reason is None:
            pace.append(row)
        if pace_reason is None:
            pulse.append(row)
    return pace, pulse


def summary(current, values, unit, aggregation='median'):
    n = len(values)
    middle = median(values) if n else None
    ref = mean(values) if n and aggregation == 'mean' else middle
    delta = current - ref if current is not None and ref is not None else None
    return dict(unit=unit, count=n, current=current, median=middle, reference=ref, aggregation=aggregation,
                minimum=min(values, default=None), maximum=max(values, default=None),
                quartiles=[quantile(values, p) for p in (0.25, 0.75)] if n >= 4 else None,
                delta=delta, absoluteDelta=abs(delta) if delta is not None else None,
                relativePercent=delta / ref * 100 if delta is not None and ref else None,
                status='missingCurrent' if current is None else 'noReference' if not n else 'available')


def explain(reference, candidates, window=7, treadmill=False):
    on_belt = treadmill and reference.get('type') == 'treadmill_running'
    required = REQUIRED[:3] if on_belt else REQUIRED
    groups = []
    observed = {key: 0 for key in REQUIRED}
    accepted = [[], []]
    rejected = [Counter(), Counter()]
    for row, pulse_reason, pace_reason in classify(reference, candidates, window, on_belt):
        if pulse_reason == pace_reason == 'chronology' and row.get('date') == reference['date'] and earlier_today(row, reference) is None:
            pulse_reason = pace_reason = 'unknownStartOrder'
        for key in observed:
            observed[key] += measured(row, key) is not None
        for i, reason in enumerate((pulse_reason, pace_reason)):
            if reason:
                rejected[i][reason] += 1
            else:
                accepted[i].append(row)
    for i, (metric, unit, aggregation) in enumerate((('paceSecondsPerKm','s/km','median'), ('avgHeartRate','bpm','mean'))):
        rows = sorted(accepted[i], key=lambda r: (r['date'], str(r['id'])), reverse=True)
        members = []
        for row in rows:
            member = {k: row.get(k) for k in ('id', 'name', 'type', 'date', 'startedAt', 'archivedAt', *REQUIRED)}
            member['isRun'] = True
            member['differences'] = {k: measured(row, k) - measured(reference, k) for k in REQUIRED
                                     if measured(row, k) is not None and measured(reference, k) is not None}
            if on_belt:
                member['conditions'] = compare_conditions(reference, row)
            members.append(member)
        excluded = sum(rejected[i].values())
        groups.append(dict(metric=metric, accepted=members, acceptedIds=[str(r['id']) for r in rows],
                           considered=len(rows)+excluded, excluded=excluded, reasons=dict(rejected[i]),
                           **summary(measured(reference, metric), [measured(r, metric) for r in rows], unit, aggregation)))
    dynamics = {}
    for key, unit in DYNAMICS.items():
        values = [v for row in accepted[1] if (v := measured(row, key)) is not None]
        dynamics[key] = summary(measured(reference, key), values, unit)
    return dict(**({'treadmillContext':treadmill_context(reference)} if on_belt else {}),activityId=str(reference['id']), date=reference['date'], name=reference.get('name'),
                sport='running', subtype=reference.get('type'), archivedAt=reference.get('archivedAt'),
                start=str(date.fromisoformat(reference['date'])-timedelta(days=window)), end=reference['date'],
                method=f'prior{window}-treadmill-recorded-v1' if on_belt else f'prior{window}-run-match-v1', criteria=dict(days=window,distancePercent=DISTANCE_FRACTION*100,
                ascentMeters=None if on_belt else ASCENT_METERS, pulseBpm=PULSE_BPM, paceSecondsPerKm=PACE_SECONDS),
                measurementCoverage={key: dict(current=measured(reference,key) is not None, observedRows=n)
                                     for key,n in observed.items() if key in required},
                groups=groups, dynamics=dynamics, dynamicsGroup='avgHeartRate')


def archived_history(db, activity_id, treadmill=False):
    from .training import read_activities
    row=db.execute('SELECT activity_date FROM activities WHERE activity_id=? AND is_run=1',(activity_id,)).fetchone()
    if not row:return None
    day=date.fromisoformat(row[0])
    start=day-timedelta(days=84)
    records=read_activities(db,start,day)
    runs=[r for r in records if r['isRun'] and not r['isSauna']]
    anchor=next((r for r in runs if str(r['id'])==str(activity_id)),None)
    if anchor is None:return None
    on_belt = treadmill and anchor["type"] == "treadmill_running"
    report=explain(anchor,runs,84,on_belt)
    dates=db.execute('SELECT activity_date,complete,fetched_at FROM analytics_activity_coverage WHERE activity_date BETWEEN ? AND ? ORDER BY activity_date',(str(start),str(day))).fetchall()
    complete=sum(bool(r[1]) for r in dates if r[0]<str(day))
    times=[r[2] for r in dates if r[2]]
    groups=[]
    for group in report['groups']:
        groups.append({k:group[k] for k in ('metric','accepted','acceptedIds','count','reasons','status','current','considered')} |
                      {'distinctDates':len({r['date'] for r in group['accepted']})})
    # Match the direct comparison preview without changing the historical sample or thresholds.
    view_anchor = comparison_activity(anchor)
    history = dict(**({'treadmillContext':report['treadmillContext']} if on_belt else {}),method='anchored84-treadmill-recorded-v1' if on_belt else 'anchored-run-history-v1',anchor={k:view_anchor.get(k) for k in ('id','date','startedAt','type','name','isRun',*REQUIRED)},
                start=str(start),end=str(day),sameDayRule='known_earlier_start',criteria=report['criteria'],groups=groups,
                recordsRead=len(records),missingAnchorFields=[k for k in report["measurementCoverage"] if measured(anchor,k) is None],
                coverage=dict(completeDays=complete,expectedDays=84,endDateArchivedComplete=any(r[0]==str(day) and r[1] for r in dates),
                              oldestFetch=min(times,default=None),newestFetch=max(times,default=None)),
                limitations=['unconfirmed_route_surface_weather','unconfirmed_structure_pauses'])
    from .performance_change import change_report
    history['performanceChange'] = change_report(history, {r[0] for r in dates if r[1]})
    from .dynamics_change import dynamics_report
    history["dynamicsChange"] = dynamics_report(history, runs)
    return history
