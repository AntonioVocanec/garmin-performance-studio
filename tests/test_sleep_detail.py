from contextlib import closing
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from zipfile import ZipFile
from zoneinfo import ZoneInfo

from studio_analytics import daily_source_archive as ar, daily_source_api as adapter
from studio_analytics import period_archive_retention as r, sleep_detail as sd, mcp_refresh_jobs as jobs, sleep_view

Z = ZoneInfo('Europe/Zagreb')
DAY = '2025-10-26'
START = int(datetime.fromisoformat('2025-10-25T21:40:00Z').timestamp() * 1000)
HOUR = 3600000
END = START + 8 * HOUR


def night():
    return {
        'private': 'not archived',
        'dailySleepDTO': {
            'calendarDate': DAY, 'userProfilePK': 777, 'deviceId': 123987,
            'sleepTimeSeconds': 26400, 'napTimeSeconds': 0, 'deepSleepSeconds': 3600,
            'awakeSleepSeconds': 2400, 'remSleepSeconds': 4800, 'lightSleepSeconds': 18000,
            'sleepStartTimestampGMT': START, 'sleepEndTimestampGMT': END,
            'sleepScoreFeedback': 'POSITIVE_LONG_AND_RECOVERING',
            'sleepScores': {'overall': {'value': 86, 'qualifierKey': 'GOOD'},
                            'deepPercentage': {'qualifierKey': 'FAIR'}},
            'sleepNeed': {'calendarDate': DAY, 'baseline': 470, 'actual': 480},
            'nextSleepNeed': {'calendarDate': '2025-10-27', 'actual': 450, 'napAdjustment': 'NEGATIVE'},
            'sleepAlignment': {'calendarDate': DAY, 'status': 'NOT_ALIGNED',
                               'lastSleepMidpointMins': 0, 'optimalSleepWindowStartMins': -240,
                               'optimalSleepWindowEndMins': 230},
        },
        'sleepLevels': [
            {'startGMT': '2025-10-25T21:40:00.0', 'endGMT': '2025-10-25T22:40:00Z', 'activityLevel': 0.0},
            {'startGMT': '2025-10-25T22:40:00Z', 'endGMT': '2025-10-26T03:40:00Z', 'activityLevel': 1.0},
        ],
        'sleepHeartRate': [{'value': hr, 'startGMT': t} for t, hr in (
            (START - 1, 180), (START, 55), (START + HOUR, -1), (START + 3 * HOUR, 52),
            (START + 4 * HOUR, 54), (END + 1, 170))],
        'wellnessEpochSPO2DataDTOList': [{'epochTimestamp': '2025-10-25T22:40:00Z', 'spo2Reading': 97}],
        'restlessMomentsCount': 0, 'hrvStatus': 'BALANCED', 'avgOvernightHrv': 65,
        'bodyBatteryChange': 0, 'skinTempDataExists': True, 'avgSkinTempDeviationC': -0.5,
    }


class SleepDetailTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.directory = Path(tmp.name)
        self.db = self.directory / 'test.sqlite3'
        with closing(sqlite3.connect(self.db)) as con:
            con.execute('CREATE TABLE synthetic (sample INTEGER)')
            con.commit()
        self.scope = (r._ref(self.db), sha256(b'777').hexdigest())
        (self.directory / r.BIND).write_bytes(r._binding(self.db, self.scope[1]))
        self.core = SimpleNamespace(ARCHIVE_PATH=self.db, LOCAL_TZ=Z)
        self.start = datetime.now(timezone.utc) - timedelta(minutes=5)
        self.enterContext(patch.object(r, 'root', return_value=self.directory))

    def stamps(self, offset):
        when = self.start + timedelta(seconds=offset)
        return when.isoformat(), (when + timedelta(milliseconds=30)).isoformat()

    def save(self, data, offset=0, backfill=True):
        return sd.ingest(self.core, self.scope, DAY, data, *self.stamps(offset), backfill=backfill)

    def fields(self, source='sleepDetail'):
        found = ar.read_day(self.directory, self.db, self.scope, day=DAY, source=source, zone=Z)
        return {key: entry['value'] for key, entry in found.get('mcp', {}).items()}

    def test_existing_shard_remains_readable_and_backfill_is_additive(self):
        self.assertGreater(self.save(night()), 0)
        self.assertEqual(self.fields('sleep')['score'], 86)
        self.assertEqual(self.fields('sleep')['awakeSeconds'], 2400)
        self.assertEqual(self.fields('sleep')['napSeconds'], 0)
        self.assertEqual(self.fields()['need']['actual'], 480)
        self.assertEqual(self.fields()['nextNeed']['actual'], 450)
        self.assertEqual(self.fields()['alignment']['lastSleepMidpointMins'], 0)
        self.assertEqual(self.fields()['metrics']['bodyBatteryChange'], 0)
        self.assertEqual(self.fields()['factors']['deepPercentage'], 'FAIR')
        data = night()
        data['dailySleepDTO']['sleepTimeSeconds'] = 1
        data['nextSleepNeed'] = {'actual': 1}
        self.assertEqual(self.save(data, 10), 0)
        self.assertEqual(self.fields('sleep')['totalSeconds'], 26400)
        for key in ('private', '123987', 'userProfilePK', 'deviceId', 'not archived'):
            self.assertNotIn(key, json.dumps([self.fields(), self.fields('sleep')]))

    def test_utc_midnight_and_repeated_local_hour(self):
        self.save(night())
        line = self.fields()['timeline']
        self.assertEqual(line['heartRate'], [[START, 55], [START + 3*HOUR, 52], [START + 4*HOUR, 54]])
        self.assertEqual(line['oxygen'], [[START + HOUR, 97]])
        self.assertEqual(line['levels'][0], [START, START + HOUR, 0])

    def test_bad_optional_fields_and_ambiguous_traces(self):
        data = night()
        data['sleepLevels'][1]['startGMT'] = '2025-10-25T22:20:00Z'
        data['sleepHeartRate'].append({'value': 88, 'startGMT': START})
        data['skinTempDataExists'] = False
        data['dailySleepDTO']['nextSleepNeed']['userProfilePk'] = 987
        data['dailySleepDTO']['sleepAlignment']['calendarDate'] = '2025-10-24'
        data['dailySleepDTO']['sleepNeed']['actual'] = True
        self.save(data)
        self.assertNotIn('heartRate', self.fields()['timeline'])
        self.assertNotIn('levels', self.fields()['timeline'])
        self.assertNotIn('avgSkinTempDeviationC', self.fields()['metrics'])
        self.assertTrue({'nextNeed', 'need', 'alignment'}.isdisjoint(self.fields()))

    def test_wrong_profile_or_date_rejected_before_any_write(self):
        for key, val in [('calendarDate', '2025-10-24'), ('userProfilePK', 778)]:
            data = night()
            data['dailySleepDTO'][key] = val
            with self.assertRaises(ValueError):
                self.save(data)
        self.assertEqual(self.fields('sleep'), {})
        self.assertEqual(self.fields(), {})

    def test_no_invented_duration_or_score(self):
        self.assertEqual(self.save({'dailySleepDTO': {'calendarDate': DAY, 'sleepTimeSeconds': 0}}), 0)
        self.assertEqual(self.fields(), {})
        self.assertEqual(self.fields('sleep'), {})

    def test_naps_without_writes_to_provider(self):
        data = night()
        del data['dailySleepDTO']['napTimeSeconds']
        data['dailyNapDTOS'] = [{'napTimeSec': 1260}, {'napTimeSec': 0}, {'napTimeSec': 1, 'userProfileId': 778}]
        self.save(data)
        self.assertEqual(self.fields()['naps'], [{'seconds': 1260}])
        self.assertEqual(self.fields('sleep')['napSeconds'], 1260)

    def test_same_response_worker_and_passive_change_evidence(self):
        data = night()
        tool = 'get_sleep_data'
        path, params, raw = jobs._daily_contract(tool, DAY, data, self.scope)
        self.core._dated_measurements = lambda data: [(ar._day(DAY), data['dailySleepDTO'])]
        with patch.object(adapter, '_projection', return_value={
                'interval': {'startAt': START, 'endAt': END}, 'totalSeconds': 26400, 'sleepTargetMinutes': 480}):
            adapter.capture_mcp_observation(self.core, tool, DAY, path, params, raw, raw,
                                            self.scope, *self.stamps(0))
        before = jobs._daily_snapshot(self.core, self.scope, tool, DAY, DAY)
        self.assertIn(('sleepDetail', DAY), before)
        data['dailySleepDTO']['nextSleepNeed']['actual'] = 462
        self.save(data, 1, backfill=False)
        after = jobs._daily_snapshot(self.core, self.scope, tool, DAY, DAY)
        self.assertTrue(jobs._daily_evidence(self.core, tool, DAY, before, after, self.stamps(1)).changed)
        self.assertEqual(self.fields()['nextNeed']['actual'], 462)
        self.assertEqual(self.save(night(), 0, backfill=False), 0)
        self.assertEqual(self.fields()['nextNeed']['actual'], 462)

    def _view(self, days=1):
        self.core.archive_connection = lambda: closing(sqlite3.connect(self.db))
        return sleep_view.report(self.core, self.scope, ar._day(DAY), days)

    def test_selected_night_scope_and_annotations(self):
        with closing(sqlite3.connect(self.db)) as con:
            con.execute('CREATE TABLE daily_journal(entry_date TEXT PRIMARY KEY, notes TEXT)')
            con.execute("INSERT INTO daily_journal VALUES (?, ' test note ')", (DAY,))
            con.commit()
        self.save(night())
        for days in (1, 7, 28, 365):
            result = self._view(days)
            self.assertEqual(len(result['history']), days)
            self.assertEqual(result['summary']['totalSeconds'], 26400)
            self.assertEqual(result['details']['nextNeed']['actual'], 450)
            self.assertEqual(result['note'], 'test note')
            self.assertIn('timeline', result['details'])
            self.assertNotIn('private', json.dumps(result))
            self.assertIsNone(result['legacySeconds'])
            self.assertEqual(result['history'][-1]['date'], DAY)
            self.assertTrue(all(x['score'] is None for x in result['history'][:-1]))
        self.assertEqual(str(sleep_view._start(ar._day('2024-02-29'), 365)), '2023-03-01')
        self.assertRaises(ValueError, self._view, 30)
        with patch.object(ar, 'read_range', return_value={}), patch.object(
                sleep_view.health, 'legacy_chart_rows', return_value=(None, [{'sleepSeconds': 12345}])):
            result = self._view()
            self.assertEqual(result['legacySeconds'], 12345)
            self.assertTrue(result['windowConflict'])
            self.assertTrue({'timeline', 'factors', 'metrics', 'alignment'}.isdisjoint(result['details']))
            self.assertEqual(result['details']['nextNeed']['actual'], 450)
            self.assertFalse(result['summary'])

    def test_private_api_date_and_scope_guards(self):
        import app
        from fastapi import Response, HTTPException
        from studio_analytics import mcp_rich_passive as local
        day = ar._day(DAY)
        with (patch.object(app.core, 'iso_today', return_value=day),
              patch.object(local, 'enabled', return_value=True),
              patch.object(local, 'context', return_value=('client', self.scope)) as context,
              patch.object(local, 'verified_scope', return_value=self.scope) as verify,
              patch.object(sleep_view, 'report', return_value={'ok': True}) as api):
            for bad, period in ((day + timedelta(days=1), 1), (day, 0), (day, 99)):
                with self.assertRaises(HTTPException) as cm:
                    app.dated_sleep_report(Response(), bad, period)
                self.assertEqual(cm.exception.status_code, 422)
            context.assert_not_called()
            response = Response()
            self.assertTrue(app.dated_sleep_report(response, day, 7)['ok'])
            self.assertEqual(response.headers['cache-control'], 'private, no-store')
            api.assert_called_once_with(app.core, self.scope, day, 7)
            verify.return_value = None
            with self.assertRaises(HTTPException) as cm:
                app.dated_sleep_report(Response(), day)
            self.assertEqual(cm.exception.status_code, 503)
            self.assertEqual(cm.exception.headers['X-Studio-Archive-Scope'], 'unavailable')
            context.return_value = (None, None)
            api.reset_mock()
            self.assertRaises(HTTPException, app.dated_sleep_report, Response(), day)
            api.assert_not_called()

    def test_backup_manifest_and_bound_restore(self):
        self.save(night())
        original = self.fields()
        bundle = self.directory / 'pack.zip'
        with ZipFile(bundle, 'w') as archive:
            for name, data in ar.iter_backup_entries(self.directory, self.db, self.scope, zone=Z,
                                                     namespace=ar.SLEEP_DETAIL_FOLDER):
                archive.writestr(name, data)
        dest = self.directory / 'copy'
        dest.mkdir()
        (dest / r.BIND).write_bytes(r._binding(self.db, self.scope[1]))
        self.assertEqual(ar.restore_sleep_detail_entries(bundle, dest, self.db, self.scope, zone=Z), 1)
        self.directory = dest
        self.assertEqual(self.fields(), original)

    def test_archive_rejects_unexpected_and_unbounded_fields(self):
        for key, value in (('metrics', {'deviceId': 111}), ('nextNeed', {'date': DAY, 'actual': True}),
                           ('timeline', {'startAt': START, 'endAt': END, 'heartRate': [[END+1, 55]]})):
            a, b = self.stamps(0)
            with self.assertRaises(ValueError):
                ar.save_day(self.directory, self.db, self.scope, source='sleepDetail', day=DAY, source_date=DAY,
                            values={key: value}, zone=Z, producer='mcp', requested_at=a, fetched_at=b)
