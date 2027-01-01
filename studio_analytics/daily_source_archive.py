"""Private dated snapshots from *already authenticated and validated* sources.

No network, no authentication, no migration, no new database. Caller must hold the
bound producer/identity lease for writes and must never manufacture source_date.
Legacy health_observations are untouched (their primary key has no owner).
Each date is a bounded replace-in-place shard, not an append-only request log.
"""
from datetime import date, datetime, timedelta, timezone
from math import isfinite
from hashlib import sha256
from pathlib import Path
import json
import os
import re
import tempfile
from zipfile import ZipFile

from . import period_archive_retention as retention

KIND = 'daily-source-snapshot-v1'
PREFIX = 'daily-source-history/'
FOLDER = 'daily-source-history-v1'
MAX_BYTES = 2 * 1024 * 1024
MAX_POINTS = 2000
PRODUCERS = ('mcp', 'personal')
# Normalized, explicitly dated fields only. Never save raw provider envelopes.
COUNT = (0, 1000000)
RATE = (1, 300)
DURATION = (0, 25 * 3600)
PCT = (0, 100)
CAL = (0, 100000)
FIELDS = {
    'dailySummaries': {
        'activeCalories': CAL, 'restingCalories': CAL, 'totalCalories': CAL,
        'steps': COUNT, 'stepGoal': COUNT, 'floorsAscended': COUNT, 'floorsDescended': COUNT,
        'minHeartRate': RATE, 'maxHeartRate': RATE, 'summaryRestingHeartRate': RATE,
        'moderateMinutes': (0, 1500), 'vigorousMinutes': (0, 1500),
        'intensityGoalMinutes': COUNT, 'hydrationMl': COUNT, 'hydrationGoalMl': COUNT,
        'dayRespiration': RATE, 'daySpO2': PCT, 'daySpO2Latest': PCT,
        'bodyBatteryLatest': PCT, 'bodyBatteryMinimum': PCT, 'bodyBatteryMaximum': PCT,
    },
    'sleep': {
        'score': PCT, 'sleepTargetMinutes': (0, 1500),
        'totalSeconds': DURATION, 'napSeconds': DURATION, 'deepSeconds': DURATION,
        'lightSeconds': DURATION, 'remSeconds': DURATION, 'awakeSeconds': DURATION,
        'averageHeartRate': RATE, 'averageRespiration': RATE, 'averageSpO2': PCT,
        'interval': 'sleepInterval',
    },
    'hrv': {'hrvLastNight': (1, 1000), 'hrvWeeklyAvg': (1, 1000)},
    'heartRate': {'restingHeartRate': RATE, 'restingHeartRate7d': RATE, 'points': ('series', RATE)},
    'steps': {'steps': COUNT, 'stepGoal': COUNT},
    'stress': {'stressLevel': PCT, 'restStressSeconds': DURATION},
    'bodyBattery': {'bodyBatteryCharged': COUNT, 'bodyBatteryDrained': COUNT, 'points': ('series', PCT)},
    'bodyBatteryIntraday': {'batteryPoints': ('series', PCT), 'stressPoints': ('series', PCT)},
    'healthStatus': {'nightHeartRate': RATE, 'nightHrv': (1, 1000), 'nightRespiration': RATE,
                     'nightSpO2': PCT, 'skinTemperatureDeviationC': (-20, 20)},
}
# Keep new source contracts out of the original daily shard. Older released
# validators reject unknown source names; rollback must keep legacy day data
# readable while retaining the newer, separately keyed private observations.
WEIGHT_FOLDER = 'daily-source-weight-v1'
WEIGHT_PREFIX = 'daily-source-weight/'
WEIGHT_FIELDS = {'weight': {'samples': 'weightSamples', 'rangeChecked': (1, 1)}}
SPECIAL_FOLDER = 'daily-source-special-health-v1'
SPECIAL_PREFIX = 'daily-source-special-health/'
SPECIAL_FIELDS = {
    'pulseOxDaily': {'average': (1, 100), 'minimum': (1, 100), 'sleepAverage': (1, 100),
                     'latest': 'localOxygenReading'},
    'readinessScores': {'readings': 'localReadinessScores'},
}


TOLERANCE_FOLDER = 'daily-source-running-tolerance-v1'
TOLERANCE_PREFIX = 'daily-source-running-tolerance/'
# Source-reported rounded kilometers only; never reconstructed meters/ACWR.
TOLERANCE_FIELDS = {
    'runningToleranceReportedKm': {'acuteToleranceKm': (0, 1_000_000),
                                  'acuteImpactLoadKm': (0, 1_000_000),
                                  'acuteDistanceKm': (0, 1_000_000)},
}


ENDURANCE_FOLDER = 'daily-source-endurance-v1'
ENDURANCE_PREFIX = 'daily-source-endurance/'
# Source-reported exact current score; no averaged weekly data.
ENDURANCE_FIELDS = {'enduranceCurrentScore': {'score': (0, 1_000_000_000)},
                    'enduranceDailyScore': {'score': (0,1e9)},
                    'enduranceExtendedDto': {'reading': 'enduranceCurrentDto'}}
ECONOMY_FOLDER = 'daily-source-running-economy-v1'
ECONOMY_PREFIX = 'daily-source-running-economy/'
ECONOMY_FIELDS = {'runningEconomyDaily': {'reading': 'runningEconomyReading'}}
HEALTH_EXTENDED_FOLDER = 'daily-source-health-extended-v1'
HEALTH_EXTENDED_PREFIX = 'daily-source-health-extended/'
HEALTH_EXTENDED_FIELDS = {'pulseOxHourly': {'oxygen': ('series',(1,100))},
                         'hrvRaw': {'baselineBalancedLow': (1,1000), 'baselineBalancedUpper': (1,1000),
                                    'baselineLowUpper': (1,1000), 'status': 'hrvStatus'}}


