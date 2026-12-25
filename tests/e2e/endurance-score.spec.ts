import {test, expect} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'

test.use({serviceWorkers:'block',reducedMotion:'reduce',hasTouch:true})
const shift=(day:string,n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10)
const classification='Vrlo utreniran'

for(const width of [390,1366])test('Endurance and Training Status detail shortcuts at '+width,async({page})=>{
  await page.setViewportSize({width,height:820})
  await mockDashboardApi(page)
  // A synthetic verified dashboard must have a matching local scope.
  await page.route('**/api/analytics/native-performance-history?**', r=>{
    const params=new URL(r.request().url()).searchParams;
    const day=params.get('day')!;
    return r.fulfill({json:{ok:true,metric:params.get('metric'),day,from:shift(day,-364),
      source:'garmin-connect-sdk-0.3.20-daily',scope:'garmin-account',scopeAvailable:true,
      snapshotThrough:null,rows:[]}})
  })
  const days:string[]=[]
  let missing=false
  await page.route('**/api/dashboard?**',r=>{
    const d=new URL(r.request().url()).searchParams.get('date')!
    days.push(d)
    const p=dashboardPayload(d)
    ;(p.normalized.garminTraining as any).nativeDailyHistoryVersion=1
    p.normalized.garminTraining.enduranceScore=missing?null:{
      date:d,score:7400,periodAverage:7000,periodMax:7500,
      classification:{key:'wellTrained',label:classification},
      history:[{date:shift(d,-3),score:7200},{date:shift(d,-1),score:null},{date:d,score:7400}]
    }
    return r.fulfill({json:p})
  })
  await page.route('**/api/analytics/training-status-history?*',r=>{
    const d=new URL(r.request().url()).searchParams.get('day')!
    return r.fulfill({json:{ok:true,date:d,observations:[{date:shift(d,-4),code:'PEAKING'}]}})
  })
  await page.goto('/#training-load')
  const goLoad=async()=>{
    if(width<1041)await page.locator('#ps-more').click()
    await page.locator((width<1041?'#ps-tools':'.quick-nav')+' a[href="#training-load"]').click()
  }
  const load=page.locator('#training-load'), detail=page.locator('#endurance-score')
  await expect(page.locator('#date')).toHaveValue(/^\d{4}-\d{2}-\d{2}$/)
  const selected=await page.locator('#date').inputValue()
  const summary=load.locator('#endurance-score-summary')
  await expect(summary.locator('b')).toHaveText(/7\D?400/)
  await expect(summary).toContainText(classification)
  await expect(load.locator('#endurance-score-chart')).toHaveCount(0)
  await expect(summary).not.toContainText('28 dana')
  const enduranceLink=summary.getByRole('link',{name:'Detalji za Endurance Score'})
  if(width<1041)await enduranceLink.tap()
  else await enduranceLink.click()
  await expect(page).toHaveURL(/#endurance-score$/)
  await expect(page.locator('#date')).toHaveValue(selected)
  await expect(detail.locator('#endurance-score-value')).toHaveText(/7\D?400/)
  await expect(detail.locator('#endurance-score-average')).toHaveText(/7\D?000/)
  await expect(detail.locator('#endurance-score-maximum')).toHaveText(/7\D?500/)
  await expect(detail.locator('#endurance-score-change')).toHaveText('+200')
  await expect(detail.locator('#endurance-score-chart canvas')).toBeVisible()
  await expect(detail.locator('details[data-chart-inspector-for="endurance-score-chart"]')).toHaveCount(1)
  await expect(page.locator('#endurance-score-chart')).toHaveCount(1)
  await expect(page.locator('.quick-nav [href="#vo2-max"] + [href="#endurance-score"] + [href="#running-tolerance"]')).toHaveCount(1)
  expect(await detail.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
  expect(await detail.locator('.panel').evaluate(el=>getComputedStyle(el).overflowY)).not.toMatch(/auto|scroll/)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
  await page.goBack()
  await expect(load).toBeVisible()
  await expect(summary).toBeVisible()
  const status=load.locator('#garmin-training-status')
  await expect(status).toHaveText('Produktivan')
  const statusLink=status.locator('..').getByRole('link',{name:'Detalji za Training Status'})
  if(width<1041)await statusLink.tap()
  else await statusLink.click()
  await expect(page).toHaveURL(/#training-status$/)
  await expect(page.locator('#date')).toHaveValue(selected)
  const history=page.locator('#training-status')
  for(const period of [7,28,90,365]){
    await expect(history.getByRole('button',{name:period+' dana',exact:true})).toBeVisible()
  }
  await history.getByRole('button',{name:'365 dana'}).click()
  await expect(history.locator('.ps-status-month i')).toHaveCount(365)
  expect(new Set(days)).toEqual(new Set([selected]))
  await goLoad()
  await summary.getByRole('link',{name:'Detalji za Endurance Score'}).click()
  missing=true
  await page.locator('#ps-prev').click()
  await expect(page.locator('#date')).toHaveValue(shift(selected,-1))
  await expect(detail.locator('#endurance-score-note')).toHaveText('Za ovaj datum nema procjene izdržljivosti.')
  await expect(detail.locator('#endurance-score-chart canvas')).toHaveCount(0)
  await goLoad()
  await expect(summary).toContainText('Nema podataka')
})

test('old chart hash reveals the same dedicated tool on startup',async({page})=>{
  await mockDashboardApi(page)
  await page.goto('/#endurance-score-chart')
  await expect(page.locator('#endurance-score')).toBeVisible()
  await expect(page.locator('#endurance-score-note')).toContainText('nema procjene')
  await expect(page.locator('#training-load')).toBeHidden()
  await expect(page.locator('.quick-nav a[aria-current="location"]')).toHaveText('Endurance Score')
})
