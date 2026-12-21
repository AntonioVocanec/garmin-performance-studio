import {test,expect} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'
for(const width of [389,1286])for(const mode of ['exact','reverse','below','above','subulp-below','subulp-above']){
 test('calendar distance independent of activity order and accurately distinguishes '+mode+' at '+width,async({page})=>{
  const day='2025-01-05',range=['01','02','03','04','05'].map(s=>'2025-01-'+s)
  const distances=mode==='subulp-below'?[24999.999999999996,3.9e-12]:mode==='subulp-above'?[25000,1e-13]:[5568.74,4835.63,4478.80,5263.69,mode==='below'?4853.13:mode==='above'?4853.15:4853.14]
  if(mode==='reverse')distances.reverse()
  const met=mode!=='below'&&mode!=='subulp-below',exact=mode==='exact'||mode==='reverse'
  await page.setViewportSize({width,height:851});await page.clock.setFixedTime(new Date(day+'T13:00:00Z'))
  await page.route('**/api/**',r=>r.fulfill({status:404,json:{ok:false}}));await mockDashboardApi(page)
  await page.route('**/api/dashboard?**',r=>r.fulfill({json:dashboardPayload(day)}))
  await page.route('**/api/analytics/summary-goals',r=>r.fulfill({json:{schemaVersion:1,revision:'c'.repeat(32),goals:[{id:'decimal',sport:'run',period:'month',metric:'distance',target:25}]}}))
  await page.route('**/api/analytics/training-log?**',r=>r.fulfill({json:{ok:true,date:day,activities:distances.map((distanceMeters,i)=>({id:i+1,date:range[i],type:'running',name:'QA run',isRun:true,durationSeconds:1861,distanceMeters})),coverage:Object.fromEntries(range.map(d=>[d,true])),history:[]}}))
  await page.goto('/#training-load');const el=page.locator('#training-load-goals [data-goal-id=decimal]')
  await expect(el).toHaveAttribute('data-goal-state',met?'met':'open')
  await expect(el.locator('.sg-note')).toHaveText(met?'Cilj ostvaren':/manje od 1 m/)
  await expect(el).toHaveAttribute('aria-label',met?/Cilj ostvaren$/:/manje od 1 m$/)
  if(exact){await expect(el.locator('.sg-amount')).toHaveText('25 / 25 km');await expect(el).toHaveAttribute('aria-label',/25 km od 25 km/)}
  if(mode==='subulp-below')await expect(el.locator('.sg-amount')).toContainText('nepunih')
  if(mode==='subulp-above')await expect(el.locator('.sg-amount')).toContainText(/vi[s\u0161]e od/)
 })
}