RECOVERY_FOLDER = 'daily-source-post-exercise-v1'
RECOVERY_PREFIX = 'daily-source-post-exercise/'
RECOVERY_FIELDS = {'postExerciseRecovery': {'readings': 'localRecoveryHours'}}
SLEEP_DETAIL_FOLDER = 'daily-source-sleep-detail-v1'
SLEEP_DETAIL_PREFIX = 'daily-source-sleep-detail/'
SLEEP_DETAIL_FIELDS = {'sleepDetail': {
    'timeline': 'sleepTimeline', 'metrics': 'sleepMetrics', 'factors': 'sleepFactors',
    'need': 'sleepNeed', 'nextNeed': 'sleepNeed', 'alignment': 'sleepAlignment',
    'naps': 'sleepNaps',
}}

ECG_FOLDER = 'daily-source-ecg-v1'
ECG_PREFIX = 'daily-source-ecg/'
ECG_SIGNAL_PREFIX = 'daily-source-ecg-signals/'
ECG_SIGNAL_MANIFEST_MAX = 16 * 1024 * 1024
ECG_FIELDS = {'ecgReadings': {'summaries':'ecgSummaries','details':'ecgDetails'}}


def _contract(source):
    if source in SLEEP_DETAIL_FIELDS:
        return SLEEP_DETAIL_FOLDER, SLEEP_DETAIL_FIELDS
    if source in RECOVERY_FIELDS:
        return RECOVERY_FOLDER, RECOVERY_FIELDS
    if source in FIELDS:
        return FOLDER, FIELDS
    if source in WEIGHT_FIELDS:
        return WEIGHT_FOLDER, WEIGHT_FIELDS
    if source in SPECIAL_FIELDS:
        return SPECIAL_FOLDER, SPECIAL_FIELDS
    if source in TOLERANCE_FIELDS:
        return TOLERANCE_FOLDER, TOLERANCE_FIELDS
    if source in ENDURANCE_FIELDS:
        return ENDURANCE_FOLDER, ENDURANCE_FIELDS
    if source in ECONOMY_FIELDS:
        return ECONOMY_FOLDER, ECONOMY_FIELDS
    if source in HEALTH_EXTENDED_FIELDS:
        return HEALTH_EXTENDED_FOLDER, HEALTH_EXTENDED_FIELDS
    if source in ECG_FIELDS:
        return ECG_FOLDER, ECG_FIELDS
    raise ValueError('Unsupported source')


_HASH = re.compile(r'[a-f0-9]{64}')
_DATE = re.compile(r'\d{4}-\d{2}-\d{2}')


def _day(value):
    if not isinstance(value, str) or not _DATE.fullmatch(value):
        raise ValueError('Missing canonical source date')
    found = date.fromisoformat(value)
    if found.isoformat() != value:
        raise ValueError('Invalid source date')
    return found


def _instant(value):
    if not isinstance(value, str):
        raise ValueError('Missing source instant')
    stamp = datetime.fromisoformat(value)
    if stamp.utcoffset() is None:
        raise ValueError('Missing source timezone')
    return stamp.astimezone(timezone.utc)


def _iso(stamp):
    return stamp.isoformat(timespec='microseconds')


def _number(value, bounds):
    if type(value) not in (int, float):
        return False
    try:
        return isfinite(value) and bounds[0] <= value <= bounds[1]
    except (OverflowError, TypeError):
        return False


def _local_time(ms, zone):
    # All normalized intraday points use UTC epoch milliseconds, not a local
    # hour label. The repeated DST hour remains two different instants.
    if type(ms) is not int or not 1e11 <= ms < 2.54e14:
        raise ValueError('Invalid sample timestamp')
    return datetime.fromtimestamp(ms / 1000, zone)


def _local_source_stamp(value, day, zone, fetched):
    # The published MCP contract is a local timestamp, not a UTC timestamp.
    # Preserve the literal wall time; do not assign an offset at a DST fold.
    if (not isinstance(value, str) or not re.fullmatch(
            r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})?', value)):
        raise ValueError('Missing source local timestamp')
    stamp = datetime.fromisoformat(value)
    if stamp.date() != day:
        raise ValueError('Source timestamp belongs to another day')
    if stamp.tzinfo is None:
        if stamp > fetched.astimezone(zone).replace(tzinfo=None):
            raise ValueError('Future source local timestamp')
    elif stamp > fetched:
        raise ValueError('Future source timestamp')
    return stamp.isoformat()


def _local_scores(value, day, zone, fetched):
    if not isinstance(value, list) or not 1 <= len(value) <= 1440:
        raise ValueError('Invalid source score readings')
    entries = {}
    for row in value:
        if not isinstance(row, dict) or set(row) != {'timestampLocal', 'context', 'score'}:
            raise ValueError('Invalid score reading')
        stamp = _local_source_stamp(row['timestampLocal'], day, zone, fetched)
        context, score = row['context'], row['score']
        if (context not in ('AFTER_WAKEUP_RESET','AFTER_POST_EXERCISE_RESET','UPDATE_REALTIME_VARIABLES')
                or type(score) is not int or not 1 <= score <= 100):
            raise ValueError('Invalid source context or score')
        key = (stamp, context)
        if key in entries and entries[key] != score:
            # Primary tracker/device identity was discarded by the MCP.
            raise ValueError('Conflicting same-context source scores')
        entries[key] = score
    return [{'timestampLocal': stamp, 'context': context, 'score': score}
            for (stamp, context), score in sorted(entries.items())]


