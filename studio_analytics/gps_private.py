"""Private, bounded, owner-bound GPS storage. No transport or browser access."""
from datetime import datetime, date, timezone
from hashlib import sha256
import gzip
import io
import json
import os
from pathlib import Path
import tempfile

from studio_analytics import period_archive_retention as retention
from studio_analytics import mcp_gps_companion_contract as contract

MAX_BYTES=64*1024*1024


def _encode(obj):
    return json.dumps(obj,separators=(',',':'),sort_keys=True,allow_nan=False).encode()


def folder(db,scope,root=None):
    root=retention._plain(retention.root() if root is None else Path(root))
    if (not isinstance(scope,tuple) or len(scope)!=2 or scope[0]!=retention._ref(db)
            or retention.checked_bound_scope(root,db,{'account':scope[1]})!=scope):
        raise ValueError('GPS archive not bound')
    return retention._plain(root/'activity-gps-v1'/sha256(_encode(scope)).hexdigest())


def path_for(db,scope,activity,root=None):
    key=sha256(contract.identity(activity).encode()).hexdigest()
    return retention._plain(folder(db,scope,root)/(key+'.json.gz'))


def validate_points(points,day):
    if not isinstance(points,list) or not 1<=len(points)<=contract.MAX_POINTS:
        raise ValueError('GPS count')
    prev=None
    for p in points:
        if not isinstance(p,list) or len(p)!=3 or not contract.coordinate(p[1],p[2]):
            raise ValueError('GPS pair')
        t=p[0]
        if (type(t) not in (int,float) or not 315532800000<=t<4102444800000
                or int(t)!=t or prev is not None and t<prev):
            raise ValueError('GPS time')
        prev=t
    first=datetime.fromtimestamp(points[0][0]/1000,timezone.utc).date()
    if not -1<=(first-date.fromisoformat(day)).days<=7:
        raise ValueError('GPS day mismatch')


def _validate(data,scope,activity,day):
    if (not isinstance(data,dict) or data.get('v')!=1 or data.get('scope')!=list(scope)
        or data.get('id')!=contract.identity(activity) or data.get('date')!=day
        or date.fromisoformat(day).isoformat()!=day or data.get('source')!='garmin-mcp'
        or type(data.get('count')) is not int or data['count']!=len(data.get('points',[]))
        or set(data)!={'v','scope','id','date','source','state','reason','count','points'}):
        raise ValueError('Invalid GPS metadata')
    if data['state']=='recorded' and data['reason']=='full_resolution':
        validate_points(data['points'],day)
    elif data['state']!='no_gps' or data['points']!=[] or data['reason'] not in ('no_polyline','empty_polyline'):
        raise ValueError('Invalid GPS absence')


def read(db,scope,activity,day,*,root=None):
    path=path_for(db,scope,activity,root)
    try:blob=retention._get(path,MAX_BYTES)
    except FileNotFoundError:return None
    with gzip.GzipFile(fileobj=io.BytesIO(blob),mode='rb') as f:
        content=f.read(MAX_BYTES+1)
    if len(content)>MAX_BYTES:raise ValueError('Oversize GPS file')
    digest,sep,raw=content.partition(b'\n')
    if not sep or sha256(raw).hexdigest().encode()!=digest:raise ValueError('GPS checksum')
    data=json.loads(raw)
    _validate(data,scope,activity,day)
    return data


def save(db,scope,activity,day,points,reason,current,*,root=None):
    dest=path_for(db,scope,activity,root)
    state='recorded' if points else 'no_gps'
    record=dict(v=1,scope=list(scope),id=contract.identity(activity),date=day,source='garmin-mcp',
                state=state,reason=reason,count=len(points),points=points)
    _validate(record,scope,activity,day)
    raw=_encode(record)
    if len(raw)+65>MAX_BYTES:raise ValueError('Oversize GPS')
    packed=gzip.compress(sha256(raw).hexdigest().encode()+b'\n'+raw,compresslevel=3,mtime=0)
    if len(packed)>MAX_BYTES:raise ValueError('Oversize compressed GPS')
    if current()!=scope:raise ValueError('Retired GPS producer')
    base=retention.root() if root is None else Path(root)
    with retention._lock(base):
        old=read(db,scope,activity,day,root=root)
        if old and (old['state']=='recorded' or not points):return old
        dest.parent.mkdir(parents=True,exist_ok=True)
        retention._plain(dest)
        tmp=None
        try:
            with tempfile.NamedTemporaryFile(dir=dest.parent,prefix='.gps-',suffix='.tmp',delete=False) as f:
                tmp=Path(f.name);f.write(packed);f.flush();os.fsync(f.fileno())
            if current()!=scope or path_for(db,scope,activity,root)!=dest:raise ValueError('GPS binding changed')
            os.replace(tmp,dest)
        finally:
            if tmp is not None:tmp.unlink(missing_ok=True)
        saved=read(db,scope,activity,day,root=root)
        if saved!=record:raise ValueError('GPS verification failed')
        return saved


