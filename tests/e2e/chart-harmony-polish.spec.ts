import {test, expect, type Page, type TestInfo} from '@playwright/test'
import {mockDashboardApi} from './fixtures'

test.use({serviceWorkers:'block',reducedMotion:'reduce'})
const day='2026-12-20'
const shift=(date:string,n:number)=>new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10)
async function setup(page:Page, baseURL:string|undefined,width:number) {
  const origin=new URL(baseURL!).origin
  await page.context().route('**/*',route=>{
    const url=new URL(route.request().url())
    return url.origin===origin && route.request().method()==='GET' && !url.pathname.startsWith('/api/')
      ? route.continue() : route.abort()
  })
  await page.setViewportSize({width,height:900})
  await page.clock.setFixedTime(new Date(day+'T11:00:00Z'))
  await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}))
  await mockDashboardApi(page)
}
async function shot(section:ReturnType<Page['locator']>,info:TestInfo,name:string) {
  await section.evaluate(el=>{
    // A component capture excludes fixed global navigation, not any content of the card itself.
    for(const node of document.querySelectorAll('body *')) if(!el.contains(node)&&!node.contains(el)&&['sticky','fixed'].includes(getComputedStyle(node).position))node.setAttribute('data-qa-cover','')
  })
  try { await section.screenshot({path:info.outputPath(name+'.png'),animations:'disabled',style:'[data-qa-cover]{visibility:hidden!important}'}) }
  finally {await section.page().evaluate(()=>document.querySelectorAll('[data-qa-cover]').forEach(node=>node.removeAttribute('data-qa-cover')))}
  await info.attach(name,{path:info.outputPath(name+'.png'),contentType:'image/png'})
}

for (const width of [320,390,1366]) test('split legend sits between caveat and kilometre at '+width,async({page,baseURL},info)=>{
  await setup(page,baseURL,width)
  const runs=[{id:'781',date:day,name:'Jutarnje trčanje',type:'running',distanceMeters:7000,paceSecondsPerKm:304,trace:[]},
    {id:'782',date:'2026-07-26',name:'Dugo nedjeljno trčanje',type:'running',distanceMeters:7000,paceSecondsPerKm:316,trace:[]}]
  await page.route('**/api/analytics/activities?**',r=>r.fulfill({json:{ok:true,items:runs,total:2,suggestions:[]}}))
  await page.route('**/api/analytics/running-comparison',r=>r.fulfill({json:{ok:true,runs,warnings:[]}}))
  await page.route('**/api/analytics/run-duel?**',r=>{
    const side=(i:number)=>({activityId:runs[i].id,day:runs[i].date,sensor:{status:'ok',expected:7,warnings:[]},food:[]})
    return r.fulfill({json:{ok:true,first:side(0),second:side(1),warnings:[],matched:0,lower:0,higher:0,
      km:[{km:1,first:{pace:304,pulse:141},second:{pace:316,pulse:146},comparable:false,reason:'task'},
          {km:2,first:{pace:308,pulse:144},second:{pace:321,pulse:149},comparable:false,reason:'task'}]}})
  })
  await page.goto('/#running-comparison')
  for(const run of runs)await page.locator('#compare-run-'+run.id).check()
  await page.getByRole('button',{name:/^Usporedi tr[cč]anja$/}).click()
  const scope=page.getByRole('region',{name:'Splitovi i struktura'}),legend=scope.locator('.task-note + .names')
  await expect(legend).toHaveCount(1)
  await expect(scope.locator('.names')).toHaveCount(1)
  await expect(legend.locator('time')).toHaveCount(2)
  expect(await legend.locator('time').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('datetime')))).toEqual(runs.map(run=>run.date))
  const row=scope.locator('.names + .split')
  await expect(row.locator('.split-title')).toHaveText('1. km')
  const heading=await row.locator('.split-title').boundingBox(), firstReading=await row.locator('.split-readings tbody').boundingBox(), summary=await row.locator('.split-card-summary').boundingBox()
  // Gecko reports adjacent edges with slightly different floating point precision.
  const rounding=0.001
  expect(firstReading!.y+rounding).toBeGreaterThanOrEqual(heading!.y+heading!.height)
  expect(summary!.y+rounding).toBeGreaterThanOrEqual(firstReading!.y+firstReading!.height)
  expect(firstReading!.width).toBeGreaterThan((await row.boundingBox())!.width*.83)
  const rows=scope.locator('.split .split-readings')
  for(const readings of await rows.all()){
    await expect(readings.locator('tbody th')).toHaveText(['Tempo','Puls'])
    await expect(readings.locator('thead .series-id')).toHaveText(['A','B'])
    const colors=await readings.locator('tbody tr:first-child strong').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).color))
    expect(colors[0]).toBe(colors[1])
    expect(await readings.locator('thead .series-id').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).color))).toEqual(['rgb(149, 199, 245)','rgb(196, 181, 252)'])
    const cells=await readings.locator('tbody td').evaluateAll(nodes=>nodes.map(node=>({x:node.getBoundingClientRect().x,text:node.textContent})))
    expect(cells[0].x).toBe(cells[2].x);expect(cells[1].x).toBe(cells[3].x);expect(cells[0].x).toBeLessThan(cells[1].x)
  }
  await expect(row.locator('tr[data-split-metric=pace] td')).toHaveText(['5:04/km','5:16/km'])
  await expect(row.locator('tr[data-split-metric=pulse] td')).toHaveText(['141 bpm','146 bpm'])
  await expect(row.locator('.split-card-summary>b')).toHaveText('A u odnosu na B')
  await expect(row.locator('.split-card-summary dd')).toHaveText(['12 s/km brži','5 otk/min niži'])
  await expect(scope.getByRole('checkbox',{name:/Dinamika|snaga|uspon/i})).toHaveCount(0)
  await expect(scope.locator('.split details')).toHaveCount(0)
  expect(await scope.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
  if(width!==320) await shot(scope,info,'splitovi-'+width)
})

