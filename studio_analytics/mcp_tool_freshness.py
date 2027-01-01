"""Passive hints for the existing MCP worker. No separate polling of Garmin."""
from __future__ import annotations

# These names match the registered jobs, never arbitrary client-supplied tools.
TOOLS = {
    'overview': ('daily_summary', 'sleep', 'heart_rate', 'stress_battery', 'steps',
                 'hrv_raw', 'hydration_raw', 'prior_summary', 'recent_activity', 'settings_profile', 'fitness_age'),
    'nutrition': ('daily_summary', 'weight', 'recent_activity', 'hydration_raw'),
    'training': ('training_status_load', 'recent_activity', 'readiness_scores', 'running_hr_zones'),
    'activity': ('recent_activity', 'running_hr_zones'),
    'readiness': ('readiness_scores', 'sleep', 'hrv_raw', 'stress_battery'),
    'sleep': (),
    'health': ('heart_rate', 'pulse_ox', 'hrv_raw', 'sleep', 'stress_battery', 'health_status', 'daily_summary'),
    'ecg': ('ecg_listing', 'ecg_waveform'),
    'hill': ('hill_score',),
    'endurance': ('endurance_score',),
    'tolerance': ('running_tolerance',),
    'economy': ('running_economy', 'weight', 'profile_body'),
    'vo2': ('vo2max', 'settings_profile'),
    'profile': ('weight', 'recent_activity', 'vo2max', 'profile_body', 'profile_race', 'settings_profile',
                'profile_gear','profile_records','fitness_age','fitness_age_history'),
}

# Additional *read* dependencies of combined screens, not scheduling hints.
# The run view reads postExerciseRecovery from get_training_readiness, dated
# weight from the body profile, elevation, and same-day recovery context.
REVISION_ONLY = {
    'sleep': ('sleep',),
    'nutrition': ('prior_summary',),
    'activity': ('readiness_scores', 'profile_body', 'hill_score', 'sleep', 'hrv_raw', 'daily_summary'),
    'overview': ('training_status_load', 'vo2max'),
    'training': ('sleep', 'hrv_raw', 'daily_summary', 'endurance_score', 'running_tolerance'),
    'hill': ('vo2max',),
}


class ToolFreshness:
    """Stamp the *start* of a local read so concurrent publication isn't lost."""
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if (scope['type'] != 'http' or scope['method'] != 'GET'
                or not scope['path'].startswith('/api/')):
            return await self.app(scope, receive, send)
        headers = dict(scope['headers'])
        tool = headers.get(b'x-studio-tool', b'').decode('latin-1')
        if tool not in TOOLS or headers.get(b'sec-fetch-site', b'same-origin') != b'same-origin':
            return await self.app(scope, receive, send)
        worker = getattr(scope['app'].state, 'mcp_refresh', None)
        mode=headers.get(b'x-studio-tool-mode',b'hint')
        # A historical local view follows genuine archive revisions without
        # impersonating a current-day interest or admitting fresh Garmin work.
        if mode not in (b'hint',b'revision'):
            return await self.app(scope, receive, send)
        stamp = worker.observe(TOOLS[tool], hint=mode==b'hint',
                               revision_only=REVISION_ONLY.get(tool, ())) if worker else None
        if stamp is None:
            return await self.app(scope, receive, send)

        async def marked(message):
            if message['type'] == 'http.response.start':
                message.setdefault('headers', []).append(
                    (b'x-studio-revision', ('%d/%d/%d' % stamp).encode('ascii')))
            await send(message)
        return await self.app(scope, receive, marked)
