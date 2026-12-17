import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});

// These older analytics flows used to start at a disclosure in the long page.
// Their original shared test file also covers the protected Run Analysis module.
test('V3 running comparison selects two runs and preserves unverified route warning',async({page})=>{
 await mockDashboardApi(page);const runs=[{id:'101',date:'2026-11-01',name:'Synthetic loop A',strideLength:1.2,type:'running',distanceMeters:5000,durationSeconds:1800,paceSecondsPerKm:360,avgHeartRate:120,elevationGain:20,trace:[]},{id:'102',date:'2026-11-02',name:'Synthetic loop B',type:'running',distanceMeters:5000,durationSeconds:1700,paceSecondsPerKm:340,avgHeartRate:null,elevationGain:25,trace:[]}];
 await page.route('**/api/analytics/activities?**',r=>r.fulfill({json:{ok:true,items:runs,total:2,suggestions:[]}}));
 await page.route('**/api/analytics/running-comparison',r=>r.fulfill({json:{ok:true,runs,routeStatus:'Ruta nije provjerena',warnings:['Vremenski uvjeti i podloga nisu poznati.']}}));
 await page.goto('/');await page.getByRole('tab',{name:'Trening & Load',exact:true}).click();await page.locator('.quick-nav [href="#running-comparison"]').click();
 await page.locator('#compare-run-101').check();await page.locator('#compare-run-102').check();await page.getByRole('button',{name:'Usporedi trčanja',exact:true}).click();
 await expect(page.locator('#running-comparison')).toContainText('1,20 m');
 await expect(page.locator('#running-comparison')).toContainText('Ruta nije provjerena');await expect(page.locator('#running-comparison')).toContainText('Vremenski uvjeti i podloga nisu poznati.');
});

test('V3 training response keeps same and next day fatigue apart with incomplete RPE',async({page})=>{
 const days:string[]=[];
 page.on('request',req=>{
   const url=new URL(req.url());
   if(url.pathname==='/api/analytics/training-response')days.push(url.searchParams.get('end')!);
 });
 await mockDashboardApi(page);await page.route('**/api/analytics/training-response?**',r=>r.fulfill({json:{ok:true,rows:[{id:'101',date:'2026-11-01',name:'Synthetic run',type:'running',sportGroup:'running',durationSeconds:1800,trainingLoad:30,rpe:null,nextDate:'2026-11-02',sameDayFatigue:{fatigue:2},nextDayFatigue:{fatigue:7},activitiesOnDay:2,dayCoverage:true}],groups:[{sport:'running',label:'Trčanje',activities:1,rated:0,medianRpe:null}],sports:{running:'Trčanje'},rated:0,total:1,note:'Umor je dnevni zapis.'}}));
 await page.goto('/');await page.getByRole('tab',{name:'Trening & Load',exact:true}).click();await page.locator('.quick-nav [href="#training-trends"]').click();await page.locator('#ps-training-trends-menu [data-part=weekly]').click();await page.locator('#training-response > summary').click();
 await expect(page.locator('#training-response')).toContainText('0/1 aktivnosti');await expect(page.locator('#training-response')).toContainText('2 aktivnosti tog dana');await expect(page.locator('#training-response')).toContainText('7 / 10');await expect(page.locator('#training-response')).toContainText('Dopuni RPE');
 await page.getByRole('tab',{name:'Prehrana',exact:true}).click();
 await page.locator('#date').fill('2026-10-28');
 await expect(page.getByRole('button',{name:'Dodaj unos · Ručak'})).toBeVisible();
 expect(days).not.toContain('2026-10-28');
 await page.getByRole('tab',{name:'Trening & Load',exact:true}).click();
 await expect.poll(()=>days.filter(day=>day==='2026-10-28').length).toBe(1);

});


const shift=(day:string,n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);

test('V3 separates unknown load from zero and excludes sauna only from training totals',async({page})=>{
  await mockDashboardApi(page);
  let missing=false;
  await page.route('**/api/analytics/training-log?*',async route=>{
    const date=new URL(route.request().url()).searchParams.get('day')!;
    const training={date,isRun:true,isSauna:false,id:'1001',name:'Easy',type:'running',trainingLoad:18,distanceMeters:2500};
    const activities=[training,{...training,id:'1002',name:'Sauna',type:'other',trainingLoad:90,isRun:false,isSauna:true}];
    const coverage=Object.fromEntries(Array.from({length:365},(_,i)=>[shift(date,-i),i!==4||!missing]));
    await route.fulfill({json:{ok:true,date,activities,coverage,history:[]}});
  });
  await page.goto('/#training-load');
  const total=page.locator('#ps-summary .ps-indicator:not(.ps-km) strong');
  await expect(total).toHaveText('18');
  await page.locator('#ps-summary [data-ps-series="load"]').click();
  await page.locator('#ps-summary [data-ps-duration="7"]').click();
  const values=page.locator('#ps-summary .ps-measures tbody td');
  await expect(values).toHaveCount(7);
  await expect(values.nth(4)).toHaveText('0');
  missing=true;
  await page.locator('#ps-prev').click();
  await expect(total).toHaveText('—');
  await expect(values.nth(4)).toHaveText('—');
  await page.locator('.quick-nav [href="#activity-details"]').click();
  await page.locator('#ps-archive select').selectOption('sauna');
  await expect(page.locator('#ps-items a')).toHaveCount(1);
  await expect(page.locator('#ps-items a')).toContainText('Sauna');
});

test('V3 shared navigation keeps a single selected tool across tabs',async({page})=>{
  await mockDashboardApi(page);
  await page.goto('/#training-load');
  const links=page.locator('.quick-nav a[data-dashboard-view="performance"]');
  await expect(links).toHaveCount(13);
  const groups=page.locator('#dashboard-view-performance > [data-nav-group]:visible');
  await expect(groups).toHaveCount(1);
  await expect(groups).toHaveAttribute('data-nav-group','training-load');
  await page.locator('.quick-nav [href="#training-trends"]').click();
  await page.locator('#ps-training-trends-menu [data-part="weekly"]').click();
  await page.locator('#dashboard-tab-overview').click();
  await page.locator('#dashboard-tab-performance').click();
  await expect(page.locator('#weekly-plan-disclosure')).toBeVisible();
  await expect(groups).toHaveCount(1);
});
