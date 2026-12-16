import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const day='2026-10-31';
const range={n:5,low:290,center:300,high:310};
const samples=Array.from({length:10},(_,i)=>({date:'2026-'+(i<5?'10':'09')+'-'+(10+i),pace:i<5?300:305,pulse:130,
 duration:1800,km:6,climb:2,head:i<5?null:0,intent:'easy'}));

for(const width of [320,862,1440]){
 test('personal curve, archive control and forecast at '+width,async({page})=>{
  await page.setViewportSize({width,height:900});
  await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));
  await mockDashboardApi(page);
  let saved=false,active=false,automatic=false;
  await page.route('**/api/analytics/run-performance?*',r=>r.fulfill({json:{ok:true,day,days:28,first:'2026-10-04',start:'2026-09-06',
    comparisons:[],error:{pace:{value:5,n:3},pulse:{value:2,n:3}},samples,runs:[],validation:[{intent:'easy',n:5,pace:{error:4,bias:1},pulse:{error:2,bias:0}}],
    profiles:[{intent:'long',items:samples.map(s=>({date:s.date,km:18,changes:[{key:'pulse',first:12,delta:8}]}))}],
    plan:{day:'2026-11-01',title:'Easy Run',intent:'easy',km:6,similar:5,food:[{date:day,complete:false,carbs:null,kcal:null},{date:'2026-10-30',complete:true,carbs:0,kcal:0}],reference:[],loads:[],rolling:[],current:true,
     revision:'a'.repeat(64),expected:{pace:range,pulse:{...range,center:130},dates:[day]},canSave:true,saved,frozen:saved?{pace:300,pulse:130}:null}}}));
  await page.route('**/api/analytics/run-expectation',r=>{
   expect(r.request().postDataJSON()).toEqual({revision:'a'.repeat(64)});
   saved=true;return r.fulfill({json:{ok:true}});
  });
  await page.route('**/api/analytics/run-automation',r=>{
   automatic=r.request().postDataJSON().enabled;
   return r.fulfill({json:{ok:true,enabled:active,automatic,wind:false,windDone:0,windTotal:9,done:7,total:9,days:90,partial:1,deferred:0}});
  });
  await page.route('**/api/analytics/run-wind',r=>{
   expect(r.request().postDataJSON()).toEqual({enabled:true});
   return r.fulfill({json:{ok:true,enabled:active,automatic,wind:true,windDone:0,windTotal:9,done:7,total:9,days:90,partial:1,deferred:0}});
  });
  await page.route('**/api/analytics/run-history',r=>{
   if(r.request().method()==='POST')active=r.request().postDataJSON().action==='start';
   return r.fulfill({json:{ok:true,enabled:active,automatic,wind:false,windDone:0,windTotal:9,done:7,total:9,days:90,partial:1,deferred:0}});
  });
  await page.route('**/api/weather/forecast',r=>r.fulfill({json:{days:[{date:'2026-11-01',low:4,high:13,rainChance:50}]}}));
  await page.goto('/#my-performance');
  const root=page.locator('#my-performance-root');
  await expect(root).toContainText('4 do 13 °C');
  await expect(root.locator('.reminder a')).toHaveText('Provjeri dnevnik za 31.10.2026.');
  await expect(root.locator('.task')).toContainText('Zadatak iz plana');
  await expect(root.locator('.forecast')).toContainText('Ovo su tvoji raniji rezultati');
  await expect(root.locator('.range').first()).toContainText('4:50 – 5:10 min/km');
  const record=root.getByRole('button',{name:'Spremi procjenu prije treninga'});
  await record.focus();
  await record.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await expect(record).toBeInViewport();
  await record.click();
  await expect(root).toContainText('Spremljeno prije treninga');
  await expect(root).toContainText('Tipična pogreška tempa 4 s/km i pulsa 2 bpm');
  const curve=root.locator('.curve');
  await expect(curve).toContainText(/[−-]5 s\/km/);
  await curve.getByLabel('Želim usporediti').selectOption('pace');
  await curve.getByRole('slider').fill('300');
  await expect(curve.locator('article').first()).toContainText('130 bpm');
  const filters=curve.locator('summary');
  await filters.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await expect(filters).toBeInViewport();
  await filters.click();
  await expect(curve.getByLabel(/Vjetar u prsa ili u leđa/)).toBeVisible();
  await curve.getByLabel(/Vjetar u prsa ili u leđa/).check();
  await expect(curve.locator('article').first()).toContainText('Potrebna su 3 datuma');
  await expect(root).toContainText('tipično od 12. km');
  const progress=root.locator('.backfill');
  const control=progress.locator('summary');
  await control.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await expect(control).toBeInViewport();
  await control.click();
  await progress.getByRole('button',{name:'Uključi dohvat vjetra za 90 dana'}).click();
  await expect(progress.getByRole('button',{name:'Isključi dohvat vjetra za 90 dana'})).toBeVisible();
  await progress.getByRole('button',{name:'Pokreni popunjavanje'}).click();
  await progress.getByRole('button',{name:'Pauziraj'}).click();
  await expect(progress).toContainText('pauzirano');
  const auto=progress.getByRole('button',{name:/Automatsko spremanje/});
  await auto.click();
  await expect(auto).toHaveAttribute('aria-pressed','true');
  await expect(progress).toContainText('pauzirano');
  expect(await root.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(3);
 });
}
