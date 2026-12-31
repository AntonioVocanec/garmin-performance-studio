"""MCP Endurance: persist distinct daily aggregates and explicitly dated DTOs.

The installed two-date stock MCP wrapper ALWAYS requests weekly aggregation.
Its period statistics, weekly breakdown and week_start are NOT daily scores.
"""
from datetime import date, timedelta
from . import daily_source_archive as archive, period_archive_retention as retention
from .mcp_endurance_companion_contract import TOOL as DAILY_TOOL, CONTRACT as DAILY_CONTRACT

TOOL = "get_endurance_score"
SOURCE = "enduranceCurrentScore"
SOURCE_LABEL = "garmin-mcp-endurance-current-dto"
DAILY_SOURCE="enduranceDailyScore"
DTO_SOURCE="enduranceExtendedDto"
DAILY_LABEL="garmin-mcp-endurance-daily"
DTO_LABEL="garmin-mcp-endurance-extended-dto"
REPORT_LABEL="garmin-mcp-endurance-dated"
MAX_RANGE = 3
BOUNDS = (0, 1_000_000_000)


def _window(start, end):
    lo, hi = archive._day(start), archive._day(end)
    if not 1 <= (hi - lo).days + 1 <= MAX_RANGE:
        raise ValueError("Unapproved endurance window")
    return lo, hi


def verified_rows(raw, start, end):
    lo, hi = _window(start, end)
    if (not isinstance(raw, dict) or raw.get("start_date") != start
            or raw.get("end_date") != end
            or ("request_errors" in raw and raw["request_errors"] != [])):
        raise ValueError("Unverified endurance envelope")
    # Actual stock MCP contract: top-level current_date/current_score originate
    # from enduranceScoreDTO.calendarDate and overallScore, not weekly stats.
    try:
        day = archive._day(raw.get("current_date"))
    except (ValueError, TypeError):
        return {}
    score = raw.get("current_score")
    if not lo <= day <= hi or not archive._number(score, BOUNDS):
        return {}
    return {str(day): {"score": score}}


def verified_extended(raw,start,end):
    lo,hi=_window(start,end)
    required={"contract","aggregation","start_date","end_date","rows","current"}
    if (not isinstance(raw,dict) or not required<=set(raw)<=required|{"profileId"}
            or raw["contract"]!=DAILY_CONTRACT or raw["aggregation"]!="daily"
            or raw["start_date"]!=start or raw["end_date"]!=end
            or not isinstance(raw["rows"],list) or len(raw["rows"])>MAX_RANGE):
        raise ValueError("Unverified endurance daily envelope")
    rows,conflicts={},set()
    for row in raw["rows"]:
        if not isinstance(row,dict) or set(row)!={"date","score"}:
            raise ValueError("Invalid daily endurance observation")
        try:day=archive._day(row["date"])
        except (ValueError,TypeError):continue
        if not lo<=day<=hi or str(day) in conflicts:continue
        score=row["score"]
        if not archive._number(score,BOUNDS):continue
        if str(day) in rows and rows[str(day)]["score"]!=score:
            conflicts.add(str(day));rows.pop(str(day),None)
        else:rows[str(day)]={"score":score}
    dto=raw["current"]
    current={}
    if dto is not None:
        if not isinstance(dto,dict) or set(dto)!={"date","score","classification"}:
            raise ValueError("Invalid endurance current DTO")
        try:day=archive._day(dto["date"])
        except (ValueError,TypeError):day=None
        cls=dto["classification"]
        if (day is not None and lo<=day<=hi and archive._number(dto["score"],BOUNDS)
                and (cls is None or type(cls) is int and 1<=cls<=7)):
            current[str(day)]={"reading":{"score":dto["score"],"classification":cls}}
    return rows,current


def capture_bound(core, mcp, raw, start, end, owner, marker, stamps, *, directory=None, extended=False):
    _, hi = _window(start, end)
    if (hi > core.iso_today() or owner is None or mcp.current_scope() != owner
            or mcp.current_producer() != owner):
        raise ValueError("Unverified endurance owner or range")
    if not mcp.marker_current(marker) or not isinstance(stamps, tuple) or len(stamps) != 2:
        raise ValueError("Retired endurance generation")
    mcp._validate_explicit_owner(raw, owner)
    if extended:
        daily,current=verified_extended(raw,start,end)
        packs=((DAILY_SOURCE,daily),(DTO_SOURCE,current))
    else:
        packs=((SOURCE,verified_rows(raw,start,end)),)
    folder = retention.root() if directory is None else directory
    saved = 0
    with mcp.producer_lease(owner):
        for source,rows in packs:
            for day,values in rows.items():
                if mcp.current_scope()!=owner or not mcp.marker_current(marker):
                    raise ValueError("Retired endurance producer")
                saved+=archive.save_day(folder,core.ARCHIVE_PATH,owner,day=day,
                    source_date=day,source=source,producer="mcp",values=values,
                    requested_at=stamps[0],fetched_at=stamps[1],zone=core.LOCAL_TZ)
        if mcp.current_scope() != owner or not mcp.marker_current(marker):
            raise ValueError("Retired endurance producer")
    return {"observedDays":len({day for _,rows in packs for day in rows}),"savedFields":saved}


