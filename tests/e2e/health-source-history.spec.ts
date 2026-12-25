import {test, expect} from '@playwright/test';
import {healthStatusPayload, mockDashboardApi} from './fixtures';
test.use({serviceWorkers:'block'});
for(const width of [390,1366])test('Health Status: samo datumi s očitanjem, '+width,async({page})=>{
  await page.setViewportSize({width,height:844});await mockDashboardApi(page);
  await page.route('**/api/health-status**',async r=>{
    const d=healthStatusPayload(new URL(r.request().url()).searchParams.get('date')!);
    d.days.forEach((v,i)=>{const a=v.readings.temperature;
      if([50,52,53].includes(i)){a.value=i===50?0:0.1;a.low=-0.5;a.high=0.5;a.status='within';}
      else{Object.assign(a,{value:null,low:null,high:null,count:null,status:'missing'});}
      Object.assign(v.readings.oxygen,{value:null,low:null,high:null,count:null,status:'missing'});
    });await r.fulfill({json:d});
  });
  await page.goto('/#view-performance');await page.locator('.quick-nav a[href="#health-status"]').click();
  const panel=page.locator('#health-status-panel');await panel.locator('.hs-row').filter({hasText:'Temperatura'}).click();
  const chart=panel.locator('.hs-chart'),points=chart.locator('.hs-point');
  await expect(points).toHaveCount(4);await expect(chart.locator('svg line')).toHaveCount(1); await expect(points.nth(1)).toHaveAttribute('aria-label',/Nedostupno mjerenje/);
  const target=await page.locator('#date').inputValue();
  const dated=(n:number)=>new Date(Date.parse(target)-n*86400000).toLocaleDateString('hr-HR',{dateStyle:'long',timeZone:'UTC'});
  const labels=await points.evaluateAll(es=>es.map(e=>e.getAttribute('aria-label')||''));
  expect(labels.map((label,i)=>label.includes(dated([5,4,3,2][i])))).toEqual([true,true,true,true]);
  await expect(points.last()).toHaveAttribute('tabindex','0');await points.last().focus();await page.keyboard.press('ArrowLeft');await page.keyboard.press('Enter');
  await expect(panel.locator('.hs-step time')).toHaveAttribute('datetime',new Date(Date.parse(target)-3*86400000).toISOString().slice(0,10));await expect(page.locator('#date')).toHaveValue(target);
  await panel.locator('.hs-row').filter({hasText:'Pulse Ox'}).click();await expect(points).toHaveCount(0);
  await expect(chart).toContainText('Nema mjerenja');await expect(chart.locator('svg text')).toHaveCount(0);
});
