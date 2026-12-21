import {test,expect} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'
const day='2024-12-31'
const ago=(n:number)=>new Date(Date.parse(day)-n*86400000).toISOString().slice(0,10)
for(const width of [361,1447])test('saved goal editor follows draft scope, does not manufacture missing January, and cancels without writing '+width,async({page})=>{
  await page.setViewportSize({width,height:890});await page.clock.setFixedTime(new Date(day+'T14:00:00Z'))
  await page.route('**/api/**',r=>r.fulfill({status:404,json:{ok:false}}));await mockDashboardApi(page)
  await page.route('**/api/dashboard?**',r=>r.fulfill({json:dashboardPayload(day)}))
  let writes=0,reads=0;const state={schemaVersion:1,revision:'9'.repeat(32),goals:[{id:'days',sport:'run',period:'week',metric:'days',target:3}]}
  await page.route('**/api/analytics/summary-goals',r=>{if(r.request().method()!=='GET')writes++;return r.fulfill({json:state})})
  const make=(offset:number,n:number,sport:string)=>({id:n,date:ago(offset),type:sport,name:'Synthetic goal fixture',isRun:sport==='running',durationSeconds:1200,distanceMeters:5200})
  const activities=[make(0,1,'running'),make(1,2,'running'),make(1,3,'cycling'),make(12,4,'running')]
  await page.route('**/api/analytics/training-log?**',r=>{reads++;return r.fulfill({json:{ok:true,date:day,activities,coverage:Object.fromEntries(Array.from({length:365},(_,i)=>[ago(i),true]))}})})
  await page.goto('/#training-load');const card=page.locator('[data-goal-id="days"]');await expect(card.locator('.sg-amount')).toHaveText('2 / 3 dana');await expect(card.locator('.sg-note')).toHaveText(/Jo[sš] 1 dan$/)
  const dlg=page.locator('#training-load-goal-editor'),chart=dlg.locator('[data-goals-chart]'),ticks=chart.locator('line[data-state]'),active=chart.locator('line[data-state="active"]')
  await card.click();await expect(ticks).toHaveCount(7);await expect(active).toHaveCount(2);const initialReads=reads
  await dlg.locator('[name=period]').selectOption('year');await expect(ticks).toHaveCount(366);await expect(active).toHaveCount(3);await expect(chart.locator('line[data-date="2024-01-01"]')).toHaveAttribute('data-state','unknown')
  await dlg.locator('[name=sport]').selectOption('ride');await expect(active).toHaveCount(1)
  await dlg.locator('[name=period]').selectOption('month');await expect(ticks).toHaveCount(31);await expect(active).toHaveCount(1)
  const target=dlg.locator('[name=target]');await target.fill('11');await expect(chart).toBeVisible();await target.fill('32');await expect(chart).toBeHidden();await expect(ticks).toHaveCount(0);await target.fill('');await expect(chart).toBeHidden()
  await target.fill('3');await expect(ticks).toHaveCount(31);await expect(chart).toContainText(/Jo[sš] 2 dana/);await target.fill('12');await expect(chart).toContainText(/Jo[sš] 11 dana/);await target.fill('22');await expect(chart).toContainText(/Jo[sš] 21 dan(?!a)/)
  await dlg.locator('[name=metric]').selectOption('distance');await expect(chart).toBeHidden();await expect(ticks).toHaveCount(0);await dlg.locator('[name=metric]').selectOption('days');await expect(ticks).toHaveCount(31)
  await dlg.getByRole('button',{name:'Odustani'}).click();await expect(dlg).toBeHidden();await expect(card.locator('.sg-note')).toHaveText(/Jo[sš] 1 dan$/);expect(writes).toBe(0);expect(reads).toBe(initialReads)
  await card.click();await expect(dlg.locator('[name=period]')).toHaveValue('week');await expect(dlg.locator('[name=sport]')).toHaveValue('run');await expect(ticks).toHaveCount(7);await expect(dlg.locator('[name=target]')).toHaveValue('3')
})