for (const width of [390,1366]) test('timeline paints independent load fills and status stays keyboard-readable at '+width,async({page,baseURL},info)=>{
  await setup(page,baseURL,width)
  // Observe real renderer output (Canvas) without exposing a production inspector or diagnostic API.
  await page.addInitScript(()=>{
    const paints=new Set<string>(), subpaths=new Set<number>(), counts=new WeakMap<CanvasRenderingContext2D,number>()
    ;(window as any).__timelineSubpaths=subpaths
    const begin=CanvasRenderingContext2D.prototype.beginPath, move=CanvasRenderingContext2D.prototype.moveTo
    CanvasRenderingContext2D.prototype.beginPath=function(){counts.set(this,0);return begin.call(this)}
    CanvasRenderingContext2D.prototype.moveTo=function(x:number,y:number){counts.set(this,(counts.get(this)??0)+1);return move.call(this,x,y)}
    ;(window as any).__timelinePaints=paints
    const fill=CanvasRenderingContext2D.prototype.fill
    CanvasRenderingContext2D.prototype.fill=function(...args:any[]){
      if(this.canvas.closest('#performance-timeline-chart')) {
        const color=String(this.fillStyle)+' '+this.globalAlpha.toFixed(3)
        paints.add(color)
        if(color==='#95c7f5 0.100'||color==='#c4b5fc 0.090')subpaths.add(counts.get(this)??0)
      }
      return (fill as any).apply(this,args)
    }
  })
  await page.route('**/api/analytics/training-log?*',r=>{
    const date=new URL(r.request().url()).searchParams.get('day')!
    const days=Array.from({length:365},(_,i)=>shift(date,-i))
    const coverage=Object.fromEntries(days.map((date,i)=>[date,i!==3]))
    const activities=days.slice(0,18).map((date,i)=>({id:String(800+i),date,name:'Testni zapis',isRun:i%4!==0,
      distanceMeters:5000,durationSeconds:1600,trainingLoad:12*(i%3+1)}))
    return r.fulfill({json:{ok:true,date,coverage,activities,history:[]}})
  })
  await page.route('**/api/analytics/training-status-history?*',r=>{
    const date=new URL(r.request().url()).searchParams.get('day')!
    return r.fulfill({json:{ok:true,date,observations:[{date:shift(date,-2),code:'PEAKING'},{date:shift(date,-6),code:'RECOVERY'}]}})
  })
  await page.goto('/#performance-timeline')
  const timeline=page.locator('#performance-timeline')
  await expect(timeline.locator('#performance-timeline-context')).toContainText('6/7')
  await expect.poll(()=>page.evaluate(()=>Array.from((window as any).__timelinePaints))).toEqual(expect.arrayContaining(['#95c7f5 0.100','#c4b5fc 0.090']))
  // Each fill uses one path between measured endpoints, even with a null day in the middle.
  await expect.poll(()=>page.evaluate(()=>Array.from((window as any).__timelineSubpaths))).toEqual([1])
  await expect(timeline.locator('#load-history-note')).toContainText('Za prazne dane nema vrijednosti')
  const table=timeline.locator('[data-chart-inspector-for=performance-timeline-chart]')
  await table.locator('summary').click()
  expect(await table.locator('thead th').allTextContents()).toEqual(expect.arrayContaining([
    expect.stringMatching(/Tr[čc]anje.*7 d/),expect.stringMatching(/Tr[čc]anje.*42 d/),
    expect.stringMatching(/Sve.*7 d/),expect.stringMatching(/Sve.*42 d/)
  ]))
  await expect(table.locator('tbody tr').nth(3).locator('td').nth(0)).toHaveText('2026-12-17')
  expect((await table.locator('tbody tr').nth(3).locator('td').allTextContents()).slice(1,5)).toEqual(['—','—','—','—'])
  await table.locator('summary').click()
  const chart=timeline.locator('#performance-timeline-chart[tabindex="0"]')
  await chart.focus()
  await chart.press('Home')
  for(let i=0;i<3;i++)await chart.press('ArrowRight')
  await expect(chart).toHaveAttribute('aria-label',/17\. prosinca 2026.*Trčanje · 7 d: —/)
  await chart.press('Escape')
  await shot(timeline.locator('#performance-timeline-chart'),info,'trendovi-'+width)
  await page.goto('/#training-status')
  const status=page.locator('#training-status-root'),range=status.getByRole('slider')
  await expect(status.locator('output')).toContainText('Produktivan')
  await range.focus()
  await range.press('ArrowLeft')
  await expect(status.locator('output')).toContainText('Nema zapisa')
  await expect(status.locator('.ps-status-track')).toHaveCSS('outline-style','solid')
  await range.press('ArrowLeft')
  await expect(range).toHaveAttribute('aria-valuetext',/Vrhunska forma/)
  await expect(status.locator('.ps-status-now i')).toHaveCSS('background-color','rgb(148, 212, 173)')
  await expect(status.locator('.ps-status-legend i[data-code="PEAKING"]')).toHaveCSS('background-color','rgb(196, 181, 252)')
  await shot(status,info,'status-'+width)
})
