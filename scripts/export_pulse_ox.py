"""Run with python -m scripts.export_pulse_ox from a configured Studio checkout."""
import json
import argparse
from datetime import timedelta
from pathlib import Path

from studio_analytics.pulse_ox import analysis_payload, offline_profiles


def export(profiles):
    if not profiles:
        raise ValueError('Nema satnih podataka.')
    output = Path('tmp/pulse-ox-profiles.json')
    output.parent.mkdir(exist_ok=True)
    output.write_text(json.dumps(profiles, allow_nan=False, separators=(',', ':')), encoding='utf-8')
    slots = [slot for day in profiles for slot in day['hours']]
    print('Days', len(profiles), 'SpO2 hours', sum(s['spo2'] is not None for s in slots),
          'altitude samples', sum(len(s['samples']) for s in slots))


def export_analysis(older, status, end):
    target = Path('tmp/pulse-ox-analysis.json')
    target.parent.mkdir(exist_ok=True)
    target.write_text(json.dumps(analysis_payload(older, status, end),
                                 allow_nan=False, separators=(',', ':')), encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--analysis', action='store_true')
    args = parser.parse_args()
    import server
    end = server.iso_today()
    client = server._get_garmin_connect_client()
    daily = {}
    for i in range(7):
        day = (end - timedelta(days=i)).isoformat()
        daily[day] = server.garmin_get('wellness-service/wellness/daily/spo2acclimation/' + day)
    history = client.get_acclimation_stats((end - timedelta(days=27)).isoformat(), end.isoformat())
    export(offline_profiles(daily, history, end))
    if args.analysis:
        older = []
        for offset in range(28, 168, 28):
            last = end - timedelta(days=offset)
            data = client.get_acclimation_stats(str(last - timedelta(days=27)), str(last))
            profiles = offline_profiles({}, data, last)
            if not profiles:
                break
            older.extend(profiles)
        export_analysis(older, client.get_heat_altitude_acclimation(str(end)), end)
