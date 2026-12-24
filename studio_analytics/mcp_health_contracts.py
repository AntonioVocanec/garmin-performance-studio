"""Conservative, explicit-day health contract projections, no extra source reads.

The installed MCP returns raw user summary/stress and a curated HRV, respiratory
and Pulse Ox projection. Do not substitute similarly named but nonequivalent
metrics (waking respiration for all-day, count of samples for stress duration,
requested date for measured date, or opaque oxygen array positions).
"""
from hashlib import sha256
from . import daily_source_archive as archive
from nutrition.mcp_daily_energy import _profile_id


def _nested_owner_matches(section, owner):
    for key in ('userProfilePK','userProfilePk','userProfileId','ownerId','profileId'):
        if key in section and section[key] is not None:
            candidate = _profile_id(section[key])
            if owner is None or candidate is None or sha256(str(section[key]).encode()).hexdigest() != owner[1]:
                return False
    return True


def summary_health(raw, day, owner=None):
    """Existing normalized daily-summary groups only, if explicitly present.

    This is not a new Garmin schema guess. The existing native DTO contract
    already defines these exact names and units. Stock raw responses may omit
    them, and a missing value must remain missing.
    """
    if not isinstance(raw, dict) or raw.get('calendarDate') != day:
        return {}
    result = {}
    groups = {'hydration': {'consumedInMl': 'hydrationMl', 'goalInMl': 'hydrationGoalMl'},
              'respiration': {'avgValue': 'dayRespiration'}}
    for group, fields in groups.items():
        section = raw.get(group)
        if (not isinstance(section, dict) or section.get('calendarDate', day) != day
                or not _nested_owner_matches(section, owner)):
            continue
        for key, field in fields.items():
            value = section.get(key)
            if archive._number(value, archive.FIELDS['dailySummaries'][field]):
                result.setdefault(group, {})[key] = value
    return result


def stress_duration(raw, day):
    """The native daily DTO explicitly expresses restStressDuration in seconds."""
    if isinstance(raw, dict) and raw.get('calendarDate') == day:
        value = raw.get('restStressDuration')
        if archive._number(value, archive.DURATION):
            return value
    return None


def raw_hrv_fields(raw, day, owner=None):
    """Require the Garmin hrvSummary's original calendarDate.

    Stock get_hrv_data emits `date=summary.get('calendarDate') or date`; its
    curated date alone cannot establish source evidence. This helper is for a
    genuinely original raw summary, not the current curated wrapper.
    """
    if not isinstance(raw, dict):
        return {}
    summary = raw.get('hrvSummary')
    if (not isinstance(summary, dict) or summary.get('calendarDate') != day
            or not _nested_owner_matches(summary, owner)):
        return {}
    if raw.get('calendarDate', day) != day:
        return {}
    return {field: summary[key] for key, field in (
        ('lastNightAvg', 'hrvLastNight'), ('weeklyAvg', 'hrvWeeklyAvg'))
        if archive._number(summary.get(key), archive.FIELDS['hrv'][field])}


def raw_hydration_fields(raw, day, owner):
    """Upstream original mL contract; no result without source calendar date."""
    if (not isinstance(raw,dict) or raw.get('calendarDate') != day
            or not _nested_owner_matches(raw, owner)):
        raise ValueError('Unverified hydration source day or owner')
    return {field: raw[key] for key, field in (
        ('valueInML','hydrationMl'),('goalInML','hydrationGoalMl'))
        if archive._number(raw.get(key), archive.FIELDS['dailySummaries'][field])}


def raw_hrv_report(raw, day, owner):
    """Keep the source-reported baseline/status distinct from computed bands."""
    if not isinstance(raw,dict) or not _nested_owner_matches(raw, owner):
        raise ValueError('Unverified HRV owner')
    summary=raw.get('hrvSummary')
    if (not isinstance(summary,dict) or summary.get('calendarDate')!=day
            or raw.get('calendarDate',day)!=day or not _nested_owner_matches(summary,owner)):
        raise ValueError('Unverified HRV source day or owner')
    values={}
    baseline=summary.get('baseline')
    if isinstance(baseline,dict) and baseline.get('calendarDate',day)==day and _nested_owner_matches(baseline,owner):
        values={dst:baseline[src] for src,dst in (
            ('balancedLow','baselineBalancedLow'),('balancedUpper','baselineBalancedUpper'),('lowUpper','baselineLowUpper'))
            if archive._number(baseline.get(src),(1,1000))}
        # Keep the balanced bounds as a coherent source pair, never combine
        # a partial new bound with a previous observation's opposite bound.
        if ('baselineBalancedLow' not in values or 'baselineBalancedUpper' not in values
                or values['baselineBalancedLow']>values['baselineBalancedUpper']):
            values.pop('baselineBalancedLow',None);values.pop('baselineBalancedUpper',None)
    status=summary.get('status')
    if status in ('BALANCED','UNBALANCED','LOW','POOR','STRAINED','UNBALANCED_LOW','UNBALANCED_HIGH','NO_STATUS'):
        values['status']=status
    return raw_hrv_fields(raw,day,owner), values
