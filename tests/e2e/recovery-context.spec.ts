import {test,expect,type Page} from '@playwright/test';
import {dashboardPayload,mockDashboardApi} from './fixtures';

async function showPanel(page:Page,label:string){
 await page.locator('.ov-more > summary').filter({hasText:label}).click();
}

async function openBaseline(page:Page){
 await showPanel(page,'Garminovi dnevni signali');
 await page.locator('#daily-signals a[href="#lab-recovery-panel-baseline"]').first().click();
}

async function openHistory(page:Page){
 await mockDashboardApi(page);
 const reads:string[]=[];
 await page.route('**/api/analytics/health?**',route=>{
   const params=new URL(route.request().url()).searchParams;
   const start=params.get('start')!,end=params.get('end')!;
   reads.push(end);
   return route.fulfill({json:{ok:true,start,end,rows:[],coverage:{hrv:{
     label:'HRV',source:'Ogledni HRV',unit:'ms',days:0,fetchedDays:0,expectedDays:56,missingDates:[]
   }}}});
 });
 await page.goto('/');
 await openBaseline(page);
 const history=page.locator('#health-history-panel');
 await history.locator('> summary').click();
 await expect(history).toContainText('Ogledni HRV');
 return {history,reads,date:page.locator('#date')};
}

test('a selected future day becomes available at Zagreb midnight without editing the date again',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-03-29T23:59:30+02:00'));
 const {history,reads,date}=await openHistory(page);
 const tomorrow='2026-03-30';
 await date.fill(tomorrow);
 await expect(history).toContainText('odaberi današnji ili raniji datum');
 const end=history.locator('input[type=date]').last();
 await expect(end).toHaveAttribute('max','2026-03-29');
 expect(reads).toEqual(['2026-03-29']);
 await page.clock.setFixedTime(new Date('2026-03-30T00:01:00+02:00'));
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await expect(end).toHaveAttribute('max',tomorrow);
 await expect(history).toContainText('– '+tomorrow+' · mjerenja');
 expect(reads).toEqual(['2026-03-29',tomorrow]);
});

test('a hidden history waits for its own panel and draft dates never relabel the loaded range',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-03-29T10:00:00Z'));
 const {history,reads,date}=await openHistory(page);
 await page.locator('#lab-recovery-tab-sleep').click();
 await date.fill('2026-03-27');
 await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date','2026-03-27');
 expect(reads).toEqual(['2026-03-29']);
 await page.locator('#lab-recovery-tab-baseline').click();
 await expect(history).toContainText('– 2026-03-27 · mjerenja');
 expect(reads).toEqual(['2026-03-29','2026-03-27']);
 await history.locator('input[type=date]').last().fill('2026-03-26');
 await expect(history).toContainText('– 2026-03-27 · mjerenja');
 await history.locator('button[type=submit]').click();
 await expect(history).toContainText('– 2026-03-26 · mjerenja');
});

test('a recovery response with a repeated date cannot displace the missing day',async({page})=>{
 await mockDashboardApi(page);
 let duplicate=true;
 await page.route('**/api/analytics/recovery-context?**',async route=>{
   const data=await (await route.fetch()).json();
   if(duplicate)data.rows[1].date=data.rows[0].date;
   await route.fulfill({json:data});
 });
 await page.goto('/');
 const panel=page.locator('#recovery-root');
 await panel.locator('.cover').click();
 await expect(panel.getByRole('alert')).toBeVisible();
 await expect(panel.locator('.day')).toHaveCount(0);
 duplicate=false;
 await panel.getByRole('button',{name:'Pokušaj ponovno'}).click();
 await expect(panel.locator('.day')).toHaveCount(14);
});

test('local recovery history follows the selected date and only loads on demand',async({page})=>{
 await mockDashboardApi(page);
 const reads:string[]=[];
 page.on('request',req=>{if(req.url().includes('/recovery-context?'))reads.push(req.url())});
 await page.goto('/');
 const summary=page.locator('#dashboard-view-overview summary').filter({hasText:'Zajednički pregled oporavka'});
 const panel=summary.locator('..');
 await expect(summary).toBeVisible();expect(reads).toHaveLength(0);
 await summary.focus();await summary.press('Enter');
 await expect(panel.getByLabel('Datum mjerenja · usporedive metrike')).toBeVisible();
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
 await openBaseline(page);
 const lab=page.locator('#lab-recovery-panel-baseline');
 await lab.getByText('Zajednički pregled oporavka',{exact:true}).click();
 await expect(lab.getByLabel('Datum mjerenja').locator('option')).toHaveCount(14);
 await lab.getByText('Referenca i izvor').first().click();
 await expect(lab.locator('.technical').first()).toContainText('Osobni medijan');
 await lab.getByText('Statistika svih dana u razdoblju').click();
 await expect(lab).toContainText('dokumentiranih dana');
});

