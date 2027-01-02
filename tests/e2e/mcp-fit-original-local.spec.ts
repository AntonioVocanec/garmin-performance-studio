import {test,expect} from '@playwright/test'
import {readFile} from 'node:fs/promises'
import {mockDashboardApi} from './fixtures'
test.use({serviceWorkers:'block'})
const payload=JSON.parse(await readFile('tests/fixtures/mcp-fit-detail.synthetic.json','utf8'))
for(const width of [390,1366])test(`original FIT actual measured chart ${width}`,async({page})=>{
 await page.setViewportSize({width,height:900});await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}));await mockDashboardApi(page)
 let reads=0, refreshes=0
 await page.route(/\/api\/activities\/321(?:\?|$)/u,r=>{reads++;return r.fulfill({json:payload})})
 await page.route('**/api/mcp-refresh**',r=>{if(r.request().method()==='POST')refreshes++;return r.fulfill({json:{ok:true}})})
 await page.goto('/#activity-details');await expect(page.locator('#activity-details')).toBeVisible()
 await page.evaluate(activity=>document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail:activity})),payload.activity)
 await expect(page.locator('#activity-name')).toHaveText('Sinteticki tempo')
 await expect(page.locator('#activity-chart-note')).toContainText('901 uzoraka')
 await expect(page.locator('#activity-hr-chart canvas').first()).toBeVisible()
 await page.locator('[data-activity-trace-metric="powerWatts"]').click()
 await expect(page.locator('[data-activity-trace-metric="powerWatts"]')).toHaveAttribute('aria-pressed','true')
 await expect(page.locator('#activity-chart-title')).toContainText('Snaga')
 await expect(page.locator('#activity-chart-note')).toContainText('901 uzoraka')
 await expect(page.locator('#activity-hr-chart canvas').first()).toBeVisible()
 expect(reads).toBe(1);expect(refreshes).toBe(0)
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
})
