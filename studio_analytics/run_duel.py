"""Paired local split measurements. No route assumptions or data writes."""
from datetime import date, timedelta

from .health import finite
from .run_archive import DYNAMICS
from .run_conditions import MIN_COVERAGE
from .run_evidence import _diaries
from .run_patterns import structure


LIMITS = dict(DYNAMICS, pace=(90, 900), pulse=(40, 240), head=(-250, 250), ascent=(0, 1000))
DAY = timedelta(days=1)


def _metric(row, key):
    v = finite(row.get(key))
    lo, hi = LIMITS[key]
    return v if v is not None and lo <= v <= hi else None


def _distance(run):
    m = finite(run.get('distanceMeters'))
    return m / 1000 if m and m > 0 else None


def _stopping(row):
    seconds = finite(row.get('stopped'))
    return seconds is None or not 0 <= seconds <= 5


def _cadence(split, row):
    """Some archives carry one-foot cadence. Cross-check using m/step and s/km."""
    value, length, pace = (split[k] for k in ('cadence', 'strideLength', 'pace'))
    if value is None:
        return None, False
    if length and pace and not _stopping(row):
        estimate = 60000 / (length * pace)
        if value < 125 and 120 <= value*2 <= 250 and abs(value*2-estimate) <= .07*estimate:
            return value*2, True
        if abs(value-estimate) > .2*estimate:
            return None, False
    # Without a cross-check there is no safe way to distinguish one foot from both.
    return (value if value >= 120 else None), False


def _measurements(run, data):
    expected = int(_distance(run) or 0)
    splits, pauses = {}, set()
    adjusted = duplicate = False
    for row in data.get('km', []):
        i = row.get('km')
        if type(i) is not int or not 1 <= i <= min(500, expected):
            continue
        if i in splits:
            splits[i] = None
            duplicate = True
            continue
        split = {k:_metric(row,k) for k in LIMITS}
        if not MIN_COVERAGE <= (finite(row.get('coverage')) or 0) <= 1:
            split['pace'] = None
        if not .9 <= (finite(row.get('pulseCoverage')) or 0) <= 1:
            split['pulse'] = None
        if _stopping(row):
            pauses.add(i)
        split['cadence'], scaled = _cadence(split, row)
        adjusted |= scaled
        splits[i] = split
    return expected, splits, pauses, adjusted, duplicate


def _consistent_summary(splits, pulse, duration):
    # The sensor screen has validated a unique measurement for each full km.
    # Bound the unmeasured finish conservatively before applying the same
    # 12 bpm conflict threshold as the near-whole-run sensor check.
    measured = sum(s['pace'] for s in splits)
    weighted = sum(s['pace'] * s['pulse'] for s in splits)
    total = max(measured, duration)
    low, high = LIMITS['pulse']
    remaining = total - measured
    return ((weighted + low*remaining)/total - 12 < pulse
            < (weighted + high*remaining)/total + 12)