def _local_recovery(value, day, zone, fetched):
    """Keep distinct post-exercise snapshots, including conflicting values.

    There is no activity ID. A later write must never make an ambiguous
    timestamp appear unique. Identical repeated samples are idempotent.
    """
    if not isinstance(value, list) or not 1 <= len(value) <= 2880:
        raise ValueError('Invalid recovery readings')
    entries = set()
    for row in value:
        if (not isinstance(row, dict) or set(row) != {'timestampLocal', 'context', 'recoveryHours'}
                or row['context'] != 'AFTER_POST_EXERCISE_RESET'
                or not _number(row['recoveryHours'], (0, 168))):
            raise ValueError('Invalid post-exercise sample')
        stamp = _local_source_stamp(row['timestampLocal'], day, zone, fetched)
        entries.add((stamp, row['recoveryHours']))
    if len(entries) > 1440:
        raise ValueError('Too many post-exercise samples')
    return [dict(timestampLocal=stamp, context='AFTER_POST_EXERCISE_RESET', recoveryHours=hours)
            for stamp, hours in sorted(entries)]


def _field(value, spec, day, zone, fetched):
    if value is None:
        return None
    if spec in SLEEP_DETAIL_FIELDS['sleepDetail'].values():
        from .sleep_detail import validate_field
        return validate_field(value, spec, day, zone, fetched)
    if spec in ('ecgSummaries','ecgDetails'):
        from . import mcp_ecg
        return mcp_ecg.validate_field(value,spec,day,zone,fetched)
    if spec == 'enduranceCurrentDto':
        if not isinstance(value,dict) or set(value)!={'score','classification'} or not _number(value['score'],(0,1e9)):
            raise ValueError('Invalid dated endurance DTO')
        label=value['classification']
        if label is not None and (type(label) is not int or not 1<=label<=7):raise ValueError('Invalid endurace classification')
        return dict(value)
    if spec == 'runningEconomyReading':
        if not isinstance(value,dict) or set(value)!={'score','classification'} or not _number(value['score'],(0,1e9)) or value['score']<=0:
            raise ValueError('Invalid dated economy score')
        label=value['classification']
        if label is not None and (not isinstance(label,str) or not re.fullmatch(r'[A-Za-z0-9_ -]{1,100}',label)):
            raise ValueError('Invalid economy classification')
        return dict(value)
    if spec == 'hrvStatus':
        if not isinstance(value,str) or value not in ('BALANCED','UNBALANCED','LOW','POOR','STRAINED','UNBALANCED_LOW','UNBALANCED_HIGH','NO_STATUS'):
            raise ValueError('Invalid HRV source status')
        return value
    if spec == 'weightSamples':
        if not isinstance(value, list) or len(value) > 256:
            raise ValueError('Invalid dated scale samples')
        samples = {}
        for reading in value:
            if not isinstance(reading, dict) or set(reading) != {'measuredAtMs', 'grams'}:
                raise ValueError('Invalid scale sample')
            stamp, grams = reading['measuredAtMs'], reading['grams']
            if not _number(grams, (1000, 1000000)):
                raise ValueError('Invalid original scale value')
            if stamp is not None:
                local = _local_time(stamp, zone)
                if local.date() != day or local > fetched:
                    raise ValueError('Scale timestamp belongs to another day or future')
            if stamp in samples and samples[stamp] != grams:
                raise ValueError('Unresolvable same-time scale values')
            samples[stamp] = grams
        if None in samples and len(samples) > 1:
            raise ValueError('Unresolved order of date-only scale measurement')
        return [{'measuredAtMs': stamp, 'grams': samples[stamp]}
                for stamp in sorted(samples, key=lambda x: -1 if x is None else x)] or None
    if spec == 'localOxygenReading':
        if not isinstance(value, dict) or set(value) != {'timestampLocal','value'} or not _number(value['value'], (1, 100)):
            raise ValueError('Invalid source oxygen reading')
        return {'timestampLocal': _local_source_stamp(value['timestampLocal'], day, zone, fetched), 'value': value['value']}
    if spec == 'localReadinessScores':
        return _local_scores(value, day, zone, fetched)
    if spec == 'localRecoveryHours':
        return _local_recovery(value, day, zone, fetched)
    if spec == 'sleepInterval':
        if not isinstance(value, dict) or set(value) != {'startAt', 'endAt'}:
            raise ValueError('Invalid sleep interval')
        start, end = value['startAt'], value['endAt']
        _local_time(start, zone)
        stop = _local_time(end, zone)
        if stop.date() != day or not 0 < end - start <= 25 * 3600000 or stop > fetched:
            raise ValueError('Invalid sleep interval')
        return dict(startAt=start, endAt=end)
    if spec[0] == 'series':
        if not isinstance(value, list) or len(value) > MAX_POINTS:
            raise ValueError('Invalid series')
        points = {}
        for point in value:
            if not isinstance(point, dict) or set(point) != {'timestamp', 'value'}:
                raise ValueError('Invalid normalized point')
            ms, reading = point['timestamp'], point['value']
            local = _local_time(ms, zone)
            if local.date() != day or local > fetched:
                raise ValueError('Sample belongs to another day or future')
            if reading is not None and not _number(reading, spec[1]):
                raise ValueError('Invalid sample')
            if ms in points and points[ms] != reading:
                raise ValueError('Conflicting same-timestamp samples')
            points[ms] = reading
        # A null may mark a break between real observations. An entirely empty
        # response is not evidence that previously saved observations vanished.
        if not any(v is not None for v in points.values()):
            return None
        return [{ 'timestamp': t, 'value': points[t]} for t in sorted(points)]
    if not _number(value, spec):
        raise ValueError('Invalid normalized reading')
    return value


