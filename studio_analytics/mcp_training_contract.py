"""Pure, versioned candidate companion projection; never imports Garmin or opens sessions.

The existing installed companion has no such payload; only a separately pinned,
approved companion can emit it. Tests supply synthetic raw response objects.
"""
from datetime import date
from hashlib import sha256
import math
import re

CONTRACT = 'studio-dated-training-v1'
RATIO_CONTRACT = 'garmin-primary-load-ratio-v1'
BANDS = ('aerobicLow', 'aerobicHigh', 'anaerobic')
OWNER_KEYS = ('ownerId','userProfilePK','userProfilePk','userProfileId','profileId')
_STATUS_NUM = {
    'acuteLoad': 'dailyTrainingLoadAcute', 'chronicLoad': 'dailyTrainingLoadChronic',
    'loadRatio': 'dailyAcuteChronicWorkloadRatio', 'acwrPercent': 'acwrPercent',
    'chronicLoadMin': 'minTrainingLoadChronic', 'chronicLoadMax': 'maxTrainingLoadChronic',
}
_STATUS_TEXT = {'sinceDate': 'sinceDate', 'sport': 'sport', 'feedback': 'trainingStatusFeedbackPhrase',
                'trainingStatus': 'trainingStatus', 'fitnessTrend': 'fitnessTrend'}


def canonical(value):
    try:
        return type(value) is str and date.fromisoformat(value).isoformat() == value
    except ValueError:
        return False


def _mapping(value):
    return value if isinstance(value, dict) else {}


def _id(value):
    return str(value) if type(value) in (str, int) and re.fullmatch(r'[1-9][0-9]{0,20}', str(value)) else None


def _number(value):
    return value if type(value) in (int, float) and 0 <= value <= 1e9 and math.isfinite(value) else None


def _text(value):
    # Curated Garmin enum only; never raw provider messages or profile/device identifiers.
    return value if type(value) is str and re.fullmatch(r'[A-Za-z0-9_ -]{1,100}', value) else None


def _primary_row(rows, selected, requested):
    rows = _mapping(rows)
    if selected is None:
        return None
    marked = [(k, r) for k, r in rows.items() if isinstance(r, dict) and r.get('primaryTrainingDevice') is True]
    if marked and (len(marked) != 1 or selected not in (_id(marked[0][0]), _id(marked[0][1].get('deviceId')))):
        return None
    matches = [(k, r) for k, r in rows.items() if isinstance(r, dict) and selected in (_id(k), _id(r.get('deviceId')))]
    if len(matches) != 1:
        return None
    key, row = matches[0]
    if any(v is not None and _id(v) != selected for v in (key, row.get('deviceId'))):
        return None
    return row if row.get('calendarDate') == requested and canonical(row.get('calendarDate')) else None


def _status(row):
    if row is None:
        return None
    values = {}
    for key, raw in _STATUS_TEXT.items():
        value = row.get(raw)
        # Garmin numeric status code is valid (including zero); feedback is an enum.
        if key == 'trainingStatus' and type(value) is int and 0 <= value <= 1000:
            values[key] = value
        elif key == 'sinceDate':
            if canonical(value) and value <= row['calendarDate']:
                values[key] = value
        elif (safe := _text(value)) is not None:
            values[key] = safe
    load = _mapping(row.get('acuteTrainingLoadDTO'))
    for key, raw in _STATUS_NUM.items():
        if (value := _number(load.get(raw))) is not None:
            values[key] = value
    if (safe := _text(load.get('acwrStatus'))) is not None:
        values['acwrStatus'] = safe
    if values.get('chronicLoadMin', 0) > values.get('chronicLoadMax', 1e9):
        values.pop('chronicLoadMin', None)
        values.pop('chronicLoadMax', None)
    return {'date': row['calendarDate'], **values} if values else None


def _focus(row):
    if row is None:
        return None
    out = {}
    if (safe := _text(row.get('trainingBalanceFeedbackPhrase'))) is not None:
        out['feedback'] = safe
    bands = {}
    for name in BANDS:
        raw = 'monthlyLoad'+name[0].upper()+name[1:]
        load, low, high = map(_number, (row.get(raw), row.get(raw+'TargetMin'), row.get(raw+'TargetMax')))
        if low is not None and high is not None and low > high:
            low = high = None
        item = {key: value for key, value in (('load', load), ('targetMin', low), ('targetMax', high)) if value is not None}
        if item:
            bands[name] = item
    if bands:
        out['bands'] = bands
    return {'date': row['calendarDate'], **out} if out else None


def explicit_account(*objects, client_owner=None):
    """Owner aliases are verified before curating; never return a raw ID."""
    found = set()
    pending = list(objects)
    while pending:
        item = pending.pop()
        if isinstance(item, dict):
            for key, value in item.items():
                if key in OWNER_KEYS and value is not None:
                    if type(value) not in (str,int) or not re.fullmatch(r'[1-9][0-9]{0,19}',str(value)):
                        raise ValueError('Invalid source owner')
                    found.add(str(value))
                elif isinstance(value,(dict,list)):
                    pending.append(value)
        elif isinstance(item,list):
            pending.extend(x for x in item if isinstance(x,(dict,list)))
    if client_owner is not None:
        if type(client_owner) not in (str,int) or not re.fullmatch(r'[1-9][0-9]{0,19}',str(client_owner)):
            raise ValueError('Invalid authenticated owner')
        found.add(str(client_owner))
    if len(found)>1:
        raise ValueError('Conflicting source owner')
    return sha256(next(iter(found)).encode()).hexdigest() if found else None


def project(raw, designation, requested, *, client_owner=None):
    if not canonical(requested):
        raise ValueError('Invalid day')
    # Primary selection requires the dedicated Garmin designation, not row ordering.
    source_account = explicit_account(raw,designation,client_owner=client_owner)
    selected = _id(_mapping(_mapping(designation).get('PrimaryTrainingDevice')).get('deviceId'))
    raw = _mapping(raw)
    status_row = _primary_row(_mapping(raw.get('mostRecentTrainingStatus')).get('latestTrainingStatusData'), selected, requested)
    focus_row = _primary_row(_mapping(raw.get('mostRecentTrainingLoadBalance')).get('metricsTrainingLoadBalanceDTOMap'), selected, requested)
    status, focus = _status(status_row), _focus(focus_row)
    result = {'load_ratio_provenance': RATIO_CONTRACT,
              'source_calendar_date': requested if status_row is not None else None,
              'source_primary_tracker_verified': status_row is not None,
              'load_ratio': (status or {}).get('loadRatio'),
              'verification_reason': ('verified' if (status or {}).get('loadRatio') is not None else
                  'native_ratio_unavailable' if status_row is not None else 'date_not_verified'),
              'training_contract': CONTRACT,
              'training_status': status,
              'load_focus': focus}
    if source_account is not None:
        result['source_account'] = source_account
    if (status or {}).get('chronicLoad') is not None:
        result['chronic_load'] = status['chronicLoad']
    return result


def fetch(client, requested):
    """One raw training status request and one primary designation, no fallback."""
    if not canonical(requested):
        raise ValueError('Invalid day')
    before=getattr(client,'profile_id',None)
    raw = client.get_training_status(requested)
    designation = client.get_primary_training_device()
    after=getattr(client,'profile_id',None)
    if before!=after:
        raise ValueError('Authenticated source changed')
    return project(raw, designation, requested, client_owner=after)

