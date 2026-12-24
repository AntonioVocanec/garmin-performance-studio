"""Conservative first rollout of owner-bound passive daily API projections.

Only exact same-date steps and heart-rate consumer contracts are covered here.
Other persisted fields remain available for dedicated compatible consumers;
partial DTOs must never displace a more complete existing source route.
"""
from . import daily_source_api as api, daily_source_archive as archive, period_archive_retention as retention


def registered(path, params):
    contract=api._request(path,params)
    return contract is not None and contract[0] in (
        'dailySummaries','sleep','hrv','heartRate','steps','stress','bodyBattery','bodyBatteryIntraday')


def read_registered(core,path,params,scope):
    if not registered(path,params):
        return None
    return api.read_local_api(core,path,params,scope)


def _contract(path, params):
    contract = api._request(path, params)
    if contract is None:
        return None
    source, first, last, single = contract
    if source not in ('steps', 'heartRate') or first != last:
        return None
    return source, str(first), single


def read_exact(core, path, params, scope):
    contract = _contract(path, params)
    if contract is None:
        return None
    source, day, single = contract
    result = api.read_local_api(core, path, params, scope)
    if result is None:
        return None
    data = result.get('data')
    if single:
        row = data
    elif isinstance(data, list) and len(data) == 1:
        row = data[0]
    else:
        return None
    if not isinstance(row, dict) or row.get('calendarDate') != day:
        return None
    # Artifact fields are already finite, date-scoped and validated in the
    # private store. Explicit zero is a valid step reading, never an absence.
    if source == 'steps':
        required = ('totalSteps', 'stepGoal')
    else:
        required = ('restingHeartRate', 'lastSevenDaysAvgRestingHeartRate')
        if not isinstance(row.get('heartRateValuesArray'), list) or not row['heartRateValuesArray']:
            return None
    if any(type(row.get(key)) not in (int, float) for key in required):
        return None
    return result


def corrupt_exact(core, path, params, scope):
    """An existing unreadable exact-date sidecar must not trigger a page read.

    Without an existing sidecar, coverage has not been verified. A readable but
    incomplete family stays in the legacy pending path for the first rollout.
    """
    contract = _contract(path, params)
    if contract is None or scope is None:
        return False
    source, day, _ = contract
    folder = archive._scope(retention.root(), core.ARCHIVE_PATH, scope)
    leaf = retention._plain(folder / (day + '.json'))
    if not leaf.is_file():
        return False
    try:
        archive.read_day(retention.root(), core.ARCHIVE_PATH, scope,
                         day=day, source=source, zone=core.LOCAL_TZ)
    except (OSError, ValueError, TypeError):
        return True
    return False
