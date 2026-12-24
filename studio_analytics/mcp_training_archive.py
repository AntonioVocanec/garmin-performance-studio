"""Owner-bound passive Training Status / Load Focus overlay (exact source day).

An optional new pinned companion can emit this; old companion responses are not
upgraded by inference. This module never calls the provider or mutates old archives.
"""
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
import json
from . import mcp_training_contract as contract, period_archive_retention as retention
from .load_ratio_history import RatioArchive
from .status_history import _code

FILE = 'garmin-mcp-dated-training-v1.json'
BACKUP = 'mcp-training-history/' + FILE
MAX_BYTES = retention.MAX
LABELS = {'aerobicLow': 'Aerobni niski', 'aerobicHigh': 'Aerobni visoki', 'anaerobic': 'Anaerobni'}


def _status(raw, day):
    if not isinstance(raw, dict) or raw.get('date') != day:
        return None
    keys = set(contract._STATUS_NUM) | set(contract._STATUS_TEXT) | {'acwrStatus'}
    out = {'date': day}
    for key in keys:
        value = raw.get(key)
        if key in contract._STATUS_NUM:
            if contract._number(value) is not None:
                out[key] = value
        elif key == 'trainingStatus' and type(value) is int and 0 <= value <= 1000:
            out[key] = value
        elif key == 'sinceDate':
            if contract.canonical(value) and value <= day:
                out[key] = value
        elif contract._text(value) is not None:
            out[key] = value
    if out.get('chronicLoadMin', 0) > out.get('chronicLoadMax', 1e9):
        out.pop('chronicLoadMin', None)
        out.pop('chronicLoadMax', None)
    return out if len(out) > 1 else None


def _focus(raw, day):
    if not isinstance(raw, dict) or raw.get('date') != day:
        return None
    out = {'date': day}
    if contract._text(raw.get('feedback')) is not None:
        out['feedback'] = raw['feedback']
    bands = {}
    for key in LABELS:
        row = (raw.get('bands') or {}).get(key) if isinstance(raw.get('bands'), dict) else None
        if not isinstance(row, dict):
            continue
        band = {k: row[k] for k in ('load', 'targetMin', 'targetMax') if contract._number(row.get(k)) is not None}
        if band.get('targetMin', 0) > band.get('targetMax', 1e9):
            band.pop('targetMin', None)
            band.pop('targetMax', None)
        if band:
            bands[key] = band
    if bands:
        out['bands'] = bands
    return out if len(out) > 1 else None


def observation(payload, day):
    if not isinstance(payload, dict) or payload.get('training_contract') != contract.CONTRACT or not contract.canonical(day):
        return {}
    out = {}
    if (value := _status(payload.get('training_status'), day)) is not None:
        out['trainingStatus'] = value
    if (value := _focus(payload.get('load_focus'), day)) is not None:
        out['loadFocus'] = value
    return out


def _bound(directory, db, owner):
    return (isinstance(owner, tuple) and len(owner) == 2 and
            retention.checked_bound_scope(directory, db, {'account':owner[1]}) == owner)


def _read(directory, db, owner):
    if not _bound(directory, db, owner):
        raise ValueError('Different source owner')
    try:
        raw = retention._get(Path(directory)/FILE, MAX_BYTES)
    except FileNotFoundError:
        return {}
    return _validate(raw,owner)


def _validate(raw,owner):
    if len(raw)>MAX_BYTES:
        raise ValueError('Dated training archive size limit')
    data=json.loads(raw)
    if (not isinstance(data, dict) or data.get('contract') != contract.CONTRACT or
            data.get('archive') != owner[0] or data.get('account') != owner[1] or not isinstance(data.get('days'), dict)):
        raise ValueError('Invalid dated training archive')
    days = data['days']
    for day, sections in days.items():
        if not contract.canonical(day) or not isinstance(sections, dict) or not sections:
            raise ValueError('Invalid date or sections')
        for name, row in sections.items():
            safe = _status(row, day) if name == 'trainingStatus' else _focus(row, day) if name == 'loadFocus' else None
            if safe is None or safe != row:
                raise ValueError('Invalid archived training section')
    return days


