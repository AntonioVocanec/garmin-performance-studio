"""Versioned local derivatives. Never persist tracks, raw Garmin responses or plan text."""
from collections import defaultdict
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
from statistics import median
from threading import RLock

from .activity_quality import columns, converter
from .health import finite
from .run_conditions import MIN_COVERAGE
from .run_purpose import _save
from .run_sections import _empty, _measure

VERSION = 1
LOCK = RLock()
DYNAMICS = {'cadence':(40,300), 'strideLength':(.1,4), 'power':(0,2000), 'groundContactTime':(40,800)}


def identity(run):
    return [str(run['id']),str(run['date'])[:10],run.get('type'),
            *[round(v,2) if (v:=finite(run.get(k))) is not None else None
              for k in ('distanceMeters','durationSeconds')]]


def dynamics(chart):
    _, fields = columns(chart)
    factors = {k:converter(k, fields[k]) for k in (*DYNAMICS,'distance')}
    if not factors['distance']:
        return {}
    samples = defaultdict(lambda:defaultdict(list))
    for item in chart.get('activityDetailMetrics') or []:
        raw = item.get('metrics') if isinstance(item,dict) else None
        if not isinstance(raw,list):
            continue
        def value(key):
            if factors[key] and fields[key][0]<len(raw):
                v = finite(raw[fields[key][0]])
                if v is not None:
                    return v*factors[key]
        m = value('distance')
        if m is None or not 0<m<=500000:
            continue
        bucket = samples[int((m-1e-6)//1000)+1]
        bucket['samples'].append(1)
        for k,(lo,hi) in DYNAMICS.items():
            n = value(k)
            if n is not None and lo<=n<=hi:
                bucket[k].append(n)
    return {km:{k:round(median(v),3) for k,v in group.items()
                if k in DYNAMICS and len(v)>=max(5,.8*len(group['samples']))}
            for km,group in samples.items()}


def measure(run, source, chart, segments):
    if not source.get('legs') or str(chart.get('activityId'))!=str(run['id']):
        return []
    motion = dynamics(chart)
    wind = {s['km']:s.get('head') for s in segments if (s.get('coverage') or 0)>=MIN_COVERAGE}
    rows = []
    legs = source['legs']
    idx = 0
    for km in range(1,1+min(500,int((run.get('distanceMeters') or 0)//1000))):
        row = _empty(run,1000)
        issue,_ = _measure(row,source,(km-1)*1000,1000)
        if issue and issue not in ('sectionAltitude','sectionPulse'):
            continue
        s = row['section']
        while idx<len(legs) and legs[idx].offset+legs[idx].meters < km*1000-.01:
            idx+=1
        elapsed = None
        if idx<len(legs) and source.get('start') is not None:
            leg=legs[idx]
            if leg.offset<=km*1000 and leg.meters>0:
                elapsed=round(leg.start-source['start']+(leg.end-leg.start)*min(1,(km*1000-leg.offset)/leg.meters),1)
        rows.append(dict(km=km,elapsed=elapsed,pace=row['paceSecondsPerKm'],pulse=row['avgHeartRate'],
                         moving=s['movingPace'],stopped=s['stoppedSeconds'],ascent=row['elevationGain'],
                         coverage=s['coverage'],pulseCoverage=s['pulseCoverage'],head=wind.get(km),
                         **motion.get(km,{})))
    return rows


class LocalRuns:
    def __init__(self, path):
        self.folder = Path(str(path)+'-run-data') if path and str(path)!=':memory:' else None

    def path(self,run,kind):
        if not self.folder or self.folder.is_symlink():
            raise OSError('storage')
        token=sha256(json.dumps(identity(run)[:2]).encode()).hexdigest()
        return self.folder/(token+'.'+kind+'.json')

    def read(self,run,kind='metrics'):
        try:
            path=self.path(run,kind)
            if path.is_symlink():
                raise OSError('storage')
            wrapper=json.loads(path.read_bytes())
            if wrapper['version']!=VERSION:
                raise ValueError('version')
            record=wrapper['choices']
            if record['identity']!=identity(run):
                if kind=='metrics':
                    return {}
                raise ValueError('changed')
            return record
        except FileNotFoundError:
            return {}
        except (KeyError,TypeError,OSError,ValueError):
            if kind=='metrics':
                return {}
            raise ValueError('storage') from None

    def write(self,run,kind,record):
        path=self.path(run,kind)
        self.folder.mkdir(exist_ok=True)
        if path.is_symlink():
            raise OSError('storage')
        record.update(identity=identity(run),updated=datetime.now(timezone.utc).isoformat())
        _save(path,record)

    def update(self,run,**fields):
        with LOCK:
            old=self.read(run)
            if 'km' in fields:
                existing={k['km']:k for k in old.get('km',[])}
                for row in fields['km']:
                    before=existing.get(row['km'],{})
                    existing[row['km']]={**before,**{k:v for k,v in row.items() if v is not None or k not in before}}
                fields['km']=[existing[i] for i in sorted(existing)]
            if all(old.get(k)==v for k,v in fields.items()):
                return
            self.write(run,'metrics',{**old,**fields})

    def track(self,run,source,chart,segments=()):
        try:
            rows=measure(run,source,chart,segments)
            if rows:
                self.update(run,km=rows,elapsed=source.get('duration'))
        except (OSError,ValueError,TypeError,IndexError,KeyError,OverflowError):
            # An optional cache must not break the original detail view.
            return

    def weather(self,run,weather):
        # Only derived values from a complete hourly model, never location or track.
        if not weather or weather.get('status')!='available':
            return
        t,h=finite(weather.get('temp')),finite(weather.get('humidity'))
        if t is not None and h is not None and -90<=t<=65 and 0<=h<=100:
            try:
                self.update(run,temperature=t,humidity=h)
            except (OSError,ValueError):
                return

    def wind(self,run,source,values):
        """Keep only projected km averages, never raw locations or track samples."""
        from .run_progression import _wind_series
        if not values:
            return
        with LOCK:
            km=[r['km'] for r in self.read(run).get('km',[]) if r.get('head') is None]
            spans=[((n-1)*1000,n*1000,False) for n in km]
            heads=_wind_series(dict(source,_progressionWind=values),spans)
            rows=[dict(km=n,head=round(head,2)) for n,head in zip(km,heads) if head is not None]
            if rows:
                self.update(run,km=rows)

    @staticmethod
    def measured(actual):
        return [{k:b.get(k) for k in ('kind','startMeters','endMeters','seconds')} for b in actual]

    def review(self,run,data):
        fields={}
        actual=data.get('actual') or []
        blocks=data.get('plan') or (actual if len(actual)>1 else [])
        if blocks:
            fields['blocks']=[{k:b.get(k) for k in ('kind','startMeters','endMeters','targetPace')} for b in blocks]
        # 'blocks' can come from the plan. Preserve the measured sequence separately.
        if data.get('sourceStatus') in ('totals','identity','none') or data.get('state')=='mismatch':
            fields['actualBlocks']=[]
        elif actual and data.get('sourceStatus')=='ready':
            fields['actualBlocks']=self.measured(actual)
        series=data.get('series')
        if data.get('state')=='mismatch' or series and series.get('planState')=='mismatch':
            fields.update(protocol=None,work=[],easy=[],steps=[])
        elif series and series.get('protocol') and series.get('chartState')=='ready' and series.get('planState')=='ready':
            # Only fully identified plans qualify for a cross-session comparison.
            fields['protocol']=(sha256(json.dumps(series['protocol']).encode()).hexdigest()
                                if series.get('planState')=='ready' else None)
            # Keep only resolved roles and numeric targets, never plan text or samples.
            fields['steps']=[[r['kind'],r.get('unit'),r.get('planned'),r.get('target')] for r in actual]
            fields['work']=[{k:w.get(k) for k in ('number','seconds','meters','pace','pulse','target','unit','planned',
                 'rest','floatSeconds','restKind','restReason','drop30','drop60','drop90',*DYNAMICS,'startHR','hr30','hr60','endHR','drop','pulseCoverage')} for w in series['work']]
            from .run_repeats import easier_numbers
            fields['easy']=easier_numbers(fields['work'],series.get('links',[]))
        if fields:
            try:
                self.update(run,**fields)
            except (OSError,ValueError):
                return

    def replace_events(self,run,previous,events):
        with LOCK:
            old=self.read(run,'fuel')
            if old.get('events',[])==events:
                return old
            if old.get('revision',0)!=previous:
                raise RuntimeError('conflict')
            data=dict(revision=previous+1,events=events)
            self.write(run,'fuel',data)
            return data
