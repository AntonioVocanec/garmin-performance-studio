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

for (const width of [390,1366]) test('timeline paints independent load fills without synthetic values at '+width,async({page,baseURL},info)=>{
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
        if(color==='#79bbf6 0.100'||color==='#b9a2fa 0.090')subpaths.add(counts.get(this)??0)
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
  await page.goto('/#performance-timeline')
  const timeline=page.locator('#performance-timeline')
  await expect(timeline.locator('#performance-timeline-context')).toContainText('6/7')
  await expect.poll(()=>page.evaluate(()=>Array.from((window as any).__timelinePaints))).toEqual(expect.arrayContaining(['#79bbf6 0.100','#b9a2fa 0.090']))
  // Each fill uses one path between measured endpoints, even with a null day in the middle.
  await expect.poll(()=>page.evaluate(()=>Array.from((window as any).__timelineSubpaths))).toEqual([1])
  await expect(timeline.locator('#performance-timeline-note')).toContainText('Za prazne dane nema vrijednosti')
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
})
