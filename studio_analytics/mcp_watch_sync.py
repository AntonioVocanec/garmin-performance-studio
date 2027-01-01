"""An upload can wake all current readers. Only fresh, complete watch data can wait."""
from datetime import datetime, time, timedelta, timezone
from hashlib import sha256

from .local_mcp_refresh import Observation, Outcome, RefreshJob

TOOL = 'get_device_last_used'
# No weight, hydration, activity catalogue/queue, ECG, profile, manual reads,
# retries or historical work. Those have independent writers/deadlines.
WATCH_DATA = frozenset({
    'daily_summary', 'steps', 'sleep', 'heart_rate', 'stress_battery',
    'pulse_ox', 'hrv_raw', 'readiness_scores',
})
MAX_QUIET = 30 * 60


def upload_time(data, owner, fetched):
    """Only an account-bound, explicitly zoned instant, never a request time."""
    from nutrition.mcp_daily_energy import _profile_id
    from .daily_source_archive import _instant
    if not isinstance(data, dict):
        return None
    profile = _profile_id(data.get('user_profile_id'))
    key = data.get('device_key')
    if not (profile and sha256(profile.encode()).hexdigest() == owner[1]
            and isinstance(key, str) and key.strip()):
        return None
    try:
        stamp = _instant(data.get('last_upload_time'))
        age = _instant(fetched) - stamp
    except (ValueError, TypeError, OverflowError):
        return None
    return stamp if timedelta() <= age < timedelta(days=1) else None


class WatchSync:
    """Process-local only. Loss of proof, new account, restart or day always reads."""
    def __init__(self, core, mcp):
        self.core, self.mcp = core, mcp
        self.job = RefreshJob('device_upload', 600, self.read, retry=1800)
        self.reset()

    def reset(self):
        self.token = self.stamp = self.day = self.first_morning = None
        self.covered = {}
        self.start_cycle()

    def start_cycle(self):
        self.checked = self.unchanged = False

    def read(self):
        client = self.mcp
        self.start_cycle()
        if not client.tools or TOOL not in client.tools:
            self.reset()
            return Outcome('empty', evidence=Observation(coverage='unsupported', records=0))
        with client.refresh_permission():
            owner = client.current_scope()
            if owner is None or client.current_producer() != owner:
                self.reset()
                return Outcome('blocked')
            raw = client.read_bound(TOOL, {}, owner)
            marker, stamps = client.marker(), client.stamps()
            if not (client.marker_current(marker) and client.current_producer() == owner
                    and isinstance(stamps, tuple) and len(stamps) == 2):
                self.reset()
                return Outcome('blocked')
            stamp = upload_time(raw, owner, stamps[1])
            if stamp is None:
                self.reset()
                return Outcome('empty', evidence=Observation(coverage='unknown', fetched_at=stamps[1], records=0))
            today = self.core.iso_today()
            if marker != self.token or self.day != today:
                self.reset()
            if self.stamp is not None and stamp < self.stamp:
                # A regressing clock is not evidence that the watch is quiet.
                self.covered.clear()
                return Outcome('empty', evidence=Observation(coverage='stale', fetched_at=stamps[1], records=0))
            self.unchanged = self.stamp == stamp
            if not self.unchanged:
                self.covered.clear()
            self.checked = True
            self.day, self.token, self.stamp = today, marker, stamp
            local = stamp.astimezone(self.core.LOCAL_TZ)
            if local.date() == today and local.time() >= time(4) and not self.first_morning:
                self.first_morning = stamp
            return Outcome('received', evidence=Observation(
                changed=not self.unchanged, coverage='current', source_day=str(local.date()),
                measurement_at=stamp.isoformat(), fetched_at=stamps[1], records=1))

    def valid(self):
        return (self.checked and self.core.iso_today() == self.day
                and self.mcp.marker_current(self.token))

    def skip(self, key, now, ledger):
        # Decisions only use successful observations in this live generation.
        return (key in self.covered and self.unchanged and ledger.get('state') == 'received'
                and 0 <= now - self.covered[key] < MAX_QUIET and self.valid())

    def completed(self, key, result, cycle_start):
        if not self.checked:
            return
        obs = result.evidence
        if key == 'recent_activity' and obs and obs.event == 'activity':
            self.unchanged = False
            self.covered.clear()
        if key not in WATCH_DATA:
            return
        self.covered.pop(key, None)
        if (result.state == 'received' and obs and obs.source_day == str(self.day)
                and obs.coverage in ('current', 'provisional') and cycle_start is not None):
            self.covered[key] = cycle_start


def wake_end(fields, today, zone, now):
    """Only yesterday's night's completed interval from one dated observation."""
    from .daily_source_archive import _instant
    try:
        entry, total = fields['interval'], fields['totalSeconds']
        if (entry['requestedAt'], entry['fetchedAt']) != (total['requestedAt'], total['fetchedAt']):
            return None
        start, end = (datetime.fromtimestamp(entry['value'][k] / 1000, timezone.utc) for k in ('startAt', 'endAt'))
        fetched = _instant(entry['fetchedAt'])
        if (0 < total['value'] <= 86400 and start < end <= fetched <= now
                and end.astimezone(zone).date() == today):
            return end
    except (OSError, KeyError, TypeError, ValueError, OverflowError):
        pass
    return None


def recorded_wake(core, owner, today, now, *, directory=None):
    from . import daily_source_archive as archive, period_archive_retention as retention
    fields = archive.read_range(directory or retention.root(), core.ARCHIVE_PATH, owner,
        first=str(today), last=str(today), source='sleep', zone=core.LOCAL_TZ).get(str(today), {}).get('mcp', {})
    return wake_end(fields, today, core.LOCAL_TZ, now)


def morning_threshold(core, owner, today, watch, now):
    wake = recorded_wake(core, owner, today, now)
    if wake is not None:
        return wake
    # Without sleep, use the first morning upload. A midnight background
    # sync cannot close yesterday. Missing upload metadata cannot block the day.
    if watch and watch.valid() and watch.first_morning is not None:
        # A complete read made before this upload can still be stale.
        return watch.first_morning
    return datetime.combine(today, time(10), core.LOCAL_TZ).astimezone(timezone.utc)
