import {test,expect} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'
const shift=(day:string,n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10)
test.use({serviceWorkers:'block',reducedMotion:'reduce',hasTouch:true})
for(const width of [390,1366])test('Garmin ratio history is cached, date-bound and explicitly started '+width, async({page})=>{
  await page.setViewportSize({width,height:820})
  await mockDashboardApi(page)
  let get=0,post=0, running=false
  await page.route('**/api/dashboard?**', r=>{
    const d=new URL(r.request().url()).searchParams.get('date')!
    return r.fulfill({json:dashboardPayload(d)})
  })
  await page.route('**/api/analytics/garmin-load-ratio-history?*',r=>{
    const date=new URL(r.request().url()).searchParams.get('day')!
    const method=r.request().method()
    if(method==='POST'){
      post++
      expect(r.request().headers()['content-type']).toContain('application/json')
      running=true
      return r.fulfill({json:{ok:true,date,state:'running',canStart:false,observations:[{date:shift(date,-4),ratio:0}]}})
    }
    get++
    const observations=running?[{date:shift(date,-4),ratio:0},{date:shift(date,-2),ratio:.75},{date,ratio:.89}]:[{date:shift(date,-4),ratio:0}]
    return r.fulfill({json:{ok:true,date,state:running?'cached':'idle',canStart:!running,observations}})
  })
  await page.goto('/#load-focus-tool')
  const root=page.locator('#load-focus-tool')
  await expect(page.locator('#date')).toHaveValue(/^\d{4}-\d{2}-\d{2}$/)
  const day=await page.locator('#date').inputValue()
  await expect(root.getByRole('tab',{name:'Load Focus'})).toHaveAttribute('aria-selected','true')
  expect(get).toBe(0)
  const trainingTab=root.getByRole('tab',{name:'Training Load'})
  await (width<1041?trainingTab.tap():trainingTab.click())
  const panel=root.getByRole('tabpanel',{name:'Training Load'})
  await expect(panel).toContainText('Dostupno: 2 od 7 dana')
  await panel.getByRole('button',{name:'28 dana',exact:true}).click()
  await expect(panel).toContainText('Dostupno: 2 od 28 dana')
  const chart=panel.locator('[data-plot="lf-ratio-chart"]')
  await expect(chart).toBeVisible()
  expect(post).toBe(0)
  await panel.getByRole('button',{name:'Dohvati povijest omjera'}).click()
  await expect(panel).toContainText('Dohvaćam prethodne dane u pozadini')
  await expect(panel).toContainText('Dostupno: 3 od 28 dana',{timeout:10_000})
  await chart.focus()
  await chart.press('Home')
  await expect(chart).toHaveAttribute('aria-valuetext',/Garmin Load Ratio nema očitanja/)
  await chart.press('End')
  await expect(chart).toHaveAttribute('aria-valuetext',/0,89/)
  await expect(page.locator('#date')).toHaveValue(day)
  await expect(panel).toContainText('Optimalni raspon za Acute Load nije dostupan')
  expect(post).toBe(1)
  await root.getByRole('tab',{name:'Exercise Load'}).click()
  await trainingTab.click()
  await expect(panel).toContainText('Dostupno: 3 od 28 dana')
  expect(post).toBe(1)
  expect(await root.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
})
