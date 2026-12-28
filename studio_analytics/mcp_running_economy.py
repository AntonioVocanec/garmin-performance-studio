"""Store and project exact Running Economy dates from the pinned Studio MCP.

Score and classification are one atomic observation, never split into fields
that could mix classifications from an earlier score. No Garmin dispatch is
performed by any passive reader. Legacy native history stays untouched.
"""
from datetime import date, timedelta
import re
from . import daily_source_archive as archive, period_archive_retention as retention
from .mcp_economy_companion_contract import TOOL, CONTRACT, MAX_DAYS

SOURCE = "runningEconomyDaily"
SOURCE_LABEL = "garmin-mcp-running-economy-daily"
BOUNDS = (0, 1_000_000_000)


def _window(start, end):
    lo, hi = archive._day(start), archive._day(end)
    if not 1 <= (hi - lo).days + 1 <= MAX_DAYS:
        raise ValueError("Unapproved economy window")
    return lo, hi


def _reading(value):
    if (not isinstance(value, dict) or set(value) != {"score", "classification"}
            or not archive._number(value["score"], BOUNDS) or value["score"] <= 0):
        return None
    cls = value["classification"]
    if cls is not None and (type(cls) is not str or not re.fullmatch(r"[A-Za-z0-9_ -]{1,100}",cls)):
        return None
    return dict(value)


def verified_rows(raw, start, end):
    lo, hi = _window(start, end)
    required = {"contract","start_date","end_date","aggregation","rows"}
    if (not isinstance(raw,dict) or not required <= set(raw) <= required | {"profileId"}
            or raw["contract"] != CONTRACT or raw["aggregation"] != "daily"
            or raw["start_date"] != start or raw["end_date"] != end
            or not isinstance(raw["rows"],list) or len(raw["rows"]) > MAX_DAYS):
        raise ValueError("Unverified economy envelope")
    rows, conflicts = {}, set()
    for item in raw["rows"]:
        if not isinstance(item,dict) or set(item) != {"calendarDate","score","classification"}:
            raise ValueError("Unverified economy row")
        key = item["calendarDate"]
        try: day=archive._day(key)
        except (ValueError,TypeError): continue
        if not lo <= day <= hi or key in conflicts:
            continue
        reading = _reading({"score":item["score"],"classification":item["classification"]})
        if reading is None:
            continue
        if key in rows and rows[key] != reading:
            conflicts.add(key);rows.pop(key,None)
        else:
            rows[key] = reading
    return rows


def capture_bound(core,mcp,raw,start,end,owner,marker,stamps,*,directory=None):
    rows,saved=_capture_rows(core,mcp,raw,start,end,owner,marker,stamps,directory=directory)
    return {"observedDays":len(rows),"savedFields":saved}


def _capture_rows(core,mcp,raw,start,end,owner,marker,stamps,*,directory=None):
    _,hi=_window(start,end)
    if (hi>core.iso_today() or owner is None or mcp.current_scope()!=owner
            or mcp.current_producer()!=owner):
        raise ValueError("Unverified economy owner or range")
    if not mcp.marker_current(marker) or not isinstance(stamps,tuple) or len(stamps)!=2:
        raise ValueError("Retired economy generation")
    mcp._validate_explicit_owner(raw,owner)
    rows=verified_rows(raw,start,end)
    folder=retention.root() if directory is None else directory
    saved=0
    with mcp.producer_lease(owner):
        for day,reading in rows.items():
            if mcp.current_scope()!=owner or not mcp.marker_current(marker):
                raise ValueError("Retired economy producer")
            saved+=archive.save_day(folder,core.ARCHIVE_PATH,owner,day=day,
                source_date=day,source=SOURCE,producer="mcp",values={"reading":reading},
                requested_at=stamps[0],fetched_at=stamps[1],zone=core.LOCAL_TZ)
        if mcp.current_scope()!=owner or not mcp.marker_current(marker):
            raise ValueError("Retired economy producer")
    return rows,saved


def read_reported(core,end,owner,current_scope,*,days=365,directory=None):
    """Passively read owner-bound source, not a new provider history request."""
    if (type(end) is not date or end>core.iso_today() or type(days) is not int
            or not 1<=days<=365 or owner is None or current_scope()!=owner
            or end<date.min+timedelta(days=days-1)):
        return None
    first=end-timedelta(days=days-1)
    folder=retention.root() if directory is None else directory
    try:
        values=archive.read_range(folder,core.ARCHIVE_PATH,owner,first=str(first),last=str(end),
                                  source=SOURCE,zone=core.LOCAL_TZ)
    except (OSError,ValueError,TypeError,ArithmeticError):
        return None
    if current_scope()!=owner:return None
    rows=[]
    for day,records in sorted(values.items()):
        chosen=archive.choose_producer(records)
        if not chosen or chosen["producer"]!="mcp":continue
        reading=_reading(chosen["fields"].get("reading"))
        if reading is None:continue
        rows.append({"date":day,**reading,"source":SOURCE_LABEL,
                     "fetchedAt":chosen["stamps"]["reading"]["fetchedAt"]})
    if not rows or current_scope()!=owner:return None
    return {"ok":True,"metric":"runningEconomy","day":str(end),"from":str(first),
            "source":SOURCE_LABEL,"rows":rows,"partial":True,"_noSourceRead":True}