def _scope(directory, db, scope, namespace=FOLDER, *, source=None):
    if source is not None:
        if namespace != FOLDER:
            raise ValueError('Ambiguous source namespace')
        namespace,_ = _contract(source)
    if namespace not in backup_namespaces():
        raise ValueError('Unsupported source namespace')
    if not isinstance(scope, tuple) or len(scope) != 2 or not all(
            isinstance(part, str) and _HASH.fullmatch(part) for part in scope):
        raise ValueError('Missing verified archive and owner scope')
    path = retention._plain(directory)
    if retention.checked_bound_scope(path, db, {'account': scope[1]}) != scope:
        raise ValueError('Different verified archive or owner')
    return retention._plain(path / namespace / scope[0] / scope[1])


def _encode(data):
    raw = json.dumps(data, allow_nan=False, sort_keys=True, separators=(',', ':')).encode('utf-8')
    if len(raw) > MAX_BYTES:
        raise ValueError('Snapshot shard size limit')
    return raw


def _fresh(day, scope):
    return {'kind': KIND, 'archive': scope[0], 'account': scope[1],
            'date': str(day), 'sources': {}}


def _validate(raw, day, scope, zone, now, fields_map=FIELDS):
    if (not isinstance(raw, dict) or set(raw) != {'kind', 'archive', 'account', 'date', 'sources'}
            or any(raw[k] != v for k, v in _fresh(day, scope).items() if k != 'sources')
            or not isinstance(raw['sources'], dict)):
        raise ValueError('Invalid snapshot envelope')
    for source, producers in raw['sources'].items():
        if source not in fields_map or not isinstance(producers, dict) or set(producers) - set(PRODUCERS):
            raise ValueError('Invalid source')
        for fields in producers.values():
            if not isinstance(fields, dict) or set(fields) - set(fields_map[source]):
                raise ValueError('Invalid archived fields')
            for key, entry in fields.items():
                if not isinstance(entry, dict) or set(entry) != {'requestedAt', 'fetchedAt', 'value'}:
                    raise ValueError('Invalid observation')
                started, fetched = _instant(entry['requestedAt']), _instant(entry['fetchedAt'])
                if started > fetched or fetched > now or day > fetched.astimezone(zone).date():
                    raise ValueError('Invalid observation timing')
                if day > now.astimezone(zone).date():
                    raise ValueError('Future observation date')
                spec = fields_map[source][key]
                if _field(entry['value'], spec, day, zone, fetched) != entry['value'] or entry['value'] is None:
                    raise ValueError('Invalid archived value')
    return raw


def _load(path, day, scope, zone, now, fields_map=FIELDS):
    path = retention._plain(path)
    try:
        data = retention._get(path, MAX_BYTES)
    except FileNotFoundError:
        return _fresh(day, scope)
    return _validate(json.loads(data), day, scope, zone, now, fields_map)


def _replace(path, raw):
    # Same-directory temp + fsync + atomic replacement. A process killed
    # before replacement leaves the previous complete shard readable.
    fd, name = tempfile.mkstemp(prefix='.daily-', suffix='.part', dir=path.parent)
    try:
        with os.fdopen(fd, 'wb') as f:
            f.write(raw)
            f.flush()
            os.fsync(f.fileno())
        os.replace(name, path)
        if os.name != 'nt':
            directory = os.open(path.parent, os.O_RDONLY | getattr(os, 'O_DIRECTORY', 0))
            try:
                os.fsync(directory)
            finally:
                os.close(directory)
    finally:
        Path(name).unlink(missing_ok=True)


def _combine_series(old, new):
    # Never erase a confirmed point with a newer gap, or remove earlier
    # intraday observations merely because the next response is shorter.
    combined = {p['timestamp']: p['value'] for p in old}
    for point in new:
        if point['value'] is not None or point['timestamp'] not in combined:
            combined[point['timestamp']] = point['value']
    if len(combined) > MAX_POINTS:
        raise ValueError('Combined series too large')
    return [{'timestamp': t, 'value': combined[t]} for t in sorted(combined)]


def _combine_weights(old, new):
    # A date-only response cannot establish the latest of two distinct samples.
    # Refine it only when the newly timestamped set matches uniquely.
    a = {r['measuredAtMs']: r['grams'] for r in old}
    b = {r['measuredAtMs']: r['grams'] for r in new}
    if None in a or None in b:
        if None in a and None in b:
            if a[None] != b[None]:
                raise ValueError('Ambiguous changed date-only weight')
            return old
        undated, dated = (a[None], b) if None in a else (b[None], a)
        if sum(grams == undated for grams in dated.values()) != 1:
            raise ValueError('Cannot identify undated scale measurement')
        return [{'measuredAtMs': t, 'grams': dated[t]} for t in sorted(dated)]
    a.update(b)
    if len(a) > 256:
        raise ValueError('Combined scale samples exceed daily bound')
    return [{'measuredAtMs': t, 'grams': a[t]} for t in sorted(a)]


