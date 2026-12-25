import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});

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
  const total=page.locator('#ps-summary .ps-load strong');
  await expect(total).toHaveText('18 bod.');
  await page.evaluate(()=>location.hash='daily-training-data');
  await page.locator('#daily-training-data [data-ps-series="load"]').click();
  await page.locator('#daily-training-data [data-ps-duration="7"]').click();
  const values=page.locator('#daily-training-data .ps-measures tbody td');
  await expect(values).toHaveCount(7);
  await expect(values.nth(4)).toHaveText('0');
  missing=true;
  await page.locator('#ps-prev').click();
  await expect(values.nth(4)).toHaveText('—');
  await page.locator('.quick-nav [href="#training-load"]').click();
  await expect(page.locator('#ps-summary [data-week-phase="ready"]')).toBeVisible();
  await expect(total).toHaveText('—');
  await page.locator('.quick-nav [href="#activity-details"]').click();
  await page.locator('#ps-archive [aria-label="Vrsta aktivnosti"]').selectOption('sauna');
  await expect(page.locator('#ps-items .ps-archive-row')).toHaveCount(1);
  await expect(page.locator('#ps-items .ps-archive-row')).toContainText('Sauna');
});

test('V3 shared navigation keeps a single selected tool across tabs',async({page})=>{
  await mockDashboardApi(page);
  await page.goto('/#training-load');
  const links=page.locator('.quick-nav a[data-dashboard-view="performance"]');
  await expect(links).toHaveCount(19);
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
