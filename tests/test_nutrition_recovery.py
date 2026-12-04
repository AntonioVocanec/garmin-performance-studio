import json
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path
from unittest.mock import patch

import server as core
from studio_analytics.health import store_activities, store_observations
from studio_analytics.nutrition_recovery import nutrition_recovery


class NutritionRecoveryTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        archive = patch.multiple(core, ARCHIVE_PATH=Path(temp.name) / 'test.sqlite3',
                                 BACKUP_DIR=Path(temp.name) / 'backups', _archive_schema_ready=False)
        archive.start()
        self.addCleanup(archive.stop)
        core.initialize_archive()

    def run_on(self, day, identifier, pace=350, pulse=130, gain=12):
        item = {'id': str(identifier), 'date': str(day), 'name': 'Testno trčanje', 'type': 'running',
                'isRun': True, 'distanceMeters': 5000, 'durationSeconds': pace * 5,
                'paceSecondsPerKm': pace, 'avgHeartRate': pulse, 'trainingLoad': 50,
                'elevationGain': gain}
        core.persist_activities([item])
        store_activities(core, [item], {'ok': True}, day, day)

    def health(self, day, **values):
        store_observations(core, str(day), values, 'Synthetic', '2026-10-10T00:00:00+00:00')

    def test_calendar_join_uses_historical_targets_and_prior_baseline(self):
        day = date(2026, 9, 1)
        for offset in range(7):
            self.health(day - timedelta(days=offset), restingHeartRate=48)
        self.health(day, sleepSeconds=21600)
        self.health(day + timedelta(days=1), restingHeartRate=52, sleepSeconds=25200)
        self.run_on(day - timedelta(days=7), 1, pace=355)
        self.run_on(day - timedelta(days=1), 2, pace=270, pulse=145)
        self.run_on(day, 3, pace=345)
        core.save_activity_rpe('3', {'rpe': 0})
        with core.archive_connection() as db:
            for when, goal in [('2026-08-31', 210), ('2026-09-01', 260)]:
                db.execute('INSERT INTO nutrition_target_periods (effective_date, data_json) VALUES (?, ?)',
                           (when, json.dumps({'carbs': goal, 'fiber': 30, 'protein': 120})))
        row, = nutrition_recovery(core, day, day)['rows']
        self.assertEqual(row['before']['date'], '2026-08-31')
        self.assertEqual(row['before']['targets']['carbs'], 210)
        self.assertEqual(row['diary']['targets']['carbs'], 260)
        self.assertFalse(row['before']['complete'])
        self.assertEqual(row['sleepBefore'], 21600)
        self.assertEqual(row['next']['sleepSeconds']['value'], 25200)
        self.assertEqual(row['next']['restingHeartRate']['delta'], 4)
        self.assertIsNone(row['next']['hrv'])
        self.assertEqual(row['workouts'][0]['paceDelta'], -10)
        self.assertEqual(row['workouts'][0]['referenceCount'], 1)
        self.assertEqual(row['workouts'][0]['rpe'], 0)

    def test_today_cannot_use_tomorrows_observations(self):
        today = date(2026, 9, 1)
        self.health(today + timedelta(days=1), hrv=55)
        with patch.object(core, 'iso_today', return_value=today):
            row, = nutrition_recovery(core, today, today)['rows']
        self.assertTrue(row['nextPending'])
        self.assertIsNone(row['next']['hrv'])
        self.assertIsNone(row['load'])

    def test_six_weeks_of_logged_food_keep_targets_and_recovery_aligned(self):
        from nutrition.models import Food, Log
        from nutrition.service import NutritionService

        service = NutritionService(core.archive_connection, core.iso_today)
        start = date(2026, 8, 24)
        end = start + timedelta(days=41)
        food = service.save_food(Food(
            name='Testne zobene pahuljice', source='Synthetic',
            nutrients={'kcal': 400, 'carbs': 60, 'protein': 12, 'fiber': 8},
            nutritionData={'carbDefinition': 'eu_available'},
            micronutrients={'Magnezij': {'value': 100, 'unit': 'mg'}},
        ).model_dump())
        for offset in range(42):
            day = start + timedelta(days=offset)
            if offset != 8:
                self.run_on(day, offset+1, pace=350 if offset != 12 else 460)
            quantity = (100, 150, 200)[offset % 3]
            service.log(f'six-weeks-{offset}', Log(
                date=day, meal='breakfast', kind='food', quantity=quantity,
                sourceId=food['id'], consumeInventory=False,
            ).model_dump())
            with core.archive_connection() as db:
                if offset != 10:
                    db.execute('UPDATE nutrition_diary_days SET complete=1 WHERE entry_date=?', (str(day),))
                if offset in (0, 21):
                    db.execute('INSERT INTO nutrition_target_periods (effective_date,data_json) VALUES (?,?)',
                               (str(day), json.dumps({'calories':2000, 'carbs':180+offset, 'protein':100, 'fiber':28})))
            health = {'restingHeartRate': 50 + offset % 3, 'sleepSeconds': 25200}
            if offset != 16:
                health['hrv'] = 60 + offset % 3
            self.health(day + timedelta(days=1), **health)

        result = nutrition_recovery(core, start, end)
        rows = result['rows']
        self.assertEqual(len(rows), 42)
        self.assertEqual(rows[7]['before']['nutrients']['kcal'], '400')
        self.assertEqual(rows[7]['before']['comparableNutrients']['carbs'], '60')
        self.assertEqual(rows[7]['before']['nutrients']['fiber'], '8')
        self.assertEqual(rows[7]['before']['nutrients']['protein'], '12')
        self.assertFalse(rows[11]['before']['complete'])
        self.assertFalse(rows[8]['workouts'])
        self.assertIsNone(rows[16]['next']['hrv'])
        self.assertEqual(rows[16]['next']['restingHeartRate']['value'], 51)
        self.assertEqual(rows[21]['before']['targets']['carbs'], 180)
        self.assertEqual(rows[22]['before']['targets']['carbs'], 201)
        self.assertEqual(rows[12]['workouts'][0]['paceDelta'], 110)
        self.assertEqual(rows[-1]['next']['hrv']['typical'], [60, 62])
        magnesium, = result['micronutrientsBefore']
        self.assertEqual(magnesium['value'], '150')

    def test_pulse_at_similar_pace_uses_the_previous_seven_days_and_their_prior_diaries(self):
        day = date(2026, 9, 3)
        self.run_on(day - timedelta(days=8), 1, pace=312, pulse=170)
        self.run_on(day - timedelta(days=7), 2, pace=302, pulse=140)
        self.run_on(day - timedelta(days=3), 3, pace=315, pulse=136)
        self.run_on(day - timedelta(days=2), 4, pace=324, pulse=165)
        self.run_on(day - timedelta(days=1), 5, pace=312, pulse=200, gain=50)
        self.run_on(day, 6, pace=312, pulse=132)
        with core.archive_connection() as db:
            db.execute('INSERT INTO nutrition_diary_days VALUES (?,1)', ('2026-08-26',))
        workout, = nutrition_recovery(core, day, day)['rows'][0]['workouts']
        self.assertEqual(workout['pulseReference'], 138)
        self.assertEqual(workout['pulseDelta'], -6)
        self.assertEqual([match['id'] for match in workout['pulseMatches']], ['3', '2'])
        self.assertEqual(workout['pulseMatches'][1]['before']['date'], '2026-08-26')
        self.assertTrue(workout['pulseMatches'][1]['before']['complete'])