def save_day(directory, db, scope, *, day, source_date, source, producer,
             values, requested_at, fetched_at, zone):
    """Persist only already source-validated values under the caller's lease.

    The lease must cover both this call and its producer's identity check. The
    original request-start stamp is a version fence, not arrival time. A stale
    response cannot overwrite a more recent one; equal-start conflicts preserve
    the existing value. Returns a count; no identifiers or values in diagnostics.
    """
    now = datetime.now(timezone.utc)
    target = _day(day)
    if source_date != day:
        raise ValueError('Different observed date')
    namespace, fields_map = _contract(source)
    if producer not in PRODUCERS:
        raise ValueError('Unsupported producer')
    started, fetched = _instant(requested_at), _instant(fetched_at)
    if started > fetched or fetched > now or target > fetched.astimezone(zone).date():
        raise ValueError('Invalid request timing')
    if not isinstance(values, dict) or set(values) - set(fields_map[source]):
        raise ValueError('Unexpected normalized fields')
    checked = {}
    for key, value in values.items():
        valid = _field(value, fields_map[source][key], target, zone, fetched)
        if valid is not None:
            checked[key] = valid
    # No disk change whatsoever on an empty observation, including no folder.
    if not checked:
        _scope(directory, db, scope, namespace)
        return 0
    with retention._lock(directory):
        folder = _scope(directory, db, scope, namespace)
        folder.mkdir(parents=True, exist_ok=True)
        path = retention._plain(folder / (day + '.json'))
        data = _load(path, target, scope, zone, datetime.now(timezone.utc), fields_map)
        fields = data['sources'].setdefault(source, {}).setdefault(producer, {})
        changed = 0
        for key, value in checked.items():
            previous = fields.get(key)
            if previous and started <= _instant(previous['requestedAt']):
                continue
            spec = fields_map[source][key]
            if previous and spec in ('ecgSummaries','ecgDetails'):
                from . import mcp_ecg
                value=mcp_ecg.combine_field(previous['value'],value,spec,target,zone,fetched)
            if previous and spec[0] == 'series':
                value = _combine_series(previous['value'], value)
            if previous and spec == 'weightSamples':
                value = _combine_weights(previous['value'], value)
            if previous and spec == 'localReadinessScores':
                value = _local_scores(previous['value'] + value, target, zone, fetched)
            if previous and spec == 'localRecoveryHours':
                value = _local_recovery(previous['value'] + value, target, zone, fetched)
            if previous and spec == 'localOxygenReading':
                old, new = (datetime.fromisoformat(row['timestampLocal']) for row in (previous['value'], value))
                if (old.tzinfo is None) != (new.tzinfo is None):
                    raise ValueError('Incomparable source oxygen reading times')
                if new < old:
                    continue
                if new == old and previous['value']['value'] != value['value']:
                    raise ValueError('Conflicting source oxygen reading')
            entry = {'value': value, 'requestedAt': _iso(started), 'fetchedAt': _iso(fetched)}
            if entry != previous:
                fields[key] = entry
                changed += 1
        if changed:
            _scope(directory, db, scope, namespace)
            _replace(path, _encode(data))
        return changed


# An ECG is immutable and owner-bound independently of other traces on
# that calendar date. Overflow keeps the original per-record and per-file
# bounds, without truncating, replacing or growing the existing daily shard.
_ECG_SIGNAL_NAME=re.compile(r'(\d{4}-\d{2}-\d{2})\.([a-f0-9]{64})\.json')


def _ecg_signal_name(day,identity):
    from . import mcp_ecg
    _day(day);identity=mcp_ecg._id(identity)
    return day+'.'+sha256(identity.encode()).hexdigest()+'.json'


def _ecg_signal_entry(raw,name,day,scope,zone,now):
    if not _ECG_SIGNAL_NAME.fullmatch(name) or name[:10]!=str(day):
        raise ValueError('Unsafe ECG signal shard')
    _validate(raw,day,scope,zone,now,ECG_FIELDS)
    if set(raw['sources'])!={'ecgReadings'} or set(raw['sources']['ecgReadings'])!={'mcp'}:
        raise ValueError('Invalid ECG signal producer')
    fields=raw['sources']['ecgReadings']['mcp']
    if set(fields)!={'details'} or len(fields['details']['value'])!=1:
        raise ValueError('Invalid ECG signal shard cardinality')
    entry=fields['details'];row=entry['value'][0]
    if _ecg_signal_name(str(day),row['summary']['id'])!=name:
        raise ValueError('Different ECG signal shard identity')
    return entry


def _ecg_signal_known(day_data,entry):
    from . import mcp_ecg
    fields=day_data.get('sources',{}).get('ecgReadings',{}).get('mcp',{})
    row=entry['value'][0];identity=row['summary']['id']
    known=next((x for x in fields.get('summaries',{}).get('value',[]) if x['id']==identity),None)
    if known is None or any(x['summary']['id']==identity for x in fields.get('details',{}).get('value',[])):
        raise ValueError('Unknown or duplicate ECG signal shard identity')
    mcp_ecg._merge_dict(known,row['summary'])


def save_ecg_signal(directory,db,scope,*,day,detail,requested_at,fetched_at,zone):
    # Explicit overflow only; a duplicate inline signal must never be split
    # or overwritten. Validate the existing summary and time/version fence.
    target=_day(day)
    started,fetched=_instant(requested_at),_instant(fetched_at)
    now=datetime.now(timezone.utc)
    if started>fetched or fetched>now or target>fetched.astimezone(zone).date():
        raise ValueError('Invalid ECG signal timing')
    value=_field([detail],'ecgDetails',target,zone,fetched)
    if value is None or len(value)!=1:raise ValueError('Invalid ECG signal')
    name=_ecg_signal_name(day,value[0]['summary']['id'])
    with retention._lock(directory):
        folder=_scope(directory,db,scope,ECG_FOLDER)
        day_data=_load(folder/(day+'.json'),target,scope,zone,now,ECG_FIELDS)
        path=retention._plain(folder/name)
        try:
            old=_ecg_signal_entry(json.loads(retention._get(path,MAX_BYTES)),name,target,scope,zone,now)
        except FileNotFoundError:old=None
        if old is not None:
            _ecg_signal_known(day_data,old)
            if started<=_instant(old['requestedAt']):return 0
            from . import mcp_ecg
            value=mcp_ecg.combine_field(old['value'],value,'ecgDetails',target,zone,fetched)
        entry={'value':value,'requestedAt':_iso(started),'fetchedAt':_iso(fetched)}
        _ecg_signal_known(day_data,entry)
        raw=_fresh(target,scope);raw['sources']={'ecgReadings':{'mcp':{'details':entry}}}
        _ecg_signal_entry(raw,name,target,scope,zone,now)
        _scope(directory,db,scope,ECG_FOLDER)
        _replace(path,_encode(raw))
        return 1


