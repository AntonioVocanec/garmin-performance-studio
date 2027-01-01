"""Adapter between existing Garmin DTO readers and verified local daily shards.

Only explicitly dated, consumer-used normalized fields are captured. Responses
reconstructed after a restart are always stale/partial, never new source checks.
Caller owns the bound source lease; this module never obtains one or calls Garmin.
"""
from datetime import timedelta
import re
from . import daily_source_archive as archive, period_archive_retention as retention
from . import mcp_health_contracts as health_contracts

# Existing DTO names; no new API contract or renamed fields required.
_SUMMARY = {
    'activeCalories': ('calories', 'burnedActive'), 'restingCalories': ('calories', 'burnedResting'),
    'totalCalories': ('calories', 'burnedTotal'), 'steps': ('movement', 'steps'),
    'stepGoal': ('movement', 'stepGoal'), 'floorsAscended': ('movement', 'floorsAscended'),
    'floorsDescended': ('movement', 'floorsDescended'), 'minHeartRate': ('heartRate', 'minValue'),
    'maxHeartRate': ('heartRate', 'maxValue'), 'summaryRestingHeartRate': ('heartRate', 'restingValue'),
    'moderateMinutes': ('intensityMinutes', 'moderate'), 'vigorousMinutes': ('intensityMinutes', 'vigorous'),
    'intensityGoalMinutes': ('intensityMinutes', 'goal'), 'hydrationMl': ('hydration', 'consumedInMl'),
    'hydrationGoalMl': ('hydration', 'goalInMl'), 'dayRespiration': ('respiration', 'avgValue'),
    'daySpO2': ('pulseOx', 'avgValue'), 'daySpO2Latest': ('pulseOx', 'latestValue'),
    'bodyBatteryLatest': ('bodyBattery', 'latestValue'), 'bodyBatteryMinimum': ('bodyBattery', 'minValue'),
    'bodyBatteryMaximum': ('bodyBattery', 'maxValue'),
}
_SLEEP = {
    'score': 'sleepScore', 'totalSeconds': 'sleepTimeSeconds', 'napSeconds': 'napTimeSeconds',
    'deepSeconds': 'deepSleepSeconds', 'lightSeconds': 'lightSleepSeconds',
    'remSeconds': 'remSleepSeconds', 'awakeSeconds': 'awakeSeconds',
    'averageHeartRate': 'averageHeartRate', 'averageRespiration': 'averageRespiration',
    'averageSpO2': 'averageSpO2',
}
_SCALARS = {
    'hrv': {'hrvLastNight': 'lastNightAvg', 'hrvWeeklyAvg': 'weeklyAvg'},
    'heartRate': {'restingHeartRate': 'restingHeartRate',
                  'restingHeartRate7d': 'lastSevenDaysAvgRestingHeartRate'},
    'steps': {'steps': 'totalSteps', 'stepGoal': 'stepGoal'},
    'stress': {'stressLevel': 'overallStressLevel', 'restStressSeconds': 'restStressDuration'},
    'bodyBattery': {'bodyBatteryCharged': 'charged', 'bodyBatteryDrained': 'drained'},
}


# Installed local MCP get_stats() curates these fields from SDK get_stats(),
# which directly delegates to get_user_summary(). These are not projections
# guessed from arbitrary nested keys. avgWakingRespirationValue is deliberately
# NOT mapped into the distinct day-average respiration contract.
_MCP_SUMMARY = {
    'totalSteps': ('movement','steps','steps'),
    'dailyStepGoal': ('movement','stepGoal','stepGoal'),
    'floorsAscended': ('movement','floorsAscended','floorsAscended'),
    'floorsDescended': ('movement','floorsDescended','floorsDescended'),
    'minHeartRate': ('heartRate','minValue','minHeartRate'),
    'maxHeartRate': ('heartRate','maxValue','maxHeartRate'),
    'restingHeartRate': ('heartRate','restingValue','summaryRestingHeartRate'),
    'moderateIntensityMinutes': ('intensityMinutes','moderate','moderateMinutes'),
    'vigorousIntensityMinutes': ('intensityMinutes','vigorous','vigorousMinutes'),
    'intensityMinutesGoal': ('intensityMinutes','goal','intensityGoalMinutes'),
    'bodyBatteryMostRecentValue': ('bodyBattery','latestValue','bodyBatteryLatest'),
    'bodyBatteryHighestValue': ('bodyBattery','maxValue','bodyBatteryMaximum'),
    'bodyBatteryLowestValue': ('bodyBattery','minValue','bodyBatteryMinimum'),
    'averageSpo2': ('pulseOx','avgValue','daySpO2'),
}


