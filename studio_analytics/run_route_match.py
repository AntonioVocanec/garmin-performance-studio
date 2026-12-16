"""Find shared, directed paths in two transient Garmin traces. No acquisition or persistence."""
from collections import defaultdict
from dataclasses import dataclass
from itertools import product
from math import ceil, cos, dist, floor, sin, sumprod
from statistics import median

from .health import finite
from .run_duel import _metric, _task_issues, sensor
from .run_progression import _kind, _wind_series
from .run_section_sources import OUTDOOR
from .run_sections import MIN_LENGTH, _empty, _identity, _measure, _sample, plan_blocks

STEP = 10
RADIUS = 15
NEIGHBOURS = tuple(product((-1, 0, 1), repeat=3))
AMBIGUOUS = -1


@dataclass(slots=True, repr=False)
class _Fix:
    start: int
    part: int
    position: tuple
    direction: tuple


def _positions(legs, start, end):
    """Only sample complete 10 m cells inside one uninterrupted recording."""
    at = start
    points = []
    for leg in legs:
        while at+STEP <= end and at+STEP/2 < leg.offset+leg.meters:
            lat, lon = _sample(leg, at+STEP/2)
            # Earth-centred coordinates keep distances local at the dateline too.
            r = 6371008.8
            points.append((r*cos(lat)*cos(lon), r*cos(lat)*sin(lon), r*sin(lat)))
            at += STEP
    return points


def _trace(legs):
    """Smooth direction over up to 40 m, never across missing samples or a pause."""
    fixes = []
    left = 0
    for i, leg in enumerate(legs):
        end = leg.offset+leg.meters
        if i+1 < len(legs):
            following = legs[i+1]
            if abs(end-following.offset) < 1e-6 and abs(leg.end-following.start) < 1e-5:
                continue
        start = STEP*ceil(legs[left].offset/STEP)
        if end-start >= 3*STEP:
            points = _positions(legs[left:i+1], start, end)
            for n, point in enumerate(points):
                a, b = points[max(0,n-2)], points[min(n+2,len(points)-1)]
                length = dist(a,b)
                if length >= STEP:
                    direction = tuple((y-x)/length for x,y in zip(a,b))
                    fixes.append(_Fix(start+n*STEP, left, point, direction))
        left = i+1
    return fixes


def _cell(fix):
    return tuple(floor(x/RADIUS) for x in fix.position)


def _nearest(points, other):
    """Reject multiple same-direction passes, even if one is a little nearer."""
    grid = defaultdict(list)
    for j, fix in enumerate(other):
        grid[_cell(fix)].append(j)
    for point in points:
        x,y,z = _cell(point)
        hits = []
        for dx,dy,dz in NEIGHBOURS:
            indices = grid.get((x+dx,y+dy,z+dz), ())
            if len(indices) > 64:  # Bound work on repeated laps in a small area.
                yield AMBIGUOUS
                break
            for j in indices:
                candidate = other[j]
                distance = dist(point.position, candidate.position)
                if distance <= RADIUS and sumprod(point.direction,candidate.direction) >= .65:
                    hits.append((distance, j))
        else:
            if not hits:
                yield None
            elif max(other[j].start for _,j in hits)-min(other[j].start for _,j in hits) > 50:
                yield AMBIGUOUS
            else:
                yield min(hits)[1]


def _spans(a,b):
    """Reciprocal anchors may skip a noisy cell, never a trace break or another lap."""
    forward, reverse = list(_nearest(a,b)), list(_nearest(b,a))
    groups = []
    for i,j in enumerate(forward):
        if j is None or j == AMBIGUOUS or reverse[j] != i:
            continue
        if groups:
            p,q = groups[-1][-1]
            if (a[p].part == a[i].part and b[q].part == b[j].part
                    and a[i].start-a[p].start <= 3*STEP and 0 < b[j].start-b[q].start <= 3*STEP
                    and AMBIGUOUS not in forward[p+1:i] and AMBIGUOUS not in reverse[q+1:j]):
                groups[-1].append((i,j))
                continue
        groups.append([(i,j)])
    spans = []
    for group in groups:
        p,q = group[0]
        i,j = group[-1]
        x,y = a[p].start,b[q].start
        m,n = a[i].start+STEP-x,b[j].start+STEP-y
        if min(m,n) < MIN_LENGTH or abs(m-n) > .03*max(m,n):
            continue
        if len(group)*STEP < .8*max(m,n):
            continue
        if median(dist(a[u].position,b[v].position) for u,v in group) <= 10:
            spans.append(((x,m),(y,n)))
    return spans, AMBIGUOUS in forward or AMBIGUOUS in reverse


