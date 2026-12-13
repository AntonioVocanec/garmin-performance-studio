from datetime import date, datetime, timezone
import json
import unittest

import server as core


DAY = '2026-03-30'


def epoch(when, zone=core.LOCAL_TZ):
    return int(datetime.fromisoformat(when).replace(tzinfo=zone).timestamp() * 1000)


class OverviewSeriesTests(unittest.TestCase):
    def test_orders_filters_by_zagreb_calendar_preserves_missing_and_zero(self):
        start = epoch(DAY + 'T00:00')
        end = epoch(DAY + 'T23:59')
        raw = [[end, 96], [start, 0], [start-1, 23], [end+60000, 12], [start+1000, -1],
               [start+2000, None], [start+3000, float('inf')], [end, -2],
               [start+4000, False], ['bad', 54], [], [10**800, 13]]
        result = core.normalize_recovery({
            'heartRate': {'data': {'calendarDate': DAY, 'heartRateValues': raw}},
            'bodyBatteryIntraday': {'data': {'calendarDate': DAY, 'stressValuesArray': raw},
                                    '_fetchedAt': 'test', 'freshness': 'partial'}
        }, DAY)
        json.dumps(result, allow_nan=False)
        pulse = result['heartRateHistory']
        self.assertEqual(pulse['sampleCount'], 1)
        self.assertEqual(pulse['points'][-1], {'timestamp': end, 'time': '23:59', 'value': 96})
        stress = result['stressHistory']
        self.assertEqual([x['value'] for x in stress['points']], [0, None, None, None, None, 96])
        self.assertEqual(stress['minValue'], 0)
        self.assertTrue(stress['partial'])
        self.assertEqual(stress['fetchedAt'], 'test')
        self.assertIsNone(result['stressLevel'])

    def test_descriptor_order_and_conflicts(self):
        t = epoch(DAY+'T11:10:00')
        h = {'calendarDate': DAY, 'heartRateValueDescriptors': [
            {'key': 'timestamp', 'index': 1}, {'key': 'heartrate', 'index': 0}],
            'heartRateValues': [[142, t/1000]]}
        d = {'calendarDate': DAY, 'stressValueDescriptorsDTOList': [
            {'stressValueDescriptorKey': 'timestamp', 'stressValueDescriptorIndex': 1},
            {'stressValueDescriptorKey': 'stressLevel', 'stressValueDescriptorIndex': 2}],
            'stressValuesArray': [[0, t, 82]]}

        def read():
            return core.normalize_recovery({'heartRate': {'data': h}, 'bodyBatteryIntraday': {'data': d}}, DAY)
        self.assertEqual(read()['heartRateHistory']['latestValue'], 142)
        self.assertEqual(read()['stressHistory']['latestValue'], 82)
        h['heartRateValueDescriptors'][0]['index'] = 0
        d['stressValueDescriptorsDTOList'][1]['stressValueDescriptorKey'] = 'unknown'
        self.assertFalse(read()['heartRateHistory']['points'])
        self.assertFalse(read()['stressHistory']['points'])

    def test_conflicting_days_missing_source_and_repeated_hour(self):
        t = epoch(DAY+'T12:19')
        record = {'date': '2026-03-29', 'heartRateValues': [[t, 128]], 'stressValuesArray': [[t, 0]]}
        for source in ({'data': record}, {'data': {**record, 'date': DAY}, 'ok': False}):
            day = core.normalize_recovery({'heartRate': source, 'bodyBatteryIntraday': source}, DAY)
            self.assertFalse(day['heartRateHistory']['points'])
            self.assertFalse(day['stressHistory']['points'])
        fall = '2026-10-25'
        t = epoch(fall+'T00:17', timezone.utc)
        record = {'calendarDate': fall, 'heartRateValues': [[t+3600000, 120], [t, 75]]}
        points = core.normalize_recovery({'heartRate': {'data': record}}, fall)['heartRateHistory']['points']
        self.assertEqual([(p['time'], p['value']) for p in points], [('02:17', 75), ('02:17', 120)])

    def test_sleep_requires_trustworthy_both_bounds_and_wake_day(self):
        start = epoch('2026-03-29T23:30')
        end = epoch(DAY+'T06:00')
        def read(row):
            return core.normalize_sleep({'dailySleepDTO': {'calendarDate': DAY, 'sleepTimeSeconds': 12345,
                                                           **row}}, [], target=date.fromisoformat(DAY))
        stored = read({'sleepStartTimestampGMT': start, 'sleepEndTimestampGMT': end})
        self.assertEqual((stored['startAt'], stored['endAt']), (start, end))
        local = read({'sleepStartTimestampLocal': start+7200000, 'sleepEndTimestampLocal': end+7200000})
        self.assertEqual((local['startAt'], local['endAt']), (start, end))
        self.assertNotIn('startAt', read({'sleepStartTimestampGMT': start}))
        self.assertNotIn('startAt', read({'sleepStartTimestampGMT': start, 'sleepEndTimestampGMT': start+60000}))
