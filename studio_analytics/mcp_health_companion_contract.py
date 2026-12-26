"""Candidate-only, read-only MCP projections on the existing authenticated client.

No new session, login, scheduler, endpoint guessing or provider retries. The
Studio bound-source reader must still check its owner/generation and archive
source date. Keep raw source timestamps and descriptor indices; no fabricated
requested-date fallback. Only functions whose SDK methods currently exist are
registered. This file is not itself a service or executable.
"""
from datetime import date as Day, datetime, timedelta
import json
import re

OWNER_KEYS = ('ownerId', 'userProfilePK', 'userProfilePk', 'userProfileId', 'profileId')
DAY_KEYS = ('calendarDate', *OWNER_KEYS)
MAX_BYTES = 2 * 1024 * 1024
MAX_ECG_SAMPLES = 100_000
ID = re.compile(r'[A-Za-z0-9_-]{1,128}\Z')


def _day(value):
    if not isinstance(value, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', value):
        raise ValueError('Invalid source day')
    day = Day.fromisoformat(value)
    if day > Day.today() or day < Day.today() - timedelta(days=366):
        raise ValueError('Date outside bounded recent interval')
    return day


def _pick(raw, keys):
    if not isinstance(raw, dict):
        raise ValueError('Invalid source object')
    return {key: raw[key] for key in keys if key in raw}


def _exact(raw, requested):
    if not isinstance(raw, dict) or raw.get('calendarDate') != requested:
        raise ValueError('Missing or contradictory source calendar date')
    return raw


def _json(raw):
    result = json.dumps(raw, ensure_ascii=True, allow_nan=False, separators=(',', ':'))
    if len(result.encode('utf-8')) > MAX_BYTES:
        raise ValueError('Source response exceeds bounded size')
    return result


def _serialize_dated(raw, requested, fields):
    return _json(_pick(_exact(raw, requested), (*DAY_KEYS, *fields)))


def _ecg_identity(raw):
    if not isinstance(raw, dict):
        raise ValueError('Invalid ECG summary')
    summary = raw.get('summary', raw)
    if not isinstance(summary, dict):
        raise ValueError('Invalid ECG summary')
    value = summary.get('detailId')
    if not isinstance(value, str) or ID.fullmatch(value) is None:
        raise ValueError('Missing ECG source identity')
    if raw.get('detailId', value) != value:
        raise ValueError('Contradictory ECG source identity')
    local = summary.get('startTimeLocal')
    if not isinstance(local, str) or 'T' not in local:
        raise ValueError('Missing ECG original local timestamp')
    day = datetime.fromisoformat(local).date()
    if summary.get('calendarDate', str(day)) != str(day) or raw.get('calendarDate', str(day)) != str(day):
        raise ValueError('Contradictory ECG source date')
    return value, day, summary


_ECG_FIELDS = (*DAY_KEYS, 'detailId', 'startTimeLocal', 'rhythmClassification',
               'heartRateAverage', 'rmssdHrv', 'mountingSide', 'symptoms')


def _ecg_summary(summary):
    result = _pick(summary, _ECG_FIELDS)
    if isinstance(summary.get('deviceInfo'), dict):
        result['deviceInfo'] = _pick(summary['deviceInfo'], ('productName', *OWNER_KEYS))
    return result


def register_tools(app, garmin_client, *, capability_type=None):
    """Install only narrowly scoped SDK routes on the existing MCP instance.

    Call within approved candidate launcher once, respecting explicit tool
    allowlist. No tool invocation is performed by registration.
    """
    names = []
    def expose(fn, method):
        # Production passes the SDK class, never resolve the pending login
        # proxy just to advertise a tool. Fixture clients may omit the class.
        capabilities=garmin_client if capability_type is None else capability_type
        if callable(getattr(capabilities, method, None)):
            app.tool()(fn)
            names.append(fn.__name__)

    async def get_studio_dated_spo2_raw(date: str) -> str:
        """Read exact-date Pulse Ox, retaining original hourly descriptors."""
        _day(date)
        raw = garmin_client.get_spo2_data(date)
        fields = ('averageSpO2', 'averageSpo2', 'lowestSpO2', 'lowestSpo2',
                  'latestSpO2', 'latestSpO2TimestampLocal', 'latestSpO2TimestampGMT',
                  'avgSleepSpO2', 'lastSevenDaysAvgSpO2', 'endTimestampGMT',
                  'spO2HourlyAverages', 'spO2HourlyAveragesDescriptorList',
                  'monitoringEnvironmentValues', 'monitoringEnvironmentValuesDescriptorList')
        return _serialize_dated(raw, date, fields)

    async def get_studio_dated_hrv_raw(date: str) -> str:
        """Read source-dated HRV summary, weekly average and real baseline."""
        _day(date)
        raw = garmin_client.get_hrv_data(date)
        if not isinstance(raw, dict):
            raise ValueError('Invalid HRV source response')
        summary=raw.get('hrvSummary')
        # A successful SDK response can contain no dated nightly summary at a
        # day rollover. This is a local observation gap, not an HTTP failure.
        # Never turn an error envelope, foreign owner or unknown shape into a
        # successful measurement. The owner-only metadata is retained for the
        # bound Studio validator, even when no measurement may be published.
        for item in (raw,summary):
            if not isinstance(item,dict):continue
            statuses=(item.get('statusCode'),item.get('status_code'),item.get('status'))
            if any(str(value)=='429' for value in statuses):raise ValueError('HRV source HTTP 429')
            if any(str(value) in ('401','403') for value in statuses):raise ValueError('HRV source HTTP 403')
            if item.get('error') or item.get('errorMessage') or item.get('message') or item.get('ok') is False or item.get('status') in ('error','failed','rate_limited') or ('request_errors' in item and item['request_errors']!=[]):
                # Preserve refusal classification without returning private error bodies.
                error_text=' '.join(str(item.get(k,'')) for k in ('error','errorMessage','message','status','request_errors'))
                if re.search(r'\b429\b|too many requests|rate limit',error_text,re.I):raise ValueError('HRV source HTTP 429')
                if re.search(r'\b401\b|\b403\b|unauthori[sz]ed|forbidden|authentication',error_text,re.I):raise ValueError('HRV source HTTP 403')
                raise ValueError('HRV source error response')
        if summary is not None and not isinstance(summary,dict):
            raise ValueError('Invalid HRV source response')
        # A nonempty arbitrary object with no HRV shape or date is still
        # ambiguous and must fail closed, not masquerade as an expected gap.
        if 'hrvSummary' not in raw and raw and raw.get('calendarDate')!=date:
            raise ValueError('Invalid HRV source response')
        if summary is None or raw.get('calendarDate',date)!=date or summary.get('calendarDate')!=date:
            reason='missing_summary' if summary is None else 'unverified_date'
            deferred={'requestedDate':date,'hrvAvailability':'deferred','reason':reason,**_pick(raw,OWNER_KEYS)}
            if isinstance(summary,dict):
                deferred['hrvSummary']=_pick(summary,OWNER_KEYS)
                if isinstance(summary.get('baseline'),dict):
                    deferred['hrvSummary']['baseline']=_pick(summary['baseline'],OWNER_KEYS)
            return _json(deferred)
        fields = (*DAY_KEYS, 'weeklyAvg', 'lastNightAvg', 'lastNight5MinHigh',
                  'status', 'feedbackPhrase')
        result = _pick(raw, (*DAY_KEYS, 'sleepStartTimestampLocal', 'sleepEndTimestampLocal'))
        result['hrvSummary'] = _pick(summary, fields)
        baseline = summary.get('baseline')
        if isinstance(baseline, dict):
            result['hrvSummary']['baseline'] = _pick(baseline,
                (*DAY_KEYS, 'balancedLow', 'balancedUpper', 'lowUpper'))
        return _json(result)

    async def get_studio_dated_hydration_raw(date: str) -> str:
        """Read original-date Garmin hydration totals in mL, not Studio food."""
        _day(date)
        raw = garmin_client.get_hydration_data(date)
        # Upstream hydration fixture names valueInML/goalInML, but supplies no
        # calendarDate. Such a response is still NOT date proof; fail closed.
        return _serialize_dated(raw, date, ('valueInML','goalInML','sweatLossInML'))

    async def get_studio_ecg_list(start_date: str, end_date: str, page: str | None = None) -> str:
        """One read-only ECG page, with the original optional SDK continuation cursor."""
        start, end = _day(start_date), _day(end_date)
        if not 0 <= (end-start).days < 31:
            raise ValueError('ECG range must be at most 31 days')
        if page is not None and (not isinstance(page,str) or not 1<=len(page)<=1024 or
                not page.isascii() or any(ord(c)<33 or ord(c)>126 for c in page)):
            raise ValueError('Invalid ECG continuation cursor')
        kwargs={'start':start_date,'end':end_date,'page_size':20}
        if page is not None:kwargs['page']=page
        raw = garmin_client.get_ecg_list(**kwargs)
        if not isinstance(raw, dict) or not isinstance(raw.get('content'), list) or len(raw['content'])>20:
            raise ValueError('Invalid ECG page')
        rows = []
        for row in raw['content']:
            _, day, summary = _ecg_identity(row)
            if not start <= day <= end:
                raise ValueError('ECG source date outside requested interval')
            result = _ecg_summary(summary)
            # Keep wrapper owner evidence distinct; the existing bound reader
            # rejects any contradictory numeric owner in the returned tree.
            if summary is not row:
                result = {**_pick(row, OWNER_KEYS), 'summary': result}
            rows.append(result)
        return _json({**_pick(raw, (*OWNER_KEYS,'nextPage','nextPageToken','totalElements','totalPages')), 'content':rows})

    async def get_studio_ecg_detail(ecg_id: str, date: str) -> str:
        """Read one selected ECG identity, retaining original sample positions."""
        _day(date)
        if not isinstance(ecg_id,str) or ID.fullmatch(ecg_id) is None:
            raise ValueError('Invalid ECG detail identifier')
        raw=garmin_client.get_ecg(ecg_id)
        ident, day, summary = _ecg_identity(raw)
        if ident != ecg_id or str(day) != date:
            raise ValueError('Different ECG source identity or date')
        reading = raw.get('reading')
        if not isinstance(reading,dict) or not isinstance(reading.get('samples'),list) or len(reading['samples'])>MAX_ECG_SAMPLES:
            raise ValueError('Invalid or overlarge ECG sample series')
        if reading.get('detailId', ident) != ident or reading.get('calendarDate', date) != date:
            raise ValueError('Contradictory ECG waveform identity or day')
        return _json({**_pick(raw, OWNER_KEYS), 'summary':_ecg_summary(summary),
                      'reading':_pick(reading, (*DAY_KEYS,'detailId','samples','sampleRate','durationInSeconds'))})

    expose(get_studio_dated_spo2_raw, 'get_spo2_data')
    expose(get_studio_dated_hrv_raw, 'get_hrv_data')
    expose(get_studio_dated_hydration_raw, 'get_hydration_data')
    expose(get_studio_ecg_list, 'get_ecg_list')
    expose(get_studio_ecg_detail, 'get_ecg')
    return tuple(names)