def mcp_summary_row(raw, day, owner):
    from nutrition.mcp_daily_energy import energy_fragment, _profile_id
    from hashlib import sha256
    if not isinstance(raw, dict) or raw.get('calendarDate') != day:
        raise ValueError('Unverified summary day')
    ids = [raw[k] for k in ('userProfilePK','userProfilePk','userProfileId','ownerId','profileId') if k in raw]
    if not ids or any(_profile_id(x) is None or sha256(str(x).encode()).hexdigest()!=owner[1] for x in ids):
        raise ValueError('Unverified summary owner')
    # energy_fragment allows its established strict profile aliases. Reuse its
    # unit/field contract even if the validated raw id uses the profileId key.
    energy_raw = {**raw, 'userProfileId': ids[0]}
    row = energy_fragment(energy_raw, archive._day(day), ids[0]) or {'calendarDate':day}
    for wire,(group,key,field) in _MCP_SUMMARY.items():
        value = raw.get(wire)
        if archive._number(value, archive.FIELDS['dailySummaries'][field]):
            row.setdefault(group,{})[key]=value
    # Consume only the existing exact summary DTO units if present in the
    # already validated response. No guessing alternate Garmin field names.
    row.update(health_contracts.summary_health(raw, day, owner))
    return row


def capture_mcp_observation(core,tool,day,path,params,data,raw,scope,requested,fetched,*,directory=None):
    """One already bound response; preserve exact, non-equivalent fields separately.

    Do not copy sleep-only values to daily summaries. All writes below are bound
    to the same date and caller's verified producer lease. No extra reads.
    """
    folder = retention.root() if directory is None else directory
    if tool == 'get_sleep_data':
        dto = raw.get('dailySleepDTO')
        # Same-night alternate field spellings that the installed MCP's own
        # sleep summary uses. Explicit native DTO values win.
        row = dict(dto)
        if row.get('awakeDurationSeconds') is None and row.get('awakeSeconds') is None:
            value = dto.get('awakeSleepSeconds')
            if archive._number(value, archive.DURATION): row['awakeSeconds']=value
        oxygen = raw.get('wellnessSpO2SleepSummaryDTO')
        if isinstance(oxygen,dict) and oxygen.get('calendarDate',day)==day:
            values = [oxygen[k] for k in ('averageSPO2','averageSpo2') if k in oxygen and oxygen[k] is not None]
            if (row.get('averageSpO2Value') is None and row.get('averageSpO2') is None
                    and values and all(archive._number(v,archive.PCT) and v==values[0] for v in values)):
                row['averageSpO2']=values[0]
        data = {'dailySleepDTO':row}
    total = capture(core,path,params,data,'mcp',scope,requested,fetched,directory=folder)
    extras = {}
    if tool == 'get_sleep_data':
        from .sleep_detail import ingest
        total += ingest(core, scope, day, raw, requested, fetched, directory=folder)
        sleep = _projection(core,'sleep',row,archive._day(day))
        extras['hrv'] = {'hrvLastNight':raw.get('avgOvernightHrv')}
        # If the raw sleep response carries an original, explicitly dated
        # HRV summary, preserve its weekly metric without replacing the
        # separately sourced nightly HRV. Curated/fallback dates do not qualify.
        extras['hrv']['hrvWeeklyAvg'] = health_contracts.raw_hrv_fields(raw, day, scope).get('hrvWeeklyAvg')
        extras['healthStatus'] = {
            'nightHeartRate':sleep.get('averageHeartRate'),
            'nightHrv':raw.get('avgOvernightHrv'),
            'nightRespiration':sleep.get('averageRespiration'),
            'nightSpO2':sleep.get('averageSpO2'),
            'skinTemperatureDeviationC':raw.get('avgSkinTempDeviationC') if raw.get('skinTempDataExists') is not False else None}
    elif tool == 'get_user_summary':
        extras['stress']={'stressLevel':raw.get('averageStressLevel'),
                          'restStressSeconds':health_contracts.stress_duration(raw, day)}
        extras['bodyBattery']={'bodyBatteryCharged':raw.get('bodyBatteryChargedValue'),
                               'bodyBatteryDrained':raw.get('bodyBatteryDrainedValue')}
    elif tool == 'get_stress_data':
        extras['stress']={'stressLevel':raw.get('avgStressLevel'),
                          'restStressSeconds':health_contracts.stress_duration(raw, day)}
    for source,fields in extras.items():
        values = {k:v for k,v in fields.items() if archive._number(v,archive.FIELDS[source][k])}
        if values:
            total += archive.save_day(folder,core.ARCHIVE_PATH,scope,day=day,source_date=day,source=source,
                                      producer='mcp',values=values,requested_at=requested,
                                      fetched_at=fetched,zone=core.LOCAL_TZ)
    return total


