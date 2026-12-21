import {test,expect} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'
test.use({serviceWorkers:'block',reducedMotion:'reduce'})
test('old direct bookmark and pane fragments reveal the same standalone instance',async({page})=>{
  await mockDashboardApi(page)
  await page.route('**/api/dashboard?**', r=>{
    const d=new URL(r.request().url()).searchParams.get('date')!
    return r.fulfill({json:dashboardPayload(d)})
  })
  await page.route('**/api/analytics/training-log?*',r=>{
    const date=new URL(r.request().url()).searchParams.get('day')!
    return r.fulfill({json:{ok:true,date,coverage:{},activities:[],history:[]}})
  })
  await page.route('**/api/analytics/garmin-load-ratio-history?*',r=>{
    const date=new URL(r.request().url()).searchParams.get('day')!
    return r.fulfill({json:{ok:true,date,state:'cached',canStart:false,observations:[]}})
  })
  await page.goto('/#load-focus-tool')
  const root=page.locator('#load-focus')
  await expect(root.locator('#load-focus-tool')).toBeVisible()
  await expect(root.locator('#lf-panel-focus')).toBeVisible()
  await expect(page.locator('#load-focus-summary')).toBeHidden()
  await expect(page.locator('#garmin-load-focus-bands')).toHaveCount(1)
  await expect(page.locator('#ps-tools [data-ps-dest=load-focus]')).toHaveAttribute('aria-current','page')
  const day=await page.locator('#date').inputValue()
  await page.evaluate(()=>location.hash='lf-panel-training')
  await expect(root.getByRole('tabpanel',{name:'Training Load'})).toBeVisible()
  await expect(root.getByRole('tab',{name:'Training Load'})).toHaveAttribute('aria-selected','true')
  await expect(page.locator('#date')).toHaveValue(day)
  await page.evaluate(()=>location.hash='load-focus-summary')
  await expect(page.locator('#load-focus-summary')).toBeVisible()
  await expect(root).toBeHidden()
  await page.goBack()
  await expect(root.getByRole('tabpanel',{name:'Training Load'})).toBeVisible()
  await expect(page.locator('#date')).toHaveValue(day)
})

test('shortage is shown only when fresh, selected and supported by its native bucket',async({page})=>{
  await page.setViewportSize({width:360,height:800})
  await mockDashboardApi(page)
  let mode='fresh'
  await page.route('**/api/dashboard?**',r=>{
    const d=new URL(r.request().url()).searchParams.get('date')!
    const p=dashboardPayload(d)
    if(mode==='stale')p.sources.garminTraining={...p.sources.garminTraining,freshness:'stale'}
    p.normalized.garminTraining.loadFocus={date:mode==='previous'?new Date(Date.parse(d)-86400000).toISOString().slice(0,10):d,
      feedback:'AEROBIC_HIGH_SHORTAGE',bands:{aerobicLow:{load:174,targetMin:140,targetMax:220},aerobicHigh:{load:mode==='above'?260:127.4,targetMin:160,targetMax:220},anaerobic:{load:55,targetMin:40,targetMax:80}}}
    return r.fulfill({json:p})
  })
  await page.route('**/api/analytics/training-log?*',r=>{
    const date=new URL(r.request().url()).searchParams.get('day')!
    return r.fulfill({json:{ok:true,date,coverage:{},activities:[],history:[]}})
  })
  await page.goto('/#load-focus-summary')
  const summary=page.locator('#load-focus-summary'), badge=summary.locator('#load-focus-summary-feedback')
  await expect(badge).toHaveText('Nedostaje visoki aerobni load')
  expect(await badge.evaluate(el=>getComputedStyle(el).textAlign)).toBe('center')
  await expect(summary.locator('[data-lf-summary-bucket=aerobicHigh]')).toContainText('127,4')
  mode='previous'
  await page.locator('#ps-prev').click()
  await expect(summary.getByText('spremljeni zapis',{exact:false})).toBeVisible()
  await expect(badge).toBeHidden()
  mode='stale'
  await page.locator('#ps-prev').click()
  await expect(summary.getByText('spremljeni zapis',{exact:false})).toBeVisible()
  await expect(badge).toBeHidden()
  mode='above'
  await page.locator('#ps-prev').click()
  await expect(summary.locator('[data-lf-summary-bucket=aerobicHigh]')).toContainText('260,0')
  await expect(badge).toBeHidden()
})