def read_ecg_signal(directory,db,scope,*,day,identity,zone):
    target=_day(day);folder=_scope(directory,db,scope,ECG_FOLDER)
    name=_ecg_signal_name(day,identity);now=datetime.now(timezone.utc)
    try:raw=json.loads(retention._get(folder/name,MAX_BYTES))
    except FileNotFoundError:return None
    entry=_ecg_signal_entry(raw,name,target,scope,zone,now)
    day_data=_load(folder/(day+'.json'),target,scope,zone,now,ECG_FIELDS)
    _ecg_signal_known(day_data,entry)
    _scope(directory,db,scope,ECG_FOLDER)
    return entry


def iter_ecg_signals(directory,db,scope,*,first,last,zone):
    folder=_scope(directory,db,scope,ECG_FOLDER);now=datetime.now(timezone.utc)
    cached_day=None;day_data=None
    for path in sorted(folder.glob('????-??-??.*.json')):
        if not _ECG_SIGNAL_NAME.fullmatch(path.name):raise ValueError('Invalid ECG signal shard name')
        day=_day(path.name[:10])
        if not first<=day<=last:continue
        entry=_ecg_signal_entry(json.loads(retention._get(path,MAX_BYTES)),path.name,day,scope,zone,now)
        if cached_day!=day:
            day_data=_load(folder/(str(day)+'.json'),day,scope,zone,now,ECG_FIELDS);cached_day=day
        _ecg_signal_known(day_data,entry)
        _scope(directory,db,scope,ECG_FOLDER)
        yield str(day),entry


def read_day(directory, db, scope, *, day, source, zone):
    """Read both producer candidates under a *currently verified* owner lease.

    This is archived evidence, not proof of a new source check. Consumer must
    preserve the original stamps and mark retained intraday data as stale.
    Corrupt/unbound shards fail closed; the caller must not relabel old values.
    """
    namespace, fields_map = _contract(source)
    target = _day(day)
    folder = _scope(directory, db, scope, namespace)
    now = datetime.now(timezone.utc)
    if target > now.astimezone(zone).date():
        return {}
    data = _load(folder / (day + '.json'), target, scope, zone, now, fields_map)
    _scope(directory, db, scope, namespace)
    return data['sources'].get(source, {})


def read_sources(directory, db, scope, *, first, last, sources, zone):
    """One verified identity, one atomic shard read/date per needed namespace.

    Never combine a new source into the original strict v1 daily file.
    """
    sources = tuple(dict.fromkeys(sources))
    if not sources:
        raise ValueError('Unsupported source')
    groups = {}
    for source in sources:
        namespace, fields_map = _contract(source)
        group = groups.setdefault(namespace, (fields_map, []))
        group[1].append(source)
    lo, hi = _day(first), _day(last)
    if not 0 <= (hi-lo).days < 366:
        raise ValueError('Invalid dated source range')
    folders = {namespace:_scope(directory, db, scope, namespace) for namespace in groups}
    now = datetime.now(timezone.utc)
    through = min(hi, now.astimezone(zone).date())
    result = {source:{} for source in sources}
    for offset in range((through-lo).days+1):
        target = lo + timedelta(days=offset)
        for namespace,(fields_map,requested) in groups.items():
            entries = _load(folders[namespace] / (str(target)+'.json'), target, scope, zone, now, fields_map)['sources']
            for source in requested:
                candidates = entries.get(source, {})
                if candidates:
                    result[source][str(target)] = candidates
    _scope(directory, db, scope)
    return result


def read_range(directory, db, scope, *, first, last, source, zone):
    return read_sources(directory, db, scope, first=first, last=last, sources=(source,), zone=zone)[source]


def choose_producer(candidates, required=()):
    """MCP first, Personal second, no speculative mixing of a calorie group.

    'required' is endpoint-specific. An empty required set chooses the first
    nonempty producer. Missing fields remain missing and are reported by caller.
    """
    for producer in PRODUCERS:
        fields = candidates.get(producer)
        if fields and all(key in fields for key in required):
            return {'producer': producer,
                    'fields': {key: entry['value'] for key, entry in fields.items()},
                    'stamps': {key: {'requestedAt': entry['requestedAt'],
                                     'fetchedAt': entry['fetchedAt']} for key, entry in fields.items()}}
    return None


