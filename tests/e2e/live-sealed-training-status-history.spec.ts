import {test, expect} from '@playwright/test'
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

test.use({serviceWorkers:'block',reducedMotion:'reduce'})
const shift=(day:string,n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10)
for (const width of [390,1366])test('dedicated Training Status history · '+width,async({page})=>{
  await page.setViewportSize({width,height:800})
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  await mockDashboardApi(page)
  let calls=0
  await page.route('**/api/analytics/training-status-history?*',async route=>{
    calls++
    const date=new URL(route.request().url()).searchParams.get('day')!
    const observations=[[0,'RECOVERY'],[-2,'PEAKING'],[-6,'NO_STATUS'],[-7,'PAUSED'],[-27,'UNKNOWN'],[-89,'MAINTAINING'],[-364,'DETRAINING']].map(([n,code])=>({date:shift(date,Number(n)),code}))
    await route.fulfill({json:{ok:true,date,observations}})
  })
  await page.goto('/#training-status')
  const root=page.locator('#training-status-root')
  await expect(root.locator('output')).toContainText('Produktivan') // same day, live observation over archived earlier reading
  await expect(root.getByRole('button',{name:'7 dana'})).toHaveAttribute('aria-pressed','true')
  await root.getByRole('button',{name:'28 dana'}).click()
  await expect(root.locator('.ps-status-band i')).toHaveCount(28)
  await expect(root.locator('.ps-status-caption')).toContainText('5 od 28')
  const options=page.locator('.quick-nav [href="#run-analysis"] + a[href="#training-status"] + a[href="#vo2-max"]')
  await expect(options).toHaveCount(1)
  await expect(page.locator('#training-load #garmin-training-status')).toHaveText('Produktivan')
  await expect(page.locator('#training-load .ps-status-history')).toHaveCount(0)
  await root.getByRole('button',{name:'7 dana'}).click()
  await expect(root.locator('.ps-status-caption')).toContainText('3 od 7')
  await root.getByRole('button',{name:'Prethodni dan na crti'}).click()
  await expect(root.locator('output')).toContainText('Nema zapisa')
  const slider=root.getByRole('slider')
  await slider.focus()
  await slider.press('ArrowLeft')
  await expect(slider).toHaveAttribute('aria-valuetext',/Vrhunska forma/)
  await slider.press('Home')
  await expect(slider).toHaveAttribute('aria-valuetext',/Bez statusa \(Garmin\)/)
  await root.getByRole('button',{name:'90 dana'}).click()
  await expect(root.locator('.ps-status-band i')).toHaveCount(90)
  await expect(root.locator('.ps-status-caption')).toContainText('6 od 90')
  await slider.focus()
  await slider.press('Home')
  await expect(root.locator('output')).toContainText('Održavanje forme')
  await expect(root.locator('.ps-status-legend')).toContainText('Neprepoznat Garminov status')
  await root.getByRole('button',{name:'365 dana'}).click()
  await expect(root.locator('.ps-status-month i')).toHaveCount(365)
  await expect(root.locator('.ps-status-caption')).toContainText('7 od 365')
  await root.locator('.ps-status-month i').first().click()
  await expect(root.locator('output')).toContainText('Pad forme')
  await expect(root.locator('.ps-status-marker')).toHaveCount(1)
  await slider.focus()
  await slider.press('End')
  await expect(root.locator('output')).toContainText('Produktivan')
  expect(calls).toBe(1)
  expect(await root.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
  await page.locator('#ps-prev').click()
  await expect(root.getByRole('button',{name:'365 dana'})).toHaveAttribute('aria-pressed','true')
  await expect(root.locator('output')).toContainText('Produktivan')
  expect(calls).toBe(2)
  expect(errors).toEqual([])
})

test('history failure is not an empty archive; old current status belongs only to its measurement date', async({page})=>{
  await mockDashboardApi(page)
  await page.route('**/api/dashboard?**', r=>{
    const date=new URL(r.request().url()).searchParams.get('date')!
    const p=dashboardPayload(date)
    p.normalized.garminTraining.trainingStatus.date=shift(date,-1)
    return r.fulfill({json:p})
  })
  let fails=true
  await page.route('**/api/analytics/training-status-history?*',r=>{
    const date=new URL(r.request().url()).searchParams.get('day')!
    return r.fulfill(fails?{status:503,json:{detail:'unavailable'}}:{json:{ok:true,date,observations:[]}})
  })
  await page.goto('/#training-status')
  const root=page.locator('#training-status-root')
  await expect(root).toContainText('nije učitana')
  await expect(root.locator('[type=range]')).toHaveCount(0)
  fails=false
  await root.getByRole('button',{name:'Pokušaj ponovno'}).click()
  await expect(root.locator('output')).toContainText('Produktivan')
  await expect(root.locator('.ps-status-pick button').last()).toBeDisabled()
  await expect(root.getByRole('slider')).toHaveAttribute('max','5')
  await expect(root.locator('.ps-status-band i')).toHaveCount(6)
})

