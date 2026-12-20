import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
for(const width of [320,390,1366])test('Compare recorded laps, kilometres and incomplete runs '+width,async({page})=>{
  await page.setViewportSize({width,height:844});
  await mockDashboardApi(page);
  const runs=Array.from({length:5},(_,i)=>({id:String(101+i),name:'Tempo training '+i,differences:{paceSecondsPerKm:i===1?-10:0,avgHeartRate:i===1?3:0},date:'2026-11-0'+(i+1),type:'running',trace:[],distanceMeters:5000,paceSecondsPerKm:300}));
  await page.route('**/api/analytics/activities?**',r=>r.fulfill({json:{ok:true,items:runs,total:5,suggestions:[]}}));
  await page.route('**/api/analytics/running-comparison',r=>r.fulfill({json:{ok:true,runs:runs.filter(x=>r.request().postDataJSON().activityIds.includes(x.id)),routeStatus:'Ruta nije provjerena',warnings:[]}}));
  let nativeDetails=0
  await page.route('**/api/analytics/run-review?**',r=>{
    nativeDetails++;
    const params=new URL(r.request().url()).searchParams;
    const id=params.get('activityId');
    const actual=['warmup','active','recovery','active','cooldown'].map((kind,i)=>({
      kind,startMeters:i*1000,endMeters:(i+1)*1000,pace:id==='101'?300:290,seconds:id==='101'?300:290,pulse:i===2?null:140
    }));
    if(id==='103')actual.pop();
    return r.fulfill({json:{ok:true,activityId:id==='104'?'999':id,day:params.get('day'),sourceStatus:id==='105'?'none':'ready',actual}});
  });
  let requests=0;
  await page.route('**/api/analytics/run-duel?**',r=>{requests++;return r.fulfill({json:{ok:true,first:{activityId:'101',day:runs[0].date},second:{activityId:'102',day:runs[1].date},km:[
    {km:1,first:{pace:300,pulse:138},second:{pace:301,pulse:141},comparable:true},
    {km:2,first:null,second:{pace:300,pulse:null},comparable:false,reason:'short'}]}})});
  await page.goto('/#running-comparison');
  for(const run of runs)await page.locator('#compare-run-'+run.id).check();
  await page.getByRole('button',{name:'Usporedi trčanja',exact:true}).click();
  const panel=page.getByRole('region',{name:'Splitovi i struktura'});
  await expect(panel.getByRole('button',{name:'Kilometri'})).toHaveAttribute('aria-pressed','true');
  await expect(panel.locator('.split')).toHaveCount(2);
  expect(nativeDetails).toBe(0);
  await panel.getByRole('button',{name:'Dionice'}).click();
  await expect(panel.locator('.split')).toHaveCount(5);
  await expect(panel.locator('.split').nth(1)).toContainText('10 s/km sporiji');
  await expect(panel.locator('.split').nth(2)).not.toContainText('0 bpm');
  await expect(panel.locator('.totals')).toContainText('4:50/km');
  await panel.getByRole('button',{name:'Kilometri'}).click();
  await expect(panel.locator('.split-card-summary dd').nth(1)).toHaveText('3 otk/min niži');
  await expect(panel).toContainText('Nema obaju punih zapisa');
  const box=page.locator('.summary-table');
  await expect(box.locator('tbody tr').first().locator('td').nth(1)).toContainText('Razlika 10 s/km');
  await expect(box.getByRole('row',{name:/^Puls /}).locator('td').nth(1)).toContainText(/Razlika [−-]3 bpm/);
  expect(await box.evaluate(e=>{e.scrollLeft=500;return Math.abs(e.querySelector('th')!.getBoundingClientRect().left-e.getBoundingClientRect().left)})).toBeLessThan(3);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  await panel.getByRole('button',{name:'Dionice'}).click();
  expect(requests).toBe(1);
  await panel.locator('select').selectOption({index:1});
  await expect(panel.getByRole('button',{name:'Kilometri'})).toHaveAttribute('aria-pressed','true');
  await panel.getByRole('button',{name:'Dionice'}).click();
  await expect(panel).toContainText('Strukture se razlikuju');
  await expect(panel.locator('.split-card-summary')).toHaveCount(0);
  await expect(panel.locator('.split-readings.single').first().locator('thead .series-id')).toHaveText(['A']);
  await expect(panel).not.toContainText('A − B');
  for(const index of [2,3]){
    await panel.locator('select').selectOption({index});
    await expect(panel.getByRole('button',{name:'Kilometri'})).toHaveAttribute('aria-pressed','true');
    await panel.getByRole('button',{name:'Dionice'}).click();
    await expect(panel).toContainText('Nema potvrđenih dionica za B');
    await expect(panel.locator('.split')).toHaveCount(5);
  }
  await page.locator('#compare-run-101').uncheck();
  await expect(panel).toHaveCount(0);
});
