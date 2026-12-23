"""Versioned Runna sessions on one day: order known instants without inventing unknown starts."""
import unittest
from datetime import date, datetime
from unittest.mock import patch
from fastapi.testclient import TestClient
import app
import server
import test_overview_week as fx
from studio_analytics import overview_week as week

FOLD=date(2026,10,25)

def make(day,uid,label,clock,all_day=False):
    return {**fx.plan(uid,6,title=label),'date':str(day),'start':str(day)+clock if clock else None,'allDay':all_day}

class PlanOrderTests(unittest.TestCase):
    def setUp(self):
        self.fx=fx.WeekTests();self.fx.setUp();self.addCleanup(self.fx.doCleanups)
        self.client=self.enterContext(TestClient(app.app))
    def view(self,day,events):
        now=datetime.combine(day,datetime.min.time(),server.LOCAL_TZ).replace(hour=11)
        self.fx.schedule(*events,now=now)
        class Clock(datetime):
            @classmethod
            def now(cls,tz=None):return now.astimezone(tz) if tz else now.replace(tzinfo=None)
        with patch.object(server,'iso_today',return_value=day),patch.object(week,'datetime',Clock):
            result=self.client.get('/api/analytics/overview-week',params={'start':day.isoformat()})
        self.assertEqual(result.status_code,200);return result.json()['days'][0]['plans']
    def test_autumn_fold_orders_in_absolute_time_without_modifying_input_times_or_swapping_ids(self):
        e=make(FOLD,'first','First exact','T02:50:00+02:00')
        l=make(FOLD,'second','Second exact','T02:10:00+01:00')
        rows=self.view(FOLD,[l,e]);self.assertEqual([(p['title'],p['start']) for p in rows],[(i['title'],i['start']) for i in (e,l)])
        self.assertNotEqual(rows[0]['id'],rows[1]['id']);self.assertTrue(all(x['link']['state']=='none' for x in rows))
    def test_ordinary_day_without_offsets_and_date_only_keeps_existing_records_and_order(self):
        day=fx.D
        src=[make(day,'second','Two','T17:10:00'),make(day,'none','Untimed',None,True),make(day,'first','One','T06:00:00')]
        rows=self.view(day,src);self.assertEqual([x['title'] for x in rows],['Untimed','One','Two'])
    def test_unknown_fold_time_and_all_day_keep_their_slots_between_known_starts(self):
        a=make(FOLD,'mid','No recorded offset','T02:30:00')
        e=make(FOLD,'first','First exact','T02:50:00+02:00'); l=make(FOLD,'late','Second exact','T02:10:00+01:00')
        d=make(FOLD,'all','All day',None,True)
        rows=self.view(FOLD,[a,l,d,e]);self.assertEqual([p['title'] for p in rows],['All day','First exact','No recorded offset','Second exact'])
    def test_equivalent_offsets_keep_stable_title_tie_and_day(self):
        day=fx.D
        e=make(day,'early','Earlier local spelling','T07:00:00Z');l=make(day,'late','Later local spelling','T08:00:00+01:00')
        rows=self.view(day,[l,e]);self.assertEqual([p['title'] for p in rows],[e['title'],l['title']])