def _request(path, params):
    params = params or {}
    ranges = {
        'usersummary-service/v2/dailysummaries': 'dailySummaries',
        'sleep-service/sleep/dailySleepSummariesByDate': 'sleep',
        'wellness-service/wellness/bodyBattery/reports/daily': 'bodyBattery',
    }
    singles = {
        'sleep-service/sleep/dailySleep': 'sleep',
        'wellness-service/wellness/dailyHeartRate': 'heartRate',
    }
    if path in ranges:
        source, lo, hi, single = ranges[path], params.get('startDate'), params.get('endDate'), False
    elif path in singles:
        source, lo, hi, single = singles[path], params.get('date'), params.get('date'), True
    else:
        match = re.fullmatch(r'hrv-service/hrv/daily/(\d{4}-\d{2}-\d{2})/(\d{4}-\d{2}-\d{2})', path)
        if match:
            source, lo, hi, single = 'hrv', *match.groups(), False
        else:
            match = re.fullmatch(r'usersummary-service/stats/(steps|stress)/daily/(\d{4}-\d{2}-\d{2})/(\d{4}-\d{2}-\d{2})', path)
            if match:
                source, lo, hi, single = *match.groups(), False
            else:
                match = re.fullmatch(r'wellness-service/wellness/dailyStress/(\d{4}-\d{2}-\d{2})', path)
                if not match:
                    return None
                source, lo, hi, single = 'bodyBatteryIntraday', match[1], match[1], True
    first, last = archive._day(lo), archive._day(hi)
    if not 0 <= (last - first).days < 366:
        raise ValueError('Invalid dated source range')
    return source, first, last, single


def _points(points, key):
    return [{'timestamp': p['timestamp'], 'value': p[key]} for p in points]


def _projection(core, source, row, day):
    text = str(day)
    if source == 'dailySummaries':
        vals = core.normalize_daily_summary([row], day)
    elif source == 'sleep':
        vals = core.normalize_sleep(row, [], target=day)
        if vals['date'] != text:
            return {}
        if vals.get('startAt') is not None and vals.get('endAt') is not None:
            vals['interval'] = {'startAt': vals['startAt'], 'endAt': vals['endAt']}
    else:
        vals = {key: core.as_number(core.find_value(row, {dto})) for key, dto in _SCALARS.get(source, {}).items()}
        if source == 'steps' and vals['steps'] is None:
            vals['steps'] = core.as_number(core.find_value(row, {'steps'}))
        if source == 'stress' and vals['stressLevel'] is None:
            vals['stressLevel'] = core.as_number(core.find_value(row, {'stressLevel'}))
        if source == 'heartRate':
            vals['points'] = _points(core.intraday(row, {'ok': True}, text, core.LOCAL_TZ, 'hr')['points'], 'value')
        elif source == 'bodyBattery':
            vals['points'] = _points(core.body_battery_day_series(row, text)['points'], 'level')
        elif source == 'bodyBatteryIntraday':
            vals['batteryPoints'] = _points(core.body_battery_day_series({}, text, row)['points'], 'level')
            vals['stressPoints'] = _points(core.intraday(row, {'ok': True}, text, core.LOCAL_TZ, 'stress')['points'], 'value')
    return {key: val for key, val in vals.items() if key in archive.FIELDS[source] and val is not None}


def capture(core, path, params, data, producer, scope, requested_at, fetched_at, *, directory=None):
    """Call only for a new successful verified provider read, not cached data.

    Coverage is per source calendar date, not the queried interval. Any
    contradictory duplicate datum for that date leaves existing history intact.
    """
    contract = _request(path, params)
    if contract is None:
        return 0
    source, first, last, single = contract
    fetched = archive._instant(fetched_at)
    grouped, conflicts = {}, set()
    for day, row in core._dated_measurements(data):
        if not first <= day <= last:
            continue
        vals = _projection(core, source, row, day)
        group = grouped.setdefault(day, {})
        for key, value in vals.items():
            try:
                value = archive._field(value, archive.FIELDS[source][key], day, core.LOCAL_TZ, fetched)
            except (ValueError, TypeError, OverflowError, OSError):
                # Refusing a malformed field may still preserve other genuine
                # measurements for the same date; do not coerce it to zero.
                continue
            if value is None:
                continue
            if key in group and group[key] != value:
                conflicts.add(day)
            else:
                group[key] = value
    total = 0
    folder = retention.root() if directory is None else directory
    for day, values in grouped.items():
        if day not in conflicts:
            total += archive.save_day(folder, core.ARCHIVE_PATH, scope, day=str(day), source_date=str(day),
                                      source=source, producer=producer, values=values, requested_at=requested_at,
                                      fetched_at=fetched_at, zone=core.LOCAL_TZ)
    return total


