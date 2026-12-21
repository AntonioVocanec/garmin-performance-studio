import {test,expect} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'
const day='2026-12-20'
const shift=(n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10)
for (const width of [412,1136]) test('Napredak: identical recorded metres, small changes and display boundary at '+width,async({page})=>{
  await page.setViewportSize({width,height:820})
  await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}))
  await mockDashboardApi(page)
  await page.clock.setFixedTime(new Date(day+'T15:00:00+01:00'))
  await page.route('**/api/dashboard?**',r=>r.fulfill({json:dashboardPayload(day)}))
  let previous=12300
  await page.route('**/api/analytics/training-log?*',r=>{
    const activities=[[100,0,4100],[101,-1,8200],[102,-7,previous]].map(([id,n,distanceMeters])=>({
      id,date:shift(n),distanceMeters,durationSeconds:120,elevationGain:8,isRun:true,type:'running',name:'Test '+id
    }))
    return r.fulfill({json:{ok:true,date:day,activities,coverage:Object.fromEntries(Array.from({length:365},(_,i)=>[shift(-i),true])),history:[]}})
  })
  for(const [metres,expected] of [
    [12300,'Bez promjene'],[12251,'Porast manji od 0,1 km'],[12349,'Pad manji od 0,1 km'],
    [12250,'+0,1 km'],[12350,'−0,1 km'],[12249,'+0,1 km'],[12351,'−0,1 km']
  ] as const){
    previous=metres
    await page.goto('/#training-load-volume')
    await page.reload()
    const panel=page.locator('#gps-activity-progress')
    await expect(panel.getByRole('combobox',{name:'Sport za napredak'})).toHaveValue('run')
    await expect(panel.locator('.gp-metric[aria-pressed=true] strong')).toHaveText('12,3 km')
    await expect(panel.locator('.gp-comparison')).toHaveText(expected+' prema prethodnom tjednu.')
  }
})
