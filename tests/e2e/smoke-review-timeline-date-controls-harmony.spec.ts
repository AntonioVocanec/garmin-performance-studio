import {test, expect} from './smoke-review-static-guard'
import {mockDashboardApi} from './fixtures'

test.use({serviceWorkers:'block',reducedMotion:'reduce'})
const day='2026-12-20'
const shift=(date:string,n:number)=>new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10)
for (const width of [320,390,1366]) test('Trends stays local as I step days and weeks at '+width,async({page,baseURL},info)=>{
  const origin=new URL(baseURL!).origin
  await page.context().route('**/*',route=>{
    const url=new URL(route.request().url())
    return url.origin===origin&&route.request().method()==='GET'&&!url.pathname.startsWith('/api/')
      ? route.fallback() : route.abort()
  })
  await page.setViewportSize({width,height:900})
  await page.clock.setFixedTime(new Date(day+'T11:00:00Z'))
  await page.addInitScript(()=>{
    const events:string[]=[]
    ;(window as any).__timelineNavigationEvents=events
    for(const name of ['dashboard-chart-date-select','analytics:activity-select'])
      document.addEventListener(name,()=>events.push(name))
  })
  await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}))
  await mockDashboardApi(page)
  let reads=0,unexpected=0
  await page.route('**/api/activities/**',r=>{unexpected++;return r.fulfill({json:{ok:false}})})
  await page.route('**/api/analytics/training-log?*',r=>{
    reads++
    const date=new URL(r.request().url()).searchParams.get('day')!
    const days=Array.from({length:365},(_,i)=>shift(date,-i))
    const coverage=Object.fromEntries(days.map((date,i)=>[date,i!==3]))
    const activities=days.slice(1,18).map((date,i)=>({id:String(800+i),date,name:'Sintetički trening',isRun:(i%4)!==1,
      distanceMeters:5000,durationSeconds:1600,trainingLoad:12*(i%3+1)}))
    return r.fulfill({json:{ok:true,date,coverage,activities,history:[]}})
  })
  await page.goto('/#performance-timeline')
  const timeline=page.locator('#performance-timeline')
  const picker=timeline.getByRole('group',{name:'Datum na grafikonu Trening kroz vrijeme'})
  const previous=picker.locator('[data-timeline-step="-1"]'),next=picker.locator('[data-timeline-step="1"]')
  const start=picker.locator('[data-timeline-start]'),end=picker.locator('[data-timeline-end]')
  const value=picker.locator('[data-timeline-value]')
  const graph=timeline.locator('#performance-timeline-chart')
  await expect(start).toHaveAttribute('datetime',day)
  await expect(next).toBeDisabled()
  await expect(end).toBeHidden()
  await expect(value).toContainText('Trčanje')
  await previous.click()
  await expect(start).toHaveAttribute('datetime','2026-12-19')
  await previous.click()
  await previous.click()
  await expect(start).toHaveAttribute('datetime','2026-12-17')
  await expect(value).toHaveText('Bez zapisa')
  await expect(next).toBeEnabled()
  await graph.focus()
  await graph.press('Enter')
  await expect(page.locator('#date')).toHaveValue(day)
  await expect(page).toHaveURL(/#performance-timeline$/)

  // A click in the fourth column means 17 December, even with no drawn observation.
  await graph.press('Home')
  await expect(start).toHaveAttribute('datetime','2026-12-14')
  await expect(previous).toBeDisabled()
  const box=await graph.boundingBox()
  expect(box).toBeTruthy()
  await graph.click({position:{x:48+(box!.width-58)/2,y:85}})
  await expect(start).toHaveAttribute('datetime','2026-12-17')
  await expect(value).toHaveText('Bez zapisa')
  await graph.press('End')
  await expect(start).toHaveAttribute('datetime',day)
  await expect(next).toBeDisabled()

  const metric=timeline.getByRole('group',{name:'Metrika vremenske crte'})
  await metric.getByRole('button',{name:/Kilometra[až]+a|Kilometraža/}).click()
  await expect(value).toHaveText('0 km') // confirmed no runs, not a missing value
  const windows=timeline.getByRole('group',{name:'Razdoblje treninga kroz vrijeme'})
  await windows.getByRole('button',{name:'28 dana'}).click()
  await expect(start).toHaveAttribute('datetime','2026-12-14')
  await expect(end).toHaveAttribute('datetime',day)
  await expect(end).toBeVisible()
  await expect(value).toHaveText('Bez zapisa') // incomplete week
  await previous.click()
  await expect(start).toHaveAttribute('datetime','2026-12-07')
  await expect(end).toHaveAttribute('datetime','2026-12-13')
  await expect(value).toContainText('km')
  await metric.getByRole('button',{name:'Tempo',exact:true}).click()
  await expect(start).toHaveAttribute('datetime','2026-12-07')
  await expect(end).toHaveAttribute('datetime','2026-12-13')
  await expect(value).toContainText('5:20 /km')
  expect(await picker.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
  await expect(page.locator('#date')).toHaveValue(day)
  expect(await page.evaluate(()=> (window as any).__timelineNavigationEvents)).toEqual([])
  expect([reads,unexpected]).toEqual([1,0])
  if(width!==320)await picker.screenshot({path:info.outputPath('trend-date-controls-'+width+'.png')})
})