def _quality(run, measurements):
    expected, splits, pauses, _, duplicate = measurements
    reliable = {i:r for i,r in splits.items() if r and r['pulse'] is not None and r['pace'] is not None}
    measured = len(reliable)
    warnings = []
    summary = _metric({'pulse':run.get('avgHeartRate')},'pulse')
    if not summary or not _metric({'pace':run.get('paceSecondsPerKm')}, 'pace'):
        warnings.append('Nedostaje pouzdan prosječni puls ili tempo treninga.')
    if duplicate:
        warnings.append('Isti kilometar ima više zapisa. Izostavljen je iz usporedbe.')
    # Bound a partial finish only when we have the duration. Preserve the
    # established near-whole-run screen even when duration is unavailable.
    meters = finite(run.get('distanceMeters'))
    duration = finite(run.get('durationSeconds'))
    if summary and measured == expected and expected > 0:
        if expected >= 4 and meters is not None and meters <= 1000*expected + 200:
            if not _consistent_summary(reliable.values(), summary, 0):
                warnings.append('Prosjek pulsa na satu razlikuje se od izračuna iz punih kilometara za barem 12 bpm.')
        elif duration and duration > 0 and not _consistent_summary(reliable.values(), summary, duration):
            warnings.append('Prosjek pulsa na satu nije u skladu s mjerenjima na punim kilometrima ni uz mogući raspon pulsa na završetku.')
    aligned = []
    jump = coincidence = None
    previous = None
    for i in sorted(reliable):
        row = reliable[i]
        if i in pauses:
            continue
        # A first-kilometre warm-up alone is not evidence of an abrupt signal change.
        if (_intent(run) in ('easy','recovery') and previous == i-1 and i > 2 and jump is None and
                abs(row['pace']-reliable[previous]['pace']) <= 6 and
                abs(row['pulse']-reliable[previous]['pulse']) >= 30):
            jump = i
        if row['cadence'] is None or abs(row['pulse']-row['cadence']) > 2:
            aligned.clear()
        else:
            if previous != i-1:
                aligned.clear()
            aligned.append(row['cadence'])
            # Constant HR and cadence can coincide by chance. Require a moving pattern.
            if len(aligned) >= 3 and max(aligned)-min(aligned) >= 5 and coincidence is None:
                coincidence = i
        previous = i
    if jump:
        warnings.append(f'Na {jump}. km puls se promijenio za barem 30 bpm pri sličnom tempu. Provjeri zapis pulsa.')
    if coincidence:
        warnings.append('Puls je pratio promjenu kadence kroz najmanje tri kilometra. Provjeri senzor. Slične vrijednosti same ne dokazuju pogrešku.')
    status = 'check' if warnings else 'ok'
    if not expected or not splits:
        warnings.append('Bez spremljenih punih kilometara nije moguće provjeriti puls po dionicama.')
        if status == 'ok':
            status = 'unknown'
    elif measured < expected:
        warnings.append(f'Pouzdano izmjeren puls i tempo na {measured} od {expected} punih kilometara.')
        if status == 'ok':
            status = 'incomplete'
    return dict(status=status, warnings=warnings, measured=measured, expected=expected)


def sensor(run, data):
    """Quality screen over kilometre aggregates, not a sensor diagnosis."""
    return _quality(run, _measurements(run,data))


def _intent(run):
    return (run.get('plan') or {}).get('intent') or 'undecided'


def _task_issues(first, second, data, prior_data):
    warnings = []
    if first.get('type') != second.get('type'):
        warnings.append('Vrste trčanja razlikuju se.')
    a,b = _intent(first), _intent(second)
    if 'undecided' in (a,b):
        warnings.append('Namjena jednog ili oba treninga nije utvrđena.')
    elif a != b:
        warnings.append('Namjene treninga razlikuju se.')
    elif a == 'intervals':
        if not data.get('protocol') or data['protocol'] != prior_data.get('protocol'):
            warnings.append('Nema potvrđenog zajedničkog rasporeda intervala.')
    elif a in ('long','tempo'):
        left, right = structure(first,data), structure(second,prior_data)
        if (not left or len(left)!=len(right) or
                any(x.get('kind')!=y.get('kind') or
                    abs((x.get('targetPace') or x.get('target') or 0)-(y.get('targetPace') or y.get('target') or 0))>5 or
                    any(x.get(k)!=y.get(k) for k in ('startMeters','endMeters'))
                    for x,y in zip(left,right))):
            warnings.append('Nema jednakih potvrđenih blokova treninga.')
    lengths = [_distance(first), _distance(second)]
    if not all(lengths):
        warnings.append('Nedostaje duljina treninga.')
    elif min(lengths) < .8*max(lengths):
        warnings.append('Duljine se razlikuju za više od 20 % duljeg treninga.')
    return warnings


def _reason(a,b,stopped):
    if not a or not b:
        return 'missing'
    if stopped:
        return 'stop'
    if None in (a['pace'],b['pace']):
        return 'pace'
    if None in (a['pulse'],b['pulse']):
        return 'pulse'
    return 'tempo' if abs(a['pace']-b['pace'])>6+1e-9 else None


