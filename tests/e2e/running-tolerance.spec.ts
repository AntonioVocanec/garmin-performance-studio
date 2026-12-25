import {test, expect} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'

test.use({serviceWorkers:'block',reducedMotion:'reduce',hasTouch:true})
const shift=(day:string,n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10)
for (const width of [390,1366])test('Running Tolerance opens one full tool without changing the selected day at '+width,async({page})=>{
  await page.setViewportSize({width,height:820})
  await mockDashboardApi(page)
  // A verified synthetic dashboard can supply the live points even with no
  // older archived rows. An unbound server would correctly suppress them.
  await page.route('**/api/analytics/native-performance-history?**',route=>{
    const params=new URL(route.request().url()).searchParams
    if(params.get('metric')!=='tolerance')return route.fallback()
    const day=params.get('day')!
    return route.fulfill({json:{ok:true,metric:'tolerance',day,from:shift(day,-364),
      source:'garmin-connect-sdk-0.3.20-daily',scope:'garmin-account',scopeAvailable:true,
      snapshotThrough:null,rows:[]}})
  })
  let mode='complete'
  const requested:string[]=[]
  await page.route('**/api/dashboard?**', r=>{
    const d=new URL(r.request().url()).searchParams.get('date')!
    requested.push(d)
    const p=dashboardPayload(d)
    const partial=mode==='partial'
    p.normalized.garminTraining.runningTolerance=mode==='missing'?null:{
      date:d,feedback:'MEDIUM_LOAD',acuteImpactLoadKm:partial?0:42.5,acuteToleranceKm:partial?0:50,
      acuteDistanceKm:partial?0:37,usedPercent:partial?null:85,status:partial?null:'within',
      history:partial?[]:[
        {date:shift(d,-3),acuteImpactLoadKm:40,acuteToleranceKm:48},
        {date:d,acuteImpactLoadKm:42.5,acuteToleranceKm:50}
      ]
    }
    const native=p.normalized.garminTraining as any
    native.nativeDailyHistoryVersion=1
    native.toleranceHistory=native.runningTolerance?.history??[]
    return r.fulfill({json:p})
  })
  await page.goto('/#training-load')
  await expect(page.locator('#date')).toHaveValue(/^\d{4}-\d{2}-\d{2}$/)
  const date=await page.locator('#date').inputValue()
  const load=page.locator('#training-load'), detail=page.locator('#running-tolerance')
  const ratios=load.locator('#training-load-ratios > summary')
  await ratios.click()
  const summary=load.locator('#running-tolerance-summary')
  await expect(summary).toContainText('85% tolerancije')
  await expect(summary).toContainText('Unutar tolerancije')
  await expect(load.getByRole('heading',{name:'Opterećenje trčanja',exact:true})).toBeVisible()
  await expect(load.locator('#load-ring')).toBeVisible()
  await expect(load.locator('#running-tolerance-chart')).toHaveCount(0)
  const link=summary.getByRole('link',{name:'Detalji za Running Tolerance'})
  if(width<1041)await link.tap()
  else await link.click()
  await expect(page).toHaveURL(/#running-tolerance$/)
  await expect(page.locator('#date')).toHaveValue(date)
  expect([...new Set(requested)]).toEqual([date])
  await expect(detail.locator('#running-tolerance-load')).toHaveText('42,5 km')
  await expect(detail.locator('#running-tolerance-distance')).toHaveText('37 km')
  await expect(detail.locator('#running-tolerance-limit')).toHaveText('50 km')
  await expect(detail.locator('#running-tolerance-chart canvas')).toBeVisible()
  await expect(detail.locator('#running-tolerance-chart')).toHaveAttribute('aria-label',/Garmin.*7 dana/)
  await expect(page.locator('#running-tolerance-chart')).toHaveCount(1)
  await expect(page.locator('.quick-nav [href="#endurance-score"] + a[href="#running-tolerance"] + a[href="#load-focus"] + a[href="#running-economy"]')).toHaveCount(1)
  expect(await detail.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
  expect(await detail.locator('.panel').evaluate(el=>getComputedStyle(el).overflowY)).not.toMatch(/auto|scroll/)
  mode='partial'
  await page.locator('#ps-prev').click()
  await expect(page.locator('#date')).toHaveValue(shift(date,-1))
  await expect(detail.locator('#running-tolerance-usage')).toHaveText('—')
  await expect(detail.locator('.tolerance-track')).toBeHidden()
  await expect(detail.locator('#running-tolerance-note')).toContainText('Garmin activity load')
  await expect(detail.locator('#running-tolerance-chart canvas')).toHaveCount(0)
  mode='missing'
  await page.locator('#ps-prev').click()
  await expect(detail.locator('#running-tolerance-status')).toHaveText('Nema podataka')
  await expect(detail.locator('#running-tolerance-chart')).toContainText('Nema Garminovih zapisa za odabrano razdoblje')
})

test('old Running Tolerance chart hash opens its new location',async({page})=>{
  await mockDashboardApi(page)
  await page.goto('/#running-tolerance-chart')
  await expect(page.locator('#running-tolerance')).toBeVisible()
  await expect(page.locator('#running-tolerance-chart')).toContainText('Nema Garminovih zapisa')
  await expect(page.locator('#training-load')).toBeHidden()
  await expect(page.locator('.quick-nav a[aria-current="location"]')).toHaveText('Running Tolerance')
})

