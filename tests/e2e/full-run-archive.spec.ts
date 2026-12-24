import {test, expect} from '@playwright/test'
import {mockDashboardApi} from './fixtures'
test.use({serviceWorkers:'block',reducedMotion:'reduce'})
for (const width of [320,390,1366]) test('full archive stays opt-in, shows missing data and allows pause '+width,async ({page})=>{
  await page.setViewportSize({width,height:900})
  await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}))
  await mockDashboardApi(page)
  await page.route('**/api/analytics/run-performance?*',r=>{
    const d=new URL(r.request().url()).searchParams.get('day')??'2026-12-19'
    return r.fulfill({json:{ok:true,day:d,days:28,first:d,start:d,error:{pace:{n:0,value:null},pulse:{n:0,value:null}},saved:[],plan:null,comparisons:[],runs:[]}})
  })
  await page.route('**/api/analytics/run-history',r=>r.fulfill({json:{ok:true,enabled:false,running:false,wait:0,days:90,total:4,done:2,partial:1,deferred:0,limited:false,failures:0}}))
  let safeReads=0,state='idle';const actions:string[]=[]
  await page.route('**/api/analytics/run-history-full',r=>{
    if(r.request().method()==='POST'){
      const {action}=r.request().postDataJSON();actions.push(action)
      state=action==='pause'?'paused':'running'
    }else safeReads++
    return r.fulfill({json:{ok:true,state,range:['2026-01-01','2026-12-19'],total:state==='idle'?0:5,complete:state==='idle'?0:2,
      sourceStatus:{track:{saved:2,partial:1,'confirmed-absent':1,pending:1}},expectedKm:25,exactCoverage:{pace:13,pulse:10},
      ratingCoverage:{rpe:1,feel:2},requestsToday:4,budget:48,waitSeconds:0,reason:null}})
  })
  await page.goto('/#my-performance')
  const outer=page.locator('details.backfill')
  await outer.locator(':scope > summary').click()
  const full=page.locator('#my-performance-root details.full')
  await expect(full).toBeVisible()
  expect(safeReads).toBe(0);expect(actions).toEqual([])
  await full.locator(':scope > summary').click()
  await expect(full).toContainText('Nije pokrenuta')
  expect(safeReads).toBe(1);expect(actions).toEqual([])
  await full.getByRole('button',{name:'Pokreni cjelovitu dopunu'}).click()
  await expect(full).toContainText('2/5 provjereno')
  await expect(full).toContainText('2 bez svih pouzdano potvrđenih kilometarskih zapisa')
  await full.getByText('Pokrivenost točnih kilometara').click()
  await expect(full).toContainText('Puls: 10/25 km')
  await full.getByRole('button',{name:'Pauziraj dopunu'}).click()
  await expect(full).toContainText('Pauzirana')
  await full.getByRole('button',{name:'Nastavi dopunu'}).click()
  await expect(full).toContainText('U tijeku')
  expect(actions).toEqual(['start','pause','resume'])
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
})


for(const reason of ['storage','rate_limit','authentication'])test('old archive controls make no transport promise for '+reason,async({page})=>{
  await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}));await mockDashboardApi(page);
  await page.route('**/api/analytics/run-performance?*',r=>{const day=new URL(r.request().url()).searchParams.get('day')??'2026-03-10';return r.fulfill({json:{ok:true,day,days:28,first:day,start:day,error:{pace:{n:0,value:null},pulse:{n:0,value:null}},saved:[],plan:null,comparisons:[],runs:[]}})});
  const calls:string[]=[];let passive=0;
  await page.route('**/api/analytics/run-history',r=>{passive++;return r.fulfill({json:{ok:true,enabled:false,running:false,wait:0,days:90,total:0,done:0,partial:0,deferred:0,limited:false,failures:0}})});
  await page.route('**/api/analytics/run-history-full',r=>{if(r.request().method()==='POST')calls.push(r.request().method());else passive++;return r.fulfill({json:{ok:true,state:'held',total:0,complete:0,sourceStatus:{},ratingCoverage:{},expectedKm:0,exactCoverage:{},requestsToday:0,budget:48,waitSeconds:0,reason}})});
  await page.goto('/#my-performance');await page.locator('details.backfill > summary').click();const full=page.locator('#my-performance-root details.full');
  await full.locator(':scope > summary').click();
  if(reason==='storage'){
    for(const panel of [full]){
      await expect(panel).toContainText('Dopuna čeka provjeru spremljenog stanja.');await expect(panel.getByRole('button',{name:/Nastavi|Pauziraj|Provjeri nedostajuće/})).toHaveCount(0);
      const n=passive;await panel.getByRole('button',{name:'Provjeri stanje',exact:true}).click();await expect.poll(()=>passive).toBe(n+1);
    }
  }else{
    await expect(full.getByRole('button',{name:'Nastavi dopunu'})).toBeEnabled();await expect(full).toContainText(reason==='rate_limit'?'Garmin je ograničio dohvat.':'Postojeća Garminova sesija nije dostupna.');
  }
  expect(calls).toEqual([]);
});