def _iter_pack(directory, db, scope, *, zone, namespace, prefix, fields_map):
    """Yield only checked matching daily shards into the existing private backup.

    Use inside the existing backup ZIP writer. Caller owns the current binding
    lease; do not extract arbitrary ZIP paths or overwrite archives on restore.
    Historical shards grow once/day, independent of fetch count.
    """
    with retention._lock(directory):
        folder = _scope(directory, db, scope, namespace)
        if not folder.is_dir():
            return
        now = datetime.now(timezone.utc)
        hashes = {}
        for path in sorted(folder.glob('????-??-??.json')):
            target = _day(path.stem)
            raw = retention._get(path, MAX_BYTES)
            _validate(json.loads(raw), target, scope, zone, now, fields_map)
            hashes[path.name] = sha256(raw).hexdigest()
            yield prefix + path.name, raw
        if hashes:
            # Written last: an interrupted archive is visibly incomplete.
            yield prefix+'manifest.json', _encode({'kind': KIND, 'archive': scope[0],
                                                  'account': scope[1], 'files': hashes})
        if namespace==ECG_FOLDER:
            # A separate optional prefix keeps the original ECG pack byte
            # contract readable by the previous release. Restore both packs
            # atomically in the new version, with the original summary anchor.
            signals={};cached_day=None;day_data=None
            for path in sorted(folder.glob('????-??-??.*.json')):
                if not _ECG_SIGNAL_NAME.fullmatch(path.name):raise ValueError('Invalid ECG signal shard name')
                target=_day(path.name[:10])
                raw=retention._get(path,MAX_BYTES)
                entry=_ecg_signal_entry(json.loads(raw),path.name,target,scope,zone,now)
                if cached_day!=target:
                    day_data=_load(folder/(str(target)+'.json'),target,scope,zone,now,ECG_FIELDS);cached_day=target
                _ecg_signal_known(day_data,entry)
                signals[path.name]=sha256(raw).hexdigest()
                yield ECG_SIGNAL_PREFIX+path.name,raw
            if signals:
                manifest=json.dumps({'kind':KIND,'archive':scope[0],'account':scope[1],'files':signals},
                                    allow_nan=False,sort_keys=True,separators=(',',':')).encode('utf-8')
                if len(manifest)>ECG_SIGNAL_MANIFEST_MAX:raise ValueError('ECG signal backup manifest limit')
                yield ECG_SIGNAL_PREFIX+'manifest.json',manifest




def backup_namespaces():
    return (FOLDER, WEIGHT_FOLDER, SPECIAL_FOLDER, TOLERANCE_FOLDER, ENDURANCE_FOLDER, ECONOMY_FOLDER,
            HEALTH_EXTENDED_FOLDER, RECOVERY_FOLDER, SLEEP_DETAIL_FOLDER, ECG_FOLDER)


def iter_backup_entries(directory, db, scope, *, zone, namespace=None):
    """Each namespace gets its own trailing manifest; v1 readers ignore extras."""
    packs = ((FOLDER,PREFIX,FIELDS), (WEIGHT_FOLDER,WEIGHT_PREFIX,WEIGHT_FIELDS),
             (SPECIAL_FOLDER,SPECIAL_PREFIX,SPECIAL_FIELDS),
             (TOLERANCE_FOLDER,TOLERANCE_PREFIX,TOLERANCE_FIELDS),
             (ENDURANCE_FOLDER,ENDURANCE_PREFIX,ENDURANCE_FIELDS),
             (ECONOMY_FOLDER,ECONOMY_PREFIX,ECONOMY_FIELDS),
             (HEALTH_EXTENDED_FOLDER,HEALTH_EXTENDED_PREFIX,HEALTH_EXTENDED_FIELDS),
             (RECOVERY_FOLDER,RECOVERY_PREFIX,RECOVERY_FIELDS),
             (SLEEP_DETAIL_FOLDER,SLEEP_DETAIL_PREFIX,SLEEP_DETAIL_FIELDS),
             (ECG_FOLDER,ECG_PREFIX,ECG_FIELDS))
    if namespace is not None and namespace not in backup_namespaces():
        raise ValueError('Unsupported source namespace')
    for folder,prefix,fields_map in packs:
        if namespace is None or namespace == folder:
            yield from _iter_pack(directory, db, scope, zone=zone, namespace=folder,
                                  prefix=prefix, fields_map=fields_map)