def merge_profile(legacy,reported,target):
    """Build the existing profile display contract, preserving all native dates.

    Caller must independently authorize the legacy view and bind reported to
    this owner. MCP exact-date scores override those dates only; historical
    legacy-only dates remain visible. Missing classification is unknown.
    """
    if type(target) is not date or target <= date.min+timedelta(days=364):
        return legacy
    if legacy is not None and not isinstance(legacy,dict):return legacy
    first=target-timedelta(days=364)
    if (not isinstance(reported,dict) or reported.get("source")!=SOURCE_LABEL
            or reported.get("metric")!="runningEconomy" or reported.get("day")!=str(target)
            or reported.get("from")!=str(first) or reported.get("ok") is not True
            or not isinstance(reported.get("rows"),list) or len(reported["rows"])>365):
        return legacy
    rows={}
    if isinstance(legacy,dict):
        history=legacy.get("history")
        if not isinstance(history,list):return legacy
        for row in history:
            if not isinstance(row,dict):return legacy
            try:day=archive._day(row.get("date"))
            except (ValueError,TypeError):return legacy
            score=row.get("score")
            if (not first<=day<=target or not archive._number(score,BOUNDS)
                    or score<=0 or str(day) in rows):return legacy
            rows[str(day)]=dict(row)
    observed={}
    conflicts=set()
    for row in reported["rows"]:
        if not isinstance(row,dict) or row.get("source")!=SOURCE_LABEL:continue
        try:day=archive._day(row.get("date"))
        except (ValueError,TypeError):continue
        if not first<=day<=target or str(day) in conflicts:continue
        reading=_reading({"score":row.get("score"),"classification":row.get("classification")})
        if reading is None:continue
        item={"date":str(day),**reading,"source":SOURCE_LABEL}
        if str(day) in observed and observed[str(day)]!=item:
            conflicts.add(str(day));observed.pop(str(day),None)
        else:observed[str(day)]=item
    if not observed:return legacy
    rows.update(observed)
    history=[rows[k] for k in sorted(rows)]
    latest=history[-1]
    window=[row for row in history if row["date"]>=str(target-timedelta(days=89))]
    return {**(legacy or {}),"date":latest["date"],"score":latest["score"],
            "classification":latest.get("classification"),"history":history,
            "windowStart":window[0]["date"] if window else None,
            "windowEnd":latest["date"] if window else None,
            "change90d":latest["score"]-window[0]["score"] if len(window)>=2 else None,
            "sampleDays90d":len(window)}


def make_job(core,mcp,scope,*,key="running_economy"):
    from .local_mcp_refresh import RefreshJob, Outcome, Observation
    retry=1800
    def run():
        if mcp.tools is None or TOOL not in mcp.tools:
            return Outcome("deferred")
        with mcp.refresh_permission():
            owner=scope()
            if owner is None or mcp.current_producer()!=owner:
                return Outcome("blocked")
            hi=core.iso_today();lo=hi-timedelta(days=MAX_DAYS-1)
            start,end=str(lo),str(hi)
            raw=mcp.read_bound(TOOL,{"start_date":start,"end_date":end},owner)
            if raw is None:return Outcome("deferred")
            if isinstance(raw,dict) and raw.get("_studioConfirmedEmpty") is True:
                # The narrow companion envelope is the only supported source.
                return Outcome("deferred")
            stamps=mcp.stamps()
            rows,_=_capture_rows(core,mcp,raw,start,end,owner,mcp.marker(),stamps)
            # A verified empty window is a completed check of this episodic
            # source. Rejected observations cannot prove an empty window.
            if not raw["rows"]:
                return Outcome("empty",retry_after=retry,evidence=Observation(
                    changed=False,coverage="missing",fetched_at=stamps[1],records=0))
            if not rows:
                return Outcome("deferred")
            return Outcome("received",evidence=Observation(
                coverage="current" if len(rows)==len(raw["rows"]) else "partial",
                source_day=max(rows),fetched_at=stamps[1],records=len(rows)))
    return RefreshJob(key,600,run,retry=retry)
