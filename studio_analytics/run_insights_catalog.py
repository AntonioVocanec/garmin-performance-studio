"""Passive run selector, GPS availability and like-for-like whole kilometre comparisons."""
from contextlib import nullcontext
from datetime import datetime
from hashlib import sha256
from math import fsum
import sqlite3
from stat import S_ISREG
from statistics import fmean
from threading import Lock

from fastapi import HTTPException

from . import run_gps_view, run_insights_api as details
from .run_archive import LocalRuns

PRIVATE = {"Cache-Control": "private, no-store"}
_projection_lock = Lock()


def _rows(core, where="", params=(), *, only_ids=False):
    # Release the Studio SQLite lock before any potentially slow reads of local files.
    sql = "SELECT a.activity_id, a.activity_date FROM activities a" if only_ids else details.SQL
    with core.archive_connection() as db:
        cursor = db.cursor()
        cursor.row_factory = sqlite3.Row
        return cursor.execute(sql + " WHERE a.is_run=1 " + where +
                              " ORDER BY a.activity_date DESC, a.activity_id DESC", params).fetchall()


def _signature(row, store, scope, hill):
    """LocalRuns uses atomic replacement. Never reuse counts across files or owners."""
    if not store.folder or not isinstance(hill, dict) or not isinstance(hill.get("profiles", {}), dict):
        return None
    aid = str(row["activity_id"])
    run = dict(id=aid, date=row["activity_date"])
    stamps = []
    for kind in ("metrics", "wind"):
        try:
            st = store.path(run, kind).stat(follow_symlinks=False)
        except FileNotFoundError:
            stamps.append(None)
        except OSError:
            return None
        else:
            if not S_ISREG(st.st_mode):
                return None
            stamps.append((st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns))
    name = sha256(aid.encode()).hexdigest()[:20] + ".json"
    profile = hill.get("profiles", {}).get(name)
    return sha256(repr((scope, str(store.folder), tuple(row), stamps, profile)).encode()).digest()


def _picker_item(row, scope, hill):
    source = details.run_source(row, scope, hill)
    if not source:
        return None
    run, _ = source
    return dict(id=run["id"], day=row["activity_date"], date=run["date"], type=run["type"],
                name=str(row["name"] or "Trčanje")[:150], indoor=run["type"]=="treadmill_running",
                meters=run["distanceMeters"], gps=0)


def catalog(core, request):
    # A picker can return verified identities immediately, even while another
    # request computes filter counts. Ordinary clients always get complete rows.
    quick = getattr(request, "headers", {}).get("prefer") == "return=minimal"
    scope = details.scope_for(core, request)
    state = request.app.state
    store = LocalRuns(core.ARCHIVE_PATH)
    with nullcontext() if quick else _projection_lock:
        rows = _rows(core)
        hill = state.hill.data
        prior = getattr(state, "run_catalog_counts", {})
        retained = {}
        items = []
        pending = False
        for row in rows:
            key = _signature(row, store, scope, hill) if prior or not quick else None
            counts = prior.get(key)
            if quick or counts is not None:
                item = _picker_item(row, scope, hill)
                if not item:
                    continue
            else:
                run = details.one(row, store, scope, hill)
                if not run:
                    continue
                item = {k: run[k] for k in ("id", "day", "date", "name", "type", "indoor")}
                item.update(meters=run["s"]["distanceMeters"], gps=0)
                counts = dict(bins=len(run["bins"]), laps=len(run["laps"] or run.get("unalignedLaps", [])),
                              km=len(run["km"]), hill=len(run["hill"].get("points", [])), weather=bool(run["weather"]))
                if key is not None and _signature(row, store, scope, hill) != key:
                    key = None
            if counts is None:
                pending = True
            else:
                item.update(counts)
                if key is not None:
                    retained[key] = counts
            items.append(item)
        items.sort(key=lambda r: r["date"], reverse=True)
        details.scope_for(core, request, expected=scope)
        if not quick:
            # Only counts for this catalog survive. No names, coordinates or samples.
            state.run_catalog_counts = retained
        result = dict(ok=True, items=items, skipped=len(rows)-len(items),
                      created=datetime.now().astimezone().isoformat(timespec="minutes"))
        if pending:
            result["pending"] = True
        return result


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