def _restore_pack(zippath, directory, db, scope, *, zone, namespace, prefix, fields_map):
    """Explicit *offline* restore of a verified matching-account daily pack.

    Caller must already have provisioned the target Studio/account binding
    and must obtain the project's normal restore approvals. No overwrite of
    even one existing shard; all ZIP members are validated before publication.
    The backup's old database fingerprint is rebound only to the same owner.
    """
    folder = _scope(directory, db, scope, namespace)
    with retention._lock(directory), ZipFile(zippath) as z:
        if _scope(directory, db, scope, namespace) != folder or folder.exists():
            raise ValueError('Destination already initialized')
        def read_manifest(pack_prefix,cap,required):
            infos=[i for i in z.infolist() if i.filename.startswith(pack_prefix)]
            if not infos and not required:return None,[]
            if not infos or len(infos)!=len({i.filename for i in infos}):raise ValueError('Missing or duplicate daily entries')
            manifest_info=next((i for i in infos if i.filename==pack_prefix+'manifest.json'),None)
            if (manifest_info is None or manifest_info.file_size>cap or manifest_info.compress_size>cap
                    or manifest_info.flag_bits&1 or manifest_info.is_dir()):
                raise ValueError('Missing or invalid daily backup manifest')
            manifest=json.loads(z.read(manifest_info))
            infos.remove(manifest_info)
            if (not isinstance(manifest,dict) or set(manifest)!={'kind','archive','account','files'}
                    or manifest['kind']!=KIND or manifest['account']!=scope[1]
                    or not isinstance(manifest['archive'],str) or not _HASH.fullmatch(manifest['archive'])
                    or not isinstance(manifest['files'],dict) or not infos
                    or set(manifest['files'])!={i.filename[len(pack_prefix):] for i in infos}):
                raise ValueError('Incomplete daily pack or different owner')
            return manifest,infos
        manifest,infos=read_manifest(prefix,MAX_BYTES,True)
        members=[(info,prefix,manifest,False) for info in infos]
        if namespace==ECG_FOLDER:
            signal_manifest,signal_infos=read_manifest(ECG_SIGNAL_PREFIX,ECG_SIGNAL_MANIFEST_MAX,False)
            if signal_manifest and signal_manifest['archive']!=manifest['archive']:
                raise ValueError('Mixed backup database scopes')
            members.extend((info,ECG_SIGNAL_PREFIX,signal_manifest,True) for info in signal_infos)
        parent = retention._plain(folder.parent)
        parent.mkdir(parents=True, exist_ok=True)
        now = datetime.now(timezone.utc)
        old_scope = None
        with tempfile.TemporaryDirectory(prefix='.daily-restore-', dir=parent) as tmp:
            stage = Path(tmp)
            for info,pack_prefix,manifest,signal in members:
                name = info.filename[len(pack_prefix):]
                valid_name=_ECG_SIGNAL_NAME.fullmatch(name) if signal else re.fullmatch(r'\d{4}-\d{2}-\d{2}\.json',name)
                if (not valid_name or info.is_dir()
                        or info.file_size > MAX_BYTES or info.compress_size > MAX_BYTES or info.flag_bits & 1):
                    raise ValueError('Unsafe daily backup member')
                day = _day(name[:10])
                raw = z.read(info)
                if len(raw) > MAX_BYTES or sha256(raw).hexdigest() != manifest['files'][name]:
                    raise ValueError('Daily backup member exceeds limit or failed integrity')
                data = json.loads(raw)
                if not isinstance(data, dict) or data.get('account') != scope[1]:
                    raise ValueError('Different backup account')
                old = data.get('archive')
                if old != manifest['archive']:
                    raise ValueError('Invalid backup database binding')
                current = (old, scope[1])
                if old_scope is not None and current != old_scope:
                    raise ValueError('Mixed backup database scopes')
                old_scope = current
                if signal:_ecg_signal_entry(data,name,day,old_scope,zone,now)
                else:_validate(data, day, old_scope, zone, now, fields_map)
                data['archive'] = scope[0]
                if signal:_ecg_signal_entry(data,name,day,scope,zone,now)
                else:_validate(data, day, scope, zone, now, fields_map)
                with (stage / name).open('xb') as f:
                    f.write(_encode(data))
                    f.flush()
                    os.fsync(f.fileno())
            if namespace==ECG_FOLDER:
                for signal_path in stage.glob('????-??-??.*.json'):
                    day=_day(signal_path.name[:10])
                    entry=_ecg_signal_entry(json.loads(retention._get(signal_path,MAX_BYTES)),signal_path.name,day,scope,zone,now)
                    _ecg_signal_known(_load(stage/(str(day)+'.json'),day,scope,zone,now,ECG_FIELDS),entry)
            if _scope(directory, db, scope, namespace) != folder or folder.exists():
                raise ValueError('Destination changed during restore')
            # Same-filesystem directory rename under the shared archive lock,
            # with no pre-existing folder, publishes the complete pack once.
            stage.rename(folder)
    return len(members)


def restore_entries(zippath, directory, db, scope, *, zone, source=None):
    if source not in (None,'weight'):
        raise ValueError('Unsupported archive namespace')
    if source=='weight':
        return _restore_pack(zippath, directory, db, scope, zone=zone,
                             namespace=WEIGHT_FOLDER,prefix=WEIGHT_PREFIX,fields_map=WEIGHT_FIELDS)
    return _restore_pack(zippath, directory, db, scope, zone=zone,
                         namespace=FOLDER, prefix=PREFIX, fields_map=FIELDS)


def restore_special_entries(zippath, directory, db, scope, *, zone):
    return _restore_pack(zippath, directory, db, scope, zone=zone,
                         namespace=SPECIAL_FOLDER, prefix=SPECIAL_PREFIX,
                         fields_map=SPECIAL_FIELDS)


def restore_tolerance_entries(zippath, directory, db, scope, *, zone):
    return _restore_pack(zippath, directory, db, scope, zone=zone,
                         namespace=TOLERANCE_FOLDER, prefix=TOLERANCE_PREFIX,
                         fields_map=TOLERANCE_FIELDS)


def restore_endurance_entries(zippath, directory, db, scope, *, zone):
    return _restore_pack(zippath, directory, db, scope, zone=zone,
                         namespace=ENDURANCE_FOLDER, prefix=ENDURANCE_PREFIX,
                         fields_map=ENDURANCE_FIELDS)


def restore_economy_entries(zippath, directory, db, scope, *, zone):
    return _restore_pack(zippath, directory, db, scope, zone=zone,
                         namespace=ECONOMY_FOLDER, prefix=ECONOMY_PREFIX, fields_map=ECONOMY_FIELDS)


def restore_health_extended_entries(zippath, directory, db, scope, *, zone):
    return _restore_pack(zippath, directory, db, scope, zone=zone,
                         namespace=HEALTH_EXTENDED_FOLDER, prefix=HEALTH_EXTENDED_PREFIX, fields_map=HEALTH_EXTENDED_FIELDS)


def restore_recovery_entries(zippath, directory, db, scope, *, zone):
    return _restore_pack(zippath, directory, db, scope, zone=zone, namespace=RECOVERY_FOLDER,
                         prefix=RECOVERY_PREFIX, fields_map=RECOVERY_FIELDS)


def restore_sleep_detail_entries(zippath, directory, db, scope, *, zone):
    return _restore_pack(zippath, directory, db, scope, zone=zone, namespace=SLEEP_DETAIL_FOLDER,
                         prefix=SLEEP_DETAIL_PREFIX, fields_map=SLEEP_DETAIL_FIELDS)


def restore_ecg_entries(zippath, directory, db, scope, *, zone):
    return _restore_pack(zippath,directory,db,scope,zone=zone,namespace=ECG_FOLDER,prefix=ECG_PREFIX,fields_map=ECG_FIELDS)
