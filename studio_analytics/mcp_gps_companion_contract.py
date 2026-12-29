"""Read-only, account-checked GPS hints and exact Garmin track points.

One call to the existing MCP client's activities list or full resolution
polyline. Only local continuations may consume the opaque single-use cursor.
"""
import json
import re
import secrets
import time
from threading import RLock

CATALOGUE = 'get_studio_gps_catalogue'
TRACK = 'get_studio_activity_gps'
CONTRACT = 'studio-gps-v1'
PAGE = 8000
MAX_POINTS = 500000
TOKEN = re.compile(r'[A-Za-z0-9_-]{32}\Z')


def identity(value):
    if type(value) not in (str,int) or not re.fullmatch('[1-9][0-9]{0,19}',str(value)):
        raise ValueError('Invalid identity')
    return str(value)


def coordinate(lat,lon):
    return (type(lat) in (int,float) and type(lon) in (int,float) and
            -90 <= lat <= 90 and -180 <= lon <= 180 and (lat != 0 or lon != 0))


def _identity(client):
    val=getattr(client,'profile_id',None)
    return (identity(val) if val is not None else None,getattr(client,'display_name',None))


def _bound(client,owner,raw):
    if _identity(client)!=owner:raise RuntimeError('403 changed account')
    seen={owner[0]} if owner[0] else set()
    for row in raw if isinstance(raw,list) else [raw]:
        if not isinstance(row,dict):raise ValueError('Unverified GPS response')
        for key in ('ownerId','userProfilePK','userProfilePk','userProfileId','profileId'):
            if row.get(key) is not None:
                try:seen.add(identity(row[key]))
                except ValueError:raise RuntimeError('403 invalid account') from None
    if len(seen)>1:raise RuntimeError('403 conflicting account')
    return {'profileId':seen.pop()} if seen else {}


def gps_hint(row):
    # Never infer absence from the sport, distance, or missing coordinates.
    if row.get('hasPolyline') is True:
        return 'track'
    if any(coordinate(row.get(part+'Latitude'),row.get(part+'Longitude')) for part in ('start','end')):
        return 'position'
    if row.get('hasPolyline') is False:
        return 'absent'
    return 'unknown'


def catalogue(client,start,limit):
    if type(start) is not int or not 0<=start<=100000 or type(limit) is not int or not 1<=limit<=100:
        raise ValueError('Invalid GPS page')
    owner=_identity(client)
    raw=client.get_activities(start,limit)
    if not isinstance(raw,list) or len(raw)>limit:raise ValueError('Invalid catalogue')
    bound=_bound(client,owner,raw)
    items=[]
    for a in raw:
        item={'id':identity(a.get('activityId')),'type':(a.get('activityType') or {}).get('typeKey'),
              'start_time':a.get('startTimeLocal'),'name':a.get('activityName'),
              'calories':a.get('calories'),'avg_hr_bpm':a.get('averageHR'),
              'max_hr_bpm':a.get('maxHR'),'elevation_gain_meters':a.get('elevationGain'),
              'duration_seconds':a.get('duration'),'distance_meters':a.get('distance'),
              'gps':gps_hint(a)}
        items.append({k:v for k,v in item.items() if v is not None})
    return dict(bound,contract=CONTRACT,start=start,limit=limit,count=len(items),activities=items)


def _track_points(raw):
    if not isinstance(raw,dict) or 'polyline' not in raw:
        return None
    points=raw['polyline']
    if not isinstance(points,list) or len(points)>MAX_POINTS:return None
    return points


class TrackPages:
    def __init__(self,client):
        self.client=client
        self.lock=RLock()
        self.pending=None

    def read(self,activity_id,offset=0,token=None):
        aid=identity(activity_id)
        if type(offset) is not int or not 0<=offset<=MAX_POINTS:raise ValueError('Invalid GPS offset')
        with self.lock:
            owner=_identity(self.client)
            if token is None:
                if offset!=0:raise ValueError('Missing GPS cursor')
                self.pending=None
                base=dict(contract=CONTRACT,requestedActivityId=aid)
                try:
                    raw=self.client.get_activity_polyline_full_resolution(int(aid))
                except Exception as exc:
                    from garminconnect.exceptions import GarminConnectNotFoundError
                    if not isinstance(exc,GarminConnectNotFoundError):raise
                    return dict(base,**_bound(self.client,owner,{}),state='not_found')
                base.update(_bound(self.client,owner,raw if raw is not None else {}))
                if isinstance(raw,dict) and raw.get('activityId') is not None and identity(raw['activityId'])!=aid:
                    return dict(base,state='mismatch')
                rows=_track_points(raw)
                if rows is None:
                    return dict(base,state='unavailable')
                if not rows:return dict(base,state='empty')
                end=time.monotonic()+180
            else:
                p=self.pending
                if (not p or type(token) is not str or not TOKEN.fullmatch(token)
                        or (token,offset,aid,owner)!=p[:4] or time.monotonic()>=p[4]):
                    raise ValueError('Invalid GPS cursor')
                end,base,rows=p[4:]
                self.pending=None
            batch=rows[offset:offset+PAGE]
            after=offset+len(batch)
            if after<len(rows):
                cursor=secrets.token_urlsafe(24)
                self.pending=(cursor,after,aid,owner,end,base,rows)
                return dict(base,state='partial',offset=offset,count=len(rows),points=batch,token=cursor)
            return dict(base,state='complete',offset=offset,count=len(rows),points=batch)


def register_tools(app,client,*,capability_type):
    if not all(callable(getattr(capability_type,k,None)) for k in ('get_activities','get_activity_polyline_full_resolution')):
        return ()
    pages=TrackPages(client)
    @app.tool()
    async def get_studio_gps_catalogue(start:int=0,limit:int=20)->str:
        """One bounded catalogue page, with GPS availability but no coordinates."""
        return json.dumps(catalogue(client,start,limit),allow_nan=False,separators=(',',':'))
    @app.tool()
    async def get_studio_activity_gps(activity_id:str,offset:int=0,token:str|None=None)->str:
        """One full-resolution polyline or an in-memory continuation."""
        return json.dumps(pages.read(activity_id,offset,token),allow_nan=False,separators=(',',':'))
    return CATALOGUE,TRACK
