import {test, expect} from '@playwright/test'
import {mockDashboardApi,dashboardPayload} from './fixtures'
test.use({serviceWorkers:'block'})
const day='2026-12-24'
const activity={id:'321',date:day,startedAt:day+' 09:00:00',name:'Sinteticki Tempo',type:'running',isRun:true,isSauna:false,trainingLoad:0,distanceMeters:3000,durationSeconds:900}
for(const width of [390,1366])test(`local MCP structured measurements remain passive ${width}`,async({page})=>{
 await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date(day+'T19:00:00+01:00'))
 await page.route('**/api/**',r=>r.fulfill({status:404,json:{ok:false}}))
 await mockDashboardApi(page)
 await page.route('**/api/dashboard?**',r=>r.fulfill({json:dashboardPayload(new URL(r.request().url()).searchParams.get('date')!)}))
 await page.route('**/api/analytics/summary-goals',r=>r.fulfill({json:{schemaVersion:1,revision:'empty',goals:[]}}))
 await page.route('**/api/analytics/training-log?*',r=>r.fulfill({json:{ok:true,date:day,activities:[activity],coverage:{[day]:true},history:[]}}))
 let archive=0, refresh=0
 await page.route('**/api/activities/321/archive',r=>{archive++;return r.fulfill({json:{ok:true,id:'321',date:day,summary:{watchRpe:8,watchFeel:100,trainingLoad:0}, gear:['Synthetic shoe'], splits:[{lap:1,distanceMeters:1000,workoutStep:0,intensity:'WARMUP',cadence:170},{lap:2,distanceMeters:1000,workoutStep:1,intensity:'ACTIVE',cadence:180}],typedSplits:[{lap:1,kind:'INTERVAL_WARMUP',power:190,distanceMeters:1000,avgHeartRate:130},{lap:2,kind:'INTERVAL_ACTIVE',power:250,distanceMeters:1000,avgHeartRate:160}],intervals:[{kind:'warmup',startMeters:0,endMeters:1000,seconds:300},{kind:'active',startMeters:1000,endMeters:2000,seconds:240}],km:[]}})})
 await page.route('**/api/mcp-refresh**',r=>{if(r.request().method()==='POST')refresh++;return r.fulfill({json:{ok:true}})})
 await page.goto('/#training-load')
 await page.locator('#ps-summary .ps-latest').getByRole('link',{name:'Sve aktivnosti'}).click()
 const panel=page.locator('#ps-items .ps-measured');await expect(panel).toHaveCount(1);expect(archive).toBe(0)
 await panel.locator('summary').click()
 await expect(panel.getByText('Synthetic shoe')).toBeVisible()
 await expect(panel.getByText('Napor sa sata')).toBeVisible()
 await expect(panel.getByRole('region',{name:'Strukturirane dionice'})).toContainText('250')
 await expect(panel.getByRole('region',{name:'Dionice',exact:true})).toContainText('180')
 await expect(panel.getByRole('region',{name:'Intervali',exact:true})).toContainText('240')
 expect(archive).toBe(1);expect(refresh).toBe(0)
 await panel.locator('summary').click();await panel.locator('summary').click();expect(archive).toBe(1)
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
})