def half_splits(pair, sections, store):
    """Measure 500 m from original samples. Never halve a kilometre average."""
    from statistics import median
    from .run_sections import _empty, _measure

    def empty(status):
        return dict(status=status,rows=[],matched=0,delta=None)

    if sections is None:
        return empty('missing')
    first,second = pair
    if _task_issues(first,second,store.read(first),store.read(second)):
        return empty('task')
    sources = []
    for r in pair:
        if sensor(r,store.read(r))['status']=='check':
            return empty('sensor')
        source = sections.load(dict(r,id=str(r['id'])))
        if source.get('limited'):
            return empty('limited')
        if not source.get('legs'):
            return empty('missing')
        from .run_archive import measure
        if sensor(r,dict(km=measure(r,source,{'activityId':r['id']},[])))['status']=='check':
            return empty('sensor')
        sources.append(source)
    rows, differences = [], []
    distance = min(r['distanceMeters'] for r in pair)
    for end in range(500,min(int(distance),500000)+1,500):
        values = []
        stopped = False
        for r, source in zip(pair,sources):
            row = _empty(r,500)
            error,_ = _measure(row,source,end-500,500)
            if error and error not in ('sectionAltitude','sectionPulse'):
                values.append(None)
                continue
            section = row['section']
            stopped |= _stopping({'stopped':section.get('stoppedSeconds')})
            pulse = row['avgHeartRate'] if (section.get('pulseCoverage') or 0)>=.9 else None
            raw = dict(pace=row['paceSecondsPerKm'],pulse=pulse)
            values.append({key:_metric(raw,key) for key in raw})
        reason = _reason(*values,stopped)
        delta = None
        if reason is None:
            delta = values[0]['pulse']-values[1]['pulse']
            differences.append(delta)
        rows.append(dict(endMeters=end,reason=reason,delta=delta))
    return dict(status='ok' if rows else 'missing',rows=rows,matched=len(differences),
                delta=median(differences) if len(differences)>=6 else None)


def _compare(first, second, data, prior_data, left, right, checks):
    warnings = _task_issues(first,second,data,prior_data)
    if any(c['status']=='check' for c in checks):
        warnings.append('Prije usporedbe pulsa provjeri upozorenja o mjerenjima.')
    rejected = 'sensor' if any(c['status']=='check' for c in checks) else 'task' if warnings else None
    if left[3] or right[3]:
        warnings.append('Za dio kilometara kadenca je procijenjena udvostručenjem zapisa uz provjeru tempa i duljine koraka.')
    if max(left[0],right[0])>500:
        warnings.append('Prikaz je ograničen na prvih 500 punih kilometara.')
    if abs((date.fromisoformat(first['date'])-date.fromisoformat(second['date'])).days)<3:
        warnings.append('Dio prehrambenih dnevnika zajednički je za oba trčanja.' if first['date']!=second['date']
                        else 'Oba treninga su istog dana i imaju iste prethodne dnevnike.')
    rows, matched = [], []
    for i in range(1,1+min(500,max(left[0],right[0]))):
        a,b = left[1].get(i),right[1].get(i)
        reason = rejected or ('short' if i>min(left[0],right[0]) else _reason(a,b,i in left[2] or i in right[2]))
        comparable = reason is None
        rows.append(dict(km=i,first=a,second=b,comparable=comparable,reason=reason))
        if comparable:
            matched.append((i,a['pulse']-b['pulse']))
    from .run_economy import economy
    report = dict(km=rows, commonKm=min(500, left[0], right[0]), matched=len(matched), lower=sum(v<0 for _,v in matched),
                higher=sum(v>0 for _,v in matched), firstKm=matched[0][0] if matched else None,
                lastKm=matched[-1][0] if matched else None,
                continuous=bool(matched and len(matched)==min(left[0],right[0])),warnings=warnings)
    report['economy'] = economy(report)
    return report


def compare_splits(first, second, data, prior_data):
    a,b = _measurements(first,data), _measurements(second,prior_data)
    return _compare(first,second,data,prior_data,a,b,(_quality(first,a),_quality(second,b)))


def _side(db,run,measurements,check):
    count,splits,_,_,_ = measurements
    first,last = splits.get(1), splits.get(count)
    change = None
    if count>=2 and first and last:
        change = {k:(last[k]-first[k] if None not in (first[k],last[k]) else None) for k in LIMITS}
    end = date.fromisoformat(run['date'])
    diaries = _diaries(db,end-DAY,end)
    food = []
    for offset in (3,2,1):
        day = str(end-offset*DAY)
        record = diaries.get(day,{})
        ready = record.get('entries') and record.get('complete') and not record.get('estimated')
        food.append(dict(day=day,carbs=finite(record.get('carbs')) if ready else None,
                         kcal=finite(record.get('kcal')) if ready else None))
    return dict(day=run['date'],activityId=str(run['id']),intent=_intent(run),km=_distance(run),
                pace=_metric({'pace':run.get('paceSecondsPerKm')},'pace'),
                pulse=_metric({'pulse':run.get('avgHeartRate')},'pulse'),sensor=check,food=food,change=change)


