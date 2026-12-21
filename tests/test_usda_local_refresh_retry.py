"""On-disk synthetic USDA archives, real import, date-level gate and zero external network."""
import contextlib,datetime,io,json,sys,tempfile,unittest,zipfile,os
from pathlib import Path
src=Path(__file__).resolve().parents[1]; sys.path[:0]=[str(src),str(src/'tests')]
import test_usda_local_store as basic
import test_usda_local_branded as branded
from test_usda_local_refresh import T,POL,source,Fake
from nutrition.providers import usda_local_refresh as r
from unittest.mock import patch
def public(bad,date):
    b=io.BytesIO()
    with zipfile.ZipFile(b,'w') as z:
        i=zipfile.ZipInfo('FoodData_Central_branded_food_json_'+date+'.json',(2025,1,1,0,0,0))
        data={'BrandedFoods':[branded.item(711)]}
        if bad: data={'BrandedFoodx':data['BrandedFoods']}
        z.writestr(i,json.dumps(data))
    return b.getvalue()

class RefreshCorrection(unittest.TestCase):
 def test_corrected_unpublished_archive_is_retried(self):
    with tempfile.TemporaryDirectory() as temp:
        t=Path(temp);root=t/'catalog';fixture=Fake()
        basic.foundation(t/'f.zip',[basic.food(100)])
        basic.sr(t/'s.zip')
        basicbytes={'foundation':(t/'f.zip').read_bytes(),'sr':(t/'s.zip').read_bytes()}
        bad=False
        fixture.bytes=lambda k: basicbytes[k] if k in basicbytes else public(bad,f'2025-{fixture.release[k]:02}-01')
        run=lambda day:r.refresh(root,publisher=fixture,now=T+datetime.timedelta(days=day),policy=POL)
        with patch('socket.create_connection',side_effect=AssertionError('unexpected network')):
            self.assertEqual(run(0)['status'],'published')
            old=(root/'active.json').read_bytes()
            fixture.release['branded']=2;bad=True
            with self.assertRaisesRegex(ValueError,'expected BrandedFoods'):run(1)
            self.assertEqual(old,(root/'active.json').read_bytes())
            self.assertEqual(run(1)['last'],'failed')
            self.assertEqual(len(fixture.gets),4)
            self.assertEqual(len(public(True,'2025-02-01')),len(public(False,'2025-02-01')))
            bad=False
            self.assertEqual(run(2)['status'],'published')
            self.assertEqual(fixture.gets[3:],[source('branded',2)]*2);self.assertNotEqual(old,(root/'active.json').read_bytes())
            self.assertEqual(run(3)['status'],'unchanged')
            self.assertEqual(len(fixture.gets),5)
 def test_repair_does_not_substitute_changed_bytes_for_accepted_source(self):
    with tempfile.TemporaryDirectory() as temp:
        t=Path(temp);root=t/'catalog';fixture=Fake()
        basic.foundation(t/'f.zip',[basic.food(100)]);basic.sr(t/'s.zip')
        basicbytes={'foundation':(t/'f.zip').read_bytes(),'sr':(t/'s.zip').read_bytes()}
        milk=public(False,'2025-01-01')
        fixture.bytes=lambda k: basicbytes[k] if k in basicbytes else milk
        run=lambda day:r.refresh(root,publisher=fixture,now=T+datetime.timedelta(days=day),policy=POL)
        self.assertEqual(run(0)['status'],'published')
        old=(root/'active.json').read_bytes()
        active=r.read_active(root)
        seal=json.loads((active.db_path.parent/'seal.json').read_bytes())
        key=r.hashlib.sha256(r.stable(r.identity(r.Archive(**seal['sources']['branded'])))).hexdigest()
        (root/'sources'/(key+'.zip')).write_bytes(b'damaged local cache')
        fixture.release['foundation']=2
        # Identical approved archive descriptors and size, different valid branded content.
        buff=io.BytesIO()
        with zipfile.ZipFile(io.BytesIO(milk)) as z, zipfile.ZipFile(buff,'w') as new:
            name=z.namelist()[0]; info=z.getinfo(name);data=z.read(name)
            self.assertIn(b'Example Foods',data)
            new.writestr(info,data.replace(b'Example Foods',b'Samples Foods'))
        changed=buff.getvalue(); self.assertNotEqual(changed,milk); self.assertEqual(len(changed),len(milk)); milk=changed
        with self.assertRaisesRegex(r.CatalogError,'accepted|verified'):run(1)
        self.assertEqual(old,(root/'active.json').read_bytes())
        milk=public(False,'2025-01-01')
        self.assertEqual(run(2)['status'],'published')

if __name__=='__main__':unittest.main()