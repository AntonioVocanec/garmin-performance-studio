import {runMetrics} from './run-navigation';
import {test, expect} from '@playwright/test';
import {mockDashboardApi, dashboardPayload} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const date='2026-10-31';
const runs=['105','104'].map((id,i)=>({
  id,day:date,date:date+(i?'T09:00:00':'T16:00:00'),type:'running',name:i?'Jutarnje trčanje':'Popodnevno trčanje',
  indoor:false,isRun:true,distanceMeters:2000,meters:2000,durationSeconds:600,paceSecondsPerKm:300,
  avgHeartRate:140,trainingLoad:23,bins:0,laps:0,km:2,hill:0
}));
const missing={value:null,knownSum:null,total:0,covered:0,estimated:false};
const food={date:'2026-10-30',complete:false,entryCount:0,targets:{},metrics:{carbs:{...missing,unit:'g',recorded:missing},kcal:{...missing,unit:'kcal'}}};
const context={metrics:{sleepSeconds:{reference:{current:null,median28d:null,unit:'s'}}},previousTraining:{date:food.date,load:null,activityCoverage:false,activityCount:0}};
const empty={days:0,medianHeartRate:null,delta:null};
const emptyGroups={less:empty,equal:empty,more:empty};
const groups={...emptyGroups,less:{days:3,medianHeartRate:145,delta:-5}};
const week=Array.from({length:7},(_,i)=>'2026-10-'+(24+i));
const full={
  sauna:{status:'complete',count:4,observedCount:4,minutes:65,hoursSinceLast:27,bins:[1,0,1,1,0,1,0],groups},
  fuel:{days:week.map((date,i)=>({date,carbs:250,target:300,pct:83.3,kcal:2000,burn:2400,balance:-400,index:i===6?0:null,indexDays:i+1,estimated:false,approximate:false})),
    muscleEstimate:{low:30,high:32.6,age:30},weightDay:week[6],perKg:3.5,percent:83.3,energy:-2800,energyDays:7,streak:-7,groups,
    balanceGroups:{...emptyGroups,more:{days:5,delta:7,medianHeartRate:133,rpeDays:3,rpeDelta:2,medianRpe:4}}}
};
const sparse={
  sauna:{status:'incomplete',count:null,observedCount:0,minutes:null,hoursSinceLast:null,bins:week.map(()=>null),groups:emptyGroups},
  fuel:{days:week.map(date=>({date,carbs:null,target:null,pct:null,kcal:null,burn:null,balance:null,estimated:false,approximate:false})),
    weightDay:null,perKg:null,percent:null,energy:null,energyDays:0,streak:0,groups:emptyGroups}
};

