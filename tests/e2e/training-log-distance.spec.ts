import {test, expect} from '@playwright/test'
import {mockDashboardApi} from './fixtures'

const day='2026-12-19'
const previous=(n:number)=>new Date(Date.parse(day)-n*86400000).toISOString().slice(0,10)
for(const width of [390,1366])for(const [meters,short,label] of [[5120,'5,1','5,12'],[40,'0,04','0,04'],[2.5,'<0,01','<0,01']] as const){
 test('Training log keeps a recorded run distinct from a sauna and from zero, '+meters+' m at '+width,async({page})=>{
  await page.setViewportSize({width,height:850})
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.clock.setFixedTime(new Date(day+'T11:30:00Z'))
  await page.route('**/api/**',r=>r.fulfill({status:404,json:{ok:false}}))
  await mockDashboardApi(page)
  const legacy=meters===5120
  const name=legacy?'Sauna Trail Run':'Stadion'
  const activities=[
   {id:'1001',date:day,name,type:'running',isRun:true,isSauna:legacy,distanceMeters:meters,trainingLoad:21,durationSeconds:meters/3},
   {id:'1002',date:day,name:'Sauna',type:'indoor_cardio',isRun:false,isSauna:true,distanceMeters:null,trainingLoad:99,durationSeconds:600}
  ]
  const coverage=Object.fromEntries(Array.from({length:365},(_,i)=>[previous(i),true]))
  await page.route('**/api/analytics/training-log?*',r=>r.fulfill({json:{ok:true,date:day,activities,coverage,history:[]}}))
  await page.goto('/#training-load-volume')
  const summary=page.locator('#ps-summary')
  await expect(summary.locator('.ps-runs strong')).toHaveText('1')
  await expect(summary.locator('.ps-load strong')).toHaveText('21 bod.')
  await expect(summary.locator('.ps-km strong')).toHaveText(short+' km')
  await expect(summary.locator('.ps-latest .ps-row')).toContainText(name)
  await expect(summary.locator('.ps-latest .ps-row')).toContainText(label+' km')
  await expect(page.locator('#gps-activity-progress .gp-insight-value')).toContainText(short+' km')
  await page.goto('/#daily-training-data')
  const chart=page.locator('#daily-training-data')
  await chart.locator('[data-ps-series=km]').click()
  const value=chart.locator('.chart-date-readout strong')
  await expect(value).toContainText(label+' km')
  await chart.locator('.ps-measures summary').click()
  await expect(chart.locator('.ps-measures tbody tr').first().locator('td')).toHaveText(label)
  await chart.locator('[data-chart-date-step="-1"]').click()
  await expect(value).toContainText('0,00 km')
  await chart.locator('[data-chart-date-step="1"]').click()
  await expect(value).toContainText(label+' km')
  await chart.locator('[data-ps-series=load]').click()
  await expect(value).toContainText('21')
  await expect(page.locator('#date')).toHaveValue(day)
  if(legacy){
   await page.route('**/api/activities/1001*',r=>r.fulfill({json:{ok:true,activity:activities[0],detail:{},message:null}}))
   await page.goto('/#training-load')
   const link=summary.locator('.ps-latest [data-ps-activity="1001"]')
   await link.press('Enter')
   await expect(page.locator('#activity-name')).toHaveText(name)
   await expect(page.locator('#activity-type')).toContainText('TRČANJE')
   await expect(page.locator('#activity-grid')).toContainText('5,12 km')
  }
 })
}