def read_reported(core, end, owner, current_scope, *, days=365, directory=None):
    if (type(end) is not date or end > core.iso_today() or type(days) is not int
            or not 1 <= days <= 365 or owner is None or current_scope() != owner
            or end < date.min + timedelta(days=days - 1)):
        return None
    first = end - timedelta(days=days - 1)
    folder = retention.root() if directory is None else directory
    try:
        raw = archive.read_sources(folder,core.ARCHIVE_PATH,owner,first=str(first),last=str(end),
            sources=(SOURCE,DAILY_SOURCE,DTO_SOURCE),zone=core.LOCAL_TZ)
    except (OSError, ValueError, TypeError, ArithmeticError):
        return None
    if current_scope() != owner:
        return None
    by_date={};dtos={}
    for source,label in ((SOURCE,SOURCE_LABEL),(DTO_SOURCE,DTO_LABEL),(DAILY_SOURCE,DAILY_LABEL)):
        for day,records in sorted(raw[source].items()):
            chosen=archive.choose_producer(records)
            if not chosen or chosen["producer"]!="mcp":continue
            if source==DTO_SOURCE:
                reading=chosen["fields"].get("reading")
                if not isinstance(reading,dict):continue
                score=reading.get("score")
                cls=reading.get("classification")
                if cls is not None and (type(cls) is not int or not 1<=cls<=7):continue
                stamp=chosen["stamps"]["reading"]["fetchedAt"]
            else:
                score=chosen["fields"].get("score")
                cls=None
                stamp=chosen["stamps"]["score"]["fetchedAt"]
            if not archive._number(score,BOUNDS):continue
            row={"date":day,"score":score,"source":label,"fetchedAt":stamp}
            if source!=DAILY_SOURCE:
                dtos[day]={**row,"classification":cls}
            by_date[day]=row
    if not by_date or current_scope()!=owner:return None
    extended=any(row["source"]!=SOURCE_LABEL for row in by_date.values()) or any(
        item["source"]!=SOURCE_LABEL for item in dtos.values())
    result={"ok":True,"metric":"endurance","day":str(end),"from":str(first),
            "source":REPORT_LABEL if extended else SOURCE_LABEL,
            "rows":[by_date[k] for k in sorted(by_date)],"_noSourceRead":True,"partial":True}
    if dtos:result["currentDto"]=dtos[max(dtos)]
    return result


def overlay(native_rows, reported, start, end):
    """Merge a trusted, owner-gated projection without mutating native history.

    The exact-date MCP point takes priority for that day in the chart. The
    original native archive remains intact, including a conflicting old value.
    No extra date or weekly value is introduced.
    """
    if not isinstance(native_rows, list):
        raise ValueError("Invalid native endurance history")
    first, last = archive._day(start), archive._day(end)
    result = {}
    for row in native_rows:
        if not isinstance(row, dict):
            raise ValueError("Invalid native endurance row")
        day = archive._day(row.get("date"))
        if str(day) in result or not first <= day <= last or not archive._number(row.get("score"), BOUNDS):
            raise ValueError("Invalid native endurance row")
        result[str(day)] = dict(row)
    if not isinstance(reported, dict) or reported.get("source") not in (SOURCE_LABEL,REPORT_LABEL):
        return native_rows
    for row in reported.get("rows", []):
        if not isinstance(row, dict) or row.get("source") not in (SOURCE_LABEL,DAILY_LABEL,DTO_LABEL):
            continue
        day = archive._day(row.get("date"))
        if first <= day <= last and archive._number(row.get("score"), BOUNDS):
            result[str(day)] = dict(row)
    return [result[day] for day in sorted(result)]


def make_job(core, mcp, scope, *, key="endurance_score"):
    from .local_mcp_refresh import RefreshJob, Outcome
    def run():
        if mcp.tools is None:return Outcome("deferred")
        tool=DAILY_TOOL if DAILY_TOOL in mcp.tools else TOOL
        if tool not in mcp.tools:return Outcome("deferred")
        with mcp.refresh_permission():
            owner = scope()
            if owner is None or mcp.current_producer() != owner:
                return Outcome("blocked")
            hi = core.iso_today()
            lo = hi - timedelta(days=MAX_RANGE - 1)
            start, end = str(lo), str(hi)
            raw = mcp.read_bound(tool, {"start_date": start, "end_date": end}, owner)
            if raw is None:
                return Outcome("deferred")
            if isinstance(raw, dict) and raw.get("_studioConfirmedEmpty") is True:
                # Not yet a confirmed exact empty-contract path.
                return Outcome("deferred")
            receipt = capture_bound(core, mcp, raw, start, end, owner, mcp.marker(),mcp.stamps(),extended=tool==DAILY_TOOL)
            return Outcome("received" if receipt["observedDays"] else "deferred",
                           single_read=tool==DAILY_TOOL)
    return RefreshJob(key, 600, run, retry=1800)
