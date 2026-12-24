"""Pure Studio MCP companion contract for Garmin Running Economy.

Only the already-authenticated MCP Garmin instance may be passed to fetch;
this module never imports Garmin, authenticates, starts a process or exposes
a caller-selected endpoint. The outer Studio read_bound owner lease is still
required. Identifiers present in Garmin's response remain explicit evidence
for that gate and are not inferred from the requested dates.
"""
from datetime import date
import math
import re

CONTRACT = "studio-running-economy-daily-v1"
TOOL = "get_studio_running_economy_daily"
# Garmin Connect SDK 0.3.20 api/metrics.py get_running_economy_range uses
# this exact daily path + canonical startDate and endDate query parameters.
DAILY_PATH = "/metrics-service/metrics/runningeconomy/daily"
MAX_DAYS = 3
OWNER_KEYS = ("userProfilePK", "userProfilePk", "userProfileId", "ownerId", "profileId")


def canonical(value):
    try:
        return type(value) is str and date.fromisoformat(value).isoformat() == value
    except ValueError:
        return False


def _window(start, end):
    if not canonical(start) or not canonical(end):
        raise ValueError("Invalid source date")
    count = (date.fromisoformat(end) - date.fromisoformat(start)).days + 1
    if not 1 <= count <= MAX_DAYS:
        raise ValueError("Unapproved economy window")
    return count


def _owner(value):
    return str(value) if type(value) in (str,int) and re.fullmatch(r"[1-9][0-9]{0,19}",str(value)) else None


def _explicit_owners(raw):
    """Reject explicit invalid/conflicting identity evidence before curating."""
    pending=[raw]
    found=set()
    while pending:
        item=pending.pop()
        if isinstance(item,dict):
            for key,value in item.items():
                if key in OWNER_KEYS and value is not None:
                    normalized=_owner(value)
                    if normalized is None:
                        raise ValueError("Invalid source owner")
                    found.add(normalized)
                if isinstance(value,(dict,list)):
                    pending.append(value)
        elif isinstance(item,list):
            pending.extend(x for x in item if isinstance(x,(dict,list)))
    if len(found)>1:
        raise ValueError("Conflicting source owner")
    return next(iter(found),None)


def _score(value):
    return type(value) in (int,float) and 0 < value <= 1e9 and math.isfinite(value)


def project(raw,start,end,*,client_owner=None):
    """Exact daily observations; no timestamp truncation, interpolation or imputation."""
    count=_window(start,end)
    if not isinstance(raw,list) or len(raw)>count*8:
        raise ValueError("Invalid economy response")
    found=_explicit_owners(raw)
    if client_owner is not None:
        client_owner=_owner(client_owner)
        if client_owner is None or found is not None and found!=client_owner:
            raise ValueError("Conflicting authenticated owner")
    values,conflicts={},set()
    for row in raw:
        if not isinstance(row,dict):
            raise ValueError("Invalid economy row")
        day=row.get("calendarDate")
        if not canonical(day) or not start<=day<=end or day in conflicts:
            continue
        if any(row.get(k) is not None and row[k]!=day for k in ("date","groupStartDate","groupEndDate")):
            conflicts.add(day);values.pop(day,None);continue
        score=row.get("score")
        if not _score(score):
            continue
        classification=row.get("classification")
        # Preserve provider's enum text, but never arbitrary provider message.
        classification=classification if type(classification) is str and re.fullmatch(r"[A-Za-z0-9_ -]{1,100}",classification) else None
        entry={"calendarDate":day,"score":score,"classification":classification}
        if day in values and values[day]["score"]!=score:
            conflicts.add(day);values.pop(day,None);continue
        if day in values:
            prev=values[day]["classification"]
            if prev is not None and classification is not None and prev!=classification:
                conflicts.add(day);values.pop(day,None);continue
            if classification is None:
                entry["classification"]=prev
        values[day]=entry
    out={"contract":CONTRACT,"start_date":start,"end_date":end,
         "aggregation":"daily","rows":[values[k] for k in sorted(values)]}
    # Retain actual authenticated or raw identity, when supplied. The central
    # Studio binding checks this standard key; never generate an owner id.
    if found is not None or client_owner is not None:
        out["profileId"]=found or client_owner
    return out


def fetch(garmin_client,start,end):
    _window(start,end)
    before=getattr(garmin_client,"profile_id",None)
    display_before=getattr(garmin_client,"display_name",None)
    # Prefer the exact installed SDK method if it exists. Stock 0.3.2 does
    # not provide it; the known read-only SDK 0.3.20 route is the compatibility
    # implementation using the same authenticated instance and same request.
    method=getattr(garmin_client,"get_running_economy_range",None)
    if callable(method):
        raw=method(start,end,aggregation="daily")
    else:
        raw=garmin_client.connectapi(DAILY_PATH,params={"startDate":start,"endDate":end})
    if before!=getattr(garmin_client,"profile_id",None) or display_before!=getattr(garmin_client,"display_name",None):
        raise ValueError("Authenticated source changed")
    return project(raw,start,end,client_owner=before)