def _dto(source, day, values):
    row = {'calendarDate': day}
    if source == 'dailySummaries':
        for field, (group, key) in _SUMMARY.items():
            if field in values:
                row.setdefault(group, {})[key] = values[field]
    elif source == 'sleep':
        for field, key in _SLEEP.items():
            if field in values:
                row[key] = values[field]
        if 'sleepTargetMinutes' in values:
            row['sleepNeed'] = {'actual': values['sleepTargetMinutes']}
        if 'interval' in values:
            row['sleepStartTimestampGMT'] = values['interval']['startAt']
            row['sleepEndTimestampGMT'] = values['interval']['endAt']
    else:
        row.update({key: values[field] for field, key in _SCALARS.get(source, {}).items() if field in values})
        def array(field, dto, measured=False):
            if field in values:
                row[dto] = [[p['timestamp'], p['value'], 'MEASURED'] if measured else
                            [p['timestamp'], p['value']] for p in values[field]]
        if source == 'heartRate':
            array('points', 'heartRateValuesArray')
        elif source == 'bodyBattery':
            array('points', 'bodyBatteryValuesArray')
        elif source == 'bodyBatteryIntraday':
            array('stressPoints', 'stressValuesArray')
            array('batteryPoints', 'bodyBatteryValuesArray', measured=True)
            if 'batteryPoints' in values:
                row['bodyBatteryValueDescriptorsDTOList'] = [
                    {'bodyBatteryValueDescriptorKey': k, 'bodyBatteryValueDescriptorIndex': i}
                    for i, k in enumerate(('timestamp', 'bodyBatteryLevel', 'bodyBatteryStatus'))
                ]
    return row


def read_local_api(core, path, params, scope, *, directory=None):
    """Return original-shaped but explicitly incomplete retained DTOs or None.

    Only a verified bound owner may call. Do not mix fields from different
    producers within a source/day; nutrition's energy group remains coherent.
    """
    contract = _request(path, params)
    if contract is None:
        return None
    source, first, last, single = contract
    folder = retention.root() if directory is None else directory
    rows, stamps = [], []
    families=(source,'bodyBatteryIntraday') if source=='bodyBattery' else (source,)
    tables=archive.read_sources(folder,core.ARCHIVE_PATH,scope,first=str(first),last=str(last),
                                sources=families,zone=core.LOCAL_TZ)
    candidates_by_day=tables[source]
    if source == 'bodyBattery':
        detail = tables['bodyBatteryIntraday']
        for day, producers in detail.items():
            for producer, fields in producers.items():
                points = fields.get('batteryPoints')
                if points:
                    # No summing/deducing levels from charge/drain, no mixing
                    # providers; accept measured samples if report has no stream.
                    candidates_by_day.setdefault(day,{}).setdefault(producer,{}).setdefault('points',points)
    for day, candidates in sorted(candidates_by_day.items()):
        selected = archive.choose_producer(candidates)
        if selected:
            rows.append(_dto(source, day, selected['fields']))
            if source == 'dailySummaries' and selected['producer'] == 'mcp' and day == str(last):
                from nutrition.mcp_daily_energy import awaiting_confirmation
                if awaiting_confirmation(core, scope, day, candidates['mcp'], candidates_by_day, directory=folder):
                    rows[-1]['energyPending'] = True
            stamps.extend(archive._instant(v['fetchedAt']) for v in selected['stamps'].values())
    if not rows:
        return None
    # Retained evidence is not a successful fresh provider response. The
    # oldest represented field stamp gives conservative source-level freshness.
    return {'ok': True, 'data': ({'dailySleepDTO': rows[0]} if single and source == 'sleep'
                                 else rows[0] if single else rows),
            'freshness': 'stale', 'partial': True, '_noSourceRead': True,
            '_fetchedAt': archive._iso(min(stamps)), '_persistedDaily': True}
