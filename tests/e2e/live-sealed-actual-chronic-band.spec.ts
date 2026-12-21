import {test, expect} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'
const day='2026-12-19'
const format=(d:string)=>new Intl.DateTimeFormat('hr-HR',{day:'numeric', month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(d+'T00:00:00Z'))
const shift=(d:string,n:number)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10)
for(const width of [320,390])test('actual private historical bands x/y '+width,async({context,page,baseURL},info)=>{
 const origin=new URL(baseURL!).origin
 const passive=new Set(['/api/analytics/training-log','/api/analytics/garmin-load-ratio-history'])
 await context.route('**/*',route=>{
   const req=route.request(),u=new URL(req.url())
   return u.origin===origin&&req.method()==='GET'&&(!u.pathname.startsWith('/api/')||passive.has(u.pathname))?route.continue():route.abort()
 })
 await page.setViewportSize({width,height:900})
 await page.clock.setFixedTime(new Date(day+'T15:00:00+01:00'))
 await page.route('**/api/**',r=>passive.has(new URL(r.request().url()).pathname)?r.fallback():r.fulfill({json:{ok:false}}))
 await mockDashboardApi(page)
 await page.route('**/api/dashboard?**', r=>{
   const on=new URL(r.request().url()).searchParams.get('date')!
   const payload=dashboardPayload(on)
   // Real dated Acute and Ratio come from passive newly confirmed archives; do not overlay synthetic day values.
   payload.normalized.garminTraining.trainingStatus.acuteLoad=null as never
   payload.normalized.garminTraining.trainingStatus.loadRatio=null as never
   return r.fulfill({json:payload})
 })
 await page.goto('/#lf-panel-training')
 await expect(page.locator('#date')).toHaveValue(day)
 const panel=page.locator('#lf-panel-training')
 const acute=panel.locator('[data-plot="lf-acute-chart"]'),ratio=panel.locator('[data-plot="lf-ratio-chart"]')
 const read=async(locator:typeof acute)=>locator.evaluate((node)=>{
   const spec=JSON.parse((node as HTMLDivElement).dataset.chart!)
   const n=spec.labels.length, days=spec.range.days, vals=spec.rows[0].data
   const positions=days.flatMap((v:unknown,i:number)=>v===null?[]:[i])
   const yAxis=[spec.ticks[0],spec.ticks.at(-1)]
   const svg=node.querySelector('svg')!, areas=Array.from(svg.querySelectorAll<SVGPathElement>('.tl-range-area'))
   const startsAt=positions[0], mids=positions[Math.floor(positions.length/2)], endsAt=positions.at(-1)
   const area=areas[0].getBBox(), full:any=svg.viewBox.baseVal
   const grid=svg.querySelector('path[d*="H"]')!.getAttribute('d')!.match(/^M([.\d]+) [.\d]+H([.\d]+)/)!.slice(1).map(Number)
   const [left,right]=grid; const step=(right-left)/(n-1)
   return {fullWidth:full.width,chartWidth:right-left,step,bandWidth:area.width,bandX:area.x,bandTop:area.y,bandHeight:area.height,yAxis,
     first:spec.labels[startsAt],mid:spec.labels[mids],last:spec.labels[endsAt],left,right,
     firstCount:positions.length,actualRangeDays:spec.labels.length,firstIx:startsAt,lastIx:endsAt,
     overallPoints:vals.filter(Number.isFinite).length,
     prices:days.filter(Boolean),recordedTail:vals.slice(-28),color:spec.range.color,areas:areas.length}
 })
 let prev:any
 for(const n of [28,90,365]){
   await panel.locator('[data-lf-period="'+n+'"]').click()
   await expect(panel.locator('.lf-band-coverage').first()).toContainText('28 od '+n)
   await expect(acute.locator('svg .tl-range-area')).toHaveCount(1)
   const a=await read(acute),r=await read(ratio)
   expect(a.first).toBe(format(shift(day,-27))); expect(a.last).toBe(format(day))
   expect(a.firstIx).toBe(n-28); expect(a.lastIx).toBe(n-1)
   expect(Math.abs(a.bandX-(a.left+a.step*(n-28)))).toBeLessThan(.10)
   expect(Math.abs(a.bandWidth-a.step*27)).toBeLessThan(.10)
   expect(r.firstCount).toBe(n); expect(r.prices.every((v:any)=>v.min===.8&&v.max===1.5)).toBeTruthy()
   if(prev){expect(a.prices).toEqual(prev.prices);expect(a.recordedTail).toEqual(prev.recordedTail)}
   prev=a
   await acute.screenshot({path:info.outputPath('private-acute-'+n+'.png'),animations:'disabled'})
   const {prices,recordedTail,...sanitized}=a
   console.log(JSON.stringify({origin:info.project.name,width,n,acute:sanitized,
     ratio:{rangeDays:r.firstCount,coverage:r.overallPoints,pixelWidth:r.bandWidth}}))
 }
})