def save(directory, db, owner, payload, day, today, *, current_scope):
    """Caller holds producer lease; owner checked before/inside lock and publication.

    Previous sections survive partial, empty and conflicting historical replies.
    A partial new section must not replace a more complete prior section (including
    individual load bands). Today can update with equal/superset valid fields.
    """
    key = str(day)
    if not isinstance(day, date) or not today-timedelta(days=364) <= day <= today or current_scope()!=owner:
        return False
    if isinstance(payload,dict) and payload.get('source_account') is not None and payload.get('source_account')!=owner[1]:
        raise ValueError('Different source owner')
    rows = observation(payload, key)
    if not rows:
        return False
    def covers(old, new):
        if isinstance(old, dict):
            return isinstance(new, dict) and all(k in new and covers(v, new[k]) for k,v in old.items())
        return True
    with retention._lock(directory):
        if current_scope()!=owner:
            raise ValueError('Producer changed')
        previous = _read(directory, db, owner)
        # Preserve every existing exact-date record; 365 is a read horizon,
        # not a destructive retention bound. Refuse oversize growth, do not prune.
        days = dict(previous)
        day_rows = dict(days.get(key, {}))
        for name,row in rows.items():
            old = day_rows.get(name)
            if old is None or (day == today and covers(old,row)):
                day_rows[name] = row
        days[key] = day_rows
        if current_scope()!=owner or not _bound(directory,db,owner):
            raise ValueError('Producer changed')
        if days == previous:
            return False
        target = retention._plain(Path(directory)/FILE)
        doc=dict(contract=contract.CONTRACT, archive=owner[0], account=owner[1], days=days)
        if len(json.dumps(doc,allow_nan=False,sort_keys=True,separators=(',',':')).encode('utf-8'))>MAX_BYTES:
            raise ValueError('Dated training archive full; existing records preserved')
        RatioArchive._write(target, doc)
        return True


def read_range(directory, db, owner, *, first, end, current_scope):
    if owner is None or current_scope()!=owner or first>end:
        return {}
    try:
        records = _read(directory,db,owner)
    except (OSError,ValueError,TypeError):
        return {}
    return {k:v for k,v in records.items() if str(first)<=k<=str(end)} if current_scope()==owner else {}


def selected(directory, db, owner, day, current_scope):
    raw = read_range(directory,db,owner,first=day,end=day,current_scope=current_scope).get(str(day),{})
    # Match the existing dashboard contract's band labels and range status.
    focus = raw.get('loadFocus')
    if focus is not None:
        bands = {}
        for name,label in LABELS.items():
            band = focus.get('bands',{}).get(name,{})
            load, lo, hi = (band.get(k) for k in ('load','targetMin','targetMax'))
            state = None if None in (load,lo,hi) else 'below' if load<lo else 'above' if load>hi else 'within'
            bands[name] = dict(label=label,load=load,targetMin=lo,targetMax=hi,status=state)
        raw = {**raw, 'loadFocus':{**focus,'bands':bands}}
    return raw


def status_rows(records):
    return [{'date':day,'code':code} for day,row in sorted(records.items())
            if (code := _code(row.get('trainingStatus',{}))) is not None]


def acute_rows(records):
    return [{'date':day,'acuteLoad':row['trainingStatus']['acuteLoad']} for day,row in sorted(records.items())
            if 'acuteLoad' in row.get('trainingStatus',{})]


def backup_entry_locked(directory, db, owner):
    """Existing private backup owner already holds retention._lock; exact bytes."""
    if not _bound(directory,db,owner):
        raise ValueError('Different source owner')
    try:
        raw=retention._get(Path(directory)/FILE, MAX_BYTES)
    except FileNotFoundError:
        return {}
    _validate(raw,owner)
    return {BACKUP:raw}


def restored_bytes(raw, old_owner, new_owner):
    """Validate staged private backup and rebind only the destination DB, not owner.

    Caller must stage and publish with the existing atomic offline restore flow;
    never overwrite an existing destination file. No extraction or writes here.
    """
    if old_owner[1]!=new_owner[1]:
        raise ValueError('Different Garmin account')
    rows=_validate(raw,old_owner)
    return json.dumps(dict(contract=contract.CONTRACT,archive=new_owner[0],account=new_owner[1],days=rows),
                      allow_nan=False,sort_keys=True,separators=(',',':')).encode('utf-8')

