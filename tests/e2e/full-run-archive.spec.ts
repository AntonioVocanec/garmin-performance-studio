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


for(const width of [320,1366])test('automatic activity measurements and separate controls '+width,async({page})=>{
  await page.setViewportSize({width,height:900})
  await page.route('**/api/**',route=>route.fulfill({json:{ok:false}}))
  await mockDashboardApi(page)
  await page.route('**/api/analytics/run-performance?*',r=>{
    const d=new URL(r.request().url()).searchParams.get('day')??'2026-12-19'
    return r.fulfill({json:{ok:true,day:d,days:28,first:d,start:d,error:{pace:{n:0,value:null},pulse:{n:0,value:null}},saved:[],plan:null,comparisons:[],runs:[]}})
  })
  const data={ok:true,enabled:false,running:false,wait:0,days:90,total:4,done:2,partial:1,deferred:0,limited:false,failures:0,
    activitySync:{enabled:true,total:10,done:7,partial:2,used:44,measured:6,limit:256}}
  const actions:string[]=[]
  await page.route('**/api/analytics/run-history',route=>route.fulfill({json:data}))
  await page.route('**/api/analytics/activity-sync',route=>{
    const action=route.request().postDataJSON().action
    actions.push(action)
    data.activitySync.enabled=action!=='pause'
    return route.fulfill({json:data})
  })
  await page.goto('/#my-performance')
  const outer=page.locator('details.backfill')
  await outer.locator(':scope > summary').click()
  const panel=outer.getByRole('region',{name:'Sve aktivnosti · V2'})
  await expect(panel).toContainText('44/256')
  await expect(panel).toContainText('čeka 3')
  await expect(panel).toContainText('s mjerenjima 6')
  await panel.getByRole('button',{name:'Pauziraj sve sportove'}).press('Enter')
  await expect(panel.getByRole('button',{name:'Provjeri nedostajuće'})).toBeDisabled()
  await panel.getByRole('button',{name:'Nastavi sve sportove'}).press('Enter')
  await expect(panel.getByRole('button',{name:'Provjeri nedostajuće'})).toBeEnabled()
  await panel.getByRole('button',{name:'Provjeri nedostajuće'}).press('Enter')
  await expect.poll(()=>actions).toEqual(['pause','resume','check'])
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
})
