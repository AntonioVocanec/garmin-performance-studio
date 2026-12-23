"""Week indicators and unbounded consecutive days remain independent."""
import sqlite3
import unittest
from contextlib import closing
from datetime import date, timedelta
from nutrition.migrations import MIGRATIONS
from nutrition.service import NutritionService


class DiaryStreakTests(unittest.TestCase):
    def test_long_history_gaps_historical_selection_and_one_day_before_week(self):
        day=date(2026,1,18) # Sunday
        with closing(sqlite3.connect(':memory:')) as db:
            for m in MIGRATIONS.values():m(db)
            service=NutritionService(None,lambda:day)
            for i in range(-1,4001):
                db.execute('INSERT INTO nutrition_diary_days VALUES (?,?)',
                           ((day-timedelta(days=i)).isoformat(),int(i not in (2,18))))
            read=[0]
            def count_days(cursor, row):
                if len(cursor.description)==1 and cursor.description[0][0]=='entry_date':
                    read[0]+=1
                return row
            db.row_factory=count_days
            for offset,expected in ((0,2),(1,1),(2,0),(6,12),(7,11),(18,0),(60,3941),(4000,1),(4001,0)):
                d=day-timedelta(days=offset)
                read[0]=0
                report=service.diary_completion_summary(db,d)
                self.assertEqual(report['streak'],expected)
                if offset==0:
                    self.assertLessEqual(read[0],8,'two-day streak materialized remote history')
                for marker in report['week']:
                    stamp=date.fromisoformat(marker['date']); idx=(day-stamp).days
                    self.assertEqual(marker['state'],'upcoming' if stamp>d else
                        'complete' if -1<=idx<=4000 and idx not in (2,18) else 'incomplete')
            # Removing the known gaps must not cap a genuine multi-year streak.
            db.execute('UPDATE nutrition_diary_days SET complete=1')
            self.assertEqual(service.diary_completion_summary(db,day)['streak'],4001)
            self.assertEqual(service.diary_completion_summary(db,date.min)['streak'],0)
