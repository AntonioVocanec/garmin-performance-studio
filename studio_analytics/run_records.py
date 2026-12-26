"""One effort per run for the selected distance, read only on demand."""
from datetime import date
import re

from fastapi import HTTPException

from . import mcp_profile_extra, mcp_rich_passive
from .health import finite
from .run_archive import LocalRuns
from .run_purpose import _ID
from .run_record_efforts import best_effort
from .run_section_sources import OUTDOOR
from .training import read_activities


DISTANCES = {1: 1000, 2: 1609.344, 3: 5000, 4: 10000, 5: 21097.5, 6: 42195, 7: None}


def _official(record, end, type_id):
    """Keep accepted results even if the original activity isn't in the local catalogue."""
    rows = {}
    if not record:
        return rows
    snapshot = record.get('snapshot') or {}
    for current, items in ((False, record['history']), (True, snapshot.get('items', []))):
        for item in items:
            if item['typeId'] != type_id or item['date'] > str(end) or item['activityType'] != 'running':
                continue
            key = str(item['activityId'])
            previous = rows.get(key)
            if previous and previous['current'] == current:
                # More than one accepted record ID can describe the same activity.
                if (item['value'] <= previous['value'] if type_id == 7 else item['value'] >= previous['value']):
                    continue
            rows[key] = dict(id=key, date=item['date'], name=item.get('activityName') or 'Garmin aktivnost',
                             type=None, value=item['value'], source='garmin', current=current)
    return rows


def record_history(core, end, type_id):
    meters = DISTANCES[type_id]
    client = scope = record = None
    if mcp_rich_passive.enabled(core):
        client, scope = mcp_rich_passive.context(core)
        if scope is None:
            raise HTTPException(503, 'Profil trenutačno nije dostupan.')
        record = mcp_profile_extra._safe_read(core, scope, 'profile_records')
    rows = _official(record, end, type_id)
    store = LocalRuns(core.ARCHIVE_PATH)
    with core.archive_connection() as db:
        runs = read_activities(db, date.min, end)
    for run in runs:
        key = str(run['id'])
        if not run['isRun'] or run['isSauna'] or not re.fullmatch(_ID, key):
            continue
        kind = run['type'] if run['type'] in (*OUTDOOR, 'treadmill_running') else None
        if key in rows:
            row = rows[key]
            if run['date'] == row['date']:
                row['type'] = kind
                row['name'] = run['name'] or row['name']
            continue
        distance = finite(run['distanceMeters'])
        if distance is None or distance <= 0 or (meters and distance < meters):
            continue
        if meters is None:
            value, source = distance, 'distance'
        else:
            effort = best_effort(run, store.read(run), scope, meters)
            if effort is None:
                continue
            value, source = effort
        rows[key] = dict(id=key, date=run['date'], name=run['name'] or 'Trčanje', type=kind,
                         value=value, source=source, current=False)

    if scope is not None and mcp_rich_passive.verified_scope(core, client) != scope:
        raise HTTPException(409, 'Profil se promijenio. Ponovno otvori rekorde.')
    ranked = sorted(rows.values(), key=lambda r: (-r['value'] if meters is None else r['value'],
                                                  r['date'], r['id']))
    return dict(ok=True, typeId=type_id, end=str(end), meters=meters, rows=ranked,
                representationScope=mcp_rich_passive.retention.representation_scope(scope) if scope else None)
