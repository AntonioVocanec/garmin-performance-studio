import {test,expect} from './vo2-offline-guard';
import {mockDashboardApi,healthStatusPayload} from './fixtures';
const day='2026-12-24',shift=(n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10)
for (const width of [390,1366]) {
 test('Pulse Ox mixed legacy + bound source daily archive never blanks valid 7/28/90/365 history '+width,async({page})=>{
  await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));await mockDashboardApi(page)
  let visible=true
  await page.route('**/api/analytics/health?**',route=>{
   const q=new URL(route.request().url()).searchParams,end=q.get('end')!,start=q.get('start')!
   const n=(Date.parse(end)-Date.parse(start))/86400000+1
   const rows=visible?Array.from({length:Math.min(n,205)},(_,i)=>({date:new Date(Date.parse(end)-i*86400000).toISOString().slice(0,10),daySpO2:96,
    observations:{daySpO2:i===0?{source:'mcp:dailySummaries',profileBound:true}:i===1?{source:'personal:dailySummaries',profileBound:true}:{source:'dailySummaries',profileBound:false}}})):[]
   return route.fulfill({json:{ok:true,start,end,rows,coverage:{daySpO2:{source:'dailySummaries',expectedDays:n,scopeAvailable:visible}}}})
  })
  await page.route('**/api/pulse-ox**',r=>r.fulfill({json:{ok:true,_noSourceRead:true,measuredOnly:true,partial:true,profiles:[],analysis:null,
   localMeasurements:{data:[{date:day,producer:'mcp',sleepAverage:94}]}}}))
  await page.goto('/#pulse-ox-acclimation')
  const box=page.locator('.ox-daily-archive');const status=box.locator('[data-daily-coverage]')
  await expect(status).toContainText('7 / 7')
  await expect(box.getByText('Ranija lokalna arhiva',{exact:false}).first()).toBeVisible()
  await expect(box.locator('.daily-value')).toContainText('MCP')
  for(const [n,want] of [[28,28],[90,90],[365,205]]){
   await box.getByRole('button',{name:n+' dana',exact:true}).click()
   await expect(status).toContainText(want+' / '+n)
   await expect(box.locator('.daily-value')).toContainText('MCP')
  }
  visible=false;await box.getByRole('button',{name:'28 dana',exact:true}).click()
  await expect(status).toContainText('0 / 28');await expect(box.getByText('Lokalni profil nije potvrđen.')).toBeVisible()
  await expect(box.locator('.daily-value')).toHaveCount(0)
  await expect(page.getByText('Garmin – dnevni Pulse Ox (lokalna mjerenja)',{exact:true})).toHaveCount(0)
 });
 test('Health Status separates legacy night HRV, formats actual breathing and compares only prior confirmed nights '+width,async({page})=>{
  await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));await mockDashboardApi(page)
  let visible=true,history=true
  await page.route('**/api/health-status**',route=>{
   const end=new URL(route.request().url()).searchParams.get('date')!
   if(!visible)return route.fulfill({json:{ok:false,status:503,_noSourceRead:true,scopeAvailable:false}})
   const raw=healthStatusPayload(end,52);
   const report=raw.days.map((row,i)=>({...row,outliers:null,producer:i===55?'mcp':i===54&&history?'mcp':undefined,
     readings:Object.fromEntries(Object.entries(row.readings).map(([id,r])=>[id,{...r,
       value:i===55?id==='respiration'?13:r.value:i===54&&history?id==='respiration'?13.4:r.value:null,low:null,high:null,count:null,status:i===55||i===54&&history?'unknown':'missing'}]))}))
   const legacyNightHrv={through:end,source:'legacy-local',profileBound:false,rows:[
    {date:new Date(Date.parse(end)-2*86400000).toISOString().slice(0,10),value:65,source:'hrv',profileBound:false,fetchedAt:end+'T08:00:00Z'},
    {date:new Date(Date.parse(end)-20*86400000).toISOString().slice(0,10),value:60,source:'hrv',profileBound:false,fetchedAt:end+'T08:00:00Z'}]}
   return route.fulfill({json:{...raw,days:report,stale:true,measuredOnly:true,legacyNightHrv}})
  })
  await page.goto('/#health-status');const panel=page.locator('#health-status-panel');
  await expect(panel.locator('.hs-summary')).toContainText('Usporedba s prethodnim mjerenjima')
  await expect(panel.locator('.hs-summary')).toContainText('Uspoređeno 5 od 5')
  await expect(panel.getByText(/Kako čitati Health Status/)).toHaveCount(0)
  await expect(panel.locator('.legacy-hrv')).toBeVisible();
  await expect(panel.locator('.legacy-hrv')).toContainText('2 od 365 noći');
  await panel.locator('.hs-row').filter({hasText:'Disanje'}).click()
  await expect(panel.locator('.hs-values strong')).toHaveText('13')
  await expect(panel.locator('[data-measured-comparison]')).toContainText('13,4')
  await expect(panel.locator('[data-measured-comparison]')).toContainText('0,4')
  await expect(panel.locator('.hs-baseline').first()).toContainText('Osobni raspon nije dostupan');
  await expect(panel.getByRole('slider')).toHaveCount(0)
  history=false;await panel.getByRole('button',{name:/Osvježi Health Status/}).click()
  await expect(panel.locator('.hs-summary')).toContainText('Nema prethodnih potvrđenih mjerenja')
  await expect(panel.locator('[data-measured-comparison]')).toHaveCount(0)
  visible=false;await panel.getByRole('button',{name:/Osvježi Health Status/}).click()
  await expect(panel.locator('.legacy-hrv')).toHaveCount(0)
  await expect(panel.locator('.hs-values')).toHaveCount(0)
 });
}