def _watch(run, data, scope):
    """Same identity, ordering and total checks as the watch-lap detail."""
    from .mcp_activity_refresh import bound_record
    from .run_insights_api import _ordered, _unaligned_laps, laps_for
    if not scope:
        return None
    mcp = bound_record(data, scope)
    if 'mcpActivity' in data and not mcp:
        return None
    raw = mcp.get('splits')
    separate = _unaligned_laps(mcp)
    if not raw:
        legacy = data.get('multisport')
        raw = legacy.get('splits') if isinstance(legacy, dict) else None
    elif not separate:
        return None
    aligned = []
    if all((finite(run.get(k)) or 0) > 0 for k in ('distanceMeters', 'durationSeconds')):
        aligned = laps_for(raw, run)
    if aligned and (len(aligned)>1000 or not _ordered(raw)):
        return None
    rows = aligned or separate
    if not rows:
        return None
    return dict(aligned=bool(aligned), rows=[
        dict(meters=r['distanceMeters'], seconds=r['durationSeconds'],
             pace=_metric({'pace':1000*r['durationSeconds']/r['distanceMeters']},'pace') if r['distanceMeters'] else None,
             pulse=_metric({'pulse':r['avgHeartRate']},'pulse')) for r in rows])


def watch_records(core, store, runs):
    from .mcp_rich_passive import verified_scope
    client = getattr(getattr(core, 'garmin_mcp_source', None), 'client', None)
    scope = verified_scope(core, client) if client is not None else None
    if not scope:
        return []
    records = [_watch(run, store.read(run), scope) for run in runs]
    return records if verified_scope(core, client)==scope else []


def watch_km(watch):
    """A single lap must start and finish on the actual kilometre boundaries."""
    result = {}
    if not watch or not watch['aligned']:
        return result
    start = 0.
    for lap in watch['rows']:
        end = start + lap['meters']
        i = round(end/1000)
        if (1 <= i <= 500 and abs(lap['meters']-1000)<=1 and abs(start-(i-1)*1000)<=1
                and abs(end-i*1000)<=1 and lap['pace'] is not None):
            result[i] = dict(pace=lap['pace'], pulse=lap['pulse'])
        start = end
    return result


def _display_km(report, side, run, data, measurements, scope):
    # Never promote means to sensor evidence, use them for economy, or replace
    # duplicate/rejected readings. The existing comparison is already complete.
    missing = {r['km'] for r in report['km'] if r['km']<=measurements[0] and r['km'] not in measurements[1]}
    # A GPS-only wind update creates {km, head, coverage} before the FIT
    # arrives. It supplies no measurements of pace or pulse. Keep duplicates
    # and incomplete sensor records ineligible for substitution.
    missing.update(k['km'] for k in data.get('km', [])
                   if k.keys()=={'km','head','coverage'} and type(k['km']) is int
                   and measurements[1].get(k['km']) is not None)
    if not scope or not missing or (finite(run.get('durationSeconds')) or 0)<=0:
        return
    from .mcp_activity_refresh import bound_record
    from .run_insights_fit import projection
    mcp = bound_record(data, scope)
    fit = {}
    if mcp.get('fitTrace'):
        values = projection(run,mcp,need_bins=False,need_km=True,need_hill=False)[1]
        fit = _measurements(run, {'km':values})[1]
    laps = watch_km(_watch(run, data, scope)) if missing.difference(fit) else {}
    for row in report['km']:
        i = row['km']
        if i not in missing:
            continue
        point = fit.get(i, laps.get(i))
        if not point or point['pace'] is None:
            continue
        prior = row[side]
        if prior and prior['head'] is not None:
            point = dict(point, head=prior['head'])
        row[side] = point
        row[side+'Source'] = 'fit' if i in fit else 'watch'
        if row['first'] and row['second'] and row['reason']=='missing':
            row['reason'] = 'supplemental'


def duel(db, first, second, store, *, mcp_scope=None):
    if str(first['id'])==str(second['id']):
        raise ValueError('Odaberi dva različita treninga.')
    data, prior_data = store.read(first), store.read(second)
    a,b = _measurements(first,data), _measurements(second,prior_data)
    checks = _quality(first,a),_quality(second,b)
    result = dict(ok=True,first=_side(db,first,a,checks[0]),second=_side(db,second,b,checks[1]),
                  **_compare(first,second,data,prior_data,a,b,checks))
    _display_km(result, 'first', first, data, a, mcp_scope)
    _display_km(result, 'second', second, prior_data, b, mcp_scope)
    if not any(check['status'] == 'check' for check in checks):
        from .run_flexible_comparison import phase_comparison
        phases = phase_comparison(first,second,data,prior_data,mcp_scope)
        if phases:
            result['phaseComparison'] = phases
    return result
