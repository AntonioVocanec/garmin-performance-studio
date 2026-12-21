import {test,expect} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'
test.beforeEach(async({context, page, baseURL})=>{
  const origin=new URL(baseURL!).origin
  await context.route('**/*',route=>{
    const req=route.request(), u=new URL(req.url())
    if(u.origin!==origin || req.method()!=='GET' || u.pathname.startsWith('/api/')) return route.abort()
    return route.continue()
  })
  // A page fixture may supply a synthetic mock, but unknown calls never reach live APIs.
  await page.route('**/api/**',route=>route.fulfill({json:{ok:false}}))
})

const day='2026-12-19'
const yesterday='2026-12-18'
const passed='2026-12-17'
const broken='2026-12-16'
const key='performance-studio.training.summary.v1'

for(const width of [320,390,1366])test('optional active and resting energy has same-day Nutrition detail, '+width,async({page})=>{
  await page.setViewportSize({width,height:900})
  await mockDashboardApi(page)
  await page.clock.setFixedTime(new Date(day+'T15:00:00+01:00'))
  let nutritionQueries:string[]=[]
  await page.route('**/api/dashboard?**',r=>{
    const d=new URL(r.request().url()).searchParams.get('date')!
    const p=dashboardPayload(d)
    Object.assign(p.normalized.dailySummary,{date:d===passed?yesterday:d,activeCalories:d===day?420:0,
      restingCalories:d===yesterday?null:1750,previousDayRestingCalories:1900,totalCalories:2810})
    p.sources.dailySummaries={ok:d!==broken,partial:d===yesterday,count:2}
    return r.fulfill({json:p})
  })
  // The Summary energy does not depend on activity-log coverage.
  await page.route('**/api/analytics/training-log?*',r=>r.fulfill({status:503,json:{ok:false}}))
  await page.route('**/api/nutrition/energy?*',r=>{
    const d=new URL(r.request().url()).searchParams.get('date')!
    nutritionQueries.push(d)
    return r.fulfill({json:{date:d,activeCalories:0,restingCalories:null,totalCalories:null,status:'partial',
      source:'Garmin',fetchedAt:null,provisional:false,history:[],workouts:[],workoutStatus:'available'}})
  })
  await page.goto('/#training-load')
  const box=page.locator('#training-load-energy')
  await expect(box).toBeHidden()
  const portal=page.locator('#ps-summary')
  await portal.getByRole('button',{name:'Prilagodi',exact:true}).click()
  const option=portal.getByRole('checkbox',{name:'Dnevna potrošnja'})
  await expect(option).not.toBeChecked()
  await option.check()
  await expect(box).toBeVisible()
  await expect(box.locator('dd')).toHaveText(['420 kcal','1.900 kcal','2.320 kcal'])
  await expect(box.locator('dt')).toHaveText(['Aktivno','Mirovanje','Procjena za cijeli dan'])
  await expect(box).not.toContainText('2.810')
  await expect(box.locator('[data-summary-energy-state]')).toContainText('18. prosinca 2026.')
  await expect(box).not.toContainText('1.750')
  await expect(box.locator('[data-summary-energy-date]')).toContainText('dosad')
  await portal.getByRole('button',{name:'Gotovo',exact:true}).click()
  await page.locator('#ps-prev').click()
  await expect(page.locator('#date')).toHaveValue(yesterday)
  await expect(box.locator('dd')).toHaveText(['0 kcal','—','—'])
  await expect(box.locator('[data-summary-energy-state]')).toContainText('dostupni')
  await expect(box.locator('[data-summary-energy-date]')).not.toContainText('dosad')
  expect(nutritionQueries).toEqual([])
  expect(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1)).toBe(true)
  await box.getByRole('link',{name:'Detalji u Prehrani'}).click()
  await expect(page).toHaveURL(/#nutrition-energy-detail$/)
  const open=page.getByRole('button',{name:/Dnevna potrošnja/})
  await expect(open).toHaveAttribute('aria-expanded','true')
  await expect(page.locator('#daily-energy-heading')).toBeVisible()
  await expect(page.locator('article.daily-energy time[datetime="'+yesterday+'"]')).toBeVisible()
  await expect(page.locator('#date')).toHaveValue(yesterday)
  expect(nutritionQueries).toContain(yesterday)
  expect(nutritionQueries).not.toContain(day)
  await page.evaluate(()=>location.hash='training-load')
  await expect(box).toBeVisible()
  await expect(page.locator('#date')).toHaveValue(yesterday)
  await page.reload()
  await expect(box).toBeVisible()
  // Full reload and in-app navigation have separate date lifecycles.
  if(await page.locator('#date').inputValue()===day)await page.locator('#ps-prev').click()
  await expect(page.locator('#date')).toHaveValue(yesterday)
  await page.locator('#ps-prev').click()
  await expect(page.locator('#date')).toHaveValue(passed)
  await expect(box.locator('dd')).toHaveText(['—','—','—'])
  await page.locator('#ps-prev').click()
  await expect(page.locator('#date')).toHaveValue(broken)
  await expect(box.locator('dd')).toHaveText(['—','—','—'])
  await portal.getByRole('button',{name:'Prilagodi',exact:true}).click()
  await option.uncheck()
  await expect(box).toBeHidden()
  expect(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)!).energyVisible,key)).toBeUndefined()
})

