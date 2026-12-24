import json
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch
from zoneinfo import ZoneInfo
from hashlib import sha256
from concurrent.futures import ThreadPoolExecutor

import server as core
from studio_analytics import daily_source_archive as store, daily_source_api as adapter
from studio_analytics import period_archive_retention as retention
from nutrition.garmin_adapter import _daily_goal, _daily_energy_parts
from nutrition import local_garmin
from types import SimpleNamespace

ZAGREB = ZoneInfo('Europe/Zagreb')
DAY = '2025-10-26'  # repeated DST hour
PRIOR = '2025-10-25'
SUMMARY = 'usersummary-service/v2/dailysummaries'
SLEEP = 'sleep-service/sleep/dailySleep'
HRV = f'hrv-service/hrv/daily/{PRIOR}/{DAY}'
RHR = 'wellness-service/wellness/dailyHeartRate'
BB = f'wellness-service/wellness/dailyStress/{DAY}'
STEPS = f'usersummary-service/stats/steps/daily/{PRIOR}/{DAY}'
STRESS = f'usersummary-service/stats/stress/daily/{PRIOR}/{DAY}'
BB_RANGE = 'wellness-service/wellness/bodyBattery/reports/daily'


def ms(hour, minute, fold=0):
    return int(datetime(2025, 10, 26, hour, minute, tzinfo=ZAGREB, fold=fold).timestamp() * 1000)


class ArchiveTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.directory = Path(self.tmp.name)
        self.db = self.directory / 'synthetic.sqlite3'
        self.owner = sha256(b'synthetic account A').hexdigest()
        self.scope = (retention._ref(self.db), self.owner)
        (self.directory / retention.BIND).write_bytes(retention._binding(self.db, self.owner))
        self.now = datetime.now(timezone.utc) - timedelta(minutes=5)
        self.core_patches = patch.multiple(core, ARCHIVE_PATH=self.db, LOCAL_TZ=ZAGREB)
        self.core_patches.start()
        self.addCleanup(self.core_patches.stop)
        self.network = patch.object(core, '_json_request', side_effect=AssertionError('Network forbidden'))
        self.network.start()
        self.addCleanup(self.network.stop)

    def stamps(self, offset=0):
        first = self.now + timedelta(seconds=offset)
        return first.isoformat(), (first + timedelta(milliseconds=10)).isoformat()

    def save(self, values, *, offset=0, source='dailySummaries', producer='mcp', day=DAY, **kw):
        start, end = self.stamps(offset)
        return store.save_day(self.directory, self.db, self.scope, day=day,
                              source_date=kw.pop('source_date', day), source=source,
                              producer=producer, values=values, requested_at=start,
                              fetched_at=end, zone=ZAGREB, **kw)

    def read(self, source='dailySummaries', day=DAY):
        return store.read_day(self.directory, self.db, self.scope, day=day,
                              source=source, zone=ZAGREB)

    def capture(self, path, params, raw, producer='mcp', offset=0):
        start, end = self.stamps(offset)
        return adapter.capture(core, path, params, raw, producer, self.scope, start, end,
                               directory=self.directory)

    def local(self, path, params):
        return adapter.read_local_api(core, path, params, self.scope, directory=self.directory)

    def test_energy_dto_and_nutrition_goal_real_consumers(self):
        p = {'startDate': PRIOR, 'endDate': DAY}
        raw = [
            {'calendarDate': PRIOR, 'calories': {'burnedResting': 1800}},
            {'calendarDate': DAY, 'calories': {'burnedActive': 0, 'burnedResting': 800, 'burnedTotal': 800},
             'movement': {'steps': {'value': 0, 'goal': 10000}}, 'heartRate': {'restingValue': 44},
             'intensityMinutes': {'moderate': 0, 'vigorous': 12}, 'bodyBattery': {'latestValue': 0}},
        ]
        self.assertGreater(self.capture(SUMMARY, p, raw), 6)
        result = self.local(SUMMARY, p)
        self.assertTrue(result['partial'])
        self.assertTrue(result['_noSourceRead'])
        self.assertEqual(result['freshness'], 'stale')
        self.assertEqual(core.normalize_daily_summary(raw, date.fromisoformat(DAY)),
                         core.normalize_daily_summary(result['data'], date.fromisoformat(DAY)))
        expected = _daily_energy_parts(core.normalize_daily_summary(raw,date.fromisoformat(DAY)))
        with patch.object(retention,'root',return_value=self.directory), patch.object(
                core.garmin_mcp_source,'client',SimpleNamespace(current_scope=lambda:self.scope)), patch.object(
                core,'iso_today',return_value=date.fromisoformat(DAY)):
            source=local_garmin.daily_summaries(core,date.fromisoformat(PRIOR),date.fromisoformat(DAY))
        actual = _daily_goal(core, date.fromisoformat(DAY), source, date.fromisoformat(DAY))
        self.assertEqual((actual['restingCalories'], actual['activeCalories'], actual['targetCalories']),expected)
        self.assertEqual(actual['targetCalories'], 1800)
        self.assertIsNotNone(actual['fetchedAt'])

    def test_sleep_details_and_history_consumer(self):
        start = int(datetime(2025, 10, 25, 22, tzinfo=ZAGREB).timestamp() * 1000)
        raw = {'dailySleepDTO': {'calendarDate': DAY, 'sleepTimeSeconds': 25000, 'sleepScore': 90,
                                 'deepSleepSeconds': 4000, 'lightSleepSeconds': 20000, 'remSleepSeconds': 1000,
                                 'awakeSeconds': 0, 'napTimeSeconds': 0, 'sleepNeed': {'actual': 480},
                                 'sleepStartTimestampGMT': start, 'sleepEndTimestampGMT': ms(6, 30),
                                 'averageHeartRate': 43, 'averageRespiration': 13.5, 'averageSpO2': 98}}
        self.assertGreater(self.capture(SLEEP, {'date': DAY}, raw), 10)
        result = self.local(SLEEP, {'date': DAY})
        old = core.normalize_sleep(raw, [], target=date.fromisoformat(DAY))
        new = core.normalize_sleep(result['data'], [], target=date.fromisoformat(DAY))
        self.assertEqual(old, new)
        history = self.local('sleep-service/sleep/dailySleepSummariesByDate',
                             {'startDate': PRIOR, 'endDate': DAY})
        self.assertEqual(core.normalize_sleep({}, history['data'])['history'][0]['totalSeconds'], 25000)
        self.assertEqual(len(history['data']), 1)

    def test_hrv_rhr_steps_stress_and_battery_real_consumers(self):
        stamps = [ms(2, 15, 0), ms(2, 15, 1)]
        hrv = {'hrvSummaries': [{'calendarDate': DAY, 'lastNightAvg': 77, 'weeklyAvg': 70}]}
        heart = {'calendarDate': DAY, 'restingHeartRate': 42, 'lastSevenDaysAvgRestingHeartRate': 45,
                 'heartRateValuesArray': [[stamps[0], 58], [stamps[1], 60]]}
        detail = {'calendarDate': DAY, 'stressValuesArray': [[stamps[0], 0], [stamps[1], -1]],
                  'bodyBatteryValuesArray': [[stamps[0], 32, 'MEASURED'], [stamps[1], 0, 'MEASURED']],
                  'bodyBatteryValueDescriptorsDTOList': [
                      {'bodyBatteryValueDescriptorKey': k,'bodyBatteryValueDescriptorIndex': i}
                      for i,k in enumerate(('timestamp','bodyBatteryLevel','bodyBatteryStatus'))]}
        body = [{'calendarDate': DAY, 'charged': 125, 'drained': 66, 'bodyBatteryValuesArray': []}]
        steps = [{'calendarDate': DAY, 'totalSteps': 0, 'stepGoal': 10000}]
        stress = [{'calendarDate': DAY, 'overallStressLevel': 0, 'restStressDuration': 3600}]
        requests = {'hrv': (HRV, {}, hrv), 'heartRate': (RHR, {'date': DAY}, heart),
                    'bodyBatteryIntraday': (BB, {}, detail), 'steps': (STEPS, {}, steps),
                    'stress': (STRESS, {}, stress), 'bodyBattery': (BB_RANGE, {'startDate': PRIOR,'endDate': DAY}, body)}
        for path, params, data in requests.values():
            self.assertGreater(self.capture(path, params, data), 0)
        original = {key: {'ok': True, 'data': req[2]} for key, req in requests.items()}
        archived = {key: self.local(req[0], req[1]) for key, req in requests.items()}
        old = core.normalize_recovery(original, DAY)
        new = core.normalize_recovery(archived, DAY)
        for key in ('bodyBattery', 'hrvLastNight', 'hrvWeeklyAvg', 'restingHeartRate',
                    'restingHeartRate7d', 'stressLevel', 'steps', 'stepGoal', 'bodyBatteryCharged',
                    'bodyBatteryDrained', 'restStressSeconds'):
            self.assertEqual(new[key], old[key], key)
        for key in ('bodyBatteryHistory', 'heartRateHistory', 'stressHistory'):
            self.assertEqual(new[key]['points'], old[key]['points'], key)
        self.assertEqual([p['time'] for p in new['heartRateHistory']['points']], ['02:15', '02:15'])
        self.assertEqual(new['heartRateHistory']['freshness'], 'stale')
        self.assertEqual(new['steps'], 0)
        self.assertEqual(new['bodyBattery'], 0)

    def test_empty_never_erases_missing_is_not_zero_and_stale_older_loses(self):
        self.assertEqual(self.save({'activeCalories': None}), 0)
        self.assertFalse((self.directory / store.FOLDER).exists())
        self.save({'activeCalories': 3, 'restingCalories': 8}, offset=10)
        self.save({'activeCalories': 2, 'totalCalories': 99}, offset=0)
        self.save({'activeCalories': None, 'restingCalories': 0}, offset=15)
        result = store.choose_producer(self.read())
        self.assertEqual(result['fields'], {'activeCalories': 3, 'restingCalories': 0, 'totalCalories': 99})
        self.assertEqual(self.save({'activeCalories': 99}, offset=10), 0)

    def test_producer_precedence_and_no_mixed_energy(self):
        self.save({'activeCalories': 7, 'restingCalories': 10, 'totalCalories': 17}, producer='personal', offset=20)
        self.save({'activeCalories': 4}, producer='mcp', offset=0)
        result = store.choose_producer(self.read())
        self.assertEqual(result['producer'], 'mcp')
        self.assertEqual(result['fields'], {'activeCalories': 4})
        complete = store.choose_producer(self.read(), ('activeCalories', 'restingCalories', 'totalCalories'))
        self.assertEqual(complete['producer'], 'personal')
        self.assertEqual(complete['fields']['activeCalories'], 7)

    def test_malformed_date_profile_future_and_unlisted_data_fail_closed(self):
        with self.assertRaises(ValueError):
            self.save({'activeCalories': 4}, source_date=PRIOR)
        with self.assertRaises(ValueError):
            self.save({'secretToken': 1})
        with self.assertRaises(ValueError):
            self.save({'activeCalories': True})
        with self.assertRaises(ValueError):
            self.save({'activeCalories': float('nan')})
        with self.assertRaises(ValueError):
            self.save({'activeCalories': 4}, offset=99999)
        self.assertFalse((self.directory / store.FOLDER).exists())
        self.save({'activeCalories': 4})
        new_owner = sha256(b'synthetic account B').hexdigest()
        (self.directory / retention.BIND).write_bytes(retention._binding(self.db, new_owner))
        with self.assertRaises(ValueError):
            self.read()
        self.assertEqual(store.read_day(self.directory, self.db, (self.scope[0], new_owner),
                                       day=DAY, source='dailySummaries', zone=ZAGREB), {})
        with self.assertRaises(ValueError):
            store.read_day(self.directory, self.db.with_suffix('.other'), self.scope,
                           day=DAY, source='dailySummaries', zone=ZAGREB)

    def test_atomic_failure_keeps_previous_shard_and_reopen(self):
        self.save({'totalCalories': 50})
        with patch.object(store.os, 'replace', side_effect=OSError('synthetic disk failure')):
            with self.assertRaises(OSError):
                self.save({'totalCalories': 60}, offset=10)
        reopened = store.read_day(self.directory, self.db, self.scope, day=DAY,
                                  source='dailySummaries', zone=ZAGREB)
        self.assertEqual(reopened['mcp']['totalCalories']['value'], 50)
        self.assertFalse(list(self.directory.rglob('*.part')))
        # Simulated abandoned temp left by killed process is never read/backed up.
        shard = next((self.directory / store.FOLDER).rglob('*.json'))
        (shard.parent / '.daily-crashed.part').write_text('broken', encoding='utf8')
        entries = list(store.iter_backup_entries(self.directory, self.db, self.scope, zone=ZAGREB))
        self.assertEqual(len(entries), 2)
        self.assertEqual(entries[0][0], store.PREFIX + DAY + '.json')
        self.assertEqual(json.loads(entries[0][1])['sources']['dailySummaries']['mcp']['totalCalories']['value'], 50)

    def test_concurrent_late_response_never_replaces_newer(self):
        begin = threading.Event()
        end = threading.Event()
        def late_old():
            begin.set()
            end.wait(3)
            return self.save({'activeCalories': 100}, offset=1)
        with ThreadPoolExecutor(2) as pool:
            future = pool.submit(late_old)
            self.assertTrue(begin.wait(3))
            self.save({'activeCalories': 200}, offset=2)
            end.set()
            self.assertEqual(future.result(), 0)
        self.assertEqual(self.read()['mcp']['activeCalories']['value'], 200)

    def test_series_merge_keeps_old_samples_preserves_gaps_and_rejects_bad_dates(self):
        a,b,c = ms(2,0), ms(2,15), ms(2,30)
        self.save({'points': [{'timestamp': a,'value': 65},
                              {'timestamp': b,'value': 50}]}, source='heartRate')
        self.save({'points': [{'timestamp': b,'value': None},
                              {'timestamp': c,'value': 52}]}, source='heartRate', offset=10)
        self.assertEqual([r['value'] for r in self.read('heartRate')['mcp']['points']['value']], [65, 50, 52])
        with self.assertRaises(ValueError):
            self.save({'points':[{'timestamp':a - 86400000, 'value':55}]}, source='heartRate', offset=20)

    def test_capture_conflicting_dates_and_corruption_preserve_existing(self):
        p = {'startDate': PRIOR, 'endDate': DAY}
        self.save({'totalCalories': 4})
        self.assertEqual(self.capture(SUMMARY, p, [
            {'calendarDate': DAY,'calories':{'burnedTotal':5}},
            {'calendarDate': DAY,'calories':{'burnedTotal':6}},
            {'calendarDate': '2025-10-24','calories':{'burnedTotal':7}}], offset=5), 0)
        self.assertEqual(self.read()['mcp']['totalCalories']['value'], 4)
        shard = next((self.directory / store.FOLDER).rglob('*.json'))
        shard.write_text('broken', encoding='utf8')
        with self.assertRaises(ValueError): self.save({'totalCalories': 8}, offset=10)
        with self.assertRaises(ValueError): self.read()
        self.assertEqual(shard.read_text('utf8'), 'broken')

    def test_backup_restore_rebinds_new_db_same_owner_and_rejects_overwrite(self):
        from zipfile import ZipFile
        self.save({'totalCalories': 50})
        zip_path = self.directory / 'synthetic.zip'
        with ZipFile(zip_path, 'w') as z:
            for name, raw in store.iter_backup_entries(self.directory, self.db, self.scope, zone=ZAGREB):
                z.writestr(name, raw)
        dest = self.directory / 'restored'
        dest.mkdir()
        newdb = dest / 'new.sqlite3'
        new_scope = (retention._ref(newdb), self.owner)
        (dest / retention.BIND).write_bytes(retention._binding(newdb, self.owner))
        self.assertEqual(store.restore_entries(zip_path, dest, newdb, new_scope, zone=ZAGREB), 1)
        result = store.read_day(dest, newdb, new_scope, day=DAY, source='dailySummaries', zone=ZAGREB)
        self.assertEqual(result['mcp']['totalCalories']['value'], 50)
        with self.assertRaises(ValueError):
            store.restore_entries(zip_path, dest, newdb, new_scope, zone=ZAGREB)
        other = self.directory / 'other'
        other.mkdir()
        otherdb = other / 'other.sqlite3'
        account = sha256(b'synthetic account B').hexdigest()
        other_scope = (retention._ref(otherdb), account)
        (other / retention.BIND).write_bytes(retention._binding(otherdb, account))
        with self.assertRaises(ValueError):
            store.restore_entries(zip_path, other, otherdb, other_scope, zone=ZAGREB)
        self.assertFalse((other / store.FOLDER / other_scope[0] / account).exists())

    def test_fresh_process_local_api_without_provider_or_ram(self):
        import subprocess
        import sys
        self.save({'activeCalories': 0, 'restingCalories': 80, 'totalCalories': 80})
        script = """
import sys
import server as core
from pathlib import Path
from studio_analytics.daily_source_api import read_local_api
from zoneinfo import ZoneInfo
core.ARCHIVE_PATH=Path(sys.argv[1])
core.LOCAL_TZ=ZoneInfo('Europe/Zagreb')
def no_network(*args, **kwargs): raise AssertionError('Network forbidden')
core._json_request=no_network
assert not core._data_cache
result=read_local_api(core,'usersummary-service/v2/dailysummaries',
 {'startDate':sys.argv[5], 'endDate':sys.argv[5]}, (sys.argv[2],sys.argv[3]), directory=Path(sys.argv[4]))
assert result['data'][0]['calories']['burnedActive']==0
assert result['freshness']=='stale' and result['partial'] and result['_noSourceRead']
"""
        completed = subprocess.run([sys.executable, "-c", script, str(self.db), *self.scope,
                                    str(self.directory), DAY], capture_output=True, timeout=20)
        self.assertEqual(completed.returncode, 0, completed.stderr.decode('utf-8','replace'))



if __name__ == '__main__':
    unittest.main()
