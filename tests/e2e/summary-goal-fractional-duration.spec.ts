import {test,expect} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'
const cases=[
  {id:'exact',seconds:[1200.09,900.06,1499.85],status:'met',exact:true},
  {id:'reverse',seconds:[1499.85,900.06,1200.09],status:'met',exact:true},
  {id:'short',seconds:[1200.09,900.06,1499.84],status:'open',rest:'0,01 s'},
  {id:'over',seconds:[1200.09,900.06,1499.86],status:'met'},
  {id:'nearBelow',seconds:[3599.9999999999995,4.9e-13],status:'open',rest:'manje od 0,001 s'},
  {id:'nearOver',seconds:[3600,1e-14],status:'met'},
] as const
for(const width of [389,1340])for(const v of cases)test('native-shaped fractional duration goal '+v.id+' '+width,async({page})=>{
  const day='2025-01-03',dates=['2025-01-01','2025-01-02',day]
  await page.setViewportSize({width,height:840});await page.clock.setFixedTime(new Date(day+'T13:00:00Z'))
  await page.route('**/api/**',r=>r.fulfill({status:404,json:{ok:false}}));await mockDashboardApi(page)
  await page.route('**/api/dashboard?**',r=>r.fulfill({json:dashboardPayload(day)}))
  await page.route('**/api/analytics/summary-goals',r=>r.fulfill({json:{schemaVersion:1,revision:'b'.repeat(32),goals:[{id:'one-hour',sport:'run',period:'month',metric:'duration',target:1}]}}))
  await page.route('**/api/analytics/training-log?**',r=>r.fulfill({json:{ok:true,date:day,activities:v.seconds.map((durationSeconds,i)=>({id:i+1,date:dates[i],type:'running',name:'QA run',isRun:true,distanceMeters:3200,durationSeconds})),coverage:Object.fromEntries(dates.map(d=>[d,true])),history:[]}}))
  await page.goto('/#training-load');const g=page.locator('#training-load-goals [data-goal-id=one-hour]')
  await expect(g).toHaveAttribute('data-goal-state',v.status)
  const status=('rest' in v?v.rest:'Cilj ostvaren');await expect(g.locator('.sg-note')).toContainText(status)
  expect(await g.getAttribute('aria-label')).toContain(status)
  if('exact' in v){await expect(g.locator('.sg-amount')).toHaveText('1 / 1 h');expect(await g.getAttribute('aria-label')).toContain('1 h od 1 h')}
  if(v.id==='nearBelow')await expect(g.locator('.sg-amount')).toContainText('nepunih')
  if(v.id==='nearOver')await expect(g.locator('.sg-amount')).toContainText(/vi[s\u0161]e od/)
})