test('old Summary preferences and direct deep links do not opt users in',async({page})=>{
  await mockDashboardApi(page)
  await page.clock.setFixedTime(new Date(day+'T15:00:00+01:00'))
  await page.addInitScript(k=>localStorage.setItem(k,JSON.stringify({version:1,expanded:true,hidden:['ratios']})),key)
  await page.goto('/#training-load')
  await expect(page.locator('#training-load-energy')).toBeHidden()
  await expect(page.locator('#training-load-ratios')).toBeHidden()
  await page.evaluate(()=>location.hash='training-load-energy')
  await expect(page.locator('#training-load-energy')).toBeVisible()
  expect(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)!),key)).toEqual({version:1,expanded:true,hidden:['ratios']})
  await page.evaluate(()=>location.hash='training-load')
  await expect(page.locator('#training-load-energy')).toBeHidden()
})


test('today falls back to explicitly recorded so-far or no total when incomplete',async({page})=>{
  await mockDashboardApi(page)
  await page.clock.setFixedTime(new Date(day+'T15:00:00+01:00'))
  await page.addInitScript(k=>localStorage.setItem(k,JSON.stringify({version:1,energyVisible:true})),key)
  let mode='recorded'
  await page.route('**/api/dashboard?**',r=>{
    const d=new URL(r.request().url()).searchParams.get('date')!
    const p=dashboardPayload(d)
    Object.assign(p.normalized.dailySummary,{date:d,activeCalories:mode==='missing-active'?null:0,
      restingCalories:mode==='missing-rest'?null:1330,previousDayRestingCalories:mode==='missing-active'?1900:null})
    p.sources.dailySummaries={ok:true,partial:false}
    return r.fulfill({json:p})
  })
  const box=page.locator('#training-load-energy')
  await page.goto('/#training-load')
  await expect(box.locator('dd')).toHaveText(['0 kcal','1.330 kcal','1.330 kcal'])
  await expect(box.locator('[data-summary-energy-total-label]')).toHaveText('Izmjereno dosad')
  await expect(box.locator('[data-summary-energy-state]')).toContainText('bez jučerašnjeg')
  mode='missing-active'
  await page.reload()
  await expect(box.locator('dd')).toHaveText(['—','1.900 kcal','—'])
  await expect(box.locator('[data-summary-energy-state]')).toContainText('bez današnjih aktivnih')
  mode='missing-rest'
  await page.reload()
  await expect(box.locator('dd')).toHaveText(['0 kcal','—','—'])
  await expect(box.locator('[data-summary-energy-total-label]')).toHaveText('Procjena nije dostupna')
})

