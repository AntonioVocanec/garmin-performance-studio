import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('local recovery history follows the selected date and only loads on demand',async({page})=>{
 await mockDashboardApi(page);
 const reads:string[]=[];
 page.on('request',req=>{if(req.url().includes('/recovery-context?'))reads.push(req.url())});
 await page.goto('/');
 const summary=page.locator('#dashboard-view-overview summary').filter({hasText:'Zajednički pregled oporavka'});
 const panel=summary.locator('..');
 await expect(summary).toBeVisible();expect(reads).toHaveLength(0);
 await summary.focus();await summary.press('Enter');
 await expect(panel.getByLabel('Datum mjerenja').locator('option')).toHaveCount(14);
 await panel.getByLabel('Prikaz povijesti').selectOption('28');
 await expect(panel.getByLabel('Datum mjerenja').locator('option')).toHaveCount(28);
 const days=panel.locator('.history button');
 await expect(days).toHaveCount(28);
 await days.first().click();
 await expect(days.first()).toHaveAttribute('aria-pressed','true');
 await panel.getByLabel('Datum mjerenja').selectOption({index:4});
 await expect(days.nth(23)).toHaveAttribute('aria-pressed','true');
 await page.setViewportSize({width:390,height:844});
 const firstDay=await days.first().boundingBox(), nextWeek=await days.nth(7).boundingBox();
 expect(firstDay!.height).toBeGreaterThanOrEqual(44);
 expect(nextWeek!.y).toBeGreaterThan(firstDay!.y);
 await days.nth(7).click();
 await expect(days.nth(7)).toHaveAttribute('aria-pressed','true');
 const cards=panel.locator('article');
 await expect(cards).toHaveCount(3);
 const first=await cards.first().boundingBox(), second=await cards.nth(1).boundingBox();
 expect(second!.y).toBeGreaterThan(first!.y+first!.height);
 expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 await expect(cards.first()).toContainText('Medijan');
 await expect(panel).not.toContainText(/Referenca i izvor|Dnevni umor|Statistika svih dana/);
 await page.setViewportSize({width:1280,height:800});
 await expect(panel.locator('.explore')).toHaveAttribute('href','#lab-recovery-panel-baseline');
 expect(reads).toHaveLength(2);
 await page.route('**/api/analytics/recovery-context?**',async route=>{
  const response=await route.fetch();
  if(route.request().url().includes('days=14'))await new Promise(r=>setTimeout(r,350));
  await route.fulfill({response}).catch(()=>{});
 });
 await panel.getByLabel('Prikaz povijesti').selectOption('14');
 await panel.getByLabel('Prikaz povijesti').selectOption('28');
 await expect(panel.getByLabel('Datum mjerenja').locator('option')).toHaveCount(28);
 const date=page.locator('#date');
 const original=await date.inputValue();
 const earlier=new Date(original+'T12:00:00Z');earlier.setUTCDate(earlier.getUTCDate()-1);
 await date.fill(earlier.toISOString().slice(0,10));await date.dispatchEvent('change');
 await date.fill(original);await date.dispatchEvent('change');
 await expect(panel.getByLabel('Datum mjerenja')).toHaveValue(original);
 await page.getByRole('tab',{name:'Laboratorij',exact:true}).click();
 await page.locator('#lab-recovery-tab-baseline').click();
 const lab=page.locator('#dashboard-view-lab');
 await lab.getByText('Zajednički pregled oporavka',{exact:true}).click();
 await expect(lab.getByLabel('Datum mjerenja').locator('option')).toHaveCount(14);
 await lab.getByText('Referenca i izvor').first().click();
 await expect(lab.locator('.technical').first()).toContainText('Osobni medijan');
 await lab.getByText('Statistika svih dana u razdoblju').click();
 await expect(lab).toContainText('dokumentiranih dana');
});

test('post-training patterns count comparable mornings and exclude rest days',async({page})=>{
 await mockDashboardApi(page);
 await page.route('**/api/analytics/recovery-context?**',async route=>{
  const response=await route.fetch();
  const data=await response.json();
  data.rows.forEach((day:any,i:number)=>{
   day.previousTraining.activityCount=i<3?2:0;
   day.withShortSleep=i===2?null:true;
   for(const [key,direction] of Object.entries({hrv:'below',restingHeartRate:'above',sleepSeconds:'below'})){
    day.metrics[key].reference.position=i===2&&key==='sleepSeconds'?null:direction;
   }
  });
  await route.fulfill({response,json:data});
 });
 await page.goto('/');
 const panel=page.locator('#dashboard-view-overview .recovery');
 await panel.locator('.cover').click();
 const patterns=panel.getByRole('region',{name:'Obrasci nakon treninga'});
 for(const width of [1280,390]){
  await page.setViewportSize({width,height:844});
  await expect(patterns.getByText('Sva tri odstupanja zajedno su se ponovila')).toBeVisible();
  await expect(patterns).toContainText('2 od 2 usporedivih jutara');
  await expect(patterns.locator('.signals b')).toHaveText(['3 / 3','3 / 3','2 / 2']);
  const boxes=await patterns.locator('.signals>div').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().top));
  expect(width===390?boxes[1]>boxes[0]:boxes[1]===boxes[0]).toBe(true);
  expect(await patterns.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 }
});
