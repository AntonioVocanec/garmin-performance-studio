"""Passive run selector, GPS availability and like-for-like whole kilometre comparisons."""
from datetime import datetime
from math import fsum
import sqlite3
from statistics import fmean

from fastapi import HTTPException

from . import run_gps_view, run_insights_api as details
from .run_archive import LocalRuns

PRIVATE = {"Cache-Control": "private, no-store"}


def _rows(core, where="", params=(), *, only_ids=False):
    # Release the Studio SQLite lock before any potentially slow reads of local files.
    sql = "SELECT a.activity_id, a.activity_date FROM activities a" if only_ids else details.SQL
    with core.archive_connection() as db:
        cursor = db.cursor()
        cursor.row_factory = sqlite3.Row
        return cursor.execute(sql + " WHERE a.is_run=1 " + where +
                              " ORDER BY a.activity_date DESC, a.activity_id DESC", params).fetchall()


def catalog(core, request):
    scope = details.scope_for(core, request)
    store = LocalRuns(core.ARCHIVE_PATH)
    rows = _rows(core)
    items = []
    for row in rows:
        run = details.one(row, store, scope, request.app.state.hill.data)
        if not run:
            continue
        item = {key: run[key] for key in ("id", "day", "date", "name", "type", "indoor")}
        item.update(meters=run["s"]["distanceMeters"], bins=len(run["bins"]),
                    laps=len(run["laps"] or run.get("unalignedLaps", [])), km=len(run["km"]), gps=0,
                    hill=len(run["hill"].get("points", [])), weather=bool(run["weather"]))
        items.append(item)
    items.sort(key=lambda r: r["date"], reverse=True)
    details.scope_for(core, request, expected=scope)
    return dict(ok=True, items=items, skipped=len(rows)-len(items),
                created=datetime.now().astimezone().isoformat(timespec="minutes"))


def gps_index(core, request):
    """Only on explicit request. Do not retain coordinates in memory between requests."""
    scope = details.scope_for(core, request)
    states = {}
    for row in _rows(core, only_ids=True):
        run = dict(id=str(row["activity_id"]), day=row["activity_date"])
        record = run_gps_view.record(core.ARCHIVE_PATH, scope, run)
        states[run["id"]] = run_gps_view.status(record)
    details.scope_for(core, request, expected=scope)
    return dict(ok=True, states=states)


def kilometer_row(run, first, last):
    """Only compare complete, numbered kilometres. Do not extrapolate missing readings."""
    if not run or run["s"]["distanceMeters"] < last * 1000:
        return None
    selected = [k for k in run["km"] if first <= k["km"] <= last]
    if [k["km"] for k in selected] != list(range(first, last + 1)):
        return None
    number = details.number
    if not all(.95 <= (number(k.get("coverage")) or 0) <= 1
               and (number(k.get("pace")) or 0) > 0 for k in selected):
        return None
    pulse = power = None
    if all(.95 <= (number(k.get("pulseCoverage")) or 0) <= 1
           and 25 <= (number(k.get("pulse")) or 0) <= 240 for k in selected):
        weights = [k["pace"] * k["coverage"] * k["pulseCoverage"] for k in selected]
        pulse = fsum(w * k["pulse"] for k, w in zip(selected, weights)) / fsum(weights)
    if all(number(k.get("power")) is not None and 0 <= k["power"] <= 2000 for k in selected):
        power = fmean(k["power"] for k in selected)
    return dict(id=str(run["id"]), day=run["day"], name=run["name"],
                pace=fmean(k["pace"] for k in selected), pulse=pulse, power=power,
                coverage=min(k["coverage"] for k in selected))


def kilometers(core, request, key, day, subtype, first, last):
    if not 1 <= first <= last <= 500:
        raise HTTPException(422, "Odaberi valjan raspon punih kilometara.", headers=PRIVATE)
    scope = details.scope_for(core, request)
    store = LocalRuns(core.ARCHIVE_PATH)
    hill = request.app.state.hill.data
    anchor = details.one(details.selected(core, key, day, subtype), store, scope, hill)
    if not anchor or anchor["id"] != key or anchor["day"] != day or anchor["type"] != subtype:
        raise HTTPException(404, "Trčanje nije pronađeno za odabrani datum i podtip.", headers=PRIVATE)
    current = kilometer_row(anchor, first, last)
    references = []
    if current:
        earlier = _rows(core, "AND a.activity_date<? AND a.sport=? AND a.activity_id<>? AND a.distance_meters>=?",
                        (day, subtype, key, last * 1000))
        # Prefer actual start time over numeric IDs when a day contains several runs.
        for r in earlier:
            if len(references) >= 5 and r["activity_date"] < references[-1][0]:
                break
            run = details.one(r, store, scope, hill)
            section = kilometer_row(run, first, last)
            if section:
                references.append((run["day"], run["date"], section))
        references.sort(key=lambda row: row[1], reverse=True)
    details.scope_for(core, request, expected=scope)
    return dict(ok=True, first=first, last=last, current=current, routeVerified=False,
                references=[row[2] for row in references[:5]])