test('a future plan remains available without querying recovery history and returning restores readings',async({page})=>{
 await mockDashboardApi(page);
 const reads:string[]=[];
 page.on('request',req=>{
   const url=new URL(req.url());
   if(url.pathname==='/api/analytics/recovery-context')reads.push(url.searchParams.get('end')!);
 });
 const future='2099-04-04';
 await page.route('**/api/analytics/training-decision',async route=>{
   const request=route.request().postDataJSON();
   if(request.day!==future)return route.continue();
   await route.fulfill({json:{ok:true,date:future,mode:'future',anchorId:null,treadmill:false,
     metrics:{},plans:[{title:'Planned Easy Run',distanceKm:5,durationMinSeconds:null,durationMaxSeconds:null}]}});
 });
 await page.goto('/');
 await showPanel(page,'Garminovi dnevni signali');
 await showPanel(page,'Ciljevi i potrošnja energije');
 await showPanel(page,'Izvještaj, raspored i prognoza');
 const panel=page.locator('#recovery-root'),date=page.locator('#date');
 await panel.locator('.cover').click();
 const today=await date.inputValue();
 await expect(panel.getByLabel('Datum mjerenja')).toHaveValue(today);
 await date.fill(future);
 await expect(panel.getByRole('status')).toContainText('još nema mjerenja');
 await expect(panel.getByRole('alert')).toHaveCount(0);
 await expect(panel.locator('.day, select')).toHaveCount(0);
 await expect(page.locator('#training-decision')).toContainText('Planned Easy Run');
 await expect(page.locator('#today-interpretation')).toContainText('Plan za');
 await expect(page.locator('#hero-plan-link')).toBeVisible();
 await expect(page.locator('#day-summary').getByRole('button',{name:'Otvori plan'})).toBeVisible();
 await expect(page.locator('#day-summary .v1-metrics')).toHaveCount(0);
 for(const selector of ['#daily-signals','#activity-goals .layout-3','#training-week-summary','.today-training-card','.health-deep-dive']){
   await expect(page.locator(selector)).toBeHidden();
 }
 await date.fill(today);
 await expect(panel.getByLabel('Datum mjerenja')).toHaveValue(today);
 await expect(page.locator('#daily-signals')).toBeVisible();
 await expect(page.locator('#day-summary .v1-metrics')).toBeVisible();
 await expect(page.locator('#hero-plan-link')).toBeHidden();
 await expect(page.locator('#health-overview-coverage')).toHaveText('3/3');
 expect(reads).not.toContain(future);
});

test('the personal ranges link never requests a history window ending in the future',async({page})=>{
 await mockDashboardApi(page);
 const reads:string[]=[];
 page.on('request',req=>{
   const url=new URL(req.url());
   if(['/api/analytics/health','/api/analytics/recovery-context'].includes(url.pathname))reads.push(url.searchParams.get('end')!);
 });
 const future='2099-04-04';
 await page.goto('/');
 await showPanel(page,'Izvještaj, raspored i prognoza');
 const date=page.locator('#date'),today=await date.inputValue();
 await date.fill(future);
 await expect(page.locator('#training-decision .decision-date')).toHaveAttribute('datetime',future);
 await page.locator('#training-decision').getByRole('link',{name:/Osobni rasponi/}).click();
 const history=page.locator('#health-history-panel');
 await expect(history).toBeVisible();
 if(!await history.evaluate(el=>(el as HTMLDetailsElement).open))await history.locator('> summary').click();
 await expect(history).toContainText('odaberi današnji ili raniji datum');
 await date.fill(today);
 await expect.poll(()=>reads.includes(today)).toBe(true);
 expect(reads).not.toContain(future);
});

test('an open recovery panel refreshes the selected reading and defers updates for hidden tabs',async({page})=>{
 await mockDashboardApi(page);
 let hrv=56,reads=0;
 await page.route('**/api/analytics/recovery-context?**',async route=>{
   reads++;
   const data=await (await route.fetch()).json();
   for(const row of data.rows)row.metrics.hrv.reference.current=hrv;
   await route.fulfill({json:data});
 });
 await page.goto('/');
 const panel=page.locator('#recovery-root'),lab=page.locator('#lab-recovery-panel-baseline .recovery');
 const reading=panel.locator('.reading').first(),refresh=page.locator('#refresh');
 await panel.locator('.cover').click();
 await expect(reading).toHaveText('56 ms');
 await panel.locator('.day').first().click();
 hrv=57;
 await refresh.click();
 await expect(reading).toHaveText('57 ms');
 await expect(panel.locator('.day').first()).toHaveAttribute('aria-pressed','true');
 await openBaseline(page);
 await lab.locator('.cover').click();
 await expect(lab.locator('.reading').first()).toHaveText('57 ms');
 await page.locator('#lab-recovery-tab-sleep').click();
 const before=reads;
 hrv=58;
 await refresh.click();
 await expect(refresh).toBeEnabled();
 // The brief summary remains visible while the detailed panel is hidden.
 await expect(reading).toHaveText('58 ms');
 expect(reads).toBe(before+1);
 await page.locator('#lab-recovery-tab-baseline').click();
 await expect(lab.locator('.reading').first()).toHaveText('58 ms');
 await page.locator('#dashboard-tab-overview').click();
 await expect(reading).toHaveText('58 ms');
 await expect(panel.locator('.day').first()).toHaveAttribute('aria-pressed','true');
 expect(reads).toBe(before+2);
 // A retained dashboard still reports changes to the archive after a failed source update.
 await page.route('**/api/dashboard?**',route=>{
   const day=new URL(route.request().url()).searchParams.get('date')!;
   return route.fulfill({json:{...dashboardPayload(day),sources:{}}});
 });
 hrv=59;
 await refresh.click();
 await expect(page.locator('main.shell')).toHaveAttribute('data-day-load','stale');
 await expect(reading).toHaveText('59 ms');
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
