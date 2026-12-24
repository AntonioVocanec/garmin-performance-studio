"""Pure companion contract for SDK 0.3.22 daily Endurance, never weekly.

The exact groupMap key and groupAverage semantics match Studio's established
native_performance_history.normalized_endurance_days. The source DTO is a
distinct current score, not a daily average and not a substitute for one.
"""
from datetime import date
import math
import re

TOOL="get_studio_endurance_daily"
CONTRACT="studio-endurance-daily-v1"
MAX_DAYS=3
OWNER_KEYS=("userProfilePK","userProfilePk","userProfileId","ownerId","profileId")


def canonical(value):
    try:return type(value) is str and date.fromisoformat(value).isoformat()==value
    except ValueError:return False


def _window(start,end):
    if not canonical(start) or not canonical(end):raise ValueError("Invalid source date")
    count=(date.fromisoformat(end)-date.fromisoformat(start)).days+1
    if not 1<=count<=MAX_DAYS:raise ValueError("Unapproved endurance window")
    return count


def _owner(value):
    return str(value) if type(value) in (str,int) and re.fullmatch(r"[1-9][0-9]{0,19}",str(value)) else None


def _explicit_owners(raw):
    pending=[raw];found=set()
    while pending:
        item=pending.pop()
        if isinstance(item,dict):
            for key,value in item.items():
                if key in OWNER_KEYS and value is not None:
                    ident=_owner(value)
                    if ident is None:raise ValueError("Invalid source owner")
                    found.add(ident)
                if isinstance(value,(dict,list)):pending.append(value)
        elif isinstance(item,list):
            pending.extend(x for x in item if isinstance(x,(dict,list)))
    if len(found)>1:raise ValueError("Conflicting source owner")
    return next(iter(found),None)


def _score(value):
    return type(value) in (int,float) and 0<=value<=1e9 and math.isfinite(value)


def project(raw,start,end,*,client_owner=None):
    count=_window(start,end)
    if not isinstance(raw,dict):raise ValueError("Invalid endurance source")
    if any(key in raw and raw[key]!="daily" for key in ("aggregation","aggregationType")):
        raise ValueError("Unexpected endurance aggregation")
    found=_explicit_owners(raw)
    if client_owner is not None:
        client_owner=_owner(client_owner)
        if client_owner is None or found is not None and found!=client_owner:
            raise ValueError("Conflicting authenticated owner")
    groups=raw.get("groupMap")
    if not isinstance(groups,dict) or len(groups)>count*4:
        raise ValueError("Unverified endurance daily map")
    rows=[]
    for key,row in sorted(groups.items(),key=lambda item:str(item[0])):
        if not canonical(key) or not start<=key<=end or not isinstance(row,dict):continue
        if any(row.get(k) is not None and row[k]!=key for k in ("calendarDate","groupStartDate","groupEndDate")):
            continue
        if any(k in row and row[k]!="daily" for k in ("aggregation","aggregationType")):
            continue
        score=row.get("groupAverage")
        if _score(score):rows.append({"date":key,"score":score})
    dto_raw=raw.get("enduranceScoreDTO")
    current=None
    if isinstance(dto_raw,dict):
        on=dto_raw.get("calendarDate");score=dto_raw.get("overallScore")
        if canonical(on) and start<=on<=end and _score(score):
            cls=dto_raw.get("classification")
            current={"date":on,"score":score,"classification":cls if type(cls) is int and 1<=cls<=7 else None}
    out={"contract":CONTRACT,"aggregation":"daily","start_date":start,"end_date":end,
         "rows":rows,"current":current}
    if found is not None or client_owner is not None:out["profileId"]=found or client_owner
    return out


def fetch(garmin_client,start,end):
    _window(start,end)
    before=getattr(garmin_client,"profile_id",None)
    display_before=getattr(garmin_client,"display_name",None)
    # Official installed SDK 0.3.22 accepts aggregation='daily'. No generic
    # endpoint, legacy method fallback or alternate provider is attempted.
    raw=garmin_client.get_endurance_score(start,end,aggregation="daily")
    if before!=getattr(garmin_client,"profile_id",None) or display_before!=getattr(garmin_client,"display_name",None):
        raise ValueError("Authenticated source changed")
    return project(raw,start,end,client_owner=before)
