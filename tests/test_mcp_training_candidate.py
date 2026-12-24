import asyncio
from contextlib import nullcontext
from datetime import date, timedelta
import copy
import json
from pathlib import Path
import tempfile
import unittest
from studio_analytics import mcp_training_contract as c, mcp_training_archive as a, period_archive_retention as r
from studio_analytics.load_ratio_history import LoadRatioHistory

DAY=date(2026,12,24)
D=str(DAY)


def fixture():
    row={'deviceId':12,'calendarDate':D,'primaryTrainingDevice':True,'trainingStatus':0,
         'trainingStatusFeedbackPhrase':'PRODUCTIVE','sinceDate':'2026-12-20','sport':'RUNNING',
         'acuteTrainingLoadDTO':{'dailyTrainingLoadAcute':0,'dailyTrainingLoadChronic':500,
             'dailyAcuteChronicWorkloadRatio':0,'minTrainingLoadChronic':400,'maxTrainingLoadChronic':600}}
    balance={'deviceId':12,'calendarDate':D,'trainingBalanceFeedbackPhrase':'BALANCED',
             'monthlyLoadAerobicLow':0,'monthlyLoadAerobicLowTargetMin':100,'monthlyLoadAerobicLowTargetMax':200,
             'monthlyLoadAerobicHigh':200,'monthlyLoadAerobicHighTargetMin':100,'monthlyLoadAerobicHighTargetMax':200,
             'monthlyLoadAnaerobic':50,'monthlyLoadAnaerobicTargetMin':0,'monthlyLoadAnaerobicTargetMax':100}
    return {'mostRecentTrainingStatus':{'latestTrainingStatusData':{'12':row}},
            'mostRecentTrainingLoadBalance':{'metricsTrainingLoadBalanceDTOMap':{'12':balance}}}


def raw_status(raw): return raw['mostRecentTrainingStatus']['latestTrainingStatusData']['12']
def raw_focus(raw): return raw['mostRecentTrainingLoadBalance']['metricsTrainingLoadBalanceDTOMap']['12']
def designation(): return {'PrimaryTrainingDevice':{'deviceId':12}}


class Contract(unittest.TestCase):
    def test_one_fetch(self):
        calls=[]
        class Client:
            def get_training_status(self,d): calls.append(('status',d)); return fixture()
            def get_primary_training_device(self): calls.append(('primary',)); return designation()
        p=c.fetch(Client(),D)
        self.assertEqual(calls,[('status',D),('primary',)])
        self.assertEqual(p['load_ratio'],0)
        self.assertEqual(p['chronic_load'],500)
        self.assertEqual(p['training_status']['acuteLoad'],0)
        self.assertEqual(p['load_focus']['bands']['aerobicLow']['load'],0)
        self.assertNotIn('deviceId',json.dumps(p))

    def test_day_per_section(self):
        raw=fixture(); raw_focus(raw)['calendarDate']='2026-12-23'
        self.assertIsNone(c.project(raw,designation(),D)['load_focus'])
        raw=fixture(); raw_status(raw).pop('calendarDate')
        p=c.project(raw,designation(),D)
        self.assertIsNone(p['training_status']);self.assertIsNotNone(p['load_focus'])
        self.assertIsNone(p['source_calendar_date'])

    def test_wrong_device_or_primary(self):
        raw=fixture();raw_status(raw)['deviceId']=13
        self.assertIsNone(c.project(raw,designation(),D)['training_status'])
        raw=fixture();raw['mostRecentTrainingStatus']['latestTrainingStatusData']['13']={'deviceId':12,'calendarDate':D}
        self.assertIsNone(c.project(raw,designation(),D)['training_status'])
        self.assertIsNone(c.project(fixture(),{},D)['training_status'])
        raw=fixture();raw['mostRecentTrainingLoadBalance']['metricsTrainingLoadBalanceDTOMap']['13']={'primaryTrainingDevice':True}
        self.assertIsNone(c.project(raw,designation(),D)['load_focus'])

    def test_owner_aliases_hash_only(self):
        from hashlib import sha256
        raw=fixture();raw_status(raw)['userProfilePK']=123;raw_focus(raw)['ownerId']='123'
        p=c.project(raw,designation(),D,client_owner=123)
        self.assertEqual(p['source_account'],sha256(b'123').hexdigest());self.assertNotIn('123"',json.dumps(p))
        raw_focus(raw)['ownerId']='124'
        with self.assertRaises(ValueError):c.project(raw,designation(),D,client_owner=123)
        raw_focus(raw)['ownerId']=True
        with self.assertRaises(ValueError):c.project(raw,designation(),D)

    def test_invalid_values(self):
        raw=fixture();raw_status(raw)['acuteTrainingLoadDTO'].update(dailyTrainingLoadAcute=True,dailyTrainingLoadChronic=float('nan'),dailyAcuteChronicWorkloadRatio=-1)
        raw_focus(raw)['monthlyLoadAerobicLowTargetMin']=999
        p=c.project(raw,designation(),D)
        self.assertNotIn('acuteLoad',p['training_status']);self.assertNotIn('chronicLoad',p['training_status'])
        self.assertIsNone(p['load_ratio']);self.assertEqual(p['load_focus']['bands']['aerobicLow'],{'load':0})


