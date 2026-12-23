import {test, expect} from '@playwright/test'
import {mockDashboardApi} from './fixtures'
for(const width of [320,390,1366])for(const outdoor of [true,false]){
test('local comparison never silently asks for detail '+width+' '+outdoor,async({page})=>{
  await page.setViewportSize({width,height:844})
  await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}))
  await mockDashboardApi(page)
  const runs=[{id:'141',date:'2026-12-19',name:'A fixture'},{id:'142',date:'2026-07-11',name:'B fixture'}]
     .map(r=>({...r,type:outdoor?'running':'treadmill_running',distanceMeters:6023,paceSecondsPerKm:300,trace:[]}))
  let locals=0,laps=0,writes=0,optional=0
  await page.route('**/api/analytics/activities?**',r=>r.fulfill({json:{ok:true,items:runs,total:2,suggestions:[]}}))
  await page.route('**/api/analytics/running-comparison',r=>r.fulfill({json:{ok:true,runs,routeStatus:'Ruta nije provjerena',warnings:[]}}))
  await page.route('**/api/analytics/run-review?**',r=>{laps++;const u=new URL(r.request().url());return r.fulfill({json:{ok:true,activityId:u.searchParams.get('activityId'),day:u.searchParams.get('day'),sourceStatus:'none',actual:[]}})})
  await page.route('**/api/analytics/run-duel?**',r=>{
    locals++
    return r.fulfill({json:{ok:true,first:{activityId:'141',day:runs[0].date},second:{activityId:'142',day:runs[1].date},km:[
      {km:1,first:{pace:300,pulse:142},second:null,comparable:false,reason:'missing'}]}})
  })
  await page.route('**/api/analytics/run-archive',r=>{writes++;return r.abort()})
  await page.route(/\/api\/analytics\/(run-halves|run-route-match)\?/u,r=>{optional++;return r.abort()})
  await page.goto('/#running-comparison')
  for(const run of runs){
    const checkbox=page.locator('#compare-run-'+run.id)
    if(width===320 && outdoor && run===runs[0]){
      // No automatic scrolling or alignment retries before the first press.
      await expect(checkbox).toBeVisible()
      const box=(await checkbox.boundingBox())!
      await page.mouse.click(box.x+box.width/2,box.y+box.height/2,{delay:120})
      await expect(checkbox).toBeChecked()
    }else await checkbox.check()
  }
  await page.getByRole('button',{name:/^Usporedi tr[cč]anja$/}).click()
  const panel=page.getByRole('region',{name:'Splitovi i struktura'})
  if(outdoor){
    await expect(panel.getByRole('button',{name:'Kilometri'})).toHaveAttribute('aria-pressed','true')
    await expect(panel).toContainText('Za trčanje B spremljen je sažetak')
    await expect(panel.locator('.split')).toContainText('5:00/km')
    expect(locals).toBe(1)
  }else{
    await expect(panel).toContainText('Za detalje odaberi dionice.')
    await expect(panel.getByRole('button',{name:'Kilometri'})).toBeDisabled()
    expect(locals).toBe(0)
  }
  await expect(panel.getByRole('button',{name:/Dohvati iz Garmina/i})).toHaveCount(0)
  expect([laps,writes,optional]).toEqual([0,0,0])
  await panel.getByRole('button',{name:'Dionice',exact:true}).click()
  await expect(panel).toContainText(/Nema potvr[dđ]enih dionica za B/)
  expect(laps).toBe(2)
  expect([writes,optional]).toEqual([0,0])
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
})
}

