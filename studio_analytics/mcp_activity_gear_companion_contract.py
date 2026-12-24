"""Read-only activity gear v2 contract on the existing authenticated MCP client.

The SDK method is an exact GET for a supplied activity ID. Its list may omit
that ID: requestedActivityId identifies the request, never invents a source
identity. Only bounded fields used by the existing Studio gear UI are retained.
"""
import json
import math
import re

TOOL='get_studio_activity_gear_rich'
CONTRACT='studio-activity-gear-rich-v1'
ID=re.compile(r'[1-9][0-9]{0,19}\Z')
UUID=re.compile(r'(?:[0-9a-fA-F]{32}|[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})\Z')
OWNER_KEYS=('ownerId','userProfilePK','userProfilePk','userProfileId','profileId')
TEXT_FIELDS=('name','brand','model','gearType','status','firstUseDate','retiredDate','dateEnd','usageType')
NUMERIC_FIELDS=('distanceUsedMeters','maxUsageDistanceMeters','durationUsedSeconds','maxUsageDurationSeconds','numActivitiesLinked','daysUsed')


def ident(value):
    return str(value) if type(value) in (str,int) and ID.fullmatch(str(value)) else None


def project(raw,activity_id,*,client_owner=None):
    aid=ident(activity_id)
    if aid is None or not isinstance(raw,list) or len(raw)>50:raise ValueError('Invalid activity gear envelope')
    owners=set(); seen=set(); items=[]
    if client_owner is not None:
        owner=ident(client_owner)
        if owner is None:raise ValueError('Invalid authenticated owner')
        owners.add(owner)
    for row in raw:
        if not isinstance(row,dict):raise ValueError('Invalid activity gear item')
        if 'activityId' in row and ident(row['activityId'])!=aid:raise ValueError('Contradictory activity gear ID')
        for k in OWNER_KEYS:
            if row.get(k) is not None:
                owner=ident(row[k])
                if owner is None:raise ValueError('Invalid gear owner')
                owners.add(owner)
        uid=row.get('uuid')
        if not isinstance(uid,str) or not UUID.fullmatch(uid):raise ValueError('Invalid gear UUID')
        canonical=uid.replace('-','').lower()
        if canonical in seen:raise ValueError('Duplicate gear UUID')
        seen.add(canonical);item={'uuid':uid}
        for key in TEXT_FIELDS:
            val=row.get(key)
            if val is not None:
                if type(val) is not str or len(val)>200 or any(ord(c)<32 for c in val):raise ValueError('Invalid gear display field')
                item[key]=val
        for key in NUMERIC_FIELDS:
            val=row.get(key)
            if val is not None:
                if type(val) not in (int,float) or not math.isfinite(val) or not 0<=val<2**53:raise ValueError('Invalid gear metric')
                item[key]=val
        if not any(item.get(k,'').strip() for k in ('name','brand','model')):raise ValueError('Missing gear display name')
        items.append(item)
    if len(owners)>1:raise ValueError('Conflicting gear source owner')
    out=dict(contract=CONTRACT,requestedActivityId=aid,items=items)
    if owners:out['profileId']=next(iter(owners))
    return out


def validate_envelope(raw,activity_id):
    if (not isinstance(raw,dict) or raw.get('contract')!=CONTRACT or raw.get('requestedActivityId')!=ident(activity_id)
            or set(raw)-{'contract','requestedActivityId','items','profileId'}):raise ValueError('Invalid rich gear contract')
    out=project(raw.get('items'),activity_id,client_owner=raw.get('profileId'))
    if out!=raw:raise ValueError('Noncanonical rich gear envelope')
    return out['items']


def fetch(client,activity_id):
    aid=ident(activity_id)
    if aid is None:raise ValueError('Invalid activity ID')
    before=getattr(client,'profile_id',None); display=getattr(client,'display_name',None)
    raw=client.get_activity_gear_v2(aid)
    if before!=getattr(client,'profile_id',None) or display!=getattr(client,'display_name',None):raise ValueError('Authenticated source changed')
    return project(raw,aid,client_owner=before)


def register_tools(app,client,*,capability_type=None):
    # Never inspect the authenticated lazy proxy at registration time.
    if capability_type is not None and not callable(getattr(capability_type,'get_activity_gear_v2',None)):return ()
    @app.tool()
    async def get_studio_activity_gear_rich(activity_id: str) -> str:
        """Existing authenticated SDK read only: Studio activity gear rich v1 (studio-activity-gear-rich-v1)."""
        return json.dumps(fetch(client,activity_id),ensure_ascii=True,allow_nan=False,separators=(',',':'))
    return (TOOL,)
