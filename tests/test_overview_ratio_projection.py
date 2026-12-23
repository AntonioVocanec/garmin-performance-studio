from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch
from fastapi.testclient import TestClient
import app as web
from studio_analytics.load_ratio_history import LoadRatioHistory

class OverviewRatioProjection(unittest.TestCase):
    def test_selected_is_from_same_archive_with_exact_date_preserves_zero_no_remote_and_does_not_read_chronic(self):
        day = date(2026, 12, 23)
        with TemporaryDirectory() as temp:
            upstream = Mock(side_effect=AssertionError("no remote"))
            task = LoadRatioHistory(Path(temp)/"synthetic.sqlite", lambda:day, upstream)
            task.archive.add(day, 0, day, 1800000001)
            task.archive.add(day-timedelta(days=1), 1.15, day, 1800000000)
            with patch.object(web.app.state,'load_ratio_history',task,create=True):
                client = TestClient(web.app)
                base = "/api/analytics/garmin-load-ratio-history?day="
                full = client.get(base+str(day)).json()
                with patch.object(task.archive,'chronic_rows',side_effect=AssertionError("no year projection")):
                    for offset,expected in [(0,0),(-1,1.15),(-2,None),(1,None),(-365,None)]:
                        d=str(day+timedelta(days=offset))
                        response=client.get(base+d+"&selected_only=true")
                        self.assertEqual(response.status_code,200)
                        self.assertEqual(response.headers['Cache-Control'],'private, no-store')
                        rows=[r for r in full['observations'] if r['date']==d]
                        self.assertEqual(response.json(),{'ok':True,'date':d,'observations':rows})
                        self.assertEqual(rows[0]['ratio'] if rows else None,expected)
                    task.archive.path.write_text('{bad',encoding='utf-8')
                    reply=client.get(base+str(day)+"&selected_only=true").json()
                    self.assertEqual((reply['state'],reply['observations']),('archive_error',[]))
            upstream.assert_not_called()
