import json
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch
from zoneinfo import ZoneInfo
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient
from studio_analytics import user_profile as u
from studio_analytics import vo2_profile as old

class UserProfileTests(TestCase):
    def test_muscle_estimate_uses_age_at_weighing(self):
        person=u.Personal(birthDate='1996-07-12',heightCm=180,sex='male')
        value=u.muscle_estimate(person,dict(date='2026-07-11',weightKg=80,source='manual'))
        self.assertEqual(set(value),{'age','low','high'})
        self.assertEqual(value['age'],29)
        self.assertAlmostEqual(value['low'],32.818)
        self.assertAlmostEqual(value['high'],35.418)
        female=person.model_copy(update={'sex':'female'})
        other=u.muscle_estimate(female,dict(date='2026-07-12',weightKg=80,source='garmin'))
        self.assertEqual(other['age'],30)
        self.assertAlmostEqual(other['low'],26.12)
        self.assertAlmostEqual(other['high'],28.72)

    def test_muscle_estimate_requires_valid_date_and_complete_measurements(self):
        person=u.Personal(birthDate='1996-07-12',heightCm=180,sex='male')
        for weight in (None, {}, dict(date='2026-02-31',weightKg=80),
                       dict(date='2026-07-11',weightKg=float('nan'))):
            self.assertEqual(u.muscle_estimate(person,weight),'missing')
        weight=dict(date='2026-07-11',weightKg=80)
        self.assertEqual(u.muscle_estimate(u.Personal(),weight),'missing')
        self.assertEqual(u.muscle_estimate(person,dict(weight,date='2016-07-11')),'outside')
        for kg in (60,110):
            self.assertEqual(u.muscle_estimate(person,dict(weight,weightKg=kg)),'outside')

    def test_profile_projects_estimate_for_latest_weighing(self):
        state=self.save(action='personal',personal=dict(birthDate='1996-07-12',heightCm=180,sex='male'))
        weight=dict(date=str(self.d),weightKg=80,measuredAtMs=None)
        with patch('nutrition.local_garmin.weight_history',return_value={'ok':True,'data':[weight]}):
            data=u.profile_view(self.core,state)
        self.assertEqual(data['muscleEstimate'],u.muscle_estimate(state.personal,weight))

    def test_scale_grams_are_dated_independently_of_manual_weight(self):
        scope=('fixture','account')
        row=dict(calendarDate=str(self.d),weight=78000,boneMass=3340,muscleMass=36500)
        rows=[row,dict(calendarDate=str(self.today),weight=77000)]
        with patch('studio_analytics.mcp_rich_passive.enabled',return_value=True), \
                patch('studio_analytics.mcp_rich_passive.context',return_value=(object(),scope)), \
                patch('studio_analytics.mcp_rich_passive.verified_scope',return_value=scope) as verified, \
                patch('studio_analytics.mcp_profile_refresh.read',return_value=rows) as read:
            self.assertEqual(u.scale_composition(self.core,self.today),
                             dict(date=str(self.d),boneMassKg=3.34,muscleMassKg=36.5))
            read.assert_called_once_with(self.core,scope,'profile_body')
            rows.append(dict(row,boneMass=3100))
            self.assertIsNone(u.scale_composition(self.core,self.today))
            rows.pop()
            verified.return_value=None
            self.assertIsNone(u.scale_composition(self.core,self.today))

    def test_scale_missing_or_invalid_values_are_not_zero(self):
        scope=('fixture','account')
        row=dict(calendarDate=str(self.d),weight=78000,boneMass=0,muscleMass=None)
        with patch('studio_analytics.mcp_rich_passive.enabled',return_value=True), \
                patch('studio_analytics.mcp_rich_passive.context',return_value=(object(),scope)), \
                patch('studio_analytics.mcp_rich_passive.verified_scope',return_value=scope), \
                patch('studio_analytics.mcp_profile_refresh.read',return_value=[row]):
            self.assertIsNone(u.scale_composition(self.core,self.today))
            row.update(boneMass=4000)
            self.assertEqual(u.scale_composition(self.core,self.today),
                             dict(date=str(self.d),boneMassKg=4,muscleMassKg=None))
            row.update(weight=78,boneMass=4)
            self.assertIsNone(u.scale_composition(self.core,self.today))
            row.update(weight=78000,boneMass=0,muscleMass=78000)
            self.assertIsNone(u.scale_composition(self.core,self.today))

    def setUp(self):
        self.tmp=self.enterContext(TemporaryDirectory());self.root=Path(self.tmp)
        self.today=date.today();self.core=SimpleNamespace(ROOT=self.root,ARCHIVE_PATH=self.root/'test.sqlite3',LOCAL_TZ=ZoneInfo('Europe/Zagreb'),iso_today=lambda:self.today)
        self.d=self.today-timedelta(days=1)
    def save(self,**change):return u.apply(self.core,u.Change(revision=u.load(self.core).revision,**change))[0]
    def test_confirmed_legacy_band_does_not_invent_dob(self):
        old.update(self.core,old.Change(revision='empty',reference=old.Input(sex='male',age=34)))
        with patch('nutrition.local_garmin.weight_history',return_value={'ok':False,'data':[]}):
            info=u.profile_view(self.core)
        self.assertIsNone(info['personal']['birthDate']);self.assertIsNone(info['age']);self.assertEqual(info['legacyReference'],{'sex':'male','band':30})
    def test_reference_has_birthday_boundary_and_never_uses_selected_date_as_dob(self):
        self.save(action='personal',personal=u.Personal(birthDate='1996-07-12',sex='male',heightCm=185))
        result=u.reference_bands(self.core,date(2026,7,13));self.assertEqual(result['bands'][-1],{'from':'2026-07-12','to':'2026-07-13','band':30});self.assertEqual(result['bands'][-2]['band'],20)
    def test_manual_garmin_order_unknown_time_future_and_correction(self):
        self.save(action='weight',date=str(self.d),time='09:00',weightKg=70.123)
        t=lambda h:int(datetime(self.d.year,self.d.month,self.d.day,h,tzinfo=self.core.LOCAL_TZ).timestamp()*1000)
        original=[{'date':str(self.d),'weightKg':71,'measuredAtMs':t(8)},{'date':str(self.d),'weightKg':71.1,'measuredAtMs':None},{'date':str(self.d),'weightKg':72,'measuredAtMs':t(10)}]
        kept=json.dumps(original,sort_keys=True)
        rows=u.merge_weight(self.core,self.d,self.today,{'ok':True,'data':original});self.assertEqual(rows[-1]['source'],'garmin');self.assertEqual(len(rows),4)
        self.save(action='weight',date=str(self.d),time='11:00',weightKg=70.5)
        rows=u.merge_weight(self.core,self.d,self.today,{'ok':True,'data':original});self.assertEqual(rows[-1]['source'],'manual');self.assertEqual(rows[-1]['weightKg'],70.5);self.assertEqual(json.dumps(original,sort_keys=True),kept)
        self.save(action='remove',id=rows[-1]['id']);self.assertEqual(len(u.load(self.core).manual),1)
        self.assertRaises(Exception,self.save,action='weight',date=str(self.today+timedelta(days=1)),time='09:00',weightKg=70)
    def test_revision_and_backup_restore(self):
        self.save(action='personal',personal=u.Personal(sex='male',heightCm=180))
        current=u.load(self.core);next_state,ok=u.apply(self.core,u.Change(revision='empty',action='personal',personal=u.Personal(sex='female')));self.assertFalse(ok);self.assertEqual(next_state,current)
        self.save(action='weight',date=str(self.d),time='11:00',weightKg=72.1)
        p=u.backup_user_profile(self.core,self.root/'backup.sqlite3');other=SimpleNamespace(**{**vars(self.core),'ARCHIVE_PATH':self.root/'restore.sqlite3'})
        restored=u.restore_user_profile(other,p);self.assertEqual(restored.personal,u.load(self.core).personal);self.assertEqual(restored.manual,u.load(self.core).manual)
        self.assertRaises(Exception,u.restore_user_profile,other,p)
    def test_authorized_read_write_and_no_garmin_call(self):
        app=FastAPI();r=APIRouter(prefix='/api/analytics');u.register_user_profile(r,self.core);app.include_router(r)
        client=TestClient(app)
        with patch('nutrition.local_garmin.weight_history',return_value={'ok':False,'data':[]}) as local:
            raw=client.get('/api/analytics/user-profile');self.assertEqual(raw.status_code,200);self.assertEqual(raw.headers['cache-control'],'private, no-store');self.assertEqual(raw.json()['revision'],'empty')
            invalid=client.put('/api/analytics/user-profile',headers={'Sec-Fetch-Site':'cross-site'},json={'revision':'empty','action':'personal','personal':{'sex':'male'}});self.assertEqual(invalid.status_code,403)
            valid=client.put('/api/analytics/user-profile',headers={'Origin':'http://testserver','Sec-Fetch-Site':'same-origin'},json={'revision':'empty','action':'personal','personal':{'sex':'male','birthDate':'1996-07-12','heightCm':185}});self.assertEqual(valid.status_code,200);self.assertTrue(valid.json()['reference']);self.assertEqual(local.call_count,2)
            ref=client.get('/api/analytics/user-profile/reference',params={'date':'2026-07-13'});self.assertEqual(ref.status_code,200);self.assertNotIn('birthDate',ref.text)

    def test_latest_fitness_observes_source_dates_scope_and_raw_precision(self):
        scope=('mcp','fixture');client=object()
        dated={'calendarDate':str(self.d),'fitnessAge':22.916152801104626}
        rows={'fitness_age_history':{str(self.d):{'coverage':'current','data':dated,'observedAt':'fixture'}},'fitness_age':{}}
        with patch('studio_analytics.mcp_rich_passive.enabled',return_value=True),patch('studio_analytics.mcp_rich_passive.context',return_value=(client,scope)),patch('studio_analytics.mcp_rich_passive.verified_scope',return_value=scope) as checked,patch('studio_analytics.mcp_profile_extra._date_records',side_effect=lambda core,scope,key,*args:rows[key]):
            self.assertEqual(u.latest_fitness_age(self.core,self.today),{'date':str(self.d),'years':dated['fitnessAge'],'source':'garmin'})
            rows['fitness_age'][str(self.today)]={'coverage':'current','data':{'calendarDate':str(self.today),'fitnessAge':23.4},'observedAt':'fixture'}
            self.assertEqual(u.latest_fitness_age(self.core,self.today)['years'],23.4)
            self.assertIsNone(u.latest_fitness_age(self.core,self.d-timedelta(days=1)))
            checked.return_value=None
            self.assertIsNone(u.latest_fitness_age(self.core,self.today))
        with patch('studio_analytics.mcp_rich_passive.enabled',return_value=False):
            self.assertIsNone(u.latest_fitness_age(self.core,self.today))
