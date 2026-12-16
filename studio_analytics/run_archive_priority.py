"""Local queue priorities. Never use a pulse difference to select a weather request."""
from datetime import date, timedelta

from fastapi import HTTPException

from .health import finite
from .run_duel import sensor
from .run_patterns import headwind, measure_work, pulse_quality, same_task, valid_pair


def recovery_coverage(data):
    """Count one checkpoint per work lap, excluding float laps and short pauses.

    Only legacy omissions can merit a re-read. Known gaps, ambiguous pauses,
    or inadequate HR samples cannot be repaired by downloading the same track.
    """
    have = total = 0
    retry = False
    if data.get('protocol'):
        for lap in data.get('work', []):
            if lap.get('number') in data.get('easy', []):
                continue
            seconds = finite(lap.get('floatSeconds') or lap.get('rest'))
            if seconds is None or seconds < 30:
                continue
            total += 1
            key = 'drop60' if seconds >= 60 else 'drop30'
            # A reliable 30 s reading still counts if the last sample falls
            # just before 60 s. Never substitute it in the 60 s comparison.
            drops = [finite(lap.get('drop30'))]
            if seconds>=60:
                drops.append(finite(lap.get('drop60')))
            if (lap.get('restKind') in ('active', 'still') and lap.get('restReason') != 'gap'
                    and any(v is not None and abs(v)<=200 for v in drops)):
                have += 1
            if lap.get('restReason') is None and (key not in lap or 'restKind' not in lap):
                retry = True
    return have, total, retry


def _anchors(core, rows):
    latest = next((r for r in rows if r['plan']['intent']!='undecided'), None)
    if getattr(core, 'ARCHIVE_PATH', None) and getattr(core, 'ROOT', None):
        from .run_monitor import active_watches
        try:
            watched = {(str(w.day),w.activityId) for w in active_watches(core) if w.key in ('temp','head')}
        except (HTTPException,OSError,ValueError):
            # A damaged optional setting must not block unrelated archive work.
            watched = set()
        anchors = [r for r in rows if (r['date'],str(r['id'])) in watched and r['plan']['intent']!='undecided']
        if anchors:
            return 'monitor', anchors
    return ('latest', [latest]) if latest else ('none', [])


def _partners(group, archive, loads):
    """Estimate potential only. Actual pairing also requires an observed weather difference."""
    eligible = []
    for r in group:
        data = archive[r['id']]
        if r['plan']['intent']=='intervals':
            pace, pulse = measure_work(data)
        else:
            pace, pulse = r.get('paceSecondsPerKm'),r.get('avgHeartRate')
        load = loads.get(str(date.fromisoformat(r['date'])-timedelta(days=1)),{}).get('load')
        if not valid_pair(pace,pulse) or load is None:
            continue
        quality = pulse_quality(data,r['distanceMeters'])
        if quality['measured']<.9*quality['expected'] or sensor(r,data)['status']=='check':
            continue
        eligible.append((r, pace, load))
    for a,x,p in eligible:
        for b,y,q in eligible:
            if a['date']!=b['date'] and abs(x-y)<=6+1e-9 and abs(p-q)<=30+1e-9:
                yield a,b


def choose(core, archive, rows, loads, cutoff, jobs):
    """All inputs are local. Group by task and count any calendar date only once."""
    rows = sorted(rows,key=lambda r:r['date'],reverse=True)
    focus, anchors = _anchors(core,rows)
    comparison = set()
    near = set()
    potential = set()
    with_partner = set()
    known_t = set()
    known_w = set()
    latest = rows[0] if rows else None
    for anchor in anchors:
        data = archive[anchor['id']]
        group = []
        dates = set()
        # Choose the closest distance before looking at availability or weather.
        for r in sorted(rows,key=lambda r:abs(r['distanceMeters']-anchor['distanceMeters'])):
            day = r['date']
            if day==anchor['date'] or day in dates or day<cutoff:
                continue
            old = archive[r['id']]
            if not same_task(anchor,r,data,old,prior_only=focus=='latest'):
                continue
            if anchor['plan']['intent']=='intervals' and (not data.get('protocol') or old.get('protocol')!=data['protocol']):
                continue
            comparison.add(r['id'])
            pace,reference = r.get('paceSecondsPerKm'),anchor.get('paceSecondsPerKm')
            if None not in (pace,reference) and abs(pace-reference)<=6+1e-9:
                near.add(r['id'])
            dates.add(day)
            group.append(r)
            if old.get('temperature') is not None:
                known_t.add(r['id'])
            if headwind(old,r['distanceMeters']/1000) is not None:
                known_w.add(r['id'])
        for a,b in _partners(group,archive,loads):
            if a['id'] not in known_t or a['id'] not in known_w:
                potential.add(a['id'])
                if (b['id'] in known_t and a['id'] not in known_t or
                        b['id'] in known_w and a['id'] not in known_w):
                    with_partner.add(a['id'])

    def rank(job):
        row,key = job
        identity = row['id']
        if row is latest and (focus!='monitor' or not key.startswith('wind:')):
            return 7, 'anchor'
        if identity in with_partner:
            return 6, 'pair'
        if identity in potential:
            return 5, 'pair'
        if row['plan']['intent']=='intervals' and not key.startswith('wind:'):
            return 4, 'intervals'
        if identity in near:
            return 3, 'comparable'
        if identity in comparison:
            return 2, 'comparable'
        return (0 if key.startswith('wind:') else 1), 'recent'

    def count(ids):
        return len({r['date'] for r in rows if r['id'] in ids})

    candidate = max(jobs,key=lambda j:(rank(j)[0],j[0]['date']),default=None)
    plan = dict(focus=focus, comparable=count(comparison), temperature=count(known_t), wind=count(known_w),
                pairCandidates=count(potential), next=None, reason=None)
    if candidate:
        row,key = candidate
        plan['next'] = ('weather' if key.startswith('wind:') else
                        'intervals' if row['plan']['intent']=='intervals' else 'metrics')
        plan['reason'] = rank(candidate)[1]
    return candidate,plan