for(const width of [390,1366]){
 test('Sauna i unos UH prije trčanja, dijalozi i nepotpuna arhiva na '+width,async({page})=>{
  await page.setViewportSize({width,height:900});
  await page.clock.setFixedTime(new Date(date+'T17:00:00Z'));
  const errors:string[]=[];
  page.on('pageerror',err=>errors.push(err.name));
  await mockDashboardApi(page,{expandedOverview:true});
  const model=dashboardPayload(date);
  Object.assign(model.normalized,{activity:runs[0],activities:runs,activitiesOnDate:runs});
  await page.route('**/api/dashboard?**', r=>r.fulfill({json:model}));
  const selected={...full,sauna:{...full.sauna}};
  await page.route('**/api/analytics/training-nutrition?**', r=>r.fulfill({json:{
    ok:true,date,start:week[0],windowDays:7,food,context,
    workouts:runs.map((run,i)=>({run:{...run,date,review:{rpe:6,feel:null,rpeSource:'manual',feelSource:null}},groups:[],mixed:false,verdict:'unavailable',...(i?sparse:selected)})),
    coverage:{completeDays:7,expectedDays:7,selectedDayComplete:true}
  }}));
  await page.route('**/api/analytics/run-catalog',r=>r.fulfill({json:{ok:true,items:runs}}));
  await page.route('**/api/analytics/run-insights/*?**',r=>{
    const id=new URL(r.request().url()).pathname.split('/').pop();
    const item=runs.find(run=>run.id===id)!;
    return r.fulfill({json:{ok:true,profile:{max:194,rest:49,coefficients:'male',date,floors:[95,116,132,147,165]},
      review:{watchRpe:null,watchFeel:null,manualRpe:null,manualFeel:null,checkedAt:null},
      run:{...item,s:{distanceMeters:2000,durationSeconds:600,elapsedSeconds:600,avgHeartRate:140},
        km:[1,2].map(km=>({km,pace:300,pulse:140,coverage:1,pulseCoverage:1})),
        bins:[],period:15,laps:[],unalignedLaps:[],hill:{},zones:[],weather:{},path:[],gpsState:'no_gps'}
    }});
  });
  await page.route(url=>/^https?:$/.test(url.protocol)&&url.hostname!=='127.0.0.1',r=>{
    errors.push('vanjski zahtjev');
    return r.abort();
  });
  await page.goto('/#run-analysis');
  const panel=page.locator('#run-analysis-panel'),block=panel.locator('#priprema-trcanja');
  await runMetrics(panel,'recovery');
  await expect(block).toBeVisible();
  await expect(block).toContainText('Sauna');
  const rhythm=block.getByRole('meter',{name:'Kontinuitet saune'});
  await expect(rhythm).toHaveAttribute('aria-valuenow','50');
  const index=block.getByRole('meter',{name:'Indeks energetskog salda'});
  await expect(block).toContainText('600–652 g');
  await expect(block.getByRole('slider')).toHaveCount(0);
  await expect(index).toHaveAttribute('aria-valuenow','0');
  await expect(block).toContainText('7 bpm viši');
  await expect(block).toContainText('2 viši');
  await expect(block).toContainText('83');
  for(const [name,...papers] of [['Sauna i trčanje','25432420','33211153'],['Glikogen i trčanje','36615811']]){
    const button=block.getByRole('button',{name,exact:true});
    const dialog=page.getByRole('dialog',{name,exact:true});
    await button.click();
    await expect(dialog).toBeVisible();
    if(name==='Sauna i trčanje'){
      const study=dialog.getByRole('region',{name:'Promjena volumena plazme u studiji'});
      await expect(study).toContainText('100 % · vrhunac (+17,8 %)');
      await expect(study).toContainText('≈ 28 % vrhunca');
      await expect(study.locator('.sample')).toHaveCount(7);
      await expect(dialog).toContainText('72 sata');
      await expect(dialog.locator('a[href*="stanley-sauna"]')).toBeVisible();
      expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    }
    for(const pmid of papers)await expect(dialog.locator('a[href*="'+pmid+'"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(button).toBeFocused();
    await button.press('Enter');
    await dialog.getByRole('button',{name:'Zatvori',exact:true}).click();
    await expect(dialog).toBeHidden();
    await expect(button).toBeFocused();
  }
  await panel.locator('#activity-chooser').selectOption('104');
  await expect(panel.locator('.new-insights[data-activity]')).toHaveAttribute('data-activity','104');
  await runMetrics(panel,'recovery');
  await expect(block).toContainText('Nepotpuna arhiva');
  await expect(index).toHaveCount(0);
  await expect(rhythm).toHaveCount(0);
  await expect(block).not.toContainText('Energetski saldo i napor');
  await expect(block).toContainText('Za indeks treba 7 uzastopnih dana');
  await expect(block).toContainText('0 / 3');
  await expect(block).toContainText('nedostaje potvrđeni unos UH');
  await expect(block).not.toContainText(/83|\d+\s*%|NaN|undefined|null/);
  await panel.locator('#activity-chooser').selectOption('105');
  await expect(panel.locator('.new-insights[data-activity]')).toHaveAttribute('data-activity','105');
  await runMetrics(panel,'recovery');
  await expect(block).toContainText('83');
  await expect(block).not.toContainText('Nepotpuna arhiva');
  if(width===390){
   for(const [bins,score,label] of [
    [[0,0,0,0,0,0,1],25,'Češći posjeti'],
    [[0,0,0,1,0,0,0],14,'Pauza'],
    [[0,1,0,0,1,0,0],25,'Održavanje ritma'],
    [[1,1,1,1,1,1,2],100,'Održavanje ritma'],
    [[0,0,0,0,0,0,0],0,'Bez zapisa o posjetu']
   ] as const){
    const count=bins.reduce<number>((sum,n)=>sum+n,0);
    Object.assign(selected.sauna,{bins,count,observedCount:count,minutes:count*20,
      hoursSinceLast:count?(6-bins.findLastIndex(n=>n>0))*24+1:null});
    await page.reload();
    await runMetrics(panel,'recovery');
    await expect(rhythm).toHaveAttribute('aria-valuenow',String(score));
    await expect(block).toContainText(label);
    if(score===100){
      await expect(block).toContainText('može povećati volumen plazme');
      await expect(block).toContainText('niži vršni puls');
    }else if(bins[6]===1){
      await expect(block).toContainText('Povratak nakon pauze');
      await expect(block).toContainText('odmah izađi iz saune');
    }else{
      await expect(block.locator('.sauna-tip')).toHaveCount(0);
    }
   }
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  expect(errors).toEqual([]);
 });
}