def _wind(source, data, start, end):
    values = _wind_series(source, [(start,end,False)])
    if values and values[0] is not None:
        return _metric({'head':values[0]},'head')
    exact = source.get('_intervalWeather',{}).get((start,end))
    if exact and _metric(exact,'head') is not None:
        return _metric(exact,'head')
    # Never use the wind of a whole km for an arbitrary fraction of it.
    if start%1000 or end%1000:
        return None
    km = {}
    for row in data.get('km',[]):
        index = row.get('km')
        km[index] = _metric(row,'head') if index not in km else None
    heads = [km.get(i) for i in range(1+start//1000,1+end//1000)]
    if heads and None not in heads:
        return sum(heads)/len(heads)
    return None


def _side(run, source, data, span):
    start, length = span
    end = start+length
    row = _empty(run,length)
    _measure(row,source,start,length)
    section = row['section']
    role = _kind(plan_blocks(dict(blocks=run['plan'].get('blocks') or data.get('blocks'))),start,end)
    values = dict(startMeters=start, endMeters=end, pace=row['paceSecondsPerKm'],
                  pulse=row['avgHeartRate'], ascent=row['elevationGain'],
                  head=_wind(source,data,start,end), stopped=section['stoppedSeconds'])
    for key in ('pace','pulse'):
        values[key] = _metric(values,key)
    return values, section['profile'], role


def _segment(runs, sources, records, spans, issues):
    (a,p,x),(b,q,y) = (_side(*args) for args in zip(runs,sources,records,spans))
    warnings = list(issues)
    length = min(span[1] for span in spans)
    if x != y or x == 'mixed' or (x == 'distance' and runs[0]['plan'].get('intent') in ('intervals','tempo','long')):
        warnings.append('Na tim dijelovima trase nije potvrđen isti zadatak u planu.')
    if abs(a['startMeters']-b['startMeters']) >= 1000:
        warnings.append('Prije dionice na jednom je treningu prijeđen barem kilometar više.')
    if any(v[k] is None for v in (a,b) for k in ('pace','pulse','stopped')):
        warnings.append('Nema dovoljno pouzdanih mjerenja tempa ili pulsa na dionici.')
    elif abs(a['pace']-b['pace']) > 6:
        warnings.append('Tempo se razlikuje za više od 6 s/km.')
    if any((v['stopped'] or 0) > 5 for v in (a,b)):
        warnings.append('Na dionici je zabilježeno više od 5 s stajanja.')
    if not p or not q or None in (a['ascent'],b['ascent']):
        warnings.append('Nema dovoljno podataka o visini za provjeru profila.')
    elif any(abs(u-v)>1+1e-8 for u,v in zip(p,q)):
        warnings.append('Nagib barem jedne četvrtine razlikuje se za više od jednog postotnog boda.')
    elif abs(a['ascent']/spans[0][1]-b['ascent']/spans[1][1]) > .003+1e-8:
        warnings.append('Uspon se razlikuje za više od 3 m/km.')
    if None in (a['head'],b['head']):
        warnings.append('Nedostaje procjena vjetra za jednu ili obje dionice.')
    elif abs(a['head']-b['head']) > 3:
        warnings.append('Procjene vjetra u smjeru trčanja razlikuju se za više od 3 km/h.')
    return dict(first=a,second=b,lengthMeters=length,comparable=not warnings,warnings=warnings)


def supported(run):
    return run.get('type') in OUTDOOR and 0 < (finite(run.get('distanceMeters')) or 0) <= 500000


def match_route(first, second, reader, store=None):
    """Only public measurement fields leave this function, never tracks or plan content."""
    def empty(status, message):
        return dict(status=status,segments=[],warnings=[message])

    runs = []
    for run in (first,second):
        if not supported(run):
            return empty('unsupported','Potrebna su dva trčanja na otvorenom s poznatom udaljenošću do 500 km.')
        runs.append(dict(run, id=str(run['id']), plan=run.get('plan') or dict(intent=run.get('intent'))))
    if runs[0]['id'] == runs[1]['id']:
        return empty('unsupported','Odaberi dva različita treninga.')
    sources = [reader.cached(r) if reader else None for r in runs]
    if any(not s or not s.get('legs') or s.get('identity') != _identity(r)
           for r,s in zip(runs,sources)):
        return empty('missing','Za provjeru su potrebna oba važeća GPS traga. Prosjeci kilometara nisu dovoljni.')
    spans, ambiguous = _spans(*(_trace(s['legs']) for s in sources))
    repeated = 'Izostavljeni su dijelovi s više mogućih prolazaka u istom smjeru.'
    if not spans:
        if ambiguous:
            return empty('ambiguous',repeated)
        return empty('none','Nije pronađen neprekinut zajednički dio trase od barem 1 km u istom smjeru.')
    records = [store.read(r) if store else {} for r in runs]
    issues = _task_issues(*runs,*records)
    if any(sensor(r,d)['status']=='check' for r,d in zip(runs,records)):
        issues.append('Prije usporedbe provjeri upozorenja o mjerenju pulsa i tempa.')
    segments = [_segment(runs,sources,records,span,issues) for span in spans]
    return dict(status='ready',segments=segments,warnings=[repeated] if ambiguous else [])