def collect(read_page,activity):
    aid=contract.identity(activity)
    points=[];total=None;token=None;owner=None
    for _ in range((contract.MAX_POINTS+contract.PAGE-1)//contract.PAGE):
        args={'activity_id':aid}
        if token is not None:args.update(offset=len(points),token=token)
        data=read_page(args)
        if (not isinstance(data,dict) or data.get('contract')!=contract.CONTRACT or data.get('requestedActivityId')!=aid
                or token is not None and owner!=data.get('profileId')):
            raise ValueError('Unverified GPS response')
        owner=data.get('profileId')
        state=data.get('state')
        if state in ('empty','unavailable','mismatch','not_found'):
            if points or 'points' in data:raise ValueError('Truncated GPS response')
            return state,[]
        batch=data.get('points')
        if (state not in ('partial','complete') or type(data.get('offset')) is not int or data['offset']!=len(points)
                or type(data.get('count')) is not int or not 1<=data['count']<=contract.MAX_POINTS
                or total is not None and data['count']!=total or not isinstance(batch,list)
                or not 1<=len(batch)<=contract.PAGE):
            raise ValueError('Invalid GPS page')
        total=data['count'];points.extend(batch)
        if state=='complete':
            if len(points)!=total or 'token' in data:raise ValueError('Incomplete GPS track')
            return state,points
        token=data.get('token')
        if (not isinstance(token,str) or not contract.TOKEN.fullmatch(token) or len(points)>=total
                or len(batch)!=contract.PAGE):raise ValueError('Invalid GPS continuation')
    raise ValueError('Excess GPS pages')


class TrackQueue:
    """Pending IDs belong to one Studio account and outlive the recent-details window.

    The existing activity cadence admits every remote call. Only one owner of
    that queue runs at a time. A crash after save is recovered by the local
    record check before another reservation.
    """
    NAME = 'gps-pending.json'
    HINTS = ('track', 'position', 'unknown')
    REVIEW_LIMIT = 100

    def __init__(self, db, scope):
        from .run_queue import read_state
        self.db, self.scope = db, scope
        self.directory = folder(db, scope)
        retention._plain(self.directory / self.NAME)
        state = read_state(self.directory, self.NAME)
        self.offset = state.get('offset', 0)
        self.pending = state.get('pending', {})
        self.review = state.get('review', 0)
        self.review_at = state.get('reviewAt', 0)
        if (type(self.offset) is not int or not 0 <= self.offset <= 100000
                or type(self.review) is not int or not 0 <= self.review <= 100000
                or type(self.review_at) not in (int, float) or not 0 <= self.review_at < 2**53
                or not isinstance(self.pending, dict)
                or state and state.get('scope') != list(scope)):
            raise ValueError('Invalid GPS queue')
        for aid, (day, hint, due) in self.pending.items():
            if (contract.identity(aid) != aid or date.fromisoformat(day).isoformat() != day
                    or hint not in self.HINTS or type(due) not in (int, float) or not 0 <= due < 2**53):
                raise ValueError('Invalid GPS request')

    def _commit(self, current):
        from .run_queue import save_state
        if current() != self.scope or folder(self.db, self.scope) != self.directory:
            raise ValueError('GPS binding changed')
        self.directory.mkdir(parents=True, exist_ok=True)
        save_state(self.directory, self.NAME, dict(scope=list(self.scope), offset=self.offset, pending=self.pending,
                                                   review=self.review, reviewAt=self.review_at))

    def _covered(self, aid, day, hint):
        data = read(self.db, self.scope, aid, day)
        # A stronger positive flag can arrive after Garmin processes an upload.
        return data is not None and (data['state'] == 'recorded' or hint in ('absent', 'unknown')
                                     or hint == 'position' and data['reason'] == 'empty_polyline')

    def discover(self, rows, limit, current, now, reviewing=False, *, head=False):
        # Keep the GPS projection independent of sport, duration and the
        # two-day SQLite insert filter. Continue past a burst of new uploads.
        previous = bool(self.pending) or next(self.directory.glob('*.json.gz'), None) is not None
        overlap = False
        changed = False
        for aid, (day, hint) in rows.items():
            prior = self.pending.get(aid)
            if self._covered(aid, day, hint):
                overlap = True
                if prior:
                    del self.pending[aid]
                    changed = True
                continue
            if hint == 'absent':
                save(self.db, self.scope, aid, day, [], 'no_polyline', current)
                if prior:
                    del self.pending[aid]
                    changed = True
            else:
                item = [day, hint, prior[2] if prior else 0]
                if prior != item:
                    self.pending[aid] = item
                    changed = True
        if reviewing:
            # Late imports are sorted by activity date. Review only when
            # recent activities have no outstanding detail requests.
            self.review = self.review + self.REVIEW_LIMIT if len(rows) == self.REVIEW_LIMIT else limit
            self.review_at = now + 3600
            self._commit(current)
            return
        if not self.offset and not self.review and len(rows) == limit:
            self.review = limit
            self.review_at = now + 3600
            changed = True
        offset = self.offset + limit if previous and not overlap and len(rows) == limit else 0
        if head and self.offset:
            # Refreshing page zero must not advance or lose the next page.
            offset = self.offset
        if changed or self.offset != offset:
            self.offset = offset
            self._commit(current)

    def next_due(self, now, current, *, only=None):
        selected = None
        changed = False
        for aid, (day, hint, due) in sorted(self.pending.items(), key=lambda pair: pair[1][2]):
            if due > now:
                break
            if only is not None and aid != only:
                continue
            if self._covered(aid, day, hint):
                del self.pending[aid]
                changed = True
                continue
            selected = dict(id=aid, date=day, hint=hint)
            break
        if changed:
            self._commit(current)
        return selected

    def reserve(self, aid, retry_at, current):
        self.pending[aid][2] = retry_at
        self._commit(current)

    def finish(self, aid, response, current):
        day, hint, _ = self.pending[aid]
        state, points = response
        if state == 'complete':
            validate_points(points, day)
            reason = 'full_resolution'
        elif state == 'empty' and hint != 'track':
            reason = 'empty_polyline'
        else:
            return None
        record = save(self.db, self.scope, aid, day, points, reason, current)
        del self.pending[aid]
        self._commit(current)
        return record