class Archive(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup);self.folder=Path(self.tmp.name)
        self.db=self.folder/'archive.sqlite'; self.account='a'*64
        (self.folder/r.BIND).write_bytes(r._binding(self.db,self.account));self.owner=(r._ref(self.db),self.account)
        self.scope=lambda:self.owner
    def save(self,p,day=DAY,today=DAY): return a.save(self.folder,self.db,self.owner,p,day,today,current_scope=self.scope)
    def read(self,first=DAY,end=DAY): return a.read_range(self.folder,self.db,self.owner,first=first,end=end,current_scope=self.scope)

    def test_archive_roundtrip_selection_and_empty(self):
        payload=c.project(fixture(),designation(),D)
        self.assertTrue(self.save(payload)); original=self.read()
        self.assertFalse(self.save({'training_contract':c.CONTRACT}));self.assertEqual(original,self.read())
        self.assertFalse(self.save({'load_ratio_provenance':c.RATIO_CONTRACT}));self.assertEqual(original,self.read())
        chosen=a.selected(self.folder,self.db,self.owner,DAY,self.scope)
        self.assertEqual(chosen['loadFocus']['bands']['aerobicLow']['status'],'below')
        self.assertEqual(a.acute_rows(original),[{'date':D,'acuteLoad':0}]);self.assertEqual(a.status_rows(original),[{'date':D,'code':'PRODUCTIVE'}])

    def test_old_day_conflicts_and_partial_dont_replace(self):
        payload=c.project(fixture(),designation(),D);self.save(payload)
        changed=copy.deepcopy(payload);changed['training_status']['acuteLoad']=999
        self.assertFalse(self.save(changed,today=DAY+timedelta(days=1)))
        partial=copy.deepcopy(payload);partial['training_status'].pop('acuteLoad');partial['training_status']['chronicLoad']=99
        self.assertFalse(self.save(partial));self.assertEqual(self.read()[D]['trainingStatus']['acuteLoad'],0)
        self.assertTrue(self.save(changed));self.assertEqual(self.read()[D]['trainingStatus']['acuteLoad'],999)

    def test_owner_change(self):
        self.save(c.project(fixture(),designation(),D)); self.scope=lambda:('wrong',self.account)
        self.assertEqual(self.read(),{});self.assertFalse(self.save(c.project(fixture(),designation(),D)))

    def test_year_history_still_available(self):
        for offset in range(365):
            day=DAY-timedelta(days=offset); raw=fixture();raw_status(raw)['calendarDate']=str(day);raw_focus(raw)['calendarDate']=str(day)
            self.save(c.project(raw,designation(),str(day)),day)
        self.assertEqual(len(self.read(DAY-timedelta(days=364))),365)
        nxt=DAY+timedelta(days=1);raw=fixture();raw_status(raw)['calendarDate']=str(nxt);raw_focus(raw)['calendarDate']=str(nxt)
        self.save(c.project(raw,designation(),str(nxt)),nxt,today=nxt)
        self.assertEqual(len(self.read(DAY-timedelta(days=364),nxt)),366)

    def test_backup_rebind_and_size_limit(self):
        from unittest.mock import patch
        self.save(c.project(fixture(),designation(),D))
        original=(self.folder/a.FILE).read_bytes()
        with r._lock(self.folder):pack=a.backup_entry_locked(self.folder,self.db,self.owner)
        self.assertEqual(pack[a.BACKUP],original)
        new=('b'*64,self.account)
        restored=a.restored_bytes(original,self.owner,new)
        self.assertEqual(json.loads(restored)['archive'],new[0]);self.assertEqual(json.loads(restored)['days'],json.loads(original)['days'])
        with self.assertRaises(ValueError):a.restored_bytes(original,self.owner,('b'*64,'c'*64))
        nxt=DAY+timedelta(days=1);raw=fixture();raw_status(raw)['calendarDate']=str(nxt);raw_focus(raw)['calendarDate']=str(nxt)
        with patch.object(a,'MAX_BYTES',len(original)):
            with self.assertRaises(ValueError):self.save(c.project(raw,designation(),str(nxt)),nxt,today=nxt)
        self.assertEqual((self.folder/a.FILE).read_bytes(),original)

    def test_mismatch_refused_before_any_ratio_or_overlay_write(self):
        p=c.project(fixture(),designation(),D,client_owner=123);p['_mcpProducer']=(9,self.owner)
        calls=[]
        async def read(day):calls.append(day);return p
        w=LoadRatioHistory(self.db,lambda:DAY,read,enabled=True,clock=lambda:1760000000,generation=lambda:9,
             producer_lease=lambda owner:nullcontext(),marker_current=lambda marker:marker==(9,self.owner),capture_training=lambda *args: self.fail('unexpected capture'))
        asyncio.run(w._run([DAY]));self.assertEqual(calls,[DAY]);self.assertEqual(w.archive.read(),{});self.assertEqual(self.read(),{})
        self.assertEqual(w.fill['outcomes'],{'auth_unavailable':1})
        with self.assertRaises(ValueError):self.save(p)

    def test_ratio_worker_single_payload(self):
        p=c.project(fixture(),designation(),D);p['_mcpProducer']=(9,self.owner);calls=[]
        async def read(day):calls.append(day);return p
        def capture(payload,day,today,owner):self.assertEqual(owner,self.owner);self.save(payload,day,today)
        w=LoadRatioHistory(self.db,lambda:DAY,read,enabled=True,clock=lambda:1760000000,generation=lambda:9,
             producer_lease=lambda owner:nullcontext(),marker_current=lambda marker:marker==(9,self.owner),capture_training=capture)
        asyncio.run(w._run([DAY]));self.assertEqual(calls,[DAY]);self.assertEqual(w.archive.read()[D]['ratio'],0);self.assertIn(D,self.read())


if __name__=='__main__':unittest.main()


