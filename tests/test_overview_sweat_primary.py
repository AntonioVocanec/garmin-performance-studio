from datetime import date
from unittest import TestCase
from unittest.mock import patch
import server

D=date(2026,12,12)
def item(amount=None, ident=5711, day=D, **extra):
    return dict(activityId=ident, startTimeLocal=f"{day} 08:15:00", activityName="QA jutarnje trcanje",activityType="running",duration=1800,waterEstimated=amount,**extra)
def rawday(rows, fallback=180):
    parts=[dict(ok=True, data=[*rows[:1], *[item(0,6000+i,day=date(2026,12,10)) for i in range(99)]]),dict(ok=True,data=rows[1:])]
    with patch.object(server,'_data_cache',{}):
        combined=server._activity_pages(D,None,lambda *_:parts.pop(0))
        return server.overview_sweat({'activities':combined,'activityDetail':dict(ok=True,data={'activityId':5711,'summaryDTO':{'waterEstimated':fallback}})},D)
class SweatPrimaryTests(TestCase):
    def test_paginated_primary_wins_in_both_orders_even_with_known_zero(self):
        for value in (0,450):
            for seq in ((None,value),(value,None)):
                with self.subTest(value=value,seq=seq):
                    result=rawday([item(ml) for ml in seq])
                    self.assertEqual((result['ml'],result['covered'],len(result['entries']),result['usedDetail']),(value,1,1,False))
    def test_fallback_only_and_unrelated_and_duplicate_primary(self):
        for rows,expected in [([item(),item()],(180,1,True)),([item(None,5712)],(None,0,False)),([item(450),item(450)],(450,1,False)),([item(350),item(450)],(350,1,False)),([item(450),item(350)],(450,1,False))]:
            with self.subTest(expected=expected):
                result=rawday(rows)
                self.assertEqual((result['ml'],result['covered'],result['usedDetail']),expected)
    def test_parent_suppression_and_history(self):
        r=rawday([item(),item(450),item(150,5755,parentId=5711)])
        self.assertEqual((r['ml'],len(r['entries']),r['usedDetail']),(450,1,False))
        prior=date(2026,12,11)
        r=rawday([item(day=prior),item(410,day=prior)])
        hist=next(d for d in r['history'] if d['date']==str(prior))
        self.assertEqual((hist['ml'],len(hist['entries']),hist['usedDetail']),(410,1,False))
